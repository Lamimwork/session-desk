import type { SessionMeta } from "./types";
import type { NameStore } from "./nameStore";
import type { SessionStores } from "./sessionStores";
import { leafName } from "./groupOrder";

/** The name shown for a session: custom name, else auto title, else its id. */
export function displayName(meta: SessionMeta, names: NameStore): string {
  return names.get(meta.sessionId) || meta.title || meta.sessionId;
}

/** Full tree label: `[colorDot][emoji] name`. */
export function sessionLabel(meta: SessionMeta, stores: SessionStores): string {
  const name = displayName(meta, stores.names);
  const prefix = [stores.colors.get(meta.sessionId), stores.emojis.get(meta.sessionId)].filter(Boolean).join("");
  return prefix ? `${prefix} ${name}` : name;
}

/**
 * Custom group header label: `[emoji] NAME`. Capitals set folders apart from sessions,
 * since a tree item can't change its font. A subgroup ("Parent/Child") shows only its own name.
 */
export function groupLabel(path: string, stores: SessionStores): string {
  const emoji = stores.groupEmojis.get(path);
  const name = leafName(path).toLocaleUpperCase();
  return emoji ? `${emoji} ${name}` : name;
}
