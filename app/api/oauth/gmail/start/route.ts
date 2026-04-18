import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { randomBytes } from 'node:crypto'
import { buildGmailAuthorizeUrl, generatePkce } from '@/lib/oauth/gmail'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const state = randomBytes(32).toString('base64url')
  const { verifier, challenge } = generatePkce()
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/oauth/gmail/callback`

  // Both state and PKCE verifier in one scoped cookie (path: /api/oauth).
  // One SET, one READ, one DELETE.
  cookies().set('oauth_state_gmail', JSON.stringify({ state, codeVerifier: verifier }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    path: '/api/oauth',
  })

  return NextResponse.redirect(buildGmailAuthorizeUrl({
    state,
    codeChallenge: challenge,
    redirectUri,
  }))
}
