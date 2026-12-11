import {
  activeMention,
  blockMention,
  fileMention,
  OUTPUT_LINES,
  pathParts,
  replaceMention,
  requestMention,
  tableMention,
} from "@/lib/terminal/mentions"

describe("activeMention", () => {
  it("finds the token the caret is in", () => {
    expect(activeMention("look at @src/li", 15)).toEqual({ query: "src/li", start: 8, end: 15 })
    // Bare @ at the start: the picker opens with everything.
    expect(activeMention("@", 1)).toEqual({ query: "", start: 0, end: 1 })
    expect(activeMention("(@app", 5)).toEqual({ query: "app", start: 1, end: 5 })
  })

  it("is not a mention mid-word, past a space, or before the caret", () => {
    expect(activeMention("mail me@example.com", 19)).toBeNull()
    expect(activeMention("@src/a and then", 15)).toBeNull()
    expect(activeMention("no mention here", 8)).toBeNull()
    // The caret sits before the @, so the user is editing something earlier.
    expect(activeMention("fix @src/a.ts", 3)).toBeNull()
  })
})

describe("pathParts", () => {
  it("splits at the last slash so one folder is listed at a time", () => {
    expect(pathParts("")).toEqual({ dir: "", prefix: "" })
    expect(pathParts("src")).toEqual({ dir: "", prefix: "src" })
    expect(pathParts("src/")).toEqual({ dir: "src/", prefix: "" })
    expect(pathParts("src/lib/ut")).toEqual({ dir: "src/lib/", prefix: "ut" })
  })
})

describe("replaceMention", () => {
  it("puts the text in place of the token and leaves the caret after it", () => {
    const m = activeMention("fix @src/a", 10)!
    expect(replaceMention("fix @src/a", m, "src/app.ts")).toEqual({ text: "fix src/app.ts", caret: 14 })
    // What follows the caret is untouched.
    const keep = activeMention("fix @src/a please", 10)!
    expect(replaceMention("fix @src/a please", keep, "src/app.ts").text).toBe("fix src/app.ts please")
  })
})

describe("what each mention inserts", () => {
  it("inserts a file as its relative path", () => {
    expect(fileMention("src/app.ts")).toBe("src/app.ts")
  })

  it("fences a failed command with its exit code and the tail of its output", () => {
    const out = Array.from({ length: OUTPUT_LINES + 10 }, (_, i) => `line ${i}`).join("\n")
    const text = blockMention({ command: "pnpm test", exit: 1, output: out })
    expect(text).toContain("$ pnpm test   # exit 1")
    expect(text.startsWith("\n```\n") && text.endsWith("```\n")).toBe(true)
    // Only the last 40 lines, so a long build log cannot fill a context.
    expect(text).toContain("line 49")
    expect(text).not.toContain("line 9\n")
    expect(blockMention({ command: "ls" })).toBe("\n```\n$ ls\n```\n")
  })

  it("names a saved request and says how to send it", () => {
    expect(requestMention({ name: "Get user", method: "get", url: "{{base}}/users/1" })).toBe(
      'the saved request "Get user" (GET {{base}}/users/1, run it with api_run)',
    )
  })

  it("names a table with its columns when it has them", () => {
    expect(tableMention({ connection: "prod", table: "users", columns: ["id", "email"] })).toBe("prod.users (id, email)")
    expect(tableMention({ connection: "prod", table: "users", columns: [] })).toBe("prod.users")
  })
})
