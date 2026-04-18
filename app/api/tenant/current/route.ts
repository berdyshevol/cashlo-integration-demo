import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { tenant } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { tenant_id?: string } | null
  if (!body?.tenant_id) return new NextResponse('tenant_id required', { status: 400 })

  const row = await db.query.tenant.findFirst({ where: eq(tenant.id, body.tenant_id) })
  if (!row) return new NextResponse('tenant not found', { status: 404 })

  cookies().set('tenant_id', body.tenant_id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    // Session scope: no maxAge/expires. Spec §6.2.
  })

  return new NextResponse(null, { status: 204 })
}
