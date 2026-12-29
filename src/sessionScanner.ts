import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { SessionMeta } from "./types";

const SYSTEM_PREFIXES = ["<ide_opened_file>", "<ide_selection>", "<system-reminder>", "<command-name>", "<command-message>", "<local-command-stdout>", "<local-command-caveat>", "<browser_instruction>"];
const MAX_TITLE = 60;

export function truncate(text: string): string {
  return text.length > MAX_TITLE ? text.slice(0, MAX_TITLE - 1) + "…" : text;
}

function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((c) => c && typeof c === "object" && (c as { type?: string }).type === "text")
      .map((c) => (c as { text?: string }).text ?? "")
      .join(" ");
  }
  return "";
}

function isSystemInjected(text: string): boolean {
  return SYSTEM_PREFIXES.some((p) => text.startsWith(p));
}

const MAX_SNIPPET = 300;

function snippet(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_SNIPPET ? flat.slice(0, MAX_SNIPPET - 1) + "…" : flat;
}

/** Text blocks added by the harness, not typed: `<some-tag>…` or "[Request interrupted…". */
function isInjectedBlock(text: string): boolean {
  return /^<[a-z][\w-]*>/i.test(text) || text.startsWith("[Request interrupted");
}

/** What the user typed in a message: its text blocks, minus the injected ones. */
function typedText(content: unknown): string {
  const blocks = typeof content === "string"
    ? [content]
    : Array.isArray(content)
      ? content
        .filter((c) => c && typeof c === "object" && (c as { type?: string }).type === "text")
        .map((c) => (c as { text?: string }).text ?? "")
      : [];
  return blocks.map((b) => b.trim()).filter((b) => b && !isInjectedBlock(b)).join(" ");
}

/** The last non-empty text block of an assistant message. */
function replyText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  for (let i = content.length - 1; i >= 0; i--) {
    const c = content[i] as { type?: string; text?: string } | null;
    if (c && c.type === "text" && typeof c.text === "string" && c.text.trim()) return c.text.trim();
  }
  return "";
}

export interface SessionSummary {
  title: string;       // see titleOf
  lastPrompt: string;  // the latest thing the user asked, "" if none
  lastReply: string;   // the end of Claude's latest answer, "" if none
}

/**
 * One pass over a transcript: its title, the user's latest request and the
 * latest answer. The request is whichever comes last: the `last-prompt` line
 * Claude Code records, or a message the user typed (older transcripts have only those).
 */
export function summarize(jsonlText: string): SessionSummary {
  let customTitle = "";
  let aiTitle = "";
  let firstPrompt = "";
  let lastPrompt = "";
  let lastReply = "";
  for (const line of jsonlText.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj: any;
    try { obj = JSON.parse(trimmed); } catch { continue; }
    if (obj?.type === "custom-title" && typeof obj.customTitle === "string" && obj.customTitle.trim()) {
      customTitle = obj.customTitle.trim();
      continue;
    }
    if (obj?.type === "ai-title" && typeof obj.aiTitle === "string" && obj.aiTitle.trim()) {
      aiTitle = obj.aiTitle.trim();
      continue;
    }
    if (obj?.type === "last-prompt" && typeof obj.lastPrompt === "string" && obj.lastPrompt.trim()) {
      lastPrompt = obj.lastPrompt;
      continue;
    }
    if (obj?.type === "assistant" && obj?.message?.role === "assistant") {
      if (obj.isSidechain || obj.isApiErrorMessage) continue;
      const text = replyText(obj.message.content);
      if (text) lastReply = text;
      continue;
    }
    if (obj?.type !== "user" || obj?.message?.role !== "user") continue;
    if (!firstPrompt) {
      const text = extractText(obj.message.content).replace(/\s+/g, " ").trim();
      if (text && !isSystemInjected(text)) firstPrompt = text;
    }
    // Tool results, notes the harness writes as the user, and compaction summaries are not requests.
    if (obj.isMeta || obj.isSidechain || obj.isCompactSummary || obj.isVisibleInTranscriptOnly) continue;
    const typed = typedText(obj.message.content);
    if (typed) lastPrompt = typed;
  }
  return {
    title: truncate(customTitle || aiTitle || firstPrompt),
    lastPrompt: snippet(lastPrompt),
    // Answers are Markdown; the marks would show as noise in a hover.
    lastReply: snippet(lastReply.replace(/^[>#\s]+/gm, "").replace(/\*\*|`/g, "")),
  };
}

/**
 * Session title as Claude Code shows it: the latest name set by the user
 * (`custom-title`), else the latest auto-generated one (`ai-title`), else the
 * first human-typed prompt. Returns "" if none.
 */
export function titleOf(jsonlText: string): string {
  return summarize(jsonlText).title;
}

export function fallbackTitle(sessionId: string): string {
  return `Session ${sessionId.slice(0, 8)}`;
}

/**
 * List the sessions in a ~/.claude/projects/<encoded> directory, mtime desc,
 * without reading the transcripts: `title` is left empty. Use TitleCache to fill it.
 */
export async function listSessions(projectsDir: string): Promise<SessionMeta[]> {
  let entries: string[];
  try { entries = await fs.readdir(projectsDir); }
  catch { return []; }

  const out: SessionMeta[] = [];
  for (const name of entries) {
    if (!name.endsWith(".jsonl")) continue;
    const sessionId = name.slice(0, -".jsonl".length);
    const full = path.join(projectsDir, name);
    try {
      const stat = await fs.stat(full);
      out.push({ sessionId, mtimeMs: stat.mtimeMs, title: "", filePath: full });
    } catch { /* skip unreadable file */ }
  }
  out.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return out;
}

/** Reads titles (and the latest request and answer) on demand and keeps them until the transcript changes. */
export class TitleCache {
  private readonly cache = new Map<string, { mtimeMs: number; summary: SessionSummary }>();

  async fill(sessions: SessionMeta[]): Promise<SessionMeta[]> {
    return Promise.all(sessions.map(async (s) => {
      const hit = this.cache.get(s.filePath);
      if (hit && hit.mtimeMs === s.mtimeMs) return { ...s, ...hit.summary };
      let summary: SessionSummary;
      try { summary = summarize(await fs.readFile(s.filePath, "utf8")); }
      catch { summary = { title: "", lastPrompt: "", lastReply: "" }; }
      if (!summary.title) summary = { ...summary, title: fallbackTitle(s.sessionId) };
      this.cache.set(s.filePath, { mtimeMs: s.mtimeMs, summary });
      return { ...s, ...summary };
    }));
  }
}

/** Scan a ~/.claude/projects/<encoded> directory into session metadata with titles, mtime desc. */
export async function scanSessions(projectsDir: string): Promise<SessionMeta[]> {
  return new TitleCache().fill(await listSessions(projectsDir));
}
