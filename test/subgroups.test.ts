import { describe, it, expect } from "vitest";
import {
  normalizePath, leafName, parentPath, allPaths, siblingsOf, isWithin,
  renameInAssignments, renameKey, renameInOrder,
} from "../src/groupOrder";
import { buildSections, buildGroups } from "../src/sessionsModel";
import type { SessionMeta } from "../src/types";

const s = (id: string, mtimeMs: number): SessionMeta =>
  ({ sessionId: id, mtimeMs, title: id, filePath: `/p/${id}.jsonl` });

describe("group paths", () => {
  it("normalizes typed paths", () => {
    expect(normalizePath(" A / B ")).toBe("A/B");
    expect(normalizePath("A//B/")).toBe("A/B");
    expect(normalizePath(" / ")).toBe("");
  });
  it("splits a path into its own name and parent", () => {
    expect(leafName("A/B/C")).toBe("C");
    expect(leafName("A")).toBe("A");
    expect(parentPath("A/B/C")).toBe("A/B");
    expect(parentPath("A")).toBeUndefined();
  });
  it("adds parents that hold only subgroups", () => {
    expect(allPaths(["A/B/C", "D"]).sort()).toEqual(["A", "A/B", "A/B/C", "D"]);
  });
  it("tells a subgroup from a group with a similar name", () => {
    expect(isWithin("A/B", "A")).toBe(true);
    expect(isWithin("AB", "A")).toBe(false);
  });
  it("lists siblings in the saved order", () => {
    const paths = ["A", "A/x", "A/y", "A/z", "B"];
    expect(siblingsOf("A/y", paths, ["A/z"])).toEqual(["A/z", "A/x", "A/y"]);
    expect(siblingsOf("A", paths, [])).toEqual(["A", "B"]);
  });
});

describe("renaming a group with subgroups", () => {
  it("carries the subgroups along, and leaves look-alike names alone", () => {
    expect(renameInAssignments({ s1: "A", s2: "A/B", s3: "AB" }, "A", "X"))
      .toEqual({ s1: "X", s2: "X/B", s3: "AB" });
  });
  it("moves a group into another one", () => {
    expect(renameInAssignments({ s1: "A/B", s2: "C" }, "A/B", "C/B")).toEqual({ s1: "C/B", s2: "C" });
  });
  it("moves per-group values; an existing value wins", () => {
    expect(renameKey({ A: "🎯", "A/B": "🔥", "X/B": "⭐" }, "A", "X")).toEqual({ X: "🎯", "X/B": "⭐" });
  });
  it("keeps places in the saved order and drops merged duplicates", () => {
    expect(renameInOrder(["A", "A/B", "C"], "A", "X")).toEqual(["X", "X/B", "C"]);
    expect(renameInOrder(["A", "C", "X"], "A", "X")).toEqual(["C", "X"]);
  });
});

describe("nested groups in the tree", () => {
  const groups: Record<string, string> = { a: "Work", b: "Work/Site", c: "Work/Site/Bugs", d: "Home/Kids" };
  const groupOf = (id: string) => groups[id];
  const sessions = [s("a", 4), s("b", 3), s("c", 2), s("d", 1), s("e", 0)];

  it("builds the hierarchy with open and closed sessions at each level", () => {
    const out = buildSections(sessions, new Set(), (id) => id !== "c", groupOf);
    expect(out.map((x) => x.key)).toEqual(["group:Home", "group:Work", "ungrouped"]);
    const home = out[0];
    expect(home.items).toEqual([]);
    expect(home.subgroups?.map((x) => x.key)).toEqual(["group:Home/Kids"]);
    const work = out[1];
    expect(work.items.map((x) => x.sessionId)).toEqual(["a"]);
    const site = work.subgroups![0];
    expect(site.label).toBe("Work/Site");
    expect(site.items.map((x) => x.sessionId)).toEqual(["b"]);
    const bugs = site.subgroups![0];
    expect(bugs.items).toEqual([]);
    expect(bugs.closed?.map((x) => x.sessionId)).toEqual(["c"]);
  });

  it("nests without the live registry too", () => {
    const out = buildGroups(sessions, new Set(), 10, groupOf);
    expect(out.map((x) => x.key)).toEqual(["group:Home", "group:Work", "ungrouped"]);
    expect(out[1].subgroups?.[0].subgroups?.[0].items.map((x) => x.sessionId)).toEqual(["c"]);
  });

  it("orders subgroups among their siblings", () => {
    const g: Record<string, string> = { a: "P/x", b: "P/y" };
    const out = buildSections([s("a", 1), s("b", 2)], new Set(), () => true, (id) => g[id], new Set(), ["P/y"]);
    expect(out[0].subgroups?.map((x) => x.label)).toEqual(["P/y", "P/x"]);
  });
});
