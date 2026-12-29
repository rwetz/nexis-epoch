/**
 * One typed function per Tauri command. Panels import from here, never
 * `invoke` directly, so the command surface is greppable in one file.
 */
import type {
  AppInfo,
  AppSettings,
  DatasetInfo,
  DirListing,
  EventPage,
  Exported,
  FileIndex,
  FolderDataset,
  FolderMedia,
  FolderSample,
  FormField,
  FormSchema,
  FormState,
  IndexedRun,
  IndexStats,
  CommandPlan,
  JobInfo,
  JobRequest,
  ModelFileInfo,
  LoadedSettings,
  Opened,
  Page,
  PageRequest,
  ParseReport,
  PathSeg,
  Pipeline,
  PipelinePreview,
  PlannedJob,
  Profile,
  ProjectSummary,
  QueryResult,
  RecentProject,
  RestoredConfig,
  RunDetail,
  RunMetadata,
  RunNotes,
  ScalarValue,
  SchemaLookup,
  SqliteTable,
  SystemStatus,
  TextFile,
} from "@epoch/types/backend";
import { call } from "./ipc";

export const api = {
  appInfo: () => call<AppInfo>("app_info"),
  settingsGet: () => call<LoadedSettings>("settings_get"),
  settingsSave: (settings: AppSettings) => call<AppSettings>("settings_save", { settings }),

  layoutLoad: (workspace: string) => call<string | null>("layout_load", { workspace }),
  layoutSave: (workspace: string, json: string) => call<void>("layout_save", { workspace, json }),
  layoutDelete: (workspace: string) => call<void>("layout_delete", { workspace }),

  projectOpen: (path: string) => call<Opened>("project_open", { path }),
  projectClose: () => call<void>("project_close"),
  projectCurrent: () => call<ProjectSummary | null>("project_current"),
  projectRescan: () => call<ProjectSummary>("project_rescan"),
  projectRecent: () => call<RecentProject[]>("project_recent"),
  projectForget: (path: string) => call<void>("project_forget", { path }),
  projectFiles: () => call<FileIndex>("project_files"),

  listDir: (path: string) => call<DirListing>("fs_list_dir", { path }),
  readText: (path: string) => call<TextFile>("fs_read_text", { path }),
  writeText: (path: string, content: string, expectedHash: string | null) =>
    call<TextFile>("fs_write_text", { path, content, expectedHash }),

  tomlParse: (text: string) => call<ParseReport>("toml_parse", { text }),
  tomlSetValue: (text: string, path: PathSeg[], value: ScalarValue) =>
    call<string>("toml_set_value", { text, path, value }),
  configSchema: (path: string, text: string) => call<SchemaLookup>("config_schema", { path, text }),
  configForm: (text: string, schema: FormSchema) => call<FormState>("config_form", { text, schema }),
  /** `input: null` removes the key (the tool's default applies). */
  configFieldSet: (text: string, field: FormField, input: string | null) =>
    call<string>("config_field_set", { text, field, input }),

  datasetDescribe: (path: string, queryId?: string) => call<DatasetInfo>("dataset_describe", { path, queryId }),
  datasetPage: (path: string, request: PageRequest, queryId?: string) =>
    call<Page>("dataset_page", { path, request, queryId }),
  datasetStats: (path: string, queryId?: string) => call<QueryResult>("dataset_stats", { path, queryId }),
  /** Tables of a SQLite file; each opens as the dataset `file.db::table`. */
  datasetTables: (path: string) => call<SqliteTable[]>("dataset_tables", { path }),
  datasetProfile: (path: string, queryId?: string) => call<Profile>("dataset_profile", { path, queryId }),
  folderInspect: (path: string) => call<FolderDataset>("folder_inspect", { path }),
  folderSamples: (path: string, className: string, media: FolderMedia, offset: number, limit: number) =>
    call<FolderSample[]>("folder_samples", { path, class: className, media, offset, limit }),
  pipelinePreview: (pipeline: Pipeline, limit: number, queryId?: string) =>
    call<PipelinePreview>("pipeline_preview", { pipeline, limit, queryId }),
  /** Writes a new file; refuses to replace one. */
  pipelineExport: (pipeline: Pipeline, target: string, queryId?: string) =>
    call<Exported>("pipeline_export", { pipeline, target, queryId }),
  sqlRun: (sql: string, queryId?: string) => call<QueryResult>("sql_run", { sql, queryId }),
  sqlRegisterView: (path: string, name: string) => call<string>("sql_register_view", { path, name }),
  queryCancel: (queryId: string) => call<void>("query_cancel", { queryId }),

  experimentsIndex: () => call<IndexStats>("experiments_index"),
  experimentsList: () => call<IndexedRun[]>("experiments_list"),
  experimentDetail: (runDir: string) => call<RunDetail>("experiment_detail", { runDir }),
  experimentArtifact: (runDir: string, path: string) =>
    call<unknown>("experiment_artifact", { runDir, path }),
  /** Every run's `config.json`, by run folder. */
  experimentsConfigs: () => call<Record<string, unknown>>("experiments_configs"),
  /** Null for a run Epoch didn't start. */
  experimentMetadata: (runDir: string) => call<RunMetadata | null>("experiment_metadata", { runDir }),
  /** Reads only; saving the result is a separate, explicit write. */
  experimentRestoreConfig: (runDir: string) => call<RestoredConfig>("experiment_restore_config", { runDir }),
  /** Writes the run's notes.json. Only from an explicit user action. */
  experimentNotesSave: (runDir: string, expected: RunNotes, notes: RunNotes) =>
    call<RunNotes>("experiment_notes_save", { runDir, expected, notes }),

  modelInspect: (path: string) => call<ModelFileInfo>("model_inspect", { path }),

  systemStatus: () => call<SystemStatus>("system_status"),

  /** Reads files only; nothing runs. */
  jobPlan: (request: JobRequest) => call<PlannedJob>("job_plan", { request }),
  /** Starts `request` if it still plans to `confirmed` (else `conflict`). */
  jobStart: (request: JobRequest, confirmed: CommandPlan, action: string) =>
    call<JobInfo>("job_start", { request, confirmed, action }),
  jobsList: () => call<JobInfo[]>("jobs_list"),
  jobEvents: (id: number, after: number, max?: number) => call<EventPage>("job_events", { id, after, max }),
  jobStop: (id: number, force = false) => call<void>("job_stop", { id, force }),
  jobPause: (id: number) => call<void>("job_pause", { id }),
  jobResume: (id: number) => call<void>("job_resume", { id }),
};
