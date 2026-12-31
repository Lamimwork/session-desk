import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("vscode", () => {
  class EventEmitter {
    private listeners: ((x: unknown) => void)[] = [];
    event = (l: (x: unknown) => void) => { this.listeners.push(l); return { dispose() {} }; };
    fire(x: unknown) { this.listeners.forEach((l) => l(x)); }
  }
  class TreeItem { constructor(public label: string, public collapsibleState: number) {} }
  class ThemeIcon { constructor(public id: string, public color?: unknown) {} }
  class ThemeColor { constructor(public id: string) {} }
  class FileDecoration { constructor(public badge?: string, public tooltip?: string, public color?: unknown) {} }
  class MarkdownString { appendText() { return this; } appendMarkdown() { return this; } }
  return {
    EventEmitter, TreeItem, ThemeIcon, ThemeColor, MarkdownString, FileDecoration,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    Uri: { from: (x: unknown) => x },
    workspace: { getConfiguration: () => ({ get: (_k: string, d: unknown) => d }) },
  };
});

import { SessionsTreeProvider } from "../src/treeProvider";
import { SessionDecorations, COLLAPSED_COLOR, GROUP_COLORS, groupUri, sessionUri } from "../src/decorations";
import * as S from "../src/sessionStores";
import { DeskStore } from "../src/desks";
import { NameStore } from "../src/nameStore";
import type { MementoLike, SessionMeta } from "../src/types";
import type { LiveStatus } from "../src/liveStatus";

async function setup(groups: Record<string, string>) {
  const map = new Map<string, unknown>();
  const m = {
    get: (k: string, d: unknown) => (map.has(k) ? map.get(k) : d),
    update: async (k: string, v: unknown) => { map.set(k, v); },
  } as unknown as MementoLike;
  const stores: S.SessionStores = {
    inProgress: new S.InProgressStore(m), names: new NameStore(m), emojis: new S.EmojiStore(m), colors: new S.ColorStore(m),
    groups: new S.GroupStore(m), archive: new S.ArchiveStore(m), unread: new S.UnreadStore(m), groupEmojis: new S.GroupEmojiStore(m),
    groupColors: new S.GroupColorStore(m), groupOrder: new S.GroupOrderStore(m), groupTags: new S.GroupTagStore(m),
    desks: new DeskStore(m, m),
  };
  await stores.groups.replaceAll(groups);
  const metas = [...Object.keys(groups), "loose"].map((id, i) => ({ sessionId: id, title: id, mtimeMs: i + 1 }) as unknown as SessionMeta);
  const live = new Map(metas.map((s) => [s.sessionId, { state: "idle" } as unknown as LiveStatus]));
  const titles = { fill: async (x: SessionMeta[]) => x } as never;
  return { stores, provider: new SessionsTreeProvider(async () => metas, stores, () => 10, () => live, titles) };
}
type AnyNode = { key?: string; kind: string; meta?: SessionMeta };
const keys = (nodes: unknown[]) => (nodes as AnyNode[]).map((n) => n.key ?? n.meta?.sessionId);

describe("SessionsTreeProvider", () => {
  it("puts collapsed groups first, at the top and inside their parent", async () => {
    const { provider } = await setup({ s1: "A", s2: "B", s3: "C", s4: "C/x", s5: "C/y" });
    expect(keys(await provider.getChildren())).toEqual(["group:A", "group:B", "group:C", "ungrouped"]);
    provider.setGroupExpanded("group:B", false);
    provider.setGroupExpanded("ungrouped", false);
    provider.setGroupExpanded("group:C/y", false);
    const root = await provider.getChildren();
    expect(keys(root)).toEqual(["group:B", "group:A", "group:C", "ungrouped"]);
    expect(keys(await provider.getChildren(root[2]))).toEqual(["group:C/y", "group:C/x", "s3"]);
  });

  it("fades a collapsed group, name and icon, and gives its color back when expanded", async () => {
    const { provider, stores } = await setup({ s1: "A/x y" });
    await stores.groupColors.set("A/x y", "charts.red");
    const decorations = new SessionDecorations(stores, undefined, undefined, (g) => !provider.isGroupExpanded(g));
    provider.onDidChangeTreeData(() => decorations.refresh());
    let sent = 0;
    decorations.onDidChangeFileDecorations(() => { sent++; });
    const uri = groupUri("A/x y");
    const colors = async () => {
      const [parent] = await provider.getChildren();
      const [node] = await provider.getChildren(parent);
      const icon = provider.getTreeItem(node).iconPath as { color?: { id: string } };
      return [decorations.provideFileDecoration(uri)?.color?.id, icon.color?.id];
    };
    expect(await colors()).toEqual(["charts.red", "charts.red"]);
    provider.setGroupExpanded("group:A/x y", false);
    expect(sent).toBe(1);
    expect(await colors()).toEqual([COLLAPSED_COLOR, COLLAPSED_COLOR]);
    provider.setGroupExpanded("group:A/x y", true);
    expect(await colors()).toEqual(["charts.red", "charts.red"]);
  });

  it("shows only the desk's groups and the open loose sessions, and counts the unread left out", async () => {
    const { provider, stores } = await setup({ s1: "A", s2: "B", s3: "C/x" });
    const elsewhere: number[] = [];
    provider.onDidDraw((n) => elsewhere.push(n));
    await stores.unread.addMany(["s1", "s2"]);
    await stores.desks.save({ id: "d", name: "D", groups: ["A", "C"] });
    expect(keys(await provider.getChildren())).toEqual(["group:A", "group:B", "group:C", "ungrouped"]);
    await stores.desks.activate("d");
    expect(keys(await provider.getChildren())).toEqual(["group:A", "group:C", "ungrouped"]);
    expect(elsewhere).toEqual([0, 1]);
    expect((await provider.unreadByDesk(stores.desks.list())).get("d")).toBe(1);
  });

  it("draws a group's icon and name in the color of the desk on screen", async () => {
    const { provider, stores } = await setup({ s1: "A" });
    const decorations = new SessionDecorations(stores);
    const look = async () => {
      const item = provider.getTreeItem((await provider.getChildren())[0]);
      return [(item.iconPath as { color?: { id: string } }).color?.id, (decorations.provideFileDecoration({ scheme: "session-desk", path: "/group/A", toString: () => "A" } as never)?.color as { id: string } | undefined)?.id];
    };
    await stores.groupColors.set("A", "charts.red");
    await stores.desks.save({ id: "d", name: "D", groups: ["A"], colors: { A: "charts.blue" } });
    expect(await look()).toEqual(["charts.red", "charts.red"]);
    await stores.desks.activate("d");
    expect(await look()).toEqual(["charts.blue", "charts.blue"]);
  });

  it("moves a group past the ones the desk hides", async () => {
    const { provider, stores } = await setup({ s1: "A", s2: "B", s3: "C" });
    await stores.desks.save({ id: "d", name: "D", groups: ["A", "C"] });
    await stores.desks.activate("d");
    await provider.moveGroup("A", 1);
    expect(keys(await provider.getChildren())).toEqual(["group:C", "group:A", "ungrouped"]);
  });

  it("keeps session names neutral and puts the wip yellow on the left dot only", async () => {
    const { provider, stores } = await setup({ s1: "A" });
    const decorations = new SessionDecorations(stores);
    const look = () => decorations.provideFileDecoration(sessionUri("s1"));
    const icon = async () => {
      const [group] = await provider.getChildren();
      const [session] = await provider.getChildren(group);
      return provider.getTreeItem(session).iconPath;
    };
    expect(await icon()).toMatchObject({ id: "circle-filled", color: { id: "disabledForeground" } });
    await stores.inProgress.add("s1");
    expect(look()).toMatchObject({ badge: "◆", color: undefined });
    expect(await icon()).toMatchObject({ id: "circle-filled", color: { id: "charts.yellow" } });
    await stores.unread.add("s1");
    expect(look()).toMatchObject({ badge: "●", color: undefined });
  });

  it("contributes the collapsed group's grey and every group color that is not one of the theme's", () => {
    const ids = JSON.parse(readFileSync("package.json", "utf8")).contributes.colors.map((c: { id: string }) => c.id);
    expect([...GROUP_COLORS.map((c) => c.value).filter((v) => !v.startsWith("charts.")), COLLAPSED_COLOR]).toEqual(ids);
  });

  it("offers Mark as Read or Mark as Unread, never both", async () => {
    const { provider, stores } = await setup({ s1: "A" });
    const menu: { command: string; when: string }[] =
      JSON.parse(readFileSync("package.json", "utf8")).contributes.menus["view/item/context"];
    const offered = async () => {
      const [group] = await provider.getChildren();
      const [session] = await provider.getChildren(group);
      const value = provider.getTreeItem(session).contextValue!;
      return menu.filter((i) => {
        const re = /viewItem =~ \/(.+?)\/(?: |$)/.exec(i.when);
        return re && new RegExp(re[1]).test(value);
      }).map((i) => i.command.replace("sessionDesk.sessions.", ""));
    };
    const read = await offered();
    expect(read).toContain("markUnread");
    expect(read).not.toContain("markRead");
    expect(read).toEqual(expect.arrayContaining(["rename", "delete", "archive", "markInProgress", "setGroup"]));
    expect(read).not.toContain("unarchive");
    await stores.unread.add("s1");
    const unread = await offered();
    expect(unread).toContain("markRead");
    expect(unread).not.toContain("markUnread");
  });
});
