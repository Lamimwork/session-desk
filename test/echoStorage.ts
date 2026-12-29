import type { MementoLike } from "../src/types";

/**
 * A model of how VS Code stores globalState, for tests: one value for the whole
 * extension, sent whole on every write, and echoed back over the copy in memory.
 * Written after reading the source of VS Code's extension host and storage.
 */
export class EchoStorage {
  private disk: string;
  private readonly windows: EchoWindow[] = [];
  /** ms: a message between processes; and the pause before a window's value goes to the shared storage. */
  constructor(initial: Record<string, unknown> = {}, readonly latency = 2, readonly flushDelay = 100) {
    this.disk = JSON.stringify(initial);
  }
  open(): EchoWindow {
    const w = new EchoWindow(this, this.disk);
    this.windows.push(w);
    return w;
  }
  saved(): Record<string, unknown> { return JSON.parse(this.disk); }
  /** A window flushed: every window hears about it, the sender included. */
  flushed(value: string): void {
    setTimeout(() => {
      this.disk = value;
      for (const w of this.windows) setTimeout(() => w.fromOutside(value), this.latency);
    }, this.latency);
  }
}

export class EchoWindow implements MementoLike {
  private memory: Record<string, unknown>;
  private cache: string;
  private scheduled: (() => void)[] | undefined;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  writes = 0;
  constructor(private readonly storage: EchoStorage, initial: string) {
    this.cache = initial;
    this.memory = JSON.parse(initial);
  }
  get<T>(key: string): T | undefined;
  get<T>(key: string, def: T): T;
  get<T>(key: string, def?: T): T | undefined { return (this.memory[key] as T | undefined) ?? def; }
  keys(): string[] { return Object.keys(this.memory); }
  setKeysForSync(): void {}
  update(key: string, value: unknown): Promise<void> {
    this.memory[key] = value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    return new Promise((resolve) => {
      if (this.scheduled) { this.scheduled.push(resolve); return; }
      const waiting = (this.scheduled = [resolve]);
      setTimeout(() => {
        this.scheduled = undefined;
        this.writes++;
        const whole = JSON.stringify(this.memory);
        setTimeout(() => { this.store(whole); setTimeout(() => waiting.forEach((r) => r()), this.storage.latency); }, this.storage.latency);
      }, 0);
    });
  }
  private store(value: string): void {
    if (this.cache === value) return;
    this.cache = value;
    this.echo();
    this.flushTimer ??= setTimeout(() => { this.flushTimer = undefined; this.storage.flushed(this.cache); }, this.storage.flushDelay);
  }
  fromOutside(value: string): void {
    if (this.cache === value) return;
    this.cache = value;
    this.echo();
  }
  private echo(): void {
    const value = this.cache;
    setTimeout(() => { this.memory = JSON.parse(value); }, this.storage.latency);
  }
}
