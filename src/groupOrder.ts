/**
 * Custom groups are shown in a user-chosen order. The saved order lists group
 * names; groups not in it (new ones) follow, alphabetically.
 */
export function sortGroups(names: string[], order: string[]): string[] {
  const rank = new Map(order.map((n, i) => [n, i]));
  return [...names].sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.localeCompare(b);
  });
}

/** Collapsed groups go above the others; within each part the order is kept. */
export function collapsedFirst<T>(groups: T[], isCollapsed: (group: T) => boolean): T[] {
  return [...groups.filter((g) => isCollapsed(g)), ...groups.filter((g) => !isCollapsed(g))];
}

/**
 * Move `name` one step up (-1) or down (+1), trading places with the next group
 * that is a peer. Collapsed and expanded groups are drawn apart, so a group only
 * trades places with one in the same state; otherwise the move would not show.
 */
export function moveGroupBy(shown: string[], name: string, delta: -1 | 1, isPeer: (other: string) => boolean = () => true): string[] {
  const i = shown.indexOf(name);
  let j = i + delta;
  while (i >= 0 && j >= 0 && j < shown.length && !isPeer(shown[j])) j += delta;
  if (i < 0 || j < 0 || j >= shown.length) return shown;
  const out = [...shown];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** Move `name` to the position of `target` (drag and drop). */
export function moveGroupTo(shown: string[], name: string, target: string): string[] {
  const from = shown.indexOf(name);
  const to = shown.indexOf(target);
  if (from < 0 || to < 0 || from === to) return shown;
  const out = [...shown];
  out.splice(from, 1);
  out.splice(to, 0, name);
  return out;
}

/** Separator between a group and its subgroup: "Parent/Child". */
export const SEP = "/";

/** Clean a typed group path: trim each part, drop empty parts. "" when nothing is left. */
export function normalizePath(path: string): string {
  return path.split(SEP).map((p) => p.trim()).filter(Boolean).join(SEP);
}

/** The group's own name, the last part of its path. */
export function leafName(path: string): string {
  const i = path.lastIndexOf(SEP);
  return i < 0 ? path : path.slice(i + 1);
}

/** The parent group's path, or undefined for a top-level group. */
export function parentPath(path: string): string | undefined {
  const i = path.lastIndexOf(SEP);
  return i < 0 ? undefined : path.slice(0, i);
}

/** A path and all its ancestors: "A/B/C" -> ["A", "A/B", "A/B/C"]. */
export function withAncestors(path: string): string[] {
  const parts = path.split(SEP);
  return parts.map((_, i) => parts.slice(0, i + 1).join(SEP));
}

/** True when `path` is `root` or inside it. */
export function isWithin(path: string, root: string): boolean {
  return path === root || path.startsWith(root + SEP);
}

/** Every group path in use, including parents that hold only subgroups. */
export function allPaths(assigned: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const g of assigned) for (const p of withAncestors(g)) out.add(p);
  return [...out];
}

/** The groups shown next to `path` (same parent), in display order. */
export function siblingsOf(path: string, paths: string[], order: string[]): string[] {
  const parent = parentPath(path);
  return sortGroups(paths.filter((p) => parentPath(p) === parent), order);
}

/** Move `path` (and its subgroups) from `from` to `to`; other paths are returned unchanged. */
export function renamePath(path: string, from: string, to: string): string {
  return isWithin(path, from) ? to + path.slice(from.length) : path;
}

/** Rename a group in a sessionId -> group map. Subgroups move with it; renaming onto an existing group merges them. */
export function renameInAssignments(map: Record<string, string>, from: string, to: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, g] of Object.entries(map)) out[id] = renamePath(g, from, to);
  return out;
}

/** Move a group's per-group values (emoji, color), and its subgroups', to the new name. An existing value under the new name wins. */
export function renameKey(map: Record<string, string>, from: string, to: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) if (!isWithin(k, from)) out[k] = v;
  for (const [k, v] of Object.entries(map)) {
    if (!isWithin(k, from)) continue;
    const nk = renamePath(k, from, to);
    if (!(nk in out)) out[nk] = v;
  }
  return out;
}

/** Rename a group (and its subgroups) in the saved order, keeping their places. Merging drops the old entries. */
export function renameInOrder(order: string[], from: string, to: string): string[] {
  const kept = new Set(order.filter((n) => !isWithin(n, from)));
  const out: string[] = [];
  for (const n of order) {
    if (!isWithin(n, from)) { out.push(n); continue; }
    const nn = renamePath(n, from, to);
    if (!kept.has(nn) && !out.includes(nn)) out.push(nn);
  }
  return out;
}
