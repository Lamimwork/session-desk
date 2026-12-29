import { createReadStream } from "node:fs";
import * as fs from "node:fs/promises";
import { fallbackTitle, titleOf, truncate } from "./sessionScanner";
import type { SessionMeta } from "./types";

interface Found { custom: string; ai: string; first: string; read: number }

const CHUNK = 1 << 20;
const MARKS: { mark: Buffer; type: string; field: string; into: "custom" | "ai" }[] = [
  { mark: Buffer.from('"custom-title"'), type: "custom-title", field: "customTitle", into: "custom" },
  { mark: Buffer.from('"ai-title"'), type: "ai-title", field: "aiTitle", into: "ai" },
];
const NEWLINE = 10;

/** Look for titles in the whole lines of a piece of transcript, parsing only the lines that hold one. */
function scanLines(lines: Buffer, found: Found): void {
  for (const { mark, type, field, into } of MARKS) {
    for (let at = lines.indexOf(mark); at >= 0;) {
      const start = lines.lastIndexOf(NEWLINE, at) + 1;
      const nl = lines.indexOf(NEWLINE, at);
      const end = nl < 0 ? lines.length : nl;
      try {
        const obj = JSON.parse(lines.toString("utf8", start, end)) as Record<string, unknown>;
        const title = obj.type === type ? obj[field] : undefined;
        if (typeof title === "string" && title.trim()) found[into] = title.trim();
      } catch { /* not a whole line of JSON */ }
      at = lines.indexOf(mark, end);
    }
  }
  // The first prompt is near the top, so this loop stops early.
  for (let start = 0; !found.first && start < lines.length;) {
    const nl = lines.indexOf(NEWLINE, start);
    const end = nl < 0 ? lines.length : nl;
    const line = lines.toString("utf8", start, end);
    if (line.includes('"user"')) found.first = titleOf(line);
    start = end + 1;
  }
}

/** Continue reading a transcript from where the last look ended. */
async function scanFile(file: string, found: Found): Promise<void> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of createReadStream(file, { start: found.read, highWaterMark: CHUNK })) {
    const buf: Buffer = rest.length ? Buffer.concat([rest, chunk as Buffer]) : (chunk as Buffer);
    const cut = buf.lastIndexOf(NEWLINE) + 1;
    if (cut > 0) { scanLines(buf.subarray(0, cut), found); found.read += cut; }
    rest = buf.subarray(cut);
  }
}

/**
 * Titles for every session of every folder. Transcripts add up to gigabytes, so
 * only the lines that hold a title are parsed, a transcript that grew is read
 * from where it was left, and titles known for the same file date are reused.
 */
export class TitleScanner {
  private readonly found = new Map<string, Found>();
  private readonly titles = new Map<string, { mtimeMs: number; title: string }>();

  /** Titles saved earlier, by session id. */
  seed(id: string, mtimeMs: number, title: string): void {
    if (!this.titles.has(id)) this.titles.set(id, { mtimeMs, title });
  }

  async title(s: SessionMeta): Promise<string> {
    const known = this.titles.get(s.sessionId);
    if (known && known.mtimeMs === Math.floor(s.mtimeMs)) return known.title;
    let found = this.found.get(s.filePath) ?? { custom: "", ai: "", first: "", read: 0 };
    try {
      if ((await fs.stat(s.filePath)).size < found.read) found = { custom: "", ai: "", first: "", read: 0 };
      await scanFile(s.filePath, found);
    } catch { /* unreadable: the fallback below */ }
    this.found.set(s.filePath, found);
    const title = truncate(found.custom || found.ai || found.first) || fallbackTitle(s.sessionId);
    this.titles.set(s.sessionId, { mtimeMs: Math.floor(s.mtimeMs), title });
    return title;
  }
}
