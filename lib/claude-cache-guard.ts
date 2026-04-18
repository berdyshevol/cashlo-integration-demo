import Anthropic from '@anthropic-ai/sdk'

export const CLAUDE_MODEL = 'claude-sonnet-4-6'
// claude-sonnet-4-6 requires ≥ 2048 tokens for prompt caching (vs 1024 for earlier models).
// Verified empirically: 1981 tokens → no cache; 2099 tokens → cache created.
export const CACHE_MIN_TOKENS = 2048

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

function composeSystemPrompt(args: {
  name: string
  business_type: string
  location: string
  brand_voice_md: string
}) {
  const preamble = `
You are the AI assistant for ${args.name}, a ${args.business_type} business in ${args.location}.
Tone: match the brand voice guide below exactly — it is authoritative on services, pricing, tone, and hard rules.
Output: a reply draft under 120 words. No preamble, no sign-off unless the brand voice specifies otherwise.
`.trim()
  return [preamble, '', '## Brand voice guide', '', args.brand_voice_md].join('\n')
}

export async function assertCachePrefixSize(args: {
  tenantName: string
  name: string
  business_type: string
  location: string
  brand_voice_md: string
}) {
  const composed = composeSystemPrompt(args)

  const { input_tokens } = await anthropic.messages.countTokens({
    model: CLAUDE_MODEL,
    system: [{ type: 'text', text: composed, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: 'x' }],
  })

  if (input_tokens < CACHE_MIN_TOKENS) {
    throw new Error(
      `Cache prefix for tenant ${args.tenantName} is ${input_tokens} tokens, below ${CACHE_MIN_TOKENS} minimum. ` +
      `Expand seeds/brand-voice/${args.name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}.md before shipping.`
    )
  }

  console.log(`[cache-guard] ${args.tenantName}: ${input_tokens} tokens (threshold ${CACHE_MIN_TOKENS}) ✓`)
}
