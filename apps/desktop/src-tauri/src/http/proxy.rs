//! api-client HTTP engine: mirrors the web `/api/proxy` envelope
//! (`{status, statusText, headers, setCookies, redirectChain, body, isBase64,
//! time, size, error?}`) and the `/api/proxy-stream` SSE relay.
//!
//! Rust-side HTTP has no CORS. Unlike the web proxy, localhost/private
//! targets are allowed (it's the user's own machine); only cloud metadata
//! endpoints stay blocked. The system proxy is bypassed for loopback/private
//! targets (browsers do this; reqwest doesn't) so a dev's `HTTP_PROXY` env
//! doesn't break `127.0.0.1` requests.

use base64::Engine;
use dashmap::DashMap;
use futures_util::StreamExt;
use serde_json::{json, Map, Value};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use tauri::ipc::Channel;

use crate::http::net::NetConfig;

const DEFAULT_MAX_REDIRECTS: usize = 5;
const MAX_REDIRECTS_CAP: usize = 50;
const DEFAULT_TIMEOUT_MS: u64 = 30_000;
const MAX_TIMEOUT_MS: u64 = 600_000;
/// Largest response body the non-streaming path will buffer. The body crosses
/// the IPC boundary as one JSON string (base64 for binary), so an unbounded
/// download would freeze or OOM the webview.
const MAX_BODY_BYTES: usize = 50 * 1024 * 1024;

const METADATA_HOSTS: &[&str] = &[
    "169.254.169.254",
    "metadata.google.internal",
    "metadata.google",
    "100.100.100.200",
];

static STREAMS: OnceLock<DashMap<u64, tokio::sync::watch::Sender<bool>>> = OnceLock::new();
static STREAM_ID: AtomicU64 = AtomicU64::new(1);

fn streams() -> &'static DashMap<u64, tokio::sync::watch::Sender<bool>> {
    STREAMS.get_or_init(DashMap::new)
}

fn envelope_error(status: u16, status_text: &str, msg: &str) -> Value {
    json!({
        "status": status, "statusText": status_text, "headers": {},
        "body": msg, "time": 0, "size": 0, "error": msg,
    })
}

/// Why a request produced no HTTP response. Serialized as the envelope's
/// `errorKind` so the UI can say "connection refused" instead of "status 0".
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ErrorKind {
    /// Host name did not resolve.
    Dns,
    /// Nothing listening on the port.
    Refused,
    /// Connect or read exceeded the request timeout.
    Timeout,
    /// TLS handshake or certificate failure.
    Tls,
    /// The configured HTTP/SOCKS proxy failed or refused the tunnel.
    Proxy,
    /// Connection reset, unreachable network, or another connect-level failure.
    Connection,
    /// Redirect loop or an unusable Location header.
    Redirect,
    /// The connection broke while the body was downloading.
    Body,
    /// Body exceeded `MAX_BODY_BYTES`.
    TooLarge,
    /// Request could not be built (bad header value, bad method, unreadable file).
    InvalidRequest,
    Other,
}

impl ErrorKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            ErrorKind::Dns => "dns",
            ErrorKind::Refused => "refused",
            ErrorKind::Timeout => "timeout",
            ErrorKind::Tls => "tls",
            ErrorKind::Proxy => "proxy",
            ErrorKind::Connection => "connection",
            ErrorKind::Redirect => "redirect",
            ErrorKind::Body => "body",
            ErrorKind::TooLarge => "tooLarge",
            ErrorKind::InvalidRequest => "invalidRequest",
            ErrorKind::Other => "other",
        }
    }
}

/// A failure with no HTTP response, plus its classification.
#[derive(Debug)]
pub(crate) struct FetchError {
    kind: ErrorKind,
    message: String,
}

impl FetchError {
    fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        FetchError { kind, message: message.into() }
    }
    fn from_reqwest(e: &reqwest::Error) -> Self {
        FetchError { kind: classify_reqwest(e), message: full_error_chain(e) }
    }
}

/// Plain string errors from helpers (`client_for`, body building) are request
/// setup problems — they happen before anything is sent.
impl From<String> for FetchError {
    fn from(message: String) -> Self {
        FetchError::new(ErrorKind::InvalidRequest, message)
    }
}

/// Envelope for a request that got no HTTP response: status 0, the kind, and
/// the time spent before it failed (e.g. how long a timeout actually waited).
fn envelope_failure(err: &FetchError, elapsed: std::time::Duration) -> Value {
    json!({
        "status": 0, "statusText": "Error", "headers": {},
        "body": err.message, "time": elapsed.as_millis() as u64, "size": 0,
        "error": err.message, "errorKind": err.kind.as_str(),
    })
}

fn classify_reqwest(e: &reqwest::Error) -> ErrorKind {
    let mut io_kinds = Vec::new();
    let mut src: Option<&(dyn std::error::Error + 'static)> = Some(e);
    while let Some(inner) = src {
        if let Some(io) = inner.downcast_ref::<std::io::Error>() {
            io_kinds.push(io.kind());
        }
        src = inner.source();
    }
    // The URL is part of reqwest's message; a host like `ssl-proxy.example`
    // must not decide the kind.
    let mut chain = full_error_chain(e);
    if let Some(url) = e.url() {
        chain = chain.replace(url.as_str(), "");
    }
    classify_failure(
        FailureFlags {
            timeout: e.is_timeout(),
            connect: e.is_connect(),
            redirect: e.is_redirect(),
            body: e.is_body() || e.is_decode(),
            builder: e.is_builder(),
        },
        &io_kinds,
        &chain,
    )
}

#[derive(Default, Clone, Copy)]
struct FailureFlags {
    timeout: bool,
    connect: bool,
    redirect: bool,
    body: bool,
    builder: bool,
}

/// Pure classifier over what a reqwest error exposes: its flags, the
/// `io::ErrorKind`s in its source chain and the chain's text. hyper/rustls
/// don't expose typed DNS or TLS errors through reqwest, so those are matched
/// on their (stable) messages.
fn classify_failure(flags: FailureFlags, io_kinds: &[std::io::ErrorKind], chain: &str) -> ErrorKind {
    use std::io::ErrorKind as Io;
    let text = chain.to_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|n| text.contains(n));

    if flags.timeout || io_kinds.contains(&Io::TimedOut) {
        return ErrorKind::Timeout;
    }
    if flags.builder {
        return ErrorKind::InvalidRequest;
    }
    if has(&["unsuccessful tunnel", "socks", "proxy"]) {
        return ErrorKind::Proxy;
    }
    if io_kinds.contains(&Io::ConnectionRefused) || has(&["connection refused"]) {
        return ErrorKind::Refused;
    }
    if has(&[
        "dns error",
        "failed to lookup address",
        "name or service not known",
        "nodename nor servname",
        "no such host",
        "temporary failure in name resolution",
    ]) {
        return ErrorKind::Dns;
    }
    if has(&["certificate", "tls", "ssl", "handshake", "received fatal alert", "invalidcontenttype", "corrupt message"]) {
        return ErrorKind::Tls;
    }
    if flags.redirect {
        return ErrorKind::Redirect;
    }
    if flags.body {
        return ErrorKind::Body;
    }
    if flags.connect
        || io_kinds.iter().any(|k| {
            matches!(k, Io::ConnectionReset | Io::ConnectionAborted | Io::NotConnected | Io::BrokenPipe | Io::UnexpectedEof)
        })
        || has(&["connection reset", "connection closed", "network is unreachable", "host is unreachable"])
    {
        return ErrorKind::Connection;
    }
    ErrorKind::Other
}

pub(crate) fn assert_hop_allowed(url: &reqwest::Url) -> Result<(), String> {
    match url.scheme() {
        "http" | "https" => {}
        s => return Err(format!("Blocked scheme: {s}:")),
    }
    let host = url.host_str().unwrap_or("").to_lowercase();
    if METADATA_HOSTS.contains(&host.as_str()) {
        return Err(format!("Blocked target: {host}"));
    }
    Ok(())
}

/// reqwest's `Display` only prints the top-level message ("error sending request
/// for url (…)") and swallows the actual cause (connection refused, proxy failure,
/// DNS, TLS). Walk the source chain so the user sees why it failed.
fn full_error_chain(e: &dyn std::error::Error) -> String {
    let mut msg = e.to_string();
    let mut src = e.source();
    while let Some(inner) = src {
        msg.push_str(": ");
        msg.push_str(&inner.to_string());
        src = inner.source();
    }
    msg
}

/// Browsers bypass the system proxy for loopback/private hosts; reqwest does not.
/// A dev with `HTTP_PROXY`/`ALL_PROXY` set would otherwise route `127.0.0.1:8000`
/// through the proxy and fail. Bypass the proxy for local targets, keep it for the rest.
fn is_local_target(url: &reqwest::Url) -> bool {
    let host = url.host_str().unwrap_or("").to_lowercase();
    if host == "localhost" || host.ends_with(".localhost") {
        return true;
    }
    // ponytail: string parse over url::Host; bracketed IPv6 (`[::1]`) won't parse
    // here but `localhost`/IPv4 loopback (the common dev cases) are covered.
    match host.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(v4)) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        Ok(std::net::IpAddr::V6(v6)) => v6.is_loopback(),
        Err(_) => false,
    }
}

fn is_textual_content_type(ct: &str) -> bool {
    let l = ct.to_lowercase();
    l.starts_with("text/")
        || ["json", "xml", "javascript", "ecmascript", "html", "yaml", "csv", "urlencoded", "graphql", "x-ndjson"]
            .iter()
            .any(|t| l.contains(t))
}

/// Pooled client for one hop (see `net::client_for`): proxy mode, cert checking,
/// client certificate and extra CAs all key the pool, so TLS sessions are reused
/// only between requests that would build an identical client.
fn client_for(url: &reqwest::Url, net: &NetConfig, insecure: bool) -> Result<reqwest::Client, String> {
    crate::http::net::client_for(url, net, insecure, is_local_target(url))
}

fn build_body(body: &Value) -> Result<Option<BodyKind>, String> {
    if body.is_null() {
        return Ok(None);
    }
    if let Some(s) = body.as_str() {
        return Ok(Some(BodyKind::Text(s.to_string())));
    }
    if body["mode"].as_str() == Some("form-data") {
        return Ok(Some(BodyKind::Multipart(body["entries"].as_array().cloned().unwrap_or_default())));
    }
    // Raw binary body (e.g. S3 direct uploads): {mode: "base64", data: "<b64>"}.
    if body["mode"].as_str() == Some("base64") {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(body["data"].as_str().unwrap_or(""))
            .map_err(|e| e.to_string())?;
        return Ok(Some(BodyKind::Bytes(bytes)));
    }
    Ok(Some(BodyKind::Text(body.to_string())))
}

enum BodyKind {
    Text(String),
    Bytes(Vec<u8>),
    Multipart(Vec<Value>),
}

impl BodyKind {
    /// Raw bytes for hashing (digest auth-int); multipart is assembled by reqwest, so unknown.
    fn bytes(&self) -> Option<&[u8]> {
        match self {
            BodyKind::Text(s) => Some(s.as_bytes()),
            BodyKind::Bytes(b) => Some(b),
            BodyKind::Multipart(_) => None,
        }
    }

    fn apply(&self, mut req: reqwest::RequestBuilder) -> Result<reqwest::RequestBuilder, String> {
        match self {
            BodyKind::Text(s) => Ok(req.body(s.clone())),
            BodyKind::Bytes(b) => Ok(req.body(b.clone())),
            BodyKind::Multipart(entries) => {
                let mut form = reqwest::multipart::Form::new();
                for entry in entries {
                    let Some(key) = entry["key"].as_str().filter(|k| !k.is_empty()) else {
                        continue;
                    };
                    if entry["type"].as_str() == Some("file") {
                        let Some(b64) = entry["fileContentBase64"].as_str() else { continue };
                        let bytes = base64::engine::general_purpose::STANDARD
                            .decode(b64)
                            .map_err(|e| e.to_string())?;
                        let part = reqwest::multipart::Part::bytes(bytes)
                            .file_name(entry["fileName"].as_str().unwrap_or("upload.bin").to_string())
                            .mime_str(entry["fileType"].as_str().unwrap_or("application/octet-stream"))
                            .map_err(|e| e.to_string())?;
                        form = form.part(key.to_string(), part);
                    } else {
                        form = form.text(key.to_string(), entry["value"].as_str().unwrap_or("").to_string());
                    }
                }
                req = req.multipart(form);
                Ok(req)
            }
        }
    }
}

/// Per-request transport settings from the api-client Settings tab.
#[derive(Debug, PartialEq)]
struct SendOptions {
    /// `None` = return the first response, even a 3xx.
    max_redirects: Option<usize>,
    insecure: bool,
}

impl SendOptions {
    fn from_input(input: &Value) -> Self {
        let follow = input["followRedirects"].as_bool().unwrap_or(true);
        let max = input["maxRedirects"]
            .as_u64()
            .map_or(DEFAULT_MAX_REDIRECTS, |n| (n as usize).min(MAX_REDIRECTS_CAP));
        SendOptions {
            max_redirects: follow.then_some(max),
            insecure: input["verifySsl"].as_bool() == Some(false),
        }
    }
}

fn is_credential_header(name: &str) -> bool {
    ["authorization", "cookie", "proxy-authorization"].iter().any(|h| name.eq_ignore_ascii_case(h))
}

struct Walked {
    response: reqwest::Response,
    chain: Vec<Value>,
    /// Every request actually sent (redirect hops and digest retries) for the Timeline.
    hops: Vec<Value>,
}

/// Milliseconds with one decimal — sub-millisecond phases on loopback still read.
fn ms(d: std::time::Duration) -> f64 {
    (d.as_secs_f64() * 10_000.0).round() / 10.0
}

async fn fetch_following_redirects(
    net: &NetConfig,
    insecure: bool,
    initial_url: &str,
    method: &str,
    headers: &Map<String, Value>,
    body: &Option<BodyKind>,
    timeout: std::time::Duration,
    is_multipart: bool,
    max_redirects: Option<usize>,
    digest_creds: Option<&crate::http::digest::Credentials>,
    t0: std::time::Instant,
) -> Result<Walked, FetchError> {
    let mut current_url = initial_url.to_string();
    let mut current_method = method.to_uppercase();
    let mut drop_body = false;
    let mut chain: Vec<Value> = Vec::new();
    let mut hops: Vec<Value> = Vec::new();
    // Digest is answered only for the origin the user addressed, never for a
    // host a redirect points at.
    let origin = reqwest::Url::parse(initial_url).map_err(|_| "Invalid URL format".to_string())?.origin();

    let follow = max_redirects.is_some();
    let max_redirects = max_redirects.unwrap_or(0);
    for _hop in 0..=max_redirects {
        let url = reqwest::Url::parse(&current_url).map_err(|_| "Invalid URL format".to_string())?;
        assert_hop_allowed(&url)?;

        // Per hop: a redirect to another host gets that host's certificate and
        // proxy rule, never the previous host's identity.
        let client = client_for(&url, net, insecure)?;
        let use_body = !drop_body && current_method != "GET" && current_method != "HEAD";
        // Set after a Digest 401 on this hop; the hop is resent once with it.
        let mut authorization: Option<String> = None;
        let response = loop {
            let m = reqwest::Method::from_bytes(current_method.as_bytes()).map_err(|e| e.to_string())?;
            let mut req = client.request(m, url.clone()).timeout(timeout);
            for (k, v) in headers {
                // Let reqwest set the multipart boundary itself.
                if is_multipart && k.to_lowercase() == "content-type" {
                    continue;
                }
                if authorization.is_some() && k.eq_ignore_ascii_case("authorization") {
                    continue;
                }
                // Like curl and browsers: credentials go only to the origin the
                // user addressed, never to a host a redirect points at.
                if url.origin() != origin && is_credential_header(k) {
                    continue;
                }
                if let Some(s) = v.as_str() {
                    req = req.header(k, s);
                }
            }
            if let Some(a) = &authorization {
                req = req.header("Authorization", a);
            }
            if use_body {
                if let Some(b) = body {
                    req = b.apply(req)?;
                }
            }

            let request = req.build().map_err(|e| FetchError::from_reqwest(&e))?;
            let sent: Vec<Value> = request
                .headers()
                .iter()
                .map(|(k, v)| json!([k.as_str(), String::from_utf8_lossy(v.as_bytes())]))
                .collect();
            let hop_start = t0.elapsed();
            let response = client.execute(request).await.map_err(|e| FetchError::from_reqwest(&e))?;
            let status = response.status().as_u16();
            hops.push(json!({
                "method": current_method,
                "url": current_url,
                "status": status,
                "startMs": ms(hop_start),
                "ttfbMs": ms(t0.elapsed() - hop_start),
                "headers": sent,
            }));

            if status == 401 && authorization.is_none() && url.origin() == origin {
                if let Some(creds) = digest_creds {
                    let challenge = crate::http::digest::pick_challenge(
                        response.headers().get_all("www-authenticate").iter().filter_map(|v| v.to_str().ok()),
                    );
                    let uri = match url.query() {
                        Some(q) => format!("{}?{q}", url.path()),
                        None => url.path().to_string(),
                    };
                    let body_bytes = if use_body { body.as_ref().map_or(Some(&[][..]), BodyKind::bytes) } else { Some(&[][..]) };
                    let cnonce = uuid::Uuid::new_v4().simple().to_string();
                    if let Some(a) = challenge.and_then(|c| {
                        crate::http::digest::authorization(&c, creds, &current_method, &uri, body_bytes, &cnonce, 1)
                    }) {
                        authorization = Some(a);
                        continue;
                    }
                }
            }
            break response;
        };
        let status = response.status().as_u16();
        let is_redirect = (300..400).contains(&status) && status != 304;
        if !is_redirect || !follow {
            return Ok(Walked { response, chain, hops });
        }
        let Some(location) = response
            .headers()
            .get("location")
            .and_then(|l| l.to_str().ok())
            .map(str::to_string)
        else {
            return Ok(Walked { response, chain, hops });
        };
        chain.push(json!({ "url": current_url, "status": status }));
        let next = reqwest::Url::parse(&current_url)
            .and_then(|base| base.join(&location))
            .map_err(|e| FetchError::new(ErrorKind::Redirect, format!("Invalid redirect location {location:?}: {e}")))?;
        if status == 303 || ((status == 301 || status == 302) && current_method != "GET" && current_method != "HEAD") {
            current_method = "GET".into();
            drop_body = true;
        }
        current_url = next.to_string();
    }
    Err(FetchError::new(ErrorKind::Redirect, format!("Too many redirects (>{max_redirects})")))
}

fn too_large(len: usize) -> String {
    format!(
        "Response body too large ({} MB, limit {} MB)",
        len / (1024 * 1024),
        MAX_BODY_BYTES / (1024 * 1024)
    )
}

/// Buffer the body, refusing early on a declared oversize length and bailing
/// mid-stream if an undeclared (chunked) body crosses `MAX_BODY_BYTES`.
async fn read_body_capped(response: reqwest::Response, declared_len: u64) -> Result<Vec<u8>, FetchError> {
    if declared_len > MAX_BODY_BYTES as u64 {
        return Err(FetchError::new(ErrorKind::TooLarge, too_large(declared_len as usize)));
    }
    let mut bytes = Vec::with_capacity(declared_len as usize);
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| FetchError::from_reqwest(&e))?;
        if bytes.len() + chunk.len() > MAX_BODY_BYTES {
            return Err(FetchError::new(ErrorKind::TooLarge, too_large(bytes.len() + chunk.len())));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

/// Non-streaming request. Returns the `/api/proxy` envelope as JSON.
pub async fn http_request(input: Value) -> Value {
    let url = input["url"].as_str().unwrap_or("");
    if url.is_empty() {
        return envelope_error(400, "Bad Request", "URL is required");
    }
    let parsed = match reqwest::Url::parse(url) {
        Ok(u) => u,
        Err(_) => return envelope_error(400, "Bad Request", "Invalid URL format"),
    };
    if let Err(e) = assert_hop_allowed(&parsed) {
        return envelope_error(403, "Forbidden", &e);
    }
    let method = input["method"].as_str().unwrap_or("GET");
    let headers = input["headers"].as_object().cloned().unwrap_or_default();
    let timeout_ms = input["timeoutMs"].as_u64().filter(|t| *t > 0).unwrap_or(DEFAULT_TIMEOUT_MS).min(MAX_TIMEOUT_MS);
    let body = match build_body(&input["body"]) {
        Ok(b) => b,
        Err(e) => return envelope_failure(&FetchError::new(ErrorKind::InvalidRequest, e), std::time::Duration::ZERO),
    };
    let is_multipart = matches!(body, Some(BodyKind::Multipart(_)));
    let opts = SendOptions::from_input(&input);
    // Digest credentials ride separately so Rust can answer the 401 challenge.
    let digest_creds = crate::http::digest::Credentials::from_input(&input["digestAuth"]);
    let net = NetConfig::from_input(&input);

    let started = std::time::Instant::now();
    let walked = match fetch_following_redirects(
        &net,
        opts.insecure,
        url,
        method,
        &headers,
        &body,
        std::time::Duration::from_millis(timeout_ms),
        is_multipart,
        opts.max_redirects,
        digest_creds.as_ref(),
        started,
    )
    .await
    {
        Ok(w) => w,
        // A redirect hop to a blocked target is a policy refusal, not a network failure.
        Err(e) if e.message.starts_with("Blocked") => return envelope_error(403, "Forbidden", &e.message),
        Err(e) => return envelope_failure(&e, started.elapsed()),
    };
    let time = started.elapsed().as_millis() as u64;

    let response = walked.response;
    let status = response.status().as_u16();
    let status_text = response.status().canonical_reason().unwrap_or("").to_string();
    let mut resp_headers = Map::new();
    let mut set_cookies: Vec<String> = Vec::new();
    for (k, v) in response.headers() {
        let val = String::from_utf8_lossy(v.as_bytes()).to_string();
        if k.as_str().eq_ignore_ascii_case("set-cookie") {
            set_cookies.push(val.clone());
        }
        resp_headers.insert(k.as_str().to_string(), json!(val));
    }
    let declared_len = response.content_length().unwrap_or(0);
    let content_type = resp_headers
        .get("content-type")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let download_start = started.elapsed();
    let bytes = match read_body_capped(response, declared_len).await {
        Ok(b) => b,
        Err(e) => return envelope_failure(&e, started.elapsed()),
    };
    let (body_str, is_base64) = if is_textual_content_type(&content_type) {
        (String::from_utf8_lossy(&bytes).to_string(), false)
    } else {
        (base64::engine::general_purpose::STANDARD.encode(&bytes), true)
    };
    let size = if declared_len > 0 { declared_len } else { bytes.len() as u64 };

    json!({
        "status": status,
        "statusText": status_text,
        "headers": resp_headers,
        "setCookies": set_cookies,
        "redirectChain": walked.chain,
        "body": body_str,
        "isBase64": is_base64,
        "time": time,
        "size": size,
        "timeline": {
            "hops": walked.hops,
            "downloadMs": ms(started.elapsed() - download_start),
            "totalMs": ms(started.elapsed()),
        },
    })
}

/// Streaming request (SSE relay). Emits events over the channel:
/// `{kind:"meta", status, statusText, headers}` → `{kind:"chunk", data}`* →
/// `{kind:"end"}` | `{kind:"error", message}`. Returns a stream id usable
/// with `http_request_stream_cancel`.
pub async fn http_request_stream(input: Value, channel: Channel<Value>) -> Result<u64, String> {
    let url = input["url"].as_str().unwrap_or("").to_string();
    if url.is_empty() {
        return Err("URL is required".into());
    }
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Invalid URL format".to_string())?;
    assert_hop_allowed(&parsed)?;
    let net = NetConfig::from_input(&input);
    let method = input["method"].as_str().unwrap_or("GET").to_string();
    let headers = input["headers"].as_object().cloned().unwrap_or_default();
    let body = input["body"].as_str().map(str::to_string);
    let insecure = input["verifySsl"].as_bool() == Some(false);

    let id = STREAM_ID.fetch_add(1, Ordering::Relaxed);
    let (cancel_tx, mut cancel_rx) = tokio::sync::watch::channel(false);
    streams().insert(id, cancel_tx);

    tauri::async_runtime::spawn(async move {
        let emit = |v: Value| {
            let _ = channel.send(v);
        };
        let client = match client_for(&parsed, &net, insecure) {
            Ok(c) => c,
            Err(e) => {
                emit(json!({ "kind": "error", "message": e }));
                streams().remove(&id);
                return;
            }
        };
        let m = match reqwest::Method::from_bytes(method.as_bytes()) {
            Ok(m) => m,
            Err(e) => {
                emit(json!({ "kind": "error", "message": e.to_string() }));
                streams().remove(&id);
                return;
            }
        };
        let mut req = client.request(m, &url);
        for (k, v) in &headers {
            if let Some(s) = v.as_str() {
                req = req.header(k, s);
            }
        }
        if let Some(b) = body {
            req = req.body(b);
        }
        let response = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                emit(json!({ "kind": "error", "message": full_error_chain(&e) }));
                streams().remove(&id);
                return;
            }
        };
        let mut resp_headers = Map::new();
        for (k, v) in response.headers() {
            resp_headers.insert(k.as_str().to_string(), json!(String::from_utf8_lossy(v.as_bytes())));
        }
        emit(json!({
            "kind": "meta",
            "status": response.status().as_u16(),
            "statusText": response.status().canonical_reason().unwrap_or(""),
            "headers": resp_headers,
        }));
        let mut stream = response.bytes_stream();
        let mut pending: Vec<u8> = Vec::new();
        loop {
            tokio::select! {
                _ = cancel_rx.changed() => break,
                chunk = stream.next() => match chunk {
                    Some(Ok(bytes)) => {
                        pending.extend_from_slice(&bytes);
                        let text = take_utf8(&mut pending);
                        if !text.is_empty() {
                            emit(json!({ "kind": "chunk", "data": text }));
                        }
                    }
                    Some(Err(e)) => {
                        emit(json!({ "kind": "error", "message": e.to_string() }));
                        break;
                    }
                    None => break,
                },
            }
        }
        if !pending.is_empty() {
            emit(json!({ "kind": "chunk", "data": String::from_utf8_lossy(&pending) }));
        }
        emit(json!({ "kind": "end" }));
        streams().remove(&id);
    });

    Ok(id)
}

/// Drain the decodable prefix of `pending`, keeping a multi-byte character
/// split across network chunks for the next call (lossy only for bytes that
/// are invalid UTF-8, never for a split character).
fn take_utf8(pending: &mut Vec<u8>) -> String {
    let keep = match std::str::from_utf8(pending) {
        Ok(_) => 0,
        // error_len() == None: the input ends mid-character.
        Err(e) if e.error_len().is_none() => pending.len() - e.valid_up_to(),
        Err(_) => 0,
    };
    let tail = pending.split_off(pending.len() - keep);
    let text = String::from_utf8_lossy(pending).into_owned();
    *pending = tail;
    text
}

pub fn cancel_stream(id: u64) {
    if let Some((_, tx)) = streams().remove(&id) {
        let _ = tx.send(true);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classify_failure_by_chain_text_and_io_kind() {
        use std::io::ErrorKind as Io;
        let none = FailureFlags::default();
        let connect = FailureFlags { connect: true, ..Default::default() };
        let c = |flags, io: &[Io], text: &str| classify_failure(flags, io, text);

        assert_eq!(c(FailureFlags { timeout: true, ..Default::default() }, &[], "operation timed out"), ErrorKind::Timeout);
        assert_eq!(c(connect, &[Io::TimedOut], "tcp connect error"), ErrorKind::Timeout);
        assert_eq!(c(connect, &[Io::ConnectionRefused], "tcp connect error"), ErrorKind::Refused);
        assert_eq!(c(connect, &[], "client error (Connect): dns error: failed to lookup address information: nodename nor servname provided, or not known"), ErrorKind::Dns);
        assert_eq!(c(connect, &[], "dns error: failed to lookup address information: Name or service not known"), ErrorKind::Dns);
        assert_eq!(c(connect, &[], "invalid peer certificate: UnknownIssuer"), ErrorKind::Tls);
        assert_eq!(c(connect, &[], "received corrupt message of type InvalidContentType"), ErrorKind::Tls);
        assert_eq!(c(connect, &[], "unsuccessful tunnel"), ErrorKind::Proxy);
        assert_eq!(c(connect, &[], "socks connect error: Connection refused"), ErrorKind::Proxy);
        assert_eq!(c(connect, &[Io::ConnectionReset], "connection reset by peer"), ErrorKind::Connection);
        assert_eq!(c(connect, &[], "Network is unreachable (os error 51)"), ErrorKind::Connection);
        assert_eq!(c(FailureFlags { body: true, ..Default::default() }, &[], "error decoding response body"), ErrorKind::Body);
        assert_eq!(c(FailureFlags { builder: true, ..Default::default() }, &[], "builder error"), ErrorKind::InvalidRequest);
        assert_eq!(c(none, &[], "something else"), ErrorKind::Other);
    }

    #[tokio::test]
    async fn refused_connection_reports_kind_and_time() {
        // Bind then drop: the port is free and nothing listens on it.
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let r = http_request(json!({ "url": format!("http://127.0.0.1:{port}/"), "method": "GET" })).await;
        assert_eq!(r["status"], 0, "{r}");
        assert_eq!(r["errorKind"], "refused", "{r}");
        assert!(r["error"].as_str().unwrap().to_lowercase().contains("refused"), "{r}");
        assert!(r["time"].is_u64(), "{r}");
    }

    #[tokio::test]
    async fn silent_server_times_out_with_elapsed_time() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            // Accept and hold the socket open without ever answering.
            let (_sock, _) = listener.accept().await.unwrap();
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        });
        let r = http_request(json!({ "url": format!("http://{addr}/"), "method": "GET", "timeoutMs": 300 })).await;
        assert_eq!(r["status"], 0, "{r}");
        assert_eq!(r["errorKind"], "timeout", "{r}");
        assert!(r["time"].as_u64().unwrap() >= 250, "time should reflect the wait: {r}");
    }

    #[tokio::test]
    async fn https_to_plain_http_server_is_a_tls_error() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 1024];
            let _ = sock.read(&mut buf).await;
            let _ = sock.write_all(b"HTTP/1.1 400 Bad Request\r\ncontent-length: 0\r\n\r\n").await;
        });
        let r = http_request(json!({ "url": format!("https://{addr}/"), "method": "GET" })).await;
        assert_eq!(r["status"], 0, "{r}");
        assert_eq!(r["errorKind"], "tls", "{r}");
    }

    #[tokio::test]
    async fn redirect_loop_is_a_redirect_error() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                tokio::spawn(async move {
                    let mut buf = [0u8; 1024];
                    let _ = sock.read(&mut buf).await;
                    let _ = sock.write_all(b"HTTP/1.1 302 Found\r\nlocation: /loop\r\ncontent-length: 0\r\nconnection: close\r\n\r\n").await;
                });
            }
        });
        let r = http_request(json!({ "url": format!("http://{addr}/"), "method": "GET", "maxRedirects": 1 })).await;
        assert_eq!(r["errorKind"], "redirect", "{r}");
        assert!(r["error"].as_str().unwrap().contains("Too many redirects"), "{r}");
    }

    #[tokio::test]
    async fn unresolvable_host_is_a_dns_error() {
        // `.invalid` never resolves (RFC 2606); proxy off so a dev's HTTP_PROXY can't answer.
        let r = http_request(json!({ "url": "http://mdt-missing.invalid/", "method": "GET", "net": { "proxy": { "mode": "off" } } })).await;
        assert_eq!(r["status"], 0, "{r}");
        assert_eq!(r["errorKind"], "dns", "{r}");
    }

    #[tokio::test]
    async fn blocked_target_stays_a_forbidden_envelope() {
        let r = http_request(json!({ "url": "http://169.254.169.254/latest", "method": "GET" })).await;
        assert_eq!(r["status"], 403, "{r}");
        assert!(r.get("errorKind").is_none(), "{r}");
    }

    #[test]
    fn take_utf8_keeps_a_character_split_across_chunks() {
        let euro = "€".as_bytes(); // 3 bytes
        let mut pending = b"a".to_vec();
        pending.extend_from_slice(&euro[..2]);
        assert_eq!(take_utf8(&mut pending), "a");
        assert_eq!(pending, euro[..2].to_vec());
        pending.extend_from_slice(&euro[2..]);
        assert_eq!(take_utf8(&mut pending), "€");
        assert!(pending.is_empty());
        // Genuinely invalid bytes are replaced, not held forever.
        let mut bad = vec![b'x', 0xff, b'y'];
        assert_eq!(take_utf8(&mut bad), "x\u{fffd}y");
        assert!(bad.is_empty());
    }
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// One-shot HTTP server: answers every connection with `reply(request_head)`.
    async fn serve(reply: impl Fn(&str) -> String + Send + 'static) -> u16 {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let mut buf = vec![0u8; 8192];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let head = String::from_utf8_lossy(&buf[..n]).to_lowercase();
                let _ = sock.write_all(reply(&head).as_bytes()).await;
            }
        });
        port
    }

    #[tokio::test]
    async fn credentials_are_not_forwarded_to_another_origin_on_redirect() {
        let other = serve(|head| {
            let seen = ["authorization:", "cookie:", "x-custom:"]
                .iter()
                .filter(|h| head.contains(*h))
                .map(|h| h.trim_end_matches(':'))
                .collect::<Vec<_>>()
                .join(",");
            format!("HTTP/1.1 200 OK\r\ncontent-type: text/plain\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{seen}", seen.len())
        })
        .await;
        let first = serve(move |_| {
            format!("HTTP/1.1 302 Found\r\nlocation: http://127.0.0.1:{other}/landing\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
        })
        .await;

        let r = http_request(json!({
            "url": format!("http://127.0.0.1:{first}/start"),
            "method": "GET",
            "headers": { "Authorization": "Bearer secret", "Cookie": "sid=1", "X-Custom": "keep" },
        }))
        .await;
        assert_eq!(r["status"], 200, "{r}");
        // Different port = different origin: only the non-credential header survives.
        assert_eq!(r["body"], "x-custom", "{r}");
    }

    #[test]
    fn local_target_detection() {
        let local = |u: &str| is_local_target(&reqwest::Url::parse(u).unwrap());
        assert!(local("http://127.0.0.1:8000/health"));
        assert!(local("http://localhost:3000"));
        assert!(local("http://api.localhost/v1"));
        assert!(local("http://10.0.0.5/x"));
        assert!(local("http://192.168.1.10:8080"));
        assert!(!local("https://api.example.com/v1"));
        assert!(!local("http://8.8.8.8/x"));
    }

    #[test]
    fn send_options_defaults_and_overrides() {
        let o = |v: Value| SendOptions::from_input(&v);
        assert_eq!(o(json!({})), SendOptions { max_redirects: Some(5), insecure: false });
        assert_eq!(o(json!({ "followRedirects": false })).max_redirects, None);
        assert_eq!(o(json!({ "maxRedirects": 0 })).max_redirects, Some(0));
        assert_eq!(o(json!({ "maxRedirects": 999 })).max_redirects, Some(50));
        assert!(o(json!({ "verifySsl": false })).insecure);
        assert!(!o(json!({ "verifySsl": true })).insecure);
    }

    #[test]
    fn textual_content_type_detection() {
        assert!(is_textual_content_type("application/json; charset=utf-8"));
        assert!(is_textual_content_type("text/html"));
        assert!(!is_textual_content_type("application/octet-stream"));
        assert!(!is_textual_content_type(""));
    }

    /// Local stand-in for an HTTP proxy: records the request head, answers 200.
    async fn fake_http_proxy() -> (String, tokio::sync::mpsc::Receiver<String>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, rx) = tokio::sync::mpsc::channel(4);
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let _ = tx.send(String::from_utf8_lossy(&buf[..n]).to_string()).await;
                let _ = sock.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 7\r\ncontent-type: text/plain\r\n\r\nproxied").await;
            }
        });
        (format!("http://{addr}"), rx)
    }

    #[tokio::test]
    async fn manual_http_proxy_with_credentials_and_bypass() {
        let (proxy_url, mut seen) = fake_http_proxy().await;
        let net = |bypass: &str| json!({ "mode": "manual", "url": proxy_url, "username": "u", "password": "p", "bypass": bypass });

        // `upstream.test` doesn't resolve: a 200 can only have come from the proxy.
        let r = http_request(json!({ "url": "http://upstream.test/x", "method": "GET", "net": { "proxy": net("") } })).await;
        assert_eq!(r["status"], 200, "{r}");
        assert_eq!(r["body"], "proxied");
        let head = seen.recv().await.unwrap().to_lowercase();
        assert!(head.starts_with("get http://upstream.test/x http/1.1"), "{head}");
        assert!(head.contains("proxy-authorization: basic dtpw"), "{head}"); // base64("u:p")

        // Bypassed host: goes direct (and fails to resolve) instead of via the proxy.
        let r = http_request(json!({ "url": "http://upstream.test/x", "method": "GET", "net": { "proxy": net("*.other, upstream.test") } })).await;
        assert!(r["error"].is_string(), "{r}");
        // Mode off: direct as well.
        let r = http_request(json!({ "url": "http://upstream.test/x", "method": "GET", "net": { "proxy": { "mode": "off" } } })).await;
        assert!(r["error"].is_string(), "{r}");
        assert!(seen.try_recv().is_err(), "the proxy must not see bypassed or direct requests");
    }

    #[tokio::test]
    async fn manual_socks5_proxy_with_credentials() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, mut rx) = tokio::sync::mpsc::channel::<(String, String)>(1);
        tokio::spawn(async move {
            let (mut s, _) = listener.accept().await.unwrap();
            let mut b = [0u8; 512];
            s.read_exact(&mut b[..2]).await.unwrap(); // VER, NMETHODS
            let n = b[1] as usize;
            s.read_exact(&mut b[..n]).await.unwrap();
            s.write_all(&[5, 2]).await.unwrap(); // username/password
            s.read_exact(&mut b[..2]).await.unwrap(); // VER, ULEN
            let ulen = b[1] as usize;
            let mut user = vec![0u8; ulen];
            s.read_exact(&mut user).await.unwrap();
            s.read_exact(&mut b[..1]).await.unwrap();
            let mut pass = vec![0u8; b[0] as usize];
            s.read_exact(&mut pass).await.unwrap();
            s.write_all(&[1, 0]).await.unwrap();
            s.read_exact(&mut b[..5]).await.unwrap(); // VER CMD RSV ATYP=3 LEN
            assert_eq!(b[3], 3, "socks5h sends the hostname");
            let mut host = vec![0u8; b[4] as usize + 2];
            s.read_exact(&mut host).await.unwrap();
            s.write_all(&[5, 0, 0, 1, 0, 0, 0, 0, 0, 0]).await.unwrap();
            let target = String::from_utf8_lossy(&host[..host.len() - 2]).to_string();
            let _ = s.read(&mut b).await;
            s.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 5\r\ncontent-type: text/plain\r\n\r\nsocks").await.unwrap();
            tx.send((target, format!("{}:{}", String::from_utf8_lossy(&user), String::from_utf8_lossy(&pass)))).await.unwrap();
        });
        let r = http_request(json!({ "url": "http://upstream.test/", "method": "GET", "net": { "proxy": {
            "mode": "manual", "url": format!("socks5h://{addr}"), "username": "u", "password": "p"
        } } })).await;
        assert_eq!(r["status"], 200, "{r}");
        assert_eq!(r["body"], "socks");
        assert_eq!(rx.recv().await.unwrap(), ("upstream.test".to_string(), "u:p".to_string()));
    }

    #[tokio::test]
    #[ignore] // network
    async fn client_certificate_mtls() {
        // badssl.com publishes this test identity (password "badssl.com").
        let pfx = reqwest::get("https://badssl.com/certs/badssl.com-client.p12").await.unwrap().bytes().await.unwrap();
        let path = std::env::temp_dir().join(format!("mdt-badssl-{}.p12", std::process::id()));
        std::fs::write(&path, &pfx).unwrap();
        let url = "https://client.badssl.com/";

        let r = http_request(json!({ "url": url, "method": "GET" })).await;
        assert_eq!(r["status"], 400, "no certificate presented: {r}");

        let with_cert = |host: &str, pass: &str| json!({ "url": url, "method": "GET", "net": { "certs": [
            { "host": host, "pfxPath": path.to_string_lossy(), "passphrase": pass }
        ] } });
        let r = http_request(with_cert("*.badssl.com", "badssl.com")).await;
        assert_eq!(r["status"], 200, "{r}");
        // Pattern for another host: no identity offered.
        let r = http_request(with_cert("example.com", "badssl.com")).await;
        assert_eq!(r["status"], 400, "{r}");
        let r = http_request(with_cert("*.badssl.com", "wrong")).await;
        assert!(r["error"].as_str().unwrap_or("").contains("wrong passphrase"), "{r}");
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    #[ignore] // network
    async fn digest_challenge_and_timeline() {
        for alg in ["MD5", "SHA-256"] {
            let url = format!("https://httpbin.org/digest-auth/auth/user/passwd/{alg}");
            let r = http_request(json!({ "url": url, "method": "GET", "digestAuth": { "username": "user", "password": "passwd" } })).await;
            assert_eq!(r["status"], 200, "{alg}: {r}");
            let hops = r["timeline"]["hops"].as_array().unwrap();
            assert_eq!(hops.len(), 2, "{alg}: 401 then the answered retry");
            assert_eq!(hops[0]["status"], 401);
            let auth = hops[1]["headers"].as_array().unwrap().iter()
                .find(|h| h[0] == "authorization").and_then(|h| h[1].as_str()).unwrap_or("");
            assert!(auth.starts_with("Digest ") && auth.contains(&format!("algorithm={alg}")), "{alg}: {auth}");
            assert!(r["timeline"]["totalMs"].as_f64().unwrap() >= hops[1]["ttfbMs"].as_f64().unwrap());
        }
        // No credentials → the 401 comes back untouched, one hop.
        let r = http_request(json!({ "url": "https://httpbin.org/digest-auth/auth/user/passwd/MD5", "method": "GET" })).await;
        assert_eq!(r["status"], 401);
        assert_eq!(r["timeline"]["hops"].as_array().unwrap().len(), 1);
        // Wrong password → exactly one retry, then the 401.
        let r = http_request(json!({ "url": "https://httpbin.org/digest-auth/auth/user/passwd/MD5", "method": "GET", "digestAuth": { "username": "user", "password": "nope" } })).await;
        assert_eq!(r["status"], 401);
        assert_eq!(r["timeline"]["hops"].as_array().unwrap().len(), 2);
        // Redirect hops are timed in order.
        let r = http_request(json!({ "url": "https://httpbin.org/redirect/2", "method": "GET" })).await;
        let hops = r["timeline"]["hops"].as_array().unwrap();
        assert_eq!(hops.iter().map(|h| h["status"].as_u64().unwrap()).collect::<Vec<_>>(), vec![302, 302, 200]);
        assert!(hops[1]["startMs"].as_f64().unwrap() >= hops[0]["startMs"].as_f64().unwrap());
    }

    #[tokio::test]
    #[ignore] // network
    async fn redirect_and_cert_settings() {
        let url = "https://httpbin.org/redirect-to?url=%2Fget&status_code=302";
        let r = http_request(json!({ "url": url, "method": "GET", "followRedirects": false })).await;
        assert_eq!(r["status"], 302, "{r}");
        assert_eq!(r["redirectChain"].as_array().unwrap().len(), 0);

        let r = http_request(json!({ "url": url, "method": "GET", "maxRedirects": 0 })).await;
        assert!(r["error"].as_str().unwrap_or("").contains("Too many redirects"), "{r}");

        let bad = "https://self-signed.badssl.com/";
        let r = http_request(json!({ "url": bad, "method": "GET" })).await;
        assert!(r["error"].is_string(), "{r}");
        let r = http_request(json!({ "url": bad, "method": "GET", "verifySsl": false })).await;
        assert_eq!(r["status"], 200, "{r}");
        // The insecure pool must not leak into a later default request.
        let r = http_request(json!({ "url": bad, "method": "GET" })).await;
        assert!(r["error"].is_string(), "{r}");
    }

    #[tokio::test]
    #[ignore] // network
    async fn httpbin_get_and_redirect() {
        let r = http_request(json!({
            "url": "https://httpbin.org/get?x=1",
            "method": "GET",
            "headers": { "X-Test": "yes" },
        }))
        .await;
        assert_eq!(r["status"], 200, "{r}");
        assert_eq!(r["isBase64"], false);
        let body: Value = serde_json::from_str(r["body"].as_str().unwrap()).unwrap();
        assert_eq!(body["args"]["x"], "1");
        assert_eq!(body["headers"]["X-Test"], "yes");

        // POST json
        let r = http_request(json!({
            "url": "https://httpbin.org/post",
            "method": "POST",
            "headers": { "Content-Type": "application/json" },
            "body": "{\"a\":1}",
        }))
        .await;
        assert_eq!(r["status"], 200, "{r}");

        // redirect chain recorded; 302 flips POST→GET
        let r = http_request(json!({
            "url": "https://httpbin.org/redirect-to?url=%2Fget&status_code=302",
            "method": "POST",
            "headers": {},
            "body": "x",
        }))
        .await;
        assert_eq!(r["status"], 200, "{r}");
        assert_eq!(r["redirectChain"].as_array().unwrap().len(), 1);

        // binary → base64
        let r = http_request(json!({
            "url": "https://httpbin.org/bytes/16",
            "method": "GET",
            "headers": {},
        }))
        .await;
        assert_eq!(r["isBase64"], true);

        // metadata host blocked
        let r = http_request(json!({ "url": "http://169.254.169.254/latest", "method": "GET" })).await;
        assert_eq!(r["status"], 403);
    }
}
