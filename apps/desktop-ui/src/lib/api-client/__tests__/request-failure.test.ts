import { requestFailure } from "../request-failure"

describe("requestFailure", () => {
    it("returns null for any real HTTP response, including errors", () => {
        expect(requestFailure(null)).toBeNull()
        expect(requestFailure({ status: 200, time: 12 })).toBeNull()
        expect(requestFailure({ status: 503, error: undefined, time: 40 })).toBeNull()
        // A 403 policy refusal still carries a status: it is a response, not a failure.
        expect(requestFailure({ status: 403, error: "Blocked target: 169.254.169.254" })).toBeNull()
    })

    it("needs an error message to call status 0 a failure", () => {
        expect(requestFailure({ status: 0 })).toBeNull()
    })

    it("keeps the engine's kind, message and elapsed time", () => {
        expect(requestFailure({
            status: 0,
            error: "error sending request: tcp connect error: Connection refused (os error 61)",
            errorKind: "refused",
            time: 3,
        })).toEqual({
            kind: "refused",
            message: "error sending request: tcp connect error: Connection refused (os error 61)",
            elapsedMs: 3,
        })
        expect(requestFailure({ status: 0, error: "operation timed out", errorKind: "timeout", time: 30001 }))
            .toMatchObject({ kind: "timeout", elapsedMs: 30001 })
    })

    it("treats zero time as unknown, not 0ms", () => {
        expect(requestFailure({ status: 0, error: "x", errorKind: "dns", time: 0 })?.elapsedMs).toBeNull()
    })

    it("falls back to other for missing or unknown kinds (old cache, script errors)", () => {
        expect(requestFailure({ status: 0, error: "boom" })?.kind).toBe("other")
        expect(requestFailure({ status: 0, error: "boom", errorKind: "quantum" })?.kind).toBe("other")
    })
})
