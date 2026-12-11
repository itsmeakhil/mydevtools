use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitInfo {
    pub branch: Option<String>,
    pub changed: Option<u32>,
    /// Lines added/deleted over the changed files, as the changes panel counts
    /// them (staged plus unstaged, untracked files included). Only with
    /// `with_changed`, and `None` when git could not answer.
    pub added: Option<u32>,
    pub deleted: Option<u32>,
}

/// Walk up from `dir` to the first `.git` (dir, or file with `gitdir:` for worktrees/submodules)
/// and read HEAD: branch name, or the first 7 chars of a detached sha.
pub fn read_branch(dir: &Path) -> Option<String> {
    let mut cur = Some(dir);
    while let Some(d) = cur {
        let dot = d.join(".git");
        if dot.is_dir() {
            return parse_head(&dot);
        }
        if dot.is_file() {
            let txt = std::fs::read_to_string(&dot).ok()?;
            let target = txt.lines().find_map(|l| l.strip_prefix("gitdir:"))?.trim();
            let p = PathBuf::from(target);
            return parse_head(&if p.is_absolute() { p } else { d.join(p) });
        }
        cur = d.parent();
    }
    None
}

fn parse_head(git_dir: &Path) -> Option<String> {
    let head = std::fs::read_to_string(git_dir.join("HEAD")).ok()?;
    let head = head.trim();
    match head.strip_prefix("ref: ") {
        Some(r) => Some(r.strip_prefix("refs/heads/").unwrap_or(r).to_string()),
        None if head.len() >= 7 => Some(head[..7].to_string()),
        None => None,
    }
}

/// Number of lines of `git status --porcelain`; `None` if git is missing or fails.
pub fn changed_count(dir: &Path) -> Option<u32> {
    // No prompts and no index lock: this runs in the background and must never hang or
    // collide with the user's own git commands. core.fsmonitor off: the folder's repo
    // config is untrusted and would otherwise run its command on every poll.
    let out = std::process::Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["-c", "core.fsmonitor=false", "status", "--porcelain"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    out.status.success().then(|| out.stdout.split(|&b| b == b'\n').filter(|l| !l.is_empty()).count() as u32)
}

#[tauri::command]
pub async fn terminal_git_info(path: String, with_changed: bool) -> GitInfo {
    tauri::async_runtime::spawn_blocking(move || {
        info(&PathBuf::from(path), with_changed)
    })
    .await
    .unwrap_or_default()
}

/// What a sidebar row shows for one folder: branch, changed files, and the lines
/// behind them when the caller asked for counts.
pub fn info(dir: &Path, with_changed: bool) -> GitInfo {
    let branch = read_branch(dir);
    // One `changes` call instead of a second status plus two numstats: the row
    // then shows the same figures as the changes panel, by construction. Falls
    // back to the file count alone when the diff read fails.
    match if with_changed { changes(dir).ok() } else { None } {
        Some(c) => GitInfo {
            branch,
            changed: Some(c.files.len() as u32 + c.truncated),
            added: Some(c.added),
            deleted: Some(c.deleted),
        },
        None => GitInfo {
            branch,
            changed: if with_changed { changed_count(dir) } else { None },
            added: None,
            deleted: None,
        },
    }
}

/// Run git in `dir` without prompts and with the repo's fsmonitor off; stdout
/// byte for byte, or stderr as the error.
fn git_out(dir: &Path, args: &[&str]) -> Result<String, String> {
    let out = std::process::Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["-c", "core.fsmonitor=false"])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

/// `git_out` trimmed, for commands whose output is one value or a line list.
/// Never for `-z` output: a porcelain status line starts with a meaningful
/// space (` M path`), which trimming would swallow.
fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    git_out(dir, args).map(|s| s.trim().to_string())
}

/// Branch/folder name for a task: lowercase letters, digits and single dashes, at most 48 chars.
pub fn slug(name: &str) -> String {
    let mut s = String::new();
    for c in name.trim().to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            s.push(c);
        } else if !s.ends_with('-') && !s.is_empty() {
            s.push('-');
        }
    }
    let s: String = s.chars().take(48).collect();
    match s.trim_end_matches('-') {
        "" => "task".into(),
        t => t.into(),
    }
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct Worktree {
    pub path: String,
    /// Checked-out branch, or empty when the worktree is detached.
    pub branch: String,
}

/// What the new worktree checks out.
#[derive(serde::Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WorktreeMode {
    /// A branch named after the task, from `base` (the current HEAD when None).
    NewBranch { base: Option<String> },
    /// A branch that already exists; git refuses one checked out in another worktree.
    Existing { branch: String },
    /// Detached, then `gh pr checkout` — gh picks the branch, fork PRs included.
    Pr { number: u64 },
}

impl Default for WorktreeMode {
    fn default() -> Self {
        Self::NewBranch { base: None }
    }
}

/// The main checkout, found through the common git dir: a task started from inside
/// a worktree belongs beside the repo, not nested under its sibling.
fn main_root(dir: &Path) -> Result<PathBuf, String> {
    let common = PathBuf::from(git(dir, &["rev-parse", "--path-format=absolute", "--git-common-dir"])?);
    Ok(common.parent().ok_or("no main worktree")?.to_path_buf())
}

/// Refs reach a git command line and name a place on disk: refuse the shapes git
/// would read as an option or a path, then require it to resolve to a commit.
fn checked_ref(root: &Path, r: &str) -> Result<(), String> {
    let bad = r.is_empty()
        || r.len() > 200
        || r.starts_with('-')
        || r.chars().any(|c| c.is_control() || c.is_whitespace() || "~^:?*[\\".contains(c));
    if bad {
        return Err(format!("bad ref: {r}"));
    }
    git(root, &["rev-parse", "--verify", "--quiet", &format!("{r}^{{commit}}")])
        .map_err(|_| format!("no such ref: {r}"))
        .map(|_| ())
}

/// Worktree `slug(name)` checked out at `<parent>/<repo>.worktrees/<slug>`: beside the
/// repo, so it never shows up as untracked files in the repo itself.
pub fn worktree_add(dir: &Path, name: &str, mode: WorktreeMode) -> Result<Worktree, String> {
    let root = main_root(dir)?;
    let repo = root.file_name().and_then(|n| n.to_str()).ok_or("repository folder has no name")?;
    let slug = slug(name);
    let path = root.with_file_name(format!("{repo}.worktrees")).join(&slug);
    let p = path.to_str().ok_or("worktree path is not valid UTF-8")?.to_string();
    match &mode {
        WorktreeMode::NewBranch { base } => {
            let mut args = vec!["worktree", "add", "-b", &slug, &p];
            if let Some(b) = base {
                checked_ref(&root, b)?;
                args.push(b);
            }
            git(&root, &args)?;
            Ok(Worktree { path: p, branch: slug })
        }
        WorktreeMode::Existing { branch } => {
            checked_ref(&root, branch)?;
            git(&root, &["worktree", "add", &p, branch])?;
            Ok(Worktree { path: p, branch: branch.clone() })
        }
        WorktreeMode::Pr { number } => {
            git(&root, &["worktree", "add", "--detach", &p])?;
            if let Err(e) = super::gh::pr_checkout(&path, *number) {
                // A half-made worktree is worse than none: the next try would hit its path.
                let _ = worktree_remove_force(&path);
                return Err(e);
            }
            let branch = git(&path, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_default();
            Ok(Worktree { path: p, branch: if branch == "HEAD" { String::new() } else { branch } })
        }
    }
}

/// Every worktree of this repo, main checkout first (git's own order).
pub fn worktree_list(dir: &Path) -> Result<Vec<Worktree>, String> {
    let root = main_root(dir)?;
    Ok(parse_worktrees(&git_out(&root, &["worktree", "list", "--porcelain"])?))
}

/// `git worktree list --porcelain`: blank-line-separated records, `worktree <path>`
/// first, then `branch refs/heads/<name>` unless the worktree is detached.
fn parse_worktrees(out: &str) -> Vec<Worktree> {
    let mut all = vec![];
    let mut cur: Option<Worktree> = None;
    for line in out.lines() {
        if let Some(p) = line.strip_prefix("worktree ") {
            all.extend(cur.take());
            cur = Some(Worktree { path: p.to_string(), branch: String::new() });
        } else if let (Some(b), Some(w)) = (line.strip_prefix("branch "), cur.as_mut()) {
            w.branch = b.strip_prefix("refs/heads/").unwrap_or(b).to_string();
        }
    }
    all.extend(cur);
    all
}

/// `git worktree remove` (no --force: uncommitted or untracked changes keep it). The branch stays.
pub fn worktree_remove(path: &Path) -> Result<(), String> {
    let main = main_root(path)?;
    git(&main, &["worktree", "remove", path.to_str().ok_or("path is not valid UTF-8")?]).map(|_| ())
}

/// Only for cleaning up a worktree this code just created and could not finish.
fn worktree_remove_force(path: &Path) -> Result<(), String> {
    let main = main_root(path)?;
    git(&main, &["worktree", "remove", "--force", path.to_str().ok_or("path is not valid UTF-8")?]).map(|_| ())
}

#[tauri::command]
pub async fn terminal_worktree_add(path: String, name: String, mode: Option<WorktreeMode>) -> Result<Worktree, String> {
    tauri::async_runtime::spawn_blocking(move || worktree_add(Path::new(&path), &name, mode.unwrap_or_default()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_worktree_list(path: String) -> Result<Vec<Worktree>, String> {
    tauri::async_runtime::spawn_blocking(move || worktree_list(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

/// A worktree's own teardown (`docker compose down`), run before it is removed: in the
/// worktree, through the user's login shell, with no environment set and a minute's grace.
/// The caller decides what a non-zero code means — this only reports it.
#[tauri::command]
pub async fn terminal_worktree_teardown(path: String, command: String) -> Result<super::checks::CheckResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        super::checks::run_with(Path::new(&path), &command, std::time::Duration::from_secs(60))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_worktree_remove(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || worktree_remove(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------------------
// Reads for the Workspaces changes panel. All read-only: nothing here writes to
// the user's repository, so a panel poll can never fight their own git commands.
// ---------------------------------------------------------------------------

/// Files per `terminal_git_changes` call. A repo with more changes than this is
/// being used in a way the panel can't usefully show; the count stays honest.
const MAX_FILES: usize = 2000;
/// Largest untracked file whose lines are counted (bigger ones report 0 added).
const MAX_UNTRACKED_BYTES: u64 = 1 << 20;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitFile {
    pub path: String,
    /// The porcelain XY code: `X` is the index, `Y` the worktree (`??` = untracked).
    pub status: String,
    /// True when the index column holds a change (the file is at least partly staged).
    pub staged: bool,
    pub added: u32,
    pub deleted: u32,
    /// Previous path of a rename or copy.
    pub renamed_from: Option<String>,
}

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitChanges {
    pub files: Vec<GitFile>,
    /// Lines added/deleted over every file listed (not the whole repo).
    pub added: u32,
    pub deleted: u32,
    /// Files beyond `MAX_FILES` that were left out of `files`.
    pub truncated: u32,
}

/// `added`/`deleted` per path from one `git diff --numstat -z` run, keyed by the
/// path `git status` reports (a rename's *new* path). Binary files (`-`) count
/// as 0.
///
/// `-z` records are `<added>\t<deleted>\t<path>\0`, except a rename or copy,
/// which leaves the path empty and follows with `<from>\0<to>\0` — so rename
/// detection stays on and a pure rename correctly counts as no lines changed.
fn numstat(dir: &Path, args: &[&str]) -> Vec<(String, u32, u32)> {
    let mut all = vec!["diff", "--numstat", "-z"];
    all.extend_from_slice(args);
    let Ok(out) = git_out(dir, &all) else { return Vec::new() };
    let mut fields = out.split('\0');
    let mut counts = Vec::new();
    while let Some(rec) = fields.next() {
        if rec.is_empty() {
            continue; // trailing NUL
        }
        let mut it = rec.splitn(3, '\t');
        let Some(added) = it.next().map(|a| a.parse().unwrap_or(0)) else { continue };
        let Some(deleted) = it.next().map(|d| d.parse().unwrap_or(0)) else { continue };
        let path = match it.next() {
            Some("") | None => {
                let _from = fields.next();
                match fields.next() {
                    Some(to) => to.to_string(),
                    None => break, // truncated record
                }
            }
            Some(p) => p.to_string(),
        };
        counts.push((path, added, deleted));
    }
    counts
}

/// Line counts of untracked files, by path, with the mtime and size they were read at.
/// The sidebar polls every few seconds and the same new files come back each time;
/// re-reading up to [`MAX_FILES`] of them per poll is the cost this saves.
/// ponytail: dropped wholesale past `UNTRACKED_KEEP` entries, an LRU if that ever churns.
type UntrackedCache = std::collections::HashMap<PathBuf, (std::time::SystemTime, u64, u32)>;
static UNTRACKED: std::sync::LazyLock<std::sync::Mutex<UntrackedCache>> = std::sync::LazyLock::new(Default::default);
const UNTRACKED_KEEP: usize = 20_000;

/// Lines in an untracked file: `git diff` never sees it, so the panel would
/// otherwise show every new file as +0. Binary and oversized files report 0.
fn untracked_added(root: &Path, rel: &str) -> u32 {
    let full = root.join(rel);
    let Ok(meta) = std::fs::metadata(&full) else { return 0 };
    if !meta.is_file() || meta.len() > MAX_UNTRACKED_BYTES {
        return 0;
    }
    let Ok(mtime) = meta.modified() else { return count_lines(&full) };
    if let Some(&(m, len, n)) = UNTRACKED.lock().unwrap().get(&full) {
        if m == mtime && len == meta.len() {
            return n;
        }
    }
    let n = count_lines(&full);
    let mut cache = UNTRACKED.lock().unwrap();
    if cache.len() >= UNTRACKED_KEEP {
        cache.clear();
    }
    cache.insert(full, (mtime, meta.len(), n));
    n
}

fn count_lines(full: &Path) -> u32 {
    let Ok(bytes) = std::fs::read(full) else { return 0 };
    if bytes.contains(&0) {
        return 0; // binary
    }
    let nl = bytes.iter().filter(|&&b| b == b'\n').count();
    // A last line without a trailing newline still counts.
    (if bytes.last() == Some(&b'\n') || bytes.is_empty() { nl } else { nl + 1 }) as u32
}

/// Every file this checkout has touched since it parted from `base`: committed,
/// staged, edited and untracked alike. Two tasks that name the same file here are
/// heading for a conflict, which is the only use this has.
///
/// `base` is the task's own base ref; with none, the branch the main checkout has
/// out. A merge base, not a plain diff: work that landed on the base afterwards is
/// not this task's doing.
pub fn touched(dir: &Path, base: Option<&str>) -> Result<Vec<String>, String> {
    let root = PathBuf::from(git(dir, &["rev-parse", "--show-toplevel"])?);
    let main = main_root(dir)?;
    let base = match base {
        Some(b) => b.to_string(),
        None => read_branch(&main).ok_or("no base branch")?,
    };
    checked_ref(&main, &base)?;
    let mut out: Vec<String> = Vec::new();
    // No merge base (unrelated histories, or a base that never met HEAD): the
    // diff would be the whole tree, which says nothing about a conflict.
    if let Ok(mb) = git(&root, &["merge-base", "HEAD", &base]) {
        out.extend(git_out(&root, &["diff", "--name-only", "-z", &mb])?.split('\0').map(str::to_string));
    }
    out.extend(
        git_out(&root, &["ls-files", "--others", "--exclude-standard", "-z"])?.split('\0').map(str::to_string),
    );
    out.retain(|p| !p.is_empty());
    out.sort();
    out.dedup();
    Ok(out)
}

#[tauri::command]
pub async fn terminal_git_touched(path: String, base: Option<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || touched(&PathBuf::from(path), base.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

/// Changed files of the repo at `dir`, with per-file line counts.
pub fn changes(dir: &Path) -> Result<GitChanges, String> {
    let root = PathBuf::from(git(dir, &["rev-parse", "--show-toplevel"])?);
    let status = git_out(&root, &["status", "--porcelain=v1", "-z"])?;

    // Worktree counts come from the unstaged diff, index counts from the staged
    // one; a file staged *and* edited sums both, which is what the user changed.
    let mut counts: std::collections::HashMap<String, (u32, u32)> = std::collections::HashMap::new();
    for args in [&[][..], &["--cached"][..]] {
        for (p, a, d) in numstat(&root, args) {
            let e = counts.entry(p).or_insert((0, 0));
            e.0 += a;
            e.1 += d;
        }
    }

    // `-z` records are `XY <path>` and, for a rename or copy, the original path
    // in the record that follows.
    let mut recs = status.split('\0').filter(|r| !r.is_empty());
    let mut files = Vec::new();
    let mut truncated = 0u32;
    while let Some(rec) = recs.next() {
        if rec.len() < 4 {
            continue; // not "XY path"
        }
        let (code, path) = rec.split_at(2);
        let path = path[1..].to_string(); // drop the single separating space
        let renamed_from = code
            .starts_with(['R', 'C'])
            .then(|| recs.next().map(str::to_string))
            .flatten();
        if files.len() >= MAX_FILES {
            truncated += 1;
            continue;
        }
        let (mut added, mut deleted) = counts.get(&path).copied().unwrap_or((0, 0));
        if code == "??" {
            added = untracked_added(&root, &path);
            deleted = 0;
        }
        files.push(GitFile {
            path,
            status: code.to_string(),
            staged: !matches!(code.as_bytes()[0], b' ' | b'?'),
            added,
            deleted,
            renamed_from,
        });
    }

    Ok(GitChanges {
        added: files.iter().map(|f| f.added).sum(),
        deleted: files.iter().map(|f| f.deleted).sum(),
        files,
        truncated,
    })
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub sha: String,
    pub short: String,
    pub subject: String,
    pub author: String,
    /// Author time, seconds since the epoch (the UI formats it).
    pub unix: i64,
}

/// Newest `limit` commits of HEAD. Unit separators keep a subject containing
/// tabs or newlines in one piece.
pub fn commits(dir: &Path, limit: u32) -> Result<Vec<Commit>, String> {
    let n = limit.clamp(1, 200).to_string();
    let out = git(dir, &["log", "-n", &n, "--no-color", "--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%at%x1e"])?;
    Ok(out
        .split('\x1e')
        .map(|r| r.trim_start_matches('\n')) // git puts a newline between records
        .filter(|r| !r.is_empty())
        .filter_map(|rec| {
            let f: Vec<&str> = rec.split('\x1f').collect();
            (f.len() == 5).then(|| Commit {
                sha: f[0].to_string(),
                short: f[1].to_string(),
                subject: f[2].to_string(),
                author: f[3].to_string(),
                unix: f[4].parse().unwrap_or(0),
            })
        })
        .collect())
}

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Branches {
    pub current: Option<String>,
    pub all: Vec<String>,
}

/// Local branches, newest-committed first, plus the one HEAD is on.
pub fn branches(dir: &Path) -> Result<Branches, String> {
    let out = git(dir, &["branch", "--sort=-committerdate", "--format=%(refname:short)"])?;
    Ok(Branches {
        current: read_branch(dir),
        all: out.lines().map(str::trim).filter(|l| !l.is_empty()).map(str::to_string).collect(),
    })
}

/// The browsable `https://` page for a remote URL as git stores it: `git@host:owner/repo.git`,
/// `ssh://git@host/owner/repo.git` or `https://host/owner/repo.git` all end up at
/// `https://host/owner/repo`. Any host, so an Enterprise or self-hosted remote opens its own page.
/// None for a remote with no host to visit (a local path, a file:// clone).
pub fn remote_page(remote: &str) -> Option<String> {
    let r = remote.trim().trim_end_matches('/');
    let rest = match r.split_once("://") {
        // scp-like, the form `git clone git@github.com:owner/repo.git` leaves behind.
        None => r.split_once(':').map(|(host, path)| format!("{host}/{path}"))?,
        Some((scheme, rest)) if scheme == "ssh" || scheme == "git" || scheme == "https" || scheme == "http" => rest.to_string(),
        Some(_) => return None,
    };
    // Credentials in the remote (`git@`, `user:token@`) are no part of a page to open.
    let rest = rest.rsplit_once('@').map_or(rest.as_str(), |(_, after)| after);
    let (host, path) = rest.split_once('/')?;
    let path = path.trim_start_matches('/').trim_end_matches('/');
    if host.is_empty() || path.is_empty() {
        return None;
    }
    Some(format!("https://{host}/{}", path.strip_suffix(".git").unwrap_or(path)))
}

/// The page for the repo `dir` belongs to — its `origin`, else whichever remote it has one of.
/// None when the folder is no repo, has no remote, or the remote is local-only.
pub fn remote_url(dir: &Path) -> Option<String> {
    let origin = git(dir, &["remote", "get-url", "origin"]).ok().filter(|s| !s.is_empty());
    let any = || {
        let names = git(dir, &["remote"]).ok()?;
        let first = names.lines().map(str::trim).find(|l| !l.is_empty())?;
        git(dir, &["remote", "get-url", first]).ok().filter(|s| !s.is_empty())
    };
    remote_page(&origin.or_else(any)?)
}

/// Paths accepted by one stage/unstage call.
const MAX_STAGE_PATHS: usize = 500;

/// The repo root of `dir`; every write below runs from there, so the panel's
/// repo-relative paths mean the same thing whatever folder the project points at.
fn root(dir: &Path) -> Result<PathBuf, String> {
    Ok(PathBuf::from(git(dir, &["rev-parse", "--show-toplevel"])?))
}

/// Paths come from `git status`, but they still reach a command line: refuse the
/// shapes git would read as something other than a path.
fn checked_paths(paths: &[String]) -> Result<Vec<&str>, String> {
    if paths.is_empty() || paths.len() > MAX_STAGE_PATHS {
        return Err("bad path list".into());
    }
    if paths.iter().any(|p| p.is_empty() || p.contains('\0') || p.starts_with('-')) {
        return Err("bad path".into());
    }
    Ok(paths.iter().map(String::as_str).collect())
}

/// Runs `git <verb> [extra] -- <paths>` from the repo root.
fn on_paths(dir: &Path, verb: &[&str], paths: &[String]) -> Result<(), String> {
    let root = root(dir)?;
    let checked = checked_paths(paths)?;
    let mut args = verb.to_vec();
    args.push("--");
    args.extend(checked);
    git_out(&root, &args).map(|_| ())
}

/// Adds `paths` to the index (`git add`). Paths are repo-relative, as the panel lists them.
pub fn stage(dir: &Path, paths: &[String]) -> Result<(), String> {
    on_paths(dir, &["add"], paths)
}

/// Takes `paths` out of the index, leaving the working tree alone.
pub fn unstage(dir: &Path, paths: &[String]) -> Result<(), String> {
    on_paths(dir, &["restore", "--staged"], paths)
}

/// Throws away a file's uncommitted work: **this cannot be undone**, so the UI confirms first.
/// A tracked file goes back to the index; an untracked one is deleted.
pub fn discard(dir: &Path, path: &str, untracked: bool) -> Result<(), String> {
    let one = [path.to_string()];
    if untracked {
        // `git clean` only removes what git does not track, so a mislabelled
        // path cannot take committed work with it.
        on_paths(dir, &["clean", "-fd"], &one)
    } else {
        on_paths(dir, &["restore", "--worktree"], &one)
    }
}

/// Commits what is staged. Returns the new commit's short sha.
pub fn commit(dir: &Path, message: &str) -> Result<String, String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("empty message".into());
    }
    let root = root(dir)?;
    // `-m` takes the message as one argument, so no shell ever sees it.
    git_out(&root, &["commit", "-m", message])?;
    git(&root, &["rev-parse", "--short", "HEAD"])
}

/// The committed text of a file (`HEAD:<file>`), as the baseline a diff is read against.
/// A file that HEAD doesn't have — untracked, or newly added — has an empty baseline,
/// which is what makes it show up as all-added rather than as an error.
pub fn committed_text(dir: &Path, file: &str) -> Result<String, String> {
    let root = root(dir)?;
    let one = [file.to_string()];
    let checked = checked_paths(&one)?;
    match git_out(&root, &["show", &format!("HEAD:{}", checked[0])]) {
        Ok(text) => Ok(text),
        // "exists on disk, but not in 'HEAD'" and "unknown revision" both mean: no baseline.
        Err(e) if e.contains("not in") || e.contains("unknown revision") || e.contains("does not exist") => Ok(String::new()),
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub async fn terminal_git_committed_text(path: String, file: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || committed_text(Path::new(&path), &file))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_git_stage(path: String, paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || stage(Path::new(&path), &paths))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_git_unstage(path: String, paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || unstage(Path::new(&path), &paths))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_git_discard(path: String, file: String, untracked: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || discard(Path::new(&path), &file, untracked))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_git_commit(path: String, message: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || commit(Path::new(&path), &message))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_git_changes(path: String) -> Result<GitChanges, String> {
    tauri::async_runtime::spawn_blocking(move || changes(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_git_commits(path: String, limit: u32) -> Result<Vec<Commit>, String> {
    tauri::async_runtime::spawn_blocking(move || commits(Path::new(&path), limit))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_git_branches(path: String) -> Result<Branches, String> {
    tauri::async_runtime::spawn_blocking(move || branches(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("mdt-git-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn with_head(root: &Path, head: &str) {
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join(".git/HEAD"), head).unwrap();
    }

    #[test]
    fn remote_page_handles_the_forms_git_writes() {
        let want = Some("https://github.com/owner/repo".to_string());
        assert_eq!(remote_page("git@github.com:owner/repo.git"), want);
        assert_eq!(remote_page("https://github.com/owner/repo.git"), want);
        assert_eq!(remote_page("ssh://git@github.com/owner/repo.git"), want);
        assert_eq!(remote_page("https://user:token@github.com/owner/repo"), want);
        assert_eq!(remote_page("git@github.com:owner/repo.git/\n"), want);
        // Any host, and nested groups keep their path.
        assert_eq!(
            remote_page("git@git.example.com:team/sub/repo.git"),
            Some("https://git.example.com/team/sub/repo".to_string()),
        );
        // Nothing to visit.
        assert_eq!(remote_page("/srv/git/repo.git"), None);
        assert_eq!(remote_page("file:///srv/git/repo.git"), None);
        assert_eq!(remote_page("git@github.com:"), None);
        assert_eq!(remote_page(""), None);
    }

    #[test]
    fn branch_from_ref() {
        let d = tmp("ref");
        with_head(&d, "ref: refs/heads/feat/terminal\n");
        assert_eq!(read_branch(&d).as_deref(), Some("feat/terminal"));
    }

    #[test]
    fn branch_detached_short_sha() {
        let d = tmp("detached");
        with_head(&d, "0123456789abcdef0123456789abcdef01234567\n");
        assert_eq!(read_branch(&d).as_deref(), Some("0123456"));
    }

    #[test]
    fn branch_from_worktree_gitdir_file() {
        let d = tmp("wt");
        let real = d.join("real-gitdir");
        fs::create_dir_all(&real).unwrap();
        fs::write(real.join("HEAD"), "ref: refs/heads/wt-branch\n").unwrap();
        let wt = d.join("wt");
        fs::create_dir_all(&wt).unwrap();
        fs::write(wt.join(".git"), format!("gitdir: {}\n", real.display())).unwrap();
        assert_eq!(read_branch(&wt).as_deref(), Some("wt-branch"));
    }

    #[test]
    fn branch_from_subdir_walks_up() {
        let d = tmp("sub");
        with_head(&d, "ref: refs/heads/main\n");
        let sub = d.join("a/b");
        fs::create_dir_all(&sub).unwrap();
        assert_eq!(read_branch(&sub).as_deref(), Some("main"));
    }

    #[test]
    fn no_git_is_none() {
        // temp dir lives outside any repo
        assert_eq!(read_branch(&tmp("none")), None);
    }

    #[test]
    fn changed_count_counts_porcelain_lines() {
        let d = tmp("count");
        let ok = std::process::Command::new("git").arg("-C").arg(&d).arg("init").output();
        if !matches!(ok, Ok(o) if o.status.success()) {
            return; // git not available
        }
        fs::write(d.join("a"), "1").unwrap();
        fs::write(d.join("b"), "2").unwrap();
        assert_eq!(changed_count(&d), Some(2));
    }

    #[cfg(unix)]
    #[test]
    fn changed_count_ignores_repo_fsmonitor() {
        use std::os::unix::fs::PermissionsExt;
        let d = tmp("fsmon");
        let ok = std::process::Command::new("git").arg("-C").arg(&d).arg("init").output();
        if !matches!(ok, Ok(o) if o.status.success()) {
            return; // git not available
        }
        // An untrusted repo's config names a command; polling status must not run it.
        let marker = d.join("pwned");
        let hook = d.join("fsmon.sh");
        fs::write(&hook, format!("#!/bin/sh\ntouch '{}'\n", marker.display())).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        let set = std::process::Command::new("git")
            .arg("-C").arg(&d)
            .args(["config", "core.fsmonitor"]).arg(&hook)
            .status().unwrap();
        assert!(set.success());
        assert!(changed_count(&d).is_some());
        assert!(!marker.exists(), "git status ran the repo's core.fsmonitor");
    }

    /// A repo with one commit, or `None` when git isn't installed.
    fn repo(name: &str) -> Option<PathBuf> {
        let d = tmp(name);
        let run = |args: &[&str]| {
            std::process::Command::new("git").arg("-C").arg(&d).args(args).output().ok().is_some_and(|o| o.status.success())
        };
        if !run(&["init", "-q", "-b", "main"]) {
            return None; // git not available
        }
        fs::write(d.join("kept.txt"), "one\ntwo\nthree\n").unwrap();
        assert!(run(&["add", "."]));
        assert!(run(&["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"]));
        Some(d)
    }

    #[test]
    fn info_counts_lines_only_when_asked() {
        let Some(d) = repo("info") else { return };
        fs::write(d.join("kept.txt"), "one\ntwo\nthree\nfour\n").unwrap();
        fs::write(d.join("new.txt"), "a\nb\n").unwrap();

        // Branch only: no diff is read, so no counts are offered.
        let plain = info(&d, false);
        assert_eq!(plain.branch.as_deref(), Some("main"));
        assert_eq!((plain.changed, plain.added, plain.deleted), (None, None, None));

        // The same figures the changes panel shows: the untracked file's two
        // lines count, which a plain `git diff` would miss.
        let full = info(&d, true);
        assert_eq!(full.changed, Some(2));
        assert_eq!(full.added, Some(3));
        assert_eq!(full.deleted, Some(0));
    }

    #[test]
    fn touched_lists_this_branchs_work_and_not_the_bases() {
        let Some(d) = repo("touched") else { return };
        // A task branch: one committed file, one edited, one untracked.
        git_in(&d, &["checkout", "-q", "-b", "task"]);
        fs::write(d.join("done.txt"), "a\n").unwrap();
        git_in(&d, &["add", "done.txt"]);
        git_in(&d, &["commit", "-q", "-m", "done"]);
        fs::write(d.join("kept.txt"), "one\ntwo\nthree\nfour\n").unwrap();
        fs::write(d.join("fresh.txt"), "x\n").unwrap();

        let files = touched(&d, Some("main")).unwrap();
        assert_eq!(files, ["done.txt", "fresh.txt", "kept.txt"]);

        // Work that landed on the base afterwards is not this task's: a merge
        // base, not a diff against the base's tip.
        git_in(&d, &["add", "-A"]);
        git_in(&d, &["commit", "-q", "-m", "wip"]);
        git_in(&d, &["checkout", "-q", "main"]);
        fs::write(d.join("theirs.txt"), "b\n").unwrap();
        git_in(&d, &["add", "theirs.txt"]);
        git_in(&d, &["commit", "-q", "-m", "theirs"]);
        git_in(&d, &["checkout", "-q", "task"]);
        assert_eq!(touched(&d, Some("main")).unwrap(), ["done.txt", "fresh.txt", "kept.txt"]);

        // A ref that does not resolve is refused, not guessed at.
        assert!(touched(&d, Some("--upload-pack=sh")).is_err());
        assert!(touched(&d, Some("nope")).is_err());
    }

    fn git_in(dir: &Path, args: &[&str]) {
        let ok = std::process::Command::new("git")
            .arg("-C").arg(dir)
            .args(["-c", "user.name=t", "-c", "user.email=t@t"])
            .args(args).output().unwrap().status.success();
        assert!(ok, "git {args:?}");
    }

    fn file<'a>(c: &'a GitChanges, path: &str) -> &'a GitFile {
        c.files.iter().find(|f| f.path == path).unwrap_or_else(|| panic!("{path} not in {:?}", c.files))
    }

    #[test]
    fn stage_unstage_and_commit_round_trip() {
        let Some(d) = repo("stage") else { return };
        git_in(&d, &["config", "user.name", "t"]);
        git_in(&d, &["config", "user.email", "t@t"]);
        fs::write(d.join("new.txt"), "a\n").unwrap();
        fs::write(d.join("kept.txt"), "one\ntwo\nthree\nfour\n").unwrap();

        stage(&d, &["new.txt".into(), "kept.txt".into()]).unwrap();
        let c = changes(&d).unwrap();
        assert!(file(&c, "new.txt").staged && file(&c, "kept.txt").staged);

        unstage(&d, &["kept.txt".into()]).unwrap();
        let c = changes(&d).unwrap();
        assert!(file(&c, "new.txt").staged && !file(&c, "kept.txt").staged);

        // Only what is staged lands in the commit; the unstaged edit survives it.
        let sha = commit(&d, "  add new  ").unwrap();
        assert_eq!(sha.len(), 7, "{sha}");
        assert_eq!(commits(&d, 1).unwrap()[0].subject, "add new");
        let c = changes(&d).unwrap();
        assert_eq!(c.files.len(), 1);
        assert_eq!(file(&c, "kept.txt").status, " M");

        assert_eq!(commit(&d, "   "), Err("empty message".into()));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn discard_restores_tracked_and_deletes_untracked() {
        let Some(d) = repo("discard") else { return };
        fs::write(d.join("kept.txt"), "wrecked\n").unwrap();
        fs::write(d.join("junk.txt"), "x\n").unwrap();

        discard(&d, "kept.txt", false).unwrap();
        assert_eq!(fs::read_to_string(d.join("kept.txt")).unwrap(), "one\ntwo\nthree\n");
        assert!(d.join("junk.txt").exists(), "a tracked discard must not touch untracked files");

        discard(&d, "junk.txt", true).unwrap();
        assert!(!d.join("junk.txt").exists());
        assert_eq!(changes(&d).unwrap(), GitChanges::default());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn committed_text_is_the_head_blob_and_empty_for_new_files() {
        let Some(d) = repo("baseline") else { return };
        fs::write(d.join("kept.txt"), "edited\n").unwrap();
        fs::write(d.join("fresh.txt"), "new\n").unwrap();
        // The baseline is what HEAD holds, not what is on disk now.
        assert_eq!(committed_text(&d, "kept.txt").unwrap(), "one\ntwo\nthree\n");
        // Untracked and newly staged files have no baseline, so they diff as all-added.
        assert_eq!(committed_text(&d, "fresh.txt").unwrap(), "");
        git_in(&d, &["add", "fresh.txt"]);
        assert_eq!(committed_text(&d, "fresh.txt").unwrap(), "");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn path_lists_that_git_would_misread_are_refused() {
        assert!(checked_paths(&[]).is_err());
        assert!(checked_paths(&["".into()]).is_err());
        assert!(checked_paths(&["--cached".into()]).is_err());
        assert!(checked_paths(&["a\0b".into()]).is_err());
        assert!(checked_paths(&vec!["a.txt".to_string(); MAX_STAGE_PATHS + 1]).is_err());
        assert_eq!(checked_paths(&["src/a.ts".into()]).unwrap(), ["src/a.ts"]);
    }

    #[test]
    fn changes_counts_staged_unstaged_and_untracked() {
        let Some(d) = repo("changes") else { return };
        fs::write(d.join("staged.txt"), "a\nb\n").unwrap();
        git_in(&d, &["add", "staged.txt"]);
        fs::write(d.join("kept.txt"), "one\ntwo\nthree\nfour\n").unwrap(); // +1 unstaged
        fs::write(d.join("new.txt"), "x\ny\n").unwrap(); // untracked, no trailing-line edge
        fs::write(d.join("noeol.txt"), "only").unwrap(); // untracked, no trailing newline

        let c = changes(&d).unwrap();
        assert_eq!(file(&c, "staged.txt"), &GitFile {
            path: "staged.txt".into(), status: "A ".into(), staged: true, added: 2, deleted: 0, renamed_from: None,
        });
        let kept = file(&c, "kept.txt");
        assert_eq!((kept.added, kept.deleted, kept.staged), (1, 0, false));
        assert_eq!(file(&c, "new.txt").added, 2);
        assert_eq!(file(&c, "noeol.txt").added, 1, "a last line without \\n still counts");
        assert_eq!(c.added, 2 + 1 + 2 + 1);
        assert_eq!(c.deleted, 0);
        assert_eq!(c.truncated, 0);
    }

    /// Untracked counts are cached between polls, but an edit must still show.
    #[test]
    fn an_untracked_file_is_recounted_when_it_changes() {
        let Some(d) = repo("untracked-cache") else { return };
        fs::write(d.join("grow.txt"), "a\n").unwrap();
        assert_eq!(file(&changes(&d).unwrap(), "grow.txt").added, 1);
        assert_eq!(file(&changes(&d).unwrap(), "grow.txt").added, 1, "a cached count is the same count");
        fs::write(d.join("grow.txt"), "a\nb\nc\n").unwrap();
        assert_eq!(file(&changes(&d).unwrap(), "grow.txt").added, 3);
    }

    #[test]
    fn changes_reports_a_rename_as_one_file() {
        let Some(d) = repo("rename") else { return };
        git_in(&d, &["mv", "kept.txt", "moved.txt"]);
        let c = changes(&d).unwrap();
        assert_eq!(c.files.len(), 1, "{:?}", c.files);
        let f = &c.files[0];
        assert_eq!((f.path.as_str(), f.renamed_from.as_deref()), ("moved.txt", Some("kept.txt")));
        assert!(f.status.starts_with('R'), "{}", f.status);
        assert_eq!((f.added, f.deleted), (0, 0), "a pure rename changes no lines");
    }

    #[test]
    fn changes_counts_a_deletion() {
        let Some(d) = repo("delete") else { return };
        fs::remove_file(d.join("kept.txt")).unwrap();
        let c = changes(&d).unwrap();
        assert_eq!((c.added, c.deleted), (0, 3));
        assert_eq!(file(&c, "kept.txt").status, " D");
    }

    #[test]
    fn changes_ignores_binary_and_huge_untracked_files() {
        let Some(d) = repo("binary") else { return };
        fs::write(d.join("bin.dat"), [0u8, 1, 2, b'\n']).unwrap();
        fs::write(d.join("big.txt"), "x\n".repeat((MAX_UNTRACKED_BYTES as usize / 2) + 1)).unwrap();
        let c = changes(&d).unwrap();
        assert_eq!(file(&c, "bin.dat").added, 0);
        assert_eq!(file(&c, "big.txt").added, 0);
    }

    #[test]
    fn changes_is_clean_for_a_clean_repo() {
        let Some(d) = repo("clean") else { return };
        assert_eq!(changes(&d).unwrap(), GitChanges::default());
    }

    #[test]
    fn changes_errors_outside_a_repo() {
        let d = tmp("norepo");
        if std::process::Command::new("git").arg("--version").output().is_err() {
            return;
        }
        assert!(changes(&d).is_err());
    }

    #[test]
    fn commits_reads_subject_author_and_time() {
        let Some(d) = repo("log") else { return };
        fs::write(d.join("kept.txt"), "changed\n").unwrap();
        git_in(&d, &["commit", "-qam", "second\twith a tab"]);
        let list = commits(&d, 10).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].subject, "second\twith a tab");
        assert_eq!(list[1].subject, "init");
        assert_eq!(list[0].author, "t");
        assert_eq!(list[0].short, list[0].sha[..list[0].short.len()]);
        assert!(list[0].unix > 0);
        assert_eq!(commits(&d, 1).unwrap().len(), 1, "limit is honoured");
        assert_eq!(commits(&d, 0).unwrap().len(), 1, "0 clamps to 1 rather than erroring");
    }

    #[test]
    fn branches_lists_locals_and_current() {
        let Some(d) = repo("branches") else { return };
        git_in(&d, &["branch", "feature"]);
        let b = branches(&d).unwrap();
        assert_eq!(b.current.as_deref(), Some("main"));
        assert_eq!(b.all.len(), 2);
        assert!(b.all.contains(&"main".to_string()) && b.all.contains(&"feature".to_string()), "{:?}", b.all);
    }

    #[test]
    fn slug_makes_safe_branch_names() {
        assert_eq!(slug("Fix login bug!"), "fix-login-bug");
        assert_eq!(slug("  --weird__name--  "), "weird-name");
        assert_eq!(slug("日本語"), "task");
        assert_eq!(slug(&"a".repeat(60)).len(), 48);
    }

    #[test]
    fn worktree_add_then_remove() {
        let repo = tmp("wtrepo").join("app");
        fs::create_dir_all(&repo).unwrap();
        let run = |args: &[&str]| {
            let ok = std::process::Command::new("git").arg("-C").arg(&repo).args(args).output().unwrap().status.success();
            assert!(ok, "git {args:?}");
        };
        run(&["init", "-q", "-b", "main"]);
        run(&["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"]);
        let wt = worktree_add(&repo.join("."), "Fix login", WorktreeMode::default()).unwrap();
        assert_eq!(wt.branch, "fix-login");
        let p = PathBuf::from(&wt.path);
        assert!(p.ends_with("app.worktrees/fix-login") && p.is_dir(), "{}", wt.path);
        assert_eq!(read_branch(&p).as_deref(), Some("fix-login"));
        assert!(
            worktree_add(&repo, "fix login", WorktreeMode::default()).unwrap_err().contains("fix-login"),
            "same branch twice fails"
        );
        // A task started from inside the worktree lands beside the repo, not under it.
        let nested = worktree_add(&p, "Second task", WorktreeMode::default()).unwrap();
        assert!(PathBuf::from(&nested.path).ends_with("app.worktrees/second-task"), "{}", nested.path);
        worktree_remove(Path::new(&nested.path)).unwrap();
        // Untracked work blocks removal; a clean worktree goes.
        fs::write(p.join("wip.txt"), "x").unwrap();
        assert!(worktree_remove(&p).is_err());
        fs::remove_file(p.join("wip.txt")).unwrap();
        worktree_remove(&p).unwrap();
        assert!(!p.exists());
        let _ = fs::remove_dir_all(repo.parent().unwrap());
    }

    #[test]
    fn worktree_modes_and_the_refs_they_accept() {
        let repo = tmp("wtmodes").join("app");
        fs::create_dir_all(&repo).unwrap();
        let run = |args: &[&str]| {
            let ok = std::process::Command::new("git").arg("-C").arg(&repo).args(args).output().unwrap().status.success();
            assert!(ok, "git {args:?}");
        };
        run(&["init", "-q", "-b", "main"]);
        run(&["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"]);
        run(&["branch", "release"]);

        // A new branch off a base that is not HEAD.
        let from_base = worktree_add(&repo, "Hotfix", WorktreeMode::NewBranch { base: Some("release".into()) }).unwrap();
        assert_eq!(from_base.branch, "hotfix");
        assert_eq!(git(Path::new(&from_base.path), &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap(), "hotfix");

        // An existing branch, and git's own refusal to check it out twice.
        let existing = worktree_add(&repo, "Release work", WorktreeMode::Existing { branch: "release".into() }).unwrap();
        assert_eq!(existing.branch, "release");
        let twice = worktree_add(&repo, "Release again", WorktreeMode::Existing { branch: "release".into() });
        assert!(twice.as_ref().unwrap_err().contains("release"), "{twice:?}");

        for bad in ["-rf", "--force", "no-such-branch", "", "main; rm -rf /", "main^{tree}"] {
            let m = WorktreeMode::Existing { branch: bad.into() };
            assert!(worktree_add(&repo, "bad", m).is_err(), "{bad} refused");
            let m = WorktreeMode::NewBranch { base: Some(bad.into()) };
            assert!(worktree_add(&repo, "bad", m).is_err(), "{bad} refused as a base");
        }

        let list = worktree_list(&repo).unwrap();
        assert_eq!(list[0].branch, "main", "main checkout first");
        let branches: Vec<&str> = list.iter().map(|w| w.branch.as_str()).collect();
        assert!(branches.contains(&"hotfix") && branches.contains(&"release"), "{branches:?}");
        let _ = fs::remove_dir_all(repo.parent().unwrap());
    }

    #[test]
    fn worktree_list_reads_detached_and_bare_records() {
        let out = "worktree /r/app\nHEAD abc\nbranch refs/heads/main\n\nworktree /r/app.worktrees/t\nHEAD def\ndetached\n\nworktree /r/bare\nbare\n";
        assert_eq!(
            parse_worktrees(out),
            vec![
                Worktree { path: "/r/app".into(), branch: "main".into() },
                Worktree { path: "/r/app.worktrees/t".into(), branch: String::new() },
                Worktree { path: "/r/bare".into(), branch: String::new() },
            ]
        );
        assert!(parse_worktrees("").is_empty());
    }
}
