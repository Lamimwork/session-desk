import { describe, expect, it } from "vitest";
import { diffStates, notInPlace, planActions, readState, undoOf, withChanges, type DeskState } from "../src/organize";

const ctx = {
  knownSessions: new Set(["s1", "s2", "s3", "s4"]),
  colors: [{ label: "Red", value: "charts.red" }, { label: "Teal", value: "sessionDesk.teal" }],
  newId: () => "new-desk",
};
const start = (): DeskState => ({
  ...readState({ get: (_k: string, d: unknown) => d as never }),
  sessionGroups: { s1: "Work", s2: "Work/Site", s3: "Home" },
  archivedSessions: ["s3"],
  groupColors: { Work: "charts.red", "Work/Site": "sessionDesk.teal" },
  groupOrder: ["Work", "Home"],
  desks: [{ id: "d1", name: "Focus", groups: ["Work"], colors: { Work: "sessionDesk.teal" } }, { id: "d2", name: "Rest", groups: ["Home"] }],
});
const plan = (...actions: unknown[]) => planActions(start(), actions, ctx);
const errorOf = (...actions: unknown[]) => plan(...actions).errors.map((e) => `${e.action}: ${e.message}`).join("\n");

describe("planning a request", () => {
  it("moves, ungroups, archives and unarchives", () => {
    const { state, errors } = plan(
      { do: "move", sessions: ["s1", "s4"], to: "Home" }, { do: "move", sessions: ["s2"], to: null },
      { do: "archive", sessions: ["s1", "s1"] }, { do: "unarchive", sessions: ["s3"] });
    expect(errors).toEqual([]);
    expect(state.sessionGroups).toEqual({ s1: "Home", s3: "Home", s4: "Home" });
    expect(state.archivedSessions).toEqual(["s1"]);
  });

  it("makes a group with sessions, and later actions see it", () => {
    const { state, errors } = plan({ do: "createGroup", group: " New / Sub ", sessions: ["s4"], color: "teal" }, { do: "move", sessions: ["s1"], to: "New" });
    expect(errors).toEqual([]);
    expect(state.sessionGroups).toMatchObject({ s4: "New/Sub", s1: "New" });
    expect(state.groupColors["New/Sub"]).toBe("sessionDesk.teal");
  });

  it("renames with subgroups, colors, order and desks", () => {
    const { state, renames } = plan({ do: "renameGroup", from: "Work", to: "Job" });
    expect(state.sessionGroups).toMatchObject({ s1: "Job", s2: "Job/Site" });
    expect(state.groupColors).toEqual({ Job: "charts.red", "Job/Site": "sessionDesk.teal" });
    expect(state.groupOrder).toEqual(["Job", "Home"]);
    expect(state.desks[0]).toMatchObject({ groups: ["Job"], colors: { Job: "sessionDesk.teal" } });
    expect(renames).toEqual([{ from: "Work", to: "Job" }]);
  });

  it("joins two groups only when told to", () => {
    expect(errorOf({ do: "renameGroup", from: "Home", to: "Work" })).toContain('"merge": true');
    expect(plan({ do: "renameGroup", from: "Home", to: "Work", merge: true }).state.sessionGroups.s3).toBe("Work");
  });

  it("orders groups with the same parent", () => {
    expect(plan({ do: "orderGroups", groups: ["Home"] }).state.groupOrder).toEqual(["Home", "Work"]);
    expect(errorOf({ do: "orderGroups", groups: ["Home", "Work/Site"] })).toContain("same parent");
  });

  it("colors a group in All or in one desk only", () => {
    const all = plan({ do: "colorGroup", group: "Work", color: null }).state;
    expect(all.groupColors.Work).toBeUndefined();
    expect(all.desks).toEqual(start().desks);
    const inDesk = plan({ do: "colorGroup", group: "Home", color: "Red", desk: "Rest" }).state;
    expect(inDesk.groupColors).toEqual(start().groupColors);
    expect(inDesk.desks[1].colors).toEqual({ ...start().groupColors, Home: "charts.red" });
  });

  it("makes and edits desks", () => {
    const { state, errors } = plan(
      { do: "createDesk", name: "Both", groups: ["Work", "Work/Site", "Home"], emoji: "🎯" },
      { do: "editDesk", desk: "Both", name: "All two", emoji: null }, { do: "editDesk", desk: "d2", colors: { Home: "Teal" } });
    expect(errors).toEqual([]);
    expect(state.desks[2]).toEqual({ id: "new-desk", name: "All two", groups: ["Work", "Home"], colors: start().groupColors });
    expect(state.desks[1].colors).toEqual({ Home: "sessionDesk.teal" });
  });

  it.each([
    [{ do: "delete", sessions: ["s1"] }, "Unknown action"],
    [{ do: "constructor" }, "Unknown action"],
    [{ do: "move", sessions: ["nope"], to: "Work" }, 'no session "nope"'],
    [{ do: "move", sessions: [], to: "Work" }, "at least one"],
    [{ do: "move", sessions: ["s1"], to: "Wrok" }, 'no group "Wrok"'],
    [{ do: "move", sessions: ["s1"] }, 'needs "to"'],
    [{ do: "archive", sessions: ["s1"], too: 1 }, 'does not take "too"'],
    [{ do: "createGroup", group: "Work", sessions: ["s1"] }, "already exists"],
    [{ do: "createGroup", group: " / ", sessions: ["s1"] }, "not a group name"],
    [{ do: "createGroup", group: "X", sessions: ["s1"], color: "Blurple" }, "Unknown color"],
    [{ do: "renameGroup", from: "Work", to: "Work/Deep" }, "inside itself"],
    [{ do: "createDesk", name: "Focus", groups: ["Work"] }, "already a desk"],
    [{ do: "editDesk", desk: "Focus" }, "something to change"],
    ["move", "must be an object"],
  ])("refuses %j", (action, message) => { expect(errorOf(action)).toContain(message); });

  it("points at every wrong action and does not touch the given state", () => {
    const given = start();
    const { errors } = planActions(given, [{ do: "x" }, { do: "move", sessions: ["s1"], to: "Home" }, { do: "y" }], ctx);
    expect(errors.map((e) => e.action)).toEqual([1, 3]);
    expect(given).toEqual(start());
    expect(planActions(given, [], ctx).errors).toHaveLength(1);
  });
});

describe("undoing", () => {
  const apply = (s: DeskState, changes: Parameters<typeof withChanges>[1]): DeskState => ({ ...s, ...withChanges(s, changes) });
  const same = (a: DeskState, b: DeskState) => expect(diffStates(a, b)).toEqual([]);

  it("goes back exactly, for every kind of action", () => {
    const { state } = plan(
      { do: "renameGroup", from: "Home", to: "Work", merge: true }, { do: "createGroup", group: "New", sessions: ["s4"], color: "Red" },
      { do: "archive", sessions: ["s1"] }, { do: "unarchive", sessions: ["s3"] }, { do: "orderGroups", groups: ["New", "Work"] },
      { do: "createDesk", name: "N", groups: ["New"] }, { do: "editDesk", desk: "Rest", name: "R2" });
    const changes = diffStates(start(), state);
    const after = apply(start(), changes);
    same(after, state);
    expect(notInPlace(after, changes)).toEqual([]);
    const back = undoOf(after, changes);
    expect(back.kept).toEqual([]);
    same(apply(after, back.changes), start());
  });

  it("keeps what was changed since", () => {
    const changes = diffStates(start(), plan({ do: "move", sessions: ["s1", "s4"], to: "Home" }).state);
    const later = apply(start(), changes);
    later.sessionGroups.s1 = "Work/Site";
    const back = undoOf(later, changes);
    expect(back.kept.map((c) => c.id)).toEqual(["s1"]);
    expect(apply(later, back.changes).sessionGroups).toEqual({ s1: "Work/Site", s2: "Work/Site", s3: "Home" });
  });
});
