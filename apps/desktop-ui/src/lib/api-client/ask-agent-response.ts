/**
 * The prompt the API client hands the box when the user asks an agent about a
 * response.
 *
 * A response body can echo back what was sent, so any `{{vault.*}}` / `{{env.*}}`
 * value this request uses is masked out of the text first — the same rule the agent's
 * own `api_run` follows. When those values cannot be resolved (a locked vault), the
 * body is left out entirely rather than quoted unmasked: the request line and the
 * status still say most of what an agent needs.
 */

import { maskSecrets } from "@/lib/agent-tools/api"
import { collectSecretTokens, resolveSecretVariables } from "@/lib/secret-variables"
import { askAboutResponse } from "@/lib/terminal/ask-agent"

export async function responsePrompt(
  request: { name: string; method: string; url: string; texts: Array<string | undefined | null> },
  response: { status: number; statusText?: string; body?: string },
  cipherKey: CryptoKey | null,
): Promise<string> {
  const line = { name: request.name, method: request.method, url: request.url }
  const usesSecrets = collectSecretTokens(request.texts).length > 0
  if (!response.body) return askAboutResponse({ ...line, ...response })
  if (!usesSecrets) return askAboutResponse({ ...line, ...response })
  try {
    const secrets = await resolveSecretVariables(request.texts, cipherKey)
    return askAboutResponse({ ...line, ...response, body: maskSecrets(response.body, secrets) })
  } catch {
    return askAboutResponse({ ...line, ...response, body: undefined })
  }
}
