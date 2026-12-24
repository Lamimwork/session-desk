import { describe, it, expect } from "vitest";
import { sortGroups, collapsedFirst, moveGroupBy, moveGroupTo, renameInAssignments, renameKey, renameInOrder } from "../src/groupOrder";
import { buildSections } from "../src/sessionsModel";

describe("sortGroups", () => {
  it("follows the saved order, then new groups alphabetically", () => {
    expect(sortGroups(["B", "Z", "A", "C"], ["Z", "B"])).toEqual(["Z", "B", "A", "C"]);
  });
  it("is alphabetical with no saved order", () => {
    expect(sortGroups(["b", "a"], [])).toEqual(["a", "b"]);
  });
});

describe("moving groups", () => {
  it("moves one step and stops at the edges", () => {
    expect(moveGroupBy(["A", "B", "C"], "B", -1)).toEqual(["B", "A", "C"]);
    expect(moveGroupBy(["A", "B", "C"], "C", 1)).toEqual(["A", "B", "C"]);
    expect(moveGroupBy(["A", "B", "C"], "A", -1)).toEqual(["A", "B", "C"]);
  });
  it("drops a group into another group's place", () => {
    expect(moveGroupTo(["A", "B", "C", "D"], "D", "B")).toEqual(["A", "D", "B", "C"]);
    expect(moveGroupTo(["A", "B", "C", "D"], "A", "C")).toEqual(["B", "C", "A", "D"]);
  });
});

describe("renaming a group", () => {
  it("moves every session, the emoji/color and the position", () => {
    expect(renameInAssignments({ s1: "Old", s2: "X", s3: "Old" }, "Old", "New")).toEqual({ s1: "New", s2: "X", s3: "New" });
    expect(renameKey({ Old: "🎯", X: "🔥" }, "Old", "New")).toEqual({ X: "🔥", New: "🎯" });
    expect(renameInOrder(["X", "Old", "Y"], "Old", "New")).toEqual(["X", "New", "Y"]);
  });
  it("merging into an existing group keeps that group's look and place", () => {
    expect(renameKey({ Old: "🎯", X: "🔥" }, "Old", "X")).toEqual({ X: "🔥" });
    expect(renameInOrder(["X", "Old"], "Old", "X")).toEqual(["X"]);
  });
});

describe("buildSections with a group order", () => {
  it("lists custom groups in the saved order", () => {
    const s = (id: string) => ({ sessionId: id, mtimeMs: 1, title: id, filePath: id });
    const groups: Record<string, string> = { a: "Alpha", b: "Beta", c: "Gamma" };
    const out = buildSections([s("a"), s("b"), s("c")], () => true, (id) => groups[id], new Set(), ["Gamma", "Alpha"]);
    expect(out.map((x) => x.label)).toEqual(["Gamma", "Alpha", "Beta"]);
  });
});

describe("collapsed groups", () => {
  const collapsed = new Set(["B", "D"]);
  it("go above the others, each part in its own order", () => {
    expect(collapsedFirst(["A", "B", "C", "D"], (g) => collapsed.has(g))).toEqual(["B", "D", "A", "C"]);
  });
  it("only trade places with groups in the same state", () => {
    const peerOf = (name: string) => (g: string) => collapsed.has(g) === collapsed.has(name);
    expect(moveGroupBy(["A", "B", "C", "D"], "C", -1, peerOf("C"))).toEqual(["C", "B", "A", "D"]);
    expect(moveGroupBy(["A", "B", "C", "D"], "B", -1, peerOf("B"))).toEqual(["A", "B", "C", "D"]);
  });
});
