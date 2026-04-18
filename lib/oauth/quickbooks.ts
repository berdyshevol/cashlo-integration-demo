import 'server-only'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { encrypt, decrypt } from '@/lib/crypto'
import { OAuthError } from './errors'

// Production: change base to 'quickbooks.api.intuit.com' and register a
// production app in the Intuit dashboard. Demo is sandbox-only.
const QBO_API_BASE = 'https://sandbox-quickbooks.api.intuit.com'

const TOKEN_ENDPOINT = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer'
const QBO_SCOPE = 'com.intuit.quickbooks.accounting'
const EARLY_REFRESH_MS = 5 * 60_000    // refresh 5 min before expiry

export { QBO_SCOPE }

function basicAuth(): string {
  const creds = `${process.env.QB_CLIENT_ID}:${process.env.QB_CLIENT_SECRET}`
  return 'Basic ' + Buffer.from(creds, 'utf8').toString('base64')
}

type QboTokenResponse = {
  access_token: string
  refresh_token: string
  expires_in: number
  x_refresh_token_expires_in?: number
}

export async function exchangeQbCode(code: string, redirectUri: string): Promise<QboTokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  })
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: {
      authorization: basicAuth(),
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body,
  })
  if (!res.ok) {
    throw new OAuthError('provider_error', `Intuit token exchange failed: ${res.status}`)
  }
  return res.json() as Promise<QboTokenResponse>
}

export async function refreshQbToken(refreshToken: string): Promise<QboTokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: {
      authorization: basicAuth(),
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body,
  })
  if (!res.ok) {
    throw new OAuthError('provider_error', `Intuit refresh failed: ${res.status}`)
  }
  return res.json() as Promise<QboTokenResponse>
}

type CompanyInfo = {
  CompanyName: string
  LegalAddr?: Record<string, unknown>
  FiscalYearStartMonth?: string
}

export async function fetchQbCompanyInfo(
  accessToken: string,
  realmId: string,
): Promise<CompanyInfo> {
  const url = `${QBO_API_BASE}/v3/company/${realmId}/companyinfo/${realmId}`
  const res = await fetch(url, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/json',
    },
  })
  if (!res.ok) {
    throw new OAuthError('token_invalid', `companyinfo ping failed: ${res.status}`)
  }
  const json = (await res.json()) as { CompanyInfo: CompanyInfo }
  return json.CompanyInfo
}

/**
 * Read the stored token for a tenant, refreshing if within 5 min of expiry.
 * Returns a decrypted access_token or throws if no valid token can be produced.
 */
export async function getValidQbToken(tenantId: string): Promise<{ accessToken: string; realmId: string }> {
  const row = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.tenant_id, tenantId), eq(oauth_token.provider, 'quickbooks')),
  })
  if (!row) throw new OAuthError('provider_error', 'no quickbooks token for tenant')
  if (!row.realm_id) throw new OAuthError('provider_error', 'quickbooks token missing realm_id')

  const expiresMs = new Date(row.expires_at).getTime()
  if (Date.now() < expiresMs - EARLY_REFRESH_MS) {
    return { accessToken: decrypt(row.access_token_enc), realmId: row.realm_id }
  }
  if (!row.refresh_token_enc) {
    throw new OAuthError('provider_error', 'quickbooks token expired and no refresh_token stored')
  }

  const refreshed = await refreshQbToken(decrypt(row.refresh_token_enc))
  const newExpires = new Date(Date.now() + refreshed.expires_in * 1000)
  await db.update(oauth_token)
    .set({
      access_token_enc: encrypt(refreshed.access_token),
      refresh_token_enc: encrypt(refreshed.refresh_token),
      expires_at: newExpires,
    })
    .where(eq(oauth_token.id, row.id))
  return { accessToken: refreshed.access_token, realmId: row.realm_id }
}
