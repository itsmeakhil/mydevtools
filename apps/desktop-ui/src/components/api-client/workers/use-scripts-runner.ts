"use client"
import * as React from "react"
import { createScriptsRunner, type ScriptContext, type ScriptResult } from "./scripts-runner-host"

export type { ScriptContext, ScriptResult } from "./scripts-runner.worker"
export { SCRIPT_HARD_TIMEOUT_MS, SCRIPT_TOTAL_TIMEOUT_MS } from "./scripts-runner-host"

/** The script sandbox for a mounted API client. The logic lives in `scripts-runner-host`. */
export function useScriptsRunner() {
    const ref = React.useRef<ReturnType<typeof createScriptsRunner> | null>(null)

    React.useEffect(() => {
        ref.current = createScriptsRunner()
        return () => {
            ref.current?.dispose()
            ref.current = null
        }
    }, [])

    const run = React.useCallback(
        (script: string, ctx: ScriptContext): Promise<ScriptResult> =>
            ref.current?.run(script, ctx) ??
            Promise.resolve({
                ok: false,
                error: "Script runner not ready",
                tests: [],
                logs: [],
                environment: ctx.environment,
                variables: ctx.variables,
                request: ctx.request,
            }),
        [],
    )

    return { run }
}
