import { buildSecretMap } from "../secret-variables"
import { checkApiKeyName, maskSecret, vaultReference } from "../api-key-vault-utils"

describe("maskSecret", () => {
    it("never shows more than a fifth of the value", () => {
        expect(maskSecret("")).toBe("")
        expect(maskSecret("abcdefghij")).toBe("••••••••")
        expect(maskSecret("abcdefghijklmn")).toBe("••••••••klmn")
        const long = "sk_live_0123456789abcdefghij"
        expect(maskSecret(long)).toBe("sk_l••••••••••••ghij")
        for (const v of ["abcdefghijkl", "abcdefghijklmnopqrs", long]) {
            const visible = maskSecret(v).replace(/•/g, "").length
            expect(visible / v.length).toBeLessThanOrEqual(1 / 3)
        }
    })
})

describe("vaultReference", () => {
    it("builds the token that secret-variables resolves", () => {
        const entries = [{ name: "Stripe live", apiKey: "sk", secret: "whsec" }]
        const tokens = [vaultReference(" Stripe live "), vaultReference("Stripe live", "secret")].map((t) => t.slice(2, -2))
        expect(tokens).toEqual(["vault.Stripe live", "vault.Stripe live.secret"])
        expect(buildSecretMap(tokens, entries, [])).toEqual({
            "vault.Stripe live": "sk",
            "vault.Stripe live.secret": "whsec",
        })
    })
})

describe("checkApiKeyName", () => {
    const entries = [
        { id: "a", name: "GitHub" },
        { id: "b", name: "Stripe " },
    ]
    it("flags names another entry already resolves to", () => {
        expect(checkApiKeyName("GitHub", entries)).toBe("duplicate")
        expect(checkApiKeyName(" Stripe", entries)).toBe("duplicate")
        expect(checkApiKeyName("github", entries)).toBeNull()
    })
    it("lets an entry keep its own name", () => {
        expect(checkApiKeyName("GitHub", entries, "a")).toBeNull()
    })
    it("rejects braces and ignores empty names", () => {
        expect(checkApiKeyName("a}}b", entries)).toBe("braces")
        expect(checkApiKeyName("  ", entries)).toBeNull()
    })
})
