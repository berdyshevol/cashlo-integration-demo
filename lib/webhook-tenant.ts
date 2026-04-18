import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'

export type QboWebhookPayload = {
  eventNotifications?: Array<{
    realmId?: string
    dataChangeEvent?: {
      entities?: Array<{ name?: string; operation?: string; id?: string }>
    }
  }>
}

export type GmailWebhookPayload = {
  to: string
  from: string
  name?: string
  subject?: string
  message: string
}

type ResolveResult =
  | { tenantId: string; reason: null }
  | { tenantId: null; reason: 'missing_realm_id' | 'realm_not_mapped' | 'missing_recipient' | 'email_not_mapped' }

export async function resolveTenantFromQboPayload(payload: QboWebhookPayload): Promise<ResolveResult> {
  const realmId = payload.eventNotifications?.[0]?.realmId
  if (!realmId) return { tenantId: null, reason: 'missing_realm_id' }
  const token = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.provider, 'quickbooks'), eq(oauth_token.realm_id, realmId)),
  })
  if (!token) return { tenantId: null, reason: 'realm_not_mapped' }
  return { tenantId: token.tenant_id, reason: null }
}

export async function resolveTenantFromGmailPayload(payload: GmailWebhookPayload): Promise<ResolveResult> {
  const targetEmail = payload.to
  if (!targetEmail) return { tenantId: null, reason: 'missing_recipient' }
  const token = await db.query.oauth_token.findFirst({
    where: and(
      eq(oauth_token.provider, 'gmail'),
      sql`${oauth_token.metadata_json}->>'email' = ${targetEmail}`,
    ),
  })
  if (!token) return { tenantId: null, reason: 'email_not_mapped' }
  return { tenantId: token.tenant_id, reason: null }
}

/**
 * Extract a human-readable event_type from a QBO webhook payload.
 * Returns `${entity.name}.${operation.toLowerCase()}` (e.g. "Invoice.update")
 * from the first entity of the first eventNotification. Falls back to
 * 'unknown' if the path is missing. Multi-entity payloads take the first
 * entity only — acceptable for a demo log view.
 */
export function extractQboEventType(payload: QboWebhookPayload): string {
  const entity = payload.eventNotifications?.[0]?.dataChangeEvent?.entities?.[0]
  if (!entity?.name || !entity?.operation) return 'unknown'
  return `${entity.name}.${entity.operation.toLowerCase()}`
}

/**
 * Build a lead-insert input from a Gmail webhook payload. Does not compute
 * risk-score — the caller does that so it can include the factors in the
 * structured log alongside the insert.
 */
export function buildLeadFromGmailPayload(payload: GmailWebhookPayload, tenantId: string) {
  return {
    tenant_id: tenantId,
    name: payload.name ?? payload.from.split('@')[0] ?? 'Unknown',
    email: payload.from,
    phone: null,
    message: payload.message,
    source: 'gmail-webhook',
  }
}
