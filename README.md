<p align="center">
  <img src="assets/logo.png" width="128" alt="Epoch logo: a cream heptagram at the lowest point of coral contour lines, a loss landscape seen from above">
</p>

<h1 align="center">Nexis Epoch</h1>

<p align="center">
  Build. train. discover. A local research studio for your own models and data.
</p>

<p align="center">
  <a href="https://github.com/rwetz/nexis-epoch/actions/workflows/ci.yml"><img src="https://github.com/rwetz/nexis-epoch/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-222B36?labelColor=101319" alt="License"></a>
</p>

<!-- TODO(readme-standard): add docs/main.png, a screenshot of the running app, and reference it here -->

Epoch is a local-first desktop application for data science and machine
learning work: open any Python/ML repository as it is, explore its datasets
with DuckDB, edit its TOML configuration safely, and study its training runs
in a dockable workspace you arrange yourself. No cloud account, no required
project structure, and nothing in your project runs unless you ask.

It belongs to the [Nexis](https://github.com/rwetz/Nexis) family, built on
[@nexis/design](https://github.com/rwetz/nexis-design), and reads Nexis ML
Lab experiments directly, but it is a standalone app.

> **Status: milestones 1 to 5 built.** Read the table below before relying
> on anything; it says what has been verified and how.

## What works

| Area | What you can do | Verified by |
|---|---|---|
| **Projects** | Open any folder; Epoch recognises `pyproject.toml`, `train.toml`, requirements files, virtual environments (version from `pyvenv.cfg`), datasets, checkpoint folders and Nexis ML run stores. Recent projects, rescan, close. | Rust tests on fixture repos |
| **Project explorer** | Lazy file tree; TOML opens in the configuration editor, CSV/Parquet/JSON in the dataset explorer. Paths are confined to the project (no `..`, no symlink escapes). | Rust tests (incl. traversal and symlink cases) |
| **TOML studio** | CodeMirror editor with live validation (error underline + jump to line), a structured tree of tables/arrays/values, in-place value edits that keep comments and layout, unsaved-change tracking and close guard, atomic save that refuses to overwrite a file changed on disk. | Rust tests (byte-exact round trip, comment preservation, conflict detection) |
| **Config forms** | `train.toml` opens with a form of the Nexis ML (Axon) keys: labels and hover explanations from Nexis's catalogue, choices for `device`, `[data] task` and `[train] class_weights`, bounds checks, unset keys offered with their defaults, a reset that removes a key. A project's own JSON Schema (`#:schema ./x.json` at the top of any TOML, or `<name>.schema.json` beside it) gets the same form. Every edit goes through the format-preserving editor, so form and source never disagree. | Rust tests (catalogue coverage, read-back of edits, comment preservation, bad input, schema lookup and import); vitest. Not yet seen in the running app |
| **Dataset explorer** | Schema, row count, a virtualised paged grid with server-side sort and filters (values bound as parameters), DuckDB `SUMMARIZE` statistics, cancel for slow reads. CSV, TSV, Parquet, JSON, JSONL. Never loads a whole file into the UI. | Rust tests against real CSV/Parquet/JSONL via DuckDB 1.5.5; page-cache unit tests |
| **Databases, folders, distributions** | SQLite files open as datasets (choose a table; read-only). Folders of images or text open as classes with counts and a paged sample grid. The Distributions tab draws a histogram or the top values of every column, and a correlation heatmap. | Rust tests; screens seen in a browser with sample data, not yet in the running app |
| **Pipelines** | Prepare a dataset step by step (filter, fill, scale, split and nine more) with rows and columns shown after every step, then save the result as a new CSV, Parquet or JSONL file; an existing file is never replaced. Pipelines save as `*.pipeline.json`. Runs on DuckDB. | Rust tests; screens seen in a browser with sample data, not yet in the running app |
| **SQL editor** | Ad-hoc DuckDB SQL (Ctrl/⌘+Enter), datasets exposed as named views with column completion, row cap, timeout, cancel. Sandboxed: reads only inside the project, cannot write files, change settings or load extensions. | Rust tests: sandbox escape attempts, `SELECT 1; COPY …` smuggling, timeout, cross-thread cancel |
| **Experiments** | Imports Nexis ML runs (`.nexis-ml/runs`, both engines) into a rebuildable SQLite index; list, filter, focus and compare up to 5 runs. Pin a run, and edit its note and tags in the Model panel: saved to the run's `notes.json` in Nexis's format, only when you press Pin or Save, refusing to overwrite a newer edit from Nexis. Epoch writes nothing else in a run store. | Rust tests + a test run against two real projects (19 runs); `notes.json` writer tests (byte-exact Nexis format, unknown fields kept, stale-write refusal). Editing not yet seen in the running app |
| **Compare** | The ticked runs side by side: settings that differ and final metrics with the best marked. Parallel coordinates over every run. Group runs by day, name, status, tag or project. | Vitest; screens seen in a browser with real runs |
| **Train again** | Put a past run's settings back into `train.toml`: shows each change first, keeps comments, then runs through the usual confirmation. Runs started from Epoch record their git commit, packages and hardware. | Rust tests; screens seen in a browser with sample data, not yet in the running app |
| **Run things** | **Run** a `train.toml` with Axon or a `.py` script with the project's Python (Project panel, Experiments toolbar, palette). Each opens a confirmation showing the exact command, folder, environment and where the engine or interpreter was found; nothing runs without that click, and a plan that changed since is refused. Axon is looked for in the project's venvs, then `PATH`, then the engine Nexis installed (`axon`, else legacy `nexis-ml`). Jobs run outside the UI process (no console window; on Windows a job object per job, so children die with it), two at a time by default (a setting; the rest queue); stop is graceful (`{"cmd":"cancel"}`, killed after 10 s), protocol engines pause and resume. | Rust tests on real child processes (spawn, stdout/stderr streaming, protocol parsing, pause/resume, graceful cancel, kill after timeout taking a grandchild with it, queueing, kill on drop); detection and plan tests; vitest for the event folding. **Not yet run end to end in the app** (the plugin is compiled by CI only) |
| **Jobs** | A jobs list in the status bar (newest job, its epoch or elapsed time; click for every job with stop, pause/resume and output). Runs are indexed when they start and again when they finish, so they appear in Experiments while training. | Typecheck + vitest; not yet seen in the app |
| **Training metrics** | Every recorded metric as its own chart (small multiples), overlaid across selected runs, spike-preserving decimation; pin a panel to one run. A run that is training draws live from the job's event stream. | Typecheck + browser render; live curves not yet seen in the app |
| **Logs / Model inspector** | A run's log (level filter, search), generated-text samples, the network drawn from its config (MLP, CNN or transformer, with input and output widths from nexis-ml-rs's `derived`), configuration snapshot, checkpoints, per-epoch confusion matrices and weight heatmaps with an epoch slider. A running job shows its live output, following the tail. | Same as above; architecture from a real nexis-ml-rs config in a Rust test |
| **Weight files** | `.safetensors` and `.onnx` files open in the Model panel from the project explorer: parameter count, dtypes, every tensor's shape, Safetensors tensors grouped into layers, and for ONNX the graph's inputs/outputs, opsets, producer, operator counts and a drawing of the graph (layered, constants folded, hover a node for its inputs and weights; up to 600 nodes drawn). Headers only; ONNX weights are seeked past, never loaded. PyTorch pickles are refused (loading them can run code). | Rust tests on built fixtures, truncation and bad input; a real nexis-ml-rs export (`plant-doctor/model.onnx`, node list read); layout vitest |
| **Inside Nexis** | The same UI and backend as Nexis's Epoch window: Nexis builds `src/embed.tsx` and registers `tauri-plugin-epoch`, both pinned to one commit of this repo. | Nexis typecheck, tests and production build |
| **Workspace** | Five workspaces (Studio, Data, Experiments, Models, Config) built from a central panel registry (dockview, MIT); split, tab, drag to dock, float, maximize; multiple instances of a panel; layouts saved per workspace in a versioned format with migrations; reset to default. | Unit tests (migrations, registry, presets); save → reload → restore checked in a browser |
| **Shell** | Title bar with project, workspace switcher, search (Ctrl/⌘+P: files + commands), command palette (Ctrl/⌘+Shift+P, ~60 commands), collapsible sidebar, status bar (project, Python env, backend, running queries, jobs, CPU/memory, NVIDIA GPU when `nvidia-smi` exists), 22 themes × light/dark × high contrast. | Browser render in two themes and both modes |
| **Settings** | Data limits (page size, row limit, timeout, memory, threads), Python interpreter, hidden files, index-on-open; saved to `settings.toml` keeping your comments; appearance; workspace navigation; forget saved layouts. | Rust tests (round trip, per-field fallback, comment preservation) |

**Checked in the release app (Windows).** The CI-built `nexis-epoch.exe` was
driven end to end through WebView2's DevTools port against a copy of a real
Nexis ML project plus generated data: open project, 50,000-row Parquet
preview, sort, filter, statistics, SQL over a view, two sandbox escape
attempts, a structured TOML edit saved to disk with comments intact, a syntax
error, 18 imported runs, a 3-run metric overlay, a confusion matrix, and
layout persistence. The folder picker itself was not clicked (the test calls
the same backend command).

**Works with Nexis.** Epoch has a launcher in the Nexis title bar, beside
Synapse (the ML lab) and Pulse (the benchmark tool). Synapse and Pulse open
projects, runs and models in Epoch. Epoch's Runs toolbar and command palette
send a run back to Synapse or a model to Pulse. See
[docs/NEXIS_COMPAT.md](docs/NEXIS_COMPAT.md#links-with-nexis).

## What doesn't exist yet

- **Remote databases** (Postgres and the like).
- **Generated TS types** from Rust (the mirror is hand-kept).

The [roadmap](docs/ROADMAP.md) orders these.

## Quick start

```bash
pnpm install
pnpm tauri:dev        # desktop app; first run compiles Tauri (DuckDB is prebuilt)
```

Then **Open project folder** and point it at any repository. Try a Nexis ML
project (one with `.nexis-ml/runs`) and the **Experiments** workspace.

Frontend-only (`pnpm dev`) works in a browser for UI work; panels say the
backend is unavailable rather than showing invented data.

More: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Status of the desktop build

| Platform | Built | Run by hand |
|---|---|---|
| Windows | CI (.msi, .exe installer) | release build tested end to end (see above) |
| Linux | CI (.deb, .AppImage) | not yet |
| macOS | CI (.dmg) | not yet |

## How it is built

Tauri 2 · React 19 · TypeScript (strict) · Vite · Tailwind 4 ·
@nexis/design · dockview (workspace) · CodeMirror 6 · TanStack Table/Virtual ·
ECharts · Rust (DuckDB, SQLite, toml_edit).

```
apps/desktop/             the standalone app: React frontend (also built
                          into Nexis's Epoch window) + window and links
crates/tauri-plugin-epoch every Epoch command, as a plugin both hosts register
crates/epoch-core         paths, files, project detection, Nexis ML format,
                          Safetensors/ONNX headers
crates/epoch-config  TOML parsing/editing, settings.toml
crates/epoch-store   SQLite: recent projects, experiment index
crates/epoch-data    DuckDB: datasets and sandboxed SQL
crates/epoch-runtime local process runtime, Axon detection, command plans
```

The crates know nothing about the UI, so a native (GPUI) frontend can reuse
them. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design,
[docs/NEXIS_COMPAT.md](docs/NEXIS_COMPAT.md) for what was verified about
the Nexis ML format, and [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) for
the dependency checks and trade-offs.

## Licensing note

Every dependency Epoch ships is under an open-source licence (MIT, Apache-2.0
and similar; see [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md)). The workspace
layout uses dockview's MIT core; 0.1.0's non-commercial Trellis dependency was
replaced in 0.2.0. Epoch itself is MIT-licensed ([LICENSE](LICENSE)).

---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/heptagram-white.svg">
    <img src="docs/brand/heptagram-black.svg" alt="heptagram" width="48">
  </picture>
</p>
