/**
 * No @testing-library here (see response-panel.large-body.test.tsx), so the
 * view is rendered to static markup in the node environment. use-intl ships
 * ESM only, so a small translator over en.json stands in for it.
 */
import * as fs from "fs"
import * as path from "path"
import { renderToStaticMarkup } from "react-dom/server"
import { RequestFailureView } from "../request-failure-view"
import { REQUEST_FAILURE_KINDS, requestFailure } from "@/lib/api-client/request-failure"

const MESSAGES_DIR = path.join(__dirname, "../../../../messages")
const en = JSON.parse(fs.readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"))

jest.mock("@/hooks/use-copy-to-clipboard", () => ({ useCopyToClipboard: () => ({ copyToClipboard: jest.fn() }) }))
jest.mock("use-intl", () => ({
    useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) => {
        const text = `${namespace}.${key}`.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en)
        if (typeof text !== "string") throw new Error(`missing message ${namespace}.${key}`)
        return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name]))
    },
}))

function render(response: Parameters<typeof requestFailure>[0]) {
    const failure = requestFailure(response)
    if (!failure) throw new Error("expected a failure")
    return renderToStaticMarkup(<RequestFailureView failure={failure} />)
}

describe("RequestFailureView", () => {
    it("names the failure kind, shows the engine message and elapsed time", () => {
        const html = render({ status: 0, error: "tcp connect error: Connection refused (os error 61)", errorKind: "refused", time: 4 })
        expect(html).toContain("Connection refused")
        expect(html).toContain("tcp connect error: Connection refused (os error 61)")
        expect(html).toContain("Failed after 4 ms")
        expect(html).toContain("No response")
        expect(html).not.toContain("0.00 KB")
    })

    it("omits the time chip when the time is unknown", () => {
        expect(render({ status: 0, error: "x", errorKind: "dns", time: 0 })).not.toContain("Failed after")
    })

    it.each(REQUEST_FAILURE_KINDS)("renders an English title and hint for %s", (kind) => {
        const html = render({ status: 0, error: "boom", errorKind: kind })
        expect(html).toContain(en.ApiClient.responsePanel.failure.kinds[kind].title.replace(/'/g, "&#x27;"))
    })
})

describe("failure strings in every locale", () => {
    const locales = fs.readdirSync(MESSAGES_DIR).filter((f) => f.endsWith(".json"))
    it.each(locales)("%s has every key", (file) => {
        const block = JSON.parse(fs.readFileSync(path.join(MESSAGES_DIR, file), "utf8")).ApiClient.responsePanel.failure
        for (const key of ["noResponse", "failedAfter", "details", "copyError"]) expect(block[key]).toBeTruthy()
        expect(block.failedAfter).toContain("{ms}")
        for (const kind of REQUEST_FAILURE_KINDS) {
            expect(block.kinds[kind]?.title).toBeTruthy()
            expect(block.kinds[kind]?.hint).toBeTruthy()
        }
    })
})
