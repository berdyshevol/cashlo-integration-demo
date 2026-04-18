import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { webhook_event } from '@/db/schema'
import { verifyIntuitSignature } from '@/lib/webhook-signatures'
import {
  resolveTenantFromQboPayload,
  extractQboEventType,
  type QboWebhookPayload,
} from '@/lib/webhook-tenant'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const start = Date.now()

  try {
    const rawBody = await req.text()                        // byte-exact for HMAC
    const sig = req.headers.get('intuit-signature') ?? ''
    const tsHeader = req.headers.get('x-timestamp')

    if (tsHeader) {
      // Demo simulate sends x-timestamp. Real QBO does not — production replay
      // protection uses dataChangeEvent.publishedAt from the payload body.
      const ts = Number(tsHeader)
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60_000) {
        return new Response('stale', { status: 400 })
      }
    }

    if (!verifyIntuitSignature(rawBody, sig)) {
      return new Response('invalid signature', { status: 401 })
    }

    const payload = JSON.parse(rawBody) as QboWebhookPayload
    const { tenantId, reason } = await resolveTenantFromQboPayload(payload)
    if (!tenantId) {
      console.log(JSON.stringify({
        event: 'webhook.unmapped', provider: 'quickbooks', reason,
        duration_ms: Date.now() - start,
      }))
      return new Response(`tenant not found: ${reason}`, { status: 404 })
    }

    const idempotencyKey = createHash('sha256').update(rawBody, 'utf8').digest('hex')
    const eventType = extractQboEventType(payload)

    const inserted = await db.transaction(async (tx) => {
      const row = await tx.insert(webhook_event).values({
        tenant_id: tenantId,
        provider: 'quickbooks',
        event_type: eventType,
        idempotency_key: idempotencyKey,
        payload_json: payload,
      }).onConflictDoNothing().returning()
      if (row.length === 0) return null                     // duplicate → silent 200

      // QBO has no lead-creation side effect in the demo — log row is the artifact.
      // Production: invoice.paid webhook would:
      //   1. Update invoice.status = 'paid' in the invoices table
      //   2. Clear any pending Payment Risk Score recalculation for this invoice
      //   3. Enqueue a "held-until-8am" alert per brief §7 Invoice paid rule
      // See docs/webhooks.md for the full Phase 1 side-effect matrix.
      return row[0]
    })

    console.log(JSON.stringify({
      event: 'webhook.received', provider: 'quickbooks', tenant_id: tenantId,
      event_type: eventType, signature_valid: true,
      idempotency_key: idempotencyKey.slice(0, 8),
      duplicate: inserted === null,
      duration_ms: Date.now() - start,
    }))

    return new Response('ok', { status: 200 })
  } catch (err) {
    console.log(JSON.stringify({
      event: 'webhook.error', provider: 'quickbooks',
      message: String(err), duration_ms: Date.now() - start,
    }))
    return new Response('error', { status: 500 })
  }
}
