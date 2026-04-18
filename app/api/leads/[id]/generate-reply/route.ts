import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { lead } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { getLeadForTenant } from '@/lib/leads'
import { getAnthropic, CLAUDE_MODEL, composeSystemPrompt, renderLeadBlock } from '@/lib/claude'
import { getSessionAnthropicKey } from '@/lib/session-key'
import { writeEvent, type StreamEvent } from '@/lib/ndjson'

export const runtime = 'nodejs'         // we use node:crypto indirectly via sdk
export const dynamic = 'force-dynamic'

const MAX_TOKENS = 400

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const apiKey = getSessionAnthropicKey()
  if (!apiKey) {
    return new Response('Anthropic API key not set — paste your key in the inbox header first', { status: 400 })
  }

  const tenant = await getCurrentTenant()
  const leadRow = await getLeadForTenant(tenant.id, params.id)
  if (!leadRow) return new Response('not found', { status: 404 })

  const abortController = new AbortController()
  // Client disconnect → abort Anthropic stream to stop burning tokens.
  req.signal.addEventListener('abort', () => abortController.abort(), { once: true })

  const systemText = composeSystemPrompt(tenant)
  const userText = renderLeadBlock(leadRow)

  const anthropic = getAnthropic(apiKey)

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const t0 = Date.now()
      let firstTokenMs = 0
      let buffer = ''

      try {
        const anthropicStream = anthropic.messages.stream(
          {
            model: CLAUDE_MODEL,
            max_tokens: MAX_TOKENS,
            system: [{ type: 'text', text: systemText, cache_control: { type: 'ephemeral' } }],
            messages: [{ role: 'user', content: userText }],
          },
          { signal: abortController.signal },
        )

        for await (const event of anthropicStream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            if (!firstTokenMs) firstTokenMs = Date.now() - t0
            buffer += event.delta.text
            writeEvent(controller, { type: 'delta', text: event.delta.text })
          }
        }

        const final = await anthropicStream.finalMessage()

        // Single UPDATE: reply_draft + status transition + usage + first token timing.
        await db.update(lead)
          .set({
            reply_draft: buffer,
            reply_status: 'draft',
            last_usage_json: final.usage as unknown as Record<string, unknown>,
            last_first_token_ms: firstTokenMs,
          })
          .where(eq(lead.id, leadRow.id))

        const done: StreamEvent = {
          type: 'done',
          usage: final.usage,
          firstTokenMs,
          totalMs: Date.now() - t0,
        }
        writeEvent(controller, done)
        controller.close()
      } catch (err) {
        const status = (err as { status?: number })?.status
        const retryable = status === 429 || (typeof status === 'number' && status >= 500)

        // Client-disconnect surfaces as AbortError — don't write an error event
        // (the client is already gone). Log and close quietly.
        if ((err as { name?: string })?.name === 'AbortError') {
          console.log(JSON.stringify({ event: 'stream.aborted', lead_id: leadRow.id }))
          controller.close()
          return
        }

        console.log(JSON.stringify({
          event: 'stream.error', lead_id: leadRow.id,
          status, message: String(err),
        }))
        const errEvent: StreamEvent = {
          type: 'error',
          message: status ? `Upstream ${status}` : 'Something went wrong generating the reply.',
          retryable,
        }
        writeEvent(controller, errEvent)
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
