import { shellPane } from "@/lib/terminal/shell-pane"

describe("shellPane", () => {
  const agents = { a: "claude" }
  it("keeps a focused shell, skips a focused agent, and finds none in an agent-only tab", () => {
    expect(shellPane(["a", "b", "c"], "c", agents)).toBe("c")
    expect(shellPane(["a", "b"], "a", agents)).toBe("b")
    expect(shellPane(["a", "b"], "elsewhere", agents)).toBe("b")
    expect(shellPane(["a"], "a", agents)).toBeNull()
  })
})
