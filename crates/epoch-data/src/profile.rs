// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! What a dataset's columns look like: a histogram for numbers and dates,
//! the most common values for everything else, and how the numeric columns
//! move together.
//!
//! Large datasets are profiled on a fixed random sample, so the result is
//! the same each time and one pass over the file is enough.

use duckdb::Connection;
use serde::Serialize;

use crate::{describe_columns, ident, CancelHandle, Column, DataEngine, Result};

/// Rows profiled at most; more are sampled down to this.
const SAMPLE_ROWS: u64 = 200_000;
const MAX_COLUMNS: usize = 80;
/// A matrix larger than this can't be read, whatever its size on screen.
const MAX_CORRELATED: usize = 24;
const BINS: u32 = 24;
const TOP_VALUES: usize = 8;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bin {
    pub lo: f64,
    pub hi: f64,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TopValue {
    pub value: String,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Shape {
    /// `bins` cover min to max.
    Numeric {
        bins: Vec<Bin>,
        mean: f64,
        std: Option<f64>,
        median: f64,
    },
    /// Like numeric, in seconds since 1970.
    Time {
        bins: Vec<Bin>,
    },
    Category {
        top: Vec<TopValue>,
    },
    /// Nothing but nulls, or a type that can't be summarised (nested).
    None,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnProfile {
    pub name: String,
    pub data_type: String,
    pub nulls: u64,
    pub distinct: u64,
    pub shape: Shape,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Correlation {
    pub columns: Vec<String>,
    /// Pearson's r, row by row; null where a column doesn't vary.
    pub values: Vec<Vec<Option<f64>>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub row_count: u64,
    /// Rows the figures below come from; fewer than `row_count` for a sample.
    pub profiled_rows: u64,
    pub columns: Vec<ColumnProfile>,
    /// Columns past the first 80 are left out.
    pub columns_truncated: bool,
    /// Present with two or more numeric columns.
    pub correlation: Option<Correlation>,
}

fn is_numeric(t: &str) -> bool {
    let t = t.to_ascii_uppercase();
    t.starts_with("DECIMAL")
        || matches!(
            t.trim_start_matches('U'),
            "TINYINT" | "SMALLINT" | "INTEGER" | "BIGINT" | "HUGEINT" | "FLOAT" | "DOUBLE"
        )
}

fn is_integer(t: &str) -> bool {
    is_numeric(t) && t.to_ascii_uppercase().ends_with("INT") || t.ends_with("INTEGER")
}

fn is_time(t: &str) -> bool {
    t == "DATE" || t.starts_with("TIMESTAMP")
}

fn is_nested(t: &str) -> bool {
    t.ends_with(']') || t.starts_with("STRUCT") || t.starts_with("MAP") || t == "BLOB"
}

/// The column as a finite DOUBLE, or null.
fn number(column: &Column) -> String {
    let c = ident(&column.name);
    let v = if is_time(&column.data_type) {
        format!("epoch({c})")
    } else {
        format!("CAST({c} AS DOUBLE)")
    };
    format!("CASE WHEN isfinite({v}) THEN {v} END")
}

struct Histogram {
    bins: Vec<Bin>,
    mean: f64,
    std: Option<f64>,
    median: f64,
}

fn histogram(conn: &Connection, column: &Column) -> Result<Option<Histogram>> {
    let v = number(column);
    let summary: Vec<Option<f64>> = conn.query_row(
        &format!(
            "SELECT min(v), max(v), avg(v), median(v), stddev_samp(v)
             FROM (SELECT {v} AS v FROM profiled)"
        ),
        [],
        |r| (0..5).map(|i| r.get(i)).collect(),
    )?;
    let [Some(lo), Some(hi), Some(mean), Some(median), std] = summary[..] else {
        return Ok(None);
    };
    // A few whole numbers get a bar each; one value gets one bar.
    let (start, width, bins) = if is_integer(&column.data_type) && hi - lo < f64::from(BINS) {
        (lo - 0.5, 1.0, (hi - lo) as u32 + 1)
    } else if hi > lo {
        (lo, (hi - lo) / f64::from(BINS), BINS)
    } else {
        (lo - 0.5, 1.0, 1)
    };
    let mut counts = vec![0u64; bins as usize];
    let mut stmt = conn.prepare(&format!(
        "SELECT CAST(least(floor((v - ?) / ?), {last}) AS INTEGER) AS b, count(*)
         FROM (SELECT {v} AS v FROM profiled) WHERE v IS NOT NULL GROUP BY b",
        last = bins - 1
    ))?;
    let rows = stmt.query_map([start, width], |r| {
        Ok((r.get::<_, i32>(0)?, r.get::<_, i64>(1)?))
    })?;
    for row in rows {
        let (b, n) = row?;
        counts[(b.max(0) as usize).min(bins as usize - 1)] += n as u64;
    }
    let bins = counts
        .into_iter()
        .enumerate()
        .map(|(i, count)| Bin {
            lo: start + width * i as f64,
            hi: start + width * (i + 1) as f64,
            count,
        })
        .collect();
    Ok(Some(Histogram {
        bins,
        mean,
        std,
        median,
    }))
}

fn column_profile(conn: &Connection, column: &Column) -> Result<ColumnProfile> {
    let c = ident(&column.name);
    let nested = is_nested(&column.data_type);
    let distinct = if nested {
        "0".to_string()
    } else {
        format!("count(DISTINCT {c})")
    };
    let (nulls, distinct): (i64, i64) = conn.query_row(
        &format!("SELECT count(*) - count({c}), {distinct} FROM profiled"),
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let shape = if nested {
        Shape::None
    } else if is_numeric(&column.data_type) {
        match histogram(conn, column)? {
            Some(h) => Shape::Numeric {
                bins: h.bins,
                mean: h.mean,
                std: h.std,
                median: h.median,
            },
            None => Shape::None,
        }
    } else if is_time(&column.data_type) {
        match histogram(conn, column)? {
            Some(h) => Shape::Time { bins: h.bins },
            None => Shape::None,
        }
    } else {
        let mut stmt = conn.prepare(&format!(
            "SELECT left(CAST({c} AS VARCHAR), 80) AS v, count(*) AS n FROM profiled
             WHERE {c} IS NOT NULL GROUP BY v ORDER BY n DESC, v LIMIT {TOP_VALUES}"
        ))?;
        let top = stmt
            .query_map([], |r| {
                Ok(TopValue {
                    value: r.get(0)?,
                    count: r.get::<_, i64>(1)? as u64,
                })
            })?
            .collect::<duckdb::Result<Vec<_>>>()?;
        if top.is_empty() {
            Shape::None
        } else {
            Shape::Category { top }
        }
    };
    Ok(ColumnProfile {
        name: column.name.clone(),
        data_type: column.data_type.clone(),
        nulls: nulls as u64,
        distinct: distinct as u64,
        shape,
    })
}

fn correlation(conn: &Connection, columns: &[Column]) -> Result<Option<Correlation>> {
    let numeric: Vec<&Column> = columns
        .iter()
        .filter(|c| is_numeric(&c.data_type))
        .take(MAX_CORRELATED)
        .collect();
    let n = numeric.len();
    if n < 2 {
        return Ok(None);
    }
    let pairs: Vec<(usize, usize)> = (0..n)
        .flat_map(|i| (i + 1..n).map(move |j| (i, j)))
        .collect();
    let select: Vec<String> = pairs
        .iter()
        .map(|&(i, j)| format!("corr({}, {})", number(numeric[i]), number(numeric[j])))
        .collect();
    let mut values = vec![vec![None; n]; n];
    for (i, row) in values.iter_mut().enumerate() {
        row[i] = Some(1.0);
    }
    conn.query_row(
        &format!("SELECT {} FROM profiled", select.join(", ")),
        [],
        |r| {
            for (k, &(i, j)) in pairs.iter().enumerate() {
                let v = r.get::<_, Option<f64>>(k)?.filter(|v| v.is_finite());
                values[i][j] = v;
                values[j][i] = v;
            }
            Ok(())
        },
    )?;
    Ok(Some(Correlation {
        columns: numeric.iter().map(|c| c.name.clone()).collect(),
        values,
    }))
}

impl DataEngine {
    /// Distributions of every column and correlations between the numeric
    /// ones.
    pub fn profile(&self, rel: &str, on_start: impl FnOnce(CancelHandle)) -> Result<Profile> {
        let (src, _, _) = self.source(rel)?;
        self.guarded(on_start, |conn| {
            let mut columns = describe_columns(conn, &src)?;
            let columns_truncated = columns.len() > MAX_COLUMNS;
            columns.truncate(MAX_COLUMNS);
            let row_count: i64 =
                conn.query_row(&format!("SELECT count(*) FROM {src}"), [], |r| r.get(0))?;
            let row_count = row_count as u64;
            let names: Vec<String> = columns.iter().map(|c| ident(&c.name)).collect();
            let sample = if row_count > SAMPLE_ROWS {
                format!(" USING SAMPLE reservoir({SAMPLE_ROWS} ROWS) REPEATABLE (42)")
            } else {
                String::new()
            };
            // Temporary: private to this request's connection, gone with it.
            conn.execute_batch(&format!(
                "CREATE OR REPLACE TEMP TABLE profiled AS SELECT {} FROM {src}{sample}",
                names.join(", ")
            ))?;
            let profiles = columns
                .iter()
                .map(|c| column_profile(conn, c))
                .collect::<Result<Vec<_>>>()?;
            Ok(Profile {
                row_count,
                profiled_rows: row_count.min(SAMPLE_ROWS),
                correlation: correlation(conn, &columns)?,
                columns: profiles,
                columns_truncated,
            })
        })
    }
}
