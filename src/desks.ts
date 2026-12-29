import type { MementoLike, SessionMeta } from "./types";
import { isWithin, renameKey, renamePath, withAncestors } from "./groupOrder";

/**
 * A desk: a named set of groups. It only filters what the sidebar shows; the
 * sessions and their groups are not touched by making, editing or deleting one.
 */
export interface Desk {
  id: string;
  name: string;
  emoji?: string;
  groups: string[];    // group paths; each brings its subgroups along
  tasksFile?: string;  // undefined: the file in the settings; "": no tasks; else this desk's own file
  /** The desk's own group colors, by group path. Undefined: it still follows All's (until one is changed in the desk). */
  colors?: Record<string, string>;
}

/** Drop repeated groups and those already covered by another one in the list. */
export function tidyGroups(groups: string[]): string[] {
  const unique = [...new Set(groups)];
  return unique.filter((g) => !unique.some((other) => other !== g && isWithin(g, other)));
}

/** Whether a group is shown in a desk. With no desk (All), every group is. */
export function groupInDesk(desk: Desk | undefined, group: string): boolean {
  return !desk || desk.groups.some((g) => isWithin(group, g));
}

/**
 * The sessions a desk shows: those in its groups, archived ones included, and
 * the open ones with no group, so a new conversation is never out of sight.
 */
export function sessionsInDesk<T extends Pick<SessionMeta, "sessionId">>(
  sessions: T[],
  desk: Desk | undefined,
  groupOf: (sessionId: string) => string | undefined,
  isLoose: (sessionId: string) => boolean,
): T[] {
  if (!desk) return sessions;
  return sessions.filter((s) => {
    const group = groupOf(s.sessionId);
    return group ? groupInDesk(desk, group) : isLoose(s.sessionId);
  });
}

/** The group colors to draw: the desk's own, else All's. */
export function colorsIn(desk: Desk | undefined, all: Record<string, string>): Record<string, string> {
  return desk?.colors ?? all;
}

/** Set ("" clears) a group's color in a desk only: All's colors are copied first if the desk had none of its own. */
export function withColor(desk: Desk, group: string, color: string, all: Record<string, string>): Desk {
  const { [group]: _old, ...rest } = colorsIn(desk, all);
  return { ...desk, colors: color ? { ...rest, [group]: color } : rest };
}

/** Follow a group that was renamed or moved, in every desk. */
export function renameInDesks(desks: Desk[], from: string, to: string): Desk[] {
  return desks.map((d) => ({
    ...d,
    groups: tidyGroups(d.groups.map((g) => renamePath(g, from, to))),
    ...(d.colors && { colors: renameKey(d.colors, from, to) }),
  }));
}

/**
 * A group made while a desk is on screen joins that desk, or it would vanish as
 * soon as it is created. `before` holds the group paths that existed until then:
 * a group placed inside an existing one stays wherever that one is.
 */
export function withNewGroup(desk: Desk, path: string, before: string[]): Desk {
  const [top] = withAncestors(path);
  if (before.includes(top) || groupInDesk(desk, path)) return desk;
  return { ...desk, groups: tidyGroups([...desk.groups, top]) };
}

/** A desk's emoji: its own, else the one of its only group. */
export function deskEmoji(desk: Desk, groupEmoji: (group: string) => string | undefined): string | undefined {
  return desk.emoji || (desk.groups.length === 1 ? groupEmoji(desk.groups[0]) : undefined);
}

export function deskLabel(desk: Desk, groupEmoji: (group: string) => string | undefined): string {
  const emoji = deskEmoji(desk, groupEmoji);
  return emoji ? `${emoji} ${desk.name}` : desk.name;
}

/** The note next to the view's title: "🔥 Relance · 2 unread elsewhere · unread only". */
export function viewNote(label: string | undefined, unreadElsewhere: number, onlyUnread: boolean): string | undefined {
  const parts = [
    label,
    label && unreadElsewhere ? `${unreadElsewhere} unread elsewhere` : undefined,
    onlyUnread ? "unread only" : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/** The desks are shared by every window; which one is on screen is kept per workspace folder. */
export class DeskStore {
  constructor(private readonly shared: MementoLike, private readonly local: MementoLike) {}

  list(): Desk[] { return this.shared.get<Desk[]>("desks", []); }
  async replaceAll(desks: Desk[]): Promise<void> { await this.shared.update("desks", desks); }

  /** The desk on screen, or undefined for All (also when it was deleted in another window). */
  active(): Desk | undefined {
    const id = this.local.get<string>("activeDesk", "");
    return this.list().find((d) => d.id === id);
  }
  async activate(id: string | undefined): Promise<void> { await this.local.update("activeDesk", id ?? ""); }

  /** Add a desk, or replace the one with the same id. */
  async save(desk: Desk): Promise<void> {
    const desks = this.list();
    await this.replaceAll(desks.some((d) => d.id === desk.id)
      ? desks.map((d) => (d.id === desk.id ? desk : d))
      : [...desks, desk]);
  }
  async remove(id: string): Promise<void> { await this.replaceAll(this.list().filter((d) => d.id !== id)); }
}
