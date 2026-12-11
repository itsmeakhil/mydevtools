//! Local mirror of `/api/v1/notes` (plaintext docs, ISO-8601 timestamps).

use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use crate::error::Result;
use crate::router::entries::*;
use crate::router::ApiResponse;
use crate::state::AppState;

const KIND: &str = "notes";

pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn handle(
    state: &AppState,
    method: &str,
    rest: &str,
    query: &str,
    body: Option<&str>,
) -> Result<ApiResponse> {
    let db = state.db.lock().unwrap();
    let ws = active_workspace(&db);
    match (method, rest) {
        ("GET", "") => {
            let mut docs = list_docs(&db, KIND, &ws)?;
            // Bodies are large encrypted envelopes and the sidebar only needs
            // metadata, so the list drops them. `?content=1` opts back in — used
            // once per session by the search-index warm.
            if query_param(query, "content") != Some("1") {
                for doc in docs.iter_mut() {
                    doc["content"] = Value::Null;
                }
            }
            let skip: usize = query_param(query, "skip").and_then(|v| v.parse().ok()).unwrap_or(0);
            let limit: usize = query_param(query, "limit")
                .and_then(|v| v.parse().ok())
                .unwrap_or(usize::MAX);
            let page: Vec<&Value> = docs.iter().skip(skip).take(limit).collect();
            ApiResponse::ok(&page)
        }
        ("POST", "") => {
            let req = parse_body(body)?;
            let now = now_iso();
            let mut doc = json!({
                "id": new_id(),
                "title": "",
                "content": null,
                "parentId": null,
                "pinned": false,
                "tags": [],
                "userId": "desktop-local",
                "createdAt": now,
                "updatedAt": now,
            });
            merge_patch(&mut doc, &req);
            insert_doc(&db, KIND, &ws, doc["id"].as_str().unwrap(), &doc)?;
            ApiResponse::ok(&doc)
        }
        ("GET", _) if rest.starts_with('/') && rest != "/trash" => match get_doc(&db, KIND, &ws, &rest[1..])? {
            Some(doc) => ApiResponse::ok(&doc),
            None => Ok(ApiResponse::detail(404, "Note not found")),
        },
        ("PATCH", _) if rest.starts_with('/') => {
            let id = &rest[1..];
            let Some(mut doc) = get_doc(&db, KIND, &ws, id)? else {
                return Ok(ApiResponse::detail(404, "Note not found"));
            };
            merge_patch(&mut doc, &parse_body(body)?);
            doc["updatedAt"] = json!(now_iso());
            save_doc(&db, KIND, &ws, id, &doc)?;
            ApiResponse::ok(&doc)
        }
        // Trash: delete only tombstones, so a deleted note (and the sub-pages
        // that went with it) can come back until the trash is emptied.
        ("GET", "/trash") => {
            let rows = trash_rows(&db, &ws)?;
            let mut out = Vec::new();
            for (id, doc, at) in &rows {
                // A sub-page deleted along with its parent is listed under it.
                let with_parent = doc["parentId"].as_str().is_some_and(|p| {
                    rows.iter().any(|(pid, _, pat)| pid == p && pat == at)
                });
                if with_parent {
                    continue;
                }
                let mut item = doc.clone();
                item["content"] = Value::Null;
                item["deletedAt"] = json!(iso_from_ms(*at));
                item["subPages"] = json!(batch(&rows, id).len() - 1);
                out.push(item);
            }
            ApiResponse::ok(&out)
        }
        ("DELETE", "/trash") => {
            db.execute(
                "DELETE FROM entries WHERE tool_kind = ?1 AND workspace_id = ?2 AND deleted_at IS NOT NULL",
                rusqlite::params![KIND, ws],
            )?;
            Ok(ApiResponse::empty(204))
        }
        ("DELETE", _) if rest.starts_with("/trash/") => {
            let rows = trash_rows(&db, &ws)?;
            let ids = batch(&rows, &rest["/trash/".len()..]);
            if ids.is_empty() {
                return Ok(ApiResponse::detail(404, "Note not found"));
            }
            for id in &ids {
                hard_delete(&db, KIND, &ws, Some(id))?;
            }
            Ok(ApiResponse::empty(204))
        }
        ("POST", _) if rest.starts_with('/') && rest.ends_with("/restore") => {
            let id = &rest[1..rest.len() - "/restore".len()];
            let rows = trash_rows(&db, &ws)?;
            let ids = batch(&rows, id);
            if ids.is_empty() {
                return Ok(ApiResponse::detail(404, "Note not found"));
            }
            for rid in &ids {
                db.execute(
                    "UPDATE entries SET deleted_at = NULL, updated_at = ?4, dirty = 1
                     WHERE tool_kind = ?1 AND workspace_id = ?2 AND id = ?3",
                    rusqlite::params![KIND, ws, rid, crate::db::now_ms()],
                )?;
            }
            let mut doc = get_doc(&db, KIND, &ws, id)?.unwrap_or(Value::Null);
            // Its parent may be gone for good; then it comes back at the top level.
            if let Some(parent) = doc["parentId"].as_str() {
                if get_doc(&db, KIND, &ws, parent)?.is_none() {
                    doc["parentId"] = Value::Null;
                    save_doc(&db, KIND, &ws, id, &doc)?;
                }
            }
            ApiResponse::ok(&doc)
        }
        ("DELETE", _) if rest.starts_with('/') => {
            let id = &rest[1..];
            let recursive = query_param(query, "recursive") == Some("true");
            // One timestamp for the whole branch: the trash groups by it.
            let at = crate::db::now_ms();
            if !tombstone_at(&db, &ws, id, at)? {
                return Ok(ApiResponse::detail(404, "Note not found"));
            }
            if recursive {
                // One pass over the workspace's notes, then walk the
                // parentId -> children map. (Was: a full list_docs scan per level.)
                let docs = list_docs(&db, KIND, &ws)?;
                let mut children: HashMap<&str, Vec<&str>> = HashMap::new();
                for doc in &docs {
                    if let (Some(child_id), Some(parent)) =
                        (doc["id"].as_str(), doc["parentId"].as_str())
                    {
                        children.entry(parent).or_default().push(child_id);
                    }
                }
                let mut seen: HashSet<&str> = HashSet::new();
                seen.insert(id);
                let mut frontier: Vec<&str> = vec![id];
                while let Some(parent) = frontier.pop() {
                    let Some(kids) = children.get(parent) else { continue };
                    for kid in kids {
                        // Guard against a cycle in parentId chains.
                        if !seen.insert(kid) {
                            continue;
                        }
                        tombstone_at(&db, &ws, kid, at)?;
                        frontier.push(kid);
                    }
                }
            }
            Ok(ApiResponse::empty(204))
        }
        _ => Ok(ApiResponse::detail(404, "Not found")),
    }
}

fn tombstone_at(db: &rusqlite::Connection, ws: &str, id: &str, at: i64) -> Result<bool> {
    let n = db.execute(
        "UPDATE entries SET deleted_at = ?4, updated_at = ?4, dirty = 1
         WHERE tool_kind = ?1 AND workspace_id = ?2 AND id = ?3 AND deleted_at IS NULL",
        rusqlite::params![KIND, ws, id, at],
    )?;
    Ok(n > 0)
}

/// Deleted notes of the workspace, newest deletion first: (id, doc, deleted_at ms).
fn trash_rows(db: &rusqlite::Connection, ws: &str) -> Result<Vec<(String, Value, i64)>> {
    let mut stmt = db.prepare(
        "SELECT id, meta_json, deleted_at FROM entries
         WHERE tool_kind = ?1 AND workspace_id = ?2 AND deleted_at IS NOT NULL
         ORDER BY deleted_at DESC",
    )?;
    let rows = stmt.query_map(rusqlite::params![KIND, ws], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (id, raw, at) = row?;
        out.push((id, serde_json::from_str(&raw)?, at));
    }
    Ok(out)
}

/// `id` plus the sub-pages that were deleted in the same go; empty if `id` isn't in the trash.
fn batch(rows: &[(String, Value, i64)], id: &str) -> Vec<String> {
    let Some(at) = rows.iter().find(|(rid, _, _)| rid == id).map(|r| r.2) else {
        return Vec::new();
    };
    let mut out = vec![id.to_string()];
    let mut i = 0;
    while i < out.len() {
        let parent = out[i].clone();
        for (cid, doc, cat) in rows {
            if *cat == at && doc["parentId"].as_str() == Some(parent.as_str()) && !out.contains(cid) {
                out.push(cid.clone());
            }
        }
        i += 1;
    }
    out
}

fn iso_from_ms(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms)
        .map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        .unwrap_or_default()
}
