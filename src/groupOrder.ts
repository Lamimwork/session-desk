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

/** Move `name` one step up (-1) or down (+1) in the displayed order. */
export function moveGroupBy(shown: string[], name: string, delta: -1 | 1): string[] {
  const i = shown.indexOf(name);
  const j = i + delta;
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

/** Rename a group in a sessionId -> group map. Renaming onto an existing group merges them. */
export function renameInAssignments(map: Record<string, string>, from: string, to: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, g] of Object.entries(map)) out[id] = g === from ? to : g;
  return out;
}

/** Move a group's per-group value (emoji, color) to its new name. An existing value under the new name wins. */
export function renameKey(map: Record<string, string>, from: string, to: string): Record<string, string> {
  const out = { ...map };
  if (from in out) {
    if (!(to in out)) out[to] = out[from];
    delete out[from];
  }
  return out;
}

/** Rename a group in the saved order, keeping its place. Merging drops the old entry. */
export function renameInOrder(order: string[], from: string, to: string): string[] {
  if (order.includes(to)) return order.filter((n) => n !== from);
  return order.map((n) => (n === from ? to : n));
}
