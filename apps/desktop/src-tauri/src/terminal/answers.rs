//! Answering an agent's blocking prompt from the sidebar.
//!
//! The table of which prompts may be answered, and with which key, is `agents/answers.toml`.
//! Both steps live here, in Rust, so that nothing can change on screen between seeing a
//! prompt and sending a key for it: `terminal_answer` re-detects the screen itself and
//! refuses when the rule it is given is no longer the one matching.
//!
//! A click sends exactly one key. There is no "always allow", no rule that answers itself,
//! and no free text — only the keys in `KEYS`.

use super::detect::State;
use super::pty::TerminalState;
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::{Arc, LazyLock};
use tauri::State as TauriState;

/// Keys an answer may send, as the bytes a keyboard would.
const KEYS: &[(&str, &[u8])] = &[
    ("1", b"1"),
    ("2", b"2"),
    ("3", b"3"),
    ("y", b"y"),
    ("n", b"n"),
    ("enter", b"\r"),
    ("esc", b"\x1b"),
];

fn key_bytes(key: &str) -> Option<&'static [u8]> {
    KEYS.iter().find(|(k, _)| *k == key).map(|(_, b)| *b)
}

/// agent id → rule id → answer name → key.
type Table = BTreeMap<String, BTreeMap<String, BTreeMap<String, String>>>;

static ANSWERS: LazyLock<Table> = LazyLock::new(|| {
    let mut t: Table = toml::from_str(include_str!("agents/answers.toml"))
        .map_err(|e| eprintln!("terminal: answers.toml: {e}"))
        .unwrap_or_default();
    // A key the table does not define cannot be sent, so drop it at load rather than
    // offering a button that would do nothing.
    for rules in t.values_mut() {
        for answers in rules.values_mut() {
            answers.retain(|name, key| {
                let ok = key_bytes(key).is_some();
                if !ok {
                    eprintln!("terminal: answers.toml: unknown key {key:?} for {name:?}");
                }
                ok
            });
        }
    }
    t
});

/// The answers offered for a rule, in table order; empty when the rule is not listed.
fn answers_for(agent: &str, rule: &str) -> Vec<String> {
    ANSWERS.get(agent).and_then(|r| r.get(rule)).map(|a| a.keys().cloned().collect()).unwrap_or_default()
}

/// How many screen lines a row shows as the prompt's preview.
const TAIL_LINES: usize = 12;

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PromptInfo {
    pub agent: String,
    pub rule: String,
    /// Answer names this rule allows (`yes`, `no`); empty means "open the pane instead".
    pub answers: Vec<String>,
    /// Last lines of the screen, masked, so the row can show what is being asked.
    pub tail: String,
}

/// What pane `id` is blocked on, or `None` when it is not blocked on anything we can read.
#[tauri::command]
pub fn terminal_prompt(state: TauriState<'_, Arc<TerminalState>>, id: String) -> Option<PromptInfo> {
    let s = state.get(&id).ok()?;
    let (agent, rule, screen) = s.detect_now()?;
    (screen == State::Blocked).then(|| PromptInfo {
        agent: agent.to_string(),
        rule: rule.to_string(),
        answers: answers_for(agent, rule),
        tail: s.tail(TAIL_LINES),
    })
}

/// Answer the prompt on screen with `answer` (a name from `terminal_prompt`). Refuses unless
/// the pane is still blocked on `rule` *and* its screen still reads `tail`, the masked tail
/// `terminal_prompt` gave the row: two approval prompts in a row share a rule, so the rule
/// alone would let an Allow drawn for `rm -rf build` land on `rm -rf ~`.
#[tauri::command]
pub fn terminal_answer(
    state: TauriState<'_, Arc<TerminalState>>,
    id: String,
    rule: String,
    tail: String,
    answer: String,
) -> Result<(), String> {
    let s = state.get(&id)?;
    let key = key_for(s.detect_now(), &s.tail(TAIL_LINES), &rule, &tail, &answer)?;
    state.input(&id);
    s.write_key(key)
}

/// The key for `answer`, given what the screen matches right now. `current` is
/// `Session::detect_now`: the agent, the rule and the state it reports; `tail_now` is the
/// screen's masked tail now, `tail_shown` the one the row was drawn from.
fn key_for(
    current: Option<(&str, &str, State)>,
    tail_now: &str,
    rule: &str,
    tail_shown: &str,
    answer: &str,
) -> Result<&'static [u8], String> {
    // Anything but "still blocked on that same prompt" means the pane moved on since the row
    // was drawn, so the key would land on whatever is there now.
    let (agent, now, state) = current.ok_or("prompt changed")?;
    if now != rule || state != State::Blocked || tail_now != tail_shown {
        return Err("prompt changed".into());
    }
    ANSWERS
        .get(agent)
        .and_then(|r| r.get(rule))
        .and_then(|a| a.get(answer))
        .and_then(|k| key_bytes(k))
        .ok_or_else(|| "no such answer".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_loads_with_known_keys_only() {
        let claude = ANSWERS.get("claude").expect("claude rules");
        for rule in ["bash_permission_prompt", "generic_permission_prompt"] {
            let a = claude.get(rule).unwrap_or_else(|| panic!("{rule}"));
            assert_eq!(a.get("yes").map(String::as_str), Some("1"), "{rule}");
            assert_eq!(a.get("no").map(String::as_str), Some("esc"), "{rule}");
        }
        for (_, rules) in ANSWERS.iter() {
            for (rule, answers) in rules {
                assert!(!answers.is_empty(), "{rule} has no usable answer");
                for key in answers.values() {
                    assert!(key_bytes(key).is_some(), "{rule}: {key}");
                }
                // "Don't ask again" widens permission; it is never offered from a click.
                assert!(answers.keys().all(|n| n == "yes" || n == "no"), "{rule}: {:?}", answers.keys());
            }
        }
    }

    #[test]
    fn unlisted_rules_get_no_answers() {
        assert!(answers_for("claude", "live_prompt_box").is_empty());
        assert!(answers_for("codex", "live_strong_blocker").is_empty(), "codex keys are not verified yet");
        assert!(answers_for("nosuchagent", "nosuchrule").is_empty());
        assert_eq!(answers_for("claude", "bash_permission_prompt"), vec!["no".to_string(), "yes".to_string()]);
    }

    #[test]
    fn an_answer_lands_only_on_the_prompt_it_was_drawn_for() {
        let blocked = Some(("claude", "bash_permission_prompt", State::Blocked));
        let key_for = |current, rule, answer| key_for(current, "Bash(rm -rf build)", rule, "Bash(rm -rf build)", answer);
        assert_eq!(key_for(blocked, "bash_permission_prompt", "yes"), Ok(&b"1"[..]));
        assert_eq!(key_for(blocked, "bash_permission_prompt", "no"), Ok(&b"\x1b"[..]));
        // The screen moved to another prompt, to a non-blocked state, or to nothing at all.
        for (current, rule) in [
            (Some(("claude", "generic_permission_prompt", State::Blocked)), "bash_permission_prompt"),
            (Some(("claude", "bash_permission_prompt", State::Working)), "bash_permission_prompt"),
            (Some(("claude", "bash_permission_prompt", State::Idle)), "bash_permission_prompt"),
            (None, "bash_permission_prompt"),
        ] {
            assert_eq!(key_for(current, rule, "yes"), Err("prompt changed".into()), "{current:?}");
        }
        // An answer the table does not list for this rule sends nothing.
        for answer in ["always", "2", "", "yes "] {
            assert_eq!(key_for(blocked, "bash_permission_prompt", answer), Err("no such answer".into()), "{answer:?}");
        }
        // A rule with no table entry has no keys at all, even while blocked.
        let other = Some(("codex", "live_strong_blocker", State::Blocked));
        assert_eq!(key_for(other, "live_strong_blocker", "yes"), Err("no such answer".into()));
    }

    #[test]
    fn an_answer_does_not_land_on_the_next_prompt_of_the_same_rule() {
        // Back-to-back Bash approvals: same agent, same rule, same state — different command.
        let blocked = Some(("claude", "bash_permission_prompt", State::Blocked));
        assert_eq!(
            super::key_for(blocked, "Bash(rm -rf ~)", "bash_permission_prompt", "Bash(rm -rf build)", "yes"),
            Err("prompt changed".into())
        );
    }

    #[test]
    fn keys_are_the_bytes_a_keyboard_sends() {
        assert_eq!(key_bytes("esc"), Some(&b"\x1b"[..]));
        assert_eq!(key_bytes("enter"), Some(&b"\r"[..]));
        assert_eq!(key_bytes("1"), Some(&b"1"[..]));
        for bad in ["", "4", "Y", "yes", "\x03", "1 2"] {
            assert!(key_bytes(bad).is_none(), "{bad:?}");
        }
    }
}
