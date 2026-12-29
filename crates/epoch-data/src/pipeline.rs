// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Pipelines: a dataset, a list of preparation steps, and a new file.
//!
//! Each step becomes one common table expression over the step before it, so
//! a pipeline is a single DuckDB query: previews compute only what they show,
//! and an export streams, whatever the file's size. The source is never
//! changed, and an export never replaces a file.

use std::path::Path;

use duckdb::Connection;
use serde::{Deserialize, Serialize};

use epoch_core::{CoreError, ProjectRoot};

use crate::{
    collect_rows, count_statements, describe_columns, ident, literal, CancelHandle, Column,
    DataEngine, DataError, Result, Rows,
};

const MAX_STEPS: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FillWith {
    Value,
    Mean,
    Median,
    /// The most common value.
    Mode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scaling {
    /// Mean 0, standard deviation 1.
    Standard,
    /// 0 to 1.
    MinMax,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Step {
    /// Keep the rows where a SQL condition is true.
    Filter {
        expression: String,
    },
    Select {
        columns: Vec<String>,
    },
    Drop {
        columns: Vec<String>,
    },
    Rename {
        from: String,
        to: String,
    },
    /// Add a column (or replace one) computed from the others.
    Derive {
        name: String,
        expression: String,
    },
    Fill {
        column: String,
        with: FillWith,
        #[serde(default)]
        value: String,
    },
    /// Drop rows with a missing value in these columns (any column, if none).
    DropMissing {
        columns: Vec<String>,
    },
    Distinct,
    Sort {
        column: String,
        desc: bool,
    },
    Limit {
        rows: u64,
    },
    /// A random share of the rows; the same rows for the same seed.
    Sample {
        percent: f64,
        seed: i64,
    },
    Scale {
        columns: Vec<String>,
        method: Scaling,
    },
    /// Add a column saying "train", "val" or "test", in these exact shares.
    Split {
        name: String,
        val_percent: f64,
        test_percent: f64,
        seed: i64,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Pipeline {
    /// A dataset path, as everywhere else (`data/x.csv`, `data/x.db::table`).
    pub source: String,
    pub steps: Vec<Step>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StageInfo {
    pub rows: u64,
    pub columns: Vec<Column>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelinePreview {
    /// The source, then the result of each step.
    pub stages: Vec<StageInfo>,
    /// The first rows after the last step.
    pub columns: Vec<Column>,
    pub rows: Rows,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Exported {
    pub path: String,
    pub rows: u64,
    pub size: u64,
}

fn invalid<T>(message: impl Into<String>) -> Result<T> {
    Err(DataError::Invalid(message.into()))
}

fn percent(name: &str, v: f64) -> Result<f64> {
    if (0.0..=100.0).contains(&v) {
        Ok(v)
    } else {
        invalid(format!("{name} must be between 0 and 100"))
    }
}

/// A condition or formula someone typed. It ends up inside parentheses in a
/// query that can only read; `compile` refuses anything that ends a statement.
fn expression(text: &str) -> Result<String> {
    let text = text.trim();
    if text.is_empty() {
        return invalid("the expression is empty");
    }
    // The line break ends a trailing `--` comment.
    Ok(format!("({text}\n)"))
}

/// The SELECT for one step over the relation `from`, whose columns are known.
fn step_sql(step: &Step, from: &str, columns: &[Column]) -> Result<String> {
    let find = |name: &str| -> Result<String> {
        match columns.iter().find(|c| c.name == name) {
            Some(_) => Ok(ident(name)),
            None if name.is_empty() => invalid("choose a column"),
            None => invalid(format!("no column named {name}")),
        }
    };
    let find_all = |names: &[String]| -> Result<Vec<String>> {
        if names.is_empty() {
            return invalid("choose at least one column");
        }
        names.iter().map(|n| find(n)).collect()
    };
    let new_name = |name: &str| -> Result<String> {
        if name.trim().is_empty() {
            return invalid("the new column needs a name");
        }
        Ok(ident(name.trim()))
    };
    // Rows in a random order fixed by the seed, and how many there are.
    let shuffled = |seed: i64| {
        format!(
            "SELECT *, row_number() OVER (ORDER BY hash(__epoch_row, {seed}::BIGINT), __epoch_row) AS __epoch_rank,
                    count(*) OVER () AS __epoch_total
             FROM (SELECT *, row_number() OVER () AS __epoch_row FROM {from})"
        )
    };
    const HELPERS: &str = "EXCLUDE (__epoch_row, __epoch_rank, __epoch_total)";

    Ok(match step {
        Step::Filter { expression: e } => format!("SELECT * FROM {from} WHERE {}", expression(e)?),
        Step::Select { columns } => format!("SELECT {} FROM {from}", find_all(columns)?.join(", ")),
        Step::Drop { columns: dropped } => {
            let names = find_all(dropped)?;
            if names.len() >= columns.len() {
                return invalid("this would drop every column");
            }
            format!("SELECT * EXCLUDE ({}) FROM {from}", names.join(", "))
        }
        Step::Rename { from: old, to } => {
            let to = new_name(to)?;
            format!("SELECT * RENAME ({} AS {to}) FROM {from}", find(old)?)
        }
        Step::Derive {
            name,
            expression: e,
        } => {
            let e = expression(e)?;
            let column = new_name(name)?;
            if columns
                .iter()
                .any(|c| c.name.eq_ignore_ascii_case(name.trim()))
            {
                format!("SELECT * REPLACE ({e} AS {column}) FROM {from}")
            } else {
                format!("SELECT *, {e} AS {column} FROM {from}")
            }
        }
        Step::Fill {
            column,
            with,
            value,
        } => {
            let c = find(column)?;
            let t = &columns
                .iter()
                .find(|x| &x.name == column)
                .expect("found above")
                .data_type;
            let fill = match with {
                FillWith::Value => format!("CAST({} AS {t})", literal(value)),
                FillWith::Mean => format!("CAST(avg({c}) OVER () AS {t})"),
                FillWith::Median => format!("CAST(median({c}) OVER () AS {t})"),
                FillWith::Mode => format!("mode({c}) OVER ()"),
            };
            format!("SELECT * REPLACE (coalesce({c}, {fill}) AS {c}) FROM {from}")
        }
        Step::DropMissing { columns: checked } => {
            let names = if checked.is_empty() {
                columns.iter().map(|c| ident(&c.name)).collect()
            } else {
                find_all(checked)?
            };
            let checks: Vec<String> = names.iter().map(|c| format!("{c} IS NOT NULL")).collect();
            format!("SELECT * FROM {from} WHERE {}", checks.join(" AND "))
        }
        Step::Distinct => format!("SELECT DISTINCT * FROM {from}"),
        Step::Sort { column, desc } => format!(
            "SELECT * FROM {from} ORDER BY {} {} NULLS LAST",
            find(column)?,
            if *desc { "DESC" } else { "ASC" }
        ),
        Step::Limit { rows } => format!("SELECT * FROM {from} LIMIT {rows}"),
        Step::Sample { percent: p, seed } => {
            let p = percent("the sample", *p)?;
            format!(
                "SELECT * {HELPERS} FROM ({}) WHERE __epoch_rank <= round(__epoch_total * {p} / 100.0) ORDER BY __epoch_row",
                shuffled(*seed)
            )
        }
        Step::Scale {
            columns: scaled,
            method,
        } => {
            let parts: Vec<String> = find_all(scaled)?
                .into_iter()
                .map(|c| match method {
                    Scaling::Standard => {
                        format!("({c} - avg({c}) OVER ()) / nullif(stddev_samp({c}) OVER (), 0) AS {c}")
                    }
                    Scaling::MinMax => format!(
                        "({c} - min({c}) OVER ())::DOUBLE / nullif(max({c}) OVER () - min({c}) OVER (), 0) AS {c}"
                    ),
                })
                .collect();
            format!("SELECT * REPLACE ({}) FROM {from}", parts.join(", "))
        }
        Step::Split {
            name,
            val_percent,
            test_percent,
            seed,
        } => {
            let column = new_name(name)?;
            if columns
                .iter()
                .any(|c| c.name.eq_ignore_ascii_case(name.trim()))
            {
                return invalid(format!("there is already a column named {}", name.trim()));
            }
            let val = percent("the validation share", *val_percent)?;
            let test = percent("the test share", *test_percent)?;
            if val + test >= 100.0 {
                return invalid("validation and test together leave nothing to train on");
            }
            format!(
                "SELECT * {HELPERS}, CASE
                    WHEN __epoch_rank <= round(__epoch_total * {val} / 100.0) THEN 'val'
                    WHEN __epoch_rank <= round(__epoch_total * {} / 100.0) THEN 'test'
                    ELSE 'train' END AS {column}
                 FROM ({}) ORDER BY __epoch_row",
                val + test,
                shuffled(*seed)
            )
        }
    })
}

/// The pipeline as `WITH s0 AS (…), s1 AS (…) …`, with each stage's columns.
/// An error names the step it is in.
fn compile(conn: &Connection, source: &str, steps: &[Step]) -> Result<(String, Vec<Vec<Column>>)> {
    if steps.len() > MAX_STEPS {
        return invalid(format!("a pipeline can have up to {MAX_STEPS} steps"));
    }
    let mut stages = vec![describe_columns(conn, source)?];
    let mut with = format!("WITH s0 AS (SELECT * FROM {source})");
    for (i, step) in steps.iter().enumerate() {
        let at = |e: DataError| match e {
            DataError::Query(m) | DataError::Invalid(m) => {
                DataError::Invalid(format!("Step {}: {m}", i + 1))
            }
            other => other,
        };
        let sql = step_sql(step, &format!("s{i}"), &stages[i]).map_err(at)?;
        let next = format!("{with}, s{} AS ({sql})", i + 1);
        if count_statements(&next) > 1 {
            return Err(at(DataError::Invalid("write one expression".into())));
        }
        let columns =
            describe_columns(conn, &format!("({next} SELECT * FROM s{})", i + 1)).map_err(at)?;
        stages.push(columns);
        with = next;
    }
    Ok((with, stages))
}

impl DataEngine {
    /// Row and column counts after every step, and the first `limit` rows of
    /// the result.
    pub fn pipeline_preview(
        &self,
        pipeline: &Pipeline,
        limit: usize,
        on_start: impl FnOnce(CancelHandle),
    ) -> Result<PipelinePreview> {
        let (src, _, _) = self.source(&pipeline.source)?;
        let limit = limit.clamp(1, 500);
        self.guarded(on_start, |conn| {
            let (with, stages) = compile(conn, &src, &pipeline.steps)?;
            let last = stages.len() - 1;
            let counts: Vec<String> = (0..=last)
                .map(|i| format!("(SELECT count(*) FROM s{i})"))
                .collect();
            let counts: Vec<i64> =
                conn.query_row(&format!("{with} SELECT {}", counts.join(", ")), [], |r| {
                    (0..=last).map(|i| r.get(i)).collect()
                })?;
            let (rows, columns, _) = collect_rows(
                conn,
                &format!("{with} SELECT * FROM s{last} LIMIT {limit}"),
                &[],
                limit,
            )?;
            Ok(PipelinePreview {
                stages: stages
                    .into_iter()
                    .zip(counts)
                    .map(|(columns, rows)| StageInfo {
                        rows: rows as u64,
                        columns,
                    })
                    .collect(),
                columns,
                rows,
            })
        })
    }

    /// Write the result to a new file in the project. The format follows the
    /// extension; an existing file is never replaced.
    pub fn pipeline_export(
        &self,
        pipeline: &Pipeline,
        target: &str,
        on_start: impl FnOnce(CancelHandle),
    ) -> Result<Exported> {
        let (src, _, _) = self.source(&pipeline.source)?;
        let root = ProjectRoot::open(&self.root)?;
        let path = root.resolve(target)?;
        let format = match path
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .as_deref()
        {
            Some("csv") => "FORMAT csv, HEADER",
            Some("parquet") => "FORMAT parquet",
            Some("jsonl") => "FORMAT json",
            _ => return invalid("name the file .csv, .parquet or .jsonl"),
        };
        let parent = path.parent().unwrap_or(Path::new(""));
        std::fs::create_dir_all(parent).map_err(|e| CoreError::io(parent, e))?;
        // Claiming the name first means two exports, or a file that appeared
        // meanwhile, can't be overwritten.
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                return invalid(format!("{target} already exists; choose another name"));
            }
            Err(e) => return Err(CoreError::io(&path, e).into()),
        }
        let partial = path.with_file_name(format!(
            ".{}.{}.partial",
            path.file_name().unwrap_or_default().to_string_lossy(),
            std::process::id()
        ));
        let written = self
            .guarded(on_start, |conn| {
                let (with, stages) = compile(conn, &src, &pipeline.steps)?;
                // The typed expressions go into a CREATE, which can't write
                // files; the COPY has nothing of the user's in it but the name.
                conn.execute_batch(&format!(
                    "CREATE OR REPLACE TEMP TABLE pipeline_result AS {with} SELECT * FROM s{}",
                    stages.len() - 1
                ))?;
                conn.execute_batch(&format!(
                    "COPY pipeline_result TO {} ({format})",
                    literal(&partial.display().to_string())
                ))?;
                let rows: i64 =
                    conn.query_row("SELECT count(*) FROM pipeline_result", [], |r| r.get(0))?;
                Ok(rows as u64)
            })
            .and_then(|rows| {
                std::fs::rename(&partial, &path).map_err(|e| CoreError::io(&path, e))?;
                Ok(rows)
            });
        match written {
            Ok(rows) => Ok(Exported {
                path: root.relative(&path).unwrap_or_else(|| target.to_string()),
                rows,
                size: std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0),
            }),
            Err(e) => {
                // Both are ours: the claim is still empty.
                let _ = std::fs::remove_file(&partial);
                let _ = std::fs::remove_file(&path);
                Err(e)
            }
        }
    }
}
