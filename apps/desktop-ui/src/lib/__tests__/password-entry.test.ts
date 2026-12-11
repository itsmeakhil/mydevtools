import { applyEdit, encryptedPayload, passwordAge, reusedIds, sortEntries, toFields, HISTORY_LIMIT } from "../password-entry"
import type { PasswordEntry } from "@/store/password-store"

const entry = (over: Partial<PasswordEntry> = {}): PasswordEntry => ({
    id: "a", service: "GitHub", username: "me", password: "old-secret",
    createdAt: 100, updatedAt: 200, ...over,
})

describe("applyEdit", () => {
    it("keeps the password's age when only other fields change", () => {
        const next = applyEdit(entry(), { ...toFields(entry()), notes: "new note" }, 999)
        expect(next.updatedAt).toBe(999)
        expect(next.passwordChangedAt).toBe(200) // pinned to the old updatedAt
        expect(passwordAge(next)).toBe(200)
        expect(next.history).toEqual([])
    })

    it("moves the age and records the old password when the password changes", () => {
        const next = applyEdit(entry(), { ...toFields(entry()), password: "new-secret" }, 999)
        expect(next.passwordChangedAt).toBe(999)
        expect(next.history).toEqual([{ password: "old-secret", replacedAt: 999 }])
    })

    it("caps history and carries fields the form doesn't know", () => {
        let e = entry({ favorite: true })
        for (let i = 0; i < HISTORY_LIMIT + 3; i++) e = applyEdit(e, { ...toFields(e), password: `p${i}` }, 1000 + i)
        expect(e.history).toHaveLength(HISTORY_LIMIT)
        expect(e.history?.[0].password).toBe(`p${HISTORY_LIMIT + 1}`)
        expect(e.favorite).toBe(true)
    })
})

it("encryptedPayload leaves out the row's id and timestamps but keeps the rest", () => {
    const parsed = JSON.parse(encryptedPayload(entry({ favorite: true, history: [] })))
    expect(parsed).not.toHaveProperty("id")
    expect(parsed).not.toHaveProperty("updatedAt")
    expect(parsed).toMatchObject({ service: "GitHub", favorite: true, history: [] })
})

it("reusedIds finds every entry sharing a password", () => {
    const ids = reusedIds([entry({ id: "a" }), entry({ id: "b" }), entry({ id: "c", password: "x" })])
    expect([...ids].sort()).toEqual(["a", "b"])
})

it("sortEntries puts favourites first", () => {
    const list = [entry({ id: "z", service: "Zed" }), entry({ id: "b", service: "Box", favorite: true }), entry({ id: "a", service: "Amp" })]
    expect(sortEntries(list, "name", () => 0).map((e) => e.id)).toEqual(["b", "a", "z"])
})
