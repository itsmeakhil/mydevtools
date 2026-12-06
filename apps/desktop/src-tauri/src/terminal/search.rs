//! Find-in-files for a workspace, through the user's own `rg` or `git grep`.
//!
//! The query is always one argument after `-e`, never a shell word: a leading `-` cannot become a
//! flag, and nothing is passed through a shell. Literal by default; `regex` asks the tool for a
//! pattern instead, which `rg` matches in linear time and `git grep` matches as POSIX ERE.

use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    /// Relative to the folder searched.
    pub path: String,
    pub line: u32,
    /// The matching line, trimmed and cut to `MAX_TEXT` so one minified file can't flood the UI.
    pub text: String,
}

const MAX_HITS: usize = 200;
const MAX_TEXT: usize = 300;
const MAX_QUERY: usize = 200;
/// Per file, so a generated file with thousands of hits leaves room for the rest of the repo.
const MAX_PER_FILE: &str = "20";

/// `path:line:text` lines → hits. A path with a colon in it still parses: only the first two
/// separators are structural, and the line number has to be a number for the line to count.
fn parse(out: &str) -> Vec<Hit> {
    let mut hits = Vec::new();
    for raw in out.lines() {
        if hits.len() >= MAX_HITS {
            break;
        }
        let Some((path, rest)) = raw.split_once(':') else { continue };
        let Some((line, text)) = rest.split_once(':') else { continue };
        let Ok(line) = line.parse::<u32>() else { continue };
        if path.is_empty() {
            continue;
        }
        let text = text.trim();
        hits.push(Hit {
            path: path.trim_start_matches("./").to_string(),
            line,
            text: text.chars().take(MAX_TEXT).collect(),
        });
    }
    hits
}

fn run(program: &str, args: &[&str], dir: &Path) -> Option<String> {
    let out = std::process::Command::new(program)
        .args(args)
        .current_dir(dir)
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    // Exit 1 is "no matches" for both tools, and its empty stdout is the right answer.
    match out.status.code() {
        Some(0 | 1) => Some(String::from_utf8_lossy(&out.stdout).to_string()),
        _ => None,
    }
}

/// How to read the query. Default (both false) is the literal, case-sensitive search.
#[derive(Default, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Opts {
    pub ignore_case: bool,
    /// Treat the query as a regular expression instead of a literal.
    pub regex: bool,
}

/// Lines in `dir` matching `query`. `rg` when it is installed (it honours .gitignore and skips
/// binaries), else `git grep`. Err only when neither tool could run.
pub fn search(dir: &Path, query: &str, opts: Opts) -> Result<Vec<Hit>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    if q.len() > MAX_QUERY {
        return Err("query too long".into());
    }
    let mut rg_args = vec!["--line-number", "--no-heading", "--color=never", "--max-count", MAX_PER_FILE,
                           "--max-filesize", "1M"];
    let mut git_args = vec!["grep", "-n", "-I"];
    if !opts.regex {
        rg_args.push("--fixed-strings");
        git_args.push("--fixed-strings");
    } else {
        git_args.push("-E");
    }
    if opts.ignore_case {
        rg_args.push("--ignore-case");
        git_args.push("-i");
    }
    // `-e` keeps a query starting with `-` a query.
    rg_args.extend(["-e", q, "."]);
    git_args.extend(["-e", q]);

    let out = match run("rg", &rg_args, dir) {
        Some(o) => o,
        // `git grep` searches tracked files only — fine as a fallback, and it is always there.
        None => run("git", &git_args, dir).ok_or_else(|| "no search tool: install ripgrep".to_string())?,
    };
    Ok(parse(&out))
}

// ---------------------------------------------------------------------------
// Transcripts: what the user typed to an agent in this folder, from the agents'
// own session logs. Read-only and bounded; a format that has moved on since
// these parsers were written reads as "no hits", never as an error.

/// One thing the user said to an agent, with enough to offer a resume.
#[derive(Serialize, PartialEq, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptHit {
    /// Manifest id, so the UI can name it and build a resume command: "claude" or "codex".
    pub agent: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<String>,
    /// ISO-8601 as the log wrote it; the UI formats it.
    pub ts: String,
    pub text: String,
}

/// Newest sessions only: a year of daily use is thousands of files.
const MAX_TRANSCRIPT_FILES: usize = 200;
/// Enough of the end of a session to hold its recent prompts.
const TAIL_BYTES: u64 = 1 << 20;
const MAX_TRANSCRIPT_HITS: usize = 50;
/// So one long conversation cannot fill the list.
const MAX_PER_SESSION: usize = 3;
/// `sessions/<year>/<month>/<day>/<file>`, plus room for a layout change.
const MAX_DEPTH: usize = 5;

fn jsonl_files(dir: &Path, depth: usize, out: &mut Vec<(std::time::SystemTime, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            if depth > 0 {
                jsonl_files(&path, depth - 1, out);
            }
        } else if path.extension().is_some_and(|e| e == "jsonl") {
            if let Ok(t) = meta.modified() {
                out.push((t, path));
            }
        }
    }
}

/// The newest `.jsonl` under `dir`, newest first, capped.
fn newest_sessions(dir: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    jsonl_files(dir, MAX_DEPTH, &mut files);
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files.truncate(MAX_TRANSCRIPT_FILES);
    files.into_iter().map(|(_, p)| p).collect()
}

/// The last `TAIL_BYTES` of a file as text, starting at a line boundary.
fn tail_text(path: &Path) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = std::fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    let cut = len.saturating_sub(TAIL_BYTES);
    f.seek(SeekFrom::Start(cut)).ok()?;
    let mut buf = Vec::new();
    f.take(TAIL_BYTES + 1).read_to_end(&mut buf).ok()?;
    let text = String::from_utf8_lossy(&buf).to_string();
    // A mid-line start would parse as a broken JSON line anyway; drop it for clarity.
    Some(if cut > 0 { text.split_once('\n').map(|(_, rest)| rest.to_string()).unwrap_or_default() } else { text })
}

/// Agents inject context as pseudo-XML and reminders into the user turn. Those are not
/// something anyone typed, so they are not findable here.
fn typed_by_a_person(text: &str) -> bool {
    let t = text.trim_start();
    !t.is_empty() && !t.starts_with('<') && !t.starts_with("Caveat:")
}

/// `~/.claude/projects/<path with every other character as a dash>`.
fn claude_dir(project: &Path) -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    let slug: String = project
        .to_str()?
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    Some(PathBuf::from(home).join(".claude/projects").join(slug))
}

/// One prompt a person typed, and its text lowercased for matching (the hit's own
/// text is cut to `MAX_TEXT`; a match may lie past the cut).
struct Prompt {
    hit: TranscriptHit,
    lower: String,
}

fn prompt(agent: &str, session: Option<String>, ts: &str, said: &str) -> Prompt {
    Prompt {
        hit: TranscriptHit {
            agent: agent.into(),
            session,
            ts: ts.into(),
            text: said.trim().chars().take(MAX_TEXT).collect(),
        },
        lower: said.to_lowercase(),
    }
}

/// What one session log holds for search: the folder it ran in (Codex only; Claude's
/// logs are already grouped by folder) and every prompt a person typed, oldest first.
#[derive(Default)]
struct Session {
    cwd: Option<String>,
    prompts: Vec<Prompt>,
}

/// Claude Code writes one file per session, already grouped by folder, so every
/// `{"type":"user"}` line with string content is a prompt of this project's.
fn claude_prompts(text: &str) -> Vec<Prompt> {
    let mut out = Vec::new();
    for line in text.lines() {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        if v.get("type").and_then(|t| t.as_str()) != Some("user") {
            continue;
        }
        let Some(t) = v.pointer("/message/content").and_then(|c| c.as_str()) else { continue };
        if !typed_by_a_person(t) {
            continue;
        }
        let session = v.get("sessionId").and_then(|s| s.as_str()).map(str::to_string);
        out.push(prompt("claude", session, v.get("timestamp").and_then(|s| s.as_str()).unwrap_or_default(), t));
    }
    out
}

/// Codex keeps every session in one tree, so the folder comes from the `session_meta`
/// line at the head of the file and the prompts from its tail.
fn codex_session(path: &Path) -> Session {
    use std::io::{BufRead, BufReader};
    let Ok(f) = std::fs::File::open(path) else { return Session::default() };
    let mut first = String::new();
    if BufReader::new(f).read_line(&mut first).is_err() {
        return Session::default();
    }
    let Ok(meta) = serde_json::from_str::<serde_json::Value>(&first) else { return Session::default() };
    let Some(cwd) = meta.pointer("/payload/cwd").and_then(|c| c.as_str()) else { return Session::default() };
    let session = meta.pointer("/payload/session_id").and_then(|s| s.as_str()).map(str::to_string);
    let Some(text) = tail_text(path) else { return Session::default() };

    let mut prompts = Vec::new();
    for line in text.lines() {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        if v.pointer("/payload/role").and_then(|r| r.as_str()) != Some("user") {
            continue;
        }
        let Some(parts) = v.pointer("/payload/content").and_then(|c| c.as_array()) else { continue };
        let said: String = parts.iter().filter_map(|p| p.get("text").and_then(|t| t.as_str())).collect();
        if !typed_by_a_person(&said) {
            continue;
        }
        prompts.push(prompt("codex", session.clone(), v.get("timestamp").and_then(|s| s.as_str()).unwrap_or_default(), &said));
    }
    Session { cwd: Some(cwd.to_string()), prompts }
}

/// Up to `MAX_PER_SESSION` of `session`'s prompts that contain `needle`, so one long
/// conversation cannot fill the list.
fn pick(session: &Session, needle: &str, out: &mut Vec<TranscriptHit>) {
    let found = session.prompts.iter().filter(|p| p.lower.contains(needle));
    out.extend(found.take(MAX_PER_SESSION).map(|p| p.hit.clone()));
}

/// Parsed sessions by path, with the mtime and size they were read at. Every keystroke
/// in the search box asks again, and all but the live session are the same files as
/// last time: up to 200 MB of reading and JSON parsing each, without this.
type SessionCache = std::collections::HashMap<PathBuf, (std::time::SystemTime, u64, std::sync::Arc<Session>)>;
static SESSIONS: std::sync::LazyLock<std::sync::Mutex<SessionCache>> = std::sync::LazyLock::new(Default::default);

fn cached(path: &Path, read: impl FnOnce() -> Session) -> std::sync::Arc<Session> {
    let stamp = std::fs::metadata(path).ok().and_then(|m| Some((m.modified().ok()?, m.len())));
    if let Some((mtime, len)) = stamp {
        if let Some((m, l, s)) = SESSIONS.lock().unwrap().get(path) {
            if *m == mtime && *l == len {
                return s.clone();
            }
        }
    }
    let s = std::sync::Arc::new(read());
    if let Some((mtime, len)) = stamp {
        SESSIONS.lock().unwrap().insert(path.to_path_buf(), (mtime, len, s.clone()));
    }
    s
}

/// Prompts the user typed to an agent in `project`, newest session first.
/// Case-insensitive literal; never an error, because a missing or changed log is "no hits".
pub fn transcripts(project: &Path, query: &str) -> Vec<TranscriptHit> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() || needle.len() > MAX_QUERY {
        return Vec::new();
    }
    let claude = claude_dir(project).map(|d| newest_sessions(&d)).unwrap_or_default();
    let codex = super::usage::codex_home().map(|d| newest_sessions(&d.join("sessions"))).unwrap_or_default();

    let mut hits = Vec::new();
    for path in &claude {
        if hits.len() >= MAX_TRANSCRIPT_HITS {
            break;
        }
        let s = cached(path, || Session { cwd: None, prompts: tail_text(path).map(|t| claude_prompts(&t)).unwrap_or_default() });
        pick(&s, &needle, &mut hits);
    }
    for path in &codex {
        if hits.len() >= MAX_TRANSCRIPT_HITS {
            break;
        }
        let s = cached(path, || codex_session(path));
        if s.cwd.as_deref() == project.to_str() {
            pick(&s, &needle, &mut hits);
        }
    }
    // Only sessions still among the newest are worth keeping; the rest fell off the list.
    SESSIONS.lock().unwrap().retain(|p, _| claude.contains(p) || codex.contains(p));
    hits.truncate(MAX_TRANSCRIPT_HITS);
    hits
}

#[tauri::command]
pub async fn terminal_transcripts(path: String, query: String) -> Result<Vec<TranscriptHit>, String> {
    tauri::async_runtime::spawn_blocking(move || transcripts(&PathBuf::from(path), &query))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn terminal_search(path: String, query: String, opts: Option<Opts>) -> Result<Vec<Hit>, String> {
    let opts = opts.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || search(&std::path::PathBuf::from(path), &query, opts))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_grep_lines_and_keeps_colons_in_the_text() {
        let hits = parse("./src/a.ts:12:  const x: number = 1\nREADME.md:3:title\n");
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0], Hit { path: "src/a.ts".into(), line: 12, text: "const x: number = 1".into() });
        assert_eq!(hits[1].path, "README.md");
    }

    #[test]
    fn skips_lines_that_are_not_hits_and_caps_the_text() {
        assert!(parse("binary file matches\n").is_empty());
        assert!(parse("a.ts:notanumber:x\n").is_empty());
        assert!(parse(":1:x\n").is_empty());
        let long = format!("a.ts:1:{}\n", "x".repeat(1000));
        assert_eq!(parse(&long)[0].text.chars().count(), MAX_TEXT);
    }

    #[test]
    fn caps_the_number_of_hits() {
        let many: String = (1..=MAX_HITS + 50).map(|i| format!("a.ts:{i}:hit\n")).collect();
        assert_eq!(parse(&many).len(), MAX_HITS);
    }

    #[test]
    fn an_empty_query_is_no_hits_and_a_huge_one_is_refused() {
        let dir = std::env::temp_dir();
        assert_eq!(search(&dir, "   ", Opts::default()).unwrap(), Vec::new());
        assert!(search(&dir, &"x".repeat(MAX_QUERY + 1), Opts::default()).is_err());
    }

    fn claude_hits(text: &str, needle: &str, out: &mut Vec<TranscriptHit>) {
        pick(&Session { cwd: None, prompts: claude_prompts(text) }, needle, out);
    }

    fn codex_hits(path: &Path, project: &Path, needle: &str, out: &mut Vec<TranscriptHit>) {
        let s = codex_session(path);
        if s.cwd.as_deref() == project.to_str() {
            pick(&s, needle, out);
        }
    }

    /// A session read once is not read again until it changes.
    #[test]
    fn a_session_is_parsed_once_until_it_changes() {
        let path = std::env::temp_dir().join(format!("mdt-session-cache-{}.jsonl", std::process::id()));
        std::fs::write(&path, "one\n").unwrap();
        let reads = std::cell::Cell::new(0);
        let read = || {
            reads.set(reads.get() + 1);
            Session::default()
        };
        cached(&path, read);
        cached(&path, read);
        assert_eq!(reads.get(), 1);
        std::fs::write(&path, "one\ntwo\n").unwrap();
        cached(&path, read);
        assert_eq!(reads.get(), 2, "a grown log is read again");
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn reads_the_prompts_a_person_typed_to_claude_and_skips_injected_context() {
        let log = concat!(
            r#"{"type":"user","timestamp":"2026-12-01T10:00:00Z","sessionId":"abc-1","message":{"content":"fix the Needle bug"}}"#, "\n",
            r#"{"type":"user","timestamp":"2026-12-01T10:01:00Z","sessionId":"abc-1","message":{"content":"<system-reminder>needle</system-reminder>"}}"#, "\n",
            r#"{"type":"assistant","timestamp":"2026-12-01T10:02:00Z","message":{"content":"needle"}}"#, "\n",
            r#"{"type":"user","timestamp":"2026-12-01T10:03:00Z","sessionId":"abc-1","message":{"content":[{"type":"tool_result","content":"needle"}]}}"#, "\n",
            "not json at all\n",
        );
        let mut hits = Vec::new();
        claude_hits(log, "needle", &mut hits);
        assert_eq!(hits.len(), 1, "{hits:?}");
        assert_eq!(hits[0], TranscriptHit {
            agent: "claude".into(),
            session: Some("abc-1".into()),
            ts: "2026-12-01T10:00:00Z".into(),
            text: "fix the Needle bug".into(),
        });
        // A query that matches nothing, and a cap so one conversation cannot fill the list.
        let mut none = Vec::new();
        claude_hits(log, "haystack", &mut none);
        assert!(none.is_empty());
        let many: String = (0..MAX_PER_SESSION + 5)
            .map(|i| format!("{{\"type\":\"user\",\"sessionId\":\"s\",\"message\":{{\"content\":\"needle {i}\"}}}}\n"))
            .collect();
        let mut capped = Vec::new();
        claude_hits(&many, "needle", &mut capped);
        assert_eq!(capped.len(), MAX_PER_SESSION);
    }

    #[test]
    fn a_codex_rollout_is_read_only_for_the_folder_it_belongs_to() {
        let dir = std::env::temp_dir().join(format!("mdt-transcripts-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mine = dir.join("mine.jsonl");
        let theirs = dir.join("theirs.jsonl");
        let body = concat!(
            r#"{"timestamp":"2026-12-01T09:00:00Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"about the Needle"}]}}"#, "\n",
            r#"{"timestamp":"2026-12-01T09:01:00Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"needle"}]}}"#, "\n",
        );
        std::fs::write(&mine, format!("{}\n{body}", r#"{"type":"session_meta","payload":{"session_id":"sess-9","cwd":"/tmp/project-a"}}"#)).unwrap();
        std::fs::write(&theirs, format!("{}\n{body}", r#"{"type":"session_meta","payload":{"session_id":"sess-8","cwd":"/tmp/project-b"}}"#)).unwrap();

        let mut hits = Vec::new();
        codex_hits(&mine, Path::new("/tmp/project-a"), "needle", &mut hits);
        assert_eq!(hits.len(), 1, "{hits:?}");
        assert_eq!((hits[0].agent.as_str(), hits[0].session.as_deref()), ("codex", Some("sess-9")));
        assert_eq!(hits[0].text, "about the Needle");

        // Another folder's session, and a file that is not a rollout, are both no hits.
        let mut other = Vec::new();
        codex_hits(&theirs, Path::new("/tmp/project-a"), "needle", &mut other);
        codex_hits(&dir.join("gone.jsonl"), Path::new("/tmp/project-a"), "needle", &mut other);
        std::fs::write(&theirs, "junk\n").unwrap();
        codex_hits(&theirs, Path::new("/tmp/project-a"), "needle", &mut other);
        std::fs::remove_dir_all(&dir).ok();
        assert!(other.is_empty(), "{other:?}");
    }

    #[test]
    fn transcripts_of_a_folder_nobody_has_worked_in_are_empty_not_an_error() {
        assert!(transcripts(Path::new("/tmp/mdt-no-such-project"), "needle").is_empty());
        // An empty or oversized query does not go looking at all.
        assert!(transcripts(Path::new("/tmp"), "  ").is_empty());
        assert!(transcripts(Path::new("/tmp"), &"x".repeat(MAX_QUERY + 1)).is_empty());
    }

    #[test]
    fn the_claude_folder_is_the_project_path_with_every_other_character_dashed() {
        let dir = claude_dir(Path::new("/Users/max/Works/first-day/mydevtools")).unwrap();
        assert!(dir.ends_with("-Users-max-Works-first-day-mydevtools"), "{}", dir.display());
    }

    #[test]
    fn finds_a_literal_in_a_real_folder() {
        let dir = std::env::temp_dir().join(format!("mdt-search-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.txt"), "alpha\nNeedle here\n").unwrap();
        // git grep needs a repo; rg does not. Make one so the fallback is covered too.
        let _ = std::process::Command::new("git").arg("init").current_dir(&dir).output();
        let _ = std::process::Command::new("git").args(["add", "-A"]).current_dir(&dir).output();
        let hits = search(&dir, "Needle", Opts::default()).unwrap();
        // Case-sensitive by default; the toggle finds it, and a regex matches what a literal cannot.
        let missed = search(&dir, "needle", Opts::default()).unwrap();
        let cased = search(&dir, "needle", Opts { ignore_case: true, regex: false }).unwrap();
        let re = search(&dir, "n[e]+dle", Opts { ignore_case: true, regex: true }).unwrap();
        let re_literal = search(&dir, "n[e]+dle", Opts::default()).unwrap();
        std::fs::remove_dir_all(&dir).ok();
        assert_eq!(hits.len(), 1, "{hits:?}");
        assert_eq!((hits[0].line, hits[0].text.as_str()), (2, "Needle here"));
        assert!(missed.is_empty(), "{missed:?}");
        assert_eq!(cased.len(), 1, "{cased:?}");
        assert_eq!(re.len(), 1, "{re:?}");
        assert!(re_literal.is_empty(), "a regex typed into a literal search matches nothing");
    }
}
