import {
    buildQueryString,
    composeUrlWithParams,
    parseQueryString,
    sameComposedUrl,
    splitUrlQuery,
    tabNameFromUrl,
} from "../url-query"
import type { KeyValueItem } from "@/components/api-client/types"

const row = (id: string, key: string, value: string, active = true): KeyValueItem => ({ id, key, value, active })
let n = 0
const newId = () => `new-${++n}`

beforeEach(() => { n = 0 })

describe("parseQueryString", () => {
    it("splits pairs and decodes them", () => {
        expect(parseQueryString("x=1&q=a%20b&flag&plus=a+b")).toEqual([
            { key: "x", value: "1" },
            { key: "q", value: "a b" },
            { key: "flag", value: "" },
            { key: "plus", value: "a b" },
        ])
    })
    it("keeps text that is not valid percent-encoding", () => {
        expect(parseQueryString("bad=%E0%A4")).toEqual([{ key: "bad", value: "%E0%A4" }])
    })
    it("keeps {{variables}} as typed", () => {
        expect(parseQueryString("token={{apiKey}}")).toEqual([{ key: "token", value: "{{apiKey}}" }])
    })
})

describe("splitUrlQuery", () => {
    it("moves a typed query into new param rows", () => {
        const out = splitUrlQuery("https://api.test/todos?x=1&y=2", [], newId)
        expect(out.url).toBe("https://api.test/todos")
        expect(out.params).toEqual([row("new-1", "x", "1"), row("new-2", "y", "2")])
    })
    it("reuses active rows in order and keeps disabled rows in place", () => {
        const params = [row("a", "x", "1"), row("off", "debug", "true", false), row("b", "y", "2")]
        const out = splitUrlQuery("https://api.test?x=5&y=2&z=3", params, newId)
        expect(out.params).toEqual([
            row("a", "x", "5"),
            row("off", "debug", "true", false),
            params[2],
            row("new-1", "z", "3"),
        ])
    })
    it("drops active rows removed from the URL", () => {
        const params = [row("a", "x", "1"), row("b", "y", "2")]
        expect(splitUrlQuery("https://api.test?x=1", params, newId).params).toEqual([params[0]])
    })
    it("returns the same params array when nothing changed", () => {
        const params = [row("a", "x", "1")]
        expect(splitUrlQuery("https://api.test?x=1", params, newId).params).toBe(params)
    })
    it("keeps a blank row being filled in the table", () => {
        const params = [row("a", "x", "1"), row("blank", "", "")]
        expect(splitUrlQuery("https://api.test?x=1", params, newId).params).toBe(params)
    })
    it("keeps the hash on the stored URL", () => {
        expect(splitUrlQuery("https://api.test/p?x=1#top", [], newId).url).toBe("https://api.test/p#top")
    })
})

describe("composeUrlWithParams", () => {
    it("shows only active params with a key", () => {
        const params = [row("a", "x", "1"), row("b", "y", "2", false), row("c", "", "z"), row("d", "flag", "")]
        expect(composeUrlWithParams("https://api.test/p", params)).toBe("https://api.test/p?x=1&flag")
    })
    it("puts the query before the hash and after an existing query", () => {
        expect(composeUrlWithParams("https://api.test/p?a=1#top", [row("x", "x", "1")])).toBe("https://api.test/p?a=1&x=1#top")
    })
    it("escapes characters that would split the query", () => {
        expect(buildQueryString([row("a", "q", "a&b#c=d")])).toBe("q=a%26b%23c=d")
    })
    it("round-trips through splitUrlQuery", () => {
        const params = [row("a", "q", "a&b c"), row("b", "k=v", "100%")]
        const shown = composeUrlWithParams("https://api.test/p", params)
        const back = splitUrlQuery(shown, params, newId)
        expect(back.url).toBe("https://api.test/p")
        expect(back.params).toBe(params)
    })
})

describe("sameComposedUrl", () => {
    it("treats a trailing = and an encoded space as the same URL", () => {
        expect(sameComposedUrl("https://a.test?x=", "https://a.test?x")).toBe(true)
        expect(sameComposedUrl("https://a.test?q=a+b", "https://a.test?q=a b")).toBe(true)
    })
    it("sees a different param or host", () => {
        expect(sameComposedUrl("https://a.test?x=1", "https://a.test?x=2")).toBe(false)
        expect(sameComposedUrl("https://a.test?x=1", "https://b.test?x=1")).toBe(false)
    })
})

describe("tabNameFromUrl", () => {
    it("uses the path, else the host", () => {
        expect(tabNameFromUrl("https://jsonplaceholder.typicode.com/todos/1?x=1")).toBe("/todos/1")
        expect(tabNameFromUrl("https://api.test/")).toBe("api.test")
        expect(tabNameFromUrl("{{baseUrl}}/users")).toBe("/users")
        expect(tabNameFromUrl("localhost:3000")).toBe("localhost:3000")
        expect(tabNameFromUrl("  ")).toBe("")
    })
})
