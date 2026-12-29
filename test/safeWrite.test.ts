import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { importLegacyState } from "../src/importState";
import { updateTogether, writeUntilKept } from "../src/safeWrite";
import { SetStore } from "../src/setStore";
import { EchoStorage } from "./echoStorage";

const legacy = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`key${i}`, { n: i }]));

describe("writing to VS Code's storage", () => {
  let dir: string;
  beforeEach(() => { vi.useFakeTimers(); dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-import-")); });
  afterEach(() => { vi.useRealTimers(); fs.rmSync(dir, { recursive: true, force: true }); });
  const context = (globalState: unknown) => ({ globalState, globalStorageUri: { fsPath: dir } }) as Parameters<typeof importLegacyState>[0];

  const twelve = Object.fromEntries(Object.entries(legacy).slice(0, 12));
  /** In how many of 40 startups of a busy machine a key is lost, with other writes overlapping the import or not. */
  const startupsThatLose = async (importer: (w: ReturnType<EchoStorage["open"]>) => Promise<unknown>, noisy: boolean) => {
    let losses = 0;
    for (let phase = 1; phase <= 40; phase++) {
      const storage = new EchoStorage({}, 30);
      const w = storage.open();
      const noise = noisy ? setInterval(() => void new SetStore(w, "unreadSessions").add(`${phase}-${Date.now()}`), 5 + phase) : undefined;
      setTimeout(() => clearInterval(noise), 1_500);
      const run = importer(w);
      await vi.advanceTimersByTimeAsync(9_000);
      await run;
      if (Object.keys(twelve).some((k) => !(k in storage.saved()))) losses++;
    }
    return losses;
  };

  it("one key after another is safe alone, and loses keys when other writes overlap (the bug)", async () => {
    const oneByOne = async (w: ReturnType<EchoStorage["open"]>) => { for (const [k, v] of Object.entries(twelve)) await w.update(k, v); };
    expect(await startupsThatLose(oneByOne, false)).toBe(0);
    expect(await startupsThatLose(oneByOne, true)).toBeGreaterThan(0);
  });

  it("the import loses none in those same startups", async () => {
    const importer = (w: ReturnType<EchoStorage["open"]>) => {
      fs.writeFileSync(path.join(dir, "import.json"), JSON.stringify(twelve));
      return importLegacyState(context(w));
    };
    expect(await startupsThatLose(importer, true)).toBe(0);
  });

  it("sends keys changed together in a single write", async () => {
    const w = new EchoStorage().open();
    const run = updateTogether(w, legacy);
    await vi.advanceTimersByTimeAsync(50);
    await run;
    expect(w.writes).toBe(1);
  });

  it("imports every key, even with other writes going on in two windows", async () => {
    fs.writeFileSync(path.join(dir, "import.json"), JSON.stringify(legacy));
    const storage = new EchoStorage();
    const [a, b] = [storage.open(), storage.open()];
    const noise = [setInterval(() => void new SetStore(a, "unreadSessions").add(`a${Date.now()}`), 37), setInterval(() => void new SetStore(b, "unreadSessions").add(`b${Date.now()}`), 53)];
    setTimeout(() => noise.forEach(clearInterval), 600);
    const run = importLegacyState(context(a));
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await run).toBe(true);
    expect(storage.saved()).toMatchObject(legacy);
    expect(b.get("key59")).toEqual({ n: 59 });
    expect(fs.existsSync(path.join(dir, "imported.json"))).toBe(true);
  });

  it("keeps what is already in use, and does nothing without the file", async () => {
    const w = new EchoStorage({ key1: "mine" }).open();
    expect(await importLegacyState(context(w))).toBe(false);
    fs.writeFileSync(path.join(dir, "import.json"), JSON.stringify(legacy));
    const run = importLegacyState(context(w));
    await vi.advanceTimersByTimeAsync(3_000);
    await run;
    expect(w.get("key1")).toBe("mine");
    expect(w.get("key2")).toEqual({ n: 2 });
  });

  it("leaves the import file in place when the keys do not stick", async () => {
    fs.writeFileSync(path.join(dir, "import.json"), "{\"a\":1}");
    const broken = { get: () => undefined, update: async () => {} };
    const run = expect(importLegacyState(context(broken))).rejects.toThrow("did not keep");
    await vi.advanceTimersByTimeAsync(9_000);
    await run;
    expect(fs.existsSync(path.join(dir, "import.json"))).toBe(true);
  });

  it("writes nothing when nothing is missing", async () => {
    const w = new EchoStorage().open();
    await writeUntilKept(w, () => ({}));
    expect(w.writes).toBe(0);
  });
});
