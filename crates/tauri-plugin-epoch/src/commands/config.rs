use std::sync::Arc;

use tauri::State;

use epoch_config::form::{self, FormField, FormSchema, FormState, SchemaLookup};
use epoch_config::{ParseReport, PathSeg, ScalarValue};

use crate::error::{blocking, CmdResult};
use crate::state::AppState;

/// Parse TOML text into diagnostics and a tree. Pure; no file access.
#[tauri::command]
pub fn toml_parse(text: String) -> ParseReport {
    epoch_config::parse(&text)
}

/// Replace one scalar, preserving formatting; returns the new text for the
/// editor (unsaved until the user saves).
#[tauri::command]
pub fn toml_set_value(text: String, path: Vec<PathSeg>, value: ScalarValue) -> CmdResult<String> {
    Ok(epoch_config::set_value(&text, &path, &value)?)
}

/// The form for the TOML file at project-relative `path`, if it has one:
/// a project JSON Schema it points at (`#:schema`, `<stem>.schema.json`),
/// or the built-in Nexis ML catalogue for `train.toml`. `text` is the
/// editor's current text. Reads only the schema file.
#[tauri::command]
pub async fn config_schema(
    path: String,
    text: String,
    state: State<'_, Arc<AppState>>,
) -> CmdResult<SchemaLookup> {
    let state = state.inner().clone();
    blocking(move || Ok(form::find_schema(&state.project()?.root, &path, &text))).await
}

/// Each schema field's value in `text`, with problems. Pure.
#[tauri::command]
pub fn config_form(text: String, schema: FormSchema) -> FormState {
    form::evaluate(&schema, &text)
}

/// Apply a form edit (what the user typed, or `null` to remove the key) to
/// `text` through the format-preserving editor; returns the new text for
/// the editor (unsaved until the user saves). Pure.
#[tauri::command]
pub fn config_field_set(
    text: String,
    field: FormField,
    input: Option<String>,
) -> CmdResult<String> {
    Ok(form::set_field(&text, &field, input.as_deref())?)
}
