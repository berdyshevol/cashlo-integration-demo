import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  const tenant = await getCurrentTenant()
  await db.delete(oauth_token).where(and(
    eq(oauth_token.tenant_id, tenant.id),
    eq(oauth_token.provider, 'gmail'),
  ))

  // Production: also revoke server-side.
  //   POST https://oauth2.googleapis.com/revoke?token=<access_token>
  // For the demo the row deletion is enough; Testing-mode tokens are harmless.

  return new NextResponse(null, { status: 204 })
}
