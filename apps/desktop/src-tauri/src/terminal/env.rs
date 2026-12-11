//! Shell launch + environment for Terminal PTYs: the `claude` shim on PATH,
//! the `mdt-hook` emitter, and zsh/bash integration (resources/terminal).

use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// argv + env for a Terminal shell. `res_dir` holds `terminal/`; `base_env`
/// carries the per-pane `MDT_*` values and is passed through.
pub fn shell_launch(
    shell: &str,
    res_dir: &Path,
    base_env: Vec<(String, String)>,
) -> (Vec<String>, Vec<(String, String)>) {
    shell_launch_with(shell, res_dir, base_env, &|k| std::env::var(k).ok())
}

/// The integration needs an absolute resource dir holding both scripts. A
/// relative path would resolve against the shell's cwd (e.g. a cloned repo's
/// `resources/terminal/bin`) and run whatever is there.
pub fn resources_ok(res_dir: &Path) -> bool {
    let bin = res_dir.join("terminal/bin");
    res_dir.is_absolute() && bin.join("claude").is_file() && bin.join("mdt-hook").is_file()
}

/// `shell_launch` with the app's environment injected (testable). Without
/// usable resources: a plain login shell with no `MDT_*`/PATH changes.
pub fn shell_launch_with(
    shell: &str,
    res_dir: &Path,
    mut env: Vec<(String, String)>,
    app_env: &dyn Fn(&str) -> Option<String>,
) -> (Vec<String>, Vec<(String, String)>) {
    let login = vec![shell.to_string(), "-l".to_string()];
    if !resources_ok(res_dir) {
        return (login, vec![]);
    }
    let term = res_dir.join("terminal");
    let shim = term.join("bin");
    let s = |p: &Path| p.display().to_string();
    let path = match app_env("PATH") {
        Some(p) if !p.is_empty() => format!("{}:{p}", s(&shim)),
        _ => s(&shim),
    };
    env.extend([
        ("PATH".into(), path),
        ("MDT_SHIM_DIR".into(), s(&shim)),
        ("MDT_HOOK_BIN".into(), s(&shim.join("mdt-hook"))),
    ]);
    if app_env("MDT_SHELL_INTEGRATION").as_deref() == Some("0") {
        return (login, env);
    }
    let name = Path::new(shell)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    let zdot = term.join("zsh");
    let rc = term.join("bash").join("rc.bash");
    // Only redirect startup files we actually have, else the user's config would silently not load.
    if name == "zsh" && zdot.join(".zshrc").is_file() {
        let user = app_env("ZDOTDIR")
            .or_else(|| app_env("HOME"))
            .unwrap_or_default();
        env.push(("ZDOTDIR".into(), s(&zdot)));
        env.push(("MDT_USER_ZDOTDIR".into(), user));
        (login, env)
    } else if name == "bash" && rc.is_file() {
        (
            vec![shell.to_string(), "--rcfile".into(), s(&rc), "-i".into()],
            env,
        )
    } else {
        (login, env)
    }
}

/// Claude Code `--settings` JSON adding our hooks. Hook entries merge with the
/// user's own across settings levels, so this never replaces their hooks.
///
/// Each command first checks the helper is still there: a running Claude keeps
/// reading this file, so a helper that has since gone (a deleted dev build, an
/// app moved or uninstalled) must be a silent no-op, not a hook error on every
/// prompt and tool call.
pub fn claude_hooks_settings(hook_bin: &Path) -> Value {
    let bin = format!(
        "'{}'",
        hook_bin.display().to_string().replace('\'', r"'\''")
    );
    let group = |ev: &str| {
        json!({"hooks": [{"type": "command", "command": format!("[ ! -x {bin} ] || {bin} claude-{ev}")}]})
    };
    let mut pre = group("PreToolUse");
    pre["matcher"] = json!("*");
    json!({"hooks": {
        "UserPromptSubmit": [group("UserPromptSubmit")],
        "PreToolUse": [pre],
        "Notification": [group("Notification")],
        "Stop": [group("Stop")],
        "SessionEnd": [group("SessionEnd")],
    }})
}

/// Per-launch paths resolved in `setup`, read by every spawn.
pub struct Launch {
    /// Holds `terminal/` (bundled resources).
    pub res_dir: PathBuf,
    pub socket: PathBuf,
    /// Control socket (`ctl.rs`) for `mdt-term`.
    pub ctl_socket: PathBuf,
    pub settings: PathBuf,
    /// MCP server config for agents that take one (`--mcp-config`); exported only to
    /// panes of a project that has at least one tool group enabled.
    pub mcp_config: PathBuf,
}

impl Launch {
    /// The bundled hook helper the settings file must point at.
    pub fn hook_bin(&self) -> PathBuf {
        self.res_dir.join("terminal/bin/mdt-hook")
    }

    /// The bundled MCP shim the MCP config must point at.
    pub fn mcp_bin(&self) -> PathBuf {
        self.res_dir.join("terminal/bin/mdt-mcp")
    }

    /// Bring both generated configs back in line with this app's helpers before a
    /// pane opens, in case another build rewrote or removed them since startup.
    /// A no-op when they already match.
    pub fn refresh_configs(&self) {
        if let Err(e) = write_claude_settings_to(&self.settings, &self.hook_bin()) {
            eprintln!("terminal: claude hooks settings not refreshed: {e}");
        }
        if let Err(e) = write_mcp_config_to(&self.mcp_config, &self.mcp_bin()) {
            eprintln!("terminal: mcp config not refreshed: {e}");
        }
    }

    /// The per-pane `MDT_*` env for `shell_launch`.
    /// `tools`: this pane's project allows at least one agent tool group. Only then is
    /// the MCP config exported, so a project with nothing enabled starts no server.
    pub fn pane_env(&self, id: &str, token: &str, ctl_token: &str, tools: bool) -> Vec<(String, String)> {
        let app_bin = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default();
        let mut env = vec![
            ("MDT_TERMINAL_ID".into(), id.into()),
            ("MDT_HOOK_SOCKET".into(), self.socket.display().to_string()),
            ("MDT_HOOK_TOKEN".into(), token.into()),
            ("MDT_CTL_SOCKET".into(), self.ctl_socket.display().to_string()),
            ("MDT_CTL_TOKEN".into(), ctl_token.into()),
            ("MDT_APP_BIN".into(), app_bin),
            (
                "MDT_CLAUDE_SETTINGS".into(),
                self.settings.display().to_string(),
            ),
        ];
        if tools {
            env.push(("MDT_MCP_CONFIG".into(), self.mcp_config.display().to_string()));
        }
        env
    }
}

/// Debug (`tauri dev`) builds share the installed app's data dir, so they write
/// their own copies of the generated configs. Otherwise a dev run would point the
/// installed app's Claude sessions at helpers inside a build tree that may later
/// be deleted.
pub const DEV_BUILD: bool = cfg!(debug_assertions);

/// `<data_dir>/terminal/<stem>.json`, or `<stem>-dev.json` for a dev build.
pub fn config_path(data_dir: &Path, stem: &str, dev: bool) -> PathBuf {
    let suffix = if dev { "-dev" } else { "" };
    data_dir.join("terminal").join(format!("{stem}{suffix}.json"))
}

/// Write `bytes` to `path` only when the file differs (missing, stale helper path,
/// overwritten by another build). Written to a temp file and renamed, so a Claude
/// reading it mid-update never sees half a file. Returns whether it wrote.
pub fn write_if_changed(path: &Path, bytes: &[u8]) -> std::io::Result<bool> {
    if std::fs::read(path).is_ok_and(|cur| cur == bytes) {
        return Ok(false);
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(format!(".{}.tmp", std::process::id()));
    let tmp = PathBuf::from(tmp);
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, path).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })?;
    Ok(true)
}

/// Write the MCP config (`mcp.json`): the MCP server entry agents are pointed at.
/// The shim reads the pane's own `MDT_*` from its environment, so the file holds no
/// token and is the same for every pane.
pub fn write_mcp_config(data_dir: &Path, mcp_bin: &Path) -> std::io::Result<PathBuf> {
    write_mcp_config_to(&config_path(data_dir, "mcp", DEV_BUILD), mcp_bin)
}

fn write_mcp_config_to(path: &Path, mcp_bin: &Path) -> std::io::Result<PathBuf> {
    write_if_changed(path, &serde_json::to_vec_pretty(&mcp_config(mcp_bin))?)?;
    Ok(path.to_path_buf())
}

/// `{"mcpServers": {...}}`, the shape Claude Code's `--mcp-config` reads.
pub fn mcp_config(mcp_bin: &Path) -> serde_json::Value {
    serde_json::json!({
        "mcpServers": {
            super::mcp::SERVER_NAME: {
                "type": "stdio",
                "command": mcp_bin.display().to_string(),
                "args": [],
            }
        }
    })
}

/// Write the Claude hooks settings (`claude-hooks.json`); returns its path.
pub fn write_claude_settings(data_dir: &Path, hook_bin: &Path) -> std::io::Result<PathBuf> {
    write_claude_settings_to(&config_path(data_dir, "claude-hooks", DEV_BUILD), hook_bin)
}

fn write_claude_settings_to(path: &Path, hook_bin: &Path) -> std::io::Result<PathBuf> {
    write_if_changed(path, &serde_json::to_vec_pretty(&claude_hooks_settings(hook_bin))?)?;
    Ok(path.to_path_buf())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Output, Stdio};
    use std::time::{Duration, Instant};

    fn res() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources")
    }

    fn shim_dir() -> String {
        res().join("terminal/bin").display().to_string()
    }

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mdt-env-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// Temp dir with a fake `claude` that prints one arg per line.
    fn fake_claude(name: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let d = tmp(name);
        let f = d.join("claude");
        std::fs::write(&f, "#!/bin/sh\nfor a in \"$@\"; do echo \"$a\"; done\n").unwrap();
        std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o755)).unwrap();
        d
    }

    fn run_bash(script: &str, env: &[(&str, String)]) -> Output {
        let mut c = Command::new("/bin/bash");
        c.arg("-c")
            .arg(script)
            .env_clear()
            .env("HOME", std::env::temp_dir());
        for (k, v) in env {
            c.env(k, v);
        }
        c.output().unwrap()
    }

    fn lines(o: &Output) -> Vec<String> {
        String::from_utf8_lossy(&o.stdout)
            .lines()
            .map(String::from)
            .collect()
    }

    fn terminal_env(fake: &Path, settings: &Path) -> Vec<(&'static str, String)> {
        vec![
            (
                "PATH",
                format!("{}:{}:/usr/bin:/bin", shim_dir(), fake.display()),
            ),
            ("MDT_TERMINAL_ID", "t1".into()),
            ("MDT_SHIM_DIR", shim_dir()),
            ("MDT_CLAUDE_SETTINGS", settings.display().to_string()),
        ]
    }

    #[test]
    fn shim_injects_settings() {
        let fake = fake_claude("inject");
        let settings = fake.join("hooks.json");
        std::fs::write(&settings, "{}").unwrap();
        let o = run_bash("claude foo", &terminal_env(&fake, &settings));
        assert_eq!(
            lines(&o),
            vec![
                "--settings".to_string(),
                settings.display().to_string(),
                "foo".into()
            ]
        );
    }

    #[test]
    fn shim_adds_the_mcp_config_only_when_the_project_enabled_tools() {
        let fake = fake_claude("mcp");
        let settings = fake.join("hooks.json");
        std::fs::write(&settings, "{}").unwrap();
        let mcp = fake.join("mcp.json");
        std::fs::write(&mcp, "{}").unwrap();

        // No MDT_MCP_CONFIG (a project with nothing enabled): settings only.
        assert_eq!(lines(&run_bash("claude", &terminal_env(&fake, &settings))), vec!["--settings".to_string(), settings.display().to_string()]);

        let with_mcp = |extra: &str| {
            let mut env = terminal_env(&fake, &settings);
            env.push(("MDT_MCP_CONFIG", mcp.display().to_string()));
            run_bash(&format!("claude {extra}"), &env)
        };
        assert_eq!(
            lines(&with_mcp("go")),
            vec![
                "--settings".to_string(),
                settings.display().to_string(),
                "--mcp-config".into(),
                mcp.display().to_string(),
                "go".into(),
            ]
        );
        // The user's own MCP flags win, and so does --strict-mcp-config.
        for own in ["--mcp-config /tmp/mine.json", "--mcp-config=/tmp/mine.json", "--strict-mcp-config"] {
            let got = lines(&with_mcp(own));
            assert!(!got.contains(&mcp.display().to_string()), "{own}: {got:?}");
            assert!(got.contains(&"--settings".to_string()), "{own} keeps the hooks: {got:?}");
        }
        // A path that isn't there is not passed on.
        let mut env = terminal_env(&fake, &settings);
        env.push(("MDT_MCP_CONFIG", fake.join("gone.json").display().to_string()));
        assert_eq!(lines(&run_bash("claude", &env)), vec!["--settings".to_string(), settings.display().to_string()]);
    }

    #[test]
    fn the_mcp_config_points_at_the_shim_and_nothing_secret() {
        let dir = tmp("mcpcfg");
        let path = write_mcp_config(&dir, Path::new("/apps/res/terminal/bin/mdt-mcp")).unwrap();
        let v: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let server = &v["mcpServers"][super::super::mcp::SERVER_NAME];
        assert_eq!(server["type"], "stdio");
        assert_eq!(server["command"], "/apps/res/terminal/bin/mdt-mcp");
        assert_eq!(server["args"], serde_json::json!([]));
        // The pane's token reaches the shim through its environment, never this file.
        let text = String::from_utf8(std::fs::read(&path).unwrap()).unwrap();
        assert!(!text.contains("TOKEN") && !text.contains("token"), "{text}");
    }

    #[test]
    fn the_pane_gets_the_mcp_config_only_with_tools_on() {
        let l = Launch {
            res_dir: "/r".into(),
            socket: "/h".into(),
            ctl_socket: "/c".into(),
            settings: "/s.json".into(),
            mcp_config: "/m.json".into(),
        };
        let has = |tools: bool| l.pane_env("p1", "tok", "ctl", tools).into_iter().any(|(k, v)| k == "MDT_MCP_CONFIG" && v == "/m.json");
        assert!(!has(false));
        assert!(has(true));
    }

    #[test]
    fn shim_passthrough_when_user_settings() {
        let fake = fake_claude("user");
        let settings = fake.join("hooks.json");
        std::fs::write(&settings, "{}").unwrap();
        let o = run_bash(
            "claude --settings mine.json foo",
            &terminal_env(&fake, &settings),
        );
        assert_eq!(lines(&o), vec!["--settings", "mine.json", "foo"]);
        let o = run_bash(
            "claude --settings=mine.json foo",
            &terminal_env(&fake, &settings),
        );
        assert_eq!(lines(&o), vec!["--settings=mine.json", "foo"]);
    }

    #[test]
    fn shim_passthrough_outside_terminal() {
        let fake = fake_claude("outside");
        let settings = fake.join("hooks.json");
        std::fs::write(&settings, "{}").unwrap();
        let mut env = terminal_env(&fake, &settings);
        env.retain(|(k, _)| *k != "MDT_TERMINAL_ID");
        assert_eq!(lines(&run_bash("claude foo", &env)), vec!["foo"]);
        // disabled, or settings file missing → untouched too
        let mut env = terminal_env(&fake, &settings);
        env.push(("MDT_CLAUDE_HOOKS_DISABLED", "1".into()));
        assert_eq!(lines(&run_bash("claude foo", &env)), vec!["foo"]);
        let env = terminal_env(&fake, &fake.join("missing.json"));
        assert_eq!(lines(&run_bash("claude foo", &env)), vec!["foo"]);
    }

    #[test]
    fn shim_skips_itself_on_path() {
        let fake = fake_claude("skip");
        let settings = fake.join("hooks.json");
        std::fs::write(&settings, "{}").unwrap();
        let mut env = terminal_env(&fake, &settings);
        env[0].1 = format!("{0}:{0}/:{1}:/usr/bin:/bin", shim_dir(), fake.display());
        let o = run_bash("claude foo", &env);
        assert_eq!(lines(&o).last().map(String::as_str), Some("foo"));
        assert_eq!(lines(&o)[0], "--settings");

        // no real claude anywhere → 127 + message, not a loop
        env[0].1 = format!("{0}:{0}:/usr/bin:/bin", shim_dir());
        let o = run_bash("claude foo", &env);
        assert_eq!(o.status.code(), Some(127));
        assert!(String::from_utf8_lossy(&o.stderr).contains("claude: command not found"));
    }

    fn hook_env(sock: &Path) -> Vec<(&'static str, String)> {
        vec![
            ("PATH", "/usr/bin:/bin".into()),
            ("MDT_HOOK_SOCKET", sock.display().to_string()),
            ("MDT_HOOK_TOKEN", "tok".into()),
            ("MDT_TERMINAL_ID", "t1".into()),
        ]
    }

    /// PATH with the shim dir and a fake `codex` (prints its args), plus the pane env.
    fn codex_env(name: &str) -> (PathBuf, Vec<(&'static str, String)>) {
        use std::os::unix::fs::PermissionsExt;
        let d = tmp(name);
        let f = d.join("codex");
        std::fs::write(&f, "#!/bin/sh\nfor a in \"$@\"; do echo \"$a\"; done\n").unwrap();
        std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o755)).unwrap();
        let home = d.join("codex-home");
        std::fs::create_dir_all(&home).unwrap();
        let env = vec![
            ("PATH", format!("{}:{}:/usr/bin:/bin", shim_dir(), d.display())),
            ("MDT_TERMINAL_ID", "t1".into()),
            ("MDT_SHIM_DIR", shim_dir()),
            ("MDT_HOOK_BIN", "/x/mdt hook".into()),
            ("CODEX_HOME", home.display().to_string()),
        ];
        (home, env)
    }

    #[test]
    fn codex_shim_injects_notify() {
        let (_, env) = codex_env("codex-inject");
        assert_eq!(lines(&run_bash("codex foo", &env)), vec!["-c", r#"notify=["/x/mdt hook","codex-notify"]"#, "foo"]);
    }

    #[test]
    fn codex_shim_keeps_user_notify() {
        let (home, env) = codex_env("codex-user");
        assert_eq!(lines(&run_bash("codex -c 'notify=[\"mine\"]' foo", &env)), vec![r#"-c"#, r#"notify=["mine"]"#, "foo"]);
        std::fs::write(home.join("config.toml"), "model = \"x\"\n  notify = [\"mine\"]\n").unwrap();
        assert_eq!(lines(&run_bash("codex foo", &env)), vec!["foo"]);
    }

    #[test]
    fn codex_shim_passthrough_outside_terminal() {
        let (_, mut env) = codex_env("codex-outside");
        env.push(("MDT_CODEX_HOOKS_DISABLED", "1".into()));
        assert_eq!(lines(&run_bash("codex foo", &env)), vec!["foo"]);
        env.retain(|(k, _)| *k != "MDT_TERMINAL_ID" && *k != "MDT_CODEX_HOOKS_DISABLED");
        assert_eq!(lines(&run_bash("codex foo", &env)), vec!["foo"]);
    }

    #[test]
    fn mdt_hook_maps_codex_notify() {
        let dir = tmp("codex-hook");
        let sock = dir.join("h.sock");
        let listener = std::os::unix::net::UnixListener::bind(&sock).unwrap();
        let reader = std::thread::spawn(move || {
            let (s, _) = listener.accept().unwrap();
            let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
            BufReader::new(&s).lines().next().and_then(|l| l.ok())
        });
        let hook = res().join("terminal/bin/mdt-hook");
        let json = r#"{"type":"agent-turn-complete","last-assistant-message":"done \"ok\""}"#;
        let o = run_bash(&format!("'{}' codex-notify '{json}'", hook.display()), &hook_env(&sock));
        assert!(o.status.success());
        let line = reader.join().unwrap().expect("hook sent a line");
        let m = crate::terminal::hooks::parse_line(&line, "tok").expect("valid line");
        assert_eq!(m.event, "codex-agent-turn-complete");
        assert_eq!(m.payload["last-assistant-message"], "done \"ok\"");
    }

    #[test]
    fn mdt_hook_sends_line() {
        let dir = tmp("hook");
        let sock = dir.join("h.sock");
        let listener = std::os::unix::net::UnixListener::bind(&sock).unwrap();
        // Mirror the app server: read lines until the client half-closes. A read
        // timeout instead of EOF means the hook never sent EOF.
        let reader = std::thread::spawn(move || {
            let (s, _) = listener.accept().unwrap();
            // EINVAL on macOS if the hook already closed (then reads just hit EOF).
            let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
            let lines = BufReader::new(&s).lines().collect::<Result<Vec<_>, _>>();
            // macOS: also keep the connection open after EOF (a stalled app), so a
            // hook that waits for the server to close (`nc -w 1` lingered ~1 s on
            // every Claude hook) fails the bound below. Elsewhere OpenBSD nc -N
            // waits for that close by design (capped by -w 1), so close like the app.
            (lines, cfg!(target_os = "macos").then_some(s))
        });
        let hook = res().join("terminal/bin/mdt-hook");
        let t0 = Instant::now();
        let o = run_bash(
            &format!(
                "echo '{{\"message\":\"hi\"}}' | '{}' claude-Notification",
                hook.display()
            ),
            &hook_env(&sock),
        );
        let took = t0.elapsed();
        assert!(o.status.success());
        assert!(o.stdout.is_empty());
        let (got, _open) = reader.join().unwrap();
        let got = got.expect("hook sent EOF");
        // Claude blocks on every hook, so the send must not linger.
        assert!(took < Duration::from_millis(300), "mdt-hook took {took:?}");
        let m = crate::terminal::hooks::parse_line(&got[0], "tok").expect("valid line");
        assert_eq!(m.event, "claude-Notification");
        assert_eq!(m.terminal_id, "t1");
        assert_eq!(m.payload["message"], "hi");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn mdt_hook_silent_without_env() {
        let hook = res().join("terminal/bin/mdt-hook");
        let o = run_bash(
            &format!("echo '{{}}' | '{}' claude-Stop", hook.display()),
            &[("PATH", "/usr/bin:/bin".into())],
        );
        assert!(o.status.success());
        assert!(o.stdout.is_empty());
        // socket env set but nobody listening: still silent, exit 0
        let o = run_bash(
            &format!("'{}' shell-prompt", hook.display()),
            &hook_env(Path::new("/nonexistent/h.sock")),
        );
        assert!(o.status.success());
        assert!(o.stdout.is_empty());
    }

    #[test]
    fn zsh_integration_keeps_user_rc() {
        if !Path::new("/bin/zsh").exists() {
            return;
        }
        let home = tmp("zhome");
        let user = tmp("zdot");
        std::fs::write(
            user.join(".zshrc"),
            "export MDT_TEST_MARK=1\nexport PATH=/usr/bin:$PATH\n",
        )
        .unwrap();
        let base = vec![
            ("HOME".to_string(), home.display().to_string()),
            ("ZDOTDIR".to_string(), user.display().to_string()),
            ("PATH".to_string(), "/usr/bin:/bin".to_string()),
        ];
        // shell_launch reads the app's env for ZDOTDIR/PATH; run it in a child-like view via base env.
        let (argv, env) = launch_with_app_env("/bin/zsh", &base);
        assert_eq!(argv, vec!["/bin/zsh".to_string(), "-l".into()]);
        let mut c = Command::new(&argv[0]);
        c.args(&argv[1..])
            .args([
                "-i",
                "-c",
                "echo $MDT_TEST_MARK; command -v claude; echo $ZDOTDIR; echo $HISTFILE",
            ])
            .env_clear()
            .stdin(Stdio::null());
        for (k, v) in base.iter().chain(env.iter()) {
            c.env(k, v);
        }
        let o = c.output().unwrap();
        let out = lines(&o);
        assert_eq!(
            out,
            vec![
                "1".to_string(),
                format!("{}/claude", shim_dir()),
                user.display().to_string(),
                user.join(".zsh_history").display().to_string(),
            ],
            "stderr: {}",
            String::from_utf8_lossy(&o.stderr)
        );
        let _ = std::fs::remove_dir_all(&home);
        let _ = std::fs::remove_dir_all(&user);
    }

    /// Output with OSC sequences (BEL-terminated, as our rc files write them) removed.
    fn strip_osc(s: &str) -> String {
        let mut out = String::new();
        let mut rest = s;
        while let Some(i) = rest.find("\x1b]") {
            out.push_str(&rest[..i]);
            rest = rest[i..].split_once('\x07').map_or("", |(_, r)| r);
        }
        out + rest
    }

    /// Runs the bash integration with `bashrc` as the user's ~/.bashrc and returns everything
    /// the shell wrote. stdout and stderr share one pipe, like a terminal: bash writes its
    /// prompts (and PS0) to stderr, the hooks to stdout, and their order matters.
    fn interactive_bash(name: &str, bashrc: &str) -> Option<String> {
        use std::io::{Read, Write};
        if !Path::new("/bin/bash").exists() {
            return None;
        }
        let home = tmp(name);
        std::fs::write(home.join(".bashrc"), format!("PS1=\n{bashrc}\n")).unwrap();
        let app = |k: &str| (k == "PATH").then(|| "/usr/bin:/bin".to_string());
        let (argv, env) = shell_launch_with("/bin/bash", &res(), vec![], &app);
        let (mut rd, wr) = std::io::pipe().unwrap();
        let mut c = Command::new(&argv[0]);
        c.args(&argv[1..])
            .env_clear()
            .env("HOME", &home)
            .current_dir(&home)
            .stdin(Stdio::piped())
            .stdout(wr.try_clone().unwrap())
            .stderr(wr);
        for (k, v) in &env {
            c.env(k, v);
        }
        let mut child = c.spawn().unwrap();
        drop(c); // close our copies of the pipe's write end so the read below sees EOF
        // one command line, a failing one, two empty Enters, exit
        child
            .stdin
            .take()
            .unwrap()
            .write_all(b"echo hi there; echo $_\nfalse\n\n\nexit\n")
            .unwrap();
        let mut raw = String::new();
        rd.read_to_string(&mut raw).unwrap();
        child.wait().unwrap();
        let _ = std::fs::remove_dir_all(&home);
        Some(raw)
    }

    /// Prompts: the first one, after each of 2 commands, and 2 empty Enters; commands: 2 lines
    /// and `exit`. C only ever comes before a command, never after a prompt.
    fn assert_bash_marks(raw: &str) {
        let out: Vec<String> = strip_osc(raw).lines().map(String::from).collect();
        assert!(out.windows(2).any(|w| w == ["hi there", "there"]), "{out:?}");
        assert!(out.iter().any(|l| l == "user-pc"), "{out:?}");
        let count = |m: &str| raw.matches(m).count();
        assert_eq!((count("\x1b]133;A\x07"), count("\x1b]133;C\x07")), (5, 3), "{raw:?}");
        assert!(!raw.contains("\x1b]133;A\x07\x1b]133;C\x07"), "C right after a prompt: {raw:?}");
        // B (end of prompt) for every prompt, always after its A and before the next C.
        assert_eq!(assert_b_between_a_and_c(raw), 5, "{raw:?}");
        // D carries each command's exit status, ahead of the next prompt mark (also re-sent
        // on empty Enters, which the app ignores: no C before them).
        assert!(raw.contains("hi there\nthere\n\x1b]133;D;0\x07"), "{raw:?}");
        assert!(raw.contains("\x1b]133;C\x07\x1b]133;D;1\x07"), "{raw:?}");
        assert!(raw.contains("\x1b]7;file://"), "{raw:?}");
    }

    #[test]
    fn bash_integration_keeps_underscore_and_prompt_command() {
        let Some(raw) = interactive_bash("bhome", "PROMPT_COMMAND='echo user-pc'") else { return };
        assert_bash_marks(&raw);
    }

    /// A profile using the bash >= 5.1 array form. Assigning a string only replaced element 0,
    /// so the other elements ran after the prompt mark and the DEBUG trap reported a phantom
    /// "command started": every finished command looked like it was still running.
    #[test]
    fn bash_integration_with_array_prompt_command() {
        let Some(raw) = interactive_bash("barr", "PROMPT_COMMAND=('echo user-pc' true)") else { return };
        assert_bash_marks(&raw);
    }

    #[test]
    fn zsh_integration_writes_prompt_marks() {
        if !Path::new("/bin/zsh").exists() {
            return;
        }
        let home = tmp("zmarks");
        let app = |k: &str| match k {
            "PATH" => Some("/usr/bin:/bin".to_string()),
            "HOME" => Some(home.display().to_string()),
            _ => None,
        };
        let (argv, env) = shell_launch_with("/bin/zsh", &res(), vec![], &app);
        // `-i` + script on stdin: precmd runs before each prompt, preexec before each command.
        let o = Command::new(&argv[0])
            .args(&argv[1..])
            .arg("-i")
            .env_clear()
            .env("HOME", &home)
            .envs(env.iter().map(|(k, v)| (k, v)))
            .current_dir(&home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .and_then(|mut c| {
                use std::io::Write;
                c.stdin.take().unwrap().write_all(b"echo one\nfalse\nexit\n")?;
                c.wait_with_output()
            })
            .unwrap();
        let raw = String::from_utf8_lossy(&o.stdout).to_string();
        assert!(raw.contains("\x1b]133;A\x07") && raw.contains("\x1b]133;C\x07"), "{raw:?}");
        assert!(raw.contains("\x1b]133;D;0\x07") && raw.contains("\x1b]133;D;1\x07"), "{raw:?}");
        assert!(strip_osc(&raw).contains("one"), "{raw:?}");
        let _ = std::fs::remove_dir_all(&home);
    }

    /// Every OSC 133 B follows an A with no C between them; returns how many prompts got a B.
    /// A prompt can carry several B (the line editor redraws the prompt): the last one counts.
    fn assert_b_between_a_and_c(raw: &str) -> usize {
        let marks: Vec<&str> = raw.split("\x1b]133;").skip(1).map(|m| &m[..1]).collect();
        let mut with_b = 0;
        for (i, m) in marks.iter().enumerate() {
            if *m == "B" {
                let prev = marks[..i].iter().rev().find(|k| matches!(**k, "A" | "C"));
                assert_eq!(prev, Some(&"A"), "B not after a prompt: {marks:?}");
                if marks[..i].iter().rev().find(|k| matches!(**k, "A" | "B")) == Some(&"A") {
                    with_b += 1;
                }
            }
        }
        with_b
    }

    /// zsh marks the end of the prompt from zle-line-init, which only runs with a terminal.
    #[test]
    fn zsh_marks_end_of_prompt_in_a_pty() {
        use portable_pty::{native_pty_system, CommandBuilder, PtySize};
        use std::io::{Read, Write};
        if !Path::new("/bin/zsh").exists() {
            return;
        }
        let home = tmp("zpty");
        // A theme that rebuilds PROMPT before every prompt (p10k/starship style).
        std::fs::write(home.join(".zshrc"), "precmd() { PROMPT='theme> ' }\n").unwrap();
        let app = |k: &str| match k {
            "PATH" => Some("/usr/bin:/bin".to_string()),
            "HOME" => Some(home.display().to_string()),
            _ => None,
        };
        let (argv, env) = shell_launch_with("/bin/zsh", &res(), vec![], &app);
        let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 }).unwrap();
        let mut cmd = CommandBuilder::new(&argv[0]);
        cmd.args(&argv[1..]);
        cmd.env_clear();
        cmd.env("HOME", &home);
        cmd.env("TERM", "xterm-256color");
        for (k, v) in &env {
            cmd.env(k, v);
        }
        cmd.cwd(&home);
        let mut child = pair.slave.spawn_command(cmd).unwrap();
        drop(pair.slave);
        let mut rd = pair.master.try_clone_reader().unwrap();
        let out = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let o = out.clone();
        std::thread::spawn(move || {
            let mut b = [0u8; 4096];
            while let Ok(n) = rd.read(&mut b) {
                if n == 0 {
                    break;
                }
                o.lock().unwrap().extend_from_slice(&b[..n]);
            }
        });
        let mut w = pair.master.take_writer().unwrap();
        let text = || String::from_utf8_lossy(&out.lock().unwrap()).to_string();
        let until = |f: &dyn Fn(&str) -> bool| {
            let t = Instant::now();
            while t.elapsed() < Duration::from_secs(10) && !f(&text()) {
                std::thread::sleep(Duration::from_millis(20));
            }
        };
        until(&|s| s.contains("\x1b]133;B\x07"));
        w.write_all(b"echo one\r").unwrap();
        until(&|s| s.matches("\x1b]133;B\x07").count() >= 2);
        let _ = child.kill();
        let raw = text();
        assert_eq!(assert_b_between_a_and_c(&raw), 2, "{raw:?}");
        let _ = std::fs::remove_dir_all(&home);
    }

    /// shell_launch with the given app env values for ZDOTDIR/HOME/PATH.
    fn launch_with_app_env(
        shell: &str,
        app: &[(String, String)],
    ) -> (Vec<String>, Vec<(String, String)>) {
        let get = |k: &str| app.iter().find(|(n, _)| n == k).map(|(_, v)| v.clone());
        shell_launch_with(shell, &res(), vec![], &get)
    }

    #[test]
    fn launch_shapes() {
        let app = |k: &str| match k {
            "HOME" => Some("/h".to_string()),
            "PATH" => Some("/usr/bin".to_string()),
            _ => None,
        };
        let shim = shim_dir();
        let get = |env: &[(String, String)], k: &str| {
            env.iter().find(|(n, _)| n == k).map(|(_, v)| v.clone())
        };

        let (argv, env) =
            shell_launch_with("/bin/zsh", &res(), vec![("X".into(), "1".into())], &app);
        assert_eq!(argv, vec!["/bin/zsh", "-l"]);
        assert_eq!(
            get(&env, "ZDOTDIR"),
            Some(res().join("terminal/zsh").display().to_string())
        );
        assert_eq!(get(&env, "MDT_USER_ZDOTDIR").as_deref(), Some("/h"));
        assert_eq!(get(&env, "PATH"), Some(format!("{shim}:/usr/bin")));
        assert_eq!(get(&env, "MDT_SHIM_DIR"), Some(shim.clone()));
        assert_eq!(get(&env, "MDT_HOOK_BIN"), Some(format!("{shim}/mdt-hook")));
        assert_eq!(get(&env, "X").as_deref(), Some("1"));

        let (argv, env) = shell_launch_with("/bin/bash", &res(), vec![], &app);
        let rc = res().join("terminal/bash/rc.bash").display().to_string();
        assert_eq!(
            argv,
            vec!["/bin/bash".to_string(), "--rcfile".into(), rc, "-i".into()]
        );
        assert_eq!(get(&env, "ZDOTDIR"), None);

        let (argv, env) = shell_launch_with("/opt/homebrew/bin/fish", &res(), vec![], &app);
        assert_eq!(argv, vec!["/opt/homebrew/bin/fish", "-l"]);
        assert_eq!(get(&env, "PATH"), Some(format!("{shim}:/usr/bin")));

        let off = |k: &str| {
            if k == "MDT_SHELL_INTEGRATION" {
                Some("0".to_string())
            } else {
                app(k)
            }
        };
        let (argv, env) = shell_launch_with("/bin/zsh", &res(), vec![], &off);
        assert_eq!(argv, vec!["/bin/zsh", "-l"]);
        assert_eq!(get(&env, "ZDOTDIR"), None);
        assert_eq!(get(&env, "PATH"), Some(format!("{shim}:/usr/bin")));

        // resources missing or relative → plain login shell: no shim on PATH, no
        // ZDOTDIR/rcfile, no MDT_* (incl. MDT_CLAUDE_SETTINGS) at all
        let pane = vec![("MDT_CLAUDE_SETTINGS".to_string(), "/s.json".to_string())];
        for dir in [
            Path::new("/nonexistent"),
            Path::new("resources"),
            Path::new(""),
        ] {
            for sh in ["/bin/zsh", "/bin/bash"] {
                let (argv, env) = shell_launch_with(sh, dir, pane.clone(), &app);
                assert_eq!(argv, vec![sh, "-l"], "{dir:?}");
                assert!(env.is_empty(), "{dir:?} {env:?}");
            }
        }
        assert!(resources_ok(&res()));
        assert!(!resources_ok(Path::new("resources")));
    }

    #[test]
    fn hooks_settings_shape() {
        let v = claude_hooks_settings(Path::new("/A B/it's/mdt-hook"));
        let hooks = v["hooks"].as_object().unwrap();
        let mut keys: Vec<_> = hooks.keys().cloned().collect();
        keys.sort();
        assert_eq!(
            keys,
            vec![
                "Notification",
                "PreToolUse",
                "SessionEnd",
                "Stop",
                "UserPromptSubmit"
            ]
        );
        for (ev, groups) in hooks {
            let g = &groups[0];
            assert_eq!(g["hooks"][0]["type"], "command");
            let bin = "'/A B/it'\\''s/mdt-hook'";
            assert_eq!(
                g["hooks"][0]["command"],
                format!("[ ! -x {bin} ] || {bin} claude-{ev}")
            );
        }
        assert_eq!(hooks["PreToolUse"][0]["matcher"], "*");
    }

    /// Runs one generated hook command the way Claude does (`sh -c`, JSON on stdin).
    fn run_hook_command(settings: &Value, ev: &str) -> Output {
        let cmd = settings["hooks"][ev][0]["hooks"][0]["command"].as_str().unwrap();
        let mut child = Command::new("/bin/sh")
            .args(["-c", cmd])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        use std::io::Write;
        // A command that exits without reading its input closes the pipe first.
        let _ = child.stdin.take().unwrap().write_all(b"{}");
        child.wait_with_output().unwrap()
    }

    #[test]
    fn hook_command_is_silent_when_the_helper_is_gone() {
        // e.g. a deleted dev build: no "hook error" on every prompt and tool call
        let gone = tmp("hook-gone").join("dev build/target/debug/resources/terminal/bin/mdt-hook");
        let v = claude_hooks_settings(&gone);
        for ev in ["UserPromptSubmit", "PreToolUse", "Notification", "Stop", "SessionEnd"] {
            let o = run_hook_command(&v, ev);
            assert!(o.status.success(), "{ev}: {o:?}");
            assert!(o.stdout.is_empty() && o.stderr.is_empty(), "{ev}: {o:?}");
        }
    }

    #[test]
    fn hook_command_runs_the_helper_when_present() {
        let root = tmp("hook-present");
        let d = root.join("it's here");
        std::fs::create_dir_all(&d).unwrap();
        let bin = d.join("mdt-hook");
        let out = root.join("out");
        std::fs::write(&bin, format!("#!/bin/sh\n{{ echo \"$1\"; cat; }} > '{}'\n", out.display())).unwrap();
        std::fs::set_permissions(&bin, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let o = run_hook_command(&claude_hooks_settings(&bin), "Stop");
        assert!(o.status.success(), "{o:?}");
        assert_eq!(std::fs::read_to_string(&out).unwrap(), "claude-Stop\n{}");
    }

    #[test]
    fn dev_builds_write_their_own_config_files() {
        let d = Path::new("/data");
        assert_eq!(config_path(d, "claude-hooks", false), Path::new("/data/terminal/claude-hooks.json"));
        assert_eq!(config_path(d, "claude-hooks", true), Path::new("/data/terminal/claude-hooks-dev.json"));
        assert_eq!(config_path(d, "mcp", true), Path::new("/data/terminal/mcp-dev.json"));
        // tests are a debug build: they must never touch the installed app's file
        let data = tmp("devfiles");
        let path = write_claude_settings(&data, Path::new("/r/terminal/bin/mdt-hook")).unwrap();
        assert_eq!(path, data.join("terminal/claude-hooks-dev.json"));
        assert!(!data.join("terminal/claude-hooks.json").exists());
    }

    #[test]
    fn settings_are_regenerated_when_the_helper_path_changes() {
        let path = tmp("regen").join("terminal/claude-hooks.json");
        let read = || std::fs::read_to_string(&path).unwrap();
        let installed = Path::new("/Applications/MyDevTools.app/Contents/Resources/resources/terminal/bin/mdt-hook");
        // a stale file left by a dev build
        write_claude_settings_to(&path, Path::new("/src/apps/desktop/src-tauri/target/debug/resources/terminal/bin/mdt-hook")).unwrap();
        assert!(read().contains("target/debug"));

        write_claude_settings_to(&path, installed).unwrap();
        assert!(!read().contains("target/debug"));
        assert!(read().contains("/Applications/MyDevTools.app/"));

        // unchanged → not rewritten
        let bytes = serde_json::to_vec_pretty(&claude_hooks_settings(installed)).unwrap();
        assert!(!write_if_changed(&path, &bytes).unwrap());
        assert!(write_if_changed(&path, b"{}").unwrap());
        // no temp files left behind
        let names: Vec<_> = std::fs::read_dir(path.parent().unwrap()).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, vec![std::ffi::OsString::from("claude-hooks.json")]);
    }

    #[test]
    fn refresh_restores_configs_another_build_overwrote() {
        let data = tmp("refresh");
        let l = Launch {
            res_dir: "/Applications/MyDevTools.app/Contents/Resources/resources".into(),
            socket: "/h".into(),
            ctl_socket: "/c".into(),
            settings: data.join("terminal/claude-hooks.json"),
            mcp_config: data.join("terminal/mcp.json"),
        };
        write_claude_settings_to(&l.settings, Path::new("/gone/dev/mdt-hook")).unwrap();
        write_mcp_config_to(&l.mcp_config, Path::new("/gone/dev/mdt-mcp")).unwrap();
        l.refresh_configs();
        let settings: Value = serde_json::from_slice(&std::fs::read(&l.settings).unwrap()).unwrap();
        assert_eq!(settings, claude_hooks_settings(&l.hook_bin()));
        let mcp: Value = serde_json::from_slice(&std::fs::read(&l.mcp_config).unwrap()).unwrap();
        assert_eq!(mcp, mcp_config(&l.mcp_bin()));
        // removed entirely → recreated
        std::fs::remove_file(&l.settings).unwrap();
        l.refresh_configs();
        assert!(l.settings.is_file());
    }
}
