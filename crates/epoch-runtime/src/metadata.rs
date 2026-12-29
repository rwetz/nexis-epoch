// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! What a job ran with, recorded when the user starts it: the interpreter's
//! version and packages, and the project's git commit.
//!
//! Python packages are read from their `*.dist-info` folders; no interpreter
//! is started. Git is asked, with hooks that could run project code off.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

const GIT_TIMEOUT: Duration = Duration::from_secs(4);
const MAX_PACKAGES: usize = 2_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Package {
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitState {
    pub commit: String,
    /// `None` on a detached head.
    pub branch: Option<String>,
    /// Files changed, added or untracked; `None` if git took too long.
    pub changed_files: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    pub program: String,
    pub python_version: Option<String>,
    pub packages: Vec<Package>,
    pub git: Option<GitState>,
}

/// Look at `program` and the project. Reads files, and asks git.
pub fn capture(program: &Path, project: &Path) -> Environment {
    let venv = program
        .ancestors()
        .skip(1)
        .take(3)
        .find(|d| d.join("pyvenv.cfg").is_file());
    Environment {
        program: program.display().to_string(),
        python_version: venv.and_then(venv_version),
        packages: site_packages(venv, program)
            .map(|d| packages(&d))
            .unwrap_or_default(),
        git: git_state(project),
    }
}

fn venv_version(venv: &Path) -> Option<String> {
    std::fs::read_to_string(venv.join("pyvenv.cfg"))
        .ok()?
        .lines()
        .find_map(|line| {
            let (key, value) = line.split_once('=')?;
            matches!(key.trim(), "version" | "version_info").then(|| value.trim().to_string())
        })
}

fn site_packages(venv: Option<&Path>, program: &Path) -> Option<PathBuf> {
    let base = match venv {
        Some(v) => v.to_path_buf(),
        // `C:\Python312\python.exe`, or `…\Scripts\axon.exe` beside it.
        None => program
            .ancestors()
            .skip(1)
            .take(2)
            .find(|d| d.join("Lib/site-packages").is_dir())?
            .to_path_buf(),
    };
    let windows = base.join("Lib/site-packages");
    if windows.is_dir() {
        return Some(windows);
    }
    std::fs::read_dir(base.join("lib"))
        .ok()?
        .flatten()
        .map(|e| e.path().join("site-packages"))
        .find(|p| p.is_dir())
}

fn packages(dir: &Path) -> Vec<Package> {
    let mut found: Vec<Package> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let (name, version) = name.strip_suffix(".dist-info")?.rsplit_once('-')?;
            Some(Package {
                name: name.replace('_', "-"),
                version: version.to_string(),
            })
        })
        .take(MAX_PACKAGES)
        .collect();
    found.sort_by_key(|p| p.name.to_ascii_lowercase());
    found
}

fn git(project: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(project)
        // An fsmonitor hook is a program the repository can name.
        .args(["-c", "core.fsmonitor=false", "--no-optional-locks"])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut out = Vec::new();
        let _ = stdout.read_to_end(&mut out);
        out
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() < GIT_TIMEOUT => {
                std::thread::sleep(Duration::from_millis(5))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    let out = reader.join().ok()?;
    status
        .success()
        .then(|| String::from_utf8_lossy(&out).into_owned())
}

fn git_state(project: &Path) -> Option<GitState> {
    let commit = git(project, &["rev-parse", "HEAD"])?.trim().to_string();
    Some(GitState {
        commit,
        branch: git(project, &["symbolic-ref", "--short", "-q", "HEAD"])
            .map(|b| b.trim().to_string()),
        changed_files: git(project, &["status", "--porcelain", "--", "."])
            .map(|s| s.lines().count()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_environment_without_running_it() {
        let dir = tempfile::tempdir().unwrap();
        let venv = dir.path().join(".venv");
        let site = venv.join("Lib/site-packages");
        for d in [
            "torch-2.9.0.dist-info",
            "scikit_learn-1.7.1.dist-info",
            "torch",
        ] {
            std::fs::create_dir_all(site.join(d)).unwrap();
        }
        std::fs::create_dir_all(venv.join("Scripts")).unwrap();
        std::fs::write(venv.join("pyvenv.cfg"), "home = x\nversion = 3.12.4\n").unwrap();
        // Not a real program: running it would fail.
        let program = venv.join("Scripts/python.exe");
        std::fs::write(&program, "").unwrap();

        let env = capture(&program, dir.path());
        assert_eq!(env.python_version.as_deref(), Some("3.12.4"));
        let names: Vec<_> = env
            .packages
            .iter()
            .map(|p| format!("{} {}", p.name, p.version))
            .collect();
        assert_eq!(names, ["scikit-learn 1.7.1", "torch 2.9.0"]);
    }
}
