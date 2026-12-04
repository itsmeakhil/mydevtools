import { askAboutDiff, askAboutQuery, askAboutResponse, QUOTE_MAX } from "@/lib/terminal/ask-agent"
import { responsePrompt } from "@/lib/api-client/ask-agent-response"

const mockResolve = jest.fn()
jest.mock("@/lib/secret-variables", () => ({
  ...jest.requireActual("@/lib/secret-variables"),
  resolveSecretVariables: (...a: unknown[]) => mockResolve(...a),
}))

describe("askAboutQuery", () => {
  it("quotes the statement and the error it failed with", () => {
    const text = askAboutQuery({ connection: "prod", sql: "select 1", error: "syntax error at or near" })
    expect(text).toContain("On prod:")
    expect(text).toContain("```sql\nselect 1\n```")
    expect(text).toContain("syntax error at or near")
  })

  it("quotes the first rows when it worked, and the error wins when both are present", () => {
    const rows = Array.from({ length: 50 }, (_, i) => [i, `name ${i}`])
    const ok = askAboutQuery({ connection: "prod", sql: "select * from users", columns: ["id", "name"], rows })
    expect(ok).toContain("It returned 50 rows:")
    expect(ok).toContain("id | name")
    expect(ok).toContain("9 | name 9")
    // Ten rows, not fifty.
    expect(ok).not.toContain("name 10")

    const bad = askAboutQuery({ connection: "prod", sql: "x", error: "boom", columns: ["id"], rows: [[1]] })
    expect(bad).toContain("boom")
    expect(bad).not.toContain("It returned")
  })

  it("clips a statement too long to put in a prompt", () => {
    const text = askAboutQuery({ connection: "p", sql: "s".repeat(QUOTE_MAX + 100) })
    expect(text).toContain("…")
    expect(text.length).toBeLessThan(QUOTE_MAX + 200)
  })

  it("says nothing beyond the statement when there is no result yet", () => {
    expect(askAboutQuery({ connection: "p", sql: "select 1" })).toBe("On p:\n```sql\nselect 1\n```\n\n")
  })
})

describe("askAboutResponse", () => {
  it("gives the request line, the status and the body", () => {
    const text = askAboutResponse({
      name: "Get user", method: "get", url: "https://x/y", status: 500, statusText: "Server Error", body: '{"e":1}',
    })
    expect(text).toContain('The saved request "Get user" answered:')
    expect(text).toContain("GET https://x/y → 500 Server Error")
    expect(text).toContain('{"e":1}')
  })

  it("leaves the body out when there is none", () => {
    const text = askAboutResponse({ name: "Ping", method: "GET", url: "/p", status: 204, body: "  " })
    expect(text).toContain("GET /p → 204")
    expect(text.match(/```/g)).toHaveLength(2)
  })
})

describe("askAboutDiff", () => {
  it("names the file, and quotes a hunk when it has one", () => {
    expect(askAboutDiff({ path: "src/app.ts" })).toBe("In src/app.ts:\n\n")
    expect(askAboutDiff({ path: "a.ts", hunk: "-old\n+new" })).toContain("```diff\n-old\n+new\n```")
  })
})

describe("responsePrompt", () => {
  const req = (texts: string[]) => ({ name: "R", method: "POST", url: "https://x/y", texts })
  const res = { status: 200, statusText: "OK", body: 'token sk_live_abc123' }

  beforeEach(() => mockResolve.mockReset())

  it("masks the secrets this request uses out of the body", async () => {
    mockResolve.mockResolvedValue({ "vault.stripe": "sk_live_abc123" })
    const text = await responsePrompt(req(["https://x/{{vault.stripe}}"]), res, {} as CryptoKey)
    expect(text).toContain("‹vault.stripe›")
    expect(text).not.toContain("sk_live_abc123")
  })

  it("drops the body rather than quoting it unmasked when the secrets will not resolve", async () => {
    mockResolve.mockRejectedValue(new Error("the vault is locked"))
    const text = await responsePrompt(req(["{{vault.stripe}}"]), res, null)
    expect(text).not.toContain("sk_live_abc123")
    expect(text).toContain("POST https://x/y → 200 OK")
  })

  it("does not reach for the vault for a request that uses no secret", async () => {
    const text = await responsePrompt(req(["https://x/y"]), res, null)
    expect(mockResolve).not.toHaveBeenCalled()
    expect(text).toContain("sk_live_abc123")
  })
})
