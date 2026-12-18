import type { SessionMeta, SessionGroup } from "./types";
import { sortGroups, allPaths, parentPath } from "./groupOrder";

export type DateBucket = "today" | "yesterday" | "prev7" | "prev30" | "older";

const DAY_MS = 86_400_000;

/** Classify a file mtime into a date bucket relative to nowMs (local calendar day). */
export function bucketOf(mtimeMs: number, nowMs: number): DateBucket {
  const d = new Date(nowMs);
  const startOfToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (mtimeMs >= startOfToday) return "today";
  if (mtimeMs >= startOfToday - DAY_MS) return "yesterday";
  if (mtimeMs >= startOfToday - 7 * DAY_MS) return "prev7";
  if (mtimeMs >= startOfToday - 30 * DAY_MS) return "prev30";
  return "older";
}

const DATE_GROUPS: { key: DateBucket; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "prev7", label: "Previous 7 Days" },
  { key: "prev30", label: "Previous 30 Days" },
  { key: "older", label: "Older" },
];

/**
 * Build an ordered list of groups. Archived sessions are removed from the normal
 * groups and collected into a trailing "Archived" group. If any session has a custom group,
 * switch to group mode (custom groups in the user's order, then Ungrouped); otherwise use
 * date buckets. Items within every group are mtime-descending.
 */
export function buildGroups(
  sessions: SessionMeta[],
  nowMs: number,
  groupOf: (sessionId: string) => string | undefined = () => undefined,
  archived: Set<string> = new Set<string>(),
  groupOrder: string[] = [],
): SessionGroup[] {
  const sorted = [...sessions].sort((a, b) => b.mtimeMs - a.mtimeMs);
  const live = sorted.filter((s) => !archived.has(s.sessionId));
  const groups: SessionGroup[] = [];
  const rest = live;

  if (rest.some((s) => groupOf(s.sessionId))) {
    groups.push(...groupTree(rest, groupOf, groupOrder, (path, inGroup) => ({ key: `group:${path}`, label: path, items: inGroup })));
    const ungrouped = rest.filter((s) => !groupOf(s.sessionId));
    if (ungrouped.length > 0) groups.push({ key: "ungrouped", label: "Ungrouped", items: ungrouped });
  } else {
    for (const { key, label } of DATE_GROUPS) {
      const items = rest.filter((s) => bucketOf(s.mtimeMs, nowMs) === key);
      if (items.length > 0) groups.push({ key, label, items });
    }
  }

  const archivedItems = sorted.filter((s) => archived.has(s.sessionId));
  if (archivedItems.length > 0) groups.push({ key: "archived", label: "Archived", items: archivedItems });

  return groups;
}

/** Split sessions into date buckets (Today, Yesterday, …), omitting empty ones. */
export function byDate(sessions: SessionMeta[], nowMs: number): SessionGroup[] {
  const sorted = [...sessions].sort((a, b) => b.mtimeMs - a.mtimeMs);
  const out: SessionGroup[] = [];
  for (const { key, label } of DATE_GROUPS) {
    const items = sorted.filter((s) => bucketOf(s.mtimeMs, nowMs) === key);
    if (items.length > 0) out.push({ key, label, items });
  }
  return out;
}

/** A section of the tree. `closed` holds a custom group's sessions that are not open. */
export interface Section extends SessionGroup {
  closed?: SessionMeta[];
  subgroups?: Section[];
}

/**
 * Custom groups as a tree. A group path "A/B" is group B inside group A; parents
 * that hold only subgroups are shown too. Siblings follow the user's order, new
 * ones alphabetically. `make` builds a group from the sessions directly in it.
 */
function groupTree<T extends SessionGroup>(
  sessions: SessionMeta[],
  groupOf: (sessionId: string) => string | undefined,
  groupOrder: string[],
  make: (path: string, inGroup: SessionMeta[]) => T,
): T[] {
  const assigned = sessions.map((s) => groupOf(s.sessionId)).filter((g): g is string => !!g);
  const paths = allPaths(assigned);
  const build = (parent: string | undefined): T[] =>
    sortGroups(paths.filter((p) => parentPath(p) === parent), groupOrder).map((path) => {
      const node = make(path, sessions.filter((s) => groupOf(s.sessionId) === path));
      const subgroups = build(path);
      if (subgroups.length > 0) node.subgroups = subgroups;
      return node;
    });
  return build(undefined);
}

/**
 * Build the tree when Claude Code's live registry is available, so open and
 * closed sessions can be told apart:
 * - each custom group (in the user's order, new ones alphabetically) with its open sessions, closed ones in `closed`,
 *   and its subgroups (paths "Parent/Child") in `subgroups`;
 * - Ungrouped: open sessions with no group;
 * - History: closed sessions with no group;
 * - Archived, last.
 * A session in `inProgress` stays with the open ones even when closed, so it is
 * never tucked into "Closed" or History. Empty sections are omitted. Items are mtime-descending.
 */
export function buildSections(
  sessions: SessionMeta[],
  isOpenSession: (sessionId: string) => boolean,
  groupOf: (sessionId: string) => string | undefined = () => undefined,
  archived: Set<string> = new Set<string>(),
  groupOrder: string[] = [],
  inProgress: Set<string> = new Set<string>(),
): Section[] {
  const sorted = [...sessions].sort((a, b) => b.mtimeMs - a.mtimeMs);
  const rest = sorted.filter((s) => !archived.has(s.sessionId));
  const out: Section[] = [];
  const isOpen = (id: string) => isOpenSession(id) || inProgress.has(id);
  out.push(...groupTree<Section>(rest, groupOf, groupOrder, (path, inGroup) => ({
    key: `group:${path}`,
    label: path,
    items: inGroup.filter((s) => isOpen(s.sessionId)),
    closed: inGroup.filter((s) => !isOpen(s.sessionId)),
  })));

  const ungrouped = rest.filter((s) => !groupOf(s.sessionId));
  const openUngrouped = ungrouped.filter((s) => isOpen(s.sessionId));
  if (openUngrouped.length > 0) out.push({ key: "ungrouped", label: "Ungrouped", items: openUngrouped });
  const history = ungrouped.filter((s) => !isOpen(s.sessionId));
  if (history.length > 0) out.push({ key: "history", label: "History", items: history });

  const archivedItems = sorted.filter((s) => archived.has(s.sessionId));
  if (archivedItems.length > 0) out.push({ key: "archived", label: "Archived", items: archivedItems });

  return out;
}

/** The sessions with an unread reply, archived ones included, newest first. */
export function unreadSessions(sessions: SessionMeta[], unread: Set<string>): SessionMeta[] {
  return sessions.filter((s) => unread.has(s.sessionId)).sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/**
 * Sessions to archive in bulk: not used for more than `days` days, and not
 * open, in progress or already archived.
 */
export function staleSessions(
  sessions: SessionMeta[],
  days: number,
  nowMs: number,
  isOpen: (sessionId: string) => boolean,
  inProgress: Set<string>,
  archived: Set<string>,
): SessionMeta[] {
  const cutoff = nowMs - days * DAY_MS;
  return sessions.filter((s) =>
    s.mtimeMs < cutoff && !isOpen(s.sessionId) && !inProgress.has(s.sessionId) && !archived.has(s.sessionId));
}
