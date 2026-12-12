import * as vscode from "vscode";
import type { Task } from "./tasksFile";

type Row = { task: Task } | { note: string };

/** The "Today" view: the tasks file's items under its "today" heading. */
export class TodayProvider implements vscode.TreeDataProvider<Row> {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;

  constructor(private readonly tasks: () => Task[] | undefined) {}

  refresh(): void { this._onDidChange.fire(); }

  getTreeItem(row: Row): vscode.TreeItem {
    if ("note" in row) return new vscode.TreeItem(row.note, vscode.TreeItemCollapsibleState.None);
    const { task } = row;
    const item = new vscode.TreeItem(task.lead, vscode.TreeItemCollapsibleState.None);
    item.id = `task:${task.line}`;
    item.description = task.rest;
    item.tooltip = task.rest ? `${task.lead}\n${task.rest}` : task.lead;
    item.iconPath = new vscode.ThemeIcon("circle-large-outline");
    item.command = { command: "sessionDesk.tasks.open", title: "Open Task", arguments: [task.line] };
    return item;
  }

  getChildren(row?: Row): Row[] {
    if (row) return [];
    const tasks = this.tasks();
    if (!tasks) return [{ note: "Could not read the tasks file" }];
    const today = tasks.filter((t) => t.today);
    return today.length ? today.map((task) => ({ task })) : [{ note: "Nothing for today" }];
  }
}
