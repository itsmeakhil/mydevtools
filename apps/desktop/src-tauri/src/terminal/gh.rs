//! The pull request of a workspace, read through the user's own `gh` CLI.
//!
//! Nothing here talks to GitHub: `gh` does, with the user's login, exactly as it would in one of
//! their panes. When `gh` is missing the whole feature disappears from the UI rather than
//! degrading, and no PR action runs by itself — the UI types the command into a pane.

use std::path::Path;

use serde::Serialize;

/// Rolled-up CI state of a PR's head commit.
#[derive(Serialize, Default, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Checks {
    pub passed: u32,
    pub failed: u32,
    pub pending: u32,
}

#[derive(Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub number: u64,
    pub title: String,
    /// `OPEN` | `MERGED` | `CLOSED`.
    pub state: String,
    /// `MERGEABLE` | `CONFLICTING` | `UNKNOWN`.
    pub mergeable: String,
    /// The PR page; the UI opens it only when it is an `https:` URL.
    pub url: String,
    /// The branch the PR merges into, and the one it merges from. Empty when `gh` left them out;
    /// the menu items that name a branch hide themselves rather than guess `main`.
    pub base: String,
    pub head: String,
    pub checks: Checks,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GhPr {
    /// `gh` is installed and ran. False hides every PR control, including "create".
    pub available: bool,
    /// None when the branch has no PR, the repo is not on GitHub, or `gh` is not logged in.
    pub pr: Option<PullRequest>,
}

const FIELDS: &str = "number,title,state,mergeable,statusCheckRollup,url,baseRefName,headRefName";

/// A finished check run that passed, as GitHub words it.
const PASSED: [&str; 3] = ["SUCCESS", "NEUTRAL", "SKIPPED"];
const FAILED: [&str; 5] = ["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"];

fn field(e: &serde_json::Value, key: &str) -> String {
    e.get(key).and_then(|v| v.as_str()).unwrap_or_default().to_ascii_uppercase()
}

/// Counts a PR's checks. `gh` mixes two shapes in one array: a check run carries `status` plus
/// `conclusion`, an old-style commit status carries only `state`. Anything unrecognised counts as
/// pending, never as passed — a green panel over a broken build is the one mistake worth avoiding.
fn roll_checks(v: Option<&serde_json::Value>) -> Checks {
    let mut c = Checks::default();
    let empty = Vec::new();
    for e in v.and_then(|x| x.as_array()).unwrap_or(&empty) {
        let (status, conclusion, state) = (field(e, "status"), field(e, "conclusion"), field(e, "state"));
        if !status.is_empty() && status != "COMPLETED" {
            // Still running: its conclusion field is empty or stale either way.
            c.pending += 1;
        } else if PASSED.contains(&conclusion.as_str()) || state == "SUCCESS" {
            c.passed += 1;
        } else if FAILED.contains(&conclusion.as_str()) || state == "FAILURE" || state == "ERROR" {
            c.failed += 1;
        } else {
            c.pending += 1;
        }
    }
    c
}

/// `gh pr view --json` output → a PR. None for anything that isn't an object with a number,
/// so a future `gh` that reshapes its JSON shows no PR instead of a wrong one.
fn parse_pr(text: &str) -> Option<PullRequest> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    let s = |k: &str, d: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or(d).to_string();
    Some(PullRequest {
        number: v.get("number")?.as_u64()?,
        title: s("title", ""),
        state: s("state", "UNKNOWN"),
        mergeable: s("mergeable", "UNKNOWN"),
        url: s("url", ""),
        base: s("baseRefName", ""),
        head: s("headRefName", ""),
        checks: roll_checks(v.get("statusCheckRollup")),
    })
}

/// The PR of the branch checked out in `dir`.
pub fn pr(dir: &Path) -> GhPr {
    // ponytail: no timeout — `gh` makes a network call and `std::process` cannot cap it. The UI
    // polls this behind a single-flight, so a slow call delays the panel but never stacks up.
    // Give it a real timeout if a hung `gh` ever leaks blocking threads.
    let out = std::process::Command::new("gh")
        .args(["pr", "view", "--json", FIELDS])
        .current_dir(dir)
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("GH_PAGER", "cat")
        .env("CLICOLOR", "0")
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output();
    let Ok(out) = out else {
        return GhPr::default(); // gh is not installed
    };
    GhPr {
        available: true,
        pr: out.status.success().then(|| parse_pr(&String::from_utf8_lossy(&out.stdout))).flatten(),
    }
}

#[tauri::command]
pub async fn terminal_gh_pr(path: String) -> GhPr {
    tauri::async_runtime::spawn_blocking(move || pr(&std::path::PathBuf::from(path)))
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rolls_up_both_check_shapes_and_treats_the_unknown_as_pending() {
        let v = serde_json::json!([
            { "status": "COMPLETED", "conclusion": "SUCCESS" },
            { "status": "COMPLETED", "conclusion": "SKIPPED" },
            { "status": "COMPLETED", "conclusion": "FAILURE" },
            { "status": "IN_PROGRESS", "conclusion": "" },
            // A check run that is queued but already carries a conclusion stays pending.
            { "status": "QUEUED", "conclusion": "SUCCESS" },
            { "state": "SUCCESS" },
            { "state": "ERROR" },
            { "state": "PENDING" },
            { "somethingNew": true },
        ]);
        assert_eq!(roll_checks(Some(&v)), Checks { passed: 3, failed: 2, pending: 4 });
        assert_eq!(roll_checks(None), Checks::default());
        assert_eq!(roll_checks(Some(&serde_json::json!("not an array"))), Checks::default());
    }

    #[test]
    fn parses_a_pr_and_defaults_what_gh_left_out() {
        let pr = parse_pr(r#"{"number":187,"title":"Files panel","state":"OPEN","mergeable":"MERGEABLE","url":"https://x/pull/187","baseRefName":"main","headRefName":"feat/files","statusCheckRollup":[{"state":"SUCCESS"}]}"#).unwrap();
        assert_eq!(pr.number, 187);
        assert_eq!(pr.state, "OPEN");
        assert_eq!((pr.base.as_str(), pr.head.as_str()), ("main", "feat/files"));
        assert_eq!(pr.checks, Checks { passed: 1, failed: 0, pending: 0 });
        let bare = parse_pr(r#"{"number":5}"#).unwrap();
        assert_eq!(bare.base, "");
        assert_eq!(bare.state, "UNKNOWN");
        assert_eq!(bare.mergeable, "UNKNOWN");
        assert_eq!(bare.url, "");
        assert_eq!(bare.checks, Checks::default());
    }

    #[test]
    fn output_without_a_number_is_no_pr() {
        assert!(parse_pr("").is_none());
        assert!(parse_pr("not json").is_none());
        assert!(parse_pr("{}").is_none());
        assert!(parse_pr(r#"{"number":"187"}"#).is_none());
        assert!(parse_pr("[]").is_none());
    }

    #[test]
    fn a_folder_that_is_not_a_repo_has_no_pr() {
        let dir = std::env::temp_dir();
        let got = pr(&dir);
        // `gh` may or may not be installed on the machine running the tests; either way this
        // must come back with no PR rather than an error.
        assert!(got.pr.is_none());
    }
}
