import { composeUrl, mergeParams, splitUrl } from "../url-params"

const p = (key: string, value: string, active = true, id = key) => ({ id, key, value, active })

describe("splitUrl", () => {
    it("separates the query and decodes it", () => {
        expect(splitUrl("https://a.dev/x?q=a+b&n=%2B1&flag")).toEqual({
            base: "https://a.dev/x",
            pairs: [{ key: "q", value: "a b" }, { key: "n", value: "+1" }, { key: "flag", value: "" }],
        })
    })

    it("keeps variables and the fragment", () => {
        expect(splitUrl("{{base}}/u?id={{id}}#top")).toEqual({
            base: "{{base}}/u#top",
            pairs: [{ key: "id", value: "{{id}}" }],
        })
    })

    it("tolerates half-typed and malformed queries", () => {
        expect(splitUrl("https://a.dev/?")).toEqual({ base: "https://a.dev/", pairs: [] })
        expect(splitUrl("https://a.dev/?x=%E0")).toEqual({ base: "https://a.dev/", pairs: [{ key: "x", value: "%E0" }] })
    })
})

describe("composeUrl", () => {
    it("shows active keyed params only", () => {
        expect(composeUrl("https://a.dev/x", [p("a", "1"), p("b", "2", false), p("", "x")])).toBe("https://a.dev/x?a=1")
    })

    it("joins onto an existing query and keeps the fragment last", () => {
        expect(composeUrl("https://a.dev/x?old=1#f", [p("a", "1")])).toBe("https://a.dev/x?old=1&a=1#f")
    })

    it("round-trips characters that would change meaning", () => {
        const params = [p("k=1", "a&b+c#d 100%")]
        const shown = composeUrl("https://a.dev", params)
        expect(splitUrl(shown).pairs).toEqual([{ key: "k=1", value: "a&b+c#d 100%" }])
    })
})

describe("mergeParams", () => {
    it("replaces active params, reuses their ids and keeps disabled ones", () => {
        let n = 0
        const merged = mergeParams(
            [p("a", "1", true, "id-a"), p("off", "x", false, "id-off")],
            [{ key: "a", value: "2" }, { key: "b", value: "3" }],
            () => `new-${n++}`,
        )
        expect(merged).toEqual([
            { id: "id-a", key: "a", value: "2", active: true },
            { id: "new-0", key: "b", value: "3", active: true },
            { id: "id-off", key: "off", value: "x", active: false },
        ])
    })
})
