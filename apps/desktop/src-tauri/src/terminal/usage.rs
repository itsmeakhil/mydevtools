//! Agent rate-limit meters, read from what the agent CLIs already wrote on this machine.
//!
//! Nothing here calls an API or an agent: it reads the session log the agent left behind, the way
//! the Changes panel reads `git`. Only Codex records its limit windows locally today (every
//! `token_count` event in a rollout carries `rate_limits`), so only Codex gets a meter; the UI
//! shows nothing at all for an agent that reports nothing, rather than a zero that looks like
//! headroom.
//!
//! The reading is the last one the agent wrote, not a live one. That stays true while the window
//! lasts — usage only climbs until it resets — so a window whose `resets_at` has passed is dropped
//! instead of being shown stale.

use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentUsage {
    /// Manifest id of the agent (`codex`), for the UI to name.
    pub agent: String,
    /// Percent of the window used, 0–100.
    pub percent: f64,
    /// Length of the window in minutes (300 = 5h, 10080 = a week).
    pub window_minutes: u64,
    /// Unix seconds at which the window resets.
    pub resets_at: i64,
}

/// Enough of the end of a rollout to hold its last `token_count` event.
const TAIL_BYTES: u64 = 1 << 20;
/// `sessions/<year>/<month>/<day>/<file>` plus room for a layout change.
const MAX_DEPTH: usize = 5;

pub(super) fn codex_home() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("CODEX_HOME") {
        return Some(PathBuf::from(dir));
    }
    Some(PathBuf::from(std::env::var_os("HOME")?).join(".codex"))
}

/// The most recently written `.jsonl` under `dir` — the session that last reported a limit.
/// By write time, not by name: a resumed older session is still the current one.
fn newest_jsonl(dir: &Path, depth: usize) -> Option<(std::time::SystemTime, PathBuf)> {
    let mut best: Option<(std::time::SystemTime, PathBuf)> = None;
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        let found = if meta.is_dir() {
            if depth == 0 {
                continue;
            }
            newest_jsonl(&path, depth - 1)
        } else if path.extension().is_some_and(|e| e == "jsonl") {
            meta.modified().ok().map(|t| (t, path))
        } else {
            None
        };
        if let Some(found) = found {
            if best.as_ref().is_none_or(|b| found.0 > b.0) {
                best = Some(found);
            }
        }
    }
    best
}

/// The last `max` bytes of a file as text. A rollout grows without bound and the event we want is
/// at its end, so the whole file is never read.
fn tail(path: &Path, max: u64) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = std::fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    if len > max {
        f.seek(SeekFrom::Start(len - max)).ok()?;
    }
    let mut buf = Vec::new();
    f.read_to_end(&mut buf).ok()?;
    // The seek can land mid-character, and a rollout can hold any text: lossy, never an error.
    Some(String::from_utf8_lossy(&buf).into_owned())
}

/// First value under `key`, at any depth. The agent is free to move the field inside its event
/// envelope between versions; the field's own shape is what we depend on.
fn find_key<'a>(v: &'a serde_json::Value, key: &str) -> Option<&'a serde_json::Value> {
    match v {
        serde_json::Value::Object(m) => match m.get(key) {
            Some(hit) => Some(hit),
            None => m.values().find_map(|x| find_key(x, key)),
        },
        serde_json::Value::Array(a) => a.iter().find_map(|x| find_key(x, key)),
        _ => None,
    }
}

/// One window of a `rate_limits` object. `written` (unix seconds) dates the reading, for the older
/// shape that gives `resets_in_seconds` instead of an absolute `resets_at`.
fn window(v: &serde_json::Value, written: i64, now: i64) -> Option<(f64, u64, i64)> {
    let percent = v.get("used_percent")?.as_f64()?;
    let minutes = v.get("window_minutes").and_then(|x| x.as_u64()).unwrap_or(0);
    let resets = match v.get("resets_at").and_then(|x| x.as_i64()) {
        Some(at) => at,
        None => written + v.get("resets_in_seconds").and_then(|x| x.as_i64()).unwrap_or(0),
    };
    // A window that has already reset says nothing about now, and 0 minutes names no window.
    (resets > now && minutes > 0 && (0.0..=100.0).contains(&percent)).then_some((percent, minutes, resets))
}

/// Codex's windows from its newest rollout under `sessions`. Empty when it has none still open.
fn codex_usage_in(sessions: &Path, now: i64) -> Vec<AgentUsage> {
    let Some((mtime, path)) = newest_jsonl(sessions, MAX_DEPTH) else { return Vec::new() };
    let written = mtime
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(now);
    let Some(text) = tail(&path, TAIL_BYTES) else { return Vec::new() };
    // Last line first: the newest reading in the file wins, and a truncated first line is skipped
    // by the parse rather than by counting bytes.
    let limits = text.lines().rev().filter(|l| l.contains("rate_limits")).find_map(|line| {
        let v: serde_json::Value = serde_json::from_str(line).ok()?;
        find_key(&v, "rate_limits").cloned()
    });
    let Some(limits) = limits else { return Vec::new() };
    ["primary", "secondary"]
        .iter()
        .filter_map(|k| window(limits.get(k)?, written, now))
        .map(|(percent, window_minutes, resets_at)| AgentUsage {
            agent: "codex".into(),
            percent,
            window_minutes,
            resets_at,
        })
        .collect()
}

/// Every agent limit window still open on this machine.
pub fn usage(now: i64) -> Vec<AgentUsage> {
    codex_home().map(|h| codex_usage_in(&h.join("sessions"), now)).unwrap_or_default()
}

#[tauri::command]
pub async fn terminal_agent_usage() -> Vec<AgentUsage> {
    let now = std::time::UNIX_EPOCH.elapsed().map(|d| d.as_secs() as i64).unwrap_or(0);
    tauri::async_runtime::spawn_blocking(move || usage(now)).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn event(primary: &str, secondary: &str) -> String {
        format!(
            r#"{{"type":"event_msg","payload":{{"type":"token_count","rate_limits":{{"primary":{primary},"secondary":{secondary}}}}}}}"#
        )
    }

    #[test]
    fn reads_the_newest_rollout_and_drops_a_window_that_already_reset() {
        let dir = std::env::temp_dir().join(format!("mdt-usage-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let now = 1_000_000i64;

        // Older session, still open, with a higher number: it must not win.
        write(
            &dir.join("2026/09/22/rollout-old.jsonl"),
            &format!("{}\n", event(r#"{"used_percent":99.0,"window_minutes":300,"resets_at":2000000}"#, "null")),
        );
        std::thread::sleep(std::time::Duration::from_millis(20));
        write(
            &dir.join("2026/12/01/rollout-new.jsonl"),
            &format!(
                "not json\n{}\n{}\n",
                event(r#"{"used_percent":12.0,"window_minutes":300,"resets_at":2000000}"#, "null"),
                event(
                    r#"{"used_percent":53.0,"window_minutes":300,"resets_at":1000600}"#,
                    // Already past: shown stale it would read as 43% of the week left untouched.
                    r#"{"used_percent":43.0,"window_minutes":10080,"resets_at":999999}"#,
                ),
            ),
        );

        assert_eq!(
            codex_usage_in(&dir, now),
            vec![AgentUsage { agent: "codex".into(), percent: 53.0, window_minutes: 300, resets_at: 1_000_600 }],
        );

        // Nothing to read: no meter, never an error.
        assert_eq!(codex_usage_in(&dir.join("nope"), now), Vec::new());
        write(&dir.join("2026/12/02/rollout-quiet.jsonl"), "{\"type\":\"message\"}\n");
        assert_eq!(codex_usage_in(&dir, now), Vec::new());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dates_the_older_shape_from_the_file_it_was_written_in() {
        let v = serde_json::json!({ "used_percent": 70.0, "window_minutes": 300, "resets_in_seconds": 600 });
        assert_eq!(window(&v, 1_000_000, 1_000_000), Some((70.0, 300, 1_000_600)));
        // The same reading, a day later: that window is long gone.
        assert_eq!(window(&v, 1_000_000, 1_100_000), None);
        // Junk in, nothing out.
        assert_eq!(window(&serde_json::json!({ "used_percent": 101.0, "window_minutes": 300, "resets_at": 2_000_000 }), 0, 0), None);
        assert_eq!(window(&serde_json::json!({ "used_percent": 10.0, "resets_at": 2_000_000 }), 0, 0), None);
        assert_eq!(window(&serde_json::json!({}), 0, 0), None);
    }

    #[test]
    fn finds_the_field_wherever_the_envelope_puts_it() {
        let v = serde_json::json!({ "a": [{ "b": { "rate_limits": { "primary": 1 } } }] });
        assert_eq!(find_key(&v, "rate_limits").and_then(|x| x.get("primary")), Some(&serde_json::json!(1)));
        assert!(find_key(&serde_json::json!({ "a": 1 }), "rate_limits").is_none());
    }
}
