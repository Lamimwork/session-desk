/** One open checkbox item of the tasks file. */
export interface Task {
  line: number;        // 0-based line in the file
  lead: string;        // the item's first bold run ("07/12 · Area · do the thing"), or the whole text
  rest: string;        // what follows the lead
  tags: string[];      // the lead split on " · "
  headings: string[];  // the headings above the item (below the document's title), outermost first
  today: boolean;      // listed under the "today" heading
}

const ITEM = /^\s*[-*+] \[ \] (.+)$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const BOLD = /\*\*(.+?)\*\*/;
const TAG_SEP = " · ";
const DATE = /\d{1,2}\/\d{1,2}/;

/** Compare tags and headings without case or accents. */
function norm(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

/** Drop the Markdown marks that would show as noise in a tree row. */
function plain(text: string): string {
  return text
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The open items (`- [ ] …`) of a Markdown task list. Done items (`- [x]`) are left out.
 * An item's tags come from its bold lead, split on " · "; the headings above it count as tags too.
 */
export function parseTasks(markdown: string, todayHeading = "Today"): Task[] {
  const today = norm(todayHeading);
  const stack: { level: number; text: string }[] = [];
  const out: Task[] = [];
  markdown.split(/\r?\n/).forEach((raw, line) => {
    const h = HEADING.exec(raw);
    if (h) {
      while (stack.length && stack[stack.length - 1].level >= h[1].length) stack.pop();
      stack.push({ level: h[1].length, text: plain(h[2]) });
      return;
    }
    const m = ITEM.exec(raw);
    if (!m) return;
    const body = m[1];
    const bold = BOLD.exec(body);
    const lead = plain(bold ? bold[1] : body);
    const rest = bold ? plain(body.slice(bold.index + bold[0].length)).replace(/^[:·\-–—\s]+/, "") : "";
    // The document's title (level 1) says nothing about one item.
    const headings = stack.filter((s) => s.level > 1).map((s) => s.text);
    out.push({
      line,
      lead,
      rest,
      tags: lead.split(TAG_SEP).map((t) => t.trim()).filter(Boolean),
      headings,
      today: headings.some((x) => norm(x) === today),
    });
  });
  return out;
}

/** Whether a task belongs to a tag: one of its lead's parts, or a heading above it, is that tag. */
function hasTag(task: Task, tag: string): boolean {
  const t = norm(tag);
  return t !== "" && (task.tags.some((x) => norm(x) === t) || task.headings.some((x) => norm(x) === t));
}

export interface TagTasks {
  open: Task[];    // the tag's open tasks, in file order, without the ones under "today"
  today: boolean;  // one of today's tasks carries the tag
}

/**
 * The tasks of one tag. The "today" section repeats items listed elsewhere,
 * so it is not counted: it only raises the `today` flag.
 */
export function tasksFor(tasks: Task[], tag: string): TagTasks {
  const mine = tasks.filter((t) => hasTag(t, tag));
  return { open: mine.filter((t) => !t.today), today: mine.some((t) => t.today) };
}

/**
 * The tags a group can be linked to, most used first: the parts of each lead
 * (dates and the last part, which is the action, left out) and the headings.
 */
export function knownTags(tasks: Task[], todayHeading = "Today"): { tag: string; count: number }[] {
  const seen = new Map<string, string>();
  const add = (tag: string) => { if (!seen.has(norm(tag))) seen.set(norm(tag), tag); };
  for (const task of tasks) {
    task.tags.slice(0, -1).filter((t) => !DATE.test(t)).forEach(add);
    task.headings.filter((x) => norm(x) !== norm(todayHeading)).forEach(add);
  }
  return [...seen.values()]
    .map((tag) => ({ tag, count: tasksFor(tasks, tag).open.length }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Short text for a group header: "3 tasks · today", "today", or "" when the tag has nothing open. */
export function tasksSummary(found: TagTasks): string {
  const parts: string[] = [];
  if (found.open.length) parts.push(`${found.open.length} task${found.open.length === 1 ? "" : "s"}`);
  if (found.today) parts.push("today");
  return parts.join(" · ");
}
