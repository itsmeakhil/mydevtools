/**
 * `env_list`: the names of the user's environments and of the variables in them.
 * Never a value.
 *
 * An agent needs the names for two reasons: to pass one to `api_run`, and to write
 * `{{env.NAME}}` into a request the user will approve. Neither needs the value, and
 * a value here would be a credential copied into a model's context — the one thing
 * the whole gate exists to prevent. There is deliberately no tool that reads one,
 * and no tool that runs anything with a set applied: starting a process with
 * production credentials in its environment stays the user's own action, in
 * New task → Environment.
 */

import { apiRequest } from "@/lib/backend-api"
import { loadEnvSets, envSetName } from "@/lib/terminal/env-sets"
import { useMasterKeyStore } from "@/store/master-key-store"
import { Refused } from "@/lib/agent-tools/tools"
import type { Environment } from "@/components/api-client/use-environments"

/** Where a set comes from, so an agent knows what it can do with the name. */
export type EnvSource = "environment-manager" | "api-client"

export interface EnvSetNames {
  name: string
  source: EnvSource
  /** Variable names only. */
  variables: string[]
}

/** The Environment Manager's sets, which is what `{{env.*}}` resolves against. */
async function managed(): Promise<EnvSetNames[]> {
  const key = useMasterKeyStore.getState().encryptionKey
  // The names live inside the encrypted payload, so even a list of names needs the
  // key. Locked means no list, not a partial one.
  if (!key) throw new Refused("the vault is locked")
  return (await loadEnvSets(key)).map((s) => ({
    name: envSetName(s),
    source: "environment-manager" as const,
    variables: s.variables.map((v) => v.key).filter(Boolean),
  }))
}

/** The API client's own environments, one of which `api_run` can be given by name. */
async function apiClient(): Promise<EnvSetNames[]> {
  const envs = await apiRequest<Environment[]>("GET", "/api/v1/api-client/environments")
  return (envs ?? []).map((e) => ({
    name: e.name,
    source: "api-client" as const,
    variables: (e.variables ?? []).filter((v) => v.key).map((v) => v.key),
  }))
}

export const ENV_TOOLS = {
  env_list: {
    group: "api",
    // The group gate would refuse the whole call while locked; the API client's
    // environments need no key, so this answers with those and says the rest is locked.
    vault: false,
    run: async () => {
      // One failure should not hide the other list.
      const [sets, envs] = await Promise.allSettled([managed(), apiClient()])
      // Locked during the call: names read with the key do not go out without it.
      const keyed = sets.status === "fulfilled" && !!useMasterKeyStore.getState().encryptionKey
      if (!keyed && envs.status === "rejected") throw sets.status === "rejected" ? sets.reason : new Refused("the vault is locked")
      return {
        environments: [...(keyed ? sets.value : []), ...(envs.status === "fulfilled" ? envs.value : [])],
        /** Set when a locked vault kept the Environment Manager's sets out of the list. */
        locked: !keyed || undefined,
      }
    },
  },
}
