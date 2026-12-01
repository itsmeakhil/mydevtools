import fs from "node:fs"
import path from "node:path"

/**
 * Monaco ships inside the bundle; nothing is fetched at runtime.
 *
 * It used to load from `cdn.jsdelivr.net` — @monaco-editor/loader's default —
 * which the desktop CSP had to allow by exact package path. That broke the
 * app's central promise twice over: the editor needed the network to open at
 * all, and the policy trusted a third-party host inside a window that holds
 * decrypted vault contents. `src/lib/monaco-setup.ts` hands the loader a
 * locally imported `monaco` instead, so both the remote fetch and the CSP
 * exception are gone. These assertions keep them gone.
 */
const SRC = path.join(__dirname, "..")
const CSP_RS = path.join(__dirname, "../../../desktop/src-tauri/src/csp.rs")

function walk(dir: string): string[] {
    const out: string[] = []
    for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry)
        if (fs.statSync(full).isDirectory()) out.push(...walk(full))
        else if (/\.(tsx?|css)$/.test(entry)) out.push(full)
    }
    return out
}

test("the desktop CSP trusts no remote script host", () => {
    const csp = fs.readFileSync(CSP_RS, "utf8")
    const policy = csp.match(/pub const CSP: &str = "([\s\S]*?)";/)?.[1]
    expect(policy).toBeTruthy()
    expect(policy).not.toContain("jsdelivr")
    expect(policy).not.toMatch(/https:\/\//)
    // Still restricts loading, rather than having been emptied out.
    expect(policy).toContain("script-src 'self'")
    expect(policy).toContain("object-src 'none'")
})

/** Comments may discuss the CDN; only code that reaches it is a failure. */
function stripComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "")
}

test("no source file points at the Monaco CDN", () => {
    const offenders = walk(SRC)
        .filter((f) => !f.endsWith("webview-csp.test.ts"))
        .filter((f) => /cdn\.jsdelivr\.net/.test(stripComments(fs.readFileSync(f, "utf8"))))
        .map((f) => path.relative(SRC, f))
    expect(offenders).toEqual([])
})

test("monaco-editor is pinned to the version the CDN used to serve", () => {
    // Bundling must not silently change the editor users already run. 0.55.1
    // is what @monaco-editor/loader fetched from jsdelivr.
    const pkg = JSON.parse(
        fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8"),
    )
    expect(pkg.dependencies["monaco-editor"]).toBe("0.55.1")
})

test("every Monaco entry point initializes the local loader", () => {
    // Without this import the loader falls back to its CDN default, which the
    // CSP now blocks — the editor would hang on "Loading editor...".
    const entries = [
        "components/lazy/LazyMonaco.tsx",
        "components/ui/code-editor.tsx",
        "components/snippet-manager/snippet-monaco.tsx",
        "components/terminal/file-tab.tsx",
    ]
    for (const rel of entries) {
        const text = fs.readFileSync(path.join(SRC, rel), "utf8")
        expect(text).toMatch(/@\/lib\/monaco-setup/)
    }
})
