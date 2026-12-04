import { promptTitle, toolLabel } from "@/lib/terminal/agent-facts"

describe("promptTitle", () => {
  it("takes the first line and collapses whitespace", () => {
    expect(promptTitle("  fix   the login bug\n\nand add a test  ")).toBe("fix the login bug and add a test")
  })

  it("cuts on a word boundary", () => {
    const title = promptTitle("rename every occurrence of the workspace concept to layout across the app", 48)
    expect(title).toBe("rename every occurrence of the workspace…")
    expect(title.length).toBeLessThanOrEqual(48)
  })

  it("cuts mid-word rather than returning almost nothing", () => {
    expect(promptTitle("a supercalifragilisticexpialidocious word", 20)).toBe("a supercalifragilis…")
    expect(promptTitle("supercalifragilisticexpialidocious", 20)).toBe("supercalifragilisti…")
  })

  it("drops a leading slash command but keeps one used alone", () => {
    expect(promptTitle("/review the auth middleware")).toBe("the auth middleware")
    expect(promptTitle("/compact")).toBe("/compact")
    expect(promptTitle("/plan:start   ship the runner")).toBe("ship the runner")
  })
})

describe("toolLabel", () => {
  it("joins the tool and its detail", () => {
    expect(toolLabel({ name: "Bash", detail: "npm test" })).toBe("Bash: npm test")
    expect(toolLabel({ name: "TodoWrite" })).toBe("TodoWrite")
    expect(toolLabel({ name: "Edit", detail: "  \n " })).toBe("Edit")
    expect(toolLabel(undefined)).toBeUndefined()
  })

  it("clips a long detail", () => {
    const label = toolLabel({ name: "Bash", detail: "x".repeat(200) }, 20)
    expect(label).toHaveLength(20)
    expect(label?.endsWith("…")).toBe(true)
  })
})
