// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Putting a past run's settings back into a `train.toml`.
//!
//! A run's `config.json` holds the values its engine trained with. Applying
//! it goes through the format-preserving editor, so comments and layout stay
//! and the result can be shown as a list of changes before it is saved.

use serde::Serialize;
use serde_json::Value;
use toml_edit::{DocumentMut, Item};

use crate::{upsert_value, EditError, NewValue, ScalarValue};

/// Written by the engine, not settings.
const NOT_SETTINGS: &[&str] = &["derived", "engine"];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SnapshotChange {
    /// `train.lr`
    pub key: String,
    /// The file's value now, or null when the key is added.
    pub from: Option<String>,
    pub to: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AppliedSnapshot {
    pub text: String,
    pub changes: Vec<SnapshotChange>,
    /// Keys the file sets in the same tables that the run didn't record;
    /// they stay as they are.
    pub kept: Vec<String>,
}

fn scalar(v: &Value) -> Option<ScalarValue> {
    Some(match v {
        Value::Bool(b) => ScalarValue::Boolean(*b),
        Value::String(s) => ScalarValue::String(s.clone()),
        Value::Number(n) => match n.as_i64() {
            Some(i) => ScalarValue::Integer(i),
            None => ScalarValue::Float(n.as_f64()?),
        },
        _ => return None,
    })
}

fn new_value(v: &Value) -> Option<NewValue> {
    match v {
        Value::Array(items) => items
            .iter()
            .map(scalar)
            .collect::<Option<_>>()
            .map(NewValue::Array),
        v => scalar(v).map(NewValue::Scalar),
    }
}

/// A TOML value as JSON, for comparing: `0.20` and `0.2` are the same.
fn as_json(item: &Item) -> Option<Value> {
    fn convert(v: &toml_edit::Value) -> Option<Value> {
        Some(match v {
            toml_edit::Value::String(s) => Value::from(s.value().as_str()),
            toml_edit::Value::Integer(i) => Value::from(*i.value()),
            toml_edit::Value::Float(f) => Value::from(*f.value()),
            toml_edit::Value::Boolean(b) => Value::from(*b.value()),
            toml_edit::Value::Array(a) => {
                Value::Array(a.iter().map(convert).collect::<Option<_>>()?)
            }
            _ => return None,
        })
    }
    convert(item.as_value()?)
}

fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        // `hidden = 64` and `hidden = [64]` mean the same network.
        (Value::Number(_), Value::Array(b)) => b.len() == 1 && same(a, &b[0]),
        _ => a == b,
    }
}

/// `text` with every setting in `config` applied.
pub fn apply(text: &str, config: &Value) -> Result<AppliedSnapshot, EditError> {
    let doc: DocumentMut = text.parse().map_err(|_| EditError::Parse)?;
    let mut out = AppliedSnapshot {
        text: text.to_owned(),
        changes: Vec::new(),
        kept: Vec::new(),
    };
    for (section, table) in config.as_object().into_iter().flatten() {
        let Value::Object(settings) = table else {
            continue;
        };
        if NOT_SETTINGS.contains(&section.as_str()) {
            continue;
        }
        let current = doc.get(section).and_then(Item::as_table_like);
        for (key, value) in settings {
            let Some(new) = new_value(value) else {
                continue;
            };
            let item = current.and_then(|t| t.get(key));
            if item.and_then(as_json).is_some_and(|old| same(&old, value)) {
                continue;
            }
            out.text = upsert_value(&out.text, &[section, key], &new)?;
            out.changes.push(SnapshotChange {
                key: format!("{section}.{key}"),
                from: item.map(|i| match as_json(i) {
                    Some(v) => v.to_string(),
                    None => i.to_string().trim().to_owned(),
                }),
                to: value.to_string(),
            });
        }
        for (key, item) in current.into_iter().flat_map(|t| t.iter()) {
            if item.is_value() && !settings.contains_key(key) {
                out.kept.push(format!("{section}.{key}"));
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_only_what_differs_and_keeps_comments() {
        let text = "# mine\n[train]\nepochs = 30  # passes\nlr = 0.20\nsamples = 240\n\n[model]\nhidden = 16\n";
        let config = serde_json::json!({
            "derived": { "task": "classification" },
            "engine": "nexis-ml-rs",
            "model": { "hidden": [16] },
            "train": { "epochs": 50, "lr": 0.2, "seed": 42 }
        });
        let applied = apply(text, &config).unwrap();
        assert!(
            applied
                .text
                .starts_with("# mine\n[train]\nepochs = 50  # passes\nlr = 0.20\n"),
            "{}",
            applied.text
        );
        assert!(applied.text.contains("seed = 42"));
        assert!(applied.text.contains("hidden = 16\n"));
        let keys: Vec<_> = applied.changes.iter().map(|c| c.key.as_str()).collect();
        assert_eq!(keys, ["train.epochs", "train.seed"]);
        assert_eq!(applied.changes[0].from.as_deref(), Some("30"));
        assert_eq!(applied.kept, ["train.samples"]);
    }
}
