//! Local mirror of `/api/v1/agent-activity`: what an agent asked the app to do.
//!
//! Append-only. One row per tool call the webview handled, refusals included,
//! newest first on read. It holds the request, never the result: `summary` is
//! the SQL text or URL template the agent sent, truncated, and nothing else.

use rusqlite::{params, Connection};
use serde_json::{json, Value};

use crate::db::now_ms;
use crate::error::Result;
use crate::router::entries::*;
use crate::router::ApiResponse;
use crate::state::AppState;

const KIND: &str = "agent_activity";
/// Oldest rows past this are dropped on insert: a log, not a record.
const KEEP: usize = 5_000;
const SUMMARY_MAX: usize = 2_000;
const DEFAULT_LIMIT: usize = 200;

pub fn handle(
    state: &AppState,
    method: &str,
    rest: &str, // path after `/agent-activity` ("" or "/clear")
    query: &str,
    body: Option<&str>,
) -> Result<ApiResponse> {
    let db = state.db.lock().unwrap();
    let ws = active_workspace(&db);
    match (method, rest) {
        ("GET", "") => {
            let limit = query_param(query, "limit")
                .and_then(|s| s.parse::<usize>().ok())
                .filter(|n| *n > 0)
                .unwrap_or(DEFAULT_LIMIT)
                .min(KEEP);
            ApiResponse::ok(&list(
                &db,
                &ws,
                query_param(query, "project"),
                query_param(query, "tab"),
                limit,
            )?)
        }
        ("POST", "") => {
            let doc = write(&db, &ws, &parse_body(body)?)?;
            ApiResponse::ok(&doc)
        }
        ("DELETE", "/clear") => {
            hard_delete(&db, KIND, &ws, None)?;
            Ok(ApiResponse::empty(204))
        }
        _ => Ok(ApiResponse::detail(404, "Not found")),
    }
}

fn write(db: &Connection, ws: &str, req: &Value) -> Result<Value> {
    let doc = event(req);
    insert_doc(db, KIND, ws, doc["id"].as_str().unwrap(), &doc)?;
    prune(db, ws)?;
    Ok(doc)
}

/// Record a call Rust refused before the webview ever saw it, so a refusal at the
/// gate is in the log too. It carries no `tabId`: the pane's tab is the webview's
/// to know, so these rows show in the audit log rather than in one task's tab.
pub fn log(state: &AppState, req: &Value) -> Result<()> {
    let db = state.db.lock().unwrap();
    let ws = active_workspace(&db);
    write(&db, &ws, req)?;
    Ok(())
}

/// Fill in what the webview left out and cap what it sent.
fn event(req: &Value) -> Value {
    let mut doc = json!({
        "id": new_id(),
        "ts": now_ms(),
        "projectId": "",
        "tabId": "",
        "paneId": "",
        "agent": "",
        "tool": "",
        "target": "",
        "summary": "",
        "outcome": "ok",
        "ms": 0,
    });
    merge_patch(&mut doc, req);
    if let Some(s) = doc["summary"].as_str() {
        if s.chars().count() > SUMMARY_MAX {
            let cut: String = s.chars().take(SUMMARY_MAX).collect();
            doc["summary"] = json!(cut);
        }
    }
    doc
}

/// Newest first, optionally for one project or one task. Filtering in SQL so a
/// long-lived log does not have to be loaded into Rust to answer one task's tab.
fn list(
    db: &Connection,
    ws: &str,
    project: Option<&str>,
    tab: Option<&str>,
    limit: usize,
) -> Result<Vec<Value>> {
    let mut stmt = db.prepare(
        "SELECT meta_json FROM entries
         WHERE tool_kind = ?1 AND workspace_id = ?2 AND deleted_at IS NULL
           AND (?3 IS NULL OR json_extract(meta_json, '$.projectId') = ?3)
           AND (?4 IS NULL OR json_extract(meta_json, '$.tabId') = ?4)
         ORDER BY created_at DESC, rowid DESC LIMIT ?5",
    )?;
    let rows = stmt.query_map(params![KIND, ws, project, tab, limit as i64], |r| {
        r.get::<_, String>(0)
    })?;
    let mut docs = Vec::new();
    for row in rows {
        docs.push(serde_json::from_str(&row?)?);
    }
    Ok(docs)
}

fn prune(db: &Connection, ws: &str) -> Result<()> {
    db.execute(
        "DELETE FROM entries WHERE tool_kind = ?1 AND workspace_id = ?2 AND rowid NOT IN (
           SELECT rowid FROM entries
           WHERE tool_kind = ?1 AND workspace_id = ?2
           ORDER BY created_at DESC, rowid DESC LIMIT ?3
         )",
        params![KIND, ws, KEEP as i64],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn post(state: &AppState, body: &str) -> Value {
        let r = handle(state, "POST", "", "", Some(body)).unwrap();
        serde_json::from_str(&r.body).unwrap()
    }

    fn get(state: &AppState, query: &str) -> Vec<Value> {
        let r = handle(state, "GET", "", query, None).unwrap();
        serde_json::from_str(&r.body).unwrap()
    }

    #[test]
    fn logs_a_call_and_reads_it_back_newest_first() {
        let state = AppState::in_memory();
        post(&state, r#"{"projectId":"p1","tabId":"t1","tool":"tasks_list","outcome":"ok"}"#);
        post(
            &state,
            r#"{"projectId":"p1","tabId":"t2","tool":"sql_query","outcome":"refused","ms":12}"#,
        );
        post(&state, r#"{"projectId":"p2","tool":"tasks_list"}"#);

        let all = get(&state, "");
        assert_eq!(all.len(), 3);
        // Newest first, and the defaults are filled in rather than missing.
        assert_eq!(all[0]["projectId"], "p2");
        assert_eq!(all[0]["outcome"], "ok");
        assert!(all[0]["ts"].as_i64().unwrap() > 0);

        let p1 = get(&state, "project=p1");
        assert_eq!(p1.len(), 2);
        let t2 = get(&state, "project=p1&tab=t2");
        assert_eq!(t2.len(), 1);
        assert_eq!(t2[0]["tool"], "sql_query");
        assert_eq!(t2[0]["outcome"], "refused");
        assert_eq!(t2[0]["ms"], 12);

        assert_eq!(get(&state, "limit=1").len(), 1);
    }

    #[test]
    fn a_long_summary_is_cut_and_clear_empties_the_log() {
        let state = AppState::in_memory();
        let long = "x".repeat(5_000);
        let doc = post(&state, &json!({ "summary": long }).to_string());
        assert_eq!(doc["summary"].as_str().unwrap().len(), SUMMARY_MAX);

        handle(&state, "DELETE", "/clear", "", None).unwrap();
        assert!(get(&state, "").is_empty());
    }

    #[test]
    fn the_log_is_pruned_to_its_cap() {
        let state = AppState::in_memory();
        let db = state.db.lock().unwrap();
        let ws = active_workspace(&db);
        // Fill past the cap cheaply, then let one insert prune.
        for i in 0..(KEEP + 5) {
            let doc = json!({ "id": format!("e{i}"), "ts": i, "projectId": "p" });
            insert_doc(&db, KIND, &ws, doc["id"].as_str().unwrap(), &doc).unwrap();
        }
        prune(&db, &ws).unwrap();
        let n: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM entries WHERE tool_kind = ?1 AND workspace_id = ?2",
                params![KIND, ws],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n as usize, KEEP);
    }
}
