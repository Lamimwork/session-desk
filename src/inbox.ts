import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { withLock } from "./inboxLock";
import { diffStates, notInPlace, planActions, readState, undoOf, withChanges, type ActionContext, type Change, type DeskState } from "./organize";
import { writeUntilKept } from "./safeWrite";
import type { MementoLike } from "./types";

/** What `results/<id>.json` holds. */
export interface InboxResult {
  id: string;
  status: "applied" | "rejected" | "failed";
  at: string;
  note?: string;
  /** What was done, one line per action. */
  summary: string[];
  /** How many entries (sessions, groups, desks...) ended up different. */
  changed: number;
  errors?: { action: number; message: string }[];
  /** For an undo: the request it reverts, and what was left alone because it changed since. */
  undid?: string;
  skipped?: { key: string; id: string }[];
  renames?: { from: string; to: string }[];
  request: unknown;
  hash: string;
}

/** What `backups/<id>.json` holds: the whole state before the request, and what the request changes in it. */
interface Backup { id: string; hash: string; at: string; before: DeskState; changes: Change[]; draft: InboxResult }

export interface InboxDeps {
  root: string;                       // ~/.claude/session-desk
  memento: MementoLike;
  sessionIds: () => Promise<Set<string>>;
  colors: ActionContext["colors"];
  settleMs?: number;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MAX_BYTES = 1_000_000;
/** A request that does not parse may still be being written: wait this long before rejecting it. */
const HALF_WRITTEN_MS = 3_000;

const json = (x: unknown) => JSON.stringify(x, null, 2) + "\n";

async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await fs.readFile(file, "utf8")) as T; }
  catch { return undefined; }
}

/** Write to the side and rename, so nobody reads half a file. */
export async function writeWhole(file: string, text: string): Promise<void> {
  const aside = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(aside, text, "utf8");
  try { await fs.rename(aside, file); }
  catch (e) { await fs.rm(aside, { force: true }); throw e; }
}

/**
 * Applies the requests left in `inbox/`. Each one is checked whole, backed up,
 * applied in one write and answered in `results/`; then its file leaves the inbox.
 */
export class Inbox {
  constructor(private readonly deps: InboxDeps) {}

  private at(...parts: string[]): string { return path.join(this.deps.root, ...parts); }

  async prepare(): Promise<void> {
    for (const d of ["inbox", "results", "backups"]) await fs.mkdir(this.at(d), { recursive: true });
  }

  private async pending(): Promise<string[]> {
    const names = await fs.readdir(this.at("inbox")).catch(() => [] as string[]);
    return names.filter((n) => n.endsWith(".json")).sort();
  }

  /** Apply what is waiting, unless another window is doing it. Returns the results written here. */
  async process(): Promise<InboxResult[]> {
    const done: InboxResult[] = [];
    if ((await this.pending()).length === 0) return done;
    await withLock(this.at("lock"), async () => {
      // Listed again under the lock: another window may have just handled some.
      for (const name of await this.pending()) {
        const result = await this.handle(name);
        if (result) done.push(result);
      }
    });
    return done;
  }

  /** Leave a request that reverts another. */
  async requestUndo(id: string): Promise<void> {
    await writeWhole(this.at("inbox", `undo-${Date.now()}-${randomUUID().slice(0, 8)}.json`), json({ undo: id }));
  }

  /** Applied requests that can still be undone, the latest first. */
  async undoable(): Promise<InboxResult[]> {
    const names = (await fs.readdir(this.at("results")).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
    const applied = (await Promise.all(names.map((n) => readJson<InboxResult>(this.at("results", n)))))
      .filter((r): r is InboxResult => r?.status === "applied");
    const undone = new Set(applied.map((r) => r.undid));
    return applied.filter((r) => !r.undid && r.changed > 0 && !undone.has(r.id)).sort((a, b) => b.at.localeCompare(a.at));
  }

  private async handle(name: string): Promise<InboxResult | undefined> {
    const file = this.at("inbox", name);
    const id = name.slice(0, -".json".length);
    let text: string;
    let age: number;
    try {
      const stat = await fs.stat(file);
      age = Date.now() - stat.mtimeMs;
      text = stat.size > MAX_BYTES ? "" : await fs.readFile(file, "utf8");
    } catch { return undefined; }
    const hash = createHash("sha256").update(text).digest("hex");
    const base: InboxResult = { id, status: "rejected", at: new Date().toISOString(), summary: [], changed: 0, request: null, hash };
    const reject = (message: string, as = id) => this.finish(file, { ...base, id: as, errors: [{ action: 0, message }] });

    if (!ID.test(id)) return reject("The file name may only have letters, digits, dot, dash and underscore.", `invalid-${hash.slice(0, 12)}`);
    const earlier = await readJson<InboxResult>(this.at("results", name));
    if (earlier) {
      // The same request again: it was answered, only its file was left behind.
      if (earlier.hash === hash) { await fs.rm(file, { force: true }); return undefined; }
      return reject(`The id "${id}" was already used. Save the request under another name.`, `${id}.again-${hash.slice(0, 12)}`);
    }

    let request: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reject("A request must be a JSON object.");
      request = parsed as Record<string, unknown>;
    } catch {
      if (age < HALF_WRITTEN_MS) return undefined;
      return reject(`The file is not valid JSON, or is over ${MAX_BYTES / 1_000_000} MB.`);
    }
    base.request = request;
    if (typeof request.note === "string") base.note = request.note.slice(0, 200);

    try {
      // A window that closed midway left the backup without a result: finish that same work.
      const left = await readJson<Backup>(this.at("backups", name));
      if (left?.hash === hash) return await this.apply(file, left);

      const extra = Object.keys(request).filter((k) => !["version", "note", "actions", "undo"].includes(k));
      if (extra.length) return reject(`A request does not take "${extra[0]}".`);
      if (request.version !== undefined && request.version !== 1) return reject("This version of Session Desk reads requests of version 1.");
      if ((request.undo === undefined) === (request.actions === undefined)) return reject(`A request needs either "actions" or "undo".`);

      const before = readState(this.deps.memento);
      const draft: InboxResult = { ...base, status: "applied" };
      let changes: Change[];
      if (request.undo !== undefined) {
        const target = typeof request.undo === "string" && ID.test(request.undo) ? request.undo : undefined;
        const backup = target ? await readJson<Backup>(this.at("backups", `${target}.json`)) : undefined;
        const result = target ? await readJson<InboxResult>(this.at("results", `${target}.json`)) : undefined;
        // A failed one may have been applied in part, so it can be undone too.
        if (!target || !backup || !result) return reject(`There is no applied request "${String(request.undo)}" to undo.`);
        const back = undoOf(before, backup.changes);
        changes = back.changes;
        draft.undid = target;
        draft.summary = [`Undid "${target}"`];
        draft.renames = (result.renames ?? []).map((r) => ({ from: r.to, to: r.from })).reverse();
        if (back.kept.length) draft.skipped = back.kept.map(({ key, id: entry }) => ({ key, id: entry }));
      } else {
        const plan = planActions(before, request.actions, { knownSessions: await this.deps.sessionIds(), colors: this.deps.colors, newId: randomUUID });
        if (plan.errors.length) return this.finish(file, { ...base, errors: plan.errors });
        changes = diffStates(before, plan.state);
        draft.summary = plan.summary;
        draft.renames = plan.renames;
      }
      draft.changed = changes.length;
      const backup: Backup = { id, hash, at: base.at, before, changes, draft };
      await writeWhole(this.at("backups", name), json(backup));
      return await this.apply(file, backup);
    } catch (e) {
      return this.finish(file, { ...base, status: "failed", errors: [{ action: 0, message: e instanceof Error ? e.message : String(e) }] });
    }
  }

  private async apply(file: string, backup: Backup): Promise<InboxResult> {
    const { memento, settleMs } = this.deps;
    await writeUntilKept(memento, () => {
      const now = readState(memento);
      return withChanges(now, notInPlace(now, backup.changes));
    }, settleMs);
    return this.finish(file, backup.draft);
  }

  private async finish(file: string, result: InboxResult): Promise<InboxResult> {
    await writeWhole(this.at("results", `${result.id}.json`), json(result));
    await fs.rm(file, { force: true });
    return result;
  }
}
