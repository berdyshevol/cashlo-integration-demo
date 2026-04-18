import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { encrypt } from '@/lib/crypto'
import { ANTHROPIC_KEY_COOKIE } from '@/lib/session-key'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { apiKey?: string } | null
  const apiKey = body?.apiKey?.trim()
  if (!apiKey) return new NextResponse('apiKey required', { status: 400 })
  if (!apiKey.startsWith('sk-ant-')) return new NextResponse('must be an Anthropic API key (starts with sk-ant-)', { status: 400 })

  const enc = encrypt(apiKey)
  cookies().set(ANTHROPIC_KEY_COOKIE, enc, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    // Session scope: no maxAge/expires.
  })
  return new NextResponse(null, { status: 204 })
}

export async function DELETE() {
  cookies().delete(ANTHROPIC_KEY_COOKIE)
  return new NextResponse(null, { status: 204 })
}
