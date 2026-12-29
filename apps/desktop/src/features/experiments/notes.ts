/**
 * Editing a run's note, tags and pin: Epoch's only write into a run store
 * (`notes.json`, the Nexis format; epoch-core `nexis_ml::notes`). Every
 * call here comes from an explicit user action (Save, Pin); nothing writes
 * on open, on selection or as a side effect.
 */
import { toast } from "@nexis/design";
import { api } from "@epoch/lib/api";
import { BackendError, errorMessage } from "@epoch/lib/ipc";
import type { RunNotes } from "@epoch/types/backend";
import { notesOf, type NotesTarget } from "./notesModel";
import { runLabel, useExperiments } from "./store";

export * from "./notesModel";

/**
 * Write `next` for `run`. `run` carries what the user was shown; if the
 * file changed since (Nexis annotated the run), the backend refuses, the
 * index is refreshed and the user is told to look again. Resolves to the
 * saved notes, or null when nothing was written.
 */
export async function saveRunNotes(run: NotesTarget, next: RunNotes): Promise<RunNotes | null> {
  const store = useExperiments.getState();
  try {
    const saved = await api.experimentNotesSave(run.runDir, notesOf(run), next);
    await store.reload();
    store.loadDetail(run.runDir, true);
    return saved;
  } catch (e) {
    if (e instanceof BackendError && e.code === "conflict") {
      toast.error("Notes changed elsewhere", {
        description: `${runLabel(run)}'s notes.json was edited (in Nexis?) since Epoch read it. Showing the current version; make your change again.`,
      });
      await store.reindex().catch(() => "");
    } else {
      toast.error("Couldn't save notes", { description: errorMessage(e) });
    }
    return null;
  }
}

/** Pin or unpin: one click, one write. */
export async function togglePin(run: NotesTarget): Promise<void> {
  const saved = await saveRunNotes(run, { ...notesOf(run), pinned: !run.pinned });
  if (saved) toast.success(saved.pinned ? `Pinned ${runLabel(run)}` : `Unpinned ${runLabel(run)}`);
}
