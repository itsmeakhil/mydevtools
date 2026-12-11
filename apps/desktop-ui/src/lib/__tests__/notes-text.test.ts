import { escapeHtml, parseMarkdownFile, wikiLinkAt } from "@/lib/notes/text"

describe("notes text helpers", () => {
  it("finds the wiki link under the caret only", () => {
    const text = "see [[Release plan]] and more"
    expect(wikiLinkAt(text, 8)).toBe("Release plan")
    expect(wikiLinkAt(text, 24)).toBeNull()
  })

  it("takes an imported title from the heading, else the file name", () => {
    expect(parseMarkdownFile("a.md", "# Plan\n\nbody")).toEqual({ title: "Plan", content: "body" })
    expect(parseMarkdownFile("ideas.md", "## Sub\nbody")).toEqual({ title: "ideas", content: "## Sub\nbody" })
  })

  it("escapes a title for HTML export", () => {
    expect(escapeHtml(`<img src=x onerror="a">&`)).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;&amp;")
  })
})
