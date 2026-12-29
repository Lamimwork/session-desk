import type { MementoLike } from "./types";

/**
 * VS Code keeps an extension's whole globalState as ONE value. `update` changes
 * the copy in memory and sends all of it; every write also comes back as an echo
 * that replaces the copy in memory, from this window and from the others, right
 * away and again after storage is flushed (100 ms). When two writes overlap (at
 * startup, the import and the unread marks), an older echo can take the memory
 * back in time, and the next write then saves a state without the one before.
 * Hence the rules here: change every key in the same tick (one write), wait for
 * the echoes, look again, and repeat what is gone.
 */
export const SETTLE_MS = 400;
const TRIES = 10;
/** Another window's old copy can still arrive after one good look, so it takes two in a row. */
const GOOD_LOOKS = 2;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Change several keys in one single write. */
export async function updateTogether(memento: Pick<MementoLike, "update">, values: Record<string, unknown>): Promise<void> {
  await Promise.all(Object.entries(values).map(([key, value]) => memento.update(key, value)));
}

/**
 * Write until it sticks. `missing` says what still has to be written, given the
 * state at that moment; {} means it is all there. Throws if it never settles.
 */
export async function writeUntilKept(
  memento: Pick<MementoLike, "update">,
  missing: () => Record<string, unknown>,
  settleMs = SETTLE_MS,
): Promise<void> {
  let good = GOOD_LOOKS; // nothing to write from the start: done
  for (let i = 0; i < TRIES; i++) {
    const values = missing();
    if (Object.keys(values).length > 0) {
      good = 0;
      await updateTogether(memento, values);
    } else if (++good >= GOOD_LOOKS) {
      return;
    }
    await sleep(settleMs);
  }
  throw new Error("VS Code did not keep the changes.");
}
