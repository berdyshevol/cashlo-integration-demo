import Anthropic from '@anthropic-ai/sdk'
import { CLAUDE_MODEL } from './claude-cache-guard'

export { CLAUDE_MODEL }

/**
 * Construct an Anthropic client with the caller-provided API key.
 *
 * The runtime reply endpoint reads the user-supplied key from an encrypted
 * session cookie (see /api/anthropic-key + lib/session-key.ts, Chunks 3.5/3.9),
 * so this factory takes the key per-request instead of module-load-time env.
 * The seed-time cache guard (lib/claude-cache-guard.ts) keeps its own
 * env-reading singleton because it runs locally at dev time only.
 */
export function getAnthropic(apiKey: string): Anthropic {
  return new Anthropic({ apiKey })
}

/**
 * Build the cached system prompt. The tenant-interpolated preamble sits INSIDE
 * the cache boundary because switching tenants already invalidates the cache —
 * splitting out the preamble buys nothing. Matches Spec §3.7.
 */
export function composeSystemPrompt(tenant: {
  name: string
  business_type: string
  location: string
  brand_voice_md: string
}): string {
  const preamble = `
You are the AI assistant for ${tenant.name}, a ${tenant.business_type} business in ${tenant.location}.
Tone: match the brand voice guide below exactly — it is authoritative on services, pricing, tone, and hard rules.
Output: a reply draft under 120 words. No preamble, no sign-off unless the brand voice specifies otherwise.
`.trim()
  return [preamble, '', '## Brand voice guide', '', tenant.brand_voice_md].join('\n')
}

/**
 * Build the uncached user message for a specific lead. Kept intentionally
 * simple — any per-lead variability belongs here, not in the cached prefix.
 */
export function renderLeadBlock(lead: {
  name: string
  source: string
  risk_score: number
  message: string
}): string {
  return `
Lead details:
Name: ${lead.name}
Source: ${lead.source}
Risk score: ${lead.risk_score}
Message: ${lead.message}

Draft a reply.
`.trim()
}
