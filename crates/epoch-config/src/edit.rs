//! Format-preserving edits.
//!
//! `toml_edit` keeps each value's surrounding whitespace and comments
//! ("decor") and re-emits untouched parts of the document as they were
//! written. Replacing a scalar here keeps its decor too, so `lr = 0.2  # fast`
//! becomes `lr = 0.1  # fast`. What is *not* guaranteed: the replaced value's
//! own spelling (`1_000` becomes `1000`, `'single'` quotes become `"double"`).

use toml_edit::{DocumentMut, Item, Value};

use crate::document::{scalar_of, PathSeg, ScalarValue};

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum EditError {
    #[error("the document has syntax errors; fix them before editing values")]
    Parse,
    #[error("no value at {0}")]
    NotFound(String),
    #[error("{0} is not a single value")]
    NotScalar(String),
    #[error("{path} holds {found}; refusing to replace it with {wanted}")]
    TypeMismatch {
        path: String,
        found: &'static str,
        wanted: &'static str,
    },
}

fn describe(path: &[PathSeg]) -> String {
    let mut out = String::new();
    for seg in path {
        match seg {
            PathSeg::Key(k) if out.is_empty() => out.push_str(k),
            PathSeg::Key(k) => {
                out.push('.');
                out.push_str(k);
            }
            PathSeg::Index(i) => out.push_str(&format!("[{i}]")),
        }
    }
    out
}

fn type_name(v: &ScalarValue) -> &'static str {
    match v {
        ScalarValue::String(_) => "a string",
        ScalarValue::Integer(_) => "an integer",
        ScalarValue::Float(_) => "a float",
        ScalarValue::Boolean(_) => "a boolean",
        ScalarValue::Datetime(_) => "a datetime",
    }
}

/// Replace the scalar at `path` and return the new document text.
///
/// The new value must have the same type as the old one, except that an
/// integer may become a float (`lr = 1` → `lr = 0.5`). A datetime must be a
/// valid TOML datetime.
pub fn set_value(text: &str, path: &[PathSeg], value: &ScalarValue) -> Result<String, EditError> {
    let mut doc: DocumentMut = text.parse().map_err(|_| EditError::Parse)?;
    let where_ = describe(path);
    let mut item: &mut Item = doc.as_item_mut();
    for seg in path {
        let next = match seg {
            PathSeg::Key(k) => item.get_mut(k.as_str()),
            PathSeg::Index(i) => item.get_mut(*i),
        };
        // A missing key comes back as `Some(Item::None)`, not `None`.
        item = next
            .filter(|i| !i.is_none())
            .ok_or_else(|| EditError::NotFound(where_.clone()))?;
    }
    let target = item
        .as_value_mut()
        .ok_or_else(|| EditError::NotScalar(where_.clone()))?;
    let current = scalar_of(target).ok_or_else(|| EditError::NotScalar(where_.clone()))?;
    let compatible = std::mem::discriminant(&current) == std::mem::discriminant(value)
        || matches!(
            (&current, value),
            (ScalarValue::Integer(_), ScalarValue::Float(_))
        );
    if !compatible {
        return Err(EditError::TypeMismatch {
            path: where_,
            found: type_name(&current),
            wanted: type_name(value),
        });
    }
    let mut replacement = match value {
        ScalarValue::String(s) => Value::from(s.as_str()),
        ScalarValue::Integer(i) => Value::from(*i),
        ScalarValue::Float(f) => Value::from(*f),
        ScalarValue::Boolean(b) => Value::from(*b),
        ScalarValue::Datetime(d) => Value::from(d.parse::<toml_edit::Datetime>().map_err(
            |_| EditError::TypeMismatch {
                path: where_.clone(),
                found: "a datetime",
                wanted: "an invalid datetime",
            },
        )?),
    };
    *replacement.decor_mut() = target.decor().clone();
    *target = replacement;
    Ok(doc.to_string())
}

/// A value for [`upsert_value`]: one scalar, or a flat array of them.
#[derive(Debug, Clone, PartialEq)]
pub enum NewValue {
    Scalar(ScalarValue),
    Array(Vec<ScalarValue>),
}

fn to_value(value: &ScalarValue, where_: &str) -> Result<Value, EditError> {
    Ok(match value {
        ScalarValue::String(s) => Value::from(s.as_str()),
        ScalarValue::Integer(i) => Value::from(*i),
        ScalarValue::Float(f) => Value::from(*f),
        ScalarValue::Boolean(b) => Value::from(*b),
        ScalarValue::Datetime(d) => Value::from(d.parse::<toml_edit::Datetime>().map_err(
            |_| EditError::TypeMismatch {
                path: where_.to_owned(),
                found: "a datetime",
                wanted: "an invalid datetime",
            },
        )?),
    })
}

fn describe_keys(keys: &[&str]) -> String {
    keys.join(".")
}

/// Walk to the table holding the last key, creating missing `[tables]`
/// when `create` is set.
fn parent_table<'d>(
    doc: &'d mut DocumentMut,
    keys: &[&str],
    create: bool,
) -> Result<&'d mut dyn toml_edit::TableLike, EditError> {
    let where_ = describe_keys(keys);
    let mut table: &mut dyn toml_edit::TableLike = doc.as_table_mut();
    for k in &keys[..keys.len() - 1] {
        if create && table.get(k).is_none_or(Item::is_none) {
            let mut t = toml_edit::Table::new();
            t.set_implicit(false);
            table.insert(k, Item::Table(t));
        }
        table = table
            .get_mut(k)
            .filter(|i| !i.is_none())
            .ok_or_else(|| EditError::NotFound(where_.clone()))?
            .as_table_like_mut()
            .ok_or_else(|| EditError::NotScalar(where_.clone()))?;
    }
    Ok(table)
}

/// Set the value at a key path (`["train", "epochs"]`), adding the key, and
/// its `[table]` if needed, when it is missing. Unlike [`set_value`] this may
/// change the value's type (a form knows what the key should hold): `hidden
/// = 64` may become `hidden = [64, 32]`. An existing value keeps its
/// surrounding comments and whitespace; a new key goes after the table's
/// last key. Refuses to overwrite a table.
pub fn upsert_value(text: &str, keys: &[&str], value: &NewValue) -> Result<String, EditError> {
    if keys.is_empty() {
        return Err(EditError::NotFound(String::new()));
    }
    let mut doc: DocumentMut = text.parse().map_err(|_| EditError::Parse)?;
    let where_ = describe_keys(keys);
    let mut replacement = match value {
        NewValue::Scalar(s) => to_value(s, &where_)?,
        NewValue::Array(items) => {
            let mut array = toml_edit::Array::new();
            for s in items {
                array.push(to_value(s, &where_)?);
            }
            array.fmt();
            Value::Array(array)
        }
    };
    let last = keys[keys.len() - 1];
    let table = parent_table(&mut doc, keys, true)?;
    match table.get_mut(last).filter(|i| !i.is_none()) {
        Some(item) => {
            let current = item
                .as_value_mut()
                .ok_or_else(|| EditError::NotScalar(where_.clone()))?;
            *replacement.decor_mut() = current.decor().clone();
            *current = replacement;
        }
        None => {
            table.insert(last, Item::Value(replacement));
        }
    }
    Ok(doc.to_string())
}

/// Remove the key at a key path. Removing a key that isn't there is not an
/// error (the result is what was asked for). Empty tables are kept.
pub fn remove_value(text: &str, keys: &[&str]) -> Result<String, EditError> {
    if keys.is_empty() {
        return Err(EditError::NotFound(String::new()));
    }
    let mut doc: DocumentMut = text.parse().map_err(|_| EditError::Parse)?;
    let where_ = describe_keys(keys);
    let last = keys[keys.len() - 1];
    match parent_table(&mut doc, keys, false) {
        Ok(table) => {
            if table.get(last).is_some_and(|i| i.is_table_like()) {
                return Err(EditError::NotScalar(where_));
            }
            table.remove(last);
        }
        Err(EditError::NotFound(_)) => return Ok(text.to_owned()),
        Err(e) => return Err(e),
    }
    Ok(doc.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SRC: &str = "# Training knobs\n[train]\nepochs = 30   # passes\nlr = 1\ndevice = \"auto\"  # auto | cpu | gpu\n\n[model]\nhidden = [16, 8]  # widths\n";

    fn key(k: &str) -> PathSeg {
        PathSeg::Key(k.into())
    }

    #[test]
    fn untouched_documents_round_trip_byte_for_byte() {
        let doc: DocumentMut = SRC.parse().unwrap();
        assert_eq!(doc.to_string(), SRC);
    }

    #[test]
    fn replaces_a_value_and_keeps_comments() {
        let out = set_value(
            SRC,
            &[key("train"), key("epochs")],
            &ScalarValue::Integer(50),
        )
        .unwrap();
        assert_eq!(
            out,
            SRC.replace("epochs = 30   # passes", "epochs = 50   # passes")
        );
    }

    #[test]
    fn edits_array_elements_and_widens_integers() {
        let out = set_value(
            SRC,
            &[key("model"), key("hidden"), PathSeg::Index(1)],
            &ScalarValue::Integer(4),
        )
        .unwrap();
        assert!(out.contains("hidden = [16, 4]  # widths"), "{out}");
        let out = set_value(SRC, &[key("train"), key("lr")], &ScalarValue::Float(0.5)).unwrap();
        assert!(out.contains("lr = 0.5\n"), "{out}");
    }

    #[test]
    fn refuses_type_changes_and_missing_paths() {
        let err = set_value(
            SRC,
            &[key("train"), key("device")],
            &ScalarValue::Integer(1),
        );
        assert!(matches!(err, Err(EditError::TypeMismatch { .. })));
        let err = set_value(SRC, &[key("train"), key("nope")], &ScalarValue::Integer(1));
        assert_eq!(err, Err(EditError::NotFound("train.nope".into())));
        let err = set_value(
            SRC,
            &[key("model"), key("hidden")],
            &ScalarValue::Integer(1),
        );
        assert!(matches!(err, Err(EditError::NotScalar(_))));
        assert_eq!(
            set_value("x = ", &[key("x")], &ScalarValue::Integer(1)),
            Err(EditError::Parse)
        );
    }

    #[test]
    fn upsert_replaces_in_place_and_can_change_shape() {
        let out = upsert_value(
            SRC,
            &["model", "hidden"],
            &NewValue::Array(vec![ScalarValue::Integer(64), ScalarValue::Integer(32)]),
        )
        .unwrap();
        assert!(out.contains("hidden = [64, 32]  # widths\n"), "{out}");
        let out = upsert_value(
            SRC,
            &["model", "hidden"],
            &NewValue::Scalar(ScalarValue::Integer(64)),
        )
        .unwrap();
        assert!(out.contains("hidden = 64  # widths\n"), "{out}");
        // Everything else is untouched.
        assert_eq!(
            out.replace("hidden = 64  # widths", "hidden = [16, 8]  # widths"),
            SRC
        );
    }

    #[test]
    fn upsert_adds_missing_keys_and_tables() {
        let out = upsert_value(
            SRC,
            &["train", "seed"],
            &NewValue::Scalar(ScalarValue::Integer(7)),
        )
        .unwrap();
        assert!(
            out.contains("device = \"auto\"  # auto | cpu | gpu\nseed = 7\n"),
            "{out}"
        );
        let out = upsert_value(
            SRC,
            &["data", "task"],
            &NewValue::Scalar(ScalarValue::String("regression".into())),
        )
        .unwrap();
        assert!(out.starts_with(SRC.trim_end_matches('\n')), "{out}");
        assert!(out.ends_with("[data]\ntask = \"regression\"\n"), "{out}");
        assert!(epoch_parse_ok(&out));
        let out = upsert_value(
            SRC,
            &["model", "hidden", "x"],
            &NewValue::Scalar(ScalarValue::Integer(1)),
        );
        assert!(matches!(out, Err(EditError::NotScalar(_))));
        let out = upsert_value(SRC, &["train"], &NewValue::Scalar(ScalarValue::Integer(1)));
        assert!(matches!(out, Err(EditError::NotScalar(_))));
    }

    #[test]
    fn remove_drops_the_key_and_tolerates_absence() {
        let out = remove_value(SRC, &["train", "lr"]).unwrap();
        assert_eq!(out, SRC.replace("lr = 1\n", ""));
        assert_eq!(remove_value(SRC, &["nope", "x"]).unwrap(), SRC);
        assert_eq!(remove_value(SRC, &["train", "nope"]).unwrap(), SRC);
        assert!(matches!(
            remove_value(SRC, &["train"]),
            Err(EditError::NotScalar(_))
        ));
    }

    fn epoch_parse_ok(text: &str) -> bool {
        crate::parse(text).ok
    }
}
