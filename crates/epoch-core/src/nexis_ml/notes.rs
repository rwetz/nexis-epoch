//! Writing a run's `notes.json`: Epoch's only write into a run store.
//!
//! The format is Nexis's (`src/modules/ml/lib/notes.ts`): `{ note, tags,
//! pinned }`, pretty-printed with two spaces and a trailing newline, so a
//! file Epoch writes is the file Nexis would have written. Fields Epoch
//! doesn't know are kept. Nothing else in the run directory is touched.
//!
//! The write is a compare-and-swap: the caller passes the notes it showed
//! the user, and if the file now says something else (Nexis annotated the
//! run meanwhile) the write is refused as a conflict instead of silently
//! replacing the other edit. The file is replaced atomically.

use std::path::Path;

use serde::Serialize;

use super::run_store::RunNotes;
use crate::error::{CoreError, Result};
use crate::fs::atomic_write;

pub const NOTES_FILE: &str = "notes.json";
pub const MAX_NOTE_CHARS: usize = 10_000;
pub const MAX_TAGS: usize = 32;
pub const MAX_TAG_CHARS: usize = 48;

/// Trim tags, drop empty and duplicate ones (keeping the first spelling),
/// and enforce the size limits.
pub fn normalize(notes: &RunNotes) -> Result<RunNotes> {
    if notes.note.chars().count() > MAX_NOTE_CHARS {
        return Err(CoreError::Invalid(format!(
            "a note can be at most {MAX_NOTE_CHARS} characters"
        )));
    }
    let mut tags: Vec<String> = Vec::new();
    for t in &notes.tags {
        let t = t.trim();
        if t.is_empty() || tags.iter().any(|x| x.eq_ignore_ascii_case(t)) {
            continue;
        }
        if t.chars().count() > MAX_TAG_CHARS {
            return Err(CoreError::Invalid(format!(
                "a tag can be at most {MAX_TAG_CHARS} characters"
            )));
        }
        if t.chars().any(char::is_control) {
            return Err(CoreError::Invalid(
                "tags can't contain control characters".into(),
            ));
        }
        tags.push(t.to_owned());
    }
    if tags.len() > MAX_TAGS {
        return Err(CoreError::Invalid(format!(
            "a run can have at most {MAX_TAGS} tags"
        )));
    }
    Ok(RunNotes {
        note: notes.note.trim_end().to_owned(),
        tags,
        pinned: notes.pinned,
    })
}

/// The notes in `run_dir/notes.json` now, and the parsed object (to keep
/// unknown fields). Absent or unreadable JSON reads as empty, like Nexis.
fn current(run_dir: &Path) -> Result<(RunNotes, serde_json::Map<String, serde_json::Value>)> {
    let path = run_dir.join(NOTES_FILE);
    match std::fs::read_to_string(&path) {
        Ok(text) => match serde_json::from_str::<serde_json::Value>(&text) {
            Ok(serde_json::Value::Object(map)) => {
                let notes = RunNotes::from_value(&serde_json::Value::Object(map.clone()));
                Ok((notes, map))
            }
            _ => Ok((RunNotes::default(), serde_json::Map::new())),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Ok((RunNotes::default(), serde_json::Map::new()))
        }
        Err(e) => Err(CoreError::io(&path, e)),
    }
}

#[derive(Serialize)]
struct NotesFile<'a> {
    note: &'a str,
    tags: &'a [String],
    pinned: bool,
    #[serde(flatten)]
    extra: serde_json::Map<String, serde_json::Value>,
}

/// Replace the run's notes with `notes` if the file still says `expected`.
/// Returns what was written (normalized).
pub fn write_notes(run_dir: &Path, expected: &RunNotes, notes: &RunNotes) -> Result<RunNotes> {
    if !run_dir.is_dir() {
        return Err(CoreError::NotFound {
            path: run_dir.to_path_buf(),
        });
    }
    let notes = normalize(notes)?;
    let (on_disk, mut extra) = current(run_dir)?;
    if on_disk != *expected {
        return Err(CoreError::Conflict {
            path: run_dir.join(NOTES_FILE),
        });
    }
    for k in ["note", "tags", "pinned"] {
        extra.remove(k);
    }
    let file = NotesFile {
        note: &notes.note,
        tags: &notes.tags,
        pinned: notes.pinned,
        extra,
    };
    let mut text = serde_json::to_string_pretty(&file)
        .map_err(|e| CoreError::Invalid(format!("couldn't encode notes: {e}")))?;
    text.push('\n');
    atomic_write(&run_dir.join(NOTES_FILE), text.as_bytes())?;
    Ok(notes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn notes(note: &str, tags: &[&str], pinned: bool) -> RunNotes {
        RunNotes {
            note: note.into(),
            tags: tags.iter().map(|t| (*t).to_owned()).collect(),
            pinned,
        }
    }

    #[test]
    fn writes_the_nexis_format() {
        let dir = tempfile::tempdir().unwrap();
        let out = write_notes(
            dir.path(),
            &RunNotes::default(),
            &notes("best so far ", &[" baseline", "lr", "LR", ""], true),
        )
        .unwrap();
        assert_eq!(out, notes("best so far", &["baseline", "lr"], true));
        let text = std::fs::read_to_string(dir.path().join(NOTES_FILE)).unwrap();
        // What Nexis's JSON.stringify(meta, null, 2) + "\n" produces.
        assert_eq!(
            text,
            "{\n  \"note\": \"best so far\",\n  \"tags\": [\n    \"baseline\",\n    \"lr\"\n  ],\n  \"pinned\": true\n}\n"
        );
        // And the reader agrees.
        let v: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(RunNotes::from_value(&v), out);
        // Only notes.json was created.
        let names: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names, [NOTES_FILE]);
    }

    #[test]
    fn keeps_unknown_fields_and_refuses_stale_writes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(NOTES_FILE);
        std::fs::write(
            &path,
            r#"{"note":"from nexis","tags":[],"pinned":false,"color":"red"}"#,
        )
        .unwrap();
        // The UI showed empty notes, but Nexis wrote one since: conflict.
        let stale = write_notes(dir.path(), &RunNotes::default(), &notes("mine", &[], false));
        assert!(matches!(stale, Err(CoreError::Conflict { .. })));
        assert!(std::fs::read_to_string(&path)
            .unwrap()
            .contains("from nexis"));

        write_notes(
            dir.path(),
            &notes("from nexis", &[], false),
            &notes("mine", &[], true),
        )
        .unwrap();
        let v: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v["note"], "mine");
        assert_eq!(v["pinned"], true);
        assert_eq!(v["color"], "red");
    }

    #[test]
    fn garbage_reads_as_empty_and_limits_hold() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(NOTES_FILE), "not json").unwrap();
        write_notes(dir.path(), &RunNotes::default(), &notes("", &["a"], false)).unwrap();
        let long = "x".repeat(MAX_NOTE_CHARS + 1);
        assert!(normalize(&notes(&long, &[], false)).is_err());
        assert!(normalize(&notes("", &[&"t".repeat(MAX_TAG_CHARS + 1)], false)).is_err());
        let many: Vec<String> = (0..=MAX_TAGS).map(|i| i.to_string()).collect();
        let many: Vec<&str> = many.iter().map(String::as_str).collect();
        assert!(normalize(&notes("", &many, false)).is_err());
        assert!(normalize(&notes("", &["a\nb"], false)).is_err());
    }

    #[test]
    fn a_missing_run_is_not_created() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("nope");
        assert!(matches!(
            write_notes(&gone, &RunNotes::default(), &RunNotes::default()),
            Err(CoreError::NotFound { .. })
        ));
        assert!(!gone.exists());
    }
}
