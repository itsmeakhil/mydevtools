import { ENV_TOOLS } from "@/lib/agent-tools/env"
import { runTool } from "@/lib/agent-tools/tools"

const mockApi = jest.fn()
const mockSets = jest.fn()
let mockKey: CryptoKey | null = {} as CryptoKey

jest.mock("@/lib/backend-api", () => ({ apiRequest: (...a: unknown[]) => mockApi(...a) }))
jest.mock("@/lib/terminal/env-sets", () => ({
  ...jest.requireActual("@/lib/terminal/env-sets"),
  loadEnvSets: (...a: unknown[]) => mockSets(...a),
}))
jest.mock("@/store/master-key-store", () => ({
  useMasterKeyStore: { getState: () => ({ encryptionKey: mockKey }) },
}))

const SECRET = "sk_live_abc123"

beforeEach(() => {
  mockKey = {} as CryptoKey
  mockApi.mockReset().mockResolvedValue([
    { id: "e1", name: "Staging", variables: [{ key: "base", value: "https://staging", enabled: true }] },
  ])
  mockSets.mockReset().mockResolvedValue([
    { project: "Acme", environment: "prod", variables: [{ key: "STRIPE_KEY", value: SECRET }] },
  ])
})

describe("env_list", () => {
  it("gives set and variable names from both stores, and no values", async () => {
    const out = (await ENV_TOOLS.env_list.run()) as {
      environments: { name: string; source: string; variables: string[] }[]
    }
    expect(out.environments).toEqual([
      { name: "Acme · prod", source: "environment-manager", variables: ["STRIPE_KEY"] },
      { name: "Staging", source: "api-client", variables: ["base"] },
    ])
    // The whole point: nothing a value could travel in.
    expect(JSON.stringify(out)).not.toContain(SECRET)
    expect(JSON.stringify(out)).not.toContain("https://staging")
  })

  it("keeps the vault's sets out of the list when it is locked, and says so", async () => {
    mockKey = null
    const out = (await ENV_TOOLS.env_list.run()) as { environments: { source: string }[]; locked?: true }
    expect(out.locked).toBe(true)
    // The API client's environments need no key, so they are still listed.
    expect(out.environments.map((e) => e.source)).toEqual(["api-client"])
  })

  it("answers through the vault gate while locked, with what needs no key", async () => {
    mockKey = null
    const body = { tool: "env_list", group: "api", projectId: "p" }
    const out = (await runTool(ENV_TOOLS, body, () => true)) as { environments: { source: string }[]; locked?: true }
    expect(out.locked).toBe(true)
    expect(out.environments.map((e) => e.source)).toEqual(["api-client"])
  })

  it("drops the vault's set names when the vault locks during the call", async () => {
    mockSets.mockImplementation(async () => {
      mockKey = null
      return [{ project: "Acme", environment: "prod", variables: [{ key: "STRIPE_KEY", value: SECRET }] }]
    })
    const out = (await ENV_TOOLS.env_list.run()) as { environments: { source: string }[]; locked?: true }
    expect(out.locked).toBe(true)
    expect(out.environments.map((e) => e.source)).toEqual(["api-client"])
  })

  it("fails when neither store can be read", async () => {
    mockKey = null
    mockApi.mockRejectedValue(new Error("no workspace"))
    await expect(ENV_TOOLS.env_list.run()).rejects.toThrow("the vault is locked")
  })

  it("leaves out a variable with no name", async () => {
    mockSets.mockResolvedValue([
      { project: "A", environment: "b", variables: [{ key: "", value: "x" }, { key: "OK", value: "y" }] },
    ])
    const out = (await ENV_TOOLS.env_list.run()) as { environments: { variables: string[] }[] }
    expect(out.environments[0].variables).toEqual(["OK"])
  })
})
