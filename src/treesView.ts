import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { SessionStores } from "./sessionStores";
import type { SessionMeta } from "./types";
import type { LiveStatus } from "./liveStatus";
import { LIVE_ICON, LIVE_LABEL, type SessionsTreeProvider } from "./treeProvider";
import { sessionUri } from "./decorations";
import { groupInDesk } from "./desks";
import { openNewSessionWithPrompt } from "./commands";
import { findSession, parseTrees, treeInDesk, treeMarks, type Offshoot, type Tree, type TreePoint } from "./treesFile";

const REREAD_DELAY_MS = 300;

type Node =
  | { kind: "tree"; tree: Tree; id: string }
  | { kind: "offshoot"; offshoot: Offshoot; id: string }
  | { kind: "point"; point: TreePoint; id: string }
  | { kind: "note"; text: string };

/** The Trees panel: each trunk with its offshoots and what is still open, read from the trees file. */
export class TreesProvider implements vscode.TreeDataProvider<Node> {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;
  private trees: Tree[] = [];
  private error?: string;
  private known: string[] = [];

  constructor(
    private readonly stores: SessionStores,
    private readonly load: () => Promise<Pick<SessionMeta, "sessionId">[]>,
    private readonly live: () => Map<string, LiveStatus> | undefined,
  ) {}

  update(trees: Tree[], error?: string): void {
    this.trees = trees;
    this.error = error;
    this.refresh();
  }
  refresh(): void { this._onDidChange.fire(); }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) {
      if (this.error) return [{ kind: "note", text: this.error }];
      this.known = (await this.load()).map((s) => s.sessionId);
      const desk = this.stores.desks.active();
      const shows = (id: string) => {
        const group = this.stores.groups.get(id);
        return group ? groupInDesk(desk, group) : undefined;
      };
      const shown = this.trees.filter((t) => !desk || treeInDesk(t, this.known, shows));
      if (shown.length === 0) return [{ kind: "note", text: desk && this.trees.length ? `No trees in "${desk.name}"` : "No trees" }];
      return shown.map((tree) => ({ kind: "tree", tree, id: `tree:${tree.session ?? tree.title}` }));
    }
    if (node.kind !== "tree" && node.kind !== "offshoot") return [];
    const branch = node.kind === "tree" ? node.tree : node.offshoot;
    return [
      ...branch.offshoots.map((offshoot): Node => ({ kind: "offshoot", offshoot, id: `${node.id}/${offshoot.number}` })),
      ...branch.points.map((point): Node => ({ kind: "point", point, id: `${node.id}#${point.line}` })),
    ];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const { None, Collapsed, Expanded } = vscode.TreeItemCollapsibleState;
    if (node.kind === "note") return new vscode.TreeItem(node.text, None);
    if (node.kind === "point") {
      const item = new vscode.TreeItem(node.point.text, None);
      item.id = node.id;
      item.iconPath = new vscode.ThemeIcon("circle-large-outline", new vscode.ThemeColor("disabledForeground"));
      item.description = node.point.heading;
      item.tooltip = node.point.text;
      item.command = openLine(node.point.line);
      return item;
    }
    const branch = node.kind === "tree" ? node.tree : node.offshoot;
    const offshoot = node.kind === "offshoot" ? node.offshoot : undefined;
    const label = offshoot ? `${offshoot.closed ? "✅" : "🌿"} ${offshoot.number} · ${offshoot.title}` : `🌳 ${branch.title}`;
    const item = new vscode.TreeItem(label, branch.points.length + branch.offshoots.length === 0 ? None
      // An offshoot opens by itself only when it has offshoots of its own.
      : !offshoot || branch.offshoots.length ? Expanded : Collapsed);
    item.id = node.id;
    item.contextValue = "treeSession";
    const session = findSession(branch.session, this.known);
    const live = session ? this.live()?.get(session) : undefined;
    if (session) {
      // The same address as in the sessions list: the unread dot and the fading come with it.
      item.resourceUri = sessionUri(session);
      item.command = { command: "sessionDesk.sessions.open", title: "Open Session", arguments: [session] };
    } else if (offshoot?.prompt) {
      item.command = { command: "sessionDesk.trees.start", title: "Start Conversation", arguments: [offshoot.prompt] };
    } else {
      item.command = openLine(branch.line);
    }
    item.iconPath = live ? LIVE_ICON[live.state] : new vscode.ThemeIcon(session ? "comment-discussion" : "circle-slash", new vscode.ThemeColor("disabledForeground"));
    const state = live ? LIVE_LABEL[live.state] : session ? undefined : offshoot?.prompt ? "not started" : "no session here";
    item.description = [state && `[${state}]`, branch.points.length ? `${branch.points.length} open` : undefined].filter(Boolean).join(" ");
    const tip = new vscode.MarkdownString();
    const add = (name: string, text?: string) => { if (text) { tip.appendMarkdown(`**${name}:** `); tip.appendText(text); tip.appendMarkdown("\n\n"); } };
    tip.appendText(label);
    tip.appendMarkdown("\n\n");
    if (node.kind === "tree") add("Opened", node.tree.date);
    add("From the point", offshoot?.from);
    add("Origin", offshoot?.origin);
    add("Conclusion", offshoot?.conclusion);
    item.tooltip = tip;
    return item;
  }
}

function openLine(line: number): vscode.Command {
  return { command: "sessionDesk.trees.open", title: "Open Trees File", arguments: [line] };
}

/** Wire the panel: read the file of the setting, follow its changes, and mark the sessions in the list. */
export function registerTrees(
  context: vscode.ExtensionContext,
  stores: SessionStores,
  sessions: SessionsTreeProvider,
  load: () => Promise<SessionMeta[]>,
  live: () => Map<string, LiveStatus> | undefined,
  folder: string | undefined,
): void {
  const provider = new TreesProvider(stores, load, live);
  let file: string | undefined;
  let watcher: vscode.Disposable | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;

  const read = async () => {
    const reading = file;
    let trees: Tree[] = [];
    let error: string | undefined;
    if (reading) {
      try { trees = parseTrees(await fs.readFile(reading, "utf8")); }
      catch { error = `Could not read ${reading}`; }
    }
    const marks = treeMarks(trees, (await load()).map((s) => s.sessionId));
    if (reading !== file) return; // the setting changed while reading
    provider.update(trees, error);
    sessions.setTreeMarks(marks);
  };
  const soon = () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => { pending = undefined; void read(); }, REREAD_DELAY_MS);
  };
  const watch = () => {
    watcher?.dispose();
    watcher = undefined;
    const setting = vscode.workspace.getConfiguration("sessionDesk").get<string>("treesFile", "").trim();
    file = !setting ? undefined : path.isAbsolute(setting) ? setting : folder ? path.join(folder, setting) : undefined;
    void vscode.commands.executeCommand("setContext", "sessionDesk.hasTreesFile", file !== undefined);
    if (file) {
      const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), path.basename(file)));
      w.onDidCreate(soon);
      w.onDidChange(soon);
      w.onDidDelete(soon);
      watcher = w;
    }
    void read();
  };

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("sessionDesk.trees", provider),
    // Live state, unread replies, groups and the desk on screen all redraw the sessions list: follow it.
    sessions.onDidChangeTreeData(() => provider.refresh()),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("sessionDesk.treesFile")) watch(); }),
    vscode.commands.registerCommand("sessionDesk.trees.start", (prompt: string) => openNewSessionWithPrompt(prompt)),
    vscode.commands.registerCommand("sessionDesk.trees.open", async (arg?: number | Node) => {
      if (!file) return;
      // A line number from a click, a row from the menu, or nothing from the panel's header.
      const line = typeof arg === "number" ? arg
        : arg?.kind === "tree" ? arg.tree.line : arg?.kind === "offshoot" ? arg.offshoot.line : 0;
      try {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        await vscode.window.showTextDocument(doc, { selection: new vscode.Range(line, 0, line, 0) });
      } catch (e) {
        void vscode.window.showErrorMessage(`Could not open the trees file: ${e instanceof Error ? e.message : String(e)}`);
      }
    }),
    { dispose: () => { watcher?.dispose(); if (pending) clearTimeout(pending); } },
  );
  watch();
}
