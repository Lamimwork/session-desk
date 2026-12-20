/**
 * The tasks file as an outline for the Tasks panel: its headings, in file order,
 * each with its open items (`- [ ] …`). Prose, done items and empty sections are left out.
 * Pure: no VS Code API, so it can be tested.
 */

export interface OutlineItem {
  line: number;      // 0-based line in the file
  depth: number;     // 0 for a top-level item, 1 for an item nested under another, …
  marker: string;    // what comes before the bold lead, as HTML ("🔴")
  lead: string;      // the bold lead, as HTML (or the whole item when nothing is bold)
  rest: string;      // what follows the lead, as HTML
  urgent: boolean;   // carries 🔴
  overdue: boolean;  // listed under the "today" heading with a date that has passed
}

export interface OutlineSection {
  id: string;        // the heading path, "Waiting / Ana": stable while the headings keep their names
  title: string;     // as HTML
  level: number;     // 1 for the document's title, 2 for "##", …
  line: number;
  today: boolean;    // the "today" heading
  items: OutlineItem[];
  children: OutlineSection[];
  open: number;      // open items here and in the sub-sections
  urgent: number;    // of those, the ones with 🔴
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const ITEM = /^(\s*)[-*+] \[( |x|X)\] (.*)$/;
const BOLD = /\*\*(.+?)\*\*/;
const DATE = /^(\d{1,2})\/(\d{1,2})$/;
const URGENT = "🔴";

function norm(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A code span that names a file or folder: it has a slash, or ends in an extension. */
function looksLikePath(text: string): boolean {
  return !/\s{2}/.test(text) && (/[\\/]/.test(text) || /\.[A-Za-z0-9]{1,5}$/.test(text)) && !/^https?:/.test(text);
}

const INLINE = new RegExp([
  "`([^`]+)`",                                       // 1 code
  "\\[([^\\]]+)\\]\\(([^)\\s]+)\\)",                  // 2 text, 3 url
  "(https?:\\/\\/[^\\s<>()]*[^\\s<>().,;:!?'\"])",    // 4 bare url
  "\\*\\*(.+?)\\*\\*",                               // 5 bold
  "\\*([^*\\s](?:[^*]*[^*\\s])?)\\*",                // 6 italic
].join("|"), "g");

/**
 * The inline Markdown of one line, as HTML: bold, italic, code, links.
 * Links carry `data-href`, code spans that look like paths carry `data-path`:
 * the panel's script turns clicks on them into messages.
 */
export function inlineHtml(text: string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out += escapeHtml(text.slice(last, m.index));
    last = m.index! + m[0].length;
    if (m[1] !== undefined) {
      const code = escapeHtml(m[1]);
      out += looksLikePath(m[1]) ? `<code class="path" data-path="${code}">${code}</code>` : `<code>${code}</code>`;
    } else if (m[2] !== undefined) {
      out += `<a data-href="${escapeHtml(m[3])}">${inlineHtml(m[2])}</a>`;
    } else if (m[4] !== undefined) {
      out += `<a data-href="${escapeHtml(m[4])}">${escapeHtml(m[4])}</a>`;
    } else if (m[5] !== undefined) {
      out += `<strong>${inlineHtml(m[5])}</strong>`;
    } else {
      out += `<em>${inlineHtml(m[6])}</em>`;
    }
  }
  return out + escapeHtml(text.slice(last));
}

/**
 * Whether "dd/mm" is before today. Without a year, the date is taken in the year that puts it
 * within half a year of today: in December, "02/01" is next January; in January, "30/11" is last November.
 */
export function isPast(ddmm: string, now: Date): boolean {
  const m = DATE.exec(ddmm.trim());
  if (!m) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const HALF_YEAR = 183 * 86_400_000;
  const at = (year: number) => new Date(year, Number(m[2]) - 1, Number(m[1]));
  let date = at(now.getFullYear());
  if (date.getTime() - today.getTime() > HALF_YEAR) date = at(now.getFullYear() - 1);
  else if (today.getTime() - date.getTime() > HALF_YEAR) date = at(now.getFullYear() + 1);
  return date < today;
}

export function parseOutline(markdown: string, todayHeading = "Today", now = new Date()): OutlineSection {
  const root: OutlineSection = { id: "", title: "", level: 0, line: 0, today: false, items: [], children: [], open: 0, urgent: 0 };
  const stack: OutlineSection[] = [root];
  const today = norm(todayHeading);
  let lastItem: { item: OutlineItem; indent: number; raw: string } | undefined;
  let inFence = false;

  markdown.split(/\r?\n/).forEach((raw, line) => {
    if (/^\s*(```|~~~)/.test(raw)) { inFence = !inFence; lastItem = undefined; return; }
    if (inFence) return;
    const h = HEADING.exec(raw);
    if (h) {
      lastItem = undefined;
      const level = h[1].length;
      const title = h[2];
      if (level === 1 && root.title === "") { root.title = inlineHtml(title); root.line = line; return; }
      while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
      const parent = stack[stack.length - 1];
      const plainTitle = title.replace(/[*`]/g, "").trim();
      const section: OutlineSection = {
        id: parent.id ? `${parent.id} / ${plainTitle}` : plainTitle,
        title: inlineHtml(title), level, line,
        today: norm(plainTitle) === today,
        items: [], children: [], open: 0, urgent: 0,
      };
      parent.children.push(section);
      stack.push(section);
      return;
    }
    const m = ITEM.exec(raw);
    if (m) {
      lastItem = undefined;
      if (m[2] !== " ") return; // done
      const indent = m[1].replace(/\t/g, "  ").length;
      const body = m[3];
      const section = stack[stack.length - 1];
      const bold = BOLD.exec(body);
      const leadText = bold ? bold[1] : body;
      const rest = bold ? body.slice(bold.index + bold[0].length).replace(/^[\s:·\-–—]+/, "") : "";
      const firstTag = leadText.split(" · ")[0];
      const item: OutlineItem = {
        line,
        depth: Math.floor(indent / 2),
        marker: bold ? inlineHtml(body.slice(0, bold.index).trim()) : "",
        lead: inlineHtml(leadText),
        rest: inlineHtml(rest),
        urgent: body.includes(URGENT),
        overdue: section.today && isPast(firstTag, now),
      };
      section.items.push(item);
      lastItem = { item, indent, raw: rest };
      return;
    }
    // An indented line right after an item continues it.
    if (lastItem && raw.trim() && /^\s/.test(raw) && !/^\s*[-*+] /.test(raw)) {
      lastItem.raw = `${lastItem.raw} ${raw.trim()}`.trim();
      lastItem.item.rest = inlineHtml(lastItem.raw);
      return;
    }
    if (!raw.trim()) return; // a blank line may sit between an item and its continuation
    lastItem = undefined;
  });

  const count = (s: OutlineSection): void => {
    s.children.forEach(count);
    s.children = s.children.filter((c) => c.open > 0);
    s.open = s.items.length + s.children.reduce((n, c) => n + c.open, 0);
    s.urgent = s.items.filter((i) => i.urgent).length + s.children.reduce((n, c) => n + c.urgent, 0);
  };
  count(root);
  return root;
}

/** The body of the Tasks panel for an outline: sections that fold, with their open items. */
export function outlineHtml(root: OutlineSection, collapsed: ReadonlySet<string>): string {
  const item = (i: OutlineItem): string =>
    `<div class="item${i.overdue ? " overdue" : ""}${i.rest ? " has-rest" : ""}" data-line="${i.line}" style="--depth:${i.depth}" title="Double-click to open the file at this item">`
    + `<span class="box">☐</span><div class="text">`
    + `<div class="lead">${i.marker ? `<span class="marker">${i.marker}</span> ` : ""}${i.lead}</div>`
    + (i.rest ? `<div class="rest">${i.rest}</div>` : "")
    + `</div></div>`;
  const section = (s: OutlineSection): string =>
    `<section class="level-${Math.min(s.level, 4)}${collapsed.has(s.id) ? " closed" : ""}${s.today ? " today" : ""}" data-id="${escapeHtml(s.id)}">`
    + `<div class="head"><span class="chevron"></span><span class="title">${s.title}</span>`
    + `<span class="count">${s.urgent ? `<span class="urgent">🔴${s.urgent}</span> ` : ""}${s.open}</span></div>`
    + `<div class="body">${s.items.map(item).join("")}${s.children.map(section).join("")}</div></section>`;
  if (root.open === 0) return `<p class="empty">No open items.</p>`;
  return root.items.map(item).join("") + root.children.map(section).join("");
}
