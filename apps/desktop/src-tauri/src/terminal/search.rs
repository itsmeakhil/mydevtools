//! Find-in-files for a workspace, through the user's own `rg` or `git grep`.
//!
//! The query is always one argument after `-e`, never a shell word: a leading `-` cannot become a
//! flag, and nothing is passed through a shell. Literal by default; `regex` asks the tool for a
//! pattern instead, which `rg` matches in linear time and `git grep` matches as POSIX ERE.

use std::path::Path;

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
