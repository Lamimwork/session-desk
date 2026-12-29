import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildSnapshot, inDisplayOrder, listAllSessions } from "../src/snapshot";
import { TitleScanner } from "../src/titleScan";
import { titleOf } from "../src/sessionScanner";
import { readState } from "../src/organize";

const user = (text: string) => JSON.stringify({ type: "user", message: { role: "user", content: text } });
const ai = (aiTitle: string) => JSON.stringify({ type: "ai-title", aiTitle });
const custom = (customTitle: string) => JSON.stringify({ type: "custom-title", customTitle });

describe("readable copy", () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "desk-copy-")); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (project: string, id: string, lines: string[]) => {
    fs.mkdirSync(path.join(root, project), { recursive: true });
    fs.writeFileSync(path.join(root, project, `${id}.jsonl`), lines.join("\n") + "\n");
  };

  it("finds the same titles as the list does", async () => {
    const quoting = user('look at {"type":"ai-title","aiTitle":"fake"} here');
    put("p", "a", [user("<system-reminder>x"), user("first prompt"), ai("Auto"), "not json \"ai-title\""]);
    put("p", "b", [quoting, ai("Auto"), custom("Mine é"), ai("Later")]);
    put("p", "c", [quoting]);
    put("p", "d", ["{}"]);
    const scanner = new TitleScanner();
    for (const s of await listAllSessions(root)) {
      expect(await scanner.title(s)).toBe(titleOf(fs.readFileSync(s.filePath, "utf8")) || `Session ${s.sessionId.slice(0, 8)}`);
    }
  });

  it("goes on from where it stopped, and past chunk borders", async () => {
    const filler = Array.from({ length: 3000 }, () => user("x".repeat(1000)));
    put("p", "a", [...filler, ai("Middle"), ...filler]);
    const scanner = new TitleScanner();
    expect(await scanner.title((await listAllSessions(root))[0])).toBe("Middle");
    const file = path.join(root, "p", "a.jsonl");
    fs.appendFileSync(file, custom("New") + "\n");
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(await scanner.title((await listAllSessions(root))[0])).toBe("New");
  });

  it("lists sessions of every folder with their marks, groups in the order of the list, and desks", async () => {
    put("p1", "s1", [ai("One")]);
    put("p2", "s2", [ai("Two")]);
    const state = {
      ...readState({ get: (_k: string, d: unknown) => d as never }),
      sessionGroups: { s1: "Work/Site", s2: "Home" }, sessionNames: { s1: "Renamed" }, archivedSessions: ["s2"], unreadSessions: ["s1"],
      groupColors: { Work: "charts.red" }, groupEmojis: { Home: "🏠" }, groupOrder: ["Work", "Home"],
      desks: [{ id: "d", name: "Focus", groups: ["Work"], colors: { Work: "charts.red" } }],
    };
    const scanner = new TitleScanner();
    const copy = await buildSnapshot(state, await listAllSessions(root), (s) => scanner.title(s), [{ label: "Red", value: "charts.red" }]);
    const rows = copy.sessions as { id: string }[];
    expect(rows.find((r) => r.id === "s1")).toMatchObject({ title: "Renamed", ownTitle: "One", project: "p1", group: "Work/Site", unread: true });
    expect(rows.find((r) => r.id === "s2")).toMatchObject({ title: "Two", project: "p2", archived: true });
    expect(copy.groups).toEqual([
      { group: "Work", color: "Red", sessions: 0, archived: 0 }, { group: "Work/Site", sessions: 1, archived: 0 },
      { group: "Home", emoji: "🏠", sessions: 0, archived: 1 },
    ]);
    expect(copy.desks).toEqual([{ id: "d", name: "Focus", groups: ["Work"], colors: { Work: "Red" } }]);
    expect(inDisplayOrder([], [])).toEqual([]);
  });
});
