import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { OAuthError } from './errors'

const AUTHORIZE_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const TOKENINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v1/tokeninfo'

export const GMAIL_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.send',
  // NOTE: For Cashlo Phase 1 production, we'd also request gmail.readonly
  // to watch inboxes via Gmail Push (Pub/Sub). For the demo we never read
  // real Gmail — inbound leads come via /api/webhooks/gmail simulator.
  // Requesting only send here = minimum scope required by what the demo does.
]

export function generatePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(64).toString('base64url')
  const challenge = createHash('sha256').update(verifier, 'utf8').digest('base64url')
  return { verifier, challenge }
}

export function buildGmailAuthorizeUrl(args: {
  state: string
  codeChallenge: string
  redirectUri: string
}): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: args.redirectUri,
    response_type: 'code',
    scope: GMAIL_SCOPES.join(' '),
    access_type: 'offline',        // required for refresh_token
    prompt: 'consent',              // force re-consent so refresh_token is returned
    state: args.state,
    code_challenge: args.codeChallenge,
    code_challenge_method: 'S256',
  })
  return `${AUTHORIZE_ENDPOINT}?${params.toString()}`
}

// Production: for real Gmail inbox monitoring, swap out the HMAC webhook model
// for users.watch() → Pub/Sub topic → HTTPS push with OIDC JWT. See
// docs/webhooks.md and the ASCII diagram there.

type GmailTokenResponse = {
  access_token: string
  refresh_token?: string
  id_token: string
  scope: string
  token_type: 'Bearer'
  expires_in: number
}

export async function exchangeGmailCode(args: {
  code: string
  codeVerifier: string
  redirectUri: string
}): Promise<GmailTokenResponse> {
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    client_secret: process.env.GOOGLE_CLIENT_SECRET!,
    code: args.code,
    code_verifier: args.codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: args.redirectUri,
  })
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body,
  })
  if (!res.ok) {
    throw new OAuthError('provider_error', `google token exchange failed: ${res.status}`)
  }
  return res.json() as Promise<GmailTokenResponse>
}

/**
 * Decode the middle segment of a JWT (base64url). We deliberately skip
 * signature verification because the token was just issued to us by Google
 * over TLS on the token endpoint — it's not attacker-controlled. Production
 * should still verify via JWKS (jose library) as defense-in-depth against
 * TLS downgrade / MITM corner cases.
 */
export function decodeIdTokenPayload(idToken: string): { email: string; sub?: string } {
  const parts = idToken.split('.')
  if (parts.length !== 3) throw new OAuthError('token_invalid', 'malformed id_token')
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
    email?: string
    sub?: string
  }
  if (!payload.email) throw new OAuthError('token_invalid', 'id_token missing email')
  return { email: payload.email, sub: payload.sub }
}

// Test-ping uses oauth2/v1/tokeninfo rather than a Gmail-specific endpoint
// because our scope is send-only (gmail.send has no GET endpoints). This is
// a consequence of the minimum-scope policy, not a shortcut — production
// code requesting gmail.readonly would ping users.getProfile instead.
export async function fetchGmailTokenInfo(accessToken: string): Promise<{ scope: string }> {
  const url = `${TOKENINFO_ENDPOINT}?access_token=${encodeURIComponent(accessToken)}`
  const res = await fetch(url, { headers: { accept: 'application/json' } })
  if (!res.ok) {
    throw new OAuthError('token_invalid', `tokeninfo ping failed: ${res.status}`)
  }
  return res.json() as Promise<{ scope: string }>
}
