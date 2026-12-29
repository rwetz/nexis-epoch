//! Schema-driven forms over a TOML document.
//!
//! A [`FormSchema`] names the keys a known kind of config file holds (the
//! Nexis ML `train.toml` catalogue, or a JSON Schema a project provides) and
//! what each should contain. The form never keeps its own copy of the
//! values: [`evaluate`] reads them from the current text, and
//! [`set_field`] turns what the user typed into a format-preserving edit of
//! that text ([`crate::edit::upsert_value`]). So the form and the source
//! editor can't drift apart; there is only the text.

mod json_schema;
mod lookup;
mod nexis_ml;

pub use json_schema::{from_json_schema, MAX_SCHEMA_BYTES, MAX_SCHEMA_FIELDS};
pub use lookup::{find_schema, SchemaLookup};
pub use nexis_ml::nexis_ml_train_schema;

use serde::{Deserialize, Serialize};
use toml_edit::{Document, Item, Value};

use crate::document::LineIndex;
use crate::edit::{remove_value, upsert_value, EditError, NewValue};
use crate::ScalarValue;

/// What a field holds and the bounds its value must respect.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FieldInput {
    Integer {
        min: Option<i64>,
        max: Option<i64>,
    },
    Float {
        min: Option<f64>,
        max: Option<f64>,
    },
    String,
    Boolean,
    Enum {
        options: Vec<String>,
    },
    /// A list of integers. A single integer is accepted too (Nexis ML's
    /// `hidden = 64`), and kept as one when the user enters one number.
    IntegerList {
        min: Option<i64>,
    },
    StringList,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormField {
    /// The table the key lives in (`train`), or empty for a top-level key.
    pub section: String,
    pub key: String,
    pub label: String,
    /// What the knob does, for the hover card.
    pub help: Option<String>,
    pub input: FieldInput,
    /// The value the tool uses when the key is absent, as display text.
    pub default: Option<String>,
}

impl FormField {
    /// `section.key`, or `key` at the top level.
    pub fn id(&self) -> String {
        if self.section.is_empty() {
            self.key.clone()
        } else {
            format!("{}.{}", self.section, self.key)
        }
    }

    fn keys(&self) -> Vec<&str> {
        if self.section.is_empty() {
            vec![self.key.as_str()]
        } else {
            vec![self.section.as_str(), self.key.as_str()]
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormSection {
    /// The TOML table, or empty for top-level keys.
    pub key: String,
    pub title: String,
    pub description: Option<String>,
    pub fields: Vec<FormField>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SchemaSource {
    /// Built into Epoch (the Nexis ML catalogue).
    Builtin { id: String },
    /// A JSON Schema file in the project.
    Project { path: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormSchema {
    pub title: String,
    pub description: Option<String>,
    pub source: SchemaSource,
    pub sections: Vec<FormSection>,
    /// Properties the form can't edit (nested objects, unsupported types),
    /// by dotted name; they stay editable in the source.
    pub skipped: Vec<String>,
}

impl FormSchema {
    pub fn fields(&self) -> impl Iterator<Item = &FormField> {
        self.sections.iter().flat_map(|s| s.fields.iter())
    }
}

/// One field's current state in the document.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldState {
    pub id: String,
    /// The key is in the document.
    pub present: bool,
    /// The value as the form shows it: strings unquoted, lists as `64, 32`,
    /// numbers as written (`1e-4` stays `1e-4`).
    pub display: Option<String>,
    /// Why the current value doesn't fit the schema, if it doesn't.
    pub issue: Option<String>,
    /// 1-based line of the key, to reveal it in the editor.
    pub line: Option<u32>,
}

/// A key in the document that the schema doesn't describe.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherKey {
    pub id: String,
    pub line: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormState {
    /// False when the text doesn't parse; the form is read-only until fixed.
    pub ok: bool,
    pub fields: Vec<FieldState>,
    pub other_keys: Vec<OtherKey>,
}

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum FormError {
    #[error("{0}")]
    Invalid(String),
    #[error(transparent)]
    Edit(#[from] EditError),
}

/// A value's own spelling, without its surrounding whitespace or comment:
/// the source text when the value was parsed from `text`.
fn raw(v: &Value, text: &str) -> String {
    if let Some(src) = v.span().and_then(|s| text.get(s)) {
        return src.trim().to_owned();
    }
    let mut v = v.clone();
    v.decor_mut().clear();
    v.to_string().trim().to_owned()
}

fn display_of(v: &Value, text: &str) -> String {
    match v {
        Value::String(s) => s.value().clone(),
        Value::Array(a) => a
            .iter()
            .map(|x| match x {
                Value::String(s) => s.value().clone(),
                other => raw(other, text),
            })
            .collect::<Vec<_>>()
            .join(", "),
        other => raw(other, text),
    }
}

fn type_word(v: &Value) -> &'static str {
    match v {
        Value::String(_) => "text",
        Value::Integer(_) => "a whole number",
        Value::Float(_) => "a number",
        Value::Boolean(_) => "true/false",
        Value::Datetime(_) => "a date",
        Value::Array(_) => "a list",
        Value::InlineTable(_) => "a table",
    }
}

fn check_int(n: i64, min: Option<i64>, max: Option<i64>) -> Option<String> {
    match (min, max) {
        (Some(lo), _) if n < lo => Some(format!("must be at least {lo}")),
        (_, Some(hi)) if n > hi => Some(format!("must be at most {hi}")),
        _ => None,
    }
}

fn check_float(x: f64, min: Option<f64>, max: Option<f64>) -> Option<String> {
    if !x.is_finite() {
        return Some("must be a finite number".into());
    }
    match (min, max) {
        (Some(lo), _) if x < lo => Some(format!("must be at least {lo}")),
        (_, Some(hi)) if x > hi => Some(format!("must be at most {hi}")),
        _ => None,
    }
}

/// Why `v` doesn't fit `input`, or None when it does.
fn issue_of(input: &FieldInput, v: &Value) -> Option<String> {
    let expected = |what: &str| Some(format!("expected {what}, found {}", type_word(v)));
    match (input, v) {
        (FieldInput::Integer { min, max }, Value::Integer(i)) => check_int(*i.value(), *min, *max),
        (FieldInput::Integer { .. }, _) => expected("a whole number"),
        (FieldInput::Float { min, max }, Value::Float(f)) => check_float(*f.value(), *min, *max),
        (FieldInput::Float { min, max }, Value::Integer(i)) => {
            check_float(*i.value() as f64, *min, *max)
        }
        (FieldInput::Float { .. }, _) => expected("a number"),
        (FieldInput::String, Value::String(_)) => None,
        (FieldInput::String, _) => expected("text"),
        (FieldInput::Boolean, Value::Boolean(_)) => None,
        (FieldInput::Boolean, _) => expected("true or false"),
        (FieldInput::Enum { options }, Value::String(s)) => {
            if options.iter().any(|o| o == s.value()) {
                None
            } else {
                Some(format!("must be one of {}", options.join(", ")))
            }
        }
        (FieldInput::Enum { .. }, _) => expected("one of the listed choices"),
        (FieldInput::IntegerList { min }, Value::Integer(i)) => check_int(*i.value(), *min, None),
        (FieldInput::IntegerList { min }, Value::Array(a)) => a.iter().find_map(|x| match x {
            Value::Integer(i) => check_int(*i.value(), *min, None).map(|m| format!("each {m}")),
            other => Some(format!(
                "expected whole numbers, found {}",
                type_word(other)
            )),
        }),
        (FieldInput::IntegerList { .. }, _) => expected("a list of whole numbers"),
        (FieldInput::StringList, Value::Array(a)) => a
            .iter()
            .find(|x| !x.is_str())
            .map(|x| format!("expected a list of text, found {}", type_word(x))),
        (FieldInput::StringList, _) => expected("a list of text"),
    }
}

/// Read every schema field's current value out of `text`.
pub fn evaluate(schema: &FormSchema, text: &str) -> FormState {
    let Ok(doc) = Document::parse(text) else {
        return FormState {
            ok: false,
            fields: schema
                .fields()
                .map(|f| FieldState {
                    id: f.id(),
                    present: false,
                    display: None,
                    issue: None,
                    line: None,
                })
                .collect(),
            other_keys: Vec::new(),
        };
    };
    let index = LineIndex::new(text);
    let line_of = |span: Option<std::ops::Range<usize>>| span.map(|s| index.position(s.start).0);
    let root = doc.as_table();

    let mut fields = Vec::new();
    for f in schema.fields() {
        let (table, key) = if f.section.is_empty() {
            (Some(root as &dyn toml_edit::TableLike), f.key.as_str())
        } else {
            (
                root.get(&f.section).and_then(Item::as_table_like),
                f.key.as_str(),
            )
        };
        let found = table.and_then(|t| t.get_key_value(key));
        let state = match found {
            Some((k, item)) if !item.is_none() => {
                let line = line_of(k.span()).or_else(|| line_of(item.span()));
                match item.as_value() {
                    Some(v) => FieldState {
                        id: f.id(),
                        present: true,
                        display: Some(display_of(v, text)),
                        issue: issue_of(&f.input, v),
                        line,
                    },
                    None => FieldState {
                        id: f.id(),
                        present: true,
                        display: None,
                        issue: Some("is a table here; edit it in the source".into()),
                        line,
                    },
                }
            }
            _ => FieldState {
                id: f.id(),
                present: false,
                display: None,
                issue: None,
                line: None,
            },
        };
        fields.push(state);
    }

    // Keys the schema doesn't know: one level deep, which is what forms show.
    let known: std::collections::HashSet<String> = schema.fields().map(FormField::id).collect();
    let sections: std::collections::HashSet<&str> =
        schema.sections.iter().map(|s| s.key.as_str()).collect();
    let mut other_keys = Vec::new();
    for (k, item) in root.iter() {
        match item.as_table_like() {
            Some(t) if !item.is_inline_table() || sections.contains(k) => {
                for (k2, item2) in t.iter() {
                    let id = format!("{k}.{k2}");
                    if !known.contains(&id) {
                        let line = line_of(t.get_key_value(k2).and_then(|(kk, _)| kk.span()))
                            .or_else(|| line_of(item2.span()));
                        other_keys.push(OtherKey { id, line });
                    }
                }
            }
            _ => {
                if !known.contains(k) {
                    let line = line_of(root.key(k).and_then(|kk| kk.span()));
                    other_keys.push(OtherKey {
                        id: k.to_owned(),
                        line,
                    });
                }
            }
        }
    }
    FormState {
        ok: true,
        fields,
        other_keys,
    }
}

fn parse_int(s: &str) -> Result<i64, FormError> {
    let t = s.trim().replace('_', "");
    t.parse::<i64>()
        .map_err(|_| FormError::Invalid(format!("“{}” is not a whole number", s.trim())))
}

fn parse_float(s: &str) -> Result<f64, FormError> {
    let t = s.trim().replace('_', "");
    match t.parse::<f64>() {
        Ok(x) if x.is_finite() => Ok(x),
        _ => Err(FormError::Invalid(format!(
            "“{}” is not a number",
            s.trim()
        ))),
    }
}

fn bound(issue: Option<String>) -> Result<(), FormError> {
    issue.map_or(Ok(()), |m| Err(FormError::Invalid(m)))
}

fn split_list(s: &str) -> Vec<&str> {
    s.trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .split(',')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect()
}

/// Turn what the user typed into a TOML value for `field`, checking bounds.
/// `current` is the value now in the document, used to keep a single-integer
/// `hidden = 64` an integer when one number is entered.
pub fn parse_input(
    field: &FormField,
    input: &str,
    current_is_scalar: bool,
) -> Result<NewValue, FormError> {
    use FieldInput as F;
    use ScalarValue as S;
    Ok(match &field.input {
        F::Integer { min, max } => {
            let n = parse_int(input)?;
            bound(check_int(n, *min, *max))?;
            NewValue::Scalar(S::Integer(n))
        }
        F::Float { min, max } => {
            let x = parse_float(input)?;
            bound(check_float(x, *min, *max))?;
            NewValue::Scalar(S::Float(x))
        }
        F::String => NewValue::Scalar(S::String(input.to_owned())),
        F::Boolean => match input.trim() {
            "true" => NewValue::Scalar(S::Boolean(true)),
            "false" => NewValue::Scalar(S::Boolean(false)),
            other => {
                return Err(FormError::Invalid(format!(
                    "“{other}” is not true or false"
                )))
            }
        },
        F::Enum { options } => {
            let v = input.trim();
            if !options.iter().any(|o| o == v) {
                return Err(FormError::Invalid(format!(
                    "choose one of {}",
                    options.join(", ")
                )));
            }
            NewValue::Scalar(S::String(v.to_owned()))
        }
        F::IntegerList { min } => {
            let parts = split_list(input);
            let mut nums = Vec::with_capacity(parts.len());
            for p in parts {
                let n = parse_int(p)?;
                bound(check_int(n, *min, None).map(|m| format!("each value {m}")))?;
                nums.push(n);
            }
            if nums.len() == 1 && current_is_scalar && !input.trim().starts_with('[') {
                NewValue::Scalar(S::Integer(nums[0]))
            } else {
                NewValue::Array(nums.into_iter().map(S::Integer).collect())
            }
        }
        F::StringList => NewValue::Array(
            split_list(input)
                .into_iter()
                .map(|p| S::String(p.trim_matches('"').to_owned()))
                .collect(),
        ),
    })
}

/// Apply what the user typed for `field` to `text` and return the new text.
/// `None` removes the key, so the tool falls back to its default.
pub fn set_field(text: &str, field: &FormField, input: Option<&str>) -> Result<String, FormError> {
    let keys = field.keys();
    let Some(input) = input else {
        return Ok(remove_value(text, &keys)?);
    };
    let doc = Document::parse(text).map_err(|_| EditError::Parse)?;
    let current_is_scalar = {
        let table: Option<&dyn toml_edit::TableLike> = if field.section.is_empty() {
            Some(doc.as_table())
        } else {
            doc.as_table()
                .get(&field.section)
                .and_then(Item::as_table_like)
        };
        table
            .and_then(|t| t.get(&field.key))
            .and_then(Item::as_value)
            .is_some_and(|v| !v.is_array())
    };
    let value = parse_input(field, input, current_is_scalar)?;
    Ok(upsert_value(text, &keys, &value)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TRAIN: &str = "# My model\n[data]\npath = \"data.csv\"\ntarget = \"price\"\n\n[train]\nepochs = 30  # passes\nlr = 1e-3\nbatch_size = -4\ndevice = \"tpu\"\nmystery = 1\n\n[model]\nhidden = [32, 16]\n";

    fn schema() -> FormSchema {
        nexis_ml_train_schema()
    }

    fn field<'a>(s: &'a FormSchema, id: &str) -> &'a FormField {
        s.fields().find(|f| f.id() == id).unwrap()
    }

    fn state<'a>(st: &'a FormState, id: &str) -> &'a FieldState {
        st.fields.iter().find(|f| f.id == id).unwrap()
    }

    #[test]
    fn evaluate_reads_values_lines_and_issues() {
        let s = schema();
        let st = evaluate(&s, TRAIN);
        assert!(st.ok);
        let epochs = state(&st, "train.epochs");
        assert_eq!(epochs.display.as_deref(), Some("30"));
        assert_eq!(epochs.line, Some(7));
        assert_eq!(epochs.issue, None);
        assert_eq!(state(&st, "train.lr").display.as_deref(), Some("1e-3"));
        assert_eq!(state(&st, "data.path").display.as_deref(), Some("data.csv"));
        assert_eq!(
            state(&st, "model.hidden").display.as_deref(),
            Some("32, 16")
        );
        assert!(state(&st, "train.batch_size")
            .issue
            .as_deref()
            .unwrap()
            .contains("at least 1"));
        assert!(state(&st, "train.device")
            .issue
            .as_deref()
            .unwrap()
            .contains("auto, cpu, gpu"));
        let seed = state(&st, "train.seed");
        assert!(!seed.present && seed.display.is_none());
        assert_eq!(
            st.other_keys,
            vec![OtherKey {
                id: "train.mystery".into(),
                line: Some(11)
            }]
        );
    }

    #[test]
    fn broken_text_is_read_only() {
        let st = evaluate(&schema(), "[train\nepochs = 1");
        assert!(!st.ok);
        assert!(st.fields.iter().all(|f| !f.present));
    }

    #[test]
    fn set_field_edits_through_the_format_preserving_editor() {
        let s = schema();
        let out = set_field(TRAIN, field(&s, "train.epochs"), Some("50")).unwrap();
        assert_eq!(
            out,
            TRAIN.replace("epochs = 30  # passes", "epochs = 50  # passes")
        );
        // The form reads back what it wrote.
        assert_eq!(
            state(&evaluate(&s, &out), "train.epochs")
                .display
                .as_deref(),
            Some("50")
        );

        let out = set_field(TRAIN, field(&s, "model.hidden"), Some("64, 32, 8")).unwrap();
        assert!(out.contains("hidden = [64, 32, 8]\n"), "{out}");

        let out = set_field(TRAIN, field(&s, "train.class_weights"), Some("balanced")).unwrap();
        assert!(
            out.contains("mystery = 1\nclass_weights = \"balanced\"\n"),
            "{out}"
        );

        let out = set_field(TRAIN, field(&s, "data.task"), Some("regression")).unwrap();
        assert!(
            out.contains("target = \"price\"\ntask = \"regression\"\n"),
            "{out}"
        );

        let out = set_field(TRAIN, field(&s, "train.lr"), None).unwrap();
        assert!(!out.contains("lr ="));
    }

    #[test]
    fn set_field_rejects_bad_input_without_touching_text() {
        let s = schema();
        let bad = |id: &str, input: &str| set_field(TRAIN, field(&s, id), Some(input));
        assert!(matches!(
            bad("train.epochs", "ten"),
            Err(FormError::Invalid(_))
        ));
        assert!(matches!(
            bad("train.epochs", "0"),
            Err(FormError::Invalid(_))
        ));
        assert!(matches!(
            bad("train.val_split", "1.5"),
            Err(FormError::Invalid(_))
        ));
        assert!(matches!(bad("train.lr", "nan"), Err(FormError::Invalid(_))));
        assert!(matches!(
            bad("train.device", "tpu"),
            Err(FormError::Invalid(_))
        ));
        assert!(matches!(
            bad("model.hidden", "8, x"),
            Err(FormError::Invalid(_))
        ));
        assert!(matches!(
            bad("model.hidden", "8, 0"),
            Err(FormError::Invalid(_))
        ));
    }

    #[test]
    fn single_integer_hidden_stays_an_integer() {
        let s = schema();
        let src = "[model]\nhidden = 64\n";
        let out = set_field(src, field(&s, "model.hidden"), Some("128")).unwrap();
        assert_eq!(out, "[model]\nhidden = 128\n");
        let out = set_field(src, field(&s, "model.hidden"), Some("128, 64")).unwrap();
        assert_eq!(out, "[model]\nhidden = [128, 64]\n");
        // An empty list is a bare linear model in Axon.
        let out = set_field(TRAIN, field(&s, "model.hidden"), Some("")).unwrap();
        assert!(out.contains("hidden = []\n"), "{out}");
    }
}
