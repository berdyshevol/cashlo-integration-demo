import { db } from '@/lib/db'
import { tenant, lead } from '@/db/schema'
import { TENANT_SEEDS } from '@/seeds/tenants'
import { LEADS_BY_TENANT } from '@/seeds/leads'
import { assertCachePrefixSize } from '@/lib/claude-cache-guard'

async function main() {
  if (!process.env.ALLOW_RESEED) {
    throw new Error(
      'Refusing to seed without explicit ALLOW_RESEED=true. ' +
      'This script truncates tables — confirm intent.'
    )
  }

  console.log('[seed] truncating tenant (cascades to lead, oauth_token, webhook_event)')
  await db.delete(tenant)

  for (const t of TENANT_SEEDS) {
    await assertCachePrefixSize({ tenantName: t.name, ...t })

    const [{ id: tenantId }] = await db.insert(tenant).values(t).returning({ id: tenant.id })
    const leadRows = LEADS_BY_TENANT[t.name].map((l) => ({ ...l, tenant_id: tenantId }))
    await db.insert(lead).values(leadRows)
    console.log(`[seed] tenant ${t.name} inserted with ${leadRows.length} leads`)
  }

  console.log('[seed] done')
  process.exit(0)
}

main().catch((err) => {
  console.error('[seed] failed:', err)
  process.exit(1)
})
