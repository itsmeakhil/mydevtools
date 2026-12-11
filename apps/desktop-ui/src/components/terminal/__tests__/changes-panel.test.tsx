/**
 * The Workspaces changes panel, rendered to static markup.
 *
 * Scope: that it mounts and draws its chrome before any git read resolves.
 * There is no DOM and no jsdom in this suite, so effects never run — the polled
 * data cannot be asserted here. The tree, status letters and line counts the
 * rows are built from are covered in lib/__tests__/terminal-changes-tree.test.ts;
 * the git reads themselves in apps/desktop/src-tauri/src/terminal/git.rs.
 */
import { renderToStaticMarkup } from "react-dom/server"
import type { TerminalProject } from "@/store/terminal-store"
import { leaf } from "@/lib/terminal/layout"

jest.mock("use-intl", () => ({
  useLocale: () => "en",
  useTranslations: (ns: string) => (key: string, v?: Record<string, unknown>) =>
    v ? `${ns}.${key}(${Object.values(v).join(",")})` : `${ns}.${key}`,
}))
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }))

// Server rendering reads zustand's initial state, so feed the selector directly.
jest.mock("@/store/terminal-store", () => ({
  useTerminalStore: Object.assign(
    (sel: (s: unknown) => unknown) => sel({ prefs: { editor: "vscode" }, focusedTerminalId: "a", agents: {} }),
    { getState: () => ({ openFile: jest.fn() }) },
  ),
}))

// No Tauri in jest: every read stays pending.
jest.mock("@/lib/desktop/terminal-bridge", () => ({
  terminalGitChanges: () => new Promise(() => {}),
  terminalGitCommits: () => new Promise(() => {}),
  terminalGitBranches: () => new Promise(() => {}),
  terminalListDir: () => new Promise(() => {}),
  terminalCreateEntry: jest.fn(),
  terminalGitStage: jest.fn(),
  terminalGitUnstage: jest.fn(),
  terminalGitDiscard: jest.fn(),
  terminalGitCommit: jest.fn(),
  terminalOpenPath: jest.fn(),
  terminalWrite: jest.fn(),
}))

import { ChangesPanel } from "@/components/terminal/changes-panel"

const project: TerminalProject = {
  id: "p", path: "/repo", name: "repo", collapsed: false, activeTabId: "t",
  tabs: [{ id: "t", name: "T", terminalNames: {}, layout: leaf("a") }],
}

const PR = {
  number: 187, title: "Files panel", state: "OPEN", mergeable: "MERGEABLE",
  url: "https://example.test/pull/187", base: "main", head: "feat/files",
  checks: { passed: 2, failed: 0, pending: 1 },
}

const render = (pr: typeof PR | null = null) =>
  renderToStaticMarkup(<ChangesPanel project={project} visible pr={pr} onClose={() => {}} />)

describe("ChangesPanel", () => {
  it("mounts on the Files tab with all three tabs and the file toolbar", () => {
    const html = render()
    expect(html).toContain("Workspaces.filesTab")
    expect(html).toContain("Workspaces.changesTab")
    expect(html).toContain("Workspaces.commitsTab")
    expect(html).toContain('aria-label="Workspaces.newFile"')
    expect(html).toContain('aria-label="Workspaces.newFolder"')
    expect(html).toContain('aria-label="Workspaces.hideHidden"')
    expect(html).toContain('aria-label="Workspaces.sortBy"')
  })

  it("labels the panel and its controls", () => {
    const html = render()
    expect(html).toContain('aria-label="Workspaces.changesPanel"')
    expect(html).toContain('aria-label="Workspaces.refresh"')
    expect(html).toContain('aria-label="Workspaces.hideChanges"')
  })

  it("shows the PR tab only when the workspace has a pull request", () => {
    expect(render()).not.toContain("Workspaces.prTab")
    const html = render(PR)
    expect(html).toContain("Workspaces.prTab")
    expect(html).toContain("#187")
  })
})
