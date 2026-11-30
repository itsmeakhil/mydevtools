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
  useTerminalStore: (sel: (s: unknown) => unknown) =>
    sel({ prefs: { editor: "vscode" }, focusedTerminalId: "a" }),
}))

// No Tauri in jest: every read stays pending.
jest.mock("@/lib/desktop/terminal-bridge", () => ({
  terminalGitChanges: () => new Promise(() => {}),
  terminalGitCommits: () => new Promise(() => {}),
  terminalGitBranches: () => new Promise(() => {}),
  terminalOpenPath: jest.fn(),
  terminalWrite: jest.fn(),
}))

import { ChangesPanel } from "@/components/terminal/changes-panel"

const project: TerminalProject = {
  id: "p", path: "/repo", name: "repo", collapsed: false, activeTabId: "t",
  tabs: [{ id: "t", name: "T", terminalNames: {}, layout: leaf("a") }],
}

const render = () =>
  renderToStaticMarkup(<ChangesPanel project={project} visible onClose={() => {}} />)

describe("ChangesPanel", () => {
  it("mounts with both tabs and the empty state before any git read resolves", () => {
    const html = render()
    expect(html).toContain("Workspaces.changesTab")
    expect(html).toContain("Workspaces.commitsTab")
    expect(html).toContain("Workspaces.noChanges")
  })

  it("labels the panel and its controls", () => {
    const html = render()
    expect(html).toContain('aria-label="Workspaces.changesPanel"')
    expect(html).toContain('aria-label="Workspaces.refresh"')
    expect(html).toContain('aria-label="Workspaces.hideChanges"')
    expect(html).toContain('aria-label="Workspaces.expandAll"')
  })

  it("falls back to the project name until git reports a branch", () => {
    expect(render()).toContain("repo")
  })
})
