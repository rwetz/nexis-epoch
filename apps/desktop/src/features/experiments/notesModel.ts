/**
 * The pure half of notes editing (no IPC, no UI), so it is unit-tested.
 */
import type { IndexedRun, RunNotes } from "@epoch/types/backend";

/** Limits enforced by the backend, mirrored for the editor's hints. */
export const MAX_NOTE_CHARS = 10_000;
export const MAX_TAGS = 32;
export const MAX_TAG_CHARS = 48;

/** What a save needs to know about a run: where it is, and what the user was shown. */
export type NotesTarget = Pick<IndexedRun, "runDir" | "runId" | "note" | "tags" | "pinned">;

export const notesOf = (run: Pick<IndexedRun, "note" | "tags" | "pinned">): RunNotes => ({
  note: run.note,
  tags: run.tags,
  pinned: run.pinned,
});

/** "a, b,  A ,c" → ["a", "b", "c"]: trimmed, empties and case-insensitive repeats dropped. */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const raw of input.split(",")) {
    const t = raw.trim();
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out;
}

export function sameNotes(a: RunNotes, b: RunNotes): boolean {
  return a.note === b.note && a.pinned === b.pinned && a.tags.length === b.tags.length && a.tags.every((t, i) => t === b.tags[i]);
}
