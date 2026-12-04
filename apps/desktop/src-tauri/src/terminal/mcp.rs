//! `mdt-mcp`: the MCP server an agent in a pane talks to.
//!
//! The shim runs in the pane, so it inherits the pane's control socket and token:
//! the pane identifies itself the same way `mdt-term` does, which is what ties a
//! tool call to a project. Every call becomes one control request; the app answers
//! it by asking the webview (`broker.rs`), which is the only side that can decrypt
//! anything.
//!
//! stdio rules the spec is strict about: one JSON message per line, nothing but MCP
//! messages on stdout, logs to stderr only.

use serde_json::{json, Value};

/// Protocol version we answer with when the client's own is unusable. Version
/// negotiation is "echo what the client asked for if we can speak it", and since
/// this server only does `initialize`, `tools/list`, `tools/call` and `ping` —
/// unchanged across these revisions — we echo any version string the client sends.
pub const PROTOCOL: &str = "2025-06-18";
pub const SERVER_NAME: &str = "mydevtools";

/// What a tool is and which gate it sits behind. The group is what the user turns
/// on per project; a tool whose group is off is neither listed nor callable.
pub struct ToolSpec {
    pub name: &'static str,
    pub group: &'static str,
    pub description: &'static str,
    /// JSON Schema for the arguments, as written in `tools/list`.
    pub schema: &'static str,
}

/// Every tool this server can offer, with the group that gates it.
pub const TOOLS: &[ToolSpec] = &[
    ToolSpec {
        name: "tasks_list",
        group: "tasks",
        description: "List this project's tasks in MyDevTools: name, branch, status and review state.",
        schema: r#"{"type":"object","additionalProperties":false}"#,
    },
    ToolSpec {
        name: "todo_list",
        group: "tasks",
        description: "The user's to-do list: text, status and tags. Not the terminal's task tabs (tasks_list).",
        schema: r#"{"type":"object","properties":{"status":{"type":"string","enum":["not-started","ongoing","completed"]}},"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "todo_add",
        group: "tasks",
        description: "Add one to-do. It is tagged `agent`, so the user can find and remove what you added.",
        schema: r#"{"type":"object","properties":{"text":{"type":"string"},"status":{"type":"string","enum":["not-started","ongoing","completed"]},"tags":{"type":"array","items":{"type":"string"}},"dueDate":{"type":"string"}},"required":["text"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "todo_update",
        group: "tasks",
        description: "Change one to-do's status or text. There is no tool that deletes or archives one.",
        schema: r#"{"type":"object","properties":{"task":{"type":"string","description":"Task id from todo_list"},"status":{"type":"string","enum":["not-started","ongoing","completed"]},"text":{"type":"string"}},"required":["task"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "notes_list",
        group: "notes",
        description: "The user's notes: id, title and when each changed. No bodies.",
        schema: r#"{"type":"object","additionalProperties":false}"#,
    },
    ToolSpec {
        name: "notes_read",
        group: "notes",
        description: "One note's text, by id or title.",
        schema: r#"{"type":"object","properties":{"note":{"type":"string","description":"Note id or title from notes_list"}},"required":["note"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "notes_append",
        group: "notes",
        description: "Add text to the end of a note. Nothing already written is changed, and there is no tool that overwrites or deletes a note.",
        schema: r#"{"type":"object","properties":{"note":{"type":"string"},"text":{"type":"string"}},"required":["note","text"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "db_list_connections",
        group: "data",
        description: "List the database connections this project may read. Returns id, name and engine; never a host, user or password.",
        schema: r#"{"type":"object","additionalProperties":false}"#,
    },
    ToolSpec {
        name: "db_schema",
        group: "data",
        description: "Tables of a SQL connection, with columns when one table is named. On a MongoDB connection: the databases, or the collections of one database, or a collection's fields sampled from its documents.",
        schema: r#"{"type":"object","properties":{"connection":{"type":"string","description":"Connection id or name from db_list_connections"},"table":{"type":"string"},"database":{"type":"string","description":"MongoDB only"},"collection":{"type":"string","description":"MongoDB only"}},"required":["connection"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "db_query",
        group: "data",
        description: "Run one read-only SQL statement. The session is opened read-only, so a write cannot execute. At most 500 rows.",
        schema: r#"{"type":"object","properties":{"connection":{"type":"string"},"sql":{"type":"string","description":"One statement"},"limit":{"type":"integer","minimum":1,"maximum":500}},"required":["connection","sql"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "db_find",
        group: "data",
        description: "Read documents from one MongoDB collection. The filter may be a query document or an aggregation pipeline; the connection is opened read-only, so nothing can write, and $out, $merge, $where, $function and $accumulator are refused. At most 500 documents.",
        schema: r#"{"type":"object","properties":{"connection":{"type":"string"},"database":{"type":"string"},"collection":{"type":"string"},"query":{"description":"A filter document, or an array of aggregation stages"},"limit":{"type":"integer","minimum":1,"maximum":500},"skip":{"type":"integer","minimum":0},"sort":{"type":"string","description":"Field to sort by"},"direction":{"type":"string","enum":["asc","desc"]}},"required":["connection","database","collection"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "db_explain",
        group: "data",
        description: "Query plan for one statement (EXPLAIN, never ANALYZE, so nothing runs).",
        schema: r#"{"type":"object","properties":{"connection":{"type":"string"},"sql":{"type":"string"}},"required":["connection","sql"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "api_list",
        group: "api",
        description: "Saved API requests: name, method and URL as written, with variables left unresolved.",
        schema: r#"{"type":"object","properties":{"collection":{"type":"string"}},"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "api_run",
        group: "api",
        description: "Send one saved request and return its masked response. A request you saved yourself cannot use the user's secrets until a person approves it.",
        schema: r#"{"type":"object","properties":{"request":{"type":"string","description":"Request id or name from api_list"},"environment":{"type":"string"}},"required":["request"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "api_last_response",
        group: "api",
        description: "What a request last returned, from history: method, URL, status and when. Not the body.",
        schema: r#"{"type":"object","properties":{"request":{"type":"string"}},"required":["request"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "api_save_request",
        group: "api",
        description: "Save a new request into a collection. It is marked as yours until a person opens and saves it, and cannot carry scripts.",
        schema: r#"{"type":"object","properties":{"collection":{"type":"string"},"name":{"type":"string"},"method":{"type":"string"},"url":{"type":"string"},"headers":{"type":"object"},"body":{"type":"string"}},"required":["collection","name","url"],"additionalProperties":false}"#,
    },
    ToolSpec {
        name: "env_list",
        group: "api",
        description: "Names of the user's environments and of the variables in them. Never a value: no tool reads one, and running a process with a set applied is the user's own action in New task → Environment.",
        schema: r#"{"type":"object","additionalProperties":false}"#,
    },
];

pub fn tool(name: &str) -> Option<&'static ToolSpec> {
    TOOLS.iter().find(|t| t.name == name)
}

/// `tools/list` entries for the groups this project has enabled.
pub fn listing(allowed: impl Fn(&str) -> bool) -> Vec<Value> {
    TOOLS
        .iter()
        .filter(|t| allowed(t.group))
        .map(|t| {
            json!({
                "name": t.name,
                "description": t.description,
                "inputSchema": serde_json::from_str::<Value>(t.schema).unwrap_or_else(|_| json!({"type": "object"})),
            })
        })
        .collect()
}

/// The server entry as JSON, for the user to paste into an agent that this app does
/// not configure itself. Holds no token: the shim reads the pane's own environment.
#[tauri::command]
pub fn terminal_mcp_config(state: tauri::State<'_, std::sync::Arc<super::pty::TerminalState>>) -> Result<String, String> {
    let launch = state.launch.get().ok_or("shell integration is off")?;
    let bin = launch.res_dir.join("terminal/bin/mdt-mcp");
    serde_json::to_string_pretty(&super::env::mcp_config(&bin)).map_err(|e| e.to_string())
}

// ---- the shim: std + serde_json only, never touches Tauri ----

/// What one incoming line asks of us.
#[derive(Debug, PartialEq)]
pub enum Step {
    /// Answer this JSON-RPC message.
    Reply(Value),
    /// A notification or an unparseable line: say nothing (a response without an id
    /// is not a thing in JSON-RPC, and the spec allows ignoring what we don't know).
    Silent,
    /// `tools/list` or `tools/call` for the app: ask it, then answer with the result.
    Ask { id: Value, request: Value, call: bool },
}

fn rpc_err(id: Value, code: i64, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}})
}

fn rpc_ok(id: Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

/// Decide what to do with one stdin line. `caller`/`token` go into the control
/// requests this returns, so the app can tell which pane is asking.
pub fn step(line: &str, caller: &str, token: &str) -> Step {
    let Ok(msg) = serde_json::from_str::<Value>(line) else {
        // A malformed line has no id to answer with, so there is no one to tell.
        return Step::Silent;
    };
    let method = msg.get("method").and_then(Value::as_str).unwrap_or_default();
    let Some(id) = msg.get("id").cloned().filter(|v| !v.is_null()) else {
        return Step::Silent; // notification
    };
    match method {
        "initialize" => {
            let asked = msg["params"]["protocolVersion"].as_str().unwrap_or(PROTOCOL);
            Step::Reply(rpc_ok(
                id,
                json!({
                    "protocolVersion": asked,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": SERVER_NAME, "version": env!("CARGO_PKG_VERSION")},
                    "instructions": "Tools for the MyDevTools workstation this pane runs in. Only the groups the user enabled for this project are offered.",
                }),
            ))
        }
        "ping" => Step::Reply(rpc_ok(id, json!({}))),
        "tools/list" => Step::Ask {
            id,
            request: json!({"token": token, "caller": caller, "op": "tools"}),
            call: false,
        },
        "tools/call" => {
            let name = msg["params"]["name"].as_str().unwrap_or_default().to_string();
            if name.is_empty() {
                return Step::Reply(rpc_err(id, -32602, "params.name is required"));
            }
            let args = msg["params"].get("arguments").cloned().unwrap_or_else(|| json!({}));
            Step::Ask {
                id,
                request: json!({"token": token, "caller": caller, "op": "tool", "tool": name, "args": args}),
                call: true,
            }
        }
        "" => Step::Silent,
        other => Step::Reply(rpc_err(id, -32601, &format!("unknown method: {other}"))),
    }
}

/// Turn the app's answer into the JSON-RPC response for `id`.
///
/// A refused or failed tool is an `isError` result, not a protocol error: the agent
/// is meant to read why and carry on. A `tools/list` that fails is a protocol error,
/// since there is no list to show.
pub fn answer(id: Value, reply: Result<Value, String>, call: bool) -> Value {
    match (reply, call) {
        (Err(e), false) => rpc_err(id, -32603, &e),
        (Err(e), true) => rpc_ok(id, text_result(&e, true)),
        (Ok(v), false) => match v.get("error").and_then(Value::as_str) {
            Some(e) => rpc_err(id, -32603, e),
            None => rpc_ok(id, json!({"tools": v.get("tools").cloned().unwrap_or_else(|| json!([]))})),
        },
        (Ok(v), true) => match v.get("error").and_then(Value::as_str) {
            Some(e) => rpc_ok(id, text_result(e, true)),
            // The app answers with the tool's own value; agents read text, so it is
            // serialized into one text item.
            None => {
                let body = v.get("result").cloned().unwrap_or(Value::Null);
                let text = body.as_str().map(str::to_string).unwrap_or_else(|| body.to_string());
                rpc_ok(id, text_result(&text, false))
            }
        },
    }
}

fn text_result(text: &str, is_error: bool) -> Value {
    json!({"content": [{"type": "text", "text": text}], "isError": is_error})
}

/// `mdt-mcp` entry point: the stdio loop. Returns the process exit code.
pub fn cli() -> i32 {
    use std::io::{BufRead, Write};
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
    let (Some(socket), Some(caller), Some(token)) = (env("MDT_CTL_SOCKET"), env("MDT_TERMINAL_ID"), env("MDT_CTL_TOKEN"))
    else {
        eprintln!("mdt-mcp: run it inside a MyDevTools terminal pane");
        return 3;
    };
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match step(&line, &caller, &token) {
            Step::Silent => continue,
            Step::Reply(v) => v,
            Step::Ask { id, request, call } => {
                let r = super::ctl::send_request(&socket, &request, TOOL_WAIT);
                answer(id, r, call)
            }
        };
        // One line, compact: the spec forbids embedded newlines in a message.
        if writeln!(out, "{reply}").and_then(|_| out.flush()).is_err() {
            break;
        }
    }
    0
}

/// Longer than the control socket's usual bound: a tool may run a query, and the
/// app's own cap on that work is 40 s.
pub const TOOL_WAIT: std::time::Duration = std::time::Duration::from_secs(50);

#[cfg(test)]
mod tests {
    use super::*;

    fn s(line: &str) -> Step {
        step(line, "pane-1", "tok")
    }

    #[test]
    fn the_handshake_echoes_the_clients_protocol_version() {
        let Step::Reply(v) = s(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"c","version":"1"}}}"#)
        else {
            panic!("initialize is answered here, not by the app")
        };
        assert_eq!(v["id"], 1);
        assert_eq!(v["result"]["protocolVersion"], "2025-11-25");
        assert_eq!(v["result"]["capabilities"]["tools"], json!({}));
        assert_eq!(v["result"]["serverInfo"]["name"], SERVER_NAME);
        // No version from the client: ours.
        let Step::Reply(v) = s(r#"{"jsonrpc":"2.0","id":2,"method":"initialize","params":{}}"#) else { panic!() };
        assert_eq!(v["result"]["protocolVersion"], PROTOCOL);
    }

    #[test]
    fn notifications_and_junk_get_no_answer() {
        assert_eq!(s(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#), Step::Silent);
        assert_eq!(s("not json at all"), Step::Silent);
        assert_eq!(s(r#"{"jsonrpc":"2.0","id":null,"method":"ping"}"#), Step::Silent);
        assert_eq!(s(r#"{"jsonrpc":"2.0","id":7}"#), Step::Silent, "no method");
    }

    #[test]
    fn ping_and_unknown_methods_answer_with_the_same_id() {
        let Step::Reply(v) = s(r#"{"jsonrpc":"2.0","id":"abc","method":"ping"}"#) else { panic!() };
        assert_eq!((v["id"].as_str(), &v["result"]), (Some("abc"), &json!({})));
        let Step::Reply(v) = s(r#"{"jsonrpc":"2.0","id":9,"method":"resources/list"}"#) else { panic!() };
        assert_eq!(v["id"], 9);
        assert_eq!(v["error"]["code"], -32601);
    }

    #[test]
    fn list_and_call_become_control_requests_for_this_pane() {
        let Step::Ask { id, request, call } = s(r#"{"jsonrpc":"2.0","id":3,"method":"tools/list"}"#) else { panic!() };
        assert_eq!((id, call), (json!(3), false));
        assert_eq!(request, json!({"token": "tok", "caller": "pane-1", "op": "tools"}));

        let line = r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"tasks_list","arguments":{"a":1}}}"#;
        let Step::Ask { id, request, call } = s(line) else { panic!() };
        assert_eq!((id, call), (json!(4), true));
        assert_eq!(request["op"], "tool");
        assert_eq!(request["tool"], "tasks_list");
        assert_eq!(request["args"], json!({"a": 1}));

        // A call with no tool name never reaches the app.
        let Step::Reply(v) = s(r#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{}}"#) else { panic!() };
        assert_eq!(v["error"]["code"], -32602);
    }

    #[test]
    fn a_refused_tool_is_a_result_the_agent_can_read_not_a_protocol_error() {
        let refused = answer(json!(1), Ok(json!({"error": "tools are off for this project"})), true);
        assert_eq!(refused["result"]["isError"], true);
        assert_eq!(refused["result"]["content"][0]["text"], "tools are off for this project");
        assert!(refused.get("error").is_none());

        let gone = answer(json!(1), Err("timed out".into()), true);
        assert_eq!(gone["result"]["isError"], true);

        let ok = answer(json!(2), Ok(json!({"result": {"tasks": []}})), true);
        assert_eq!(ok["result"]["isError"], false);
        assert_eq!(ok["result"]["content"][0]["text"], r#"{"tasks":[]}"#);

        // Text comes through as itself, not as a quoted JSON string.
        let text = answer(json!(3), Ok(json!({"result": "two tasks"})), true);
        assert_eq!(text["result"]["content"][0]["text"], "two tasks");

        // A failed listing has nothing to show, so it is a protocol error.
        let no_list = answer(json!(4), Ok(json!({"error": "bad token"})), false);
        assert_eq!(no_list["error"]["message"], "bad token");
        let list = answer(json!(5), Ok(json!({"tools": [{"name": "tasks_list"}]})), false);
        assert_eq!(list["result"]["tools"][0]["name"], "tasks_list");
    }

    #[test]
    fn only_enabled_groups_are_listed() {
        assert!(listing(|_| false).is_empty());
        let all = listing(|_| true);
        assert_eq!(all.len(), TOOLS.len());
        assert_eq!(all[0]["name"], "tasks_list");
        assert_eq!(all[0]["inputSchema"]["type"], "object");
        // Every tool's schema is valid JSON and every name is unique.
        for t in TOOLS {
            serde_json::from_str::<Value>(t.schema).unwrap_or_else(|e| panic!("{}: {e}", t.name));
            assert_eq!(TOOLS.iter().filter(|o| o.name == t.name).count(), 1, "{} is listed once", t.name);
        }
        assert!(tool("tasks_list").is_some() && tool("nope").is_none());
        // A project with only the data group on gets exactly the data tools.
        let tasks = listing(|g| g == "tasks");
        let task_names: Vec<_> = tasks.iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(task_names, ["tasks_list", "todo_list", "todo_add", "todo_update"]);
        let notes = listing(|g| g == "notes");
        let note_names: Vec<_> = notes.iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(note_names, ["notes_list", "notes_read", "notes_append"]);
        // Writing is append-only on the user's own content: nothing overwrites or removes.
        for t in TOOLS {
            assert!(
                !["notes_write", "notes_delete", "todo_delete", "todo_archive"].contains(&t.name),
                "{} must not exist",
                t.name
            );
        }
        let data = listing(|g| g == "data");
        let names: Vec<_> = data.iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["db_list_connections", "db_schema", "db_query", "db_find", "db_explain"]);
        // Mongo is read-only through the same gate: no tool writes, drops or indexes.
        for t in TOOLS {
            assert!(
                !["db_insert", "db_update", "db_delete", "db_drop", "db_create_index", "db_exec"].contains(&t.name),
                "{} must not exist",
                t.name
            );
        }
        let api = listing(|g| g == "api");
        let api_names: Vec<_> = api.iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(api_names, ["api_list", "api_run", "api_last_response", "api_save_request", "env_list"]);
        // No tool offers to read a secret's value or to run with a set applied.
        for t in TOOLS {
            assert!(!t.schema.contains("variable"), "{} must not take a variable name", t.name);
            assert!(!["env_read", "env_get", "vault_read", "run_with_env"].contains(&t.name), "{} must not exist", t.name);
        }
        // A script runs with the user's own sandbox and auth: not an agent's to write.
        for t in TOOLS {
            assert!(!t.schema.contains("Script"), "{} must not take a script", t.name);
        }
        // Read-only is the webview's to set, so no tool offers it as an argument.
        for t in TOOLS {
            assert!(!t.schema.contains("readOnly"), "{} must not take readOnly", t.name);
        }
    }
}
