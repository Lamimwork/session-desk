import type { MementoLike } from "./types";
import { KeyedStore } from "./keyedStore";
import { SetStore } from "./setStore";
import { NameStore } from "./nameStore";
import type { DeskStore } from "./desks";

export class EmojiStore extends KeyedStore {
  constructor(memento: MementoLike) { super(memento, "sessionEmojis"); }
}
export class ColorStore extends KeyedStore {
  constructor(memento: MementoLike) { super(memento, "sessionColors"); }
}
export class GroupStore extends KeyedStore {
  constructor(memento: MementoLike) { super(memento, "sessionGroups"); }
}
export class ArchiveStore extends SetStore {
  constructor(memento: MementoLike) { super(memento, "archivedSessions"); }
}
/** Sessions marked as holding work in progress: highlighted where they are, never faded or tucked away. */
export class InProgressStore extends SetStore {
  constructor(memento: MementoLike) { super(memento, "inProgressSessions"); }
}
/** Sessions that finished a reply the user has not opened yet. */
export class UnreadStore extends SetStore {
  constructor(memento: MementoLike) { super(memento, "unreadSessions"); }
}
/** Per-group look, keyed by group name. */
export class GroupEmojiStore extends KeyedStore {
  constructor(memento: MementoLike) { super(memento, "groupEmojis"); }
}
export class GroupColorStore extends KeyedStore {
  constructor(memento: MementoLike) { super(memento, "groupColors"); }
}
/** The tasks-file tag a group is linked to, when it differs from the group's name. */
export class GroupTagStore extends KeyedStore {
  constructor(memento: MementoLike) { super(memento, "groupTags"); }
}

/** The user-chosen order of custom groups (group names, top to bottom). */
export class GroupOrderStore {
  constructor(private readonly memento: MementoLike) {}
  list(): string[] { return this.memento.get<string[]>("groupOrder", []); }
  async set(order: string[]): Promise<void> { await this.memento.update("groupOrder", order); }
}

/** All per-session stores, passed together to the tree and commands. */
export interface SessionStores {
  inProgress: InProgressStore;
  names: NameStore;
  emojis: EmojiStore;
  colors: ColorStore;
  groups: GroupStore;
  archive: ArchiveStore;
  unread: UnreadStore;
  groupEmojis: GroupEmojiStore;
  groupColors: GroupColorStore;
  groupOrder: GroupOrderStore;
  groupTags: GroupTagStore;
  desks: DeskStore;
}
