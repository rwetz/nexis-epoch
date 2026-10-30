# Nexis Epoch: notes for coding agents

Read `docs/ARCHITECTURE.md` first; it is short.

- **UI rules** come from @nexis/design: read
  `apps/desktop/node_modules/@nexis/design/AGENTS.md` (tokens only, one accent,
  `<Icon name>` only, no emoji, every action in the command palette).
- **Only `apps/desktop/src/features/workspace/dockview/` may import dockview.**
  Panels use `usePanel()`; new panels follow docs/DEVELOPMENT.md "Adding a panel".
- **Logic goes in the crates**, not in `crates/tauri-plugin-epoch/src/commands`
  (thin adapters). Every Epoch command lives in that plugin; the standalone
  app (`apps/desktop/src-tauri`) adds only its window and the Nexis link
  channel. **Nexis builds this frontend into its Epoch window** (from
  `apps/desktop/src/embed.tsx`), so nothing may branch on the host except
  through `src/host.ts`, and imports use `@epoch/…`, never `@/…`.
  Keep crates free of Tauri/React dependencies.
- **Never run project code** as a side effect of opening or reading a project.
- Changing a Rust type returned by a command → update `src/types/backend.ts`
  in the same change. Changing the saved-layout shape → bump
  `LAYOUT_SCHEMA` and add a migration + test.
- Verify: `pnpm check` (typecheck, vitest, fmt, clippy, cargo test). The data
  crate needs `DUCKDB_DOWNLOAD_LIB=1`. Don't compile DuckDB locally
  (`bundled-duckdb` is for CI); the first Tauri build is slow, so say so
  before starting one.

## Workspace conventions

Added by the 2026-10-30 workspace audit. Workspace-level rules live in `Dev/AGENTS.md`; this section only records how they apply here.

- **Registry.** This project has a row in `Dev/PROJECTS.md`. Update it in the same change as any move, rename or archive.
- **File header.** New source files a human authors start with the Ryan Wetzstein box (project line: `Epoch`, year 2026) in the language's comment syntax, above imports and below any shebang. Skip generated files, lockfiles, JSON, Markdown and vendored code.
- **Builds.** Avoid local Rust/GPUI builds (they overheat the user's CPU); let CI build and test the release `.exe`.
- **README.** Ferrite-style README pattern (see `Dev/AGENTS.md`, Creating a new project, step 4) whenever this README is touched. Keep the heptagram footer.
- **Jev.** Bounded judgments (pick one, score, yes/no) go through the TypeSafe skill or the contract in `apps/job-app-finder/src/job_app_finder/jev_fit.py`. Jev only ranks, routes or flags; irreversible actions stay behind human confirmation.
