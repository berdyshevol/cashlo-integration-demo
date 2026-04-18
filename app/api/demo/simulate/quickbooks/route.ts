import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { signPayload } from '@/lib/webhook-signatures'
import { buildSampleQboInvoicePaidPayload } from '@/lib/demo-payloads'
import { mapSimulateResponse } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  const tenant = await getCurrentTenant()
  const qboToken = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.tenant_id, tenant.id), eq(oauth_token.provider, 'quickbooks')),
  })

  const payload = buildSampleQboInvoicePaidPayload({ realmId: qboToken?.realm_id ?? null })
  const rawBody = JSON.stringify(payload)
  const signature = signPayload(process.env.QB_VERIFIER_TOKEN!, rawBody)

  const res = await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/quickbooks`, {
    method: 'POST',
    headers: {
      'intuit-signature': signature,
      'x-timestamp': String(Date.now()),
      'content-type': 'application/json',
    },
    body: rawBody,
  })
  const mapped = await mapSimulateResponse(res)
  return NextResponse.json(mapped, { status: mapped.status })
}
