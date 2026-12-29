// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Folders of images or text files as datasets: one folder per class
//! (`flowers/daisy/001.jpg`), or a single folder of samples.
//!
//! Only names, sizes and the samples on screen are read; nothing is decoded.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::fs::FileKind;
use crate::{CoreError, ProjectRoot, Result};

/// Classes listed, and files counted, at most.
const MAX_CLASSES: usize = 1_000;
const MAX_FILES: usize = 200_000;
/// A sample larger than this is listed without its content.
const MAX_IMAGE_BYTES: u64 = 4 * 1024 * 1024;
/// How much of a text sample is shown.
const TEXT_PREVIEW_BYTES: u64 = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Media {
    Image,
    Text,
}

impl Media {
    pub fn of(path: &Path) -> Option<Self> {
        if FileKind::from_path(path) == FileKind::Image {
            return Some(Self::Image);
        }
        path.extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("txt"))
            .then_some(Self::Text)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FolderClass {
    /// The folder's name; "" when the samples sit in the dataset folder.
    pub name: String,
    pub count: usize,
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FolderDataset {
    pub path: String,
    pub media: Media,
    pub classes: Vec<FolderClass>,
    pub total: usize,
    pub bytes: u64,
    /// More files or classes exist than were counted.
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSample {
    pub path: String,
    pub name: String,
    pub size: u64,
    /// An image as a `data:` URL, or null when it is too large or a format
    /// webviews don't draw (TIFF).
    pub image: Option<String>,
    /// The start of a text file.
    pub text: Option<String>,
}

/// The files directly in `dir`, sorted by name.
fn files_in(dir: &Path) -> Vec<(PathBuf, u64)> {
    let mut files: Vec<_> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            meta.is_file().then(|| (e.path(), meta.len()))
        })
        .collect();
    files.sort();
    files
}

fn classes_of(dir: &Path) -> Vec<PathBuf> {
    let mut dirs: Vec<_> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        // `file_type` doesn't follow links, so a class can't lead outside.
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| e.path())
        .collect();
    dirs.sort();
    dirs
}

fn dir_name(dir: &Path) -> String {
    dir.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Count a folder dataset's classes. The media is whichever there is more of.
pub fn inspect(root: &ProjectRoot, rel: &str) -> Result<FolderDataset> {
    let dir = root.resolve(rel)?;
    if !dir.is_dir() {
        return Err(CoreError::NotFound { path: dir });
    }
    let mut truncated = false;
    let mut seen = 0usize;
    let mut found: BTreeMap<(bool, String), [(usize, u64); 2]> = BTreeMap::new();
    let mut add = |name: String, folder: &Path| {
        for (path, size) in files_in(folder) {
            seen += 1;
            if seen > MAX_FILES {
                return true;
            }
            let slot = match Media::of(&path) {
                Some(Media::Image) => 0,
                Some(Media::Text) => 1,
                None => continue,
            };
            let entry = &mut found.entry((!name.is_empty(), name.clone())).or_default()[slot];
            entry.0 += 1;
            entry.1 += size;
        }
        false
    };
    truncated |= add(String::new(), &dir);
    let classes = classes_of(&dir);
    truncated |= classes.len() > MAX_CLASSES;
    for class in classes.iter().take(MAX_CLASSES) {
        truncated |= add(dir_name(class), class);
    }
    let count = |slot: usize| found.values().map(|c| c[slot].0).sum::<usize>();
    let (images, texts) = (count(0), count(1));
    let (media, slot) = if images >= texts {
        (Media::Image, 0)
    } else {
        (Media::Text, 1)
    };
    let classes: Vec<FolderClass> = found
        .into_iter()
        .filter(|(_, c)| c[slot].0 > 0)
        .map(|((_, name), c)| FolderClass {
            name,
            count: c[slot].0,
            bytes: c[slot].1,
        })
        .collect();
    if classes.is_empty() {
        return Err(CoreError::Invalid(format!(
            "{rel} has no images or .txt files"
        )));
    }
    Ok(FolderDataset {
        path: rel.to_string(),
        media,
        total: classes.iter().map(|c| c.count).sum(),
        bytes: classes.iter().map(|c| c.bytes).sum(),
        classes,
        truncated,
    })
}

/// Some of one class's samples, with their content.
pub fn samples(
    root: &ProjectRoot,
    rel: &str,
    class: &str,
    media: Media,
    offset: usize,
    limit: usize,
) -> Result<Vec<FolderSample>> {
    if class.contains(['/', '\\']) {
        return Err(CoreError::InvalidPath(class.into()));
    }
    let dir = root.resolve(&format!("{rel}/{class}"))?;
    Ok(files_in(&dir)
        .into_iter()
        .filter(|(p, _)| Media::of(p) == Some(media))
        .skip(offset)
        .take(limit.min(200))
        .map(|(path, size)| FolderSample {
            path: root.relative(&path).unwrap_or_default(),
            name: dir_name(&path),
            size,
            image: (media == Media::Image)
                .then(|| data_url(&path, size))
                .flatten(),
            text: (media == Media::Text).then(|| text_start(&path)).flatten(),
        })
        .collect())
}

fn data_url(path: &Path, size: u64) -> Option<String> {
    let mime = match path
        .extension()?
        .to_string_lossy()
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => return None,
    };
    if size > MAX_IMAGE_BYTES {
        return None;
    }
    Some(format!(
        "data:{mime};base64,{}",
        base64(&std::fs::read(path).ok()?)
    ))
}

fn text_start(path: &Path) -> Option<String> {
    use std::io::Read;
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .ok()?
        .take(TEXT_PREVIEW_BYTES)
        .read_to_end(&mut bytes)
        .ok()?;
    // A cut in the middle of a character ends the text before it.
    let cut = match std::str::from_utf8(&bytes) {
        Err(e) if e.error_len().is_none() => e.valid_up_to(),
        _ => bytes.len(),
    };
    Some(String::from_utf8_lossy(&bytes[..cut]).into_owned())
}

fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .chain([0u8, 0].iter())
            .take(3)
            .fold(0u32, |n, b| n << 8 | u32::from(*b));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ALPHABET[(n >> (18 - 6 * i)) as usize & 63] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// Folder datasets among the sample folders a project walk met: for each
/// folder, how many samples it holds directly and their size. Two or more
/// sibling folders of the same media are one dataset with those classes; a
/// lone folder needs enough images not to be a README's screenshots.
pub(crate) fn detect(folders: &BTreeMap<(PathBuf, u8), (usize, u64)>) -> Vec<(PathBuf, u64)> {
    const MIN_TEXTS: usize = 5;
    const MIN_LONE_IMAGES: usize = 12;
    let mut by_parent: BTreeMap<(&Path, u8), (usize, u64)> = BTreeMap::new();
    let enough = |media: u8, n: usize| media == 0 || n >= MIN_TEXTS;
    for ((dir, media), (n, bytes)) in folders {
        if let (true, Some(parent)) = (enough(*media, *n), dir.parent()) {
            let e = by_parent.entry((parent, *media)).or_default();
            e.0 += 1;
            e.1 += bytes;
        }
    }
    let mut found: BTreeMap<PathBuf, u64> = BTreeMap::new();
    for ((parent, _), (classes, bytes)) in &by_parent {
        if *classes >= 2 {
            *found.entry(parent.to_path_buf()).or_default() += bytes;
        }
    }
    for ((dir, media), (n, bytes)) in folders {
        let in_dataset = dir.parent().is_some_and(|p| found.contains_key(p));
        if *media == 0 && *n >= MIN_LONE_IMAGES && !in_dataset {
            found.entry(dir.clone()).or_insert(*bytes);
        }
    }
    found.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_classes_and_reads_samples() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        for (class, n) in [("daisy", 3), ("rose", 2)] {
            std::fs::create_dir_all(p.join("flowers").join(class)).unwrap();
            for i in 0..n {
                std::fs::write(p.join(format!("flowers/{class}/{i}.png")), b"Many").unwrap();
            }
        }
        std::fs::write(p.join("flowers/labels.txt"), "x").unwrap();
        let root = ProjectRoot::open(p).unwrap();
        let d = inspect(&root, "flowers").unwrap();
        assert_eq!((d.media, d.total), (Media::Image, 5));
        assert_eq!(d.classes[0].name, "daisy");
        let s = samples(&root, "flowers", "rose", Media::Image, 1, 10).unwrap();
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].path, "flowers/rose/1.png");
        assert_eq!(
            s[0].image.as_deref(),
            Some("data:image/png;base64,TWFueQ==")
        );
        assert!(samples(&root, "flowers", "../..", Media::Image, 0, 1).is_err());
        // Opening the project lists it too.
        let datasets = crate::project::detect(&root).datasets;
        assert_eq!(datasets[0].path, "flowers");
        assert_eq!(datasets[0].kind, FileKind::Directory);
    }
}
