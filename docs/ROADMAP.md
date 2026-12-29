# Roadmap

Milestones are vertical slices: each ends with something a user can do on
real data, verified in the running app.

## M1: Foundation (this scaffold)

Shell, workspace system, projects, TOML studio, dataset preview, SQL, Nexis
ML import, settings. See the README's status table for what is verified.

## M2: Run things

The point at which Epoch stops being read-only. Done; the README's status table says what has been verified.

- ~~`epoch-runtime` local process runtime: spawn outside the UI process, stream
  stdout/stderr line by line, parse Nexis ML protocol events live, graceful
  stop (`{"cmd":"cancel"}`, then kill after a timeout), pause/resume, exit
  status, a concurrency limit. Windows: no console window; job objects so
  children die with the job.~~
- ~~"Run" for a `train.toml` (Axon engine detection: the project's venv,
  `PATH`, the Nexis managed engine dir) and for an arbitrary Python script,
  each behind an explicit confirmation that shows the exact command
  (`CommandPlan`).~~
- ~~Live Training Metrics and Execution Logs for running jobs; a jobs list in
  the status bar; runs land in the index as they finish.~~
- ~~The concurrency limit as a setting, and execution metadata per run:
  interpreter, package versions (read from the environment's files, nothing
  is launched), git commit and dirty state, hardware.~~

## M3: Configuration and models (done; not yet hand-tested in the app)

- ~~Schema-driven forms for known configs~~: Nexis ML `train.toml` keys
  (the catalogue in Nexis's `hyperparams.ts`/`glossary.ts`, plus Axon 0.9's
  `[data]` keys and `[train] class_weights`), then JSON-Schema files a
  project provides (`#:schema`, `<name>.schema.json`). Form and source stay
  in sync through the format-preserving editor (`epoch-config::form`).
- ~~Edit run notes, tags and pins~~ (writes `notes.json`, the Nexis format,
  atomically and only on Save/Pin; `epoch-core::nexis_ml::notes`).
- ~~Model Inspector: Safetensors and ONNX header reading~~ (0.4.0) and
  ~~an architecture view~~ from the ONNX graph and from a run's config.
  ~~Weight heatmaps from the `weights` artifact; Safetensors layer grouping.~~

## M4: Data, deeper

- ~~SQLite databases~~. Left: remote connections (credentials in the OS
  keychain).
- ~~Image and text datasets (folder-per-class, sample grids).~~
- ~~Distributions, correlation heatmaps, per-column histograms from DuckDB.~~
- ~~The Pipelines page.~~ Steps run on DuckDB, so Polars was not needed.

## M5: Comparison and reproducibility

- ~~Run comparison table (hyperparameter diff + final metrics), parallel
  coordinates, run grouping.~~
- ~~Re-run with the exact snapshot of a past run.~~
- Generated frontend types from Rust (`ts-rs`/`specta`), replacing the
  hand-kept mirror.

## Ecosystem

- Done in 0.4.0: Nexis's Epoch window runs this UI and backend (the
  `embed.tsx` entry and `tauri-plugin-epoch`), pinned by commit. Every
  feature here reaches Nexis on the next pin bump.
- The Epoch window follows Nexis's theme (today it keeps Epoch's own,
  shared with the standalone app).
- GPUI: the `epoch-*` crates have no UI dependency, so a native Nexis can
  reuse them directly when it wants these views.

## Housekeeping

- ~~Choose a licence~~: MIT (0.4.0).
- macOS and Linux hand-testing; code signing for releases.
