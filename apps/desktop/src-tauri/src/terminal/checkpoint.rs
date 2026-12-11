//! Per-turn worktree snapshots, so an agent's turn can be undone.
//!
//! A checkpoint is a commit object built from a throwaway index: it holds the
//! whole worktree (tracked and untracked, ignored files excluded) and lives only
//! under `refs/mdt/checkpoints/<pane>/<n>`, never on a branch, so it shows up in
//! no log, no status and no push. The real index is never touched.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

/// Checkpoints kept per pane; older ones are deleted as new ones land.
const KEEP: usize = 20;
/// `add -A` of a huge or stuck worktree is abandoned rather than left to hang.
const ADD_TIMEOUT: Duration = Duration::from_secs(5);
const REFS: &str = "refs/mdt/checkpoints";

/// Panes whose worktree `add -A` ran past [`ADD_TIMEOUT`]. They have no undo, and the
/// reason is worth saying: a panel showing "nothing to undo" would be a lie by omission.
/// Remembered until the app quits — a worktree that big stays big.
static TOO_BIG: std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<String>>> =
    std::sync::LazyLock::new(Default::default);

/// Did this pane's last checkpoint attempt give up on indexing the worktree?
pub fn too_big(pane: &str) -> bool {
    TOO_BIG.lock().unwrap().contains(pane)
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Checkpoint {
    /// Full ref name, the handle the UI passes back to restore.
    pub name: String,
    pub commit: String,
    /// Commit time, unix seconds.
    pub at: i64,
}

#[derive(Serialize, Default, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    /// Paths that would be written back, repo-relative.
    pub changed: Vec<String>,
    /// Paths that would be deleted: they exist now and not in the checkpoint.
    pub deleted: Vec<String>,
}

fn git_at(dir: &Path, args: &[&str], index: Option<&Path>, timeout: Option<Duration>) -> Result<String, String> {
    let mut cmd = std::process::Command::new("git");
    cmd.arg("-C")
        .arg(dir)
        .args(["-c", "core.fsmonitor=false"])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    if let Some(i) = index {
        cmd.env("GIT_INDEX_FILE", i);
    }
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(max) = timeout {
        let start = std::time::Instant::now();
        loop {
            match child.try_wait().map_err(|e| e.to_string())? {
                Some(_) => break,
                None if start.elapsed() >= max => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("too large".into());
                }
                None => std::thread::sleep(Duration::from_millis(50)),
            }
        }
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    git_at(dir, args, None, None)
}

fn root(dir: &Path) -> Result<PathBuf, String> {
    Ok(PathBuf::from(git(dir, &["rev-parse", "--show-toplevel"])?))
}

/// Pane ids are app-generated, but they reach a ref name: keep them to what a ref
/// path accepts with no escaping.
fn checked_pane(pane: &str) -> Result<&str, String> {
    let ok = (1..=64).contains(&pane.len())
        && pane.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    ok.then_some(pane).ok_or_else(|| "bad pane".into())
}

/// Only our own refs can be restored from, whatever the UI sends.
fn checked_ref(name: &str) -> Result<&str, String> {
    let rest = name.strip_prefix(&format!("{REFS}/")).ok_or_else(|| "bad ref".to_string())?;
    let ok = !rest.is_empty()
        && rest.len() <= 80
        && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '/');
    ok.then_some(name).ok_or_else(|| "bad ref".into())
}

/// This pane's checkpoints, oldest first. The numeric suffix is zero-padded, so
/// ref order is turn order even when two land in the same second.
pub fn list(dir: &Path, pane: &str) -> Result<Vec<Checkpoint>, String> {
    let root = root(dir)?;
    let prefix = format!("{REFS}/{}/", checked_pane(pane)?);
    let out = git_at(
        &root,
        &["for-each-ref", "--format=%(refname) %(objectname) %(committerdate:unix)", &prefix],
        None,
        None,
    )?;
    let mut items: Vec<Checkpoint> = out
        .lines()
        .filter_map(|l| {
            let mut f = l.split(' ');
            Some(Checkpoint {
                name: f.next()?.to_string(),
                commit: f.next()?.to_string(),
                at: f.next()?.parse().ok()?,
            })
        })
        .collect();
    items.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(items)
}

/// Snapshot the worktree. `Ok(None)`: nothing changed since the last checkpoint.
/// `Err("too large")`: `add -A` ran past its bound and was abandoned.
pub fn take(dir: &Path, pane: &str) -> Result<Option<Checkpoint>, String> {
    let root = root(dir)?;
    let pane = checked_pane(pane)?;
    let old = list(&root, pane)?;

    // One index file per call: two checkpoints at once would fight over its lock.
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let index = std::env::temp_dir().join(format!("mdt-ckpt-{}-{nonce}.index", std::process::id()));
    // `add -A` into a copy of the real index gives a tree that is exactly the worktree,
    // with no bearing on what the user has staged. A copy, not an empty index: its
    // cached stat data lets git hash only the files that changed, not the whole tree.
    let seeded = git(&root, &["rev-parse", "--git-path", "index"])
        .map(|p| root.join(p))
        .and_then(|real| std::fs::copy(real, &index).map_err(|e| e.to_string()))
        .is_ok();
    let mut added = git_at(&root, &["add", "-A"], Some(&index), Some(ADD_TIMEOUT));
    if seeded && added.as_ref().is_err_and(|e| e != "too large") {
        // An index this copy cannot stand alone as (a split index): start from nothing.
        let _ = std::fs::remove_file(&index);
        added = git_at(&root, &["add", "-A"], Some(&index), Some(ADD_TIMEOUT));
    }
    let tree = added.and_then(|_| git_at(&root, &["write-tree"], Some(&index), None));
    let _ = std::fs::remove_file(&index);
    let tree = tree?;

    if let Some(last) = old.last() {
        if git(&root, &["rev-parse", &format!("{}^{{tree}}", last.commit)]).as_deref() == Ok(tree.as_str()) {
            return Ok(None);
        }
    }

    // Parent the checkpoint on HEAD so git keeps its blobs; an unborn branch has none.
    let head = git(&root, &["rev-parse", "--verify", "HEAD"]).ok();
    let mut args: Vec<&str> = vec![
        "-c",
        "user.name=mdt",
        "-c",
        "user.email=mdt@localhost",
        "commit-tree",
        &tree,
        "-m",
        "mdt checkpoint",
    ];
    if let Some(h) = head.as_deref() {
        args.extend(["-p", h]);
    }
    let commit = git_at(&root, &args, None, None)?;

    let n = old
        .last()
        .and_then(|c| c.name.rsplit('/').next()?.parse::<u64>().ok())
        .map_or(1, |n| n + 1);
    let name = format!("{REFS}/{pane}/{n:012}");
    git(&root, &["update-ref", &name, &commit])?;

    for gone in old.iter().rev().skip(KEEP - 1) {
        let _ = git(&root, &["update-ref", "-d", &gone.name]);
    }
    let at = git(&root, &["show", "-s", "--format=%ct", &commit])?.parse().unwrap_or(0);
    Ok(Some(Checkpoint { name, commit, at }))
}

/// What restoring `name` would do. Takes a checkpoint of the current state first,
/// so the comparison is against the whole worktree, untracked files included.
pub fn preview(dir: &Path, pane: &str, name: &str) -> Result<Preview, String> {
    let root = root(dir)?;
    let name = checked_ref(name)?;
    let now = current(&root, pane)?;
    Ok(Preview {
        changed: names(&root, &[name, &now])?,
        deleted: names(&root, &["--diff-filter=A", name, &now])?,
    })
}

/// Put the worktree back to `name`. The checkpoint taken first is what undoes this.
pub fn restore(dir: &Path, pane: &str, name: &str) -> Result<Preview, String> {
    let root = root(dir)?;
    let name = checked_ref(name)?;
    let now = current(&root, pane)?;
    let added = names(&root, &["--diff-filter=A", name, &now])?;
    let changed = names(&root, &[name, &now])?;
    // `restore` writes back everything the checkpoint holds; files born since it are
    // not in it, so they have to go by hand.
    git(&root, &["restore", "--source", name, "--worktree", "--", "."])?;
    for p in &added {
        let _ = std::fs::remove_file(root.join(p));
    }
    Ok(Preview { changed, deleted: added })
}

/// Delete a pane's checkpoints (its tab is gone).
pub fn clear(dir: &Path, pane: &str) -> Result<(), String> {
    let root = root(dir)?;
    for c in list(&root, pane)? {
        let _ = git(&root, &["update-ref", "-d", &c.name]);
    }
    Ok(())
}

/// Commit holding the worktree as it is now: a fresh checkpoint, or the newest one
/// when nothing has changed since it.
fn current(root: &Path, pane: &str) -> Result<String, String> {
    match take(root, pane)? {
        Some(c) => Ok(c.commit),
        None => list(root, pane)?.last().map(|c| c.commit.clone()).ok_or_else(|| "no checkpoint".into()),
    }
}

/// Paths `git diff --name-only` reports, NUL-separated: without `-z` a name with a
/// non-ASCII character or a newline comes back quoted and escaped, and is no path at all.
fn names(root: &Path, args: &[&str]) -> Result<Vec<String>, String> {
    let mut all = vec!["diff", "--name-only", "-z"];
    all.extend_from_slice(args);
    Ok(git(root, &all)?.split('\0').filter(|n| !n.is_empty()).map(str::to_string).collect())
}

#[tauri::command]
pub async fn terminal_checkpoints(path: String, pane: String) -> Result<Vec<Checkpoint>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut c = list(Path::new(&path), &pane)?;
        c.reverse();
        Ok(c)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_checkpoint_preview(path: String, pane: String, name: String) -> Result<Preview, String> {
    tauri::async_runtime::spawn_blocking(move || preview(Path::new(&path), &pane, &name))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_checkpoint_restore(path: String, pane: String, name: String) -> Result<Preview, String> {
    tauri::async_runtime::spawn_blocking(move || restore(Path::new(&path), &pane, &name))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_checkpoints_clear(path: String, pane: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || clear(Path::new(&path), &pane))
        .await
        .map_err(|e| e.to_string())?
}

/// A turn is starting in `dir`: snapshot it off the caller's thread. Best effort —
/// a pane outside a repo, or a worktree too big to index in time, simply gets none.
pub fn take_async(dir: String, pane: String) {
    std::thread::spawn(move || match take(Path::new(&dir), &pane) {
        Ok(_) => {
            TOO_BIG.lock().unwrap().remove(&pane);
        }
        Err(e) => {
            if e == "too large" {
                TOO_BIG.lock().unwrap().insert(pane.clone());
            }
            eprintln!("checkpoint {pane}: {e}");
        }
    });
}

/// Whether this pane has no undo because its worktree could not be indexed in time.
#[tauri::command]
pub async fn terminal_checkpoint_too_big(pane: String) -> bool {
    too_big(&pane)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn repo(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("mdt-ckpt-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        for args in [
            vec!["init", "-q", "-b", "main"],
            vec!["config", "user.name", "t"],
            vec!["config", "user.email", "t@t"],
        ] {
            git(&p, &args).unwrap();
        }
        fs::write(p.join(".gitignore"), "ignored\n").unwrap();
        fs::write(p.join("kept.txt"), "one\n").unwrap();
        git(&p, &["add", "-A"]).unwrap();
        git(&p, &["commit", "-qm", "base"]).unwrap();
        p
    }

    fn read(p: &Path, f: &str) -> Option<String> {
        fs::read_to_string(p.join(f)).ok()
    }

    #[test]
    fn a_checkpoint_holds_untracked_files_and_leaves_the_index_alone() {
        let r = repo("untracked");
        fs::write(r.join("new.txt"), "fresh\n").unwrap();
        fs::write(r.join("ignored"), "no\n").unwrap();
        git(&r, &["add", "kept.txt"]).unwrap();
        let staged_before = git(&r, &["diff", "--cached", "--name-only"]).unwrap();

        let c = take(&r, "pane-1").unwrap().unwrap();
        let files = git(&r, &["ls-tree", "-r", "--name-only", &c.commit]).unwrap();
        assert!(files.contains("new.txt"), "untracked file is in the checkpoint: {files}");
        assert!(!files.contains("ignored"), "ignored file is not: {files}");
        assert_eq!(git(&r, &["diff", "--cached", "--name-only"]).unwrap(), staged_before);
        // Nothing on a branch, nothing in the log.
        assert_eq!(git(&r, &["log", "--format=%s"]).unwrap(), "base");
    }

    /// The snapshot starts from a copy of the real index: what is staged must not leak
    /// into it. The worktree's own content is what counts, and deletions too.
    #[test]
    fn a_checkpoint_is_the_disk_not_the_staged_version() {
        let r = repo("staged");
        fs::write(r.join("kept.txt"), "staged\n").unwrap();
        git(&r, &["add", "kept.txt"]).unwrap();
        fs::write(r.join("kept.txt"), "on disk\n").unwrap();
        fs::write(r.join("gone.txt"), "x\n").unwrap();
        git(&r, &["add", "gone.txt"]).unwrap();
        fs::remove_file(r.join("gone.txt")).unwrap();

        let c = take(&r, "pane-s").unwrap().unwrap();
        assert_eq!(git(&r, &["show", &format!("{}:kept.txt", c.commit)]).unwrap(), "on disk");
        let files = git(&r, &["ls-tree", "-r", "--name-only", &c.commit]).unwrap();
        assert!(!files.lines().any(|f| f == "gone.txt"), "{files}");
        // And the user's staging is still theirs.
        assert_eq!(git(&r, &["show", ":kept.txt"]).unwrap(), "staged");
        fs::remove_dir_all(&r).ok();
    }

    #[test]
    fn restore_puts_back_modified_deleted_and_added_files() {
        let r = repo("restore");
        fs::write(r.join("before.txt"), "keep\n").unwrap();
        let first = take(&r, "p").unwrap().unwrap();

        fs::write(r.join("kept.txt"), "edited\n").unwrap();
        fs::remove_file(r.join("before.txt")).unwrap();
        fs::write(r.join("after.txt"), "born in the turn\n").unwrap();

        let p = preview(&r, "p", &first.name).unwrap();
        assert_eq!(p.deleted, ["after.txt"]);
        assert!(p.changed.contains(&"kept.txt".to_string()) && p.changed.contains(&"before.txt".to_string()));

        restore(&r, "p", &first.name).unwrap();
        assert_eq!(read(&r, "kept.txt").as_deref(), Some("one\n"));
        assert_eq!(read(&r, "before.txt").as_deref(), Some("keep\n"));
        assert_eq!(read(&r, "after.txt"), None);
    }

    #[test]
    fn restore_removes_a_file_with_a_non_ascii_name() {
        let r = repo("unicode");
        let first = take(&r, "pane-u").unwrap().unwrap();
        fs::write(r.join("café.txt"), "new\n").unwrap();

        let p = preview(&r, "pane-u", &first.name).unwrap();
        assert_eq!(p.deleted, vec!["café.txt".to_string()]);
        restore(&r, "pane-u", &first.name).unwrap();
        assert!(read(&r, "café.txt").is_none(), "the file born after the checkpoint is gone");
        fs::remove_dir_all(&r).ok();
    }

    #[test]
    fn the_undo_is_itself_undoable() {
        let r = repo("undo-undo");
        let first = take(&r, "p").unwrap().unwrap();
        fs::write(r.join("kept.txt"), "edited\n").unwrap();

        restore(&r, "p", &first.name).unwrap();
        // The restore took a checkpoint of the edited state before writing.
        let all = list(&r, "p").unwrap();
        let edited = all.iter().rev().find(|c| c.name != first.name).unwrap().clone();
        restore(&r, "p", &edited.name).unwrap();
        assert_eq!(read(&r, "kept.txt").as_deref(), Some("edited\n"));
    }

    #[test]
    fn an_unchanged_worktree_adds_no_checkpoint_and_old_ones_are_pruned() {
        let r = repo("prune");
        take(&r, "p").unwrap().unwrap();
        assert_eq!(take(&r, "p").unwrap(), None, "same tree: no second checkpoint");

        for i in 0..KEEP + 1 {
            fs::write(r.join("kept.txt"), format!("edit {i}\n")).unwrap();
            take(&r, "p").unwrap().unwrap();
        }
        let left = list(&r, "p").unwrap();
        assert_eq!(left.len(), KEEP);
        // Oldest gone, newest kept, order still turn order.
        assert!(left.windows(2).all(|w| w[0].name < w[1].name));
        clear(&r, "p").unwrap();
        assert!(list(&r, "p").unwrap().is_empty());
    }

    /// The "no undo, and here is why" flag: set when indexing gave up, cleared by the
    /// next checkpoint that works, so a pane that shrank stops claiming it has none.
    #[test]
    fn a_pane_that_could_not_be_indexed_is_remembered_until_one_works() {
        let r = repo("toobig");
        assert!(!too_big("tb-pane"));
        TOO_BIG.lock().unwrap().insert("tb-pane".into());
        assert!(too_big("tb-pane"));
        take_async(r.to_str().unwrap().to_string(), "tb-pane".into());
        let start = std::time::Instant::now();
        while too_big("tb-pane") && start.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!too_big("tb-pane"), "a checkpoint that worked clears the flag");
        assert_eq!(list(&r, "tb-pane").unwrap().len(), 1);
    }

    #[test]
    fn only_our_own_refs_and_pane_names_are_accepted() {
        assert!(checked_pane("pane_1-ab").is_ok());
        for bad in ["", "p p", "../x", "p/q", "p~1"] {
            assert!(checked_pane(bad).is_err(), "{bad} refused");
        }
        assert!(checked_ref("refs/mdt/checkpoints/p/000000000001").is_ok());
        for bad in ["refs/heads/main", "HEAD", "refs/mdt/checkpoints/", "refs/mdt/checkpoints/p/../../heads/main"] {
            assert!(checked_ref(bad).is_err(), "{bad} refused");
        }
    }
}
