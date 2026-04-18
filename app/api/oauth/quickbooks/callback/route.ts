import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { encrypt, safeCompareUtf8 } from '@/lib/crypto'
import { getCurrentTenant } from '@/lib/tenant'
import { OAuthError } from '@/lib/oauth/errors'
import { exchangeQbCode, fetchQbCompanyInfo } from '@/lib/oauth/quickbooks'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const cookieStore = cookies()

  try {
    const { searchParams } = new URL(req.url)
    if (searchParams.get('error')) throw new OAuthError('denied')

    const savedRaw = cookieStore.get('oauth_state_quickbooks')?.value
    if (!savedRaw) throw new OAuthError('state_mismatch')
    let expectedState: string
    try {
      expectedState = (JSON.parse(savedRaw) as { state: string }).state
    } catch {
      throw new OAuthError('state_mismatch')
    }

    const receivedState = searchParams.get('state') ?? ''
    // safeCompareUtf8 compares opaque base64url strings as UTF-8 bytes — see lib/crypto.ts.
    if (!safeCompareUtf8(expectedState, receivedState)) throw new OAuthError('state_mismatch')

    const code = searchParams.get('code')
    const realmId = searchParams.get('realmId')
    if (!code || !realmId) throw new OAuthError('provider_error', 'missing code or realmId')

    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/oauth/quickbooks/callback`
    const tokens = await exchangeQbCode(code, redirectUri)
    const companyInfo = await fetchQbCompanyInfo(tokens.access_token, realmId)

    const tenant = await getCurrentTenant()
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000)

    await db.insert(oauth_token).values({
      tenant_id: tenant.id,
      provider: 'quickbooks',
      realm_id: realmId,
      access_token_enc: encrypt(tokens.access_token),
      refresh_token_enc: encrypt(tokens.refresh_token),
      expires_at: expiresAt,
      display_name: companyInfo.CompanyName,
      metadata_json: {
        company_name: companyInfo.CompanyName,
        legal_address: companyInfo.LegalAddr,
        fiscal_year_start_month: companyInfo.FiscalYearStartMonth,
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

    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/integrations?connected=quickbooks`)
  } catch (err) {
    const code = err instanceof OAuthError ? err.code : 'provider_error'
    console.log(JSON.stringify({
      event: 'oauth.callback.failed', provider: 'quickbooks', code, message: String(err),
    }))
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/integrations?error=${code}`)
  } finally {
    // Clean up scoped state cookie regardless of outcome.
    cookieStore.delete('oauth_state_quickbooks')
  }
}
