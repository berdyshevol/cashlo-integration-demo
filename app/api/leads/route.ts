import { NextResponse } from 'next/server'
import { getCurrentTenant } from '@/lib/tenant'
import { listLeadsForTenant } from '@/lib/leads'

export const dynamic = 'force-dynamic'

export async function GET() {
  const tenant = await getCurrentTenant()
  const leads = await listLeadsForTenant(tenant.id)
  return NextResponse.json({ leads })
}
