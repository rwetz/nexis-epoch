use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;
use tauri::State;

use epoch_config::snapshot::{self, SnapshotChange};
use epoch_core::nexis_ml::notes as run_notes;
use epoch_core::nexis_ml::run_store::{self, RunDetail, RunNotes};
use epoch_store::{IndexStats, IndexedRun};

use crate::error::{blocking, CmdResult, CommandError};
use crate::state::{AppState, OpenProject};

/// Accept a run directory only if it is inside the open project and sits in
/// a `.nexis-ml/runs` folder; return it with its ML project directory.
fn locate_run(project: &OpenProject, run_dir: &str) -> CmdResult<(PathBuf, PathBuf)> {
    let run = project.root.contain(Path::new(run_dir))?;
    let runs = run.parent();
    let store = runs.and_then(Path::parent);
    let ok = runs.and_then(Path::file_name).is_some_and(|n| n == "runs")
        && store
            .and_then(Path::file_name)
            .is_some_and(|n| n == ".nexis-ml");
    match (ok, store.and_then(Path::parent)) {
        (true, Some(project_dir)) => Ok((run.clone(), project_dir.to_path_buf())),
        _ => Err(CommandError::new(
            "invalid_input",
            format!("{run_dir} is not a Nexis ML run directory"),
        )),
    }
}

#[tauri::command]
pub async fn experiments_index(state: State<'_, Arc<AppState>>) -> CmdResult<IndexStats> {
    let state = state.inner().clone();
    blocking(move || {
        let project = state.project()?;
        super::project::reindex(&state, &project)
    })
    .await
}

#[tauri::command]
pub async fn experiments_list(state: State<'_, Arc<AppState>>) -> CmdResult<Vec<IndexedRun>> {
    let state = state.inner().clone();
    blocking(move || {
        let root = state.project()?.root.path().display().to_string();
        state.with_store(|s| Ok(s.runs_for_project(&root)?))
    })
    .await
}

/// Metrics, logs, artifacts and checkpoints for one run, read from its files.
#[tauri::command]
pub async fn experiment_detail(
    run_dir: String,
    state: State<'_, Arc<AppState>>,
) -> CmdResult<RunDetail> {
    let state = state.inner().clone();
    blocking(move || {
        let project = state.project()?;
        let (run, project_dir) = locate_run(&project, &run_dir)?;
        Ok(run_store::read_run_detail(&project_dir, &run)?)
    })
    .await
}

/// Save a run's note, tags and pin to its `notes.json` (the Nexis format):
/// Epoch's only write into a run store, made only from an explicit action
/// in the UI. `expected` is what the user was shown; if the file says
/// something else now (Nexis edited it), the save fails with `conflict`.
/// Re-indexes the project so lists and filters see the change.
#[tauri::command]
pub async fn experiment_notes_save(
    run_dir: String,
    expected: RunNotes,
    notes: RunNotes,
    state: State<'_, Arc<AppState>>,
) -> CmdResult<RunNotes> {
    let state = state.inner().clone();
    blocking(move || {
        let project = state.project()?;
        let (run, _) = locate_run(&project, &run_dir)?;
        let saved = run_notes::write_notes(&run, &expected, &notes)?;
        super::project::reindex(&state, &project)?;
        Ok(saved)
    })
    .await
}

/// A JSON artifact (confusion matrix, weights) by its run-relative path.
#[tauri::command]
pub async fn experiment_artifact(
    run_dir: String,
    path: String,
    state: State<'_, Arc<AppState>>,
) -> CmdResult<serde_json::Value> {
    let state = state.inner().clone();
    blocking(move || {
        let project = state.project()?;
        let (run, _) = locate_run(&project, &run_dir)?;
        Ok(run_store::read_artifact_json(&run, &path)?)
    })
    .await
}

fn read_config(run: &Path) -> Option<serde_json::Value> {
    serde_json::from_slice(&std::fs::read(run.join("config.json")).ok()?).ok()
}

/// Every indexed run's `config.json`, for comparing runs: the settings are
/// not in the index, and reading one small file per run is quick. Runs
/// without a readable one are left out.
#[tauri::command]
pub async fn experiments_configs(
    state: State<'_, Arc<AppState>>,
) -> CmdResult<BTreeMap<String, serde_json::Value>> {
    let state = state.inner().clone();
    blocking(move || {
        let project = state.project()?;
        let root = project.root.path().display().to_string();
        let runs = state.with_store(|s| Ok(s.runs_for_project(&root)?))?;
        Ok(runs
            .into_iter()
            .filter_map(|r| {
                let (dir, _) = locate_run(&project, &r.run_dir).ok()?;
                Some((r.run_dir, read_config(&dir)?))
            })
            .collect())
    })
    .await
}

/// What a run started from Epoch ran with, or null for any other run.
#[tauri::command]
pub async fn experiment_metadata(
    run_dir: String,
    state: State<'_, Arc<AppState>>,
) -> CmdResult<Option<super::jobs::RunMetadata>> {
    let state = state.inner().clone();
    blocking(move || {
        let project = state.project()?;
        let (run, _) = locate_run(&project, &run_dir)?;
        super::jobs::load_metadata(&state, &run)
    })
    .await
}

/// A run's settings applied to its project's `train.toml`, not yet saved.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoredConfig {
    /// Relative to the open project.
    pub path: String,
    /// The file as it is, for `fs_write_text`'s conflict check.
    pub hash: String,
    pub text: String,
    pub changes: Vec<SnapshotChange>,
    pub kept: Vec<String>,
}

#[tauri::command]
pub async fn experiment_restore_config(
    run_dir: String,
    state: State<'_, Arc<AppState>>,
) -> CmdResult<RestoredConfig> {
    let state = state.inner().clone();
    blocking(move || {
        let project = state.project()?;
        let (run, project_dir) = locate_run(&project, &run_dir)?;
        let config = read_config(&run).ok_or_else(|| {
            CommandError::new("not_found", "This run has no readable config.json.")
        })?;
        let path = project
            .root
            .relative(&project_dir.join("train.toml"))
            .ok_or_else(|| CommandError::new("invalid_input", "The run is outside the project."))?;
        let file = epoch_core::fs::read_text(&project.root, &path, 1024 * 1024)?;
        let applied = snapshot::apply(&file.content, &config)
            .map_err(|e| CommandError::new("invalid_input", e.to_string()))?;
        Ok(RestoredConfig {
            path,
            hash: file.hash,
            text: applied.text,
            changes: applied.changes,
            kept: applied.kept,
        })
    })
    .await
}
