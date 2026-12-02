//! Content-Security-Policy for every asset the webview loads.
//!
//! Tauri's own `app.security.csp` is attached to `.html` responses only, so the
//! api-client script sandbox (a module worker served as `.js`) would run with no
//! policy at all. The main window sets this header on every response instead.
//!
//! Only script loading is restricted: request scripts must not pull code from, or
//! smuggle data in a URL to, arbitrary hosts via `import()` / `importScripts`.
//! connect/img/style/font stay open: the API client, WebSocket and SSE features
//! talk to any host the user points them at.
use std::borrow::Cow;
use tauri::http::{header::CONTENT_SECURITY_POLICY, HeaderValue, Response};

/// No remote script host is trusted. Monaco used to be fetched from jsdelivr
/// (`@monaco-editor/loader`'s default), which this policy had to allow by exact
/// package path; it now ships inside the bundle via desktop-ui's
/// `src/lib/monaco-setup.ts`, so the exception is gone. Do not add a host back:
/// this window holds decrypted vault contents, and
/// `src/__tests__/webview-csp.test.ts` in desktop-ui fails if one appears.
pub const CSP: &str = "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; \
worker-src 'self' blob: data:; object-src 'none'; base-uri 'self'";

pub fn apply(res: &mut Response<Cow<'static, [u8]>>) {
    res.headers_mut().insert(CONTENT_SECURITY_POLICY, HeaderValue::from_static(CSP));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn directive(name: &str) -> Option<&'static str> {
        CSP.split(';').map(str::trim).find_map(|d| d.strip_prefix(name)).map(str::trim)
    }

    #[test]
    fn scripts_are_locked_to_self_with_no_remote_host() {
        // Monaco is bundled (desktop-ui's src/lib/monaco-setup.ts), so no CDN
        // needs allowing. This window renders decrypted vault contents: a
        // remote script host here would be able to read them.
        let script = directive("script-src ").expect("script-src");
        let hosts: Vec<_> = script.split_whitespace().filter(|s| !s.starts_with('\'')).collect();
        assert_eq!(hosts, Vec::<&str>::new());
        assert!(script.starts_with("'self'"));
    }

    #[test]
    fn network_directives_stay_open() {
        for d in ["default-src", "connect-src", "img-src", "style-src", "font-src"] {
            assert!(directive(d).is_none(), "{d} would restrict API client traffic or rendering");
        }
    }

    #[test]
    fn header_is_set_on_any_response() {
        let mut res = Response::new(Cow::Borrowed(&b"self.onmessage = () => {}"[..]));
        apply(&mut res);
        assert_eq!(res.headers()[CONTENT_SECURITY_POLICY], CSP);
    }
}
