import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { encrypt, safeCompareUtf8 } from '@/lib/crypto'
import { getCurrentTenant } from '@/lib/tenant'
import { OAuthError } from '@/lib/oauth/errors'
import {
  decodeIdTokenPayload,
  exchangeGmailCode,
  fetchGmailTokenInfo,
} from '@/lib/oauth/gmail'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const cookieStore = cookies()

  try {
    const { searchParams } = new URL(req.url)
    if (searchParams.get('error')) throw new OAuthError('denied')

    const savedRaw = cookieStore.get('oauth_state_gmail')?.value
    if (!savedRaw) throw new OAuthError('state_mismatch')
    let expectedState: string
    let codeVerifier: string
    try {
      const parsed = JSON.parse(savedRaw) as { state: string; codeVerifier: string }
      expectedState = parsed.state
      codeVerifier = parsed.codeVerifier
    } catch {
      throw new OAuthError('state_mismatch')
    }

    const receivedState = searchParams.get('state') ?? ''
    if (!safeCompareUtf8(expectedState, receivedState)) throw new OAuthError('state_mismatch')

    const code = searchParams.get('code')
    if (!code) throw new OAuthError('provider_error', 'missing code')

    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/oauth/gmail/callback`
    const tokens = await exchangeGmailCode({ code, codeVerifier, redirectUri })
    const { email, sub } = decodeIdTokenPayload(tokens.id_token)
    const tokenInfo = await fetchGmailTokenInfo(tokens.access_token)

    const tenant = await getCurrentTenant()
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000)

    await db.insert(oauth_token).values({
      tenant_id: tenant.id,
      provider: 'gmail',
      realm_id: null,
      access_token_enc: encrypt(tokens.access_token),
      refresh_token_enc: tokens.refresh_token ? encrypt(tokens.refresh_token) : null,
      expires_at: expiresAt,
      display_name: email,
      metadata_json: {
        email,
        sub,
        granted_scopes: tokenInfo.scope.split(' ').filter(Boolean),
      },
    }).onConflictDoUpdate({
      target: [oauth_token.tenant_id, oauth_token.provider],
      set: {
        realm_id: sql`excluded.realm_id`,
        access_token_enc: sql`excluded.access_token_enc`,
        refresh_token_enc: sql`excluded.refresh_token_enc`,
        expires_at: sql`excluded.expires_at`,
        display_name: sql`excluded.display_name`,
        metadata_json: sql`excluded.metadata_json`,
      },
    })

    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/integrations?connected=gmail`)
  } catch (err) {
    const code = err instanceof OAuthError ? err.code : 'provider_error'
    console.log(JSON.stringify({
      event: 'oauth.callback.failed', provider: 'gmail', code, message: String(err),
    }))
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/integrations?error=${code}`)
  } finally {
    cookieStore.delete('oauth_state_gmail')
  }
}
