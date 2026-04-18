import { NextResponse } from 'next/server'
import { getCurrentTenant } from '@/lib/tenant'
import { getLeadForTenant } from '@/lib/leads'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const tenant = await getCurrentTenant()
  const lead = await getLeadForTenant(tenant.id, params.id)
  if (!lead) return new NextResponse('not found', { status: 404 })
  return NextResponse.json({ lead })
}
