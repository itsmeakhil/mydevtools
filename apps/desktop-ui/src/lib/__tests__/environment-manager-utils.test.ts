import { checkEnvRows, mergeEnvVariableRows } from "../environment-manager-utils"

describe("checkEnvRows", () => {
    it("trims keys, skips blank rows and keeps values as typed", () => {
        const { variables, problems } = checkEnvRows([
            { key: " API_KEY ", value: " secret " },
            { key: "", value: "" },
            { key: "spring.datasource-url", value: "x" },
        ])
        expect(variables).toEqual([
            { key: "API_KEY", value: " secret " },
            { key: "spring.datasource-url", value: "x" },
        ])
        expect(problems).toEqual([null, null, null])
    })

    it("flags a value without a key, bad keys and repeats instead of dropping them", () => {
        const { variables, problems } = checkEnvRows([
            { key: "", value: "orphan" },
            { key: "1ST", value: "a" },
            { key: "HAS SPACE", value: "b" },
            { key: "DUP", value: "1" },
            { key: "DUP ", value: "2" },
        ])
        expect(problems).toEqual(["missingKey", "invalidKey", "invalidKey", null, "duplicateKey"])
        expect(variables).toEqual([{ key: "DUP", value: "1" }])
    })
})

describe("mergeEnvVariableRows", () => {
    type Row = { key: string; value: string; id: number }
    let next = 100
    const toRow = (row: { key: string; value: string }, replaced?: Row): Row => ({ ...row, id: replaced?.id ?? next++ })

    it("overwrites existing keys in place, appends new ones, drops blank rows", () => {
        const prev: Row[] = [
            { key: "A", value: "1", id: 1 },
            { key: "", value: "", id: 2 },
            { key: "B", value: "2", id: 3 },
        ]
        const merged = mergeEnvVariableRows(prev, [{ key: "B", value: "new" }, { key: "C", value: "3" }], toRow)
        expect(merged).toEqual([
            { key: "A", value: "1", id: 1 },
            { key: "B", value: "new", id: 3 },
            { key: "C", value: "3", id: 100 },
        ])
        expect(prev[2].value).toBe("2")
    })
})
