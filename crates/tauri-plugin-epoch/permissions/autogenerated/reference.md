## Default Permission

Every Epoch command. Project files are reached only through these, and each confines its paths to the open project; nothing here grants general filesystem or shell access. The job commands start only an Axon engine or a Python interpreter Epoch found itself, on a project file, with a plan the user confirmed.

#### This default permission set includes the following:

- `allow-app-info`
- `allow-settings-get`
- `allow-settings-save`
- `allow-layout-load`
- `allow-layout-save`
- `allow-layout-delete`
- `allow-project-open`
- `allow-project-close`
- `allow-project-current`
- `allow-project-rescan`
- `allow-project-recent`
- `allow-project-forget`
- `allow-project-files`
- `allow-fs-list-dir`
- `allow-fs-read-text`
- `allow-fs-write-text`
- `allow-toml-parse`
- `allow-toml-set-value`
- `allow-config-schema`
- `allow-config-form`
- `allow-config-field-set`
- `allow-dataset-describe`
- `allow-dataset-page`
- `allow-dataset-stats`
- `allow-dataset-tables`
- `allow-dataset-profile`
- `allow-folder-inspect`
- `allow-folder-samples`
- `allow-pipeline-preview`
- `allow-pipeline-export`
- `allow-sql-run`
- `allow-sql-register-view`
- `allow-query-cancel`
- `allow-experiments-index`
- `allow-experiments-list`
- `allow-experiment-detail`
- `allow-experiment-artifact`
- `allow-experiments-configs`
- `allow-experiment-metadata`
- `allow-experiment-restore-config`
- `allow-experiment-notes-save`
- `allow-model-inspect`
- `allow-system-status`
- `allow-job-plan`
- `allow-job-start`
- `allow-jobs-list`
- `allow-job-events`
- `allow-job-stop`
- `allow-job-pause`
- `allow-job-resume`

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
</tr>


<tr>
<td>

`epoch:allow-app-info`

</td>
<td>

Enables the app_info command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-app-info`

</td>
<td>

Denies the app_info command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-config-field-set`

</td>
<td>

Enables the config_field_set command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-config-field-set`

</td>
<td>

Denies the config_field_set command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-config-form`

</td>
<td>

Enables the config_form command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-config-form`

</td>
<td>

Denies the config_form command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-config-schema`

</td>
<td>

Enables the config_schema command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-config-schema`

</td>
<td>

Denies the config_schema command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-dataset-describe`

</td>
<td>

Enables the dataset_describe command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-dataset-describe`

</td>
<td>

Denies the dataset_describe command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-dataset-page`

</td>
<td>

Enables the dataset_page command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-dataset-page`

</td>
<td>

Denies the dataset_page command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-dataset-profile`

</td>
<td>

Enables the dataset_profile command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-dataset-profile`

</td>
<td>

Denies the dataset_profile command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-dataset-stats`

</td>
<td>

Enables the dataset_stats command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-dataset-stats`

</td>
<td>

Denies the dataset_stats command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-dataset-tables`

</td>
<td>

Enables the dataset_tables command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-dataset-tables`

</td>
<td>

Denies the dataset_tables command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiment-artifact`

</td>
<td>

Enables the experiment_artifact command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiment-artifact`

</td>
<td>

Denies the experiment_artifact command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiment-detail`

</td>
<td>

Enables the experiment_detail command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiment-detail`

</td>
<td>

Denies the experiment_detail command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiment-metadata`

</td>
<td>

Enables the experiment_metadata command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiment-metadata`

</td>
<td>

Denies the experiment_metadata command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiment-notes-save`

</td>
<td>

Enables the experiment_notes_save command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiment-notes-save`

</td>
<td>

Denies the experiment_notes_save command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiment-restore-config`

</td>
<td>

Enables the experiment_restore_config command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiment-restore-config`

</td>
<td>

Denies the experiment_restore_config command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiments-configs`

</td>
<td>

Enables the experiments_configs command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiments-configs`

</td>
<td>

Denies the experiments_configs command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiments-index`

</td>
<td>

Enables the experiments_index command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiments-index`

</td>
<td>

Denies the experiments_index command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-experiments-list`

</td>
<td>

Enables the experiments_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-experiments-list`

</td>
<td>

Denies the experiments_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-folder-inspect`

</td>
<td>

Enables the folder_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-folder-inspect`

</td>
<td>

Denies the folder_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-folder-samples`

</td>
<td>

Enables the folder_samples command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-folder-samples`

</td>
<td>

Denies the folder_samples command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-fs-list-dir`

</td>
<td>

Enables the fs_list_dir command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-fs-list-dir`

</td>
<td>

Denies the fs_list_dir command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-fs-read-text`

</td>
<td>

Enables the fs_read_text command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-fs-read-text`

</td>
<td>

Denies the fs_read_text command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-fs-write-text`

</td>
<td>

Enables the fs_write_text command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-fs-write-text`

</td>
<td>

Denies the fs_write_text command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-job-events`

</td>
<td>

Enables the job_events command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-job-events`

</td>
<td>

Denies the job_events command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-job-pause`

</td>
<td>

Enables the job_pause command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-job-pause`

</td>
<td>

Denies the job_pause command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-job-plan`

</td>
<td>

Enables the job_plan command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-job-plan`

</td>
<td>

Denies the job_plan command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-job-resume`

</td>
<td>

Enables the job_resume command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-job-resume`

</td>
<td>

Denies the job_resume command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-job-start`

</td>
<td>

Enables the job_start command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-job-start`

</td>
<td>

Denies the job_start command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-job-stop`

</td>
<td>

Enables the job_stop command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-job-stop`

</td>
<td>

Denies the job_stop command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-jobs-list`

</td>
<td>

Enables the jobs_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-jobs-list`

</td>
<td>

Denies the jobs_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-layout-delete`

</td>
<td>

Enables the layout_delete command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-layout-delete`

</td>
<td>

Denies the layout_delete command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-layout-load`

</td>
<td>

Enables the layout_load command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-layout-load`

</td>
<td>

Denies the layout_load command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-layout-save`

</td>
<td>

Enables the layout_save command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-layout-save`

</td>
<td>

Denies the layout_save command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-model-inspect`

</td>
<td>

Enables the model_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-model-inspect`

</td>
<td>

Denies the model_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-pipeline-export`

</td>
<td>

Enables the pipeline_export command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-pipeline-export`

</td>
<td>

Denies the pipeline_export command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-pipeline-preview`

</td>
<td>

Enables the pipeline_preview command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-pipeline-preview`

</td>
<td>

Denies the pipeline_preview command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-project-close`

</td>
<td>

Enables the project_close command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-project-close`

</td>
<td>

Denies the project_close command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-project-current`

</td>
<td>

Enables the project_current command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-project-current`

</td>
<td>

Denies the project_current command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-project-files`

</td>
<td>

Enables the project_files command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-project-files`

</td>
<td>

Denies the project_files command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-project-forget`

</td>
<td>

Enables the project_forget command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-project-forget`

</td>
<td>

Denies the project_forget command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-project-open`

</td>
<td>

Enables the project_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-project-open`

</td>
<td>

Denies the project_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-project-recent`

</td>
<td>

Enables the project_recent command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-project-recent`

</td>
<td>

Denies the project_recent command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-project-rescan`

</td>
<td>

Enables the project_rescan command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-project-rescan`

</td>
<td>

Denies the project_rescan command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-query-cancel`

</td>
<td>

Enables the query_cancel command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-query-cancel`

</td>
<td>

Denies the query_cancel command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-settings-get`

</td>
<td>

Enables the settings_get command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-settings-get`

</td>
<td>

Denies the settings_get command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-settings-save`

</td>
<td>

Enables the settings_save command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-settings-save`

</td>
<td>

Denies the settings_save command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-sql-register-view`

</td>
<td>

Enables the sql_register_view command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-sql-register-view`

</td>
<td>

Denies the sql_register_view command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-sql-run`

</td>
<td>

Enables the sql_run command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-sql-run`

</td>
<td>

Denies the sql_run command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-system-status`

</td>
<td>

Enables the system_status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-system-status`

</td>
<td>

Denies the system_status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-toml-parse`

</td>
<td>

Enables the toml_parse command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-toml-parse`

</td>
<td>

Denies the toml_parse command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:allow-toml-set-value`

</td>
<td>

Enables the toml_set_value command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`epoch:deny-toml-set-value`

</td>
<td>

Denies the toml_set_value command without any pre-configured scope.

</td>
</tr>
</table>
