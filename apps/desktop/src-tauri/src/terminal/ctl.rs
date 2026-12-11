//! Control socket: lets an agent in one pane start and drive helper panes, and only those.
//! One JSON request line in (`{token, caller, op, ...}`), one JSON line out. Only `run` and
//! `list` act on the caller itself; every other op needs a pane the caller started.

use super::hooks::TermStatus;
use super::pty::{Session, SpawnRequest, TerminalState};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const MAX_REQUEST: u64 = 64 * 1024;
/// After answering, how long and how much of the client's leftover input is read and discarded.
const DRAIN_TIMEOUT: Duration = Duration::from_secs(2);
const DRAIN_MAX: usize = 1024 * 1024;
const OP_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_WAIT_S: u64 = 600;
const MAX_CHILDREN: usize = 4;
const TAIL_LINES: usize = 40;

#[derive(Deserialize, Default)]
#[serde(default)]
struct Req {
    token: String,
    caller: String,
    op: String,
    id: String,
    command: String,
    name: Option<String>,
    worktree: Option<String>,
    text: String,
    lines: Option<usize>,
    until: Option<String>,
    timeout_s: Option<u64>,
    /// `tool`: which tool to call, and its arguments.
    tool: Option<String>,
    args: Option<Value>,
}

/// Which groups of agent tools a project allows. Everything is off unless the user
/// turned it on, and `data` is an allow-list of connection ids, never "all".
#[derive(Deserialize, Clone, Default, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct ToolGate {
    pub data: Vec<String>,
    pub api: bool,
    pub notes: bool,
    pub tasks: bool,
}

impl ToolGate {
    pub fn allows(&self, group: &str) -> bool {
        match group {
            "data" => !self.data.is_empty(),
            "api" => self.api,
            "notes" => self.notes,
            "tasks" => self.tasks,
            _ => false,
        }
    }

    /// Is anything at all on? A project with nothing on presents an empty server.
    pub fn any(&self) -> bool {
        ["data", "api", "notes", "tasks"].iter().any(|g| self.allows(g))
    }
}

/// A tool may run a query; the app's own cap on that work is 30 s.
const TOOL_TIMEOUT: Duration = Duration::from_secs(40);
/// Largest tool result handed back to an agent. Checked here as well as in the
/// webview: an agent's context is not a place to put a megabyte of rows.
const MAX_RESULT: usize = 256 * 1024;

fn err(msg: &str) -> Value {
    json!({"error": msg})
}

/// Answer one request. Never logs: requests carry the token.
/// HMAC-SHA256 (RFC 2104) as lowercase hex. Keys the per-pane control tokens.
pub fn hmac_sha256_hex(key: &[u8], msg: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut k = [0u8; 64];
    if key.len() > 64 {
        k[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let pad = |b: u8| k.map(|x| x ^ b);
    let inner = Sha256::new().chain_update(pad(0x36)).chain_update(msg).finalize();
    let outer = Sha256::new().chain_update(pad(0x5c)).chain_update(inner).finalize();
    outer.iter().map(|b| format!("{b:02x}")).collect()
}

/// Constant-time string compare (no early exit on the first differing byte).
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub async fn handle(st: &Arc<TerminalState>, line: &str) -> Value {
    let Ok(r) = serde_json::from_str::<Req>(line) else { return err("bad request") };
    if !same(&r.token, &st.ctl_token(&r.caller)) {
        return err("bad token");
    }
    if !st.is_live(&r.caller) {
        return err("unknown caller");
    }
    let op = r.op.clone();
    if op == "tools" || op == "tool" {
        // Helpers get the tools too: the gate is the project, not the pane.
        return tools(st, r, op == "tool").await;
    }
    if op == "run" || op == "list" {
        return blocking(st, move |st| if op == "run" { run(st, r) } else { list(st, &r.caller) }).await;
    }
    if !["send", "read", "wait", "close"].contains(&op.as_str()) {
        return err("unknown op");
    }
    // Missing, foreign and own panes all look the same: no existence leak.
    let s = match st.get(&r.id) {
        Ok(s) if s.parent.as_deref() == Some(r.caller.as_str()) => s,
        _ => return err("not your pane"),
    };
    match op.as_str() {
        "wait" => {
            let until = r.until.as_deref().unwrap_or("done");
            if !["blocked", "done", "idle", "exit"].contains(&until) {
                return err("until must be blocked, done, idle or exit");
            }
            let timeout = Duration::from_secs(r.timeout_s.unwrap_or(MAX_WAIT_S).min(MAX_WAIT_S));
            wait(st, &s, &r.id, until, timeout).await
        }
        "read" => json!({"tail": s.tail(r.lines.unwrap_or(TAIL_LINES).clamp(1, 500))}),
        "send" if s.has_secret(&r.text) => err(SECRET_TEXT),
        "send" => blocking(st, move |st| {
            st.input(&r.id);
            match s.send(r.text.as_bytes()) {
                Ok(()) => json!({"ok": true}),
                Err(e) => err(&e),
            }
        })
        .await,
        _ => blocking(st, move |st| {
            st.close(&r.id);
            json!({"ok": true})
        })
        .await,
    }
}

/// Sync work (PTY writes can block, git can be slow) off the async workers, bounded to 10 s.
async fn blocking(st: &Arc<TerminalState>, f: impl FnOnce(&TerminalState) -> Value + Send + 'static) -> Value {
    let st = st.clone();
    match tokio::time::timeout(OP_TIMEOUT, tokio::task::spawn_blocking(move || f(&st))).await {
        Ok(Ok(v)) => v,
        Ok(Err(_)) => err("internal error"),
        Err(_) => err("timed out"),
    }
}

/// The caller's project and what it allows. A pane with no project allows nothing.
fn gate(st: &TerminalState, caller: &str) -> Option<(String, ToolGate)> {
    let s = st.get(caller).ok()?;
    let project = s.project_id.clone()?;
    let gate = st.tool_projects.lock().unwrap().get(&project).cloned().unwrap_or_default();
    Some((project, gate))
}

/// `tools` (list) and `tool` (call). Listing is answered here from the gate; a call
/// goes to the webview, the only side that can decrypt anything or read the app's
/// own data, and comes back as `{result}`.
async fn tools(st: &Arc<TerminalState>, r: Req, call: bool) -> Value {
    let Some((project, gate)) = gate(st, &r.caller) else { return err("no project for this pane") };
    if !call {
        return json!({"tools": super::mcp::listing(|g| gate.allows(g))});
    }
    let Some(name) = r.tool.as_deref() else { return err("tool required") };
    // An unknown tool and a tool whose group is off read the same: a project's
    // enabled groups are all an agent gets to learn.
    let Some(spec) = super::mcp::tool(name).filter(|s| gate.allows(s.group)) else {
        // A refusal at the gate never reaches the webview, so it is logged here:
        // every call an agent makes is in the log, including the ones we say no to.
        log_call(st, &project, &r.caller, name, "refused", "this project does not allow that tool");
        return err("no such tool for this project");
    };
    let Some(app) = st.app.get() else { return err("the app window is not ready") };
    let body = json!({
        "tool": spec.name,
        "group": spec.group,
        "args": r.args.clone().unwrap_or(Value::Null),
        "projectId": project,
        "pane": r.caller,
        // The webview enforces the same cap; sending it keeps the two in step.
        "maxBytes": MAX_RESULT,
        // Only the ids the user allowed, so the webview never has to guess.
        "connections": gate.data,
    });
    let asked = {
        use tauri::Manager;
        let broker = app.state::<super::broker::Broker>();
        broker.ask_value(app, "tool", body, TOOL_TIMEOUT).await
    };
    match asked {
        // The webview never answered, so it logged nothing: the log says so here. The call
        // may still be running there, and a retried write would then land twice.
        Err(e) if e == "timed out" => {
            log_call(st, &project, &r.caller, spec.name, "error", "timed out");
            err("timed out; it may still finish, so check before repeating a change")
        }
        Err(e) => err(&e),
        Ok(v) => {
            let text = v.to_string();
            if text.len() > MAX_RESULT {
                return err("result too large");
            }
            json!({"result": v})
        }
    }
}

/// One row in the agent activity log, for a call the webview never logged itself.
fn log_call(st: &TerminalState, project: &str, pane: &str, tool: &str, outcome: &str, summary: &str) {
    if let Some(app) = st.app.get() {
        use tauri::Manager;
        let _ = crate::router::agent_activity::log(
            &app.state::<crate::state::AppState>(),
            &json!({ "projectId": project, "paneId": pane, "tool": tool, "outcome": outcome, "summary": summary }),
        );
    }
}

// ponytail: one global lock makes check-then-spawn atomic; per-caller locks if run ever gets hot.
static RUN: Mutex<()> = Mutex::new(());

const SECRET_TEXT: &str = "text contains a masked secret";

fn run(st: &TerminalState, r: Req) -> Value {
    let _g = RUN.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(caller) = st.get(&r.caller) else { return err("unknown caller") };
    // One level: helpers are leaves (no fan-out trees of agents).
    if caller.parent.is_some() {
        return err("helpers can't start helpers");
    }
    let allowed = caller.project_id.as_ref().is_some_and(|p| st.spawn_projects.lock().unwrap().contains(p));
    if !allowed {
        return err("helper panes are off for this project");
    }
    if r.command.trim().is_empty() {
        return err("command required");
    }
    // Typed into the helper, an expanded secret would be echoed and saved in its shell history.
    if caller.has_secret(&r.command) {
        return err(SECRET_TEXT);
    }
    if st.children(&r.caller).iter().filter(|c| st.is_live(c)).count() >= MAX_CHILDREN {
        return err(&format!("helper limit reached ({MAX_CHILDREN})"));
    }
    let cwd = match &r.worktree {
        Some(task) => match super::git::worktree_add(Path::new(&caller.cwd()), task, Default::default()) {
            Ok(w) => w.path,
            Err(e) => return err(&e),
        },
        None => caller.cwd(),
    };
    let id = uuid::Uuid::new_v4().to_string();
    let req = SpawnRequest {
        id: id.clone(),
        cwd,
        cols: 80,
        rows: 24,
        project_name: caller.project_name.clone(),
        project_id: caller.project_id.clone(),
        parent: Some(r.caller.clone()),
        ..Default::default()
    };
    let res = match st.spawn_shell(req) {
        Ok(res) => res,
        Err(e) => return err(&e),
    };
    // Typeahead: the shell runs it once it has started.
    if let Err(e) = st.get(&id).and_then(|s| s.send(format!("{}\r", r.command).as_bytes())) {
        st.close(&id);
        return err(&e);
    }
    if let Some(f) = st.on_spawn_child.get() {
        f(json!({"parent": r.caller, "id": id, "name": r.name, "cwd": res.cwd}));
    }
    json!({"id": id})
}

fn name(s: TermStatus) -> &'static str {
    match s {
        TermStatus::Idle => "idle",
        TermStatus::Running => "running",
        TermStatus::Waiting => "blocked",
        TermStatus::Done => "done",
    }
}

fn list(st: &TerminalState, caller: &str) -> Value {
    let panes = st.children(caller).into_iter().filter_map(|id| {
        let s = st.get(&id).ok()?;
        Some(match s.exit_status() {
            Some(code) => json!({"id": id, "status": "exit", "exit_code": code}),
            None => json!({"id": id, "status": st.status_of(&id).map_or("unknown", name)}),
        })
    });
    Value::Array(panes.collect())
}

/// What `wait` returns for this state, if it is one to stop at. Blocked always stops it
/// (a blocked helper won't move on by itself), as do exit and close.
fn outcome(st: &TerminalState, s: &Session, id: &str, until: &str, status: Option<TermStatus>) -> Option<(&'static str, Option<i32>)> {
    if st.get(id).is_err() {
        return Some(("closed", None));
    }
    if let Some(code) = s.exit_status() {
        return Some(("exit", code));
    }
    let status = status?;
    // Some(code) once the shell's last command has finished (OSC 133 C … D).
    let last = s.last_command();
    // Idle only counts once the pane has started on our last input: the prompt that was
    // already showing (or the shell's first one) predates the command we typed. Done is
    // only ever reported for finished work (an agent turn, a long command), so it always counts.
    let worked = s.worked();
    let hit = match (until, status) {
        (_, TermStatus::Waiting) | ("done" | "idle", TermStatus::Done) => true,
        ("idle", TermStatus::Idle) => worked,
        // Back at the prompt after a command: done (short commands never report Done).
        ("done", TermStatus::Idle) => worked && last.is_some(),
        _ => false,
    };
    if !hit {
        return None;
    }
    Some(match (status, last) {
        // A long command that failed also ends as Waiting (osc.rs): finished, not blocked.
        (TermStatus::Waiting, Some(Some(c))) if c != 0 && worked => ("done", Some(c)),
        // Blocked on input: an older command's exit code would only mislead.
        (TermStatus::Waiting, _) => ("blocked", None),
        _ => (name(status), last.flatten()),
    })
}

async fn wait(st: &Arc<TerminalState>, s: &Arc<Session>, id: &str, until: &str, timeout: Duration) -> Value {
    let start = Instant::now();
    let reply = |(status, code): (&str, Option<i32>)| {
        let mut v = json!({"status": status, "duration_ms": start.elapsed().as_millis() as u64, "tail": s.tail(TAIL_LINES)});
        if let Some(c) = code {
            v["exit_code"] = json!(c);
        }
        v
    };
    // Subscribe before reading the current state so nothing slips between the two.
    let mut rx = st.bus.subscribe();
    // The current status counts only if it postdates our last input to the pane.
    let current = || if s.fresh() { st.status_of(id) } else { None };
    let mut status = current();
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        if let Some(o) = outcome(st, s, id, until, status) {
            return reply(o);
        }
        status = match tokio::time::timeout_at(deadline, rx.recv()).await {
            Err(_) => return reply(("timeout", None)),
            Ok(Ok((i, got))) => (i == id).then_some(got).flatten(),
            Ok(Err(_)) => current(), // lagged: resync
        };
    }
}

/// `ctl.sock` beside the hook socket (same private dir, shorter name, so it fits too).
pub fn socket_path(hook_socket: &Path) -> PathBuf {
    hook_socket.with_file_name("ctl.sock")
}

#[cfg(unix)]
pub async fn serve(path: PathBuf, st: Arc<TerminalState>) -> Result<(), String> {
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    let listener = super::hooks::bind_private(&path)?;
    loop {
        let stream = match listener.accept().await {
            Ok((s, _)) => s,
            Err(e) => {
                eprintln!("terminal ctl accept failed: {e}");
                tokio::time::sleep(Duration::from_millis(50)).await;
                continue;
            }
        };
        let st = st.clone();
        tokio::spawn(async move {
            // One request per connection: read one line (≤ 64 KiB, 10 s), answer, close.
            let (rd, mut wr) = stream.into_split();
            let mut buf = Vec::new();
            let mut rd = BufReader::new(rd.take(MAX_REQUEST));
            let Ok(Ok(n)) = tokio::time::timeout(OP_TIMEOUT, rd.read_until(b'\n', &mut buf)).await else { return };
            let reply = if n as u64 >= MAX_REQUEST && buf.last() != Some(&b'\n') {
                err("request too large")
            } else {
                handle(&st, &String::from_utf8_lossy(&buf)).await
            };
            let _ = tokio::time::timeout(OP_TIMEOUT, wr.write_all(format!("{reply}\n").as_bytes())).await;
            // Send EOF, then read (and discard) whatever the client still sends until it's done:
            // closing with unread input makes Linux reset the connection and the client loses
            // the reply (e.g. the rest of an oversized request). Bounded in time and size.
            let _ = wr.shutdown().await;
            let mut rest = rd.into_inner().into_inner();
            let _ = tokio::time::timeout(DRAIN_TIMEOUT, async {
                let mut sink = [0u8; 8192];
                let mut total = 0;
                while let Ok(n) = rest.read(&mut sink).await {
                    total += n;
                    if n == 0 || total > DRAIN_MAX {
                        break;
                    }
                }
            })
            .await;
        });
    }
}

#[cfg(not(unix))]
pub async fn serve(_: PathBuf, _: Arc<TerminalState>) -> Result<(), String> {
    Ok(())
}

/// Spawn the control server (call from `setup`); returns its socket path.
pub fn start(hook_socket: &Path, st: Arc<TerminalState>) -> PathBuf {
    let path = socket_path(hook_socket);
    let p = path.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = serve(p, st).await {
            eprintln!("terminal control socket disabled: {e}");
        }
    });
    path
}

/// UI prefs of a project: helper panes, and which agent tool groups are allowed.
/// Mirrored here so a disabled group is refused before the webview is asked.
#[tauri::command]
pub fn terminal_set_project_prefs(
    state: tauri::State<'_, Arc<TerminalState>>,
    project_id: String,
    agents_can_spawn: bool,
    agent_tools: Option<ToolGate>,
) {
    {
        let mut set = state.spawn_projects.lock().unwrap();
        if agents_can_spawn {
            set.insert(project_id.clone());
        } else {
            set.remove(&project_id);
        }
    }
    let mut tools = state.tool_projects.lock().unwrap();
    match agent_tools.filter(ToolGate::any) {
        Some(g) => drop(tools.insert(project_id, g)),
        None => drop(tools.remove(&project_id)),
    }
}

// ---- `mdt-term`: the client side. std + serde_json only; never touches Tauri. ----

pub const SKILL: &str = "\
mdt-term: run helper terminal panes from this pane

Use helpers for independent subtasks that can run in parallel: a long test run,
a build, a dev server, a second agent on a separate part of the code. Don't use
them for work you need the result of right now; just run it yourself.

Limits: helpers cannot start helpers. At most 4 helpers are live at a time.
Helpers can be turned off per project; then `run` fails with an error.
If helpers edit files, use --worktree so they work on their own git branch and
checkout instead of colliding with your working tree.

Commands (the id printed by `run` identifies the helper):
  mdt-term run [--name N] [--worktree TASK] -- <command...>   prints the id
      mdt-term run --name tests --worktree fix-auth -- npm test
  mdt-term send <id> <text...>     types the text and presses Enter
      mdt-term send 3f2a 'yes'     (--no-enter sends the text without Enter)
  mdt-term read <id> [--lines 40]  prints the last lines of the helper's screen
      mdt-term read 3f2a --lines 100
  mdt-term wait <id> [--until done|idle|blocked|exit] [--timeout 600]
      mdt-term wait 3f2a --timeout 120
  mdt-term close <id>              closes the helper pane
  mdt-term list                    JSON array of your helpers

wait prints one JSON object and stops at the first of: the helper finishing,
asking for input (blocked), exiting, being closed, or the timeout.
  {\"status\": \"done\", \"duration_ms\": 5321, \"tail\": \"...last 40 lines...\", \"exit_code\": 0}
status is one of done, idle, blocked, exit, closed, timeout. exit_code is
present when known. Errors print {\"error\": \"...\"} to stderr.

Exit codes of wait: 0 done, idle, or exited with code 0; 1 blocked (read the
tail, then send input); 2 closed or timed out; 3 error (bad arguments, no
helper access, not your pane); 4 finished with a non-zero exit code (see tail).
Other commands exit 0 on success and 3 on error.

You can only see and control helpers you started. Always close helpers when done.
";

/// One argv token as a shell word: the server types the command into an interactive shell.
fn quote(a: &str) -> String {
    if !a.is_empty() && a.bytes().all(|b| b.is_ascii_alphanumeric() || b"_./=:@%+,-".contains(&b)) {
        return a.into();
    }
    format!("'{}'", a.replace('\'', "'\\''"))
}

/// argv (after `term`) to a control request.
fn request(args: &[String], caller: &str, token: &str) -> Result<Value, String> {
    let (op, rest) = args.split_first().ok_or("usage: mdt-term run|send|read|wait|close|list (or --skill)")?;
    let mut req = json!({"token": token, "caller": caller, "op": op});
    let m = req.as_object_mut().unwrap();
    let mut pos: Vec<&str> = vec![];
    let mut i = 0;
    while i < rest.len() {
        let a = rest[i].as_str();
        i += 1;
        let mut val = |flag: &str| -> Result<&str, String> {
            i += 1;
            rest.get(i - 1).map(String::as_str).ok_or(format!("{flag} needs a value"))
        };
        match (op.as_str(), a) {
            ("run", "--") => {
                m.insert("command".into(), json!(rest[i..].iter().map(|a| quote(a)).collect::<Vec<_>>().join(" ")));
                break;
            }
            ("run", "--name") => drop(m.insert("name".into(), json!(val(a)?))),
            ("run", "--worktree") => drop(m.insert("worktree".into(), json!(val(a)?))),
            ("read", "--lines") => drop(m.insert("lines".into(), json!(val(a)?.parse::<usize>().map_err(|_| "--lines needs a number")?))),
            ("wait", "--until") => drop(m.insert("until".into(), json!(val(a)?))),
            ("wait", "--timeout") => drop(m.insert("timeout_s".into(), json!(val(a)?.parse::<u64>().map_err(|_| "--timeout needs a number")?))),
            ("send", "--no-enter") => drop(m.insert("raw".into(), json!(true))),
            (_, f) if f.starts_with("--") => return Err(format!("unknown flag {f}")),
            _ => pos.push(a),
        }
    }
    match op.as_str() {
        "list" => {}
        "run" => {
            if m.get("command").and_then(Value::as_str).is_none_or(|c| c.trim().is_empty()) {
                return Err("usage: mdt-term run [--name N] [--worktree TASK] -- <command...>".into());
            }
        }
        "send" => {
            let (Some(id), true) = (pos.first(), pos.len() > 1) else { return Err("usage: mdt-term send <id> <text...> [--no-enter]".into()) };
            let mut text = pos[1..].join(" ");
            if m.remove("raw").is_none() {
                text.push('\r');
            }
            m.insert("id".into(), json!(id));
            m.insert("text".into(), json!(text));
        }
        "read" | "wait" | "close" => {
            let [id] = pos[..] else { return Err(format!("usage: mdt-term {op} <id> [options]")) };
            m.insert("id".into(), json!(id));
        }
        _ => return Err(format!("unknown command {op}")),
    }
    Ok(req)
}

/// Process exit code for a response (see `--skill`).
fn exit_code(op: &str, v: &Value) -> i32 {
    if v.get("error").is_some() {
        return 3;
    }
    if op != "wait" {
        return 0;
    }
    match (v["status"].as_str(), v["exit_code"].as_i64()) {
        (Some("done" | "idle" | "exit" | "blocked"), Some(c)) if c != 0 => 4,
        (Some("done" | "idle" | "exit"), _) => 0,
        (Some("blocked"), _) => 1,
        (Some("closed" | "timeout"), _) => 2,
        _ => 3,
    }
}

#[cfg(unix)]
pub fn send_request(path: &str, req: &Value, wait: Duration) -> Result<Value, String> {
    use std::io::{BufRead, BufReader, Write};
    let mut s = std::os::unix::net::UnixStream::connect(path).map_err(|e| format!("can't reach the terminal control socket: {e}"))?;
    s.set_read_timeout(Some(wait)).and_then(|_| s.set_write_timeout(Some(OP_TIMEOUT))).map_err(|e| e.to_string())?;
    writeln!(s, "{req}").map_err(|e| e.to_string())?;
    let mut line = String::new();
    BufReader::new(s).read_line(&mut line).map_err(|e| format!("no reply: {e}"))?;
    serde_json::from_str(&line).map_err(|_| "bad reply".to_string())
}

#[cfg(not(unix))]
pub fn send_request(_: &str, _: &Value, _: Duration) -> Result<Value, String> {
    Err("mdt-term needs a Unix socket".into())
}

/// `mdt-term` entry point: prints the result, returns the exit code.
pub fn cli(args: &[String]) -> i32 {
    if args.first().map(String::as_str) == Some("--skill") {
        print!("{SKILL}");
        return 0;
    }
    let env = |k: &str| std::env::var(k).map_err(|_| format!("{k} is not set (run mdt-term inside a MyDevTools terminal pane)"));
    let go = || -> Result<(String, Value), String> {
        let (socket, caller, token) = (env("MDT_CTL_SOCKET")?, env("MDT_TERMINAL_ID")?, env("MDT_CTL_TOKEN")?);
        let req = request(args, &caller, &token)?;
        // wait blocks server-side up to its timeout; allow a margin on top.
        let wait = Duration::from_secs(req["timeout_s"].as_u64().unwrap_or(MAX_WAIT_S).min(MAX_WAIT_S) + 15);
        let op = args[0].clone();
        send_request(&socket, &req, if op == "wait" { wait } else { OP_TIMEOUT + Duration::from_secs(5) }).map(|v| (op, v))
    };
    match go() {
        Err(e) => {
            eprintln!("mdt-term: {e}");
            3
        }
        Ok((op, v)) => {
            let code = exit_code(&op, &v);
            match (op.as_str(), code) {
                (_, 3) => eprintln!("{v}"),
                ("run", _) => println!("{}", v["id"].as_str().unwrap_or_default()),
                ("read", _) => println!("{}", v["tail"].as_str().unwrap_or_default()),
                ("send" | "close", _) => {}
                _ => println!("{v}"),
            }
            code
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::terminal::hooks::{apply_status_if_live, Source, TermStatus, ALL_STATES};
    use crate::terminal::pty::SpawnRequest;
    use std::time::{Duration, Instant};

    fn state() -> Arc<TerminalState> {
        let mut st = TerminalState::default();
        st.shell = "/bin/sh".into();
        Arc::new(st)
    }

    /// A live top-level pane (what the UI spawns) in `project`.
    fn pane(st: &TerminalState, id: &str, project: Option<&str>) {
        let req = SpawnRequest {
            id: id.into(),
            cwd: "/tmp".into(),
            cols: 80,
            rows: 24,
            project_id: project.map(Into::into),
            ..Default::default()
        };
        st.spawn(req, vec![], vec!["/bin/sh".into(), "-c".into(), "sleep 30".into()]).unwrap();
    }

    fn opt_in(st: &TerminalState, project: &str) {
        st.spawn_projects.lock().unwrap().insert(project.into());
    }

    async fn call(st: &Arc<TerminalState>, caller: &str, op: &str, args: Value) -> Value {
        let mut req = json!({"token": st.ctl_token(caller), "caller": caller, "op": op});
        req.as_object_mut().unwrap().extend(args.as_object().unwrap().clone());
        handle(st, &req.to_string()).await
    }

    async fn run(st: &Arc<TerminalState>, caller: &str, command: &str) -> String {
        let r = call(st, caller, "run", json!({"command": command})).await;
        r["id"].as_str().unwrap_or_else(|| panic!("run failed: {r}")).to_string()
    }

    fn not_yours() -> Value {
        json!({"error": "not your pane"})
    }

    /// The gate is the project's, and a project with nothing on presents an empty server.
    #[tokio::test]
    async fn agent_tools_are_off_until_the_project_turns_them_on() {
        let st = state();
        pane(&st, "a", Some("p"));
        pane(&st, "loose", None);

        assert_eq!(call(&st, "a", "tools", json!({})).await, json!({"tools": []}));
        assert_eq!(
            call(&st, "a", "tool", json!({"tool": "tasks_list"})).await,
            err("no such tool for this project")
        );
        // A pane that belongs to no project has no gate to read.
        assert_eq!(call(&st, "loose", "tools", json!({})).await, err("no project for this pane"));

        let gate = ToolGate { tasks: true, ..Default::default() };
        st.tool_projects.lock().unwrap().insert("p".into(), gate);
        let listed = call(&st, "a", "tools", json!({})).await;
        assert_eq!(listed["tools"][0]["name"], "tasks_list");
        // The whole tasks group, and nothing from any other.
        assert_eq!(listed["tools"].as_array().unwrap().len(), 4);
        // Enabled, but still refused for a tool that does not exist.
        assert_eq!(call(&st, "a", "tool", json!({"tool": "drop_table"})).await, err("no such tool for this project"));
        assert_eq!(call(&st, "a", "tool", json!({})).await, err("tool required"));
        // Enabled and real: it reaches the point where the webview would be asked.
        assert_eq!(call(&st, "a", "tool", json!({"tool": "tasks_list"})).await, err("the app window is not ready"));

        // Another pane's token is no way in, same as every other op.
        let stolen = json!({"token": st.ctl_token("loose"), "caller": "a", "op": "tools"});
        assert_eq!(handle(&st, &stolen.to_string()).await, err("bad token"));
        st.kill_all();
    }

    /// A pane's tools are its own project's. The project is read from the pane the
    /// token authenticates, never from the request, so a token for a pane in one
    /// project cannot reach a tool another project enabled.
    #[tokio::test]
    async fn a_panes_tools_come_from_its_own_project() {
        let st = state();
        pane(&st, "a", Some("p-data"));
        pane(&st, "b", Some("p-tasks"));
        {
            let mut gates = st.tool_projects.lock().unwrap();
            gates.insert("p-data".into(), ToolGate { data: vec!["conn-1".into()], ..Default::default() });
            gates.insert("p-tasks".into(), ToolGate { tasks: true, ..Default::default() });
        }

        let names = |v: &Value| {
            v["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect::<Vec<_>>()
        };
        let a = call(&st, "a", "tools", json!({})).await;
        assert_eq!(names(&a), ["db_list_connections", "db_schema", "db_query", "db_find", "db_explain"]);
        let b = call(&st, "b", "tools", json!({})).await;
        assert_eq!(names(&b), ["tasks_list", "todo_list", "todo_add", "todo_update"]);

        // Each pane is refused the other project's tool, and the same way an
        // unknown tool is refused: which groups a project has on stays private.
        assert_eq!(call(&st, "a", "tool", json!({"tool": "tasks_list"})).await, err("no such tool for this project"));
        assert_eq!(call(&st, "b", "tool", json!({"tool": "db_query"})).await, err("no such tool for this project"));
        // b's own tool reaches the webview hop, so the gate is what differs.
        assert_eq!(call(&st, "b", "tool", json!({"tool": "tasks_list"})).await, err("the app window is not ready"));
        st.kill_all();
    }

    #[test]
    fn a_gate_with_nothing_on_allows_nothing() {
        let off = ToolGate::default();
        assert!(!off.any());
        for g in ["data", "api", "notes", "tasks", "", "secrets"] {
            assert!(!off.allows(g), "{g} is off by default");
        }
        // `data` is an allow-list: an empty list is off, not "all".
        assert!(!ToolGate { data: vec![], ..Default::default() }.any());
        let some = ToolGate { data: vec!["conn-1".into()], notes: true, ..Default::default() };
        assert!(some.any() && some.allows("data") && some.allows("notes"));
        assert!(!some.allows("api") && !some.allows("tasks") && !some.allows("anything-else"));
    }

    #[tokio::test]
    async fn rejects_bad_token_and_unknown_caller() {
        let st = state();
        pane(&st, "a", Some("p"));
        opt_in(&st, "p");
        let bad = json!({"token": "nope", "caller": "a", "op": "list"}).to_string();
        assert_eq!(handle(&st, &bad).await, json!({"error": "bad token"}));
        let bad = json!({"token": st.ctl_token("ghost"), "caller": "ghost", "op": "list"}).to_string();
        assert_eq!(handle(&st, &bad).await, json!({"error": "unknown caller"}));
        assert_eq!(handle(&st, "not json").await, json!({"error": "bad request"}));
        // An exited pane is not a caller either.
        st.spawn(SpawnRequest { id: "x".into(), cwd: "/tmp".into(), cols: 80, rows: 24, ..Default::default() }, vec![], vec!["/bin/sh".into(), "-c".into(), "true".into()]).unwrap();
        let end = Instant::now() + Duration::from_secs(2);
        while st.is_live("x") && Instant::now() < end {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(call(&st, "x", "list", json!({})).await, json!({"error": "unknown caller"}));
        assert_eq!(call(&st, "a", "list", json!({})).await, json!([]));
        assert_eq!(call(&st, "a", "bogus", json!({})).await, json!({"error": "unknown op"}));
        st.kill_all();
    }

    #[tokio::test]
    async fn rejects_a_token_for_another_pane() {
        let st = state();
        pane(&st, "a", Some("p"));
        pane(&st, "b", Some("p"));
        let bad_token = json!({"error": "bad token"});
        let as_b = json!({"token": st.ctl_token("a"), "caller": "b", "op": "list"}).to_string();
        assert_eq!(handle(&st, &as_b).await, bad_token, "a's token can't speak for b");
        let launch = json!({"token": st.token, "caller": "a", "op": "list"}).to_string();
        assert_eq!(handle(&st, &launch).await, bad_token, "the shared hook token is not a ctl token");
        assert_eq!(call(&st, "b", "list", json!({})).await, json!([]));
        // Each pane is handed its own token.
        let l = crate::terminal::env::Launch { res_dir: "/r".into(), socket: "/h".into(), ctl_socket: "/c".into(), settings: "/s".into(), mcp_config: "/m.json".into() };
        let env = l.pane_env("a", &st.token, &st.ctl_token("a"), false);
        let got = env.iter().find(|(k, _)| k == "MDT_CTL_TOKEN").map(|(_, v)| v.as_str());
        assert_eq!(got, Some(st.ctl_token("a").as_str()));
        assert_eq!(got.unwrap().len(), 64);
        assert_ne!(st.ctl_token("a"), st.ctl_token("b"));
        st.kill_all();
    }

    #[test]
    fn hmac_sha256_matches_rfc_4231() {
        assert_eq!(
            hmac_sha256_hex(b"Jefe", b"what do ya want for nothing?"),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        // Case 6: a key longer than the block is hashed first.
        assert_eq!(
            hmac_sha256_hex(&[0xaa; 131], b"Test Using Larger Than Block-Size Key - Hash Key First"),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
    }

    /// Everything a pane can see (its env) must not let it speak for another pane.
    #[tokio::test]
    async fn cannot_derive_another_panes_token_from_pane_env() {
        use sha2::{Digest, Sha256};
        let st = state();
        pane(&st, "a", Some("p"));
        pane(&st, "b", Some("p"));
        let l = crate::terminal::env::Launch { res_dir: "/r".into(), socket: "/h".into(), ctl_socket: "/c".into(), settings: "/s".into(), mcp_config: "/m.json".into() };
        let env: std::collections::HashMap<_, _> = l.pane_env("a", &st.token, &st.ctl_token("a"), false).into_iter().collect();
        let (hook, mine) = (&env["MDT_HOOK_TOKEN"], &env["MDT_CTL_TOKEN"]);
        let sha = |s: String| Sha256::digest(s).iter().map(|b| format!("{b:02x}")).collect::<String>();
        let forged = [
            sha(format!("{hook}:b")),
            sha(format!("{mine}:b")),
            hmac_sha256_hex(hook.as_bytes(), b"b"),
            hmac_sha256_hex(mine.as_bytes(), b"b"),
            mine.clone(),
            hook.clone(),
        ];
        for t in forged {
            let req = json!({"token": t, "caller": "b", "op": "list"}).to_string();
            assert_eq!(handle(&st, &req).await, json!({"error": "bad token"}), "forged {t}");
        }
        let own = json!({"token": mine, "caller": "a", "op": "list"}).to_string();
        assert_eq!(handle(&st, &own).await, json!([]));
        st.kill_all();
    }

    fn with_status(st: &Arc<TerminalState>) {
        let weak = Arc::downgrade(st);
        let _ = st.on_status.set(Arc::new(move |id: &str, src, s, _, _| {
            if let Some(st) = weak.upgrade() {
                apply_status_if_live(&st, id, src, s, None);
            }
        }));
    }

    /// Shell integration ends every prompt with `D;$?` then `A`, the first one too. That first
    /// prompt comes after `run` typed the command but before the command starts: not done.
    #[tokio::test]
    async fn first_prompt_does_not_count_as_done_or_idle() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("mdt-ctl-shell-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake = dir.join("rc-shell");
        std::fs::write(&fake, "#!/bin/sh\nprintf '\\033]133;D;0\\007\\033]133;A\\007'\nexec /bin/sh\n").unwrap();
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut st = TerminalState::default();
        st.shell = fake.display().to_string();
        let st = Arc::new(st);
        with_status(&st);
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let h = run(&st, "a", r"sleep 2; printf '\033]133;C\007\033]133;D;3\007\033]133;A\007'").await;
        let r = call(&st, "a", "wait", json!({"id": h, "until": "idle", "timeout_s": 1})).await;
        assert_eq!(r["status"], "timeout", "first prompt taken as idle: {r}");
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 5})).await;
        assert_eq!((r["status"].as_str(), r["exit_code"].as_i64()), (Some("idle"), Some(3)), "{r}");
        st.kill_all();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// End to end with the real bash integration: `wait` returns when the command really ends.
    #[tokio::test]
    async fn wait_done_with_real_shell_integration() {
        let mut st = TerminalState::default();
        st.shell = "/bin/bash".into();
        let st = Arc::new(st);
        let res = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources");
        let _ = st.launch.set(crate::terminal::env::Launch { res_dir: res, socket: "/nonexistent/h".into(), ctl_socket: "/nonexistent/c".into(), settings: "/nonexistent/s".into(), mcp_config: "/nonexistent/m.json".into() });
        with_status(&st);
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let t = Instant::now();
        let h = run(&st, "a", "sh -c 'sleep 1; exit 3'").await;
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 15})).await;
        assert_eq!((r["status"].as_str(), r["exit_code"].as_i64()), (Some("idle"), Some(3)), "{r}");
        assert!(t.elapsed() >= Duration::from_secs(1), "returned before the command finished: {r}");
        st.kill_all();
    }

    #[tokio::test]
    async fn helper_cannot_spawn_helpers() {
        let st = state();
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let h = run(&st, "a", "sleep 30").await;
        assert_eq!(call(&st, &h, "run", json!({"command": "sleep 30"})).await, json!({"error": "helpers can't start helpers"}));
        assert_eq!(call(&st, &h, "list", json!({})).await, json!([]));
        st.kill_all();
    }

    #[tokio::test]
    async fn child_closed_fires_on_close_and_exit() {
        let st = state();
        let events = Arc::new(std::sync::Mutex::new(vec![]));
        let ev = events.clone();
        let _ = st.on_child_closed.set(Arc::new(move |v| ev.lock().unwrap().push(v)));
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let h = run(&st, "a", "sleep 30").await;
        assert_eq!(call(&st, "a", "close", json!({"id": h})).await, json!({"ok": true}));
        assert_eq!(*events.lock().unwrap(), vec![json!({"id": h, "parent": "a", "reason": "closed"})]);
        let h2 = run(&st, "a", "exit 4").await;
        let end = Instant::now() + Duration::from_secs(3);
        while events.lock().unwrap().len() < 2 && Instant::now() < end {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        tokio::time::sleep(Duration::from_millis(200)).await; // the closed helper's reader thread is done too
        assert_eq!(events.lock().unwrap()[1], json!({"id": h2, "parent": "a", "reason": "exited"}));
        // An exited helper stays (the UI keeps its output): wait still answers with its exit.
        let r = call(&st, "a", "wait", json!({"id": h2, "until": "done", "timeout_s": 1})).await;
        assert_eq!((r["status"].as_str(), r["exit_code"].as_i64()), (Some("exit"), Some(4)), "{r}");
        assert_eq!(call(&st, "a", "close", json!({"id": h2})).await, json!({"ok": true}));
        st.close("a"); // not a helper: no event
        assert_eq!(
            *events.lock().unwrap(),
            vec![
                json!({"id": h, "parent": "a", "reason": "closed"}),
                json!({"id": h2, "parent": "a", "reason": "exited"}),
                json!({"id": h2, "parent": "a", "reason": "closed"}),
            ]
        );
        st.kill_all();
    }

    #[tokio::test]
    async fn run_requires_opt_in_and_caps_children() {
        let st = state();
        let events = Arc::new(std::sync::Mutex::new(vec![]));
        let ev = events.clone();
        let _ = st.on_spawn_child.set(Arc::new(move |v| ev.lock().unwrap().push(v)));
        pane(&st, "a", Some("p"));
        pane(&st, "n", None);
        let off = json!({"error": "helper panes are off for this project"});
        assert_eq!(call(&st, "a", "run", json!({"command": "sleep 30"})).await, off);
        opt_in(&st, "n"); // a pane with no project is never opted in
        assert_eq!(call(&st, "n", "run", json!({"command": "sleep 30"})).await, off);
        opt_in(&st, "p");
        assert_eq!(call(&st, "a", "run", json!({"command": ""})).await, json!({"error": "command required"}));
        let mut ids = vec![];
        for _ in 0..4 {
            ids.push(run(&st, "a", "sleep 30").await);
        }
        assert_eq!(call(&st, "a", "run", json!({"command": "sleep 30"})).await, json!({"error": "helper limit reached (4)"}));
        let mut kids = st.children("a");
        kids.sort();
        let mut want = ids.clone();
        want.sort();
        assert_eq!(kids, want);
        let list = call(&st, "a", "list", json!({})).await;
        assert_eq!(list.as_array().unwrap().len(), 4, "{list}");
        {
            let ev = events.lock().unwrap();
            assert_eq!(ev.len(), 4);
            assert_eq!(ev[0], json!({"parent": "a", "id": ids[0], "name": null, "cwd": "/tmp"}));
        }
        // A helper inherits its parent's project, so it can be scoped the same way.
        assert_eq!(st.get(&ids[0]).unwrap().project_id.as_deref(), Some("p"));
        // The cap counts live helpers: closing one frees a slot.
        assert_eq!(call(&st, "a", "close", json!({"id": ids[0]})).await, json!({"ok": true}));
        let r = call(&st, "a", "run", json!({"command": "sleep 30", "name": "tests"})).await;
        assert!(r["id"].is_string(), "{r}");
        assert_eq!(events.lock().unwrap().last().unwrap()["name"], "tests");
        // Opting out stops new helpers.
        st.spawn_projects.lock().unwrap().remove("p");
        assert_eq!(call(&st, "a", "run", json!({"command": "sleep 30"})).await, off);
        st.kill_all();
    }

    /// An expanded secret typed into a helper would be echoed and saved in its shell history.
    #[tokio::test]
    async fn run_and_send_refuse_text_holding_a_secret() {
        let st = state();
        opt_in(&st, "p");
        let req = SpawnRequest {
            id: "a".into(),
            cwd: "/tmp".into(),
            cols: 80,
            rows: 24,
            project_id: Some("p".into()),
            mask: [("GH".to_string(), "ghp_abcdefgh".to_string())].into(),
            ..Default::default()
        };
        let env = vec![("GH".to_string(), "ghp_abcdefgh".to_string())];
        st.spawn(req, env, vec!["/bin/sh".into(), "-c".into(), "sleep 30".into()]).unwrap();
        let refused = json!({"error": "text contains a masked secret"});
        assert_eq!(call(&st, "a", "run", json!({"command": "curl -H 'x: ghp_abcdefgh'"})).await, refused);
        assert!(st.children("a").is_empty(), "no helper spawned");
        let h = run(&st, "a", "sleep 30").await;
        assert_eq!(call(&st, "a", "send", json!({"id": h, "text": "echo ghp_abcdefgh\r"})).await, refused);
        assert_eq!(call(&st, "a", "send", json!({"id": h, "text": "true\r"})).await, json!({"ok": true}));
        st.kill_all();
    }

    #[tokio::test]
    async fn cannot_touch_foreign_pane() {
        let st = state();
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        pane(&st, "b", Some("p"));
        let h = run(&st, "a", "sleep 30").await;
        for (op, args) in [
            ("send", json!({"id": h, "text": "x"})),
            ("read", json!({"id": h, "lines": 5})),
            ("wait", json!({"id": h, "until": "done", "timeout_s": 1})),
            ("close", json!({"id": h})),
        ] {
            assert_eq!(call(&st, "b", op, args.clone()).await, not_yours(), "b {op} on a's helper");
        }
        // Not itself, not a sibling, not a pane that doesn't exist.
        for id in ["a", "b", "nope"] {
            assert_eq!(call(&st, "a", "read", json!({"id": id})).await, not_yours(), "a read {id}");
            assert_eq!(call(&st, "a", "close", json!({"id": id})).await, not_yours(), "a close {id}");
        }
        assert!(st.is_live(&h) && st.is_live("a") && st.is_live("b"));
        assert_eq!(call(&st, "b", "list", json!({})).await, json!([]));
        assert!(call(&st, "a", "read", json!({"id": h})).await["tail"].is_string());
        st.kill_all();
    }

    #[tokio::test]
    async fn wait_returns_when_child_exits_or_is_closed() {
        let st = state();
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let h = run(&st, "a", "sleep 30").await;
        let (st2, h2) = (st.clone(), h.clone());
        let w = tokio::spawn(async move { call(&st2, "a", "wait", json!({"id": h2, "until": "done", "timeout_s": 30})).await });
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(call(&st, "a", "close", json!({"id": h})).await, json!({"ok": true}));
        let r = tokio::time::timeout(Duration::from_secs(1), w).await.expect("wait hung after close").unwrap();
        assert_eq!(r["status"], "closed", "{r}");
        assert!(st.children("a").is_empty());
        // The helper's shell exits by itself.
        let h = run(&st, "a", "exit 7").await;
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 5})).await;
        assert_eq!((r["status"].as_str(), r["exit_code"].as_i64()), (Some("exit"), Some(7)), "{r}");
        st.kill_all();
    }

    #[tokio::test]
    async fn wait_done_returns_tail_and_exit_code() {
        let st = state();
        let weak = Arc::downgrade(&st);
        let _ = st.on_status.set(Arc::new(move |id: &str, src, s, _, _| {
            if let Some(st) = weak.upgrade() {
                apply_status_if_live(&st, id, src, s, None);
            }
        }));
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        // A short shell command as shell integration reports it (OSC 133 C, D;3, A):
        // Running, then Idle at the prompt. The echoed command line never says MARK.
        let h = run(&st, "a", r"printf 'M%sK\n\033]133;C\007\033]133;D;3\007\033]133;A\007' AR").await;
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 5})).await;
        assert_eq!((r["status"].as_str(), r["exit_code"].as_i64()), (Some("idle"), Some(3)), "{r}");
        assert_eq!(exit_code("wait", &r), 4, "a failed command is not success: {r}");
        assert!(r["tail"].as_str().unwrap().contains("MARK"), "{r}");
        assert!(r["duration_ms"].is_u64());
        // After new input the old Idle no longer counts as done.
        assert_eq!(call(&st, "a", "send", json!({"id": h, "text": "true\r"})).await, json!({"ok": true}));
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 1})).await;
        assert_eq!(r["status"], "timeout", "{r}");
        // Status from any source reaches waiters (here: an agent hook reporting Done).
        apply_status_if_live(&st, &h, Source::Program, TermStatus::Done, Some(ALL_STATES));
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 5})).await;
        assert_eq!(r["status"], "done", "{r}");
        assert_eq!(call(&st, "a", "send", json!({"id": h, "text": "exit 5\r"})).await, json!({"ok": true}));
        let r = call(&st, "a", "wait", json!({"id": h, "until": "exit", "timeout_s": 5})).await;
        assert_eq!((r["status"].as_str(), r["exit_code"].as_i64()), (Some("exit"), Some(5)), "{r}");
        st.kill_all();
    }

    async fn until(cond: impl Fn() -> bool) {
        let end = Instant::now() + Duration::from_secs(5);
        while !cond() && Instant::now() < end {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(cond(), "condition not reached");
    }

    /// A long command that fails ends as Waiting (osc.rs `Commands::end`): that is a failed
    /// command, not a helper asking for input.
    #[tokio::test]
    async fn wait_reports_failed_long_command_as_done() {
        let st = state();
        with_status(&st);
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let h = run(&st, "a", r"printf '\033]133;C\007\033]133;D;3\007'; sleep 30").await;
        let s = st.get(&h).unwrap();
        until(|| s.last_command() == Some(Some(3))).await;
        // What the reader thread reports when that command took >= LONG_COMMAND.
        apply_status_if_live(&st, &h, Source::Shell, TermStatus::Waiting, None);
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 5})).await;
        assert_eq!((r["status"].as_str(), r["exit_code"].as_i64()), (Some("done"), Some(3)), "{r}");
        assert_eq!(exit_code("wait", &r), 4);
        st.kill_all();
    }

    /// A program that says it is blocked (OSC 7501) is still reported blocked.
    #[tokio::test]
    async fn wait_reports_blocked_program_as_blocked() {
        let st = state();
        with_status(&st);
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let h = run(&st, "a", r"printf '\033]133;C\007\033]7501;state=blocked\007'; sleep 30").await;
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 5})).await;
        assert_eq!(r["status"], "blocked", "{r}");
        assert_eq!(exit_code("wait", &r), 1);
        st.kill_all();
    }

    /// Orchestration loop on a Codex-style helper (notify hook reports Done, the screen reports
    /// Running): wait done, send the next prompt at once, wait again: the second turn counts.
    #[tokio::test]
    async fn wait_sees_a_codex_turn_sent_right_after_done() {
        let st = state();
        with_status(&st);
        opt_in(&st, "p");
        pane(&st, "a", Some("p"));
        let h = run(&st, "a", "sleep 30").await;
        let done = |st: &Arc<TerminalState>| apply_status_if_live(st, &h, Source::Program, TermStatus::Done, Some(&[TermStatus::Done]));
        apply_status_if_live(&st, &h, Source::Screen, TermStatus::Running, None);
        done(&st);
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 2})).await;
        assert_eq!(r["status"], "done", "{r}");
        assert_eq!(call(&st, "a", "send", json!({"id": h, "text": "next\r"})).await, json!({"ok": true}));
        // The screen sees the new turn's spinner well inside 2 s of the last Done; then the turn ends.
        apply_status_if_live(&st, &h, Source::Screen, TermStatus::Running, None);
        done(&st);
        let r = call(&st, "a", "wait", json!({"id": h, "until": "done", "timeout_s": 2})).await;
        assert_eq!(r["status"], "done", "{r}");
        st.kill_all();
    }

    /// The socket: 0600, one JSON line in, one out, and requests over 64 KiB refused.
    #[tokio::test]
    async fn socket_answers_one_line_and_caps_size() {
        use std::os::unix::fs::PermissionsExt;
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let st = state();
        pane(&st, "a", Some("p"));
        let dir = std::env::temp_dir().join(format!("mdt-ctl-{}", std::process::id()));
        let path = dir.join("ctl.sock");
        tokio::spawn(serve(path.clone(), st.clone()));
        let ask = |body: Vec<u8>| {
            let path = path.clone();
            async move {
                let mut s = loop {
                    if let Ok(s) = tokio::net::UnixStream::connect(&path).await {
                        break s;
                    }
                    tokio::time::sleep(Duration::from_millis(20)).await;
                };
                let _ = s.write_all(&body).await;
                let mut out = String::new();
                s.read_to_string(&mut out).await.unwrap();
                out
            }
        };
        let list = format!("{}\n", json!({"token": st.ctl_token("a"), "caller": "a", "op": "list"}));
        assert_eq!(ask(list.into_bytes()).await, "[]\n");
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        let big = ask(vec![b'x'; 70 * 1024]).await;
        assert_eq!(big, format!("{}\n", json!({"error": "request too large"})));
        st.kill_all();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// After an oversized request is refused, the server keeps reading (and discarding) until the
    /// client is done, so the client can always read the reply. Closing with unread input makes
    /// Linux reset the connection, which loses the reply (CI failure on ubuntu).
    #[tokio::test]
    async fn oversized_request_is_drained_not_reset() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let st = state();
        let dir = std::env::temp_dir().join(format!("mdt-ctl-drain-{}", std::process::id()));
        let path = dir.join("ctl.sock");
        tokio::spawn(serve(path.clone(), st.clone()));
        let mut s = loop {
            if let Ok(s) = tokio::net::UnixStream::connect(&path).await {
                break s;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        s.write_all(&vec![b'x'; 70 * 1024]).await.unwrap();
        let mut reply = vec![0u8; 64];
        let n = s.read(&mut reply).await.unwrap();
        assert!(String::from_utf8_lossy(&reply[..n]).contains("request too large"));
        // The server is still reading: more input is accepted, not refused with a broken pipe.
        tokio::time::sleep(Duration::from_millis(100)).await;
        s.write_all(&vec![b'y'; 16 * 1024]).await.expect("server drains instead of closing early");
        s.shutdown().await.unwrap();
        let mut rest = Vec::new();
        s.read_to_end(&mut rest).await.expect("clean EOF, no reset");
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn cli_parses_args() {
        let t = |a: &[&str]| request(&args(a), "me", "tok");
        let base = |op: &str| json!({"token": "tok", "caller": "me", "op": op});
        let with = |op: &str, extra: Value| {
            let mut v = base(op);
            v.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            v
        };
        assert_eq!(t(&["list"]).unwrap(), base("list"));
        assert_eq!(t(&["run", "--", "npm", "test"]).unwrap(), with("run", json!({"command": "npm test"})));
        assert_eq!(
            t(&["run", "--name", "tests", "--worktree", "fix-x", "--", "ls", "-la"]).unwrap(),
            with("run", json!({"command": "ls -la", "name": "tests", "worktree": "fix-x"}))
        );
        for (argv, want) in [
            (&["run", "--", "sh", "-c", "echo a b"][..], "sh -c 'echo a b'"),
            (&["run", "--", "npm", "test", "--", "-t", "foo bar"], "npm test -- -t 'foo bar'"),
            (&["run", "--", "echo", "it's"], "echo 'it'\\''s'"),
            (&["run", "--", "echo", ""], "echo ''"),
            (&["run", "--", "a;b", "$HOME"], "'a;b' '$HOME'"),
        ] {
            assert_eq!(t(argv).unwrap(), with("run", json!({"command": want})), "{argv:?}");
        }
        assert_eq!(t(&["send", "p1", "hello", "world"]).unwrap(), with("send", json!({"id": "p1", "text": "hello world\r"})));
        assert_eq!(t(&["send", "p1", "--no-enter", "y"]).unwrap(), with("send", json!({"id": "p1", "text": "y"})));
        assert_eq!(t(&["read", "p1"]).unwrap(), with("read", json!({"id": "p1"})));
        assert_eq!(t(&["read", "p1", "--lines", "5"]).unwrap(), with("read", json!({"id": "p1", "lines": 5})));
        assert_eq!(t(&["wait", "p1"]).unwrap(), with("wait", json!({"id": "p1"})));
        assert_eq!(
            t(&["wait", "p1", "--until", "idle", "--timeout", "30"]).unwrap(),
            with("wait", json!({"id": "p1", "until": "idle", "timeout_s": 30}))
        );
        assert_eq!(t(&["close", "p1"]).unwrap(), with("close", json!({"id": "p1"})));
        for bad in [&[][..], &["nope"], &["run"], &["run", "--"], &["send", "p1"], &["read"], &["wait", "p1", "--timeout", "x"], &["close"]] {
            assert!(t(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn cli_exit_codes() {
        let w = |v: Value| exit_code("wait", &v);
        assert_eq!(w(json!({"status": "done"})), 0);
        assert_eq!(w(json!({"status": "idle"})), 0);
        assert_eq!(w(json!({"status": "exit", "exit_code": 0})), 0);
        assert_eq!(w(json!({"status": "exit", "exit_code": 2})), 4);
        assert_eq!(w(json!({"status": "blocked"})), 1);
        // Any reported non-zero exit code means the helper's command failed.
        assert_eq!(w(json!({"status": "idle", "exit_code": 3})), 4);
        assert_eq!(w(json!({"status": "done", "exit_code": 1})), 4);
        assert_eq!(w(json!({"status": "idle", "exit_code": 0})), 0);
        assert_eq!(w(json!({"status": "closed"})), 2);
        assert_eq!(w(json!({"status": "timeout"})), 2);
        assert_eq!(w(json!({"error": "bad token"})), 3);
        assert_eq!(exit_code("run", &json!({"id": "x"})), 0);
        assert_eq!(exit_code("run", &json!({"error": "no"})), 3);
        assert_eq!(exit_code("list", &json!([])), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn cli_round_trip() {
        let st = state();
        pane(&st, "a", Some("p"));
        let dir = std::env::temp_dir().join(format!("mdt-cli-{}", std::process::id()));
        let path = dir.join("ctl.sock");
        tokio::spawn(serve(path.clone(), st.clone()));
        while !path.exists() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        std::env::set_var("MDT_CTL_SOCKET", &path);
        std::env::set_var("MDT_TERMINAL_ID", "a");
        std::env::set_var("MDT_CTL_TOKEN", st.ctl_token("a"));
        let code = tokio::task::spawn_blocking(|| cli(&args(&["list"]))).await.unwrap();
        assert_eq!(code, 0);
        let code = tokio::task::spawn_blocking(|| cli(&args(&["read", "nope"]))).await.unwrap();
        assert_eq!(code, 3);
        st.kill_all();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
