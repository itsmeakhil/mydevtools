//! File references in pane output (`src/a.ts:12:5`): which ones exist, and opening them
//! at the line in the user's editor. Paths resolve against the pane's live directory.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use super::pty::TerminalState;

/// Paths per `terminal_resolve_paths` call (one terminal row's worth).
const MAX_PATHS: usize = 32;
const MAX_PATH_LEN: usize = 1024;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Resolved {
    pub abs: String,
    pub is_dir: bool,
}

/// `path` as an existing file or directory: `~/` from HOME, relative ones from `cwd`.
pub fn resolve(cwd: &str, path: &str) -> Option<Resolved> {
    if path.is_empty() || path.len() > MAX_PATH_LEN || path.contains('\0') {
        return None;
    }
    let full = if path == "~" || path.starts_with("~/") {
        PathBuf::from(std::env::var("HOME").ok()?).join(path.trim_start_matches('~').trim_start_matches('/'))
    } else {
        Path::new(cwd).join(path)
    };
    // Drop `.` segments; `..` stays (it has meaning across symlinks).
    let full: PathBuf = full.components().filter(|c| !matches!(c, std::path::Component::CurDir)).collect();
    let meta = std::fs::metadata(&full).ok()?;
    Some(Resolved { abs: full.to_str()?.to_string(), is_dir: meta.is_dir() })
}

/// Percent-encodes everything but unreserved characters and `/`.
fn encode_path(p: &str) -> String {
    p.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// The editor's "open this file at this line" URL; None for "system", "github" (a page, not a
/// file) or an unknown editor. Antigravity is a VS Code fork, but its scheme carries the IDE
/// suffix its bundle registers.
pub fn editor_url(editor: &str, abs: &str, line: Option<u32>, col: Option<u32>) -> Option<String> {
    let scheme = match editor {
        "vscode" | "cursor" | "zed" => editor,
        "antigravity" => "antigravity-ide",
        _ => return None,
    };
    let mut url = format!("{scheme}://file{}", encode_path(abs));
    if let Some(l) = line {
        url += &format!(":{l}");
        if let Some(c) = col {
            url += &format!(":{c}");
        }
    }
    Some(url)
}

/// Which of `paths` (as printed in pane `id`) exist, resolved against its current directory.
#[tauri::command]
pub fn terminal_resolve_paths(state: tauri::State<'_, Arc<TerminalState>>, id: String, paths: Vec<String>) -> Result<Vec<Option<Resolved>>, String> {
    if paths.len() > MAX_PATHS {
        return Err("too many paths".into());
    }
    let cwd = state.get(&id)?.cwd();
    Ok(paths.iter().map(|p| resolve(&cwd, p)).collect())
}

/// Opens a path printed in pane `id`: a directory in the file manager, a file at `line`:`col`
/// in `editor` ("vscode" | "cursor" | "zed"), else (or if that fails) with the system default.
/// `editor_dir` opts a directory into `editor` too — for the "open in" button, which asks for one
/// app by name. Without it a directory always goes to the file manager, as a printed path should.
#[tauri::command]
pub fn terminal_open_path(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<TerminalState>>,
    id: String,
    path: String,
    line: Option<u32>,
    col: Option<u32>,
    editor: String,
    editor_dir: Option<bool>,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let cwd = state.get(&id)?.cwd();
    let r = resolve(&cwd, &path).ok_or_else(|| format!("{path}: not found"))?;
    let opener = app.opener();
    // "github" is the repo's own web page, not an app that takes a path, so it answers before the
    // editor URLs. A file points at the repo it sits in, same as the folder does.
    if editor == "github" {
        let abs = Path::new(&r.abs);
        let dir = if r.is_dir { abs } else { abs.parent().unwrap_or(abs) };
        let url = super::git::remote_url(dir).ok_or_else(|| format!("{}: no remote to open", dir.display()))?;
        return opener.open_url(url, None::<&str>).map_err(|e| e.to_string());
    }
    if !r.is_dir || editor_dir == Some(true) {
        if let Some(url) = editor_url(&editor, &r.abs, line, col) {
            if opener.open_url(url, None::<&str>).is_ok() {
                return Ok(());
            }
        }
    }
    opener.open_path(r.abs, None::<&str>).map_err(|e| e.to_string())
}

/// Entries per directory listing; a folder with more is cut off rather than freezing the panel.
const MAX_ENTRIES: usize = 5000;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub is_dir: bool,
    /// Seconds since the epoch; 0 when the filesystem doesn't say.
    pub modified: u64,
}

/// One level of `dir`, unsorted (the panel sorts). A symlink counts as what it points at.
pub fn list_dir(dir: &Path) -> Result<Vec<DirEntry>, String> {
    let rd = std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    Ok(rd
        .flatten()
        .take(MAX_ENTRIES)
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            let meta = std::fs::metadata(e.path()).ok();
            let modified = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            Some(DirEntry { name, is_dir: meta.is_some_and(|m| m.is_dir()), modified })
        })
        .collect())
}

/// Creates an empty file or a folder named `name` directly inside `dir`. Never overwrites.
pub fn create_entry(dir: &Path, name: &str, is_dir: bool) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() || name == "." || name == ".." || name.len() > 255 || name.contains(['/', '\\', '\0']) {
        return Err("invalid name".into());
    }
    let target = dir.join(name);
    let made = if is_dir {
        std::fs::create_dir(&target)
    } else {
        std::fs::OpenOptions::new().write(true).create_new(true).open(&target).map(|_| ())
    };
    made.map_err(|e| format!("{name}: {e}"))
}

/// Files past this open in the user's editor instead; Monaco is miserable above it anyway.
const MAX_FILE_BYTES: u64 = 2 << 20;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileText {
    /// Empty when `binary` or `too_large`.
    pub text: String,
    pub bytes: u64,
    /// Milliseconds since the epoch; the write path compares it to catch edits made elsewhere.
    pub mtime: u64,
    pub binary: bool,
    pub too_large: bool,
}

fn mtime_ms(meta: &std::fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

/// A file's text for the editor. Binary and oversized files come back empty, not as an error:
/// the panel says which it is rather than showing a failure.
pub fn read_file(path: &Path) -> Result<FileText, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if meta.is_dir() {
        return Err(format!("{}: is a directory", path.display()));
    }
    let (bytes, mtime) = (meta.len(), mtime_ms(&meta));
    if bytes > MAX_FILE_BYTES {
        return Ok(FileText { text: String::new(), bytes, mtime, binary: false, too_large: true });
    }
    let raw = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    // A NUL in the first 8 KB is what `git` calls binary, and it is what Monaco chokes on.
    let binary = raw.iter().take(8 << 10).any(|b| *b == 0);
    let text = if binary { String::new() } else { String::from_utf8_lossy(&raw).into_owned() };
    Ok(FileText { text, bytes, mtime, binary, too_large: false })
}

/// Overwrites `path`, refusing when the file changed since `expected_mtime` was read.
/// Returns the new mtime so the editor can save again without re-reading.
pub fn write_file(path: &Path, text: &str, expected_mtime: Option<u64>) -> Result<u64, String> {
    if let Some(expected) = expected_mtime {
        let meta = std::fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
        if mtime_ms(&meta) != expected {
            return Err("changed on disk".into());
        }
    }
    std::fs::write(path, text).map_err(|e| format!("{}: {e}", path.display()))?;
    let meta = std::fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(mtime_ms(&meta))
}

#[tauri::command]
pub async fn terminal_read_file(path: String) -> Result<FileText, String> {
    tauri::async_runtime::spawn_blocking(move || read_file(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_write_file(path: String, text: String, expected_mtime: Option<u64>) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || write_file(Path::new(&path), &text, expected_mtime))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || list_dir(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn terminal_create_entry(path: String, name: String, is_dir: bool) -> Result<(), String> {
    create_entry(Path::new(&path), &name, is_dir)
}

/// Bundles behind an "open in" target, in the order to try them: an app can ship under more than
/// one name. The web layer sends the target's id, never a path, so nothing it can say points this
/// at an arbitrary file. "github" is absent on purpose — it is a web page, and the UI draws the
/// GitHub mark itself.
#[cfg(target_os = "macos")]
fn app_bundles(id: &str) -> &'static [&'static str] {
    match id {
        "system" => &["/System/Library/CoreServices/Finder.app"],
        "vscode" => &["/Applications/Visual Studio Code.app"],
        "cursor" => &["/Applications/Cursor.app"],
        "zed" => &["/Applications/Zed.app"],
        "antigravity" => &["/Applications/Antigravity IDE.app", "/Applications/Antigravity.app"],
        _ => &[],
    }
}

/// The bundle's `.icns`: the one named after the bundle when it is there (`Finder.app` →
/// `Finder.icns`), else whichever single icon the Resources folder holds.
#[cfg(target_os = "macos")]
fn icns_path(bundle: &Path) -> Option<PathBuf> {
    let res = bundle.join("Contents/Resources");
    let named = bundle.file_stem().map(|s| res.join(s).with_extension("icns"));
    if let Some(p) = named.filter(|p| p.is_file()) {
        return Some(p);
    }
    std::fs::read_dir(res)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.extension().is_some_and(|x| x == "icns"))
}

/// Icon size asked of `sips`, in points at 2x — enough for a 16–32px menu row on any display.
#[cfg(target_os = "macos")]
const ICON_PX: &str = "128";

/// The real icon of the app behind an "open in" target, as a PNG data URL: Finder's own icon for
/// "Show in Finder" rather than a stand-in glyph. Converted from the installed bundle by the
/// system `sips`, so no Apple artwork lives in this repo and the icon follows the user's macOS.
/// Every failure (another platform, app not installed, unreadable icon) is the caller's cue to
/// draw its glyph instead, so none of them is worth a toast.
#[tauri::command]
pub fn terminal_app_icon(id: String) -> Result<String, String> {
    #[cfg(not(target_os = "macos"))]
    {
        let _ = id;
        Err("app icons are macOS-only".to_string())
    }
    #[cfg(target_os = "macos")]
    {
        use base64::Engine;
        let candidates = app_bundles(&id);
        if candidates.is_empty() {
            return Err(format!("{id}: not an app target"));
        }
        let bundle = candidates
            .iter()
            .map(Path::new)
            .find(|p| p.is_dir())
            .ok_or_else(|| format!("{id}: not installed"))?;
        let icns = icns_path(bundle).ok_or_else(|| format!("{}: no icon", bundle.display()))?;
        // sips writes a file, so the PNG goes to a private temp path and is read straight back.
        let out = std::env::temp_dir().join(format!("mydt-app-icon-{}.png", uuid::Uuid::new_v4()));
        let r = std::process::Command::new("/usr/bin/sips")
            .args(["-s", "format", "png"])
            .arg(&icns)
            .args(["-Z", ICON_PX, "--out"])
            .arg(&out)
            .output()
            .map_err(|e| format!("sips: {e}"))?;
        if !r.status.success() {
            let _ = std::fs::remove_file(&out);
            return Err(format!("sips: {}", String::from_utf8_lossy(&r.stderr).trim()));
        }
        let png = std::fs::read(&out).map_err(|e| format!("{}: {e}", out.display()));
        let _ = std::fs::remove_file(&out);
        Ok(format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png?)
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn list_and_create_entries() {
        let d = tmp("list");
        create_entry(&d, "new.txt", false).unwrap();
        create_entry(&d, "lib", true).unwrap();
        // Never overwrites, never escapes the folder.
        assert!(create_entry(&d, "new.txt", false).is_err());
        assert!(create_entry(&d, "lib", true).is_err());
        for bad in ["", "  ", ".", "..", "a/b", "../x", "a\\b"] {
            assert!(create_entry(&d, bad, false).is_err(), "{bad:?}");
        }
        let mut names: Vec<(String, bool)> = list_dir(&d).unwrap().into_iter().map(|e| (e.name, e.is_dir)).collect();
        names.sort();
        assert_eq!(names, [("lib".into(), true), ("new.txt".into(), false), ("src".into(), true)]);
        assert!(list_dir(&d.join("nope")).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn reads_text_and_refuses_a_stale_write() {
        let d = tmp("read");
        let f = d.join("src/a.ts");
        let got = read_file(&f).unwrap();
        assert_eq!((got.text.as_str(), got.bytes, got.binary, got.too_large), ("x", 1, false, false));
        assert!(got.mtime > 0);

        // A write that knows the current mtime wins; the same (now stale) one loses.
        let after = write_file(&f, "hello", Some(got.mtime)).unwrap();
        assert_eq!(read_file(&f).unwrap().text, "hello");
        assert_eq!(write_file(&f, "nope", Some(got.mtime.wrapping_sub(1))), Err("changed on disk".into()));
        assert_eq!(read_file(&f).unwrap().text, "hello");
        // No expectation = force; a fresh one still works.
        write_file(&f, "forced", None).unwrap();
        assert!(after > 0);

        assert!(read_file(&d).is_err());
        assert!(read_file(&d.join("nope.ts")).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn binary_and_oversized_files_come_back_empty() {
        let d = tmp("binary");
        std::fs::write(d.join("b.bin"), [b'a', 0, b'b']).unwrap();
        let bin = read_file(&d.join("b.bin")).unwrap();
        assert!(bin.binary && bin.text.is_empty() && bin.bytes == 3);

        std::fs::write(d.join("big.txt"), vec![b'a'; (MAX_FILE_BYTES + 1) as usize]).unwrap();
        let big = read_file(&d.join("big.txt")).unwrap();
        assert!(big.too_large && !big.binary && big.text.is_empty());
        let _ = std::fs::remove_dir_all(&d);
    }

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mdt-files-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("src")).unwrap();
        std::fs::write(d.join("src/a.ts"), "x").unwrap();
        d
    }

    #[test]
    fn resolve_relative_to_live_cwd() {
        let d = tmp("rel");
        let cwd = d.display().to_string();
        let r = resolve(&cwd, "src/a.ts").unwrap();
        assert_eq!(r, Resolved { abs: d.join("src/a.ts").display().to_string(), is_dir: false });
        assert_eq!(resolve(&cwd, "./src").unwrap().is_dir, true);
        assert_eq!(resolve("/", &d.join("src/a.ts").display().to_string()).unwrap().abs, r.abs);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn resolve_expands_tilde() {
        let home = std::env::var("HOME").unwrap();
        assert_eq!(resolve("/", "~").map(|r| r.abs), Some(home.clone()));
        assert_eq!(resolve("/", "~/").map(|r| r.is_dir), Some(true));
    }

    #[test]
    fn resolve_skips_missing_and_oversized() {
        let d = tmp("miss");
        let cwd = d.display().to_string();
        assert_eq!(resolve(&cwd, "src/nope.ts"), None);
        assert_eq!(resolve(&cwd, &format!("src/{}", "a".repeat(MAX_PATH_LEN))), None);
        assert_eq!(resolve(&cwd, ""), None);
        assert_eq!(resolve(&cwd, "src/a.ts\0x"), None);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn editor_url_encodes_spaces() {
        assert_eq!(editor_url("vscode", "/a b/c.ts", Some(3), None).as_deref(), Some("vscode://file/a%20b/c.ts:3"));
        assert_eq!(editor_url("cursor", "/x/y.rs", Some(5), Some(9)).as_deref(), Some("cursor://file/x/y.rs:5:9"));
        assert_eq!(editor_url("zed", "/x/y.rs", None, None).as_deref(), Some("zed://file/x/y.rs"));
        // A column without a line means nothing to the editors.
        assert_eq!(editor_url("vscode", "/x", None, Some(4)).as_deref(), Some("vscode://file/x"));
        assert_eq!(editor_url("vscode", "/x#y?z%", None, None).as_deref(), Some("vscode://file/x%23y%3Fz%25"));
    }

    #[test]
    fn unknown_editor_is_none() {
        assert_eq!(editor_url("system", "/x", Some(1), None), None);
        assert_eq!(editor_url("emacs", "/x", Some(1), None), None);
    }

    #[test]
    fn antigravity_url_uses_its_own_scheme() {
        assert_eq!(editor_url("antigravity", "/x/y.ts", Some(4), Some(2)).as_deref(), Some("antigravity-ide://file/x/y.ts:4:2"));
        // The repo page has no file URL to build.
        assert_eq!(editor_url("github", "/x/y.ts", None, None), None);
    }

    /// Only known ids map to a bundle: the web layer can't name a path to convert.
    #[cfg(target_os = "macos")]
    #[test]
    fn app_bundles_only_knows_the_open_in_targets() {
        assert_eq!(app_bundles("system"), ["/System/Library/CoreServices/Finder.app"]);
        assert_eq!(app_bundles("antigravity").len(), 2);
        // A web page and an unknown name have no bundle; neither has a path.
        assert!(app_bundles("github").is_empty());
        assert!(app_bundles("emacs").is_empty());
        assert!(app_bundles("/Applications/Evil.app").is_empty());
    }

    /// Finder ships with every macOS, so its icon is a fixture we can rely on.
    #[cfg(target_os = "macos")]
    #[test]
    fn icns_path_finds_the_bundles_icon() {
        let finder = Path::new(app_bundles("system")[0]);
        let icns = icns_path(finder).expect("Finder has an icon");
        assert!(icns.ends_with("Contents/Resources/Finder.icns"), "{}", icns.display());
    }
}
