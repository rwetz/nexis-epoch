//! Compatibility with Nexis ML Lab experiments (`nexis-ml` and
//! `nexis-ml-rs` engines). Epoch imports runs without modifying their files;
//! the one exception is `notes.json` (note, tags, pin), written only when
//! the user edits them ([`notes`]). See `docs/NEXIS_COMPAT.md`.

pub mod architecture;
pub mod notes;
pub mod protocol;
pub mod run_store;

pub use run_store::{runs_dir, FORMAT, RUNS_SUBDIR};
