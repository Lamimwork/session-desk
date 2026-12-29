import * as vscode from "vscode";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { SessionStores } from "./sessionStores";
import type { SessionsTreeProvider } from "./treeProvider";
import { deskLabel, tidyGroups, type Desk } from "./desks";
import { parentPath, sortGroups, SEP } from "./groupOrder";

export interface DeskHost {
  /** The desk on screen changed, or its tasks file did. */
  onChange: () => void;
  /** The tasks file of the settings, as typed there; "" when unset. */
  defaultTasksFile: () => string;
  /** The VS Code folder a relative tasks file starts from. */
  folder: () => string | undefined;
  pickEmoji: (title: string, current: string) => Promise<string | undefined>;
}

/** Desks: switch, make, edit and delete. */
export function registerDeskCommands(
  context: vscode.ExtensionContext,
  stores: SessionStores,
  provider: SessionsTreeProvider,
  host: DeskHost,
): void {
  const { desks } = stores;
  const label = (d: Desk) => deskLabel(d, (g) => stores.groupEmojis.get(g));
  const changed = () => { host.onChange(); provider.refresh(); };

  const askName = (value: string) => vscode.window.showInputBox({
    value,
    prompt: value ? "Rename desk" : "Name of the new desk",
    ignoreFocusOut: true,
    validateInput: (v) => (v.trim() === "" ? "The desk needs a name" : undefined),
  }).then((v) => v?.trim() || undefined);

  /** Pick the desk's groups among the top-level ones (and any deeper one it already has). */
  const askGroups = async (name: string, current: string[]): Promise<string[] | undefined> => {
    const top = (await provider.visibleGroups()).filter((g) => parentPath(g) === undefined);
    const groups = sortGroups([...new Set([...top, ...current])], stores.groupOrder.list());
    if (groups.length === 0) {
      void vscode.window.showInformationMessage("Make a group first (right-click a session → Set Group): a desk is a set of groups.");
      return undefined;
    }
    const items = groups.map((g) => {
      const emoji = stores.groupEmojis.get(g);
      const shown = g.split(SEP).join(" / ");
      return { label: emoji ? `${emoji} ${shown}` : shown, group: g, picked: current.includes(g) };
    });
    const picks = await vscode.window.showQuickPick(items, {
      canPickMany: true,
      ignoreFocusOut: true,
      placeHolder: `Groups in "${name}" (their subgroups come along)`,
    });
    return picks?.length ? tidyGroups(picks.map((p) => p.group)) : undefined;
  };

  /** Resolves to the desk's new `tasksFile` in an object, or undefined when dismissed. */
  const askTasks = async (desk: Pick<Desk, "name" | "tasksFile">): Promise<{ tasksFile?: string } | undefined> => {
    const fallback = host.defaultTasksFile();
    const CHOOSE = "choose";
    type Item = vscode.QuickPickItem & { value?: string };
    const mark = (on: boolean) => (on ? "current" : undefined);
    const items: Item[] = [
      ...(fallback ? [{ label: `$(checklist) ${path.basename(fallback)}`, detail: "The tasks file of the settings", description: mark(desk.tasksFile === undefined) }] : []),
      { label: "$(circle-slash) No tasks", value: "", description: mark(desk.tasksFile === "" || (!fallback && desk.tasksFile === undefined)) },
      { label: "$(file) Another Markdown file…", value: CHOOSE, description: desk.tasksFile ? `current: ${desk.tasksFile}` : undefined },
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: `Tasks panel in "${desk.name}"`, ignoreFocusOut: true });
    if (!pick) return undefined;
    if (pick.value !== CHOOSE) return { tasksFile: pick.value };
    const folder = host.folder();
    const [file] = await vscode.window.showOpenDialog({
      defaultUri: folder ? vscode.Uri.file(folder) : undefined,
      filters: { Markdown: ["md", "markdown"] },
      openLabel: "Use for tasks",
    }) ?? [];
    if (!file) return undefined;
    // Kept relative when it is inside the folder, like the setting.
    const rel = folder ? path.relative(folder, file.fsPath) : "";
    return { tasksFile: rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : file.fsPath };
  };

  /** The desk's starting colors: a copy of All's, or none. Undefined when dismissed. */
  const askColors = async (name: string): Promise<Record<string, string> | undefined> => {
    const pick = await vscode.window.showQuickPick([
      { label: "$(symbol-color) Copy the colors from All", colors: { ...stores.groupColors.all() } },
      { label: "$(circle-slash) Start with the default colors", colors: {} },
    ], { placeHolder: `Group colors in "${name}" (later changes stay in this desk)`, ignoreFocusOut: true });
    return pick?.colors;
  };

  const create = async () => {
    const name = await askName("");
    if (!name) return;
    const groups = await askGroups(name, []);
    if (!groups) return;
    const colors = Object.keys(stores.groupColors.all()).length ? await askColors(name) : {};
    if (!colors) return;
    let desk: Desk = { id: randomUUID(), name, groups, colors };
    if (host.defaultTasksFile()) {
      const tasks = await askTasks(desk);
      if (!tasks) return;
      desk = { ...desk, ...tasks };
    }
    await desks.save(desk);
    await desks.activate(desk.id);
    changed();
  };

  const edit = async () => {
    const all = desks.list();
    if (all.length === 0) return create();
    const desk = desks.active()
      ?? (await vscode.window.showQuickPick(all.map((d) => ({ label: label(d), desk: d })), { placeHolder: "Desk to edit" }))?.desk;
    if (!desk) return;
    const what = await vscode.window.showQuickPick([
      { label: "$(folder) Groups…", action: "groups", description: desk.groups.join(", ") },
      { label: "$(edit) Rename…", action: "name" },
      { label: "$(smiley) Emoji…", action: "emoji", description: desk.emoji },
      { label: "$(symbol-color) Group colors…", action: "colors", description: "copy from All, or start over" },
      { label: "$(checklist) Tasks file…", action: "tasks" },
      { label: "$(trash) Delete desk…", action: "delete" },
    ], { placeHolder: `Edit "${desk.name}"` });
    if (!what) return;
    let change: Partial<Desk> | undefined;
    if (what.action === "groups") {
      const groups = await askGroups(desk.name, desk.groups);
      change = groups && { groups };
    } else if (what.action === "name") {
      const name = await askName(desk.name);
      change = name ? { name } : undefined;
    } else if (what.action === "emoji") {
      const emoji = await host.pickEmoji(`Emoji for desk "${desk.name}"`, desk.emoji ?? "");
      change = emoji === undefined ? undefined : { emoji: emoji || undefined };
    } else if (what.action === "colors") {
      const colors = await askColors(desk.name);
      change = colors && { colors };
    } else if (what.action === "tasks") {
      change = await askTasks(desk);
    } else {
      const DELETE = "Delete";
      const ok = await vscode.window.showWarningMessage(
        `Delete the desk "${desk.name}"? Its groups and sessions stay as they are.`, { modal: true }, DELETE);
      if (ok !== DELETE) return;
      await desks.remove(desk.id);
      changed();
      return;
    }
    if (!change) return;
    await desks.save({ ...desk, ...change });
    changed();
  };

  const switchDesk = async () => {
    const all = desks.list();
    if (all.length === 0) return create();
    const active = desks.active();
    const unread = await provider.unreadByDesk(all);
    type Item = vscode.QuickPickItem & { run?: () => Promise<void> };
    const go = (id: string | undefined) => async () => { await desks.activate(id); changed(); };
    const items: Item[] = [
      ...all.map((d): Item => ({
        label: `${d.id === active?.id ? "$(check) " : ""}${label(d)}`,
        description: unread.get(d.id) ? `${unread.get(d.id)} unread` : undefined,
        run: go(d.id),
      })),
      { label: `${active ? "" : "$(check) "}All`, description: "every group", run: go(undefined) },
      { label: "", kind: vscode.QuickPickItemKind.Separator },
      { label: "$(add) New Desk…", run: create },
      { label: active ? `$(edit) Edit "${active.name}"…` : "$(edit) Edit a Desk…", run: edit },
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: "Switch desk" });
    await pick?.run?.();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("sessionDesk.desks.switch", switchDesk),
    vscode.commands.registerCommand("sessionDesk.desks.new", create),
    vscode.commands.registerCommand("sessionDesk.desks.edit", edit),
  );
}
