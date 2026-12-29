//! Which form, if any, a TOML file gets.
//!
//! In order:
//!
//! 1. A `#:schema <path>` directive in the file's leading comments (the
//!    convention Taplo and Even Better TOML use), relative to the file.
//!    Remote (`http…`) schemas are not fetched.
//! 2. A sibling `<stem>.schema.json` (`train.toml` → `train.schema.json`).
//! 3. A file named `train.toml`: the built-in Nexis ML catalogue.
//!
//! A project's own schema wins over the built-in one, since it says more
//! about that project. A schema that can't be read or parsed isn't an
//! error for the editor: the lookup returns no form and a note saying why.

use serde::Serialize;

use epoch_core::paths::ProjectRoot;

use super::{from_json_schema, nexis_ml_train_schema, FormSchema, MAX_SCHEMA_BYTES};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaLookup {
    pub schema: Option<FormSchema>,
    /// Why a schema the file points at wasn't used.
    pub note: Option<String>,
}

/// `#:schema …` among the leading comment lines.
fn directive(text: &str) -> Option<&str> {
    for line in text.lines() {
        let t = line.trim();
        if t.is_empty() {
            continue;
        }
        let Some(comment) = t.strip_prefix('#') else {
            break;
        };
        if let Some(rest) = comment.strip_prefix(":schema") {
            let target = rest.trim();
            return (!target.is_empty()).then_some(target);
        }
    }
    None
}

/// Join `rel` onto the directory of `file`, both `/`-separated and
/// project-relative, resolving `.` and `..`; None if it would leave the
/// project.
fn join_relative(file: &str, rel: &str) -> Option<String> {
    let mut parts: Vec<&str> = file.split('/').filter(|p| !p.is_empty()).collect();
    parts.pop();
    let rel = rel.replace('\\', "/");
    for seg in rel.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            s => parts.push(s),
        }
    }
    Some(parts.join("/"))
}

fn load(root: &ProjectRoot, rel: &str) -> Result<FormSchema, String> {
    let path = root.resolve(rel).map_err(|e| e.to_string())?;
    let meta = std::fs::metadata(&path).map_err(|_| format!("{rel} was not found"))?;
    if meta.len() > MAX_SCHEMA_BYTES as u64 {
        return Err(format!(
            "{rel} is larger than {} KB",
            MAX_SCHEMA_BYTES / 1024
        ));
    }
    let text = std::fs::read_to_string(&path).map_err(|e| format!("{rel}: {e}"))?;
    from_json_schema(&text, rel)
}

/// Find the form for the TOML file at project-relative `path`, whose current
/// contents are `text` (the editor's, possibly unsaved).
pub fn find_schema(root: &ProjectRoot, path: &str, text: &str) -> SchemaLookup {
    let path = path.replace('\\', "/");
    let fallback = |note: Option<String>| SchemaLookup {
        schema: path
            .rsplit('/')
            .next()
            .is_some_and(|n| n.eq_ignore_ascii_case("train.toml"))
            .then(nexis_ml_train_schema),
        note,
    };
    if let Some(target) = directive(text) {
        if target.contains("://") {
            return fallback(Some(format!(
                "#:schema points at {target}; Epoch doesn't fetch remote schemas"
            )));
        }
        let Some(rel) = join_relative(&path, target) else {
            return fallback(Some(format!("#:schema {target} is outside the project")));
        };
        return match load(root, &rel) {
            Ok(schema) => SchemaLookup {
                schema: Some(schema),
                note: None,
            },
            Err(e) => fallback(Some(e)),
        };
    }
    let stem = path.strip_suffix(".toml").unwrap_or(&path);
    let sibling = format!("{stem}.schema.json");
    if root.resolve(&sibling).is_ok_and(|p| p.is_file()) {
        return match load(root, &sibling) {
            Ok(schema) => SchemaLookup {
                schema: Some(schema),
                note: None,
            },
            Err(e) => fallback(Some(e)),
        };
    }
    fallback(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::form::SchemaSource;

    const SCHEMA: &str = r#"{"properties":{"a":{"type":"integer"}}}"#;

    fn project() -> (tempfile::TempDir, ProjectRoot) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("cfg/schemas")).unwrap();
        std::fs::write(dir.path().join("cfg/schemas/a.json"), SCHEMA).unwrap();
        std::fs::write(dir.path().join("cfg/run.schema.json"), SCHEMA).unwrap();
        std::fs::write(dir.path().join("cfg/broken.schema.json"), "{").unwrap();
        let root = ProjectRoot::open(dir.path()).unwrap();
        (dir, root)
    }

    fn source(l: &SchemaLookup) -> Option<SchemaSource> {
        l.schema.as_ref().map(|s| s.source.clone())
    }

    #[test]
    fn finds_directive_sibling_or_builtin() {
        let (_d, root) = project();
        let l = find_schema(
            &root,
            "cfg/x.toml",
            "# config\n#:schema ./schemas/a.json\nfoo = 1\n",
        );
        assert_eq!(
            source(&l),
            Some(SchemaSource::Project {
                path: "cfg/schemas/a.json".into()
            })
        );
        let l = find_schema(&root, "cfg/run.toml", "a = 1\n");
        assert_eq!(
            source(&l),
            Some(SchemaSource::Project {
                path: "cfg/run.schema.json".into()
            })
        );
        let l = find_schema(&root, "sub/train.toml", "");
        assert_eq!(
            source(&l),
            Some(SchemaSource::Builtin {
                id: "nexis-ml-train".into()
            })
        );
        assert_eq!(find_schema(&root, "cfg/other.toml", "").schema, None);
    }

    #[test]
    fn unusable_schemas_fall_back_with_a_note() {
        let (_d, root) = project();
        let l = find_schema(&root, "cfg/broken.toml", "");
        assert!(l.schema.is_none());
        assert!(l.note.unwrap().contains("not valid JSON"));
        let l = find_schema(&root, "train.toml", "#:schema ../../etc/x.json\n");
        assert!(l.note.unwrap().contains("outside the project"));
        assert!(
            l.schema.is_some(),
            "train.toml still gets the built-in form"
        );
        let l = find_schema(&root, "train.toml", "#:schema https://example.com/s.json\n");
        assert!(l.note.unwrap().contains("remote"));
        let l = find_schema(&root, "x.toml", "#:schema nope.json\n");
        assert!(l.note.unwrap().contains("not found"));
        // A directive after the first key is not a directive.
        let l = find_schema(&root, "cfg/x.toml", "a = 1\n#:schema ./schemas/a.json\n");
        assert!(l.schema.is_none() && l.note.is_none());
    }
}
