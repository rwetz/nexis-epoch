//! A project's JSON Schema → a [`FormSchema`].
//!
//! The subset a TOML form can edit: the root object's properties, where an
//! object property is a `[table]` (one level) and everything else a key.
//! Supported value types: `integer`, `number` (with `minimum`/`maximum`),
//! `string` (with `enum` it becomes a choice), `boolean`, and `array` of
//! `integer` or `string`. `title`, `description` and `default` are used for
//! the label, hover text and placeholder. `$ref`, combinators (`oneOf`, …)
//! and deeper nesting aren't followed; those properties are listed as
//! skipped and stay editable in the source.

use serde_json::{Map, Value};

use super::{FieldInput, FormField, FormSchema, FormSection, SchemaSource};

/// Larger schema files are refused.
pub const MAX_SCHEMA_BYTES: usize = 1024 * 1024;
/// Fields beyond this many are skipped.
pub const MAX_SCHEMA_FIELDS: usize = 500;

fn type_of(prop: &Map<String, Value>) -> Option<&str> {
    match prop.get("type") {
        Some(Value::String(t)) => Some(t.as_str()),
        // ["integer", "null"]: the first non-null type.
        Some(Value::Array(ts)) => ts.iter().filter_map(Value::as_str).find(|t| *t != "null"),
        _ if prop.contains_key("enum") => Some("string"),
        _ if prop.contains_key("properties") => Some("object"),
        _ => None,
    }
}

fn as_i64(v: Option<&Value>) -> Option<i64> {
    v.and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f.ceil() as i64)))
}

fn input_of(prop: &Map<String, Value>) -> Option<FieldInput> {
    let ty = type_of(prop)?;
    if let Some(Value::Array(options)) = prop.get("enum") {
        let strings: Vec<String> = options
            .iter()
            .filter_map(|o| o.as_str().map(str::to_owned))
            .collect();
        // Only all-string enums map onto a TOML string choice.
        return (strings.len() == options.len() && !strings.is_empty())
            .then_some(FieldInput::Enum { options: strings });
    }
    Some(match ty {
        "integer" => FieldInput::Integer {
            min: as_i64(prop.get("minimum")),
            max: as_i64(prop.get("maximum")).map(|m| {
                // An integer maximum of 3.5 allows 3.
                prop.get("maximum")
                    .and_then(Value::as_f64)
                    .map_or(m, |f| f.floor() as i64)
            }),
        },
        "number" => FieldInput::Float {
            min: prop.get("minimum").and_then(Value::as_f64),
            max: prop.get("maximum").and_then(Value::as_f64),
        },
        "string" => FieldInput::String,
        "boolean" => FieldInput::Boolean,
        "array" => {
            let items = prop.get("items").and_then(Value::as_object)?;
            match type_of(items)? {
                "integer" => FieldInput::IntegerList {
                    min: as_i64(items.get("minimum")),
                },
                "string" => FieldInput::StringList,
                _ => return None,
            }
        }
        _ => return None,
    })
}

fn default_text(v: &Value) -> Option<String> {
    Some(match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Array(items) => items
            .iter()
            .map(|i| match i {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            })
            .collect::<Vec<_>>()
            .join(", "),
        _ => return None,
    })
}

fn text_of(prop: &Map<String, Value>, key: &str) -> Option<String> {
    prop.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn make_field(section: &str, key: &str, prop: &Map<String, Value>) -> Option<FormField> {
    Some(FormField {
        section: section.to_owned(),
        key: key.to_owned(),
        label: text_of(prop, "title").unwrap_or_else(|| key.to_owned()),
        help: text_of(prop, "description"),
        input: input_of(prop)?,
        default: prop.get("default").and_then(default_text),
    })
}

/// Read a JSON Schema (`text`, found at project-relative `path`).
pub fn from_json_schema(text: &str, path: &str) -> Result<FormSchema, String> {
    if text.len() > MAX_SCHEMA_BYTES {
        return Err(format!(
            "{path} is larger than {} KB",
            MAX_SCHEMA_BYTES / 1024
        ));
    }
    let root: Value =
        serde_json::from_str(text).map_err(|e| format!("{path} is not valid JSON: {e}"))?;
    let root = root
        .as_object()
        .ok_or_else(|| format!("{path} is not a JSON Schema object"))?;
    let props = root
        .get("properties")
        .and_then(Value::as_object)
        .ok_or_else(|| format!("{path} has no top-level \"properties\""))?;

    let mut general = Vec::new();
    let mut sections = Vec::new();
    let mut skipped = Vec::new();
    let mut count = 0usize;
    let mut admit = |id: String, f: Option<FormField>, skipped: &mut Vec<String>| match f {
        Some(f) if count < MAX_SCHEMA_FIELDS => {
            count += 1;
            Some(f)
        }
        _ => {
            skipped.push(id);
            None
        }
    };
    for (key, prop) in props {
        let Some(prop) = prop.as_object() else {
            skipped.push(key.clone());
            continue;
        };
        if type_of(prop) == Some("object") {
            let Some(inner) = prop.get("properties").and_then(Value::as_object) else {
                skipped.push(key.clone());
                continue;
            };
            let mut fields = Vec::new();
            for (k2, p2) in inner {
                let id = format!("{key}.{k2}");
                let made = p2.as_object().and_then(|p2| {
                    (type_of(p2) != Some("object")).then(|| make_field(key, k2, p2))?
                });
                if let Some(f) = admit(id, made, &mut skipped) {
                    fields.push(f);
                }
            }
            sections.push(FormSection {
                key: key.clone(),
                title: text_of(prop, "title").unwrap_or_else(|| key.clone()),
                description: text_of(prop, "description"),
                fields,
            });
        } else if let Some(f) = admit(key.clone(), make_field("", key, prop), &mut skipped) {
            general.push(f);
        }
    }
    if !general.is_empty() {
        sections.insert(
            0,
            FormSection {
                key: String::new(),
                title: "General".into(),
                description: None,
                fields: general,
            },
        );
    }
    Ok(FormSchema {
        title: text_of(root, "title")
            .unwrap_or_else(|| path.rsplit('/').next().unwrap_or(path).to_owned()),
        description: text_of(root, "description"),
        source: SchemaSource::Project {
            path: path.to_owned(),
        },
        sections,
        skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::form::{evaluate, set_field};

    const SCHEMA: &str = r##"{
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "title": "Detector config",
      "properties": {
        "name": { "type": "string", "description": "Run name" },
        "optimizer": {
          "type": "object",
          "title": "Optimizer",
          "properties": {
            "lr": { "type": "number", "minimum": 0, "maximum": 1, "default": 0.001 },
            "kind": { "enum": ["adam", "sgd"], "default": "adam" },
            "steps": { "type": ["integer", "null"], "minimum": 1 },
            "betas": { "type": "array", "items": { "type": "number" } },
            "nested": { "type": "object", "properties": {} }
          }
        },
        "layers": { "type": "array", "items": { "type": "integer", "minimum": 1 }, "default": [64, 32] },
        "mixed": { "enum": ["a", 1] },
        "ref": { "$ref": "#/defs/x" },
        "amp": { "type": "boolean" }
      }
    }"##;

    #[test]
    fn maps_the_supported_subset() {
        let s = from_json_schema(SCHEMA, "configs/detector.schema.json").unwrap();
        assert_eq!(s.title, "Detector config");
        assert_eq!(s.sections[0].title, "General");
        let ids: Vec<String> = s.fields().map(|f| f.id()).collect();
        assert_eq!(
            ids,
            [
                "amp",
                "layers",
                "name",
                "optimizer.kind",
                "optimizer.lr",
                "optimizer.steps"
            ]
        );
        let lr = s.fields().find(|f| f.key == "lr").unwrap();
        assert_eq!(lr.default.as_deref(), Some("0.001"));
        assert_eq!(
            lr.input,
            FieldInput::Float {
                min: Some(0.0),
                max: Some(1.0)
            }
        );
        let layers = s.fields().find(|f| f.key == "layers").unwrap();
        assert_eq!(layers.default.as_deref(), Some("64, 32"));
        let mut skipped = s.skipped.clone();
        skipped.sort();
        assert_eq!(
            skipped,
            ["mixed", "optimizer.betas", "optimizer.nested", "ref"]
        );
    }

    #[test]
    fn a_project_schema_drives_the_same_editor() {
        let s = from_json_schema(SCHEMA, "s.json").unwrap();
        let text = "name = \"a\"  # who\n\n[optimizer]\nlr = 0.1\n";
        let kind = s.fields().find(|f| f.id() == "optimizer.kind").unwrap();
        let out = set_field(text, kind, Some("sgd")).unwrap();
        assert_eq!(out, format!("{text}kind = \"sgd\"\n"));
        let st = evaluate(&s, &out);
        let shown = st.fields.iter().find(|f| f.id == "optimizer.kind").unwrap();
        assert_eq!(shown.display.as_deref(), Some("sgd"));
        let lr = s.fields().find(|f| f.id() == "optimizer.lr").unwrap();
        assert!(set_field(text, lr, Some("2")).is_err());
    }

    #[test]
    fn rejects_what_is_not_a_schema() {
        assert!(from_json_schema("[1]", "x.json").is_err());
        assert!(from_json_schema("{", "x.json").is_err());
        assert!(from_json_schema("{\"type\":\"object\"}", "x.json").is_err());
        let huge = format!(
            "{{\"properties\":{{}},\"x\":\"{}\"}}",
            "a".repeat(MAX_SCHEMA_BYTES)
        );
        assert!(from_json_schema(&huge, "x.json").is_err());
    }
}
