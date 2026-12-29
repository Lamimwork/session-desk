import { isDeepStrictEqual } from "node:util";
import { colorsIn, renameInDesks, tidyGroups, withColor, type Desk } from "./desks";
import { allPaths, isWithin, normalizePath, parentPath, renameInAssignments, renameInOrder, renameKey, siblingsOf } from "./groupOrder";
import type { MementoLike } from "./types";

/** Everything Session Desk remembers, by its globalState key. */
export interface DeskState {
  sessionGroups: Record<string, string>;
  sessionNames: Record<string, string>;
  sessionEmojis: Record<string, string>;
  sessionColors: Record<string, string>;
  archivedSessions: string[];
  inProgressSessions: string[];
  unreadSessions: string[];
  groupEmojis: Record<string, string>;
  groupColors: Record<string, string>;
  groupTags: Record<string, string>;
  groupOrder: string[];
  desks: Desk[];
}

const MAPS = ["sessionGroups", "sessionNames", "sessionEmojis", "sessionColors", "groupEmojis", "groupColors", "groupTags"] as const;
const SETS = ["archivedSessions", "inProgressSessions", "unreadSessions"] as const;

export function readState(memento: Pick<MementoLike, "get">): DeskState {
  const state: Record<string, unknown> = { groupOrder: memento.get("groupOrder", []), desks: memento.get("desks", []) };
  for (const key of MAPS) state[key] = memento.get(key, {});
  for (const key of SETS) state[key] = memento.get(key, []);
  // A copy: the memento hands out its own objects.
  return JSON.parse(JSON.stringify(state)) as DeskState;
}

/** What changes when a group (with its subgroups) goes to a new path. Used by the menus and by the inbox. */
export function renameGroupIn(state: DeskState, from: string, to: string): Pick<DeskState,
  "sessionGroups" | "groupEmojis" | "groupColors" | "groupTags" | "groupOrder" | "desks"> {
  return {
    sessionGroups: renameInAssignments(state.sessionGroups, from, to),
    groupEmojis: renameKey(state.groupEmojis, from, to),
    groupColors: renameKey(state.groupColors, from, to),
    groupTags: renameKey(state.groupTags, from, to),
    groupOrder: renameInOrder(state.groupOrder, from, to),
    desks: renameInDesks(state.desks, from, to),
  };
}

// ---------- Changes: what a request did, one entry at a time, so it can be undone ----------

/** One entry of the state, before and after. A missing side means the entry did not exist. */
export interface Change {
  key: keyof DeskState;
  id: string;        // session id, group path or desk id; "" for groupOrder, which is one value
  before?: unknown;
  after?: unknown;
}

function entries(state: DeskState): Map<string, { key: keyof DeskState; id: string; value: unknown }> {
  const out = new Map<string, { key: keyof DeskState; id: string; value: unknown }>();
  const put = (key: keyof DeskState, id: string, value: unknown) => out.set(`${key}\n${id}`, { key, id, value });
  for (const key of MAPS) for (const [id, value] of Object.entries(state[key])) put(key, id, value);
  for (const key of SETS) for (const id of state[key]) put(key, id, true);
  for (const desk of state.desks) put("desks", desk.id, desk);
  put("groupOrder", "", state.groupOrder);
  return out;
}

export function diffStates(before: DeskState, after: DeskState): Change[] {
  const a = entries(before);
  const b = entries(JSON.parse(JSON.stringify(after)) as DeskState);
  const out: Change[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const { key, id } = (a.get(k) ?? b.get(k))!;
    const was = a.get(k)?.value;
    const is = b.get(k)?.value;
    if (!isDeepStrictEqual(was, is)) out.push({ key, id, before: was, after: is });
  }
  return out;
}

/** The changes whose "after" is not what the state holds. */
export function notInPlace(state: DeskState, changes: Change[]): Change[] {
  const now = entries(state);
  return changes.filter((c) => !isDeepStrictEqual(now.get(`${c.key}\n${c.id}`)?.value, c.after));
}

/** The keys to write so that each change's "after" is in place; everything else in them stays. */
export function withChanges(state: DeskState, changes: Change[]): Partial<DeskState> {
  const out: Record<string, unknown> = {};
  for (const { key, id, after } of changes) {
    const current = out[key] ?? state[key];
    if (key === "groupOrder") {
      out[key] = after;
    } else if (key === "desks") {
      const desks = current as Desk[];
      out[key] = after === undefined ? desks.filter((d) => d.id !== id)
        : desks.some((d) => d.id === id) ? desks.map((d) => (d.id === id ? after : d))
          : [...desks, after];
    } else if (Array.isArray(current)) {
      const rest = (current as string[]).filter((x) => x !== id);
      out[key] = after === undefined ? rest : [...rest, id];
    } else {
      const { [id]: _old, ...rest } = current as Record<string, unknown>;
      out[key] = after === undefined ? rest : { ...rest, [id]: after };
    }
  }
  return out as Partial<DeskState>;
}

/** The way back: only for entries still as the request left them. The others were changed since, and stay. */
export function undoOf(state: DeskState, changes: Change[]): { changes: Change[]; kept: Change[] } {
  const kept = notInPlace(state, changes);
  return {
    kept,
    changes: changes.filter((c) => !kept.includes(c)).map((c) => ({ key: c.key, id: c.id, before: c.after, after: c.before })),
  };
}

// ---------- Actions: what a request may ask for ----------

export interface ActionContext {
  knownSessions: Set<string>;
  colors: { label: string; value: string }[];
  newId: () => string;
}

export interface Plan {
  state: DeskState;
  summary: string[];
  errors: { action: number; message: string }[];   // action: position in the list, from 1
  renames: { from: string; to: string }[];
}

type Raw = Record<string, unknown>;

/** Fields each action takes. Anything else is an error, so a typo is never ignored in silence. */
const FIELDS: Record<string, { needs: string[]; may?: string[] }> = {
  move: { needs: ["sessions", "to"] },
  archive: { needs: ["sessions"] },
  unarchive: { needs: ["sessions"] },
  createGroup: { needs: ["group", "sessions"], may: ["color"] },
  renameGroup: { needs: ["from", "to"], may: ["merge"] },
  orderGroups: { needs: ["groups"] },
  colorGroup: { needs: ["group", "color"], may: ["desk"] },
  createDesk: { needs: ["name", "groups"], may: ["emoji", "colors"] },
  editDesk: { needs: ["desk"], may: ["name", "groups", "emoji", "colors"] },
};
const MAX_ACTIONS = 500;
const MAX_NAME = 200;

function fail(message: string): never { throw new Error(message); }

function text(v: unknown, field: string): string {
  if (typeof v !== "string" || !v.trim()) fail(`"${field}" must be a non-empty text.`);
  if (v.length > MAX_NAME || /[\u0000-\u001f]/.test(v)) fail(`"${field}" is too long or has control characters.`);
  return v.trim();
}

function groupPath(v: unknown, field: string): string {
  return normalizePath(text(v, field)) || fail(`"${field}" is not a group name.`);
}

function list(v: unknown, field: string): unknown[] {
  if (!Array.isArray(v) || v.length === 0) fail(`"${field}" must be a list with at least one item.`);
  return v;
}

/**
 * Work out a request on a copy of the state. Each action sees the result of the
 * ones before it. The caller applies the plan only when there are no errors.
 */
export function planActions(start: DeskState, actions: unknown, ctx: ActionContext): Plan {
  const plan: Plan = { state: start, summary: [], errors: [], renames: [] };
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > MAX_ACTIONS) {
    plan.errors.push({ action: 0, message: `"actions" must be a list of 1 to ${MAX_ACTIONS} actions.` });
    return plan;
  }
  actions.forEach((raw, i) => {
    try {
      const { changes, summary, rename } = runAction(plan.state, raw, ctx);
      plan.state = { ...plan.state, ...changes };
      plan.summary.push(summary);
      if (rename) plan.renames.push(rename);
    } catch (e) {
      plan.errors.push({ action: i + 1, message: e instanceof Error ? e.message : String(e) });
    }
  });
  return plan;
}

function runAction(state: DeskState, raw: unknown, ctx: ActionContext):
  { changes: Partial<DeskState>; summary: string; rename?: { from: string; to: string } } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("An action must be an object.");
  const a = raw as Raw;
  const name = typeof a.do === "string" ? a.do : "";
  if (!Object.prototype.hasOwnProperty.call(FIELDS, name)) {
    fail(`Unknown action "${name}". Known: ${Object.keys(FIELDS).join(", ")}.`);
  }
  const { needs, may = [] } = FIELDS[name];
  for (const f of needs) if (a[f] === undefined) fail(`"${name}" needs "${f}".`);
  for (const f of Object.keys(a)) if (f !== "do" && !needs.includes(f) && !may.includes(f)) fail(`"${name}" does not take "${f}".`);

  const paths = allPaths(Object.values(state.sessionGroups));
  const existing = (v: unknown, field: string): string => {
    const g = groupPath(v, field);
    return paths.includes(g) ? g : fail(`There is no group "${g}". A group exists while it holds a session; use createGroup to make one.`);
  };
  const sessions = (): string[] => [...new Set(list(a.sessions, "sessions").map((id) =>
    typeof id === "string" && ctx.knownSessions.has(id) ? id : fail(`There is no session "${String(id)}".`)))];
  const color = (v: unknown): string => {
    if (v === null) return "";
    const found = ctx.colors.find((c) => c.value === v || (typeof v === "string" && c.label.toLowerCase() === v.toLowerCase()));
    return found?.value ?? fail(`Unknown color "${String(v)}". Known: ${ctx.colors.map((c) => c.label).join(", ")}; null for none.`);
  };
  const colorMap = (v: unknown): Record<string, string> => {
    if (!v || typeof v !== "object" || Array.isArray(v)) fail(`"colors" must be an object: group → color.`);
    return Object.fromEntries(Object.entries(v as Raw).map(([g, c]) => [existing(g, "colors"), color(c)]).filter(([, c]) => c));
  };
  const findDesk = (v: unknown): Desk => {
    const wanted = text(v, "desk");
    const byId = state.desks.find((d) => d.id === wanted);
    if (byId) return byId;
    const named = state.desks.filter((d) => d.name === wanted);
    if (named.length > 1) fail(`More than one desk is called "${wanted}"; use its id.`);
    return named[0] ?? fail(`There is no desk "${wanted}".`);
  };
  const assign = (ids: string[], to: string | undefined) => {
    const next = { ...state.sessionGroups };
    for (const id of ids) { if (to) next[id] = to; else delete next[id]; }
    return next;
  };
  const withGroupColor = (group: string, value: string): Record<string, string> => {
    const { [group]: _old, ...rest } = state.groupColors;
    return value ? { ...rest, [group]: value } : rest;
  };
  const n = (ids: string[]) => `${ids.length} session${ids.length === 1 ? "" : "s"}`;

  switch (name) {
    case "move": {
      const ids = sessions();
      const to = a.to === null ? undefined : existing(a.to, "to");
      return { changes: { sessionGroups: assign(ids, to) }, summary: to ? `Moved ${n(ids)} to "${to}"` : `Took ${n(ids)} out of their groups` };
    }
    case "archive": {
      const ids = sessions();
      return { changes: { archivedSessions: [...new Set([...state.archivedSessions, ...ids])] }, summary: `Archived ${n(ids)}` };
    }
    case "unarchive": {
      const ids = sessions();
      return { changes: { archivedSessions: state.archivedSessions.filter((id) => !ids.includes(id)) }, summary: `Unarchived ${n(ids)}` };
    }
    case "createGroup": {
      const group = groupPath(a.group, "group");
      if (paths.includes(group)) fail(`The group "${group}" already exists; use move.`);
      const ids = sessions();
      return {
        changes: {
          sessionGroups: assign(ids, group),
          ...(a.color !== undefined && { groupColors: withGroupColor(group, color(a.color)) }),
        },
        summary: `Created "${group}" with ${n(ids)}`,
      };
    }
    case "renameGroup": {
      const from = existing(a.from, "from");
      const to = groupPath(a.to, "to");
      if (a.merge !== undefined && typeof a.merge !== "boolean") fail(`"merge" must be true or false.`);
      if (to === from) fail(`"from" and "to" are the same group.`);
      if (isWithin(to, from)) fail(`"${from}" can't go inside itself or one of its subgroups.`);
      const merging = paths.includes(to);
      if (merging && a.merge !== true) fail(`The group "${to}" already exists. To join the two, add "merge": true.`);
      return {
        changes: renameGroupIn(state, from, to),
        summary: merging ? `Merged "${from}" into "${to}"` : `Renamed "${from}" to "${to}"`,
        rename: { from, to },
      };
    }
    case "orderGroups": {
      const groups = list(a.groups, "groups").map((g) => existing(g, "groups"));
      if (new Set(groups).size !== groups.length) fail(`"groups" repeats a group.`);
      if (groups.some((g) => parentPath(g) !== parentPath(groups[0]))) fail("Only groups with the same parent can be ordered together.");
      const siblings = siblingsOf(groups[0], paths, state.groupOrder);
      const shown = [...groups, ...siblings.filter((g) => !groups.includes(g))];
      return {
        changes: { groupOrder: [...shown, ...state.groupOrder.filter((g) => !shown.includes(g))] },
        summary: `Ordered ${groups.map((g) => `"${g}"`).join(", ")}`,
      };
    }
    case "colorGroup": {
      const group = existing(a.group, "group");
      const value = color(a.color);
      const label = ctx.colors.find((c) => c.value === value)?.label ?? "no color";
      if (a.desk === undefined) {
        return { changes: { groupColors: withGroupColor(group, value) }, summary: `Colored "${group}": ${label}` };
      }
      const desk = findDesk(a.desk);
      const next = withColor(desk, group, value, state.groupColors);
      return {
        changes: { desks: state.desks.map((d) => (d.id === desk.id ? next : d)) },
        summary: `Colored "${group}" in the desk "${desk.name}": ${label}`,
      };
    }
    default: {
      // createDesk and editDesk
      const old = name === "editDesk" ? findDesk(a.desk) : undefined;
      if (old && Object.keys(a).length === 2) fail(`"editDesk" needs something to change: name, groups, emoji or colors.`);
      const deskName = a.name === undefined ? old!.name : text(a.name, "name");
      if (state.desks.some((d) => d.name === deskName && d.id !== old?.id)) fail(`There is already a desk called "${deskName}".`);
      const desk: Desk = {
        ...(old ?? { id: ctx.newId() }),
        name: deskName,
        groups: a.groups === undefined ? old!.groups : tidyGroups(list(a.groups, "groups").map((g) => existing(g, "groups"))),
        // Like the menus: a new desk starts with a copy of All's colors.
        colors: a.colors === undefined ? (old ? old.colors : { ...colorsIn(undefined, state.groupColors) }) : colorMap(a.colors),
      };
      if (a.emoji === null) delete desk.emoji;
      else if (a.emoji !== undefined) desk.emoji = text(a.emoji, "emoji");
      return {
        changes: { desks: old ? state.desks.map((d) => (d.id === old.id ? desk : d)) : [...state.desks, desk] },
        summary: old ? `Edited the desk "${desk.name}"` : `Created the desk "${desk.name}"`,
      };
    }
  }
}
