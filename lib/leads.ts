import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { lead } from '@/db/schema'

export type LeadRow = typeof lead.$inferSelect

/** List the leads for a tenant, newest first. */
export async function listLeadsForTenant(tenantId: string): Promise<LeadRow[]> {
  return db.select().from(lead).where(eq(lead.tenant_id, tenantId)).orderBy(desc(lead.created_at))
}

/**
 * Load a single lead by ID and verify it belongs to the given tenant.
 * Returns `null` both for "does not exist" and "belongs to another tenant" —
 * cross-tenant isolation check centralized here so callers can treat a null
 * return as "404" without needing separate ownership logic.
 */
export async function getLeadForTenant(tenantId: string, leadId: string): Promise<LeadRow | null> {
  const row = await db.query.lead.findFirst({
    where: and(eq(lead.id, leadId), eq(lead.tenant_id, tenantId)),
  })
  return row ?? null
}
