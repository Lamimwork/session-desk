/**
 * Reads the trees file (`tree.md`) kept by the `offshoot` skill: conversations
 * (trunks) and the ones opened from a point of them (offshoots). Read only.
 * Pure: no VS Code API, so it can be tested.
 */

/** An open item of a checklist that no offshoot is taking care of. */
export interface TreePoint {
  line: number;      // 0-based line in the file
  text: string;
  heading?: string;  // the "###" it is under
}

/** What a trunk and an offshoot have in common: a conversation and what is left in it. */
interface Branch {
  line: number;
  title: string;
  session?: string;  // session id, whole or its first 8 characters
  points: TreePoint[];
  offshoots: Offshoot[];
}

export interface Offshoot extends Branch {
  number: string;       // "1", "4.1"
  closed: boolean;
  prompt?: string;      // opening text of an offshoot whose conversation has not started
  from?: string;        // the point it came from
  origin?: string;
  conclusion?: string;
}

export interface Tree extends Branch {
  date?: string;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const POINT = /^(\s*)[-*+] \[( |x|X)\] (.*)$/;
const OFFSHOOT = /^(\s*)[-*+] (🌿|✅)\s*(.*)$/u;
const NOTE = /^\s*[-*+] (Origin|Conclusion):\s*(.*)$/i;
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/;
const SHORT_ID = /`([0-9a-f]{8})[0-9a-f-]*`/;

/** Text without Markdown marks. */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function param(url: string, name: string): string | undefined {
  const m = new RegExp(`[?&]${name}=([^&]*)`).exec(url);
  if (!m) return undefined;
  try { return decodeURIComponent(m[1]) || undefined; } catch { return undefined; }
}

/** The conversation a line points to: its link, else the short id in backticks. */
function target(text: string): { session?: string; prompt?: string } {
  const url = LINK.exec(text)?.[2] ?? "";
  return { session: param(url, "session") ?? SHORT_ID.exec(text)?.[1], prompt: param(url, "prompt") };
}

export function parseTrees(markdown: string): Tree[] {
  const trees: Tree[] = [];
  let tree: Tree | undefined;
  let heading: string | undefined;
  let inFence = false;
  // Open list items above the current line. An offshoot's points hang on it; a point only names what comes from it.
  let stack: { indent: number; branch?: Offshoot; point?: TreePoint; owner: Branch }[] = [];

  markdown.split(/\r?\n/).forEach((raw, line) => {
    if (/^\s*(```|~~~)/.test(raw)) { inFence = !inFence; return; }
    if (inFence) return;
    const h = HEADING.exec(raw);
    if (h) {
      stack = [];
      heading = undefined;
      if (h[1].length > 2) { heading = plain(h[2]); return; }
      tree = undefined;
      if (h[1].length !== 2 || !h[2].startsWith("🌳")) return;
      const body = h[2].slice("🌳".length).trim();
      // "[theme](link) · 27/12 · `id`": the theme itself may hold a " · ".
      const parts = body.split(" · ");
      const tail = (re: RegExp) => (parts.length > 1 && re.test(parts[parts.length - 1]) ? parts.pop() : undefined);
      tail(/^`[0-9a-f-]+`$/);
      const date = tail(/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/);
      tree = { line, title: plain(parts.join(" · ")), date, session: target(body).session, points: [], offshoots: [] };
      trees.push(tree);
      return;
    }
    if (!tree) return;
    const popTo = (indent: number): Branch => {
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      const above = stack[stack.length - 1];
      return above?.branch ?? above?.owner ?? tree!;
    };
    const width = (space: string) => space.replace(/\t/g, "  ").length;

    const o = OFFSHOOT.exec(raw);
    const number = o && /Offshoot\s+(\d+(?:\.\d+)*)/i.exec(o[3])?.[1];
    if (o && number) {
      const indent = width(o[1]);
      const owner = popTo(indent);
      const point = stack[stack.length - 1]?.point;
      // The title follows the bold "Offshoot N".
      const title = plain(o[3].replace(/^.*?\*\*.*?\*\*\s*:?\s*/, "").replace(SHORT_ID, "")).replace(/[\s·]+$/, "");
      const branch: Offshoot = {
        line, number, title: title || `Offshoot ${number}`, closed: o[2] === "✅", ...target(o[3]),
        from: point?.text, points: [], offshoots: [],
      };
      owner.offshoots.push(branch);
      // The point is now this offshoot's business: it is not listed on its own.
      if (point) owner.points = owner.points.filter((p) => p !== point);
      stack.push({ indent, branch, owner });
      return;
    }
    const p = POINT.exec(raw);
    if (p) {
      const indent = width(p[1]);
      const owner = popTo(indent);
      const point: TreePoint = { line, text: plain(p[3]), heading: owner === tree ? heading : undefined };
      if (p[2] === " ") owner.points.push(point);
      stack.push({ indent, point, owner });
      return;
    }
    const n = NOTE.exec(raw);
    const branch = stack[stack.length - 1]?.branch;
    if (n && branch) branch[n[1].toLowerCase() as "origin" | "conclusion"] = plain(n[2]);
  });
  return trees;
}

/** Every conversation of a tree: the trunk, then its offshoots, nested ones included. */
export function sessionsOf(branch: Branch): string[] {
  return [...(branch.session ? [branch.session] : []), ...branch.offshoots.flatMap(sessionsOf)];
}

/** The full id behind a whole or short session id, if that session exists (and only one fits). */
export function findSession(id: string | undefined, known: string[]): string | undefined {
  if (!id) return undefined;
  if (known.includes(id)) return id;
  const hits = id.length >= 8 ? known.filter((k) => k.startsWith(id)) : [];
  return hits.length === 1 ? hits[0] : undefined;
}

export interface TreeMark { mark: string; note: string }

/** What each session is in the trees, by session id: "🌳" for a trunk, "🌿 4.1" for an offshoot, "✅ 2" once closed. */
export function treeMarks(trees: Tree[], known: string[]): Map<string, TreeMark> {
  const out = new Map<string, TreeMark>();
  for (const tree of trees) {
    const add = (o: Offshoot) => {
      const id = findSession(o.session, known);
      if (id) out.set(id, { mark: `${o.closed ? "✅" : "🌿"} ${o.number}`, note: `Offshoot ${o.number} of "${tree.title}"${o.closed ? " (closed)" : ""}` });
      o.offshoots.forEach(add);
    };
    tree.offshoots.forEach(add);
    const trunk = findSession(tree.session, known);
    if (trunk) out.set(trunk, { mark: "🌳", note: `Trunk of the tree "${tree.title}"` });
  }
  return out;
}

/**
 * Whether a desk shows a tree: one of its conversations is in a group of the
 * desk, or none of them has a group. `shows` is undefined for a session with no group.
 */
export function treeInDesk(tree: Tree, known: string[], shows: (sessionId: string) => boolean | undefined): boolean {
  const seen = sessionsOf(tree).map((id) => findSession(id, known)).map((id) => (id ? shows(id) : undefined));
  return seen.includes(true) || !seen.includes(false);
}
