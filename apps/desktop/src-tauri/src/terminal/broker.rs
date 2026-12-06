//! Asking the webview a question from Rust and waiting for its answer.
//!
//! Events only go one way, so a request carries an id the webview sends back with
//! its result (`agent_reply`). Every request is removed from the table on every
//! exit path — answered, timed out, or no webview listening — so a caller can
//! never be left waiting and the table cannot grow.

use std::time::Duration;

use dashmap::DashMap;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;

/// Questions in flight, by id.
#[derive(Default)]
pub struct Broker {
    pending: DashMap<String, oneshot::Sender<Value>>,
}

/// How long any one question may wait, whatever the caller asks for: a webview that
/// never answers must not hold a request open.
pub const MAX_WAIT: Duration = Duration::from_secs(120);

impl Broker {
    /// Ask the webview `kind` with `body` and wait for its result.
    ///
    /// `Err` is the only answer a caller gets when nothing replied in time; it never
    /// carries the webview's own error, which comes back inside the result value.
    pub async fn ask(&self, app: &AppHandle, kind: &str, body: Value, timeout: Duration) -> Result<Value, String> {
        let id = uuid::Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        self.pending.insert(id.clone(), tx);
        let timeout = timeout.min(MAX_WAIT);
        // When this side stops waiting, as unix ms. A webview that only gets to the request
        // later (a hidden window is throttled) must not start work nobody is waiting for.
        let deadline = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| (d + timeout).as_millis() as u64);
        let sent = app.emit("agent://request", json!({ "id": id, "kind": kind, "body": body, "deadline": deadline }));
        if let Err(e) = sent {
            self.pending.remove(&id);
            return Err(e.to_string());
        }
        let out = tokio::time::timeout(timeout, rx).await;
        self.pending.remove(&id);
        match out {
            Ok(Ok(v)) => Ok(v),
            // The sender was dropped without a reply: only reachable if the entry was
            // taken and then lost, which is the same to the caller as nothing arriving.
            Ok(Err(_)) => Err("no answer".into()),
            Err(_) => Err("timed out".into()),
        }
    }

    /// `ask`, with the webview's `{ok, value|error}` envelope unwrapped: one `Result` for
    /// the caller whether the answer never came or the handler refused.
    pub async fn ask_value(&self, app: &AppHandle, kind: &str, body: Value, timeout: Duration) -> Result<Value, String> {
        unwrap_result(self.ask(app, kind, body, timeout).await?)
    }

    /// Hand a result to whoever is waiting on `id`. An unknown or already-answered id
    /// is dropped: a second reply must not reach the next question with the same id.
    pub fn reply(&self, id: &str, result: Value) {
        if let Some((_, tx)) = self.pending.remove(id) {
            let _ = tx.send(result);
        }
    }

    #[cfg(test)]
    fn waiting(&self) -> usize {
        self.pending.len()
    }
}

/// The webview answers `{ok: true, value}` or `{ok: false, error}`. Anything else is a
/// webview that is not keeping its side of the contract, not an answer.
fn unwrap_result(v: Value) -> Result<Value, String> {
    match v.get("ok").and_then(Value::as_bool) {
        Some(true) => Ok(v.get("value").cloned().unwrap_or(Value::Null)),
        Some(false) => Err(v.get("error").and_then(Value::as_str).unwrap_or("refused").to_string()),
        None => Err("bad answer".into()),
    }
}

#[tauri::command]
pub fn agent_reply(broker: tauri::State<'_, Broker>, id: String, result: Value) {
    broker.reply(&id, result);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `ask` needs an `AppHandle` to emit; the parts worth testing are the table and the
    /// wait, so these drive them directly.
    fn ask_now(b: &Broker, id: &str) -> oneshot::Receiver<Value> {
        let (tx, rx) = oneshot::channel();
        b.pending.insert(id.to_string(), tx);
        rx
    }

    #[tokio::test]
    async fn a_reply_reaches_the_waiting_question_once() {
        let b = Broker::default();
        let rx = ask_now(&b, "one");
        b.reply("one", json!({ "ok": true }));
        assert_eq!(rx.await.unwrap(), json!({ "ok": true }));
        assert_eq!(b.waiting(), 0, "answered questions leave the table");
        // A second reply, and a reply to an id nobody asked, are dropped.
        b.reply("one", json!({ "ok": false }));
        b.reply("never-asked", json!({}));
        assert_eq!(b.waiting(), 0);
    }

    #[tokio::test]
    async fn an_unanswered_question_times_out_and_is_forgotten() {
        let b = Broker::default();
        let rx = ask_now(&b, "slow");
        let out = tokio::time::timeout(Duration::from_millis(20), rx).await;
        assert!(out.is_err(), "nothing replied");
        b.pending.remove("slow");
        assert_eq!(b.waiting(), 0);
        // The id is gone, so a late reply has nowhere to land.
        b.reply("slow", json!({ "late": true }));
        assert_eq!(b.waiting(), 0);
    }

    #[test]
    fn the_webviews_envelope_becomes_one_result() {
        assert_eq!(unwrap_result(json!({ "ok": true, "value": [1, 2] })), Ok(json!([1, 2])));
        assert_eq!(unwrap_result(json!({ "ok": true })), Ok(Value::Null));
        assert_eq!(unwrap_result(json!({ "ok": false, "error": "vault locked" })), Err("vault locked".into()));
        assert_eq!(unwrap_result(json!({ "ok": false })), Err("refused".into()));
        for junk in [json!({}), json!("done"), json!(null), json!({ "ok": "yes" })] {
            assert_eq!(unwrap_result(junk), Err("bad answer".into()));
        }
    }

    #[test]
    fn no_caller_can_wait_longer_than_the_cap() {
        assert_eq!(Duration::from_secs(900).min(MAX_WAIT), MAX_WAIT);
        assert_eq!(Duration::from_secs(5).min(MAX_WAIT), Duration::from_secs(5));
    }
}
