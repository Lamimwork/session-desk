import * as vscode from "vscode";
import type { SessionMeta } from "./types";
import { buildGroups, buildSections, byDate, unreadSessions, type Section } from "./sessionsModel";
import { TitleCache } from "./sessionScanner";
import { formatRelative } from "./relativeTime";
import { sessionLabel, groupLabel, groupColor } from "./display";
import { COLLAPSED_COLOR, sessionUri, groupUri, closedSectionUri } from "./decorations";
import type { SessionStores } from "./sessionStores";
import { resolveDropAction, type DropTarget } from "./dropLogic";
import type { LiveStatus } from "./liveStatus";
import { moveGroupTo, moveGroupBy, collapsedFirst, allPaths, siblingsOf, parentPath, isWithin, renamePath, leafName } from "./groupOrder";
import type { TreeMark } from "./treesFile";
import { groupInDesk, sessionsInDesk, type Desk } from "./desks";
import { tasksFor, tasksSummary, type Task } from "./tasksFile";

/** A group's tooltip lists this many of its open tasks. */
const MAX_TOOLTIP_TASKS = 12;

export const LIVE_ICON: Record<LiveStatus["state"], vscode.ThemeIcon> = {
  working: new vscode.ThemeIcon("loading~spin", new vscode.ThemeColor("charts.green")),
  waiting: new vscode.ThemeIcon("bell-dot", new vscode.ThemeColor("charts.orange")),
  idle: new vscode.ThemeIcon("circle-filled", new vscode.ThemeColor("disabledForeground")),
};
/** Idle is the usual state, so it gets no words: the grey dot says it. */
export const LIVE_LABEL: Record<LiveStatus["state"], string | undefined> = {
  working: "working",
  waiting: "needs you",
  idle: undefined,
};

const DND_MIME = "application/vnd.code.tree.sessionDesk";
/** Dragging a custom group header reorders the groups. */
const GROUP_DND_MIME = "application/vnd.code.tree.sessionDesk.group";

type Node =
  | { kind: "group"; key: string; label: string; children: SessionMeta[]; closed?: SessionMeta[]; dated?: boolean; subgroups?: Section[] }
  | { kind: "session"; meta: SessionMeta; inProgress: boolean; archived: boolean }
  | { kind: "empty"; label: string };

/** Key of the single section shown when the list is filtered to unread sessions. */
const UNREAD_KEY = "unreadOnly";

export class SessionsTreeProvider
  implements vscode.TreeDataProvider<Node>, vscode.TreeDragAndDropController<Node>
{
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;

  readonly dragMimeTypes = [DND_MIME, GROUP_DND_MIME];
  readonly dropMimeTypes = [DND_MIME, GROUP_DND_MIME];

  /** Remembered per-group expand/collapse state (by group key). */
  private readonly expansion = new Map<string, boolean>();

  constructor(
    private readonly load: () => Promise<SessionMeta[]>,
    private readonly stores: SessionStores,
    private readonly now: () => number = () => Date.now(),
    private readonly liveStatuses: () => Map<string, LiveStatus> | undefined = () => undefined,
    private readonly titles: TitleCache = new TitleCache(),
    private readonly tasks: () => Task[] | undefined = () => undefined,
  ) {}

  refresh(): void { this._onDidChange.fire(); }

  /** Sessions that are a trunk or an offshoot in the trees file. */
  private treeMarks = new Map<string, TreeMark>();
  setTreeMarks(marks: Map<string, TreeMark>): void {
    if (marks.size === 0 && this.treeMarks.size === 0) return;
    this.treeMarks = marks;
    this.refresh();
  }

  /** Unread sessions the desk on screen leaves out, as of the last time the list was drawn. */
  private readonly _onDidDraw = new vscode.EventEmitter<number>();
  readonly onDidDraw = this._onDidDraw.event;

  /** The sessions of a desk (every one, for All). */
  private inDesk(sessions: SessionMeta[], desk: Desk | undefined): SessionMeta[] {
    const live = this.liveStatuses();
    return sessionsInDesk(sessions, desk, (id) => this.stores.groups.get(id), (id) =>
      !this.stores.archive.has(id) && (!live || live.has(id) || this.stores.inProgress.has(id)));
  }

  /** The sessions of the desk on screen: what "all" means for the actions in the view's menu. */
  async shownSessions(): Promise<SessionMeta[]> {
    return this.inDesk(await this.load(), this.stores.desks.active());
  }

  /** How many unread sessions each desk holds, by desk id. */
  async unreadByDesk(desks: Desk[]): Promise<Map<string, number>> {
    const unread = (await this.load()).filter((s) => this.stores.unread.has(s.sessionId));
    return new Map(desks.map((d) => [d.id, this.inDesk(unread, d).length]));
  }

  /** Record a group's expand/collapse so a refresh keeps it, instead of resetting to the default. */
  setGroupExpanded(key: string, expanded: boolean): void {
    const before = this.expansion.get(key);
    this.expansion.set(key, expanded);
    // A group's folder icon shows whether it is open: redraw when that changes.
    if (before !== expanded) this.refresh();
  }

  /** Custom groups start expanded. */
  isGroupExpanded(path: string): boolean {
    return this.expansion.get(`group:${path}`) ?? true;
  }

  /** Collapsed custom groups above their siblings; Ungrouped, History and Archived keep their places below. */
  private arrange(sections: Section[]): Section[] {
    return collapsedFirst(sections, (s) => s.key.startsWith("group:") && !this.isGroupExpanded(s.label));
  }

  /** Move a group one step among its siblings on screen in the same state (collapsed or expanded). */
  async moveGroup(path: string, delta: -1 | 1): Promise<void> {
    const expanded = this.isGroupExpanded(path);
    // Groups the desk hides are skipped: trading places with one of them would not show.
    const desk = this.stores.desks.active();
    const isPeer = (g: string) => this.isGroupExpanded(g) === expanded && (!desk || shows(desk, g));
    await this.saveGroupOrder(moveGroupBy(await this.siblings(path), path, delta, isPeer));
  }

  /** Keep the expand/collapse state of a renamed group and its subgroups. */
  renameGroupKey(from: string, to: string): void {
    for (const [key, v] of [...this.expansion]) {
      if (key.startsWith("group:") && isWithin(key.slice("group:".length), from)) {
        this.expansion.set(`group:${renamePath(key.slice("group:".length), from, to)}`, v);
      }
    }
  }

  /** Paths of the custom groups shown in this workspace, parents included (unordered). */
  async visibleGroups(): Promise<string[]> {
    const archived = new Set(this.stores.archive.list());
    const names = new Set<string>();
    for (const s of await this.load()) {
      if (archived.has(s.sessionId)) continue;
      const g = this.stores.groups.get(s.sessionId);
      if (g) names.add(g);
    }
    return allPaths(names);
  }

  /** The groups shown next to `path` (same parent), in the saved order. */
  async siblings(path: string): Promise<string[]> {
    return siblingsOf(path, await this.visibleGroups(), this.stores.groupOrder.list());
  }

  /** Save a new order for some groups, keeping the other saved positions. */
  async saveGroupOrder(shown: string[]): Promise<void> {
    const rest = this.stores.groupOrder.list().filter((n) => !shown.includes(n));
    await this.stores.groupOrder.set([...shown, ...rest]);
    this.refresh();
  }

  handleDrag(source: readonly Node[], dataTransfer: vscode.DataTransfer): void {
    const groupNames = source
      .filter((n): n is Extract<Node, { kind: "group" }> => n.kind === "group" && n.key.startsWith("group:"))
      .map((n) => n.label);
    if (groupNames.length > 0) dataTransfer.set(GROUP_DND_MIME, new vscode.DataTransferItem(JSON.stringify(groupNames)));
    const ids = source
      .filter((n): n is Extract<Node, { kind: "session" }> => n.kind === "session")
      .map((n) => n.meta.sessionId);
    if (ids.length > 0) dataTransfer.set(DND_MIME, new vscode.DataTransferItem(JSON.stringify(ids)));
  }

  async handleDrop(target: Node | undefined, dataTransfer: vscode.DataTransfer): Promise<void> {
    const groupItem = dataTransfer.get(GROUP_DND_MIME);
    if (groupItem) {
      // A group dropped on another group (or on its Closed section, or a session in it) takes that group's place.
      const targetGroup =
        target?.kind === "group" && target.key.startsWith("group:") ? target.key.slice("group:".length)
          : target?.kind === "group" && target.key.startsWith("closed:") ? target.key.slice("closed:".length)
          : target?.kind === "session" ? this.stores.groups.get(target.meta.sessionId)
            : undefined;
      let names: unknown;
      try { names = JSON.parse(await groupItem.asString()); } catch { return; }
      if (!targetGroup || !Array.isArray(names) || typeof names[0] !== "string") return;
      // Only groups with the same parent swap places; a target inside a subgroup stands for that branch.
      const moving: string = names[0];
      const place = sameLevelTarget(moving, targetGroup);
      if (place === undefined || place === moving) return;
      await this.saveGroupOrder(moveGroupTo(await this.siblings(moving), moving, place));
      return;
    }
    const item = dataTransfer.get(DND_MIME);
    if (!item) return;
    let ids: unknown;
    try { ids = JSON.parse(await item.asString()); } catch { return; }
    if (!Array.isArray(ids) || ids.length === 0) return;
    const dropTarget: DropTarget =
      !target ? undefined
        : target.kind === "group" ? { kind: "group", key: target.key }
          : target.kind === "session" ? { kind: "session", group: this.stores.groups.get(target.meta.sessionId) }
            : undefined;
    const action = resolveDropAction(dropTarget);
    if (action.type === "ignore") return;
    for (const id of ids) {
      if (typeof id !== "string") continue;
      if (action.type === "set") await this.stores.groups.set(id, action.group);
      else await this.stores.groups.clear(id);
    }
    this.refresh();
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === "empty") {
      return new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
    }
    if (node.kind === "group") {
      const def = node.key === UNREAD_KEY || node.key === "today" || node.key === "ungrouped" || node.key.startsWith("group:");
      const expanded = this.expansion.get(node.key) ?? def;
      const state = expanded ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
      const custom = node.key.startsWith("group:");
      const name = custom ? groupLabel(node.label, this.stores) : node.label;
      // A custom group's header counts its open sessions and its closed ones separately.
      const counts = vscode.workspace.getConfiguration("sessionDesk").get<boolean>("showGroupCounts", true);
      // Counts include the sessions in subgroups.
      const shown = [...node.children, ...nestedOpen(node.subgroups)];
      const hidden = node.closed ? [...node.closed, ...nestedClosed(node.subgroups)] : undefined;
      // Sessions in progress are listed with the open ones even when closed; count them as closed.
      const liveNow = this.liveStatuses();
      const openCount = liveNow ? shown.filter((s) => liveNow.has(s.sessionId)).length : shown.length;
      const closedCount = hidden ? hidden.length + shown.length - openCount : 0;
      const item = hidden || !counts
        ? new vscode.TreeItem(name, state)
        : new vscode.TreeItem(`${name} (${shown.length})`, state);
      const parts: string[] = [];
      if (hidden && counts) parts.push(`${openCount} open · ${closedCount} closed`);
      const all = [...shown, ...(hidden ?? [])];
      const inProgress = all.filter((s) => this.stores.inProgress.has(s.sessionId)).length;
      if (inProgress) parts.push(`◆ ${inProgress} wip`);
      const unread = all.filter((s) => this.stores.unread.has(s.sessionId)).length;
      if (unread) parts.push(`${unread} unread`);
      // A custom group also shows the open tasks of its tag in the tasks file.
      const tasks = custom ? this.tasks() : undefined;
      const tag = custom ? this.stores.groupTags.get(node.label) ?? leafName(node.label) : "";
      const found = tasks ? tasksFor(tasks, tag) : undefined;
      if (found && tasksSummary(found)) parts.push(tasksSummary(found));
      if (parts.length) item.description = parts.join(" · ");
      item.id = node.key;
      item.contextValue = custom ? "customGroup" : "group";
      if (custom) {
        item.tooltip = found && (found.open.length || found.today) ? groupTooltip(node.label, tag, found.open, found.today) : node.label;
        // Collapsed: grey like its name (decorations.ts).
        const color = expanded ? groupColor(node.label, this.stores) : COLLAPSED_COLOR;
        item.iconPath = new vscode.ThemeIcon(expanded ? "session-desk-folder-open" : "session-desk-folder", color ? new vscode.ThemeColor(color) : undefined);
        item.resourceUri = groupUri(node.label);
      }
      // A group's "Closed" sub-section is faded like the closed sessions in it.
      if (node.key.startsWith("closed:")) item.resourceUri = closedSectionUri(node.label);
      return item;
    }
    const item = new vscode.TreeItem(sessionLabel(node.meta, this.stores), vscode.TreeItemCollapsibleState.None);
    item.id = node.meta.sessionId;
    item.resourceUri = sessionUri(node.meta.sessionId);
    const live = this.liveStatuses()?.get(node.meta.sessionId);
    const relative = formatRelative(node.meta.mtimeMs, this.now());
    const liveLabel = live ? LIVE_LABEL[live.state] : undefined;
    // Statuses in brackets, then the time: "[wip] [working] 5 min ago".
    const tags = [node.inProgress ? "wip" : undefined, liveLabel].filter(Boolean).map((t) => `[${t}]`);
    // The offshoot skill suggests names like "🌿 1 · Title": no need to say it twice.
    const tree = this.treeMarks.get(node.meta.sessionId);
    const mark = tree && !/🌳|🌿/u.test(String(item.label)) ? tree.mark : undefined;
    item.description = [mark, ...tags, relative].filter(Boolean).join(" ");
    item.tooltip = sessionTooltip(
      node.meta,
      liveLabel ? `${liveLabel}${live?.waitingFor ? ` (${live.waitingFor})` : ""}` : undefined,
      this.stores.unread.has(node.meta.sessionId),
      node.inProgress,
      tree?.note,
    );
    // The menus in package.json match on this: "<kind>Session:<read|unread>".
    const kind = node.archived
      ? (node.inProgress ? "archivedInProgressSession" : "archivedSession")
      : node.inProgress ? "inProgressSession" : "plainSession";
    item.contextValue = `${kind}:${this.stores.unread.has(node.meta.sessionId) ? "unread" : "read"}`;
    // A wip session's dot is yellow; working and waiting keep their own icon and color.
    item.iconPath = live
      ? (node.inProgress && live.state === "idle"
        ? new vscode.ThemeIcon("circle-filled", new vscode.ThemeColor("charts.yellow"))
        : LIVE_ICON[live.state])
      : node.inProgress && !node.archived
        ? new vscode.ThemeIcon("circle-outline", new vscode.ThemeColor("charts.yellow"))
        : new vscode.ThemeIcon(
          node.archived ? "archive" : "comment-discussion",
          // Closed (registry known, session not in it): fade the icon along with the name.
          // Unread sessions are never faded.
          this.liveStatuses() && !this.stores.unread.has(node.meta.sessionId)
            ? new vscode.ThemeColor("disabledForeground") : undefined,
        );
    item.command = { command: "sessionDesk.sessions.open", title: "Open Session", arguments: [node.meta.sessionId] };
    return item;
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (node) {
      if (node.kind !== "group") return [];
      if (node.dated) {
        return byDate(node.children, this.now())
          .map((b) => ({ kind: "group", key: `${node.key}:${b.key}`, label: b.label, children: b.items }));
      }
      // Subgroups first, like folders; then the group's own sessions.
      const out: Node[] = this.arrange(node.subgroups ?? []).map((g) => groupNode(g));
      // Titles are read only here, when a section is expanded.
      const children = await this.titles.fill(node.children);
      const inProgressSet = new Set(this.stores.inProgress.list());
      const archivedSet = new Set(this.stores.archive.list());
      out.push(...children.map((meta): Node => ({
        kind: "session",
        meta,
        inProgress: inProgressSet.has(meta.sessionId),
        archived: archivedSet.has(meta.sessionId),
      })));
      const showClosed = vscode.workspace.getConfiguration("sessionDesk").get<boolean>("showClosed", true);
      if (showClosed && node.closed && node.closed.length > 0) {
        out.push({ kind: "group", key: `closed:${node.label}`, label: "Closed", children: node.closed });
      }
      return out;
    }
    const all = await this.load();
    const desk = this.stores.desks.active();
    const sessions = this.inDesk(all, desk);
    const isUnread = (s: SessionMeta) => this.stores.unread.has(s.sessionId);
    this._onDidDraw.fire(all.filter(isUnread).length - sessions.filter(isUnread).length);
    if (all.length === 0) return [{ kind: "empty", label: "No sessions for this workspace" }];
    if (sessions.length === 0) return [{ kind: "empty", label: `No sessions in "${desk?.name}"` }];
    if (vscode.workspace.getConfiguration("sessionDesk").get<boolean>("onlyUnread", false)) {
      // Filtered: one flat section with every unread session, archived ones included.
      const unread = unreadSessions(sessions, new Set(this.stores.unread.list()));
      return unread.length
        ? [{ kind: "group", key: UNREAD_KEY, label: "Unread", children: unread }]
        : [{ kind: "empty", label: "No unread sessions" }];
    }
    const inProgress = new Set(this.stores.inProgress.list());
    const groupOf = (id: string) => this.stores.groups.get(id);
    const archived = new Set(this.stores.archive.list());
    const live = this.liveStatuses();
    if (!live) {
      // No live registry: open and closed can't be told apart, keep the original layout.
      return this.arrange(buildGroups(sessions, this.now(), groupOf, archived, this.stores.groupOrder.list()))
        .map((g) => groupNode(g));
    }
    return this.arrange(buildSections(sessions, (id) => live.has(id), groupOf, archived, this.stores.groupOrder.list(), inProgress))
      .map((g) => groupNode(g));
  }
}

/** Whether a desk draws a group: one of its own, or a parent that leads to it. */
function shows(desk: Desk, group: string): boolean {
  return groupInDesk(desk, group) || desk.groups.some((g) => isWithin(g, group));
}

/** A session's hover: what it had before, plus the latest request and the end of the latest answer. */
function sessionTooltip(meta: SessionMeta, live: string | undefined, unread: boolean, inProgress: boolean, tree?: string): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  const line = (text: string) => { md.appendText(text); md.appendMarkdown("  \n"); };
  line(meta.title);
  line(meta.sessionId);
  if (tree) line(tree);
  if (live) line(live);
  if (inProgress) line("◆ In progress");
  if (unread) line("Unread reply");
  if (meta.lastPrompt) { md.appendMarkdown("\n**Last request**  \n"); md.appendText(meta.lastPrompt); md.appendMarkdown("\n"); }
  if (meta.lastReply) { md.appendMarkdown("\n**Last reply**  \n"); md.appendText(meta.lastReply); md.appendMarkdown("\n"); }
  return md;
}

/** A group's hover: the open tasks of its tag, the next one first and in bold. */
function groupTooltip(path: string, tag: string, open: Task[], today: boolean): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.appendText(path);
  md.appendMarkdown("\n\n**");
  md.appendText(`${tag} · ${open.length} open task${open.length === 1 ? "" : "s"}${today ? " · on today's list" : ""}`);
  md.appendMarkdown("**\n\n");
  open.slice(0, MAX_TOOLTIP_TASKS).forEach((task, i) => {
    md.appendMarkdown(i === 0 ? "- **" : "- ");
    md.appendText(task.lead);
    md.appendMarkdown(i === 0 ? "**\n" : "\n");
  });
  if (open.length > MAX_TOOLTIP_TASKS) md.appendMarkdown(`- …and ${open.length - MAX_TOOLTIP_TASKS} more\n`);
  return md;
}

/** Where a group dragged onto `target` lands: the target's ancestor at the moving group's level, if any. */
function sameLevelTarget(moving: string, target: string): string | undefined {
  const parent = parentPath(moving);
  let t: string | undefined = target;
  while (t !== undefined && parentPath(t) !== parent) t = parentPath(t);
  return t;
}

function groupNode(g: Section): Node {
  return {
    kind: "group",
    key: g.key,
    label: g.label,
    children: g.items,
    closed: g.closed,
    subgroups: g.subgroups,
    dated: g.key === "history" || g.key === "archived",
  };
}

function nestedOpen(subgroups: Section[] | undefined): SessionMeta[] {
  return (subgroups ?? []).flatMap((g) => [...g.items, ...nestedOpen(g.subgroups)]);
}

function nestedClosed(subgroups: Section[] | undefined): SessionMeta[] {
  return (subgroups ?? []).flatMap((g) => [...(g.closed ?? []), ...nestedClosed(g.subgroups)]);
}
