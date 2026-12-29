import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Inbox } from "../src/inbox";
import { withLock } from "../src/inboxLock";
import { EchoStorage } from "./echoStorage";
import type { MementoLike } from "../src/types";

const COLORS = [{ label: "Red", value: "charts.red" }];
const FAST = 60; // the model below flushes after 20 ms

describe("inbox", () => {
  let root: string;
  let storage: EchoStorage;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "desk-inbox-"));
    storage = new EchoStorage({ sessionGroups: { s1: "Work", s2: "Home" }, sessionNames: { s1: "One" } }, 1, 20);
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const open = async (memento: MementoLike = storage.open()) => {
    const inbox = new Inbox({ root, memento, colors: COLORS, sessionIds: async () => new Set(["s1", "s2", "s3"]), settleMs: FAST });
    await inbox.prepare();
    return { inbox, memento };
  };
  const ask = (id: string, request: unknown) => fs.writeFileSync(path.join(root, "inbox", `${id}.json`), typeof request === "string" ? request : JSON.stringify(request));
  const result = (id: string) => JSON.parse(fs.readFileSync(path.join(root, "results", `${id}.json`), "utf8"));
  const waiting = () => fs.readdirSync(path.join(root, "inbox"));
  const move = { note: "tidy", actions: [{ do: "move", sessions: ["s2"], to: "Work" }] };
  const settled = () => new Promise((r) => setTimeout(r, 80));

  it("applies, backs up, answers, and can be undone", async () => {
    const { inbox } = await open();
    ask("r1", move);
    await inbox.process();
    await settled();
    expect(storage.saved().sessionGroups).toEqual({ s1: "Work", s2: "Work" });
    expect(result("r1")).toMatchObject({ status: "applied", changed: 1, note: "tidy", summary: ['Moved 1 session to "Work"'] });
    expect(JSON.parse(fs.readFileSync(path.join(root, "backups", "r1.json"), "utf8")).before.sessionGroups).toEqual({ s1: "Work", s2: "Home" });
    expect(waiting()).toEqual([]);
    expect(fs.existsSync(path.join(root, "lock"))).toBe(false);

    expect((await inbox.undoable()).map((r) => r.id)).toEqual(["r1"]);
    await inbox.requestUndo("r1");
    await inbox.process();
    await settled();
    expect(storage.saved()).toMatchObject({ sessionGroups: { s1: "Work", s2: "Home" }, sessionNames: { s1: "One" } });
    expect(await inbox.undoable()).toEqual([]);
  });

  it("changes nothing when one action is wrong", async () => {
    const { inbox } = await open();
    ask("bad", { actions: [...move.actions, { do: "move", sessions: ["zz"], to: "Work" }] });
    await inbox.process();
    expect(result("bad")).toMatchObject({ status: "rejected", changed: 0, errors: [{ action: 2 }] });
    expect(storage.saved().sessionGroups).toEqual({ s1: "Work", s2: "Home" });
    expect(fs.readdirSync(path.join(root, "backups"))).toEqual([]);
  });

  it.each([
    ["list", "[]", "must be a JSON object"], ["both", { undo: "a", actions: [] }, "either"], ["none", {}, "either"],
    ["extra", { actions: [], delete: 1 }, 'does not take "delete"'], ["v2", { version: 2, actions: [] }, "version 1"],
    ["undo-path", { undo: "../results/x" }, "no applied request"], ["undo-none", { undo: "never" }, "no applied request"],
  ])("refuses the request %s", async (id, request, message) => {
    const { inbox } = await open();
    ask(id, request);
    await inbox.process();
    expect(result(id).errors[0].message).toContain(message);
  });

  it("waits for a half-written file, then refuses it", async () => {
    const { inbox } = await open();
    ask("half", "{\"actions\": [");
    await inbox.process();
    expect(waiting()).toEqual(["half.json"]);
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(root, "inbox", "half.json"), old, old);
    await inbox.process();
    expect(result("half").status).toBe("rejected");
  });

  it("does not repeat an answered request, nor reuse its id for another", async () => {
    const { inbox } = await open();
    ask("r1", move);
    await inbox.process();
    ask("r1", move);
    expect(await inbox.process()).toEqual([]);
    expect(waiting()).toEqual([]);
    ask("r1", { actions: [{ do: "archive", sessions: ["s1"] }] });
    expect((await inbox.process())[0].errors?.[0].message).toContain("already used");
    expect(result("r1").status).toBe("applied");
    expect(storage.saved().archivedSessions).toBeUndefined();
  });

  it("finishes a request cut short after its backup", async () => {
    const { inbox } = await open();
    ask("g", { actions: [{ do: "createGroup", group: "New", sessions: ["s3"] }] });
    const text = fs.readFileSync(path.join(root, "inbox", "g.json"));
    await inbox.process();
    // As if the window had closed after writing the state, before answering.
    fs.rmSync(path.join(root, "results", "g.json"));
    fs.writeFileSync(path.join(root, "inbox", "g.json"), text);
    await inbox.process();
    expect(result("g")).toMatchObject({ status: "applied", changed: 1 });
  });

  it("two windows: each request is applied once, and none is lost", async () => {
    const a = await open();
    const b = await open();
    for (let i = 0; i < 6; i++) ask(`r${i}`, { actions: [{ do: "createGroup", group: `G${i}`, sessions: [["s1", "s2", "s3"][i % 3]] }] });
    const answers: string[] = [];
    for (let round = 0; waiting().length && round < 50; round++) {
      const got = await Promise.all([a.inbox.process(), b.inbox.process()]);
      answers.push(...got.flat().map((r) => `${r.id}:${r.status}`));
      await settled();
    }
    expect(answers.sort()).toEqual([0, 1, 2, 3, 4, 5].map((i) => `r${i}:applied`));
    expect(storage.saved().sessionGroups).toEqual({ s1: "G3", s2: "G4", s3: "G5" });
    expect(b.memento.get("sessionGroups", {})).toEqual({ s1: "G3", s2: "G4", s3: "G5" });
  });

  it("recovers when the other window writes over it from an old copy", async () => {
    const a = await open();
    const other = storage.open();
    ask("r1", move);
    const clash = setInterval(() => { void other.update("unreadSessions", [String(Date.now())]); }, 7);
    setTimeout(() => clearInterval(clash), 60);
    await a.inbox.process();
    await settled();
    expect(result("r1").status).toBe("applied");
    expect(storage.saved().sessionGroups).toEqual({ s1: "Work", s2: "Work" });
  });

  it("the lock lets one in, and one left by a dead window is taken over", async () => {
    const lock = path.join(root, "l");
    let inside = 0;
    let most = 0;
    let ran = 0;
    const work = async () => { most = Math.max(most, ++inside); ran++; await new Promise((r) => setTimeout(r, 10)); inside--; };
    await Promise.all(Array.from({ length: 20 }, () => withLock(lock, work)));
    expect(most).toBe(1);
    expect(ran).toBeGreaterThan(0);
    fs.writeFileSync(lock, JSON.stringify({ pid: 2 ** 30, token: "gone" }));
    expect(await withLock(lock, async () => {})).toBe(true);
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token: "alive" }));
    expect(await withLock(lock, async () => {})).toBe(false);
  });
});
