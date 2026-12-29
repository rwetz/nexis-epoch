//! TOML for Epoch: the Configuration Studio's parser and editor, schema-driven
//! forms over it, and the app's own `settings.toml`.

pub mod document;
pub mod edit;
pub mod form;
pub mod settings;
pub mod snapshot;

pub use document::{parse, Diagnostic, NodeKind, ParseReport, PathSeg, ScalarValue, TomlNode};
pub use edit::{remove_value, set_value, upsert_value, EditError, NewValue};
pub use settings::{AppSettings, LoadedSettings};
