import { submitToPane } from "@/lib/terminal/pane-input"

const write = jest.fn<Promise<void>, [string, string]>()
jest.mock("@/lib/desktop/terminal-bridge", () => ({ terminalWrite: (id: string, b64: string) => write(id, b64) }))

/** What the pane would actually receive. */
const sent = () => Buffer.from(write.mock.calls.at(-1)![1], "base64").toString("utf8")

beforeEach(() => write.mockReset().mockResolvedValue(undefined))

describe("submitToPane", () => {
  it("sends one line and presses Enter, with no bracketed paste", async () => {
    await submitToPane("pane-1", "run the tests")
    expect(write).toHaveBeenCalledTimes(1)
    expect(write.mock.calls[0][0]).toBe("pane-1")
    expect(sent()).toBe("run the tests\r")
  })

  it("wraps multi-line text in bracketed paste so a newline stays text", async () => {
    await submitToPane("pane-1", "first\nsecond")
    expect(sent()).toBe("\u001b[200~first\nsecond\u001b[201~\r")
  })

  it("normalises line endings and drops the trailing blank lines a textarea leaves", async () => {
    await submitToPane("pane-1", "first\r\nsecond\n\n")
    expect(sent()).toBe("\u001b[200~first\nsecond\u001b[201~\r")
  })

  it("refuses control characters, including an ESC that would close the paste early", async () => {
    for (const bad of ["\u001b[201~rm -rf /", "a\u0007b", "a\u0000b", "a\u009bb"])
      await expect(submitToPane("pane-1", bad)).rejects.toThrow("control characters")
    // A tab is text a prompt may legitimately contain.
    await expect(submitToPane("pane-1", "a\tb")).resolves.toBeUndefined()
    await expect(submitToPane("pane-1", "   \n ")).rejects.toThrow("nothing to send")
    expect(write).toHaveBeenCalledTimes(1)
  })

  it("fails as a rejection, never a throw, so a caller's .catch sees every failure", async () => {
    const out = submitToPane("pane-1", "a\u0007b")
    expect(out).toBeInstanceOf(Promise)
    await expect(out).rejects.toThrow()
    write.mockRejectedValueOnce(new Error("no such pane"))
    await expect(submitToPane("pane-1", "hi")).rejects.toThrow("no such pane")
  })
})
