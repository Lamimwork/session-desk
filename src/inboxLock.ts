import * as fs from "node:fs/promises";
import { randomUUID } from "node:crypto";

/** A lock this old was left by a window that is gone: applying a request takes a few seconds. */
const STALE_MS = 60_000;

function alive(pid: unknown): boolean {
  if (typeof pid !== "number") return false;
  try { process.kill(pid, 0); return true; }
  catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

/**
 * Run `work` while holding a lock file, so one window at a time applies requests.
 * Creating the file with "wx" fails when it exists, and the system guarantees
 * only one creator wins. Resolves to false, without running, when another window has it.
 */
export async function withLock(file: string, work: () => Promise<void>): Promise<boolean> {
  const mine = JSON.stringify({ pid: process.pid, token: randomUUID() });
  const take = async (): Promise<boolean> => {
    try { await fs.writeFile(file, mine, { flag: "wx" }); return true; }
    catch (e) {
      // Windows answers EPERM while a file of that name is still being deleted.
      if (["EEXIST", "EPERM", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) return false;
      throw e;
    }
  };
  if (!(await take())) {
    if (!(await dropStale(file)) || !(await take())) return false;
  }
  try { await work(); }
  finally {
    if (await fs.readFile(file, "utf8").catch(() => "") === mine) await fs.rm(file, { force: true });
  }
  return true;
}

/** Remove a lock whose window is gone. Renaming first means only one window can remove it. */
async function dropStale(file: string): Promise<boolean> {
  try {
    const text = await fs.readFile(file, "utf8");
    const age = Date.now() - (await fs.stat(file)).mtimeMs;
    let pid: unknown;
    try { pid = (JSON.parse(text) as { pid?: unknown }).pid; } catch { pid = undefined; }
    // An unreadable lock may have been created this instant: give it time.
    if (age < STALE_MS && (pid === undefined || alive(pid))) return false;
    const aside = `${file}.${randomUUID()}`;
    await fs.rename(file, aside);
    const same = await fs.readFile(aside, "utf8") === text;
    // Another window had already replaced it: give the new lock back.
    if (!same) await fs.link(aside, file).catch(() => undefined);
    await fs.rm(aside, { force: true });
    return same;
  } catch { return false; }
}
