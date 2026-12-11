import { promptQuestion, promptTitle, promptView, toolLabel } from "@/lib/terminal/agent-facts"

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

describe("promptQuestion", () => {
  const bash = [
    "╭──────────────────────────╮",
    "│ Bash command            │",
    "│                         │",
    "│   rm -rf build          │",
    "│ Remove the build output │",
    "│                         │",
    "│ Do you want to proceed? │",
    "│ ❯ 1. Yes                │",
    "│   2. No                 │",
    "╰──────────────────────────╯",
  ].join("\n")

  it("picks the question, not the options or the box", () => {
    expect(promptQuestion(bash)).toBe("Do you want to proceed?")
  })

  it("falls back to the last line when every line looks like an option", () => {
    expect(promptQuestion("1. Yes\n2. No")).toBe("2. No")
    expect(promptQuestion("")).toBeUndefined()
    expect(promptQuestion("   \n│ │ \n")).toBeUndefined()
  })

  it("clips a long question", () => {
    const q = promptQuestion(`x${"y".repeat(200)}`, 20)
    expect(q).toHaveLength(20)
    expect(q?.endsWith("…")).toBe(true)
  })
})

describe("promptView", () => {
  const prompt = { agent: "claude", rule: "bash_permission_prompt", answers: ["no", "yes"], tail: "Do you want to proceed?\n1. Yes" }

  it("prefers the hook's tool over the screen, and passes the answers through", () => {
    expect(promptView(prompt, { name: "Bash", detail: "npm test" })).toEqual({
      detail: "Bash: npm test",
      answers: ["no", "yes"],
      rule: "bash_permission_prompt",
    })
    expect(promptView(prompt).detail).toBe("Do you want to proceed?")
  })

  it("offers nothing when the pane is not blocked on a readable prompt", () => {
    expect(promptView(null)).toEqual({ detail: undefined, answers: [], rule: undefined })
    // A prompt with no verified keys still shows what it asks, with no buttons.
    expect(promptView({ ...prompt, rule: "weak_blocker", answers: [] })).toEqual({
      detail: "Do you want to proceed?",
      answers: [],
      rule: "weak_blocker",
    })
  })
})
