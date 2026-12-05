//! Running a project's checks (`pnpm test`, `cargo clippy`) outside a pane.
//!
//! A check is one of the project's saved commands marked `check`. It runs in the
//! task's own folder, keeps the last few lines of what it printed, and reports an
//! exit code — that is the whole contract. It is not a pane: nothing is attached
//! to a terminal, nothing is interactive, and it is given no vault environment.
//! A check that needs secrets is a command the user runs in a pane instead.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;

/// A check that has not finished in ten minutes is hung, not slow.
const TIMEOUT: Duration = Duration::from_secs(600);
const POLL: Duration = Duration::from_millis(100);
/// Lines of output kept. Enough for a test runner's summary and the first failure.
const LINES: usize = 40;
/// A single line longer than this is a progress bar or a minified blob.
const LINE_MAX: usize = 2_000;

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    /// Exit code; -1 when the command was killed or left no code.
    pub code: i32,
    pub ms: u64,
    /// Last [`LINES`] lines of stdout and stderr, in the order they were read.
    pub tail: String,
    /// True when the timeout killed it, so a row can say so instead of "failed".
    pub timed_out: bool,
}

pub fn run(cwd: &Path, command: &str) -> Result<CheckResult, String> {
    run_with(cwd, command, TIMEOUT)
}

pub fn run_with(cwd: &Path, command: &str, timeout: Duration) -> Result<CheckResult, String> {
    if command.trim().is_empty() {
        return Err("nothing to run".into());
    }
    if !cwd.is_dir() {
        return Err("that folder is gone".into());
    }
    // A login shell, like a pane: a check written for this project expects the
    // PATH the user's own shell has (nvm, mise, asdf), not the app's.
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let mut child = std::process::Command::new(&shell)
        .arg("-lc")
        .arg(command)
        .current_dir(cwd)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;

    // Both pipes are drained while the command runs. Reading after it exits would
    // deadlock the moment a test runner fills a pipe buffer, which they all do.
    let tail = Arc::new(Mutex::new(VecDeque::<String>::with_capacity(LINES)));
    let mut readers = Vec::new();
    for pipe in [child.stdout.take().map(Pipe::Out), child.stderr.take().map(Pipe::Err)] {
        let Some(pipe) = pipe else { continue };
        let tail = Arc::clone(&tail);
        readers.push(std::thread::spawn(move || {
            let reader: Box<dyn BufRead> = match pipe {
                Pipe::Out(o) => Box::new(BufReader::new(o)),
                Pipe::Err(e) => Box::new(BufReader::new(e)),
            };
            for line in reader.split(b'\n') {
                let Ok(bytes) = line else { break };
                let mut text = String::from_utf8_lossy(&bytes).trim_end_matches('\r').to_string();
                if text.len() > LINE_MAX {
                    text.truncate(LINE_MAX);
                }
                let mut t = tail.lock().unwrap();
                if t.len() == LINES {
                    t.pop_front();
                }
                t.push_back(text);
            }
        }));
    }

    let start = Instant::now();
    let (code, timed_out) = loop {
        match child.try_wait() {
            Ok(Some(s)) => break (s.code().unwrap_or(-1), false),
            Ok(None) => {}
            Err(e) => return Err(e.to_string()),
        }
        if start.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            break (-1, true);
        }
        std::thread::sleep(POLL);
    };
    // The pipes close with the process, killed or not, so neither thread can hang.
    for r in readers {
        let _ = r.join();
    }
    let lines = tail.lock().unwrap();
    Ok(CheckResult {
        code,
        ms: start.elapsed().as_millis() as u64,
        tail: lines.iter().cloned().collect::<Vec<_>>().join("\n"),
        timed_out,
    })
}

enum Pipe {
    Out(std::process::ChildStdout),
    Err(std::process::ChildStderr),
}

#[tauri::command]
pub async fn terminal_run_check(cwd: String, command: String) -> Result<CheckResult, String> {
    tauri::async_runtime::spawn_blocking(move || run(Path::new(&cwd), &command))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_last_lines_and_the_exit_code() {
        let dir = std::env::temp_dir();
        let r = run(&dir, "for i in $(seq 1 100); do echo line$i; done; echo oops 1>&2; exit 3").unwrap();
        assert_eq!(r.code, 3);
        assert!(!r.timed_out);
        let lines: Vec<_> = r.tail.lines().collect();
        assert_eq!(lines.len(), LINES);
        // The tail, not the head: the end of a failing run is the part worth reading.
        assert!(lines.contains(&"line100"), "{lines:?}");
        assert!(!lines.contains(&"line1"));
        // stderr is kept too; a check that only writes there would otherwise look silent.
        assert!(r.tail.contains("oops"));
    }

    #[test]
    fn a_hung_check_is_killed_and_says_so() {
        // The timeout has to outlast a login shell's startup, or the kill lands
        // before `echo` runs: on a loaded CI runner `bash -l` alone can take
        // longer than a few hundred ms.
        let r = run_with(&std::env::temp_dir(), "echo starting; sleep 30", Duration::from_secs(3)).unwrap();
        assert!(r.timed_out);
        assert_eq!(r.code, -1);
        assert!(r.tail.contains("starting"));
        assert!(r.ms < 10_000, "killed, not waited out: {}", r.ms);
    }

    /// A worktree teardown is this with a 60 s cap: it has to run in the folder it was
    /// given, because that is the only thing the command knows about.
    #[test]
    fn a_command_runs_in_the_folder_it_was_given() {
        let dir = std::env::temp_dir().join(format!("mdt-checks-cwd-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let r = run_with(&dir, "pwd", Duration::from_secs(10)).unwrap();
        assert_eq!(r.code, 0);
        // macOS reports /private/var for /var, so compare what the shell itself resolves.
        let want = std::fs::canonicalize(&dir).unwrap();
        assert_eq!(std::fs::canonicalize(r.tail.trim()).unwrap(), want, "{}", r.tail);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_command_with_nothing_in_it_is_refused() {
        assert!(run(&std::env::temp_dir(), "   ").is_err());
        assert!(run(Path::new("/no/such/folder"), "true").is_err());
    }
}
