import { buildContinueItems } from "@/lib/dashboard-continue"

describe("buildContinueItems", () => {
  it("mixes sources newest first, hides secrets in URLs and skips done tasks", () => {
    const items = buildContinueItems({
      requests: [{ id: "r", method: "GET", url: "https://u:p@api.test/x?token=s", timestamp: 3000 }],
      notes: [{ id: "n", title: "Plan", updatedAt: new Date(5000).toISOString() }],
      tasks: [
        { id: "done", text: "Old", status: "completed", createdAt: new Date(9000).toISOString() },
        { id: "t", text: "Ship", status: "ongoing", createdAt: new Date(1000).toISOString() },
      ],
      connections: [{ id: "c", name: "Local Mongo" }],
    })
    expect(items.map((i) => i.id)).toEqual(["n", "r", "t", "c"])
    expect(items[1].label).toBe("GET https://api.test/x")
  })

  it("caps each kind so one source cannot fill the list", () => {
    const requests = Array.from({ length: 9 }, (_, i) => ({ id: `${i}`, method: "GET", url: "u", timestamp: i }))
    expect(buildContinueItems({ requests })).toHaveLength(3)
  })
})
