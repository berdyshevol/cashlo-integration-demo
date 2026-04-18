import 'server-only'
import { cookies } from 'next/headers'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { tenant } from '@/db/schema'

export type TenantRow = typeof tenant.$inferSelect

export async function getCurrentTenant(): Promise<TenantRow> {
  const store = cookies()
  const cookieValue = store.get('tenant_id')?.value

  if (cookieValue) {
    const row = await db.query.tenant.findFirst({ where: eq(tenant.id, cookieValue) })
    if (row) return row
    // Stale cookie (tenant row deleted or re-seeded). Best-effort cleanup —
    // swallowed because cookies().delete() throws if called from a Server
    // Component (not a Route Handler / Server Action). The stale cookie will
    // be overwritten the next time the user picks a tenant via the switcher.
    try { store.delete('tenant_id') } catch {}
  }

  const [first] = await db.select().from(tenant).orderBy(asc(tenant.created_at)).limit(1)
  if (!first) {
    throw new Error('No tenants exist — run ALLOW_RESEED=true npm run db:seed')
  }
  // Intentionally do NOT write the cookie back here. Cookie is only set via
  // POST /api/tenant/current after a user expresses a preference.
  return first
}

export async function getAllTenants(): Promise<TenantRow[]> {
  return db.select().from(tenant).orderBy(asc(tenant.created_at))
}
