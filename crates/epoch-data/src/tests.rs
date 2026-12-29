use super::*;

fn no_cancel(_: CancelHandle) {}

/// A project with a CSV and a Parquet file of the same rows, plus a file
/// outside the project that queries must not be able to read.
fn fixture() -> (tempfile::TempDir, tempfile::TempDir, DataEngine) {
    let dir = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    std::fs::create_dir(dir.path().join("data")).unwrap();
    let mut csv = String::from("id,name,score,joined\n");
    for i in 0..250 {
        csv.push_str(&format!(
            "{i},player {i},{},2024-01-{:02}\n",
            (i * 7) % 100,
            i % 28 + 1
        ));
    }
    csv.push_str("250,,,2024-02-01\n");
    std::fs::write(dir.path().join("data/players.csv"), &csv).unwrap();
    std::fs::write(outside.path().join("secret.csv"), "token\nhunter2\n").unwrap();

    // Write the Parquet copy with an unrestricted connection, as a user's
    // own pipeline would have.
    let writer = Connection::open_in_memory().unwrap();
    let csv_path = dir.path().join("data/players.csv").display().to_string();
    let pq_path = dir
        .path()
        .join("data/players.parquet")
        .display()
        .to_string();
    writer
        .execute_batch(&format!(
            "COPY (SELECT * FROM read_csv({})) TO {} (FORMAT parquet)",
            literal(&csv_path),
            literal(&pq_path)
        ))
        .unwrap();

    let root = ProjectRoot::open(dir.path()).unwrap();
    let engine = DataEngine::open(
        &root,
        Limits {
            timeout: Duration::from_secs(20),
            ..Limits::default()
        },
    )
    .unwrap();
    (dir, outside, engine)
}

#[test]
fn describes_csv_and_parquet() {
    let (_d, _o, engine) = fixture();
    for file in ["data/players.csv", "data/players.parquet"] {
        let info = engine.describe(file, no_cancel).unwrap();
        assert_eq!(info.row_count, 251, "{file}");
        let names: Vec<_> = info.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["id", "name", "score", "joined"], "{file}");
        assert_eq!(info.columns[3].data_type, "DATE", "{file}");
    }
}

#[test]
fn pages_sort_and_filter_with_bound_values() {
    let (_d, _o, engine) = fixture();
    let req = PageRequest {
        offset: 0,
        limit: 5,
        sort: vec![Sort {
            column: "score".into(),
            desc: true,
        }],
        filters: vec![Filter {
            column: "score".into(),
            op: FilterOp::Ge,
            value: Some("90".into()),
        }],
        with_total: true,
    };
    let page = engine.page("data/players.csv", &req, no_cancel).unwrap();
    assert_eq!(page.rows.len(), 5);
    assert_eq!(page.rows[0][2], serde_json::json!(99));
    let joined = page.rows[0][3].as_str().unwrap();
    assert!(
        joined.starts_with("2024-01-") && joined.len() == 10,
        "{joined}"
    );
    assert!(page.total.unwrap() > 5);

    let contains = PageRequest {
        offset: 0,
        limit: 50,
        sort: vec![],
        // A quote in the value must be data, not SQL.
        filters: vec![Filter {
            column: "name".into(),
            op: FilterOp::Contains,
            value: Some("ER 24'".into()),
        }],
        with_total: true,
    };
    assert_eq!(
        engine
            .page("data/players.csv", &contains, no_cancel)
            .unwrap()
            .total,
        Some(0)
    );
    let nulls = PageRequest {
        offset: 0,
        limit: 50,
        sort: vec![],
        filters: vec![Filter {
            column: "score".into(),
            op: FilterOp::IsNull,
            value: None,
        }],
        with_total: true,
    };
    assert_eq!(
        engine
            .page("data/players.csv", &nulls, no_cancel)
            .unwrap()
            .total,
        Some(1)
    );
}

#[test]
fn rejects_unknown_columns() {
    let (_d, _o, engine) = fixture();
    let req = PageRequest {
        offset: 0,
        limit: 5,
        sort: vec![Sort {
            column: "score\"; DROP TABLE x; --".into(),
            desc: false,
        }],
        filters: vec![],
        with_total: false,
    };
    assert!(matches!(
        engine.page("data/players.csv", &req, no_cancel),
        Err(DataError::Invalid(_))
    ));
}

#[test]
fn summarizes_columns() {
    let (_d, _o, engine) = fixture();
    let stats = engine.stats("data/players.parquet", no_cancel).unwrap();
    assert_eq!(stats.rows.len(), 4);
    assert_eq!(stats.columns[0].name, "column_name");
}

#[test]
fn sql_reads_project_datasets_through_views() {
    let (dir, _o, engine) = fixture();
    let name = engine
        .register_view("data/players.parquet", "players")
        .unwrap();
    assert_eq!(name, "players");
    let result = engine
        .run_sql("SELECT count(*) AS n FROM players", 100, no_cancel)
        .unwrap();
    assert_eq!(result.rows[0][0], serde_json::json!(251));
    assert_eq!(result.columns[0].data_type, "BIGINT");
    // Absolute paths inside the project work too.
    let abs = dir.path().join("data/players.csv").display().to_string();
    let result = engine
        .run_sql(
            &format!("SELECT count(*) FROM {}", literal(&abs)),
            10,
            no_cancel,
        )
        .unwrap();
    assert_eq!(result.rows[0][0], serde_json::json!(251));
    assert_eq!(
        engine
            .register_view("data/players.csv", "2024 players!")
            .unwrap(),
        "t_2024_players_"
    );
}

#[test]
fn sql_caps_rows() {
    let (_d, _o, engine) = fixture();
    let result = engine
        .run_sql("SELECT * FROM range(1000)", 10, no_cancel)
        .unwrap();
    assert_eq!(result.rows.len(), 10);
    assert!(result.truncated);
}

#[test]
fn sandbox_blocks_files_outside_the_project() {
    let (_d, outside, engine) = fixture();
    let secret = outside.path().join("secret.csv").display().to_string();
    let err = engine.run_sql(
        &format!("SELECT * FROM read_csv({})", literal(&secret)),
        10,
        no_cancel,
    );
    assert!(err.is_err(), "read outside the project: {err:?}");
    let err = engine.run_sql(
        &format!("SELECT * FROM {}", literal(&secret)),
        10,
        no_cancel,
    );
    assert!(err.is_err());
}

#[test]
fn sandbox_cannot_be_switched_off() {
    let (_d, _o, engine) = fixture();
    // Refused by the editor's statement check…
    assert!(engine
        .run_sql("SET enable_external_access = true", 10, no_cancel)
        .is_err());
    // …and by DuckDB itself, which has the configuration locked.
    let conn = engine.connection().unwrap();
    assert!(conn
        .execute_batch("SET enable_external_access = true")
        .is_err());
    assert!(conn
        .execute_batch("SET lock_configuration = false")
        .is_err());
}

#[test]
fn editor_refuses_writes_and_multiple_statements() {
    let (dir, _o, engine) = fixture();
    let target = dir.path().join("data/out.csv").display().to_string();
    for sql in [
        format!("COPY (SELECT 1) TO {}", literal(&target)),
        "/* hi */ -- there\n  copy (select 1) to 'x.csv'".to_string(),
        "ATTACH 'other.db'".to_string(),
        "INSTALL httpfs".to_string(),
        "EXPLAIN ANALYZE SELECT 1".to_string(),
        "SELECT 1; SELECT 2".to_string(),
        format!("SELECT 1; COPY (SELECT 1) TO {}", literal(&target)),
    ] {
        assert!(engine.run_sql(&sql, 10, no_cancel).is_err(), "{sql}");
    }
    assert!(!dir.path().join("data/out.csv").exists());
    // Semicolons inside strings, identifiers and comments are fine, as is
    // a trailing one.
    for sql in [
        "SELECT 'a;b' AS s",
        "SELECT 1 AS \"x;y\" -- ;
",
        "SELECT 1; /* ; */",
        "SELECT 'it''s;' AS s;",
    ] {
        assert!(engine.run_sql(sql, 10, no_cancel).is_ok(), "{sql}");
    }
    // Session tables live in memory and persist across queries.
    engine
        .run_sql("CREATE TABLE t AS SELECT 42 AS x", 10, no_cancel)
        .unwrap();
    let r = engine.run_sql("SELECT x FROM t", 10, no_cancel).unwrap();
    assert_eq!(r.rows[0][0], serde_json::json!(42));
}

#[test]
fn queries_time_out() {
    let (_d, _o, mut engine) = fixture();
    engine.limits.timeout = Duration::from_millis(200);
    let slow = "SELECT count(*) FROM range(10000000000) a";
    let started = Instant::now();
    let err = engine.run_sql(slow, 10, no_cancel);
    assert!(matches!(err, Err(DataError::Timeout(_))), "{err:?}");
    assert!(started.elapsed() < Duration::from_secs(10));
}

#[test]
fn queries_can_be_cancelled_from_another_thread() {
    let (_d, _o, engine) = fixture();
    let (tx, rx) = mpsc::channel();
    let canceller = std::thread::spawn(move || {
        let handle: CancelHandle = rx.recv().unwrap();
        std::thread::sleep(Duration::from_millis(150));
        handle.cancel();
    });
    let err = engine.run_sql("SELECT count(*) FROM range(10000000000) a", 10, |h| {
        tx.send(h).unwrap()
    });
    canceller.join().unwrap();
    assert!(matches!(err, Err(DataError::Cancelled)), "{err:?}");
}

#[test]
fn counts_statements_like_a_tokenizer() {
    assert_eq!(count_statements("SELECT 1"), 1);
    assert_eq!(count_statements("SELECT 1;"), 1);
    assert_eq!(count_statements("SELECT 1; SELECT 2"), 2);
    assert_eq!(count_statements("SELECT ';' ; "), 1);
    assert_eq!(count_statements("SELECT $$a;b$$, $q$;$q$"), 1);
    assert_eq!(
        count_statements(
            "-- c;
SELECT 1 /* ; */"
        ),
        1
    );
    assert_eq!(count_statements(";;"), 0);
}

#[test]
fn engine_can_be_shared_across_threads() {
    fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<DataEngine>();
}

#[test]
fn reads_json_lines() {
    let (dir, _o, engine) = fixture();
    std::fs::write(
        dir.path().join("data/events.jsonl"),
        "{\"step\":1,\"loss\":0.9}\n{\"step\":2,\"loss\":0.5}\n",
    )
    .unwrap();
    let info = engine.describe("data/events.jsonl", no_cancel).unwrap();
    assert_eq!(info.row_count, 2);
    assert_eq!(info.columns.len(), 2);
}

#[test]
fn reads_sqlite_tables_and_notices_changes() {
    let (dir, _o, engine) = fixture();
    let file = dir.path().join("data/shop.db");
    let db = rusqlite::Connection::open(&file).unwrap();
    db.execute_batch(
        "CREATE TABLE items (id INTEGER, price, label TEXT, \"odd name\" INTEGER);
         INSERT INTO items VALUES (1, 2, 'a', NULL), (2, 3.5, 'it''s', 7), (3, NULL, NULL, 8);",
    )
    .unwrap();
    assert_eq!(engine.sqlite_tables("data/shop.db").unwrap()[0].rows, 3);
    assert!(engine.describe("data/shop.db", no_cancel).is_err());

    let info = engine.describe("data/shop.db::items", no_cancel).unwrap();
    let types: Vec<_> = info.columns.iter().map(|c| c.data_type.as_str()).collect();
    // `price` has no declared type and holds 2 and 3.5.
    assert_eq!(types, ["BIGINT", "DOUBLE", "VARCHAR", "BIGINT"]);
    assert_eq!(info.row_count, 3);

    db.execute_batch("INSERT INTO items SELECT id + 3, price, label, 1 FROM items; VACUUM;")
        .unwrap();
    // A same-size rewrite within the clock's resolution would be missed.
    std::fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(std::time::SystemTime::now() + Duration::from_secs(5))
        .unwrap();
    let info = engine.describe("data/shop.db::items", no_cancel).unwrap();
    assert_eq!(info.row_count, 6);
    assert!(engine.describe("data/shop.db::missing", no_cancel).is_err());
}

#[test]
fn profiles_distributions_and_correlation() {
    let (dir, _o, engine) = fixture();
    let p = engine.profile("data/players.csv", no_cancel).unwrap();
    assert_eq!((p.row_count, p.profiled_rows), (251, 251));
    let score = p.columns.iter().find(|c| c.name == "score").unwrap();
    assert_eq!(score.nulls, 1);
    let Shape::Numeric { bins, .. } = &score.shape else {
        panic!("{score:?}")
    };
    assert_eq!(bins.iter().map(|b| b.count).sum::<u64>(), 250);
    assert!(matches!(p.columns[3].shape, Shape::Time { .. }));

    // y rises with x, z falls with it, k never varies; and infinities and
    // empty columns must not break any of it.
    std::fs::write(
        dir.path().join("xy.csv"),
        "x,y,z,k,e\n1,2,-1,5,\n2,4,-2,5,\n3,6,-3,5,\n4,inf,-4,5,\n",
    )
    .unwrap();
    let p = engine.profile("xy.csv", no_cancel).unwrap();
    let c = p.correlation.unwrap();
    let at = |a: &str, b: &str| {
        let i = |n: &str| c.columns.iter().position(|x| x == n).unwrap();
        c.values[i(a)][i(b)]
    };
    assert!((at("x", "y").unwrap() - 1.0).abs() < 1e-9);
    assert!((at("x", "z").unwrap() + 1.0).abs() < 1e-9);
    assert_eq!(at("x", "k"), None);
    assert_eq!(p.columns[4].shape, Shape::None);
}

fn pipeline(steps: serde_json::Value) -> Pipeline {
    serde_json::from_value(serde_json::json!({ "source": "data/players.csv", "steps": steps }))
        .unwrap()
}

#[test]
fn a_pipeline_previews_and_exports_a_new_file() {
    let (dir, _o, engine) = fixture();
    let p = pipeline(serde_json::json!([
        { "kind": "fill", "column": "score", "with": "median" },
        { "kind": "drop_missing", "columns": ["name"] },
        { "kind": "derive", "name": "half", "expression": "score / 2 -- a comment" },
        { "kind": "scale", "columns": ["half"], "method": "min_max" },
        { "kind": "rename", "from": "half", "to": "scaled" },
        { "kind": "drop", "columns": ["joined"] },
        { "kind": "split", "name": "split", "val_percent": 20, "test_percent": 10, "seed": 7 },
        { "kind": "sort", "column": "id", "desc": true }
    ]));
    let preview = engine.pipeline_preview(&p, 10, no_cancel).unwrap();
    let rows: Vec<_> = preview.stages.iter().map(|s| s.rows).collect();
    assert_eq!(rows, [251, 251, 250, 250, 250, 250, 250, 250, 250]);
    let names: Vec<_> = preview.columns.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(names, ["id", "name", "score", "scaled", "split"]);
    assert_eq!(preview.rows[0][0], 249);

    for target in ["out/clean.parquet", "out/clean.csv", "out/clean.jsonl"] {
        assert_eq!(
            engine.pipeline_export(&p, target, no_cancel).unwrap().rows,
            250
        );
        assert_eq!(
            engine.describe(target, no_cancel).unwrap().row_count,
            250,
            "{target}"
        );
    }
    let shares = engine
        .run_sql(
            &format!(
                "SELECT split, count(*) FROM read_parquet({}) GROUP BY split ORDER BY split",
                literal(
                    &engine
                        .root()
                        .join("out/clean.parquet")
                        .display()
                        .to_string()
                )
            ),
            10,
            no_cancel,
        )
        .unwrap();
    assert_eq!(
        serde_json::json!(shares.rows),
        serde_json::json!([["test", 25], ["train", 175], ["val", 50]])
    );

    // Never over an existing file, and a failed export leaves nothing.
    let before = std::fs::read(dir.path().join("data/players.csv")).unwrap();
    assert!(engine
        .pipeline_export(&p, "data/players.csv", no_cancel)
        .is_err());
    assert_eq!(
        std::fs::read(dir.path().join("data/players.csv")).unwrap(),
        before
    );
    let bad = pipeline(serde_json::json!([{ "kind": "filter", "expression": "nope > 1" }]));
    assert!(engine
        .pipeline_export(&bad, "out/bad.csv", no_cancel)
        .is_err());
    assert_eq!(
        std::fs::read_dir(dir.path().join("out")).unwrap().count(),
        3
    );
}

#[test]
fn pipeline_errors_name_the_step_and_expressions_cannot_escape() {
    let (dir, _o, engine) = fixture();
    let stolen = dir.path().join("stolen.csv");
    for (steps, step) in [
        (
            serde_json::json!([{ "kind": "distinct" }, { "kind": "sort", "column": "gone", "desc": false }]),
            "Step 2",
        ),
        (
            serde_json::json!([{ "kind": "filter", "expression": format!("true); COPY (SELECT 1) TO '{}'; SELECT (1", stolen.display()) }]),
            "Step 1",
        ),
    ] {
        let e = engine
            .pipeline_preview(&pipeline(steps), 10, no_cancel)
            .unwrap_err();
        assert!(e.to_string().starts_with(step), "{e}");
    }
    assert!(!stolen.exists());
}
