// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! SQLite tables as datasets.
//!
//! DuckDB's own SQLite reader is an extension that has to be downloaded,
//! which the sandbox forbids. Instead a table is read with `rusqlite`
//! (read-only, the file is never written) and copied into the engine's
//! in-memory database, where every other query then works on it. A copy is
//! reused until the file changes.
//!
//! A table is addressed as `path/to/file.db::table`.

use std::path::Path;
use std::time::Instant;

use duckdb::types::Value;
use duckdb::Connection;
use rusqlite::{types::ValueRef, OpenFlags};
use serde::Serialize;

use crate::{ident, DataError, Limits, Result};

/// Separates the file from the table in a dataset path.
pub const TABLE_SEPARATOR: &str = "::";
/// The schema imported copies live in.
pub(crate) const SCHEMA: &str = "epoch_sqlite";
/// Bigger tables would have to be held in memory whole; refuse them.
const MAX_ROWS: u64 = 5_000_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqliteTable {
    pub name: String,
    /// "table" or "view".
    pub kind: String,
    pub rows: u64,
}

fn sqlite_error(e: rusqlite::Error) -> DataError {
    DataError::Query(format!("SQLite: {e}"))
}

fn open(path: &Path) -> Result<rusqlite::Connection> {
    let conn = rusqlite::Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(sqlite_error)?;
    conn.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(sqlite_error)?;
    Ok(conn)
}

/// The tables and views a database holds, with their row counts.
pub fn tables(path: &Path) -> Result<Vec<SqliteTable>> {
    let conn = open(path)?;
    let mut stmt = conn
        .prepare(
            "SELECT name, type FROM sqlite_master
             WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
             ORDER BY type, name",
        )
        .map_err(sqlite_error)?;
    let found = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(sqlite_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(sqlite_error)?;
    Ok(found
        .into_iter()
        .map(|(name, kind)| SqliteTable {
            // A view over something missing counts as empty, not as an
            // unreadable database.
            rows: count(&conn, &name).unwrap_or(0),
            name,
            kind,
        })
        .collect())
}

fn count(conn: &rusqlite::Connection, table: &str) -> Result<u64> {
    conn.query_row(&format!("SELECT count(*) FROM {}", ident(table)), [], |r| {
        r.get::<_, i64>(0)
    })
    .map(|n| n as u64)
    .map_err(sqlite_error)
}

/// SQLite types belong to values, not columns, so a column's type is what
/// its values turn out to be: the narrowest DuckDB type that holds them all.
fn column_types(
    conn: &rusqlite::Connection,
    table: &str,
    columns: &[String],
) -> Result<Vec<&'static str>> {
    let checks: Vec<String> = columns
        .iter()
        .flat_map(|c| {
            ["text", "blob", "real", "integer"]
                .map(|t| format!("coalesce(max(typeof({}) = '{t}'), 0)", ident(c)))
        })
        .collect();
    // SQLite allows 2000 result columns; check wide tables in parts.
    let mut flags: Vec<bool> = Vec::with_capacity(checks.len());
    for part in checks.chunks(1_000) {
        let sql = format!("SELECT {} FROM {}", part.join(", "), ident(table));
        conn.query_row(&sql, [], |r| {
            for i in 0..part.len() {
                flags.push(r.get::<_, i64>(i)? != 0);
            }
            Ok(())
        })
        .map_err(sqlite_error)?;
    }
    Ok(flags
        .chunks(4)
        .map(|f| match (f[0], f[1], f[2], f[3]) {
            (false, true, false, false) => "BLOB",
            (false, false, true, _) => "DOUBLE",
            (false, false, false, true) => "BIGINT",
            _ => "VARCHAR",
        })
        .collect())
}

fn convert(value: ValueRef<'_>, target: &str) -> Value {
    match (value, target) {
        (ValueRef::Null, _) => Value::Null,
        (ValueRef::Integer(i), "BIGINT") => Value::BigInt(i),
        (ValueRef::Integer(i), "DOUBLE") => Value::Double(i as f64),
        (ValueRef::Integer(i), _) => Value::Text(i.to_string()),
        (ValueRef::Real(f), "DOUBLE") => Value::Double(f),
        (ValueRef::Real(f), _) => Value::Text(f.to_string()),
        (ValueRef::Text(t), _) => Value::Text(String::from_utf8_lossy(t).into_owned()),
        (ValueRef::Blob(b), "BLOB") => Value::Blob(b.to_vec()),
        (ValueRef::Blob(b), _) => Value::Text(format!("<{} bytes>", b.len())),
    }
}

/// Copy `table` into the DuckDB table `SCHEMA.target`, replacing it.
pub(crate) fn import(
    duck: &Connection,
    path: &Path,
    table: &str,
    target: &str,
    limits: &Limits,
) -> Result<()> {
    let started = Instant::now();
    let conn = open(path)?;
    let rows = count(&conn, table)?;
    if rows > MAX_ROWS {
        return Err(DataError::Invalid(format!(
            "{table} has {rows} rows; Epoch reads SQLite tables of up to {MAX_ROWS}. Export it to Parquet to work with all of it."
        )));
    }
    let mut stmt = conn
        .prepare(&format!("SELECT * FROM {}", ident(table)))
        .map_err(sqlite_error)?;
    let columns: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();
    let types = column_types(&conn, table, &columns)?;
    let definition: Vec<String> = columns
        .iter()
        .zip(&types)
        .map(|(c, t)| format!("{} {t}", ident(c)))
        .collect();
    duck.execute_batch(&format!(
        "CREATE SCHEMA IF NOT EXISTS {SCHEMA};
         CREATE OR REPLACE TABLE {SCHEMA}.{} ({})",
        ident(target),
        definition.join(", ")
    ))?;
    let mut appender = duck.appender_to_db(target, SCHEMA)?;
    let mut cursor = stmt.query([]).map_err(sqlite_error)?;
    let mut n = 0u64;
    while let Some(row) = cursor.next().map_err(sqlite_error)? {
        let mut values = Vec::with_capacity(types.len());
        for (i, t) in types.iter().enumerate() {
            values.push(convert(row.get_ref(i).map_err(sqlite_error)?, t));
        }
        appender.append_row(duckdb::appender_params_from_iter(values))?;
        n += 1;
        if n % 4_096 == 0 && started.elapsed() > limits.timeout {
            return Err(DataError::Timeout(limits.timeout));
        }
    }
    appender.flush()?;
    Ok(())
}
