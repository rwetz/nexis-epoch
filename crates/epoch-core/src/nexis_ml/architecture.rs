//! A run's network, as its `config.json` describes it.
//!
//! Nexis ML templates build one of three networks from `[model]`:
//! an MLP from `hidden` (tabular), two conv layers and a dense layer from
//! `conv1`/`conv2`/`hidden` (image), or a character transformer from
//! `context`/`embed`/`heads`/`layers` (textgen). nexis-ml-rs also records
//! `derived` (feature names, classes, task), which gives the input and
//! output widths. Only what the config states is drawn: activations,
//! pooling and normalization aren't recorded, so they aren't claimed.

use serde::Serialize;
use serde_json::Value;

/// Transformer blocks drawn one by one up to this many; more are one row.
const MAX_LISTED_BLOCKS: u64 = 12;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LayerKind {
    Input,
    Dense,
    Conv,
    Embedding,
    Attention,
    Output,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerSpec {
    pub kind: LayerKind,
    pub label: String,
    /// Width (units, filters, features); None when the config doesn't say.
    pub units: Option<u64>,
    pub detail: Option<String>,
    /// This row stands for this many identical layers.
    pub repeat: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Family {
    Mlp,
    Cnn,
    Transformer,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigArchitecture {
    pub family: Family,
    pub layers: Vec<LayerSpec>,
}

fn uint(v: Option<&Value>) -> Option<u64> {
    v.and_then(Value::as_u64)
}

fn layer(kind: LayerKind, label: &str, units: Option<u64>, detail: Option<String>) -> LayerSpec {
    LayerSpec {
        kind,
        label: label.to_owned(),
        units,
        detail,
        repeat: 1,
    }
}

/// `hidden` as widths: a list, or one integer.
fn widths(v: Option<&Value>) -> Option<Vec<u64>> {
    match v? {
        Value::Array(a) => a.iter().map(Value::as_u64).collect(),
        Value::Number(n) => n.as_u64().map(|n| vec![n]),
        _ => None,
    }
}

fn list_preview(names: &[Value]) -> Option<String> {
    let names: Vec<&str> = names.iter().filter_map(Value::as_str).collect();
    if names.is_empty() {
        return None;
    }
    let shown = names.iter().take(4).copied().collect::<Vec<_>>().join(", ");
    Some(if names.len() > 4 {
        format!("{shown}, … ({} more)", names.len() - 4)
    } else {
        shown
    })
}

fn output(derived: Option<&Value>) -> LayerSpec {
    let task = derived.and_then(|d| d.get("task")).and_then(Value::as_str);
    let classes = derived
        .and_then(|d| d.get("classes"))
        .and_then(Value::as_array);
    match (task, classes) {
        (Some("regression"), _) => layer(
            LayerKind::Output,
            "Output",
            Some(1),
            Some("a number".into()),
        ),
        (_, Some(c)) if !c.is_empty() => layer(
            LayerKind::Output,
            "Output",
            Some(c.len() as u64),
            Some(format!("classes: {}", list_preview(c).unwrap_or_default())),
        ),
        _ => layer(LayerKind::Output, "Output", None, None),
    }
}

/// The network a Nexis ML run's `config.json` describes, or None when the
/// config has no `[model]` keys this module knows.
pub fn from_config(config: &Value) -> Option<ConfigArchitecture> {
    let model = config.get("model")?.as_object()?;
    let derived = config.get("derived");

    // Text generation: a character transformer.
    if let (Some(embed), Some(blocks)) = (uint(model.get("embed")), uint(model.get("layers"))) {
        let heads = uint(model.get("heads"));
        let mut layers = vec![
            layer(
                LayerKind::Input,
                "Characters",
                uint(model.get("context")),
                uint(model.get("context")).map(|c| format!("context of {c}")),
            ),
            layer(
                LayerKind::Embedding,
                "Embedding",
                Some(embed),
                Some("token + position".into()),
            ),
        ];
        let block = |i: Option<u64>| {
            let mut l = layer(
                LayerKind::Attention,
                &i.map_or_else(|| "Transformer block".to_owned(), |i| format!("Block {i}")),
                Some(embed),
                heads.map(|h| format!("{h} attention head{}", if h == 1 { "" } else { "s" })),
            );
            if i.is_none() {
                l.repeat = blocks;
            }
            l
        };
        if blocks <= MAX_LISTED_BLOCKS {
            layers.extend((1..=blocks).map(|i| block(Some(i))));
        } else {
            layers.push(block(None));
        }
        layers.push(layer(
            LayerKind::Output,
            "Next character",
            None,
            Some("one score per character".into()),
        ));
        return Some(ConfigArchitecture {
            family: Family::Transformer,
            layers,
        });
    }

    // Images: two conv layers, then a dense layer.
    if model.contains_key("conv1") || model.contains_key("conv2") {
        let mut layers = vec![layer(LayerKind::Input, "Image", None, None)];
        for (i, key) in ["conv1", "conv2"].iter().enumerate() {
            if let Some(n) = uint(model.get(*key)) {
                layers.push(layer(
                    LayerKind::Conv,
                    &format!("Conv {}", i + 1),
                    Some(n),
                    Some(format!("{n} filters")),
                ));
            }
        }
        for w in widths(model.get("hidden")).unwrap_or_default() {
            layers.push(layer(LayerKind::Dense, "Dense", Some(w), None));
        }
        layers.push(output(derived));
        return Some(ConfigArchitecture {
            family: Family::Cnn,
            layers,
        });
    }

    // Tabular: an MLP.
    let hidden = widths(model.get("hidden"))?;
    let features = derived
        .and_then(|d| d.get("features"))
        .and_then(Value::as_array);
    let mut layers = vec![layer(
        LayerKind::Input,
        "Features",
        features.map(|f| f.len() as u64),
        features.and_then(|f| list_preview(f)),
    )];
    layers.extend(
        hidden
            .into_iter()
            .map(|w| layer(LayerKind::Dense, "Dense", Some(w), None)),
    );
    layers.push(output(derived));
    Some(ConfigArchitecture {
        family: Family::Mlp,
        layers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn summary(a: &ConfigArchitecture) -> Vec<(LayerKind, Option<u64>)> {
        a.layers.iter().map(|l| (l.kind, l.units)).collect()
    }

    #[test]
    fn tabular_mlp_from_a_real_nexis_ml_rs_config() {
        // my-first-model/.nexis-ml/runs/2026-09-18-1640-tabular/config.json
        let config = json!({
            "derived": { "classes": ["0", "1"], "features": ["x1", "x2", "noise"], "task": "classification" },
            "engine": "nexis-ml-rs",
            "model": { "hidden": [16] },
            "train": { "batch_size": 16, "epochs": 20 }
        });
        let a = from_config(&config).unwrap();
        assert_eq!(a.family, Family::Mlp);
        assert_eq!(
            summary(&a),
            [
                (LayerKind::Input, Some(3)),
                (LayerKind::Dense, Some(16)),
                (LayerKind::Output, Some(2))
            ]
        );
        assert_eq!(a.layers[0].detail.as_deref(), Some("x1, x2, noise"));
    }

    #[test]
    fn linear_and_regression_models() {
        let a =
            from_config(&json!({ "model": { "hidden": [] }, "derived": { "task": "regression" } }))
                .unwrap();
        assert_eq!(
            summary(&a),
            [(LayerKind::Input, None), (LayerKind::Output, Some(1))]
        );
        let a = from_config(&json!({ "model": { "hidden": 64 } })).unwrap();
        assert_eq!(summary(&a)[1], (LayerKind::Dense, Some(64)));
    }

    #[test]
    fn cnn_and_transformer() {
        let a =
            from_config(&json!({ "model": { "conv1": 16, "conv2": 32, "hidden": 64 } })).unwrap();
        assert_eq!(a.family, Family::Cnn);
        assert_eq!(
            summary(&a),
            [
                (LayerKind::Input, None),
                (LayerKind::Conv, Some(16)),
                (LayerKind::Conv, Some(32)),
                (LayerKind::Dense, Some(64)),
                (LayerKind::Output, None)
            ]
        );
        let a = from_config(
            &json!({ "model": { "context": 128, "embed": 64, "heads": 4, "layers": 2 } }),
        )
        .unwrap();
        assert_eq!(a.family, Family::Transformer);
        assert_eq!(a.layers.len(), 5);
        assert_eq!(a.layers[2].detail.as_deref(), Some("4 attention heads"));
        let a = from_config(&json!({ "model": { "embed": 64, "layers": 96 } })).unwrap();
        assert_eq!(a.layers.len(), 4, "deep stacks collapse into one row");
        assert_eq!(a.layers[2].repeat, 96);
    }

    #[test]
    fn unknown_configs_have_no_architecture() {
        assert!(from_config(&json!({})).is_none());
        assert!(from_config(&json!({ "model": { "kind": "resnet" } })).is_none());
        assert!(from_config(&json!({ "model": { "hidden": ["a"] } })).is_none());
    }
}
