import * as fs from "node:fs";
import * as path from "node:path";
import type * as vscode from "vscode";
import { writeUntilKept } from "./safeWrite";

/**
 * One-time import of the state saved by the extension this one was forked from
 * (pins, names, groups, colors...). VS Code keeps each extension's globalState
 * under its own ID, so a renamed extension starts empty. If `import.json` (an
 * object of globalState keys) sits in this extension's global storage folder,
 * its keys are copied into globalState and the file is renamed to `imported.json`.
 * The file is renamed only once every key is seen in place, so a failed import
 * is tried again on the next start. Returns true when something was imported.
 */
export async function importLegacyState(
  context: Pick<vscode.ExtensionContext, "globalState" | "globalStorageUri">,
  settleMs?: number,
): Promise<boolean> {
  const dir = context.globalStorageUri.fsPath;
  const file = path.join(dir, "import.json");
  if (!fs.existsSync(file)) return false;
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  // Keys already in use here win over the imported ones.
  const wanted = Object.entries(data).filter(([key]) => context.globalState.get(key) === undefined);
  await writeUntilKept(
    context.globalState,
    () => Object.fromEntries(wanted.filter(([key]) => context.globalState.get(key) === undefined)),
    settleMs,
  );
  fs.renameSync(file, path.join(dir, "imported.json"));
  return true;
}
