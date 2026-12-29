//! The Nexis ML (Axon) `train.toml` catalogue.
//!
//! Taken from Nexis: the editable knobs and their labels from
//! `src/modules/ml/lib/hyperparams.ts` (`HP_FIELDS`), the hover text from
//! `glossary.ts`, and the `[data]` keys, `[train] class_weights` and
//! `samples` from `docs/ML_LAB_GUIDE.md` §6–7 (Axon 0.9). Keep it in step
//! with those files. Every key has a default in Axon, so an absent key is
//! fine; the form offers to add it.

use super::{FieldInput, FormField, FormSchema, FormSection, SchemaSource};

fn field(
    section: &str,
    key: &str,
    label: &str,
    input: FieldInput,
    default: Option<&str>,
    help: &str,
) -> FormField {
    FormField {
        section: section.into(),
        key: key.into(),
        label: label.into(),
        help: Some(help.into()),
        input,
        default: default.map(str::to_owned),
    }
}

fn int(min: i64) -> FieldInput {
    FieldInput::Integer {
        min: Some(min),
        max: None,
    }
}

fn float(min: f64, max: Option<f64>) -> FieldInput {
    FieldInput::Float {
        min: Some(min),
        max,
    }
}

fn choice(options: &[&str]) -> FieldInput {
    FieldInput::Enum {
        options: options.iter().map(|o| (*o).to_owned()).collect(),
    }
}

/// The form for a Nexis ML / Axon `train.toml`.
pub fn nexis_ml_train_schema() -> FormSchema {
    let data = vec![
        field("data", "path", "Data", FieldInput::String, None,
            "Where the training data is, relative to train.toml: a CSV with a header row (tabular), or a folder of <class>/ subfolders of images. With no path, tabular projects train on synthetic data."),
        field("data", "target", "Column to predict", FieldInput::String, None,
            "The CSV column the model learns to predict. Rows with no value in it are skipped."),
        field("data", "task", "Predict", choice(&["auto", "classification", "regression"]), Some("auto"),
            "A category (classification) or a number (regression). \"auto\" predicts a category when the column holds text or a handful (≤ 20) of whole numbers like class ids, and a number for anything else numeric. Choose explicitly when that guess is wrong, e.g. a 1–5 rating you want treated as a quantity."),
        field("data", "categorical", "Category columns", FieldInput::StringList, None,
            "Numeric-looking columns that are really categories (a zip code, a store id). Text columns with up to 50 different values become categories on their own."),
        field("data", "ignore", "Leave out", FieldInput::StringList, None,
            "Columns the model should not learn from, such as ids. Text columns with more than 50 different values are left out on their own."),
    ];
    let train = vec![
        field("train", "epochs", "Passes (epochs)", int(1), None,
            "How many times training works through the whole dataset. More passes give the model more chances to learn, but past a point it starts memorizing the training data instead of learning patterns (watch validation loss rise while training loss keeps falling)."),
        field("train", "steps_per_epoch", "Steps per pass", int(1), None,
            "How many batches make up one pass. Usually derived from dataset size ÷ batch size; setting it explicitly caps how much of the data each pass sees — useful to shorten passes on big datasets."),
        field("train", "batch_size", "Batch size", int(1), None,
            "How many examples the model looks at before each weight update. Bigger batches are steadier and use the GPU better but need more memory and can generalize slightly worse; smaller batches are noisier but sometimes find better solutions."),
        field("train", "lr", "Learning rate", float(0.0, None), None,
            "How big each weight update is. Too high and the loss jumps around or explodes; too low and training crawls. If loss plateaus early, try lowering it; typical values are 0.01–0.0001."),
        field("train", "val_split", "Validation split", float(0.0, Some(1.0)), None,
            "The fraction of data held back from training and used only to measure how the model does on examples it has never seen. 0.2 means 20% is reserved. Validation metrics are the honest score — training metrics always look better."),
        field("train", "seed", "Seed", int(0), None,
            "The starting point for all the random choices in training (weight init, data shuffling). The same seed on the same data gives a reproducible run — change it to check whether a result was luck."),
        field("train", "device", "Device", choice(&["auto", "cpu", "gpu"]), Some("auto"),
            "Where the math runs. \"auto\" and \"cpu\" use the CPU, which is faster for the model sizes Axon builds; \"gpu\" uses wgpu (Vulkan/DX12/Metal) and falls back to the CPU, with a warning, when no adapter is usable."),
        field("train", "class_weights", "Uneven classes", choice(&["auto", "balanced", "none"]), Some("auto"),
            "Classification only. When one class is much more common than another, weighting the rarer classes up keeps a 6%-positive column from being learned as \"never positive\". \"auto\" balances when classes are 3:1 or worse; \"balanced\" always does; \"none\" never does."),
        field("train", "samples", "Synthetic rows", int(1), None,
            "Rows of synthetic data to generate when there is no [data] path."),
    ];
    let model = vec![
        field("model", "hidden", "Hidden layers", FieldInput::IntegerList { min: Some(1) }, None,
            "The sizes of the network's middle layers, e.g. \"64, 32\" for two layers. More/wider layers can capture more complex patterns but train slower and overfit small datasets faster. For tabular data, start small. An empty list is a bare linear model; in image projects it is one dense width."),
        field("model", "conv1", "Conv filters (1st)", int(1), None,
            "How many filters the first convolution layer learns. These see raw pixels, so they pick up edges, colors and fine texture. 8–16 is plenty for simple images; more helps with subtle textures."),
        field("model", "conv2", "Conv filters (2nd)", int(1), None,
            "How many filters the second convolution layer learns. It combines the first layer's edges into shapes and parts, so it is usually about twice the first layer's count."),
        field("model", "context", "Context (chars)", int(1), None,
            "How many characters the text model can look back on when predicting the next one. Longer context lets it keep track of more structure, but costs memory and compute quadratically."),
        field("model", "embed", "Model width", int(1), None,
            "The size of the internal vector each token/character is represented by. Wider models have more capacity but need more data and time to train well."),
        field("model", "heads", "Attention heads", int(1), None,
            "How many separate attention patterns each transformer layer learns in parallel. Must divide the model width evenly. More heads let the model track more relationships at once."),
        field("model", "layers", "Layers", int(1), None,
            "How many transformer blocks are stacked. Deeper models can learn more abstract patterns; on tiny datasets, extra depth mostly buys slower training and overfitting."),
    ];
    let sample = vec![
        field("sample", "temperature", "Sampling temp", float(0.0, None), None,
            "How adventurous sampling is when generating. Low (~0.3) keeps to the most likely next characters — safe and repetitive. High (~1.2) takes risks — creative but error-prone. 0.8 is a good default."),
        field("sample", "length", "Sample length", int(1), None,
            "How many characters each generated preview contains. Longer samples show more of what the model has learned but take longer to produce each pass."),
    ];
    let section = |key: &str, title: &str, description: Option<&str>, fields| FormSection {
        key: key.into(),
        title: title.into(),
        description: description.map(str::to_owned),
        fields,
    };
    FormSchema {
        title: "Nexis ML training".into(),
        description: Some(
            "Keys Axon reads from train.toml. Every key has a default, so absent ones are optional."
                .into(),
        ),
        source: SchemaSource::Builtin {
            id: "nexis-ml-train".into(),
        },
        sections: vec![
            section("data", "Training data", Some("Tabular and image projects."), data),
            section("train", "Training", None, train),
            section("model", "Model", Some("Only the keys your template uses matter: hidden for tabular, conv1/conv2/hidden for images, context/embed/heads/layers for text."), model),
            section("sample", "Sampling", Some("Text generation only."), sample),
        ],
        skipped: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn covers_every_nexis_knob_once() {
        let s = nexis_ml_train_schema();
        let ids: Vec<String> = s.fields().map(|f| f.id()).collect();
        // HP_FIELDS in Nexis's hyperparams.ts, plus the Axon 0.9 keys.
        for id in [
            "train.epochs",
            "train.steps_per_epoch",
            "train.batch_size",
            "train.lr",
            "train.val_split",
            "train.seed",
            "train.device",
            "model.conv1",
            "model.conv2",
            "model.hidden",
            "model.context",
            "model.embed",
            "model.heads",
            "model.layers",
            "sample.temperature",
            "sample.length",
            "data.task",
            "train.class_weights",
        ] {
            assert!(ids.iter().any(|i| i == id), "missing {id}");
        }
        let unique: std::collections::HashSet<_> = ids.iter().collect();
        assert_eq!(unique.len(), ids.len());
        assert!(
            s.fields().all(|f| f.help.is_some()),
            "every knob explains itself"
        );
    }
}
