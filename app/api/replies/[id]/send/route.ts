import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { lead } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { getLeadForTenant } from '@/lib/leads'

export const dynamic = 'force-dynamic'

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const tenant = await getCurrentTenant()
  const leadRow = await getLeadForTenant(tenant.id, params.id)
  if (!leadRow) return new Response('not found', { status: 404 })

  // In production: this would enqueue a Gmail API sendMessage call using the
  // tenant's OAuth token. For the demo it's a no-op state change.
  await db.update(lead)
    .set({ reply_status: 'sent' })
    .where(eq(lead.id, leadRow.id))

  return new Response(null, { status: 204 })
}
