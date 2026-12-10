use super::notify;
use super::pty::TerminalState;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum TermStatus {
    Idle,
    Running,
    /// Blocked on the user (permission prompt, question, error).
    Waiting,
    /// Finished a turn; ready for review.
    Done,
}

impl TermStatus {
    /// Waiting or Done: counts toward the badge, notifies, cleared by looking at the pane.
    pub fn needs_you(self) -> bool {
        matches!(self, Self::Waiting | Self::Done)
    }
}

#[derive(Deserialize, Debug)]
pub struct HookMsg {
    pub token: String,
    pub terminal_id: String,
    pub event: String,
    #[serde(default)]
    pub payload: Value,
}

pub fn parse_line(line: &str, token: &str) -> Option<HookMsg> {
    let m: HookMsg = serde_json::from_str(line.trim()).ok()?;
    (m.token == token).then_some(m)
}

/// A tool an agent started, as its hook reported it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct ToolFact {
    pub name: String,
    /// The one field of the tool's input worth showing (a command, a path, a description).
    pub detail: Option<String>,
}

/// What a hook said about the turn beyond its status: what the agent was asked, what it runs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AgentFact {
    Prompt(String),
    Tool(ToolFact),
}

/// Stored lengths. A prompt is shown as one line; a tool input can hold a whole file.
pub const PROMPT_MAX: usize = 400;
pub const DETAIL_MAX: usize = 2000;

/// Fields of `tool_input` worth showing, most specific first. Everything else is dropped:
/// nothing else is both short and safe to show for every tool.
const TOOL_DETAIL_KEYS: &[&str] = &["command", "file_path", "description"];

impl AgentFact {
    /// Payload for `terminal://agent-fact`.
    pub fn to_event(&self, id: &str) -> Value {
        match self {
            Self::Prompt(text) => json!({"id": id, "kind": "prompt", "text": text}),
            Self::Tool(t) => json!({"id": id, "kind": "tool", "name": t.name, "detail": t.detail}),
        }
    }
}

/// `s` trimmed and cut to at most `max` bytes on a char boundary (… when cut).
pub fn clip(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.len() <= max {
        return s.to_string();
    }
    let mut end = max.saturating_sub(3);
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", s[..end].trim_end())
}

/// What a hook event says about the turn, if anything. An oversized payload the shim
/// replaced with `{}` (or any unknown shape) yields no fact, never an error.
pub fn fact_for(event: &str, payload: &Value) -> Option<AgentFact> {
    let text = |v: &Value, k: &str| {
        v.get(k)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    match event {
        "claude-UserPromptSubmit" => Some(AgentFact::Prompt(text(payload, "prompt")?)),
        "claude-PreToolUse" => {
            let name = text(payload, "tool_name")?;
            let input = payload.get("tool_input");
            let detail = input.and_then(|i| TOOL_DETAIL_KEYS.iter().find_map(|k| text(i, k)));
            Some(AgentFact::Tool(ToolFact { name, detail }))
        }
        _ => None,
    }
}

/// Who reported a status. A program reporting about itself (hooks, OSC 7501) is the most
/// precise; the shell (OSC 133) knows only run/prompt; the screen reader guesses.
#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Shell,
    Program,
    Screen,
}

/// States a program source can report; while it is active, the screen reader may only fill the rest.
pub const ALL_STATES: &[TermStatus] = &[TermStatus::Idle, TermStatus::Running, TermStatus::Waiting, TermStatus::Done];

pub fn status_for(event: &str) -> Option<TermStatus> {
    match event {
        "claude-UserPromptSubmit" | "claude-PreToolUse" => Some(TermStatus::Running),
        "claude-Notification" => Some(TermStatus::Waiting),
        "claude-Stop" => Some(TermStatus::Done),
        "claude-SessionEnd" => Some(TermStatus::Idle),
        // Codex's `notify` only fires when a turn ends; approvals still come from the screen.
        "codex-agent-turn-complete" => Some(TermStatus::Done),
        _ => None,
    }
}

/// States the program behind a hook event reports itself (the screen reader fills the rest).
pub fn covers_for(event: &str) -> Option<&'static [TermStatus]> {
    if event.starts_with("claude-") {
        Some(ALL_STATES)
    } else if event.starts_with("codex-") {
        Some(&[TermStatus::Done])
    } else {
        None
    }
}

#[derive(Debug, PartialEq)]
pub struct Transition {
    pub id: String,
    pub status: TermStatus,
    /// Entered Waiting or Done (from anything else, or switched between the two).
    pub entered_waiting: bool,
    pub source: Source,
}

/// Shell prompt/exec status arrives in-band as OSC 133 (see `osc.rs`), so it is
/// ordered with the output; only Claude's hooks come over the socket.
#[derive(Default)]
pub struct StatusMap {
    status: HashMap<String, TermStatus>,
    /// Per pane: the states an active program source reports itself (cleared at the next shell prompt).
    covers: HashMap<String, &'static [TermStatus]>,
    /// Who set each pane's current status.
    by: HashMap<String, Source>,
    /// When the program last reported Done (a spinner left on screen just after is stale).
    done_at: HashMap<String, Instant>,
}

/// After a program's Done, the screen's Running is taken as a stale spinner for this long.
const AFTER_DONE: Duration = Duration::from_secs(2);

impl StatusMap {
    /// Tests' shorthand for a program-sourced status; the app goes through `apply_from`.
    #[cfg(test)]
    pub fn apply(&mut self, id: &str, s: TermStatus) -> Option<Transition> {
        self.apply_inner(id, s, Source::Program)
    }

    fn apply_inner(&mut self, id: &str, s: TermStatus, source: Source) -> Option<Transition> {
        self.by.insert(id.to_string(), source);
        let prev = self.status.insert(id.to_string(), s);
        (prev != Some(s)).then(|| Transition { id: id.to_string(), status: s, entered_waiting: s.needs_you(), source })
    }

    /// A program source (hooks, OSC 7501) started reporting these states for pane `id`.
    pub fn set_program_covers(&mut self, id: &str, covers: &'static [TermStatus]) {
        self.covers.insert(id.to_string(), covers);
    }

    /// Arbitration: the program owns what it reports, the screen fills the rest, and the shell
    /// defers to an active program until its next prompt (which ends the program's claims).
    pub fn apply_from(&mut self, id: &str, source: Source, s: TermStatus) -> Option<Transition> {
        self.apply_from_at(id, source, s, Instant::now())
    }

    /// `apply_from` at time `now`. A program covering only some states (Codex: Done) leaves
    /// the screen to report the rest, so the screen may also end a status it set itself.
    pub fn apply_from_at(&mut self, id: &str, source: Source, s: TermStatus, now: Instant) -> Option<Transition> {
        let covered = self.covers.get(id).copied();
        if source == Source::Program && s == TermStatus::Done {
            self.done_at.insert(id.to_string(), now);
        }
        // The screen detector reports edges only: any non-Running reading means the old turn's
        // spinner is gone, so the next Running is a new turn and must not be dropped.
        if source == Source::Screen && s != TermStatus::Running {
            self.done_at.remove(id);
        }
        let just_done = self.done_at.get(id).is_some_and(|t| now.saturating_duration_since(*t) < AFTER_DONE);
        match source {
            Source::Screen if s == TermStatus::Running && just_done => None,
            Source::Screen if covered.is_some_and(|c| c.contains(&s)) && self.by.get(id) != Some(&Source::Screen) => None,
            Source::Shell if s == TermStatus::Idle => {
                self.covers.remove(id);
                self.done_at.remove(id);
                self.apply_inner(id, s, source)
            }
            Source::Shell if covered.is_some() => None,
            _ => self.apply_inner(id, s, source),
        }
    }

    /// Input went to pane `id` (ctl send, the user typing): new work may start, so a Running
    /// read from the screen is no longer taken as the last turn's leftover spinner.
    pub fn new_input(&mut self, id: &str) {
        self.done_at.remove(id);
    }

    /// The user looked at the pane: it no longer needs them.
    pub fn clear_waiting(&mut self, id: &str) -> Option<Transition> {
        self.status
            .get(id)
            .is_some_and(|s| s.needs_you())
            .then(|| self.apply_inner(id, TermStatus::Idle, Source::Shell))?
    }

    /// Forget a terminal that was killed or exited; `Some` (as Idle) if it had a status.
    pub fn remove(&mut self, id: &str) -> Option<Transition> {
        self.covers.remove(id);
        self.by.remove(id);
        self.done_at.remove(id);
        self.status.remove(id).map(|_| Transition {
            id: id.to_string(),
            status: TermStatus::Idle,
            entered_waiting: false,
            source: Source::Shell,
        })
    }

    pub fn waiting_count(&self) -> usize {
        self.status
            .values()
            .filter(|s| s.needs_you())
            .count()
    }

    pub fn get(&self, id: &str) -> Option<TermStatus> {
        self.status.get(id).copied()
    }

    pub fn snapshot(&self) -> HashMap<String, TermStatus> {
        self.status.clone()
    }
}

/// Apply a hook event only while its terminal has a live session: backgrounded hooks
/// of a killed/exited pane can arrive after `remove` and would resurrect its status.
/// Checked under the statuses lock; `forget` runs after exit is marked, so no race.
pub fn apply_if_live(state: &TerminalState, m: &HookMsg) -> Option<Transition> {
    apply_status_if_live(state, &m.terminal_id, Source::Program, status_for(&m.event)?, covers_for(&m.event))
}

/// Same guard for status read from the PTY output (a kill can race the reader thread).
/// `covers`: for a program source, the states it reports itself.
pub fn apply_status_if_live(
    state: &TerminalState,
    id: &str,
    source: Source,
    s: TermStatus,
    covers: Option<&'static [TermStatus]>,
) -> Option<Transition> {
    let mut statuses = state.statuses.lock().unwrap();
    if !state.is_live(id) {
        return None;
    }
    if let Some(c) = covers {
        statuses.set_program_covers(id, c);
    }
    let t = statuses.apply_from(id, source, s)?;
    state.status_changed(id, t.status);
    // An agent's turn is starting: snapshot the worktree so the turn can be undone.
    if t.status == TermStatus::Running {
        if let Ok(sess) = state.get(id) {
            if sess.agent().is_some() {
                super::checkpoint::take_async(sess.cwd(), id.to_string());
            }
        }
    }
    Some(t)
}

/// AF_UNIX paths are capped (~104 bytes on macOS); fall back to a short /tmp dir.
pub fn socket_path(data_dir: &Path, uid: u32) -> PathBuf {
    let p = data_dir.join("terminal").join("hooks.sock");
    if p.as_os_str().len() <= 100 {
        return p;
    }
    PathBuf::from(format!("/tmp/mdt-{uid}")).join("hooks.sock")
}

/// Create `dir` if needed and require it to be ours and 0700 (it may be a shared /tmp path).
#[cfg(unix)]
fn ensure_private_dir(dir: &Path, uid: u32) -> Result<(), String> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    std::fs::create_dir_all(dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    let meta = std::fs::metadata(dir).map_err(|e| e.to_string())?;
    if meta.uid() != uid {
        return Err(format!("{} is not owned by uid {uid}", dir.display()));
    }
    if meta.mode() & 0o777 != 0o700 {
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))
            .map_err(|e| format!("chmod {}: {e}", dir.display()))?;
    }
    Ok(())
}

/// Bind a 0600 socket at `path` (replacing a stale one) in a private, owned directory.
#[cfg(unix)]
pub fn bind_private(path: &Path) -> Result<tokio::net::UnixListener, String> {
    use std::os::unix::fs::PermissionsExt;
    if let Some(dir) = path.parent() {
        ensure_private_dir(dir, unsafe { libc::getuid() })?;
    }
    let _ = std::fs::remove_file(path);
    let listener = tokio::net::UnixListener::bind(path)
        .map_err(|e| format!("bind {}: {e}", path.display()))?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
        .map_err(|e| format!("chmod socket: {e}"))?;
    Ok(listener)
}

#[cfg(unix)]
pub async fn serve(
    path: PathBuf,
    token: String,
    on_msg: impl Fn(HookMsg) + Send + Sync + 'static,
) -> Result<(), String> {
    use std::time::Duration;
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};

    let listener = bind_private(&path)?;
    let on_msg = Arc::new(on_msg);
    let token = Arc::new(token);
    loop {
        let stream = match listener.accept().await {
            Ok((s, _)) => s,
            Err(e) => {
                eprintln!("terminal hook accept failed: {e}");
                tokio::time::sleep(Duration::from_millis(50)).await;
                continue;
            }
        };
        let (on_msg, token) = (on_msg.clone(), token.clone());
        tokio::spawn(async move {
            // Bounded: 64 KiB and 5 s per connection; lines() yields a final unterminated line too.
            let read = async {
                let mut lines = BufReader::new(stream.take(64 * 1024)).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if let Some(m) = parse_line(&line, &token) {
                        on_msg(m);
                    }
                }
            };
            let _ = tokio::time::timeout(Duration::from_secs(5), read).await;
        });
    }
}

#[cfg(not(unix))]
pub async fn serve(
    _: PathBuf,
    _: String,
    _: impl Fn(HookMsg) + Send + Sync + 'static,
) -> Result<(), String> {
    Ok(())
}

/// Emit `terminal://status` and update badge/notification for a transition.
/// `cmd`: set when a long shell command's end caused it.
pub fn publish(app: &AppHandle, t: &Transition, message: Option<&str>, cmd: Option<super::osc::CmdEnd>) {
    let _ = app.emit(
        "terminal://status",
        json!({"id": t.id, "status": t.status, "message": message, "command": cmd, "source": t.source}),
    );
    notify::on_transition(t, message, cmd, app);
}

/// Spawn the hook server for this launch (call from `setup`); returns the socket path.
pub fn start(app: &AppHandle, data_dir: &Path, state: Arc<TerminalState>) -> PathBuf {
    #[cfg(unix)]
    let uid = unsafe { libc::getuid() };
    #[cfg(not(unix))]
    let uid = 0;
    let (path, token, app) = (socket_path(data_dir, uid), state.token.clone(), app.clone());
    let ret = path.clone();
    tauri::async_runtime::spawn(async move {
        let r = serve(path, token, move |m| {
            if let Ok(s) = state.get(&m.terminal_id) {
                if let Some(sid) = m.payload.get("session_id").and_then(Value::as_str) {
                    *s.agent_session.lock().unwrap() = Some(sid.to_string());
                }
                // Facts go out even when the status does not change (a second tool in one turn).
                if let Some(f) = fact_for(&m.event, &m.payload) {
                    let _ = app.emit("terminal://agent-fact", s.record_fact(f).to_event(&m.terminal_id));
                }
            }
            let t = apply_if_live(&state, &m);
            if let Some(t) = t {
                let msg = (m.event == "claude-Notification")
                    .then(|| m.payload.get("message").and_then(Value::as_str))
                    .flatten();
                publish(&app, &t, msg, None);
            }
        })
        .await;
        if let Err(e) = r {
            eprintln!("terminal hook server disabled: {e}");
        }
    });
    ret
}

#[tauri::command]
pub fn terminal_statuses(state: State<'_, Arc<TerminalState>>) -> HashMap<String, TermStatus> {
    state.statuses.lock().unwrap().snapshot()
}

/// Facts for every live pane, replayed after a webview reload (like `terminal_statuses`).
#[tauri::command]
pub fn terminal_agent_facts(state: State<'_, Arc<TerminalState>>) -> HashMap<String, super::pty::AgentFacts> {
    state
        .all()
        .into_iter()
        .filter_map(|(id, s)| {
            let f = s.facts();
            (f != Default::default()).then_some((id, f))
        })
        .collect()
}

#[tauri::command]
pub fn terminal_clear_waiting(app: AppHandle, state: State<'_, Arc<TerminalState>>, id: String) {
    let t = state.statuses.lock().unwrap().clear_waiting(&id);
    if let Some(t) = t {
        publish(&app, &t, None, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(token: &str) -> String {
        json!({"token": token, "terminal_id": "t1", "event": "shell-prompt", "payload": {}})
            .to_string()
    }

    #[test]
    fn parse_line_rejects_bad_token() {
        assert!(parse_line(&line("bad"), "good").is_none());
        assert!(parse_line("not json", "good").is_none());
    }

    #[test]
    fn parse_line_accepts_valid() {
        let m = parse_line(&line("good"), "good").unwrap();
        assert_eq!(
            (m.terminal_id.as_str(), m.event.as_str()),
            ("t1", "shell-prompt")
        );
    }

    #[test]
    fn status_mapping_table() {
        use TermStatus::*;
        for (e, s) in [
            ("claude-UserPromptSubmit", Running),
            ("claude-PreToolUse", Running),
            ("claude-Notification", Waiting),
            ("claude-Stop", Done),
            ("claude-SessionEnd", Idle),
        ] {
            assert_eq!(status_for(e), Some(s), "{e}");
        }
        assert_eq!(status_for("claude-Unknown"), None);
        assert_eq!(status_for("codex-agent-turn-complete"), Some(Done));
        assert_eq!(covers_for("codex-agent-turn-complete"), Some(&[Done][..]));
        assert_eq!(covers_for("claude-Stop"), Some(ALL_STATES));
        assert_eq!(status_for("shell-prompt"), None, "prompts come in-band as OSC 133");
    }

    #[test]
    fn waiting_transition_fires_once() {
        let mut m = StatusMap::default();
        assert!(m.apply("a", TermStatus::Waiting).unwrap().entered_waiting);
        assert!(m.apply("a", TermStatus::Waiting).is_none());
        assert_eq!(m.waiting_count(), 1);
        m.apply("a", TermStatus::Running);
        assert!(m.apply("a", TermStatus::Waiting).unwrap().entered_waiting);
        let t = m.clear_waiting("a").unwrap();
        assert_eq!(t.status, TermStatus::Idle);
        assert_eq!(m.waiting_count(), 0);
        assert!(m.clear_waiting("a").is_none());
        // Done counts and clears the same way; switching blocked → done notifies again.
        assert!(m.apply("a", TermStatus::Done).unwrap().entered_waiting);
        assert_eq!(m.waiting_count(), 1);
        assert!(m.apply("a", TermStatus::Waiting).unwrap().entered_waiting);
        assert_eq!(m.clear_waiting("a").unwrap().status, TermStatus::Idle);
    }

    #[test]
    fn screen_cannot_override_program_owned_states() {
        use TermStatus::*;
        let mut m = StatusMap::default();
        m.set_program_covers("a", &[Running, Done]);
        assert_eq!(m.apply_from("a", Source::Program, Done).unwrap().source, Source::Program);
        assert!(m.apply_from("a", Source::Screen, Running).is_none(), "program owns running");
        assert_eq!(m.snapshot()["a"], Done);
        let t = m.apply_from("a", Source::Screen, Waiting).expect("program can't report blocked");
        assert_eq!((t.status, t.source), (Waiting, Source::Screen));
        assert!(m.apply_from("a", Source::Shell, Running).is_none(), "shell defers while a program reports");
        // Back at the shell prompt: the program is gone, so are its claims.
        assert_eq!(m.apply_from("a", Source::Shell, Idle).unwrap().status, Idle);
        assert_eq!(m.apply_from("a", Source::Screen, Running).unwrap().status, Running);
    }

    /// Codex reports only Done (notify hook); the screen reads its spinner for Running.
    #[test]
    fn codex_does_not_stick_at_running_after_its_turn() {
        use std::time::{Duration, Instant};
        use TermStatus::*;
        let t0 = Instant::now();
        let mut m = StatusMap::default();
        m.set_program_covers("a", &[Done]);
        assert_eq!(m.apply_from_at("a", Source::Screen, Running, t0).unwrap().status, Running);
        assert_eq!(m.apply_from_at("a", Source::Program, Done, t0).unwrap().status, Done);
        // A stale spinner still on screen just after the notify hook: not a new turn.
        assert!(m.apply_from_at("a", Source::Screen, Running, t0 + Duration::from_millis(400)).is_none());
        assert_eq!(m.get("a"), Some(Done));
        // A real new turn later shows Running again, and its end on screen is let through
        // (the screen set the current status, so it may also end it).
        let later = t0 + Duration::from_secs(3);
        assert_eq!(m.apply_from_at("a", Source::Screen, Running, later).unwrap().status, Running);
        assert_eq!(m.apply_from_at("a", Source::Screen, Done, later).unwrap().status, Done);
        // Once the program set the status, a covered screen reading is ignored again.
        assert_eq!(m.apply_from_at("a", Source::Program, Waiting, later).unwrap().status, Waiting);
        assert!(m.apply_from_at("a", Source::Screen, Done, later).is_none());
    }

    /// The screen detector is edge-triggered: a new turn's Running is reported once. When the
    /// old turn's screen is gone or new input went in, that Running must not be dropped.
    #[test]
    fn a_new_codex_turn_right_after_done_shows_running() {
        use std::time::{Duration, Instant};
        use TermStatus::*;
        let t0 = Instant::now();
        let soon = t0 + Duration::from_millis(800);
        for gone in [Idle, Done] {
            let mut m = StatusMap::default();
            m.set_program_covers("a", &[Done]);
            m.apply_from_at("a", Source::Program, Done, t0);
            // The old turn's screen settled (a covered or no-op reading still counts as evidence).
            let _ = m.apply_from_at("a", Source::Screen, gone, t0 + Duration::from_millis(400));
            assert_eq!(m.apply_from_at("a", Source::Screen, Running, soon).map(|t| t.status), Some(Running), "after screen {gone:?}");
        }
        let mut m = StatusMap::default();
        m.set_program_covers("a", &[Done]);
        m.apply_from_at("a", Source::Program, Done, t0);
        m.new_input("a"); // ctl send / the user typed the next prompt
        assert_eq!(m.apply_from_at("a", Source::Screen, Running, soon).map(|t| t.status), Some(Running));
    }

    #[test]
    fn facts_from_claude_payloads() {
        let prompt = json!({"session_id": "s", "prompt": "  fix the login bug\n"});
        assert_eq!(
            fact_for("claude-UserPromptSubmit", &prompt),
            Some(AgentFact::Prompt("fix the login bug".into()))
        );
        let tool = json!({"tool_name": "Bash", "tool_input": {"command": "npm test", "description": "run tests"}});
        assert_eq!(
            fact_for("claude-PreToolUse", &tool),
            Some(AgentFact::Tool(ToolFact { name: "Bash".into(), detail: Some("npm test".into()) }))
        );
        // `file_path` when there is no command; nothing else from the input.
        let write = json!({"tool_name": "Write", "tool_input": {"file_path": "/a/b.ts", "content": "x".repeat(9)}});
        assert_eq!(
            fact_for("claude-PreToolUse", &write),
            Some(AgentFact::Tool(ToolFact { name: "Write".into(), detail: Some("/a/b.ts".into()) }))
        );
        // A tool with no usable input is still a fact; its name is the point.
        let bare = json!({"tool_name": "TodoWrite", "tool_input": {"todos": []}});
        assert_eq!(fact_for("claude-PreToolUse", &bare), Some(AgentFact::Tool(ToolFact { name: "TodoWrite".into(), detail: None })));
        // The shim replaces an oversized payload with `{}`: no fact, no error.
        for ev in ["claude-UserPromptSubmit", "claude-PreToolUse"] {
            assert_eq!(fact_for(ev, &json!({})), None, "{ev}");
        }
        assert_eq!(fact_for("claude-UserPromptSubmit", &json!({"prompt": "   "})), None, "blank prompt");
        assert_eq!(fact_for("claude-Stop", &prompt), None, "only these two events carry facts");
        assert_eq!(fact_for("codex-agent-turn-complete", &json!({"last-assistant-message": "hi"})), None);
    }

    #[test]
    fn clip_cuts_on_a_char_boundary() {
        assert_eq!(clip("  hi  ", 10), "hi");
        assert_eq!(clip("abcdefghij", 10), "abcdefghij");
        assert_eq!(clip("abcdefghijk", 10), "abcdefg…");
        // 3-byte chars: the cut must not split one.
        let s = "ааааааааааа"; // 2 bytes each
        assert!(clip(s, 7).ends_with('…'));
        assert!(std::str::from_utf8(clip(s, 7).as_bytes()).is_ok());
    }

    #[test]
    fn facts_are_masked_clipped_and_snapshotted() {
        let st = TerminalState::default();
        let req = crate::terminal::pty::SpawnRequest {
            id: "p".into(),
            cwd: "/tmp".into(),
            cols: 80,
            rows: 24,
            mask: [("TOKEN".to_string(), "s3cr3t-value".to_string())].into_iter().collect(),
            ..Default::default()
        };
        let env = vec![("TOKEN".to_string(), "s3cr3t-value".to_string())];
        st.spawn(req, env, vec!["/bin/sh".into(), "-c".into(), "sleep 5".into()]).unwrap();
        let s = st.get("p").unwrap();
        let stored = s.record_fact(AgentFact::Prompt(format!("deploy with s3cr3t-value {}", "x".repeat(PROMPT_MAX))));
        let AgentFact::Prompt(text) = stored else { panic!("prompt") };
        assert!(!text.contains("s3cr3t-value"), "secret masked: {text}");
        assert!(text.contains("‹TOKEN›"));
        assert!(text.len() <= PROMPT_MAX, "clipped to {}", text.len());
        s.record_fact(AgentFact::Tool(ToolFact { name: "Bash".into(), detail: Some("echo s3cr3t-value".into()) }));
        let f = s.facts();
        assert_eq!(f.prompt.as_deref(), Some(text.as_str()));
        assert_eq!(f.tool.unwrap().detail.as_deref(), Some("echo ‹TOKEN›"));
        st.kill_all();
    }

    #[test]
    fn remove_drops_status() {
        let mut m = StatusMap::default();
        m.apply("a", TermStatus::Waiting);
        assert_eq!(m.remove("a").unwrap().status, TermStatus::Idle);
        assert_eq!(m.waiting_count(), 0);
        assert!(m.snapshot().is_empty());
        assert!(m.remove("a").is_none());
    }

    #[test]
    fn events_for_dead_terminals_are_dropped() {
        let st = TerminalState::default();
        let msg = |id: &str| HookMsg {
            token: "tok".into(),
            terminal_id: id.into(),
            event: "claude-Notification".into(),
            payload: json!({}),
        };
        st.statuses.lock().unwrap().apply("a", TermStatus::Waiting);
        st.statuses.lock().unwrap().remove("a");
        assert!(apply_if_live(&st, &msg("a")).is_none());
        assert_eq!(st.statuses.lock().unwrap().waiting_count(), 0);
        let req = crate::terminal::pty::SpawnRequest {
            id: "b".into(),
            cwd: "/tmp".into(),
            cols: 80,
            rows: 24,
            ..Default::default()
        };
        st.spawn(req, vec![], vec!["/bin/sh".into(), "-c".into(), "sleep 5".into()]).unwrap();
        assert!(apply_if_live(&st, &msg("b")).unwrap().entered_waiting);
        st.kill_all();
        st.statuses.lock().unwrap().remove("b");
        assert!(apply_if_live(&st, &msg("b")).is_none());
        assert_eq!(st.statuses.lock().unwrap().waiting_count(), 0);
    }

    #[test]
    fn socket_path_falls_back_when_too_long() {
        let long = PathBuf::from("a".repeat(120));
        assert_eq!(
            socket_path(&long, 501),
            PathBuf::from("/tmp/mdt-501/hooks.sock")
        );
        let short = PathBuf::from("/d");
        assert_eq!(
            socket_path(&short, 501),
            PathBuf::from("/d/terminal/hooks.sock")
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn bind_replaces_stale_socket() {
        use tokio::io::AsyncWriteExt;
        let dir = std::env::temp_dir().join(format!("mdt-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("h.sock");
        std::fs::write(&path, b"stale").unwrap();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        tokio::spawn(serve(path.clone(), "tok".into(), move |m| {
            let _ = tx.send(m.event);
        }));
        let mut stream = loop {
            if let Ok(s) = tokio::net::UnixStream::connect(&path).await {
                break s;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        };
        // no trailing newline: must still be parsed at EOF
        stream.write_all(line("tok").as_bytes()).await.unwrap();
        drop(stream);
        let ev = tokio::time::timeout(std::time::Duration::from_secs(1), rx.recv())
            .await
            .unwrap();
        assert_eq!(ev.as_deref(), Some("shell-prompt"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn oversized_and_idle_clients_do_not_stall_server() {
        use tokio::io::AsyncWriteExt;
        let dir = std::env::temp_dir().join(format!("mdt-test-big-{}", std::process::id()));
        let path = dir.join("h.sock");
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        tokio::spawn(serve(path.clone(), "tok".into(), move |m| {
            let _ = tx.send(m.event);
        }));
        let connect = || async {
            loop {
                if let Ok(s) = tokio::net::UnixStream::connect(&path).await {
                    break s;
                }
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        };
        let mut big = connect().await;
        let _ = big.write_all(&vec![b'x'; 256 * 1024]).await; // no newline
        let _idle = connect().await; // held open, silent
        let mut ok = connect().await;
        ok.write_all(line("tok").as_bytes()).await.unwrap();
        drop(ok);
        let ev = tokio::time::timeout(std::time::Duration::from_secs(1), rx.recv())
            .await
            .unwrap();
        assert_eq!(ev.as_deref(), Some("shell-prompt"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn ensure_private_dir_checks_owner_and_mode() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("mdt-test-dir-{}", std::process::id()));
        let uid = unsafe { libc::getuid() };
        ensure_private_dir(&dir, uid).unwrap();
        assert_eq!(
            std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777,
            0o700
        );
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        ensure_private_dir(&dir, uid).unwrap(); // chmods back
        assert_eq!(
            std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777,
            0o700
        );
        assert!(ensure_private_dir(&dir, uid + 1).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
