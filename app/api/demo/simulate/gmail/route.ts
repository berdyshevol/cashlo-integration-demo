import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { signPayload } from '@/lib/webhook-signatures'
import { buildSampleGmailInboundPayload } from '@/lib/demo-payloads'
import { mapSimulateResponse } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  const tenant = await getCurrentTenant()
  const gmailToken = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.tenant_id, tenant.id), eq(oauth_token.provider, 'gmail')),
  })

  // If tenant hasn't connected Gmail, the email lookup in the webhook will
  // fail (reason=email_not_mapped) → surface tenant_unmapped to UI.
  const tenantEmail = (gmailToken?.metadata_json as { email?: string } | null)?.email ?? 'not-connected@example.com'

  const payload = buildSampleGmailInboundPayload(tenant, tenantEmail)
  const rawBody = JSON.stringify(payload)
  const signature = signPayload(process.env.GMAIL_WEBHOOK_SECRET!, rawBody)

  const res = await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/gmail`, {
    method: 'POST',
    headers: {
      'x-cashlo-signature': signature,
      'x-timestamp': String(Date.now()),
      'content-type': 'application/json',
    },
    body: rawBody,
  })
  const mapped = await mapSimulateResponse(res)
  return NextResponse.json(mapped, { status: mapped.status })
}
