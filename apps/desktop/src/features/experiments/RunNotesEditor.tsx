/**
 * A run's note, tags and pin, edited in place and written to the run's
 * notes.json only when the user presses Save (or Pin). See notes.ts.
 */
import * as React from "react";
import { Badge, Button, Icon, Input, ResultArrival, SectionLabel, Textarea } from "@nexis/design";
import { MAX_NOTE_CHARS, MAX_TAG_CHARS, MAX_TAGS, notesOf, type NotesTarget, parseTags, sameNotes, saveRunNotes } from "./notes";

export function RunNotesEditor({ run }: { run: NotesTarget }) {
  const shown = notesOf(run);
  const [note, setNote] = React.useState(shown.note);
  const [tagText, setTagText] = React.useState(shown.tags.join(", "));
  const [saving, setSaving] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState(0);
  const draft = { note, tags: parseTags(tagText), pinned: run.pinned };
  const dirty = !sameNotes(draft, shown);

  // A newer version from disk replaces the draft only when there are no edits.
  const shownKey = JSON.stringify(shown);
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  React.useEffect(() => {
    if (dirtyRef.current) return;
    setNote(shown.note);
    setTagText(shown.tags.join(", "));
  }, [shownKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const tooLong = note.length > MAX_NOTE_CHARS;
  const badTag = draft.tags.find((t) => t.length > MAX_TAG_CHARS);
  const tooMany = draft.tags.length > MAX_TAGS;
  const problem = tooLong
    ? `A note can be at most ${MAX_NOTE_CHARS.toLocaleString()} characters.`
    : badTag
      ? `Tags can be at most ${MAX_TAG_CHARS} characters.`
      : tooMany
        ? `At most ${MAX_TAGS} tags.`
        : null;

  const write = async (next: typeof draft) => {
    setSaving(true);
    const saved = await saveRunNotes(run, next);
    setSaving(false);
    if (saved) {
      setNote(saved.note);
      setTagText(saved.tags.join(", "));
      setSavedAt(Date.now());
    }
  };

  return (
    <ResultArrival replayKey={savedAt} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <SectionLabel className="flex-1">Notes</SectionLabel>
        <Button
          size="xs"
          variant={run.pinned ? "secondary" : "ghost"}
          disabled={saving}
          aria-pressed={run.pinned}
          title={run.pinned ? "Unpin this run (writes notes.json)" : "Pin this run to the top of the list (writes notes.json)"}
          onClick={() => void write({ ...shown, pinned: !run.pinned })}
        >
          <Icon name="pin" size="xs" active={run.pinned} className={run.pinned ? "text-brand" : undefined} />
          {run.pinned ? "Pinned" : "Pin"}
        </Button>
      </div>
      <Input
        value={tagText}
        onChange={(e) => setTagText(e.target.value)}
        placeholder="Tags, separated by commas"
        aria-label="Tags"
        className="h-7 text-xs"
      />
      {draft.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {draft.tags.map((t) => (
            <Badge key={t} variant="outline" className="h-4 px-1 text-[9.5px]">
              {t}
            </Badge>
          ))}
        </div>
      )}
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="What was this run for? What did you learn?"
        aria-label="Note"
        rows={3}
        className="min-h-16 text-xs"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && dirty && !problem) void write(draft);
        }}
      />
      {problem && <p className="text-[11px] text-destructive">{problem}</p>}
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[10.5px] leading-snug text-muted-foreground">
          Saved to <span className="font-mono">notes.json</span> in the run folder, where Nexis reads it too.
        </p>
        <Button
          size="xs"
          variant="ghost"
          disabled={!dirty || saving}
          onClick={() => {
            setNote(shown.note);
            setTagText(shown.tags.join(", "));
          }}
        >
          Revert
        </Button>
        <Button size="xs" variant={dirty ? "brand" : "ghost"} disabled={!dirty || saving || problem !== null} onClick={() => void write(draft)}>
          <Icon name="save" /> {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </ResultArrival>
  );
}
