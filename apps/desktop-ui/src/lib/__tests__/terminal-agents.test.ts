import { AGENT_CLIS, agentName, launchAgents, resumeCommand } from "@/lib/terminal/agents"

describe("terminal agents", () => {
  it("names known agents and falls back to the id", () => {
    expect(agentName("codex")).toBe("Codex")
    expect(agentName("newagent")).toBe("newagent")
  })
  it("resumeCommand: exact claude session, else continue; codex last; others none", () => {
    expect(resumeCommand({ agent: "claude", session: "0f8c2a9e-1b2c" })).toBe("claude --resume 0f8c2a9e-1b2c")
    expect(resumeCommand({ agent: "claude", session: "x; rm -rf ~" })).toBe("claude --continue")
    expect(resumeCommand({ agent: "claude" })).toBe("claude --continue")
    expect(resumeCommand({ agent: "codex" })).toBe("codex resume --last")
    expect(resumeCommand({ agent: "gemini" })).toBeNull()
  })
})

describe("launchAgents", () => {
  it("offers the static four until the probe answers", () => {
    expect(launchAgents(null).map((a) => a.cmd)).toEqual(["claude", "codex", "gemini", "opencode"])
  })

  it("offers only installed CLIs, in the known order, ignoring anything else", () => {
    expect(launchAgents(["droid", "claude", "some-other-binary"]).map((a) => a.cmd)).toEqual(["claude", "droid"])
    expect(launchAgents([])).toEqual([])
  })

  it("every candidate has a display name and a plain command name", () => {
    for (const { cmd, id } of AGENT_CLIS) {
      expect(cmd).toMatch(/^[a-z0-9_-]{1,32}$/) // what Rust's probe accepts
      expect(agentName(id)).toBeTruthy()
    }
  })
})
