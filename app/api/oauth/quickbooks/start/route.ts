import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { randomBytes } from 'node:crypto'
import { QBO_SCOPE } from '@/lib/oauth/quickbooks'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const state = randomBytes(32).toString('base64url')
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/oauth/quickbooks/callback`

  cookies().set('oauth_state_quickbooks', JSON.stringify({ state }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    path: '/api/oauth',
  })

  const params = new URLSearchParams({
    client_id: process.env.QB_CLIENT_ID!,
    response_type: 'code',
    scope: QBO_SCOPE,
    redirect_uri: redirectUri,
    state,
  })
  const url = `https://appcenter.intuit.com/connect/oauth2?${params.toString()}`
  return NextResponse.redirect(url)
}
