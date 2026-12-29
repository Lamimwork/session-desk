import { describe, it, expect } from "vitest";
import { DeskStore, colorsIn, withColor, deskLabel, groupInDesk, renameInDesks, sessionsInDesk, tidyGroups, viewNote, withNewGroup, type Desk } from "../src/desks";
import type { MementoLike } from "../src/types";

function fakeMemento(): MementoLike {
  const map = new Map<string, unknown>();
  return {
    get<T>(key: string, def: T): T { return map.has(key) ? (map.get(key) as T) : def; },
    update(key: string, value: unknown): Thenable<void> { map.set(key, value); return Promise.resolve(); },
  };
}
const desk = (groups: string[], more: Partial<Desk> = {}): Desk => ({ id: "d", name: "D", groups, ...more });

describe("desks", () => {
  it("holds its groups and their subgroups, not look-alike names", () => {
    const d = desk(["Work"]);
    expect(groupInDesk(d, "Work/Site")).toBe(true);
    expect(groupInDesk(d, "Workshop")).toBe(false);
    expect(groupInDesk(undefined, "Anything")).toBe(true);
  });

  it("filters sessions: grouped by desk, loose ones only when open", () => {
    const groups: Record<string, string> = { a: "Work", b: "Home" };
    const all = ["a", "b", "open", "closed"].map((sessionId) => ({ sessionId }));
    const ids = (d: Desk | undefined) => sessionsInDesk(all, d, (id) => groups[id], (id) => id === "open").map((s) => s.sessionId);
    expect(ids(desk(["Work"]))).toEqual(["a", "open"]);
    expect(ids(undefined)).toEqual(["a", "b", "open", "closed"]);
  });

  it("drops groups already covered by another", () => {
    expect(tidyGroups(["A/x", "A", "A", "B"])).toEqual(["A", "B"]);
  });

  it("follows a group that is renamed, nested or merged", () => {
    expect(renameInDesks([desk(["A", "B"])], "A", "Z")[0].groups).toEqual(["Z", "B"]);
    expect(renameInDesks([desk(["A"])], "A", "B/A")[0].groups).toEqual(["B/A"]);
    expect(renameInDesks([desk(["A", "B"])], "A", "B")[0].groups).toEqual(["B"]);
  });

  it("takes in a new group, but not one that already lives elsewhere", () => {
    const d = desk(["A"]);
    expect(withNewGroup(d, "New/Sub", ["A", "B"]).groups).toEqual(["A", "New"]);
    expect(withNewGroup(d, "B/Sub", ["A", "B"])).toBe(d);
    expect(withNewGroup(d, "A/Sub", ["A", "B"])).toBe(d);
  });

  it("keeps its colors apart from All's, in both directions", () => {
    const all = { A: "red", B: "blue" };
    const follows = desk(["A"]);
    expect(colorsIn(follows, all)).toEqual(all);
    const own = withColor(follows, "A", "green", all);
    expect(own.colors).toEqual({ A: "green", B: "blue" });
    expect(all).toEqual({ A: "red", B: "blue" });
    expect(colorsIn(own, { A: "pink" })).toEqual({ A: "green", B: "blue" });
    expect(withColor(own, "A", "", all).colors).toEqual({ B: "blue" });
    expect(colorsIn(desk(["A"], { colors: {} }), all)).toEqual({});
    expect(renameInDesks([own], "A", "Z")[0].colors).toEqual({ Z: "green", B: "blue" });
  });

  it("borrows the emoji of its only group", () => {
    const emoji = (g: string) => ({ A: "🔥" })[g];
    expect(deskLabel(desk(["A"]), emoji)).toBe("🔥 D");
    expect(deskLabel(desk(["A", "B"]), emoji)).toBe("D");
    expect(deskLabel(desk(["A"], { emoji: "📌" }), emoji)).toBe("📌 D");
  });

  it("writes the note next to the title", () => {
    expect(viewNote(undefined, 0, false)).toBeUndefined();
    expect(viewNote("D", 2, true)).toBe("D · 2 unread elsewhere · unread only");
  });

  it("shares the desks but keeps the active one per window; a deleted one falls back to All", async () => {
    const shared = fakeMemento();
    const one = new DeskStore(shared, fakeMemento());
    const two = new DeskStore(shared, fakeMemento());
    await one.save(desk(["A"]));
    await one.activate("d");
    expect(one.active()?.name).toBe("D");
    expect(two.list()).toHaveLength(1);
    expect(two.active()).toBeUndefined();
    await two.remove("d");
    expect(one.active()).toBeUndefined();
  });
});
