import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { webhook_event, lead as leadTable } from '@/db/schema'
import { verifyGmailDemoSignature } from '@/lib/webhook-signatures'
import {
  resolveTenantFromGmailPayload,
  buildLeadFromGmailPayload,
  type GmailWebhookPayload,
} from '@/lib/webhook-tenant'
import { computeLeadRiskScore } from '@/lib/risk-score'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Production: for real Gmail inbox monitoring this endpoint would accept a
// Pub/Sub HTTPS push with an OIDC-JWT-signed Authorization header, verify
// the JWT against Google's JWKS, and extract the topic/subscription from the
// payload. The demo uses a custom HMAC header (x-cashlo-signature) so the
// simulate flow is byte-identical to the production verify+resolve+insert
// flow minus the outer JWT check. See docs/webhooks.md.

export async function POST(req: Request) {
  const start = Date.now()

  try {
    const rawBody = await req.text()
    const sig = req.headers.get('x-cashlo-signature') ?? ''
    const tsHeader = req.headers.get('x-timestamp')

    if (tsHeader) {
      const ts = Number(tsHeader)
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60_000) {
        return new Response('stale', { status: 400 })
      }
    }

    if (!verifyGmailDemoSignature(rawBody, sig)) {
      return new Response('invalid signature', { status: 401 })
    }

    const payload = JSON.parse(rawBody) as GmailWebhookPayload
    const { tenantId, reason } = await resolveTenantFromGmailPayload(payload)
    if (!tenantId) {
      console.log(JSON.stringify({
        event: 'webhook.unmapped', provider: 'gmail', reason,
        duration_ms: Date.now() - start,
      }))
      return new Response(`tenant not found: ${reason}`, { status: 404 })
    }

    const idempotencyKey = createHash('sha256').update(rawBody, 'utf8').digest('hex')
    const eventType = 'message.received'

    const result = await db.transaction(async (tx) => {
      const row = await tx.insert(webhook_event).values({
        tenant_id: tenantId,
        provider: 'gmail',
        event_type: eventType,
        idempotency_key: idempotencyKey,
        payload_json: payload,
      }).onConflictDoNothing().returning()
      if (row.length === 0) return null                     // duplicate → silent 200

      const leadInput = buildLeadFromGmailPayload(payload, tenantId)
      const risk = computeLeadRiskScore(leadInput.message, leadInput.source)
      const [newLead] = await tx.insert(leadTable).values({
        ...leadInput,
        risk_score: risk.score,
        risk_factors_json: risk.factors,
      }).returning()

      return { webhookEvent: row[0], lead: newLead, risk }
    })

    if (result) {
      console.log(JSON.stringify({
        event: 'webhook.received', provider: 'gmail', tenant_id: tenantId,
        event_type: eventType, signature_valid: true,
        idempotency_key: idempotencyKey.slice(0, 8),
        duplicate: false, duration_ms: Date.now() - start,
      }))
      console.log(JSON.stringify({
        event: 'webhook.side_effect', provider: 'gmail', tenant_id: tenantId,
        action: 'lead.created', lead_id: result.lead.id,
        risk_score: result.risk.score, hot_lead: result.risk.score >= 75,
        duration_ms: Date.now() - start,
      }))
    } else {
      console.log(JSON.stringify({
        event: 'webhook.received', provider: 'gmail', tenant_id: tenantId,
        event_type: eventType, signature_valid: true,
        idempotency_key: idempotencyKey.slice(0, 8),
        duplicate: true, duration_ms: Date.now() - start,
      }))
    }

    return new Response('ok', { status: 200 })
  } catch (err) {
    console.log(JSON.stringify({
      event: 'webhook.error', provider: 'gmail',
      message: String(err), duration_ms: Date.now() - start,
    }))
    return new Response('error', { status: 500 })
  }
}
