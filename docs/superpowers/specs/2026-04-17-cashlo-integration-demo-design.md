# Cashlo Integration Demo — Design Spec

**Date:** 2026-04-17
**Status:** All 6 sections approved. Reviewed by `spec-document-reviewer` (2nd pass: Approved). Ready for `writing-plans` handoff.
**Source spec:** [docs/prototype_spec.md](../../prototype_spec.md)
**Source brief:** [requirements/project_brief.md](../../../requirements/project_brief.md)

---

## 0. Purpose

A 4-screen Next.js prototype whose only job is to let a prospective Upwork client form the judgment *"this person has shipped Claude, QuickBooks OAuth, Gmail OAuth, and webhooks in production before"* within 90 seconds of opening a Loom link. It is not a Cashlo product clone.

**Three pillars proven:**
1. Claude streaming with prompt caching (Sonnet 4.6, real `cache_read_input_tokens > 0` on repeat)
2. Real OAuth 2.0 to QuickBooks sandbox and Gmail (Testing mode), tokens encrypted at rest, post-exchange test-ping
3. Webhook receiver with HMAC signature verification, idempotency, multi-tenant routing, and coherent side-effects

Everything else is scope cut and documented as such.

---

## 1. Scope, Stack, Architecture

### 1.1 Scope — committed

- ✅ Claude streaming replies (Sonnet 4.6, prompt cache with ≥1024-token per-tenant brand-voice prefix)
- ✅ QuickBooks sandbox OAuth (real consent, post-callback `companyinfo` API call, token refresh, AES-GCM at rest)
- ✅ Gmail OAuth Testing mode (real consent, `openid email` + `gmail.send` scopes, identifier from `id_token`)
- ✅ Webhook receiver for both providers (HMAC verify, `sha256(raw_body)` idempotency, tenant routing)
- ✅ Gmail simulate → creates lead in inbox; QBO simulate → log-only with production-behavior comment
- ✅ Two-tenant switcher (cookie-driven, server context)
- ⬜ Outlook as disabled "Coming soon" card

### 1.2 Non-scope

No auth, no RLS, no Stripe, no PWA, no Cashlo logo / colors / Plus Jakarta Sans fonts, no invoice/quote/analytics UI, no Pub/Sub wiring for Gmail, no background jobs, no retry queue, no observability stack beyond `console.log(JSON.stringify(...))`.

(The title "Cashlo Integration Demo" *is* used as a plain wordmark on the landing page and layout top-bar — it's the pitch hook, not branding. No logo, no Cashlo visual system.)

### 1.3 Stack

| Layer | Choice |
| :-- | :-- |
| Framework | Next.js 14 App Router (Node runtime, not Edge — we need `node:crypto`) |
| UI | Tailwind + shadcn/ui + lucide-react |
| Fonts | Inter (system-safe). No Plus Jakarta Sans — explicit distance from Cashlo visual identity |
| DB | Supabase Postgres, Drizzle ORM, `postgres-js` driver, `prepare: false` for pooler |
| AI | `@anthropic-ai/sdk`, model `claude-sonnet-4-6`, NDJSON streaming protocol |
| Tests | Vitest, 2 unit tests (signatures + risk-score) |
| Deploy | Vercel (frontend + API routes); migrations run locally against `DIRECT_URL` before deploy |

### 1.4 Architecture paragraph

The app is a single Next.js 14 App Router project. Every request's tenant identity comes from a `tenant_id` cookie resolved once per request by `getCurrentTenant()` in `lib/tenant.ts`. Route handlers for three categories live under `app/api/`: `leads/*` (Claude streaming + draft persistence), `oauth/*` (two providers, state+PKCE cookies, token exchange + test-ping), and `webhooks/*` (HMAC-verified receivers with idempotency and tenant routing). A `/api/demo/simulate/*` pair signs and POSTs to the real webhook endpoints so the demo path is byte-identical to production webhooks. Token storage is encrypted via `lib/crypto.ts` AES-GCM. Anthropic calls flow through `lib/claude.ts` which composes the cached system prefix from `tenant.brand_voice_md`. Three visible screens (`/inbox`, `/integrations`, `/webhooks`) plus a landing page.

### 1.5 File tree

```
app/
  layout.tsx                        # reads tenant cookie, provides <TenantProvider>
  error.tsx                         # global React error boundary (white-screen guard)
  page.tsx                          # landing
  inbox/page.tsx                    # lead list + reply panel (selection via ?lead=<id>)
  inbox/error.tsx                   # local boundary — isolates ReplyPanel crashes
  integrations/page.tsx             # three cards
  webhooks/page.tsx                 # log + simulate buttons
  api/
    tenant/current/route.ts         # POST sets cookie
    leads/route.ts                  # GET list
    leads/[id]/route.ts             # GET detail
    leads/[id]/generate-reply/route.ts  # NDJSON stream
    replies/[id]/send/route.ts      # POST marks sent (no-op)
    oauth/quickbooks/start/route.ts
    oauth/quickbooks/callback/route.ts
    oauth/quickbooks/disconnect/route.ts
    oauth/gmail/start/route.ts
    oauth/gmail/callback/route.ts
    oauth/gmail/disconnect/route.ts
    webhooks/quickbooks/route.ts
    webhooks/gmail/route.ts
    demo/simulate/quickbooks/route.ts
    demo/simulate/gmail/route.ts
components/
  tenant-switcher.tsx               # dropdown in layout header
  error-banner.tsx                  # 5 OAuth error codes switch
  risk-badge.tsx                    # score + factors tooltip
  lead-list-item.tsx                # hot badge + preview
  reply-panel.tsx                   # streaming textarea + Approve
  integration-card.tsx              # three states: connected / disconnected / disabled
  webhook-log-row.tsx               # expandable payload row
  simulate-buttons.tsx              # on /webhooks
lib/
  db.ts                             # postgres-js client + Drizzle wiring
  tenant.ts                         # server-only: getCurrentTenant()
  tenant-context.tsx                # 'use client' — React context + useTenant()
  crypto.ts                         # AES-GCM + safeCompare helper
  claude.ts
  claude-cache-guard.ts
  ndjson.ts
  risk-score.ts
  risk-score.test.ts                # Vitest unit tests
  leads.ts                          # tenant-scoped lead queries
  webhook-signatures.ts
  webhook-signatures.test.ts        # Vitest unit tests
  webhook-tenant.ts
  oauth/quickbooks.ts
  oauth/gmail.ts
  oauth/errors.ts                   # OAuthError class shared across providers
  demo-payloads.ts
db/schema.ts
drizzle/
  0000_initial.sql                  # committed
  meta/                             # drizzle internal, committed
scripts/
  seed.ts
seeds/
  tenants.ts                        # metadata (name, business_type, location)
  leads.ts                          # 5 per tenant
  brand-voice/
    mikes-plumbing.md               # ≥1100 tokens post-composition
    sarahs-roofing.md               # ≥1100 tokens post-composition
docs/
  webhooks.md                       # production reality + side-effect matrix
.env.example
drizzle.config.ts
vitest.config.ts
next.config.js
tsconfig.json
package.json
README.md
```

---

## 2. Data Model

Four tables, two enums, three indexes beyond primary keys. Schema lives entirely in `db/schema.ts` as Drizzle declarations; `drizzle-kit generate` produces `drizzle/0000_initial.sql` which is committed.

**`lib/db.ts` wiring** (shared across every route handler and server component):
```ts
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import * as schema from '@/db/schema'
const client = postgres(process.env.DATABASE_URL!, { prepare: false })
export const db = drizzle(client, { schema })
```
`prepare: false` is required for the Supabase transaction pooler. `drizzle.config.ts` uses `DIRECT_URL` (port 5432) for migrations only; all runtime queries use `DATABASE_URL` (port 6543 pooler).

### 2.1 Enums

```ts
export const providerEnum = pgEnum('provider', ['quickbooks', 'gmail'])
export const replyStatusEnum = pgEnum('reply_status', ['none', 'draft', 'sent'])
// Note: 'drafting' intentionally omitted — streaming persists only on success.
```

### 2.2 `tenant`

Identity + product-shape fields. `brand_voice_md` is the cached-prefix source.

```sql
tenant (
  id             uuid PK default gen_random_uuid(),
  name           text not null,
  business_type  text not null,
  location       text not null,
  brand_voice_md text not null,
  created_at     timestamptz default now()
)
```

**Structured vs prose role-split.** `business_type` and `location` drive the small `BASE_PROMPT_PREAMBLE` (~90 tokens, lives *inside* the cache boundary because the interpolated fields are tenant-stable). `brand_voice_md` is the bulk of the cached prefix (~1100 tokens). Values are seeded consistently; structured fields are the source of truth for programmatic display (switcher label, UI headers), prose is the source of truth for AI context. No DB-level constraint enforces consistency — seed-time discipline.

### 2.3 `lead`

```sql
lead (
  id                  uuid PK default gen_random_uuid(),
  tenant_id           uuid not null references tenant(id) on delete cascade,
  name                text not null,
  email               text,
  phone               text,
  message             text not null,
  source              text not null,             -- 'seed' | 'gmail-webhook'
  risk_score          int not null,
  risk_factors_json   jsonb not null,            -- RiskScoreResult.factors[]
  reply_draft         text,
  reply_status        reply_status not null default 'none',
  last_usage_json     jsonb,                     -- Anthropic usage
  last_first_token_ms int,
  created_at          timestamptz default now()
)

create index lead_tenant_created_idx on lead (tenant_id, created_at desc);
```

**`risk_factors_json` stored, not computed on read.** The factor decomposition is part of the historical artifact at the moment of ingestion. Recomputing on read risks drift if `risk-score.ts` rules change.

### 2.4 `oauth_token`

One row per `(tenant_id, provider)`. `access_token_enc` / `refresh_token_enc` are `base64url(iv).base64url(ciphertext+tag)` produced by `lib/crypto.ts`.

```sql
oauth_token (
  id                uuid PK default gen_random_uuid(),
  tenant_id         uuid not null references tenant(id) on delete cascade,
  provider          provider not null,
  realm_id          text,                        -- QBO realmId; null for Gmail
  access_token_enc  text not null,
  refresh_token_enc text,                        -- nullable as defensive; Gmail authorize
                                                 -- forces prompt=consent+access_type=offline
                                                 -- so in practice always present
  expires_at        timestamptz not null,
  display_name      text,                        -- "Sandbox Company_US_1" | "user@gmail.com"
  metadata_json     jsonb,
  created_at        timestamptz default now()
)

create unique index oauth_token_tenant_provider on oauth_token (tenant_id, provider);
```

**`metadata_json` shape per provider:**
- **QuickBooks:** `{ legal_address?: object, fiscal_year_start_month?: number, company_name?: string }` — snapshot of `CompanyInfo` fields from the post-callback test-ping. `display_name` is denormalized from `company_name` for cheap rendering.
- **Gmail:** `{ email: string, sub?: string, granted_scopes?: string[] }` — `email` is the webhook-routing lookup key (`resolveTenantFromGmailPayload` queries `metadata_json->>'email'`). `display_name` is denormalized from `email`.

**Upsert pattern on reconnect (`onConflictDoUpdate`)** — update in place, not DELETE→INSERT. Preserves `id` (stable for future audit logs) and `created_at` (first-connection history). Atomic; no window where tenant lacks a token.

```ts
await db.insert(oauth_token).values({ /* ... */ }).onConflictDoUpdate({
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
```

### 2.5 `webhook_event`

Append-only log. `idempotency_key = sha256(raw_body)` means duplicate retries silently return 200. `tenant_id` resolved before insert; unresolvable payloads return 404 with no row written.

```sql
webhook_event (
  id              uuid PK default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  provider        provider not null,
  event_type      text not null,
  idempotency_key text not null,                 -- sha256(raw_body) hex
  payload_json    jsonb not null,
  received_at     timestamptz default now()
)

create unique index webhook_event_dedupe on webhook_event (provider, idempotency_key);
create index webhook_event_tenant_received_idx on webhook_event (tenant_id, received_at desc);
```

### 2.6 Schema invariants

- **UUIDs only.** No human-readable business keys. Tenant switcher shows `tenant.name`, writes the UUID.
- **`on delete cascade` everywhere.** Makes re-seeding a single `db.delete(tenant)` call.
- **No check constraints for brand-voice length.** Token count isn't character count; enforcement lives in `lib/claude-cache-guard.ts` (dev + seed time).

---

## 3. Pillar 1 — Inbox + Claude Streaming

### 3.1 Screen behavior

Single page at `/inbox`, list + detail in one server roundtrip. URL: `/inbox?lead=<uuid>`. Missing `?lead=` → detail pane shows "Select a lead" placeholder.

**Left column (list).** Server component queries `lead where tenant_id = current order by created_at desc`. Each row via `<LeadListItem>`: name, 60-char preview, `<RiskBadge>` (≥75 red "HOT", 50–74 amber, <50 gray), red dot left-edge if score ≥ 75.

**Right column (detail).** Server component fetches selected lead by ID via `lib/leads.ts` (404s if lead belongs to another tenant — cross-tenant isolation check centralized). Mounts `<ReplyPanel>` with the full lead object.

### 3.2 `<ReplyPanel>` state machine

Reads `lead.reply_status`:
- `none` → "Generate AI Reply" button, no textarea.
- `draft` → editable textarea pre-filled with `lead.reply_draft`, "Approve & Send" + "Regenerate" buttons, stats row from `lead.last_usage_json` + `lead.last_first_token_ms`.
- `sent` → read-only draft, "Sent ✓" badge, timestamp, no action buttons.

**"Regenerate" is documented as a pitch instrument, not a UX affordance.** Its purpose is to trigger a second Claude call within the 5-minute cache window to demonstrate `cache_read_input_tokens > 0` in the UI. README notes this.

### 3.3 NDJSON streaming protocol

**Endpoint.** `POST /api/leads/:id/generate-reply` — Node runtime, `export const dynamic = 'force-dynamic'`.

**Response content-type.** `application/x-ndjson; charset=utf-8`.

**Event schema (fixed contract):**
```ts
import type Anthropic from '@anthropic-ai/sdk'

type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; usage: Anthropic.Messages.Usage; firstTokenMs: number; totalMs: number }
  | { type: 'error'; message: string; retryable: boolean }
```

### 3.4 Server flow

1. Read `leadId` from path, `tenantId` from cookie via `getCurrentTenant()`.
2. Load lead, verify `lead.tenant_id === tenantId` → 404 on mismatch.
3. Compose Anthropic request:
   - System: `[{ type: 'text', text: composedPrompt, cache_control: { type: 'ephemeral' } }]`
   - Messages: `[{ role: 'user', content: renderLeadBlock(lead) }]`
   - Model: `claude-sonnet-4-6`. Max tokens: 400.
4. `AbortController` wired to `req.signal` for client-disconnect propagation.
5. Construct `ReadableStream`. Concrete iteration pattern using the SDK's async-iterable stream:
   ```ts
   const t0 = Date.now()
   let firstTokenMs = 0
   let buffer = ''

   const stream = anthropic.messages.stream(
     { model: MODEL, max_tokens: 400, system: [...], messages: [...] },
     { signal: abortController.signal },
   )

   for await (const event of stream) {
     if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
       if (!firstTokenMs) firstTokenMs = Date.now() - t0
       buffer += event.delta.text
       writeEvent(controller, { type: 'delta', text: event.delta.text })
     }
   }

   const final = await stream.finalMessage()    // full Message with .usage

   // Atomically (single UPDATE statement) persist draft:
   await db.update(lead)
     .set({
       reply_draft: buffer,
       reply_status: 'draft',
       last_usage_json: final.usage,
       last_first_token_ms: firstTokenMs,
     })
     .where(eq(lead.id, leadId))

   writeEvent(controller, {
     type: 'done',
     usage: final.usage,
     firstTokenMs,
     totalMs: Date.now() - t0,
   })
   controller.close()
   ```
   `final.usage.cache_read_input_tokens` is the field that drives the UI label.
6. On thrown error: `{ type: 'error', message, retryable: statusCode === 429 || 5xx }`. Do not persist partial draft.
7. On client disconnect: abort Anthropic stream, do not persist, log `event: 'stream.aborted'`.

### 3.5 Client flow

`<ReplyPanel>` uses `fetch` + `response.body.getReader()` + `lib/ndjson.ts`'s `parseStream()`:
- `delta` → append to `accumulatedText` React state, auto-scroll textarea to bottom
- `done` → set stats, re-enable Approve/Regenerate buttons
- `error` with `retryable=true` (429/5xx) → inline red banner + "Retry" button, preserve partial text visible but unsaved
- `error` with `retryable=false` (4xx other than 429) → inline red banner "Something's off with this request." No retry button

**Abort on unmount.** `useEffect` cleanup fires `abortController.abort()`.

### 3.6 UI label

Stats row below textarea, rendered only after `done`:

```
Claude Sonnet 4.6 · first token 340ms · 1180 tokens cached · 87 out
```

First reply for a tenant: `cache_read_input_tokens === 0` → label reads `"0 tokens cached (prefix stored this call)"`. Second reply within 5 min: reads the hit count. Honesty is pitch-positive.

**Honest cost footnote (gray, small):**
```
At this rate: 1180 cached input tokens cost 10% of uncached ($3/M → $0.30/M).
At 10K replies/day on this prefix, ~$30/day saved.
```

Numbers match reality. No inflation.

### 3.7 Prompt composition (inside the cache boundary)

```ts
const BASE_PROMPT_PREAMBLE = `
You are the AI assistant for ${tenant.name}, a ${tenant.business_type} business in ${tenant.location}.
Tone: match the brand voice guide below exactly — it is authoritative on services, pricing, tone, and hard rules.
Output: a reply draft under 120 words. No preamble, no sign-off unless the brand voice specifies otherwise.
`.trim()

const composedPrompt = [
  BASE_PROMPT_PREAMBLE,
  '',
  '## Brand voice guide',
  '',
  tenant.brand_voice_md,
].join('\n')
```

Preamble sits *inside* the cached block because tenant-interpolated fields are tenant-stable — switching tenants already invalidates the cache; splitting them out buys nothing.

User message (not cached):
```ts
const userMessage = `
Lead details:
Name: ${lead.name}
Source: ${lead.source}
Risk score: ${lead.risk_score}
Message: ${lead.message}

Draft a reply.
`.trim()
```

### 3.8 Cache guard (`lib/claude-cache-guard.ts`)

Runs in `scripts/seed.ts` after tenants are inserted — **not on every dev boot** (too slow for hot reload). Per tenant:
```ts
const { input_tokens } = await anthropic.messages.countTokens({
  model: MODEL,
  system: [{ type: 'text', text: composedPrompt, cache_control: { type: 'ephemeral' } }],
  messages: [{ role: 'user', content: 'x' }],
})
if (input_tokens < 1024) {
  throw new Error(
    `Cache prefix for tenant ${tenantId} is ${input_tokens} tokens, below 1024 minimum. ` +
    `Expand seeds/brand-voice/<tenant>.md before shipping.`
  )
}
```

Deterministic, actionable failure message. README notes "re-run `npm run db:seed` after editing `seeds/brand-voice/*.md`."

### 3.9 TTL awareness

Default `cache_control: {type: "ephemeral"}` has 5-minute TTL. Loom demo must go from first click to second click in under 3 minutes to land the cache-hit moment reliably. We ship with the default 5-minute TTL — extended-TTL beta is out of scope for this demo to keep the Anthropic SDK call surface minimal and portable across any API key.

### 3.10 Approve & Send (no-op)

`POST /api/replies/:id/send` — validates tenant ownership, sets `reply_status = 'sent'`, 204. Client toasts `Sent ✓`. Route comment:
```
// In production: this would enqueue a Gmail API sendMessage call using the
// tenant's OAuth token. For the demo it's a no-op state change.
```

### 3.11 Key files

- `app/api/leads/[id]/generate-reply/route.ts` — ~90 lines
- `lib/claude.ts` — ~50 lines
- `components/reply-panel.tsx` — ~120 lines
- `lib/leads.ts` — ~40 lines (tenant-scoped queries)
- `lib/ndjson.ts` — ~30 lines (writeEvent + parseStream helpers)

Total ~330 lines for the #1 wow moment.

---

## 4. Pillar 2 — OAuth + Integrations

### 4.1 Screen behavior

`/integrations` renders three `<IntegrationCard>`s.

| Provider | Connected state | Action |
| :-- | :-- | :-- |
| QuickBooks | `✓ Connected · ${display_name} · Realm ${realm_id}` | `Disconnect` |
| QuickBooks | (disconnected) | `Connect` → `/api/oauth/quickbooks/start` |
| Gmail | `✓ Connected · ${display_name}` | `Disconnect` |
| Gmail | (disconnected) | `Connect` → `/api/oauth/gmail/start` |
| Outlook | Always: `Coming soon` (disabled gray) | — |

`<ErrorBanner>` above cards reads the 5 enumerated query params.

### 4.2 Start endpoint (both providers)

`GET /api/oauth/{provider}/start` — Node runtime, `force-dynamic`.

1. `state = crypto.randomBytes(32).toString('base64url')`
2. For Gmail: `codeVerifier = crypto.randomBytes(64).toString('base64url')`
3. Scoped cookie:
   ```ts
   cookies().set(`oauth_state_${provider}`, JSON.stringify({ state, codeVerifier }), {
     httpOnly: true, sameSite: 'lax', secure: isProd,
     maxAge: 600, path: '/api/oauth',
   })
   ```
4. Authorize URL per provider:
   - **QBO:** `https://appcenter.intuit.com/connect/oauth2?client_id=...&scope=com.intuit.quickbooks.accounting&redirect_uri=...&state=...&response_type=code`
   - **Gmail:** `https://accounts.google.com/o/oauth2/v2/auth?...&access_type=offline&prompt=consent&scope=openid email https://www.googleapis.com/auth/gmail.send&code_challenge=<S256>&code_challenge_method=S256`
5. `redirect(authorizeUrl)` — cookie persisted before the throw.

`access_type=offline` + `prompt=consent` together **force** Google to return `refresh_token` on every consent (without both, Google may skip it on re-consent). Critical — without it, `getValidToken()` dies after 1h.

### 4.3 `OAuthError` class (`lib/oauth/errors.ts`)

Shared across both providers' callback handlers:
```ts
export type OAuthErrorCode = 'denied' | 'state_mismatch' | 'token_invalid' | 'provider_error'

export class OAuthError extends Error {
  constructor(public code: OAuthErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'OAuthError'
  }
}
```

### 4.3.1 QuickBooks callback skeleton

```ts
export async function GET(req: Request) {
  const cookieStore = cookies()
  try {
    const { searchParams } = new URL(req.url)
    if (searchParams.get('error')) throw new OAuthError('denied')

    const saved = cookieStore.get('oauth_state_quickbooks')?.value
    if (!saved) throw new OAuthError('state_mismatch')
    const { state: expected } = JSON.parse(saved)
    // safeCompare here compares opaque base64url strings as UTF-8 bytes (not base64-decoded)
    // — see lib/crypto.ts for the shared helper used by both OAuth state and webhook HMAC.
    if (!safeCompareUtf8(expected, searchParams.get('state') ?? '')) throw new OAuthError('state_mismatch')

    const code = searchParams.get('code')!
    const realmId = searchParams.get('realmId')!

    const tokens = await exchangeQbCode(code)
    const companyInfo = await fetchQbCompanyInfo(tokens.access_token, realmId)  // test-ping + identifier

    const tenant = await getCurrentTenant()
    await upsertOauthToken({ /* ... onConflictDoUpdate ... */ })
    return redirect('/integrations?connected=quickbooks')
  } catch (err) {
    const code = err instanceof OAuthError ? err.code : 'provider_error'
    log.warn({ event: 'oauth.callback.failed', provider: 'quickbooks', code, message: String(err) })
    return redirect(`/integrations?error=${code}`)
  } finally {
    cookieStore.delete('oauth_state_quickbooks')
  }
}
```

**`finally` cleanup** — cookie deletion regardless of outcome.

### 4.4 Error codes (5, URL-visible)

| Query param | Banner text | When |
| :-- | :-- | :-- |
| `?error=denied` | "Connection cancelled." | User clicked Deny on consent |
| `?error=state_mismatch` | "Session expired. Try again." | Cookie missing / state ≠ callback |
| `?error=token_invalid` | "Authorization succeeded but the token didn't work. Please retry." | Test-ping failed |
| `?error=provider_error` | "Provider returned an error." | Upstream 4xx/5xx |
| `?connected=<provider>` | "✓ Connected." (green) | Happy path |

### 4.5 Provider specifics

**QuickBooks (`lib/oauth/quickbooks.ts`).**

```ts
// Production swap point: change base to 'quickbooks.api.intuit.com' and register
// a production app in Intuit dashboard. Demo is sandbox-only.
const QBO_API_BASE = 'https://sandbox-quickbooks.api.intuit.com'
```

- Token endpoint: `POST https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer`
- Auth: `Basic ${base64(client_id:client_secret)}`
- Body: `grant_type=authorization_code&code=...&redirect_uri=...`
- Post-exchange ping (test + identifier): `GET ${QBO_API_BASE}/v3/company/${realmId}/companyinfo/${realmId}`. Parses `CompanyInfo.CompanyName`.
- Refresh wrapped in `getValidToken(tenantId)` helper (5-min early-refresh window).

### 4.5.1 Gmail callback skeleton (diff from QBO)

Structurally identical to §4.3.1, with four differences:
1. Cookie key `oauth_state_gmail`; `JSON.parse` extracts **both** `state` **and** `codeVerifier`.
2. No `realmId` query param — strip that read.
3. `exchangeGmailCode(code, codeVerifier)` is called instead of `exchangeQbCode(code)` — it passes `code_verifier` in the token-endpoint POST body (PKCE).
4. Post-exchange: parse `id_token` payload → extract `email` → `fetchGmailTokenInfo(access_token)` (test-ping) → upsert with `metadata_json = { email, sub, granted_scopes }`, `display_name = email`, `realm_id = null`.

Error mapping identical: `denied | state_mismatch | token_invalid | provider_error` via same `OAuthError` class, same `finally` cleanup (`cookies().delete('oauth_state_gmail')`).

### 4.5.2 Gmail (`lib/oauth/gmail.ts`).

- Token endpoint: `POST https://oauth2.googleapis.com/token`
- `id_token` payload decoded base64url middle segment, reads `.email`
- Comment:
  ```
  // id_token signature verification is skipped in the demo because the token
  // was just issued to us by Google over TLS on the token endpoint. Production
  // should still verify via JWKS (jose library) — defense in depth against TLS
  // downgrade / MITM corner cases.
  ```
- Test-ping: `GET https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${token}`
- Comment above test-ping:
  ```
  // Test-ping uses oauth2/v1/tokeninfo rather than a Gmail-specific endpoint
  // because our scope is send-only (gmail.send has no GET endpoints). This is
  // a consequence of the minimum-scope policy, not a shortcut — production
  // code requesting gmail.readonly would ping users.getProfile instead.
  ```
- Scopes (send-only):
  ```ts
  const GMAIL_SCOPES = [
    'openid',
    'email',
    'https://www.googleapis.com/auth/gmail.send',
    // NOTE: For Cashlo Phase 1 production, we'd also request gmail.readonly
    // to watch inboxes via Gmail Push (Pub/Sub). For the demo we never read
    // real Gmail — inbound leads come via /api/webhooks/gmail simulator.
    // Requesting only send here = minimum scope required by what the demo does.
  ]
  ```

### 4.6 Disconnect

`POST /api/oauth/${provider}/disconnect` — idempotent.

**Method: POST, not DELETE.** Disconnect is a verb action. DELETE would imply `/api/oauth/quickbooks/tokens/:id` URL shape — caller doesn't know the row's UUID and shouldn't need to.

```ts
await db.delete(oauth_token).where(and(
  eq(oauth_token.tenant_id, tenant.id),
  eq(oauth_token.provider, provider),
))
// Intentionally skipping provider-side token revocation.
// QBO: POST https://developer.api.intuit.com/v2/oauth2/tokens/revoke
// Gmail: POST https://oauth2.googleapis.com/revoke?token=...
// For a demo the row deletion is enough; sandbox tokens are harmless.
```

### 4.7 Key files

- `app/integrations/page.tsx` — ~60 lines
- `app/api/oauth/{qbo,gmail}/{start,callback,disconnect}/route.ts` — ~65 + ~65 + ~30 lines
- `lib/oauth/quickbooks.ts` — ~100 lines
- `lib/oauth/gmail.ts` — ~90 lines
- `components/integration-card.tsx` — ~50 lines
- `components/error-banner.tsx` — ~30 lines

Total ~450 lines for the OAuth pillar.

---

## 5. Pillar 3 — Webhooks + Side Effects

### 5.1 Screen behavior

`/webhooks`, single column. Server component queries `webhook_event where tenant_id = current order by received_at desc limit 10`.

**Top strip.** Two buttons: `Simulate QuickBooks invoice.paid` + `Simulate Gmail inbound lead`. Both fire `POST /api/demo/simulate/{provider}` then `router.refresh()`. Toast logic:
- Gmail success: `"Hot lead created — in production this SMS-bypasses quiet hours"` if `risk_score ≥ 75`, else `"New lead in inbox"`
- QBO success: `"invoice.paid logged"`
- On failure with `reason=tenant_unmapped` + `provider=quickbooks`: `"Connect QuickBooks first to route webhooks to this tenant."`
- On failure with `reason=tenant_unmapped` + `provider=gmail`: `"Connect Gmail first to route webhooks to this tenant."`
- On failure with `reason=webhook_failed`: `"Webhook request failed (status ${status})."`
- Unknown: `"Something went wrong. Check the console."`

**Table.** Four columns: relative time, provider, event type, expandable payload (`<details>`).

**Bottom block.** Static `<pre>` with endpoint URLs + curl example + link to `docs/webhooks.md`.

### 5.2 Receive endpoint pipeline (QBO)

```ts
export async function POST(req: Request) {
  const start = Date.now()
  try {
    const rawBody = await req.text()                        // byte-exact for HMAC
    const sig = req.headers.get('intuit-signature') ?? ''
    const tsHeader = req.headers.get('x-timestamp')

    if (tsHeader) {
      // Demo simulate sends x-timestamp. Real QBO does not — production replay
      // protection uses dataChangeEvent.publishedAt from the payload body.
      const ts = Number(tsHeader)
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60_000) {
        return new Response('stale', { status: 400 })
      }
    }
    if (!verifyIntuitSignature(rawBody, sig)) return new Response('invalid signature', { status: 401 })

    const payload = JSON.parse(rawBody) as QboWebhookPayload
    const { tenantId, reason } = await resolveTenantFromQboPayload(payload)
    if (!tenantId) {
      console.log(JSON.stringify({ event: 'webhook.unmapped', provider: 'quickbooks', reason }))
      return new Response(`tenant not found: ${reason}`, { status: 404 })
    }

    const idempotencyKey = crypto.createHash('sha256').update(rawBody).digest('hex')
    const eventType = extractQboEventType(payload)
    // extractQboEventType lives in lib/webhook-tenant.ts and returns
    // `${entity.name}.${operation.toLowerCase()}` (e.g. "Invoice.update")
    // from payload.eventNotifications[0].dataChangeEvent.entities[0],
    // falling back to 'unknown' when the path is missing. Multi-entity
    // payloads take the first entity only — acceptable for a demo log view.

    const inserted = await db.transaction(async (tx) => {
      const row = await tx.insert(webhook_event).values({
        tenant_id: tenantId, provider: 'quickbooks', event_type: eventType,
        idempotency_key: idempotencyKey, payload_json: payload,
      }).onConflictDoNothing().returning()
      if (row.length === 0) return null                     // duplicate → silent 200

      // QBO has no lead-creation side effect in the demo — log row is the artifact.
      // In production, invoice.paid webhook would:
      //   1. Update invoice.status = 'paid' in the invoices table
      //   2. Clear any pending Payment Risk Score recalculation for this invoice
      //   3. Enqueue a "held-until-8am" alert per brief §7 Invoice paid rule
      // See docs/webhooks.md for the full Phase 1 side-effect matrix.
      return row[0]
    })

    console.log(JSON.stringify({
      event: 'webhook.received', provider: 'quickbooks', tenant_id: tenantId,
      event_type: eventType, signature_valid: true,
      idempotency_key: idempotencyKey.slice(0, 8), duplicate: inserted === null,
      duration_ms: Date.now() - start,
    }))

    return new Response('ok', { status: 200 })
  } catch (err) {
    console.log(JSON.stringify({ event: 'webhook.error', provider: 'quickbooks', message: String(err), duration_ms: Date.now() - start }))
    return new Response('error', { status: 500 })
  }
}
```

### 5.3 Gmail handler (diff from QBO)

1. Signature header: `x-cashlo-signature` (custom for demo; `docs/webhooks.md` notes production reality is Pub/Sub OIDC JWT).
2. Tenant resolution: `resolveTenantFromGmailPayload` matches `oauth_token` by `metadata_json->>'email' = payload.to`.
3. Side effect inside the transaction:
   ```ts
   if (row.length === 0) return null
   const leadInput = buildLeadFromGmailPayload(payload, tenantId)
   const risk = computeLeadRiskScore(leadInput.message, leadInput.source)
   const [lead] = await tx.insert(leadTable).values({
     ...leadInput, risk_score: risk.score, risk_factors_json: risk.factors,
   }).returning()

   console.log(JSON.stringify({
     event: 'webhook.side_effect', provider: 'gmail', tenant_id: tenantId,
     action: 'lead.created', lead_id: lead.id,
     risk_score: risk.score, hot_lead: risk.score >= 75,
     duration_ms: Date.now() - start,
   }))
   return row[0]
   ```

### 5.4 Signature verification (`lib/webhook-signatures.ts`)

Three exports, all HMAC-SHA256 with length-guarded `timingSafeEqual` via `safeCompareB64` from `lib/crypto.ts`:

```ts
import { safeCompareB64 } from './crypto'

export function verifyIntuitSignature(rawBody: string, receivedSig: string) {
  const expected = crypto.createHmac('sha256', process.env.QB_VERIFIER_TOKEN!)
    .update(rawBody, 'utf8').digest('base64')
  return safeCompareB64(expected, receivedSig)
}

export function verifyGmailDemoSignature(rawBody: string, receivedSig: string) {
  const expected = crypto.createHmac('sha256', process.env.GMAIL_WEBHOOK_SECRET!)
    .update(rawBody, 'utf8').digest('base64')
  return safeCompareB64(expected, receivedSig)
}

export function signPayload(secret: string, rawBody: string) {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64')
}
```

### 5.5 Tenant resolution (`lib/webhook-tenant.ts`)

```ts
export async function resolveTenantFromQboPayload(payload: QboWebhookPayload) {
  const realmId = payload.eventNotifications?.[0]?.realmId
  if (!realmId) return { tenantId: null, reason: 'missing_realm_id' as const }
  const token = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.provider, 'quickbooks'), eq(oauth_token.realm_id, realmId)),
  })
  if (!token) return { tenantId: null, reason: 'realm_not_mapped' as const }
  return { tenantId: token.tenant_id, reason: null }
}

export async function resolveTenantFromGmailPayload(payload: GmailWebhookPayload) {
  const targetEmail = payload.to
  if (!targetEmail) return { tenantId: null, reason: 'missing_recipient' as const }
  const token = await db.query.oauth_token.findFirst({
    where: and(
      eq(oauth_token.provider, 'gmail'),
      sql`${oauth_token.metadata_json}->>'email' = ${targetEmail}`
    ),
  })
  if (!token) return { tenantId: null, reason: 'email_not_mapped' as const }
  return { tenantId: token.tenant_id, reason: null }
}
```

### 5.6 Simulate endpoints

Both simulate routes share the same shape: build a payload, sign with the provider's real secret, POST to the real webhook endpoint, map status to structured `reason`.

```ts
// app/api/demo/simulate/quickbooks/route.ts
export async function POST() {
  const tenant = await getCurrentTenant()
  const payload = buildSampleQboInvoicePaidPayload(tenant)
  const rawBody = JSON.stringify(payload)
  const signature = signPayload(process.env.QB_VERIFIER_TOKEN!, rawBody)

  const res = await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/quickbooks`, {
    method: 'POST',
    headers: {
      'intuit-signature': signature,
      'x-timestamp': String(Date.now()),
      'content-type': 'application/json',
    },
    body: rawBody,
  })
  return mapSimulateResponse(res)   // shared helper — see below
}
```

```ts
// app/api/demo/simulate/gmail/route.ts
export async function POST() {
  const tenant = await getCurrentTenant()
  const payload = buildSampleGmailInboundPayload(tenant)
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

  return mapSimulateResponse(res)
}

// shared helper (inlined or extracted; kept trivial)
async function mapSimulateResponse(res: Response) {
  if (res.status === 404) {
    const text = await res.text()
    const isUnmapped = /not_mapped|missing_recipient|missing_realm_id|tenant not found/.test(text)
    // 409 Conflict chosen over 400/404: the request is well-formed, but the
    // current app state (no connected oauth_token) conflicts with completing it.
    return Response.json(
      { ok: false, reason: isUnmapped ? 'tenant_unmapped' : 'unknown' },
      { status: 409 }
    )
  }
  if (!res.ok) return Response.json({ ok: false, reason: 'webhook_failed' }, { status: res.status })
  return Response.json({ ok: true })
}
```

Note: on Vercel the self-`fetch` is a same-region loopback; in local dev it hits `http://localhost:3000`. This deliberate HTTP round-trip is what makes the demo path byte-identical to a real provider's POST.

**Architectural invariant (locked):** the simulate endpoint knows nothing about side effects. Builds payload → signs with real secret → POSTs to real webhook endpoint. All business logic (verify, resolve, dedupe, insert, side effect) lives in the webhook handler. Demo path === production path byte-for-byte post-network.

### 5.7 Sample payloads (`lib/demo-payloads.ts`)

**`buildSampleQboInvoicePaidPayload(tenant)`** returns QBO's real `eventNotifications` shape. If tenant is not connected to QBO, payload uses a placeholder realm that fails `resolveTenantFromQboPayload` — simulate endpoint surfaces `tenant_unmapped` → toast reads "Connect QuickBooks first." Honest demo.

**`buildLeadFromGmailPayload(payload, tenantId)`** (referenced by `/api/webhooks/gmail` handler) also lives in `lib/demo-payloads.ts`. Returns `{ tenant_id, name, email, phone: null, message, source: 'gmail-webhook' }` — ready to pass into the lead insert.

**`buildSampleGmailInboundPayload(tenant)`** rotates through a pool of ≥8 realistic inbound messages matching the tenant's services. Minimum 3 in the pool are HOT (urgency keywords → score ≥ 75). Picker is biased 60/40 toward HOT to guarantee demo-narrative reliability:

```ts
function pickMessage(): SampleMessage {
  // Bias for demo narrative: 60% HOT, 40% general. Reclicks still produce variety.
  return Math.random() < 0.6
    ? hotPool[Math.floor(Math.random() * hotPool.length)]
    : generalPool[Math.floor(Math.random() * generalPool.length)]
}
```

Every call produces a different lead (random name → different `sha256(raw_body)`) so no dedupe.

### 5.8 `docs/webhooks.md` outline

1. **Why this doc exists** — one paragraph.
2. **Signature verification** — per-provider formats, raw-body-before-parse rule.
3. **Idempotency** — `sha256(raw_body)` rationale (QBO has no single event_id).
4. **Tenant resolution + failure modes.**
5. **Two architectural paths (ASCII diagram):**
   ```
   Production (real Gmail)
     Gmail inbox → users.watch() → Pub/Sub topic
                → HTTPS push with OIDC JWT
                → /api/webhooks/gmail (JWT verify)
                → side effect

   Demo (this repo)
     Simulate button → /api/demo/simulate/gmail (server-side, HMAC sign)
                    → /api/webhooks/gmail (HMAC verify)
                    → side effect
   ```
6. **Side-effect matrix** — `(provider × event_type)` table with demo vs production behavior.
7. **Retry & backoff** — QBO exponential up to 24h, Pub/Sub up to 7 days. Demo relies on idempotency, no retry simulation.

Target length: 300–350 lines.

### 5.9 Risk-score algorithm (`lib/risk-score.ts`)

Single pure function used by seed (for `risk_factors_json` on seeded leads) and by the Gmail webhook handler (for inbound-lead scoring).

```ts
export type RiskFactor = { label: string; weight: number }
export type RiskScoreResult = { score: number; factors: RiskFactor[] }

const URGENCY_RE  = /urgent|emergency|leaking|leak|flood|burst|broken/i
const SAMEDAY_RE  = /today|tonight|right now|asap|right away/i
const PRICING_RE  = /quote|estimate|price|cost|how much/i

export function computeLeadRiskScore(message: string, source: string): RiskScoreResult {
  const factors: RiskFactor[] = [{ label: 'baseline', weight: 50 }]
  let score = 50

  if (URGENCY_RE.test(message))  { factors.push({ label: 'urgent keywords detected', weight: +30 }); score += 30 }
  if (SAMEDAY_RE.test(message))  { factors.push({ label: 'same-day intent',          weight: +15 }); score += 15 }
  if (PRICING_RE.test(message))  { factors.push({ label: 'pricing inquiry',          weight: -5  }); score -= 5  }
  if (source === 'gmail-webhook'){ factors.push({ label: 'inbound email channel',     weight: +5  }); score += 5  }

  return { score: Math.max(0, Math.min(100, score)), factors }
}
```

**Canonical values:**
- Baseline: 50
- Urgency (regex above): +30
- Same-day intent: +15
- Pricing inquiry: −5
- Source `'gmail-webhook'`: +5
- Clamp: `[0, 100]`
- **HOT threshold:** `score >= 75` (used for the red badge + SMS-bypass toast; matches brief §7).

Tests in `lib/risk-score.test.ts` assert absolute values (e.g. same-day-only → 65), not relative deltas.

### 5.10 Definition of "done" for webhook pillar

- Simulate QBO button → row in table ≤500ms after click
- Simulate Gmail button → row in table + new lead in `/inbox` with correct risk score + factors tooltip + red HOT badge if ≥75
- Two clicks in a row → two distinct rows (different random payloads)
- curl'd duplicate payload → 200 + no second row
- curl'd bad-signature → 401 + no row

### 5.11 Key files

- `app/webhooks/page.tsx` — ~80 lines
- `app/api/webhooks/{qbo,gmail}/route.ts` — ~90 + ~110 lines
- `app/api/demo/simulate/{qbo,gmail}/route.ts` — ~40 lines each
- `lib/webhook-signatures.ts` — ~60 lines
- `lib/webhook-tenant.ts` — ~50 lines
- `lib/demo-payloads.ts` — ~80 lines
- `lib/risk-score.ts` — ~50 lines (shared with inbox)

Total ~600 lines + 300-line `docs/webhooks.md`.

---

## 6. Cross-cutting — Landing, Layout, Crypto, Errors, Testing, Operations, Budget, Scope Cuts

### 6.1 Landing page

Server component. H1 + subhead + three `<Link>` cards + footer (GitHub repo + Loom walkthrough links, env-var-driven). No auth, ~40 lines.

### 6.2 Root layout + tenant plumbing

**`app/layout.tsx`** (server):
1. `tenant = await getCurrentTenant()` — resolves from cookie or falls back to first tenant
2. `allTenants = db.query.tenant.findMany({ orderBy: asc(created_at) })`
3. Wraps children in `<TenantProvider value={{ current: tenant, all: allTenants }}>`
4. Top bar: left wordmark `Cashlo Integration Demo`, right `<TenantSwitcher>`

**`getCurrentTenant()` fallback behavior.** Lives in `lib/tenant.ts`, server-only:
1. Read `tenant_id` cookie.
2. If present and matches a row: return that row.
3. If present but no matching row: `cookies().delete('tenant_id')` (stale cookie clear), fall through to step 4.
4. Fallback: `SELECT * FROM tenant ORDER BY created_at ASC LIMIT 1`. Return it **without writing the cookie back** — the cookie is only ever set via `POST /api/tenant/current` from the switcher. Keeps the default stateless until the user expresses a preference.
5. If zero tenants exist (unreachable post-seed): throw `new Error('No tenants exist — run npm run db:seed')`. Caller (layout) lets Next's error boundary render the "Something broke" card.

Webhook tenant routing never calls `getCurrentTenant()` — it resolves via `realm_id` / `metadata_json->>'email'` on `oauth_token`, so a browser without a cookie never contaminates webhook routing.

**`lib/tenant-context.tsx`** — `'use client'`. `createContext` + `useTenant()`.

**`components/tenant-switcher.tsx`** — `'use client'`. shadcn `<Select>`. On change:
```ts
await fetch('/api/tenant/current', { method: 'POST', body: JSON.stringify({ tenant_id: newId }) })
router.refresh()
```

`POST /api/tenant/current`: validate existence, set `tenant_id` cookie (HttpOnly, SameSite=Lax, session scope), 204.

### 6.3 Crypto (`lib/crypto.ts`)

```ts
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const KEY = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? '', 'base64')
if (KEY.length !== 32) {
  throw new Error(
    'TOKEN_ENCRYPTION_KEY must be base64-encoded 32 bytes. ' +
    'Generate with: openssl rand -base64 32'
  )
}

// Production: rotate via versioned key IDs (KEY_V1, KEY_V2, ...) in a secret
// manager. Demo uses a single env-injected key — good enough for sandbox
// tokens, explicitly not production-grade.

export function encrypt(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', KEY, iv)
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${iv.toString('base64url')}.${Buffer.concat([enc, tag]).toString('base64url')}`
}

export function decrypt(blob: string): string {
  const [ivB64, payloadB64] = blob.split('.')
  const iv = Buffer.from(ivB64, 'base64url')
  const payload = Buffer.from(payloadB64, 'base64url')
  const ciphertext = payload.slice(0, -16)
  const tag = payload.slice(-16)
  const decipher = createDecipheriv('aes-256-gcm', KEY, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}
```

~40 lines. Boot-time key validation. AES-256-GCM, fresh IV per encrypt, GCM tag stored inline.

**Two `safeCompare` helpers.** `lib/crypto.ts` additionally exports:
```ts
// for HMAC signatures (base64-encoded)
export function safeCompareB64(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'base64'), bufB = Buffer.from(b, 'base64')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}
// for opaque strings like OAuth state (raw UTF-8 bytes)
export function safeCompareUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8'), bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}
```
`lib/webhook-signatures.ts` imports `safeCompareB64`. OAuth callbacks import `safeCompareUtf8`. Different encodings, same shape.

### 6.4 Error handling conventions

Five surfaces:
1. **OAuth callback → banner.** 5 enumerated query params; `<ErrorBanner>` switch-renders + dismiss via `router.replace('/integrations')`.
2. **Inbox stream → inline banner.** NDJSON `{type:'error', retryable}`; 429/5xx → Retry button preserves partial text unsaved; 4xx → no retry.
3. **Webhook simulate → toast.** Structured `reason` → toast text map (Section 5.1).
4. **Server-thrown unexpected.** Try/catch → `event: 'route.error'` log → 500 with opaque body. Comment in each handler: `// 500 body is intentionally opaque — debug via structured logs.`
5. **React render errors → error boundary.** `app/error.tsx` (global) + `app/inbox/error.tsx` (local, isolates `<ReplyPanel>` crashes from the top bar + tenant switcher). Both are `'use client'` components with `{ error, reset }` props; render a minimal "Something broke" card with `error.message` + a `Reset` button wired to `reset()`. Without these, a render throw during a live Loom becomes a white screen of death at the worst possible moment. ~20 lines each.

```ts
// app/error.tsx
'use client'
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="p-8 max-w-md">
      <h2 className="text-lg font-semibold">Something broke.</h2>
      <p className="text-sm text-muted-foreground mt-2">{error.message}</p>
      <button onClick={reset} className="mt-4">Reset</button>
    </div>
  )
}
```

### 6.5 Testing

**`lib/webhook-signatures.test.ts`** (4 cases):
- `signPayload` produces expected HMAC against known-good vector
- `verifyIntuitSignature` true on valid pair
- `verifyIntuitSignature` false on one-char-mutated sig
- `verifyIntuitSignature` false on truncated sig (length mismatch → safe early return)

**`lib/risk-score.test.ts`** (6 cases):
- Baseline `message="hi"` → score 50
- Urgent keyword `"emergency burst pipe"` → score 80
- Same-day keyword only → +15
- Pricing keyword → −5
- Source `'gmail-webhook'` → +5
- Clamping: never drops below 0

Total 10 assertions. `npm test` runs Vitest. No mocks. Tests colocated (`lib/*.test.ts`). Optional `.github/workflows/test.yml`.

### 6.6 Operations

**`.env.example`:**
```
# App
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Database (Supabase: pooler for runtime, direct for migrations)
DATABASE_URL=         # port 6543
DIRECT_URL=           # port 5432, migrations only

# Anthropic
ANTHROPIC_API_KEY=

# Token encryption (32 random bytes, base64)
# Generate: openssl rand -base64 32
TOKEN_ENCRYPTION_KEY=

# QuickBooks sandbox — register at https://developer.intuit.com/app/developer/dashboard
QB_CLIENT_ID=
QB_CLIENT_SECRET=
QB_VERIFIER_TOKEN=    # for webhook HMAC, NOT the same as client_secret

# Google OAuth — https://console.cloud.google.com/apis/credentials (Testing mode)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# Gmail webhook (HMAC stand-in for demo; real Gmail uses Pub/Sub OIDC)
GMAIL_WEBHOOK_SECRET=
```

**Deploy workflow:**
1. Local: `cp .env.example .env.local` → fill → `npm run db:migrate` → `ALLOW_RESEED=true npm run db:seed` → `npm run dev`
2. Register redirect URIs in Intuit + Google dashboards (localhost + final Vercel URL)
3. Vercel dashboard env vars (everything except `NEXT_PUBLIC_APP_URL` which is the Vercel URL)
4. `DIRECT_URL=<prod> npm run db:migrate` (once)
5. `vercel --prod`
6. `DIRECT_URL=<prod> ALLOW_RESEED=true npm run db:seed` (once)

**Seed guard.** `scripts/seed.ts` refuses to run without `ALLOW_RESEED=true`:
```ts
if (!process.env.ALLOW_RESEED) {
  throw new Error(
    'Refusing to seed without explicit ALLOW_RESEED=true. ' +
    'This script truncates tables — confirm intent.'
  )
}
```
Intent-based rather than `NODE_ENV`-based: doesn't lie about environment, and the reviewer reads "he prevents accidental re-seed by requiring explicit intent, not by assuming `NODE_ENV`."

**NPM scripts:**
```
dev              next dev
build            next build
start            next start
db:migrate       drizzle-kit migrate
db:generate      drizzle-kit generate
db:seed          tsx scripts/seed.ts
test             vitest run
test:watch       vitest
```

No monorepo. No Docker. `npm` only.

### 6.7 Time budget

| Block | Hours |
| :-- | :-- |
| Scaffold (Next.js, Tailwind, shadcn, Drizzle, schema, initial migration, layout + TenantProvider + Switcher) | 1.25 |
| Seed script + brand-voice .md files + cache-guard | 1.0 |
| Inbox UI (page + LeadListItem + RiskBadge + ReplyPanel) | 1.0 |
| Claude streaming route + NDJSON + persistence + honest cost label | 1.25 |
| QuickBooks OAuth (start + callback + lib + test-ping + refresh + crypto) | 1.5 |
| Gmail OAuth (start + callback + lib + id_token parse + scope minimization) | 1.25 |
| Integrations page (3 cards, error banner, disconnect) | 0.5 |
| Webhooks page + table + simulate buttons + curl block | 0.5 |
| Webhook receive routes + signature lib + tenant resolver + idempotency + atomic tx + logs + risk-score | 1.25 |
| Simulate endpoints + demo-payloads (biased HOT pool) | 0.5 |
| 2 tests (signatures + risk-score) | 0.5 |
| `docs/webhooks.md` | 0.75 |
| README + `.env.example` + deploy to Vercel + final smoke | 0.75 |
| **Total** | **12.0** |

Honest ceiling. Original spec's "8h" was under-quoted once we counted quality signals (crypto, HMAC, test-ping, cache guard, structured logging, docs).

### 6.8 Scope cuts (signal via comments)

The `// Production:` prefix is **semantically canonical** — it marks an intentional scope cut with a documented production upgrade path, not just an explanatory comment. Other comments (Gmail scope minimization rationale, `x-timestamp` production note, etc.) are written without the `// Production:` prefix so the canonical list stays precise.

`grep -rn "// Production:" .` returns exactly **7** hits:
1. `lib/oauth/gmail.ts` — Pub/Sub + inbox watch production path
2. `lib/oauth/quickbooks.ts` — sandbox→prod swap point
3. `app/api/oauth/quickbooks/disconnect/route.ts` — provider revoke endpoint
4. `app/api/oauth/gmail/disconnect/route.ts` — provider revoke endpoint
5. `app/api/webhooks/quickbooks/route.ts` — side-effect matrix pointing to docs
6. `app/api/webhooks/gmail/route.ts` — Pub/Sub OIDC JWT production path
7. `lib/crypto.ts` — key rotation / versioned keys

Together they form a "tour of intentional cuts" a reviewer can trace with one grep.

### 6.9 README outline (`README.md`)

Scannable in 30 seconds. Six headings, no screenshots (those live in the Upwork proposal + Loom):

```
# Cashlo Integration Demo
## Live demo + Loom
## Stack
## What this proves (3 pillars)
## Local setup (4 steps)
## How the pieces fit together (one-paragraph architecture)
## Not in scope (deliberate cuts)
```

Local setup section is the 4-step workflow from §6.6 steps 1–4. "Not in scope" mirrors §1.2 + points to `docs/webhooks.md` for the fullest production-delta treatment. One note in the setup section: "Re-run `npm run db:seed` (with `ALLOW_RESEED=true`) after editing `seeds/brand-voice/*.md` — the cache-prefix token count is validated at seed time."

### 6.10 Invariants that must hold post-build

1. Demo path === production path from network boundary inward. Simulate endpoints are thin adapters.
2. No secrets in client bundle. Only `NEXT_PUBLIC_APP_URL` is public.
3. No `db:push`. All schema changes via `drizzle-kit generate` → committed SQL → `db:migrate`.
4. No hardcoded tenant IDs. `getCurrentTenant()` is the only way.
5. No plaintext tokens anywhere — all writes go through `encrypt()`, all reads through `decrypt()`.
6. `cache_read_input_tokens > 0` on second reply for the same tenant within 5 minutes. If 0 → cache guard missed something → fail loud before demo.
7. All 7 `// Production:` comments present. `grep -rn "// Production:" .` returns exactly 7 hits (list in §6.8).
8. Zero in-source deferrals. `grep -rn "TODO\|FIXME\|XXX" app/ lib/ components/ scripts/ db/` returns zero hits. All intentional scope cuts are marked with `// Production:` instead (documented upgrade path, not accidental leftover).

---

## Appendix A — Decision rationale (Q1–Q10)

Each entry preserves: (a) alternatives actually considered, (b) what made the winning option win, (c) key additions contributed during the round (often from the operator, reflecting real shipping experience).

### Q1 — Scope

- **Alternatives**: (A) Full build — Claude + QBO + Gmail + webhooks. (B) 5h cut — skip Gmail. (C) Full + Outlook as disabled "Coming soon" card.
- **Decision**: A with C's Outlook treatment (real QBO + real Gmail + disabled Outlook card).
- **Why**: The client's "How to Apply" question #3 explicitly lists "QuickBooks, Gmail, or Anthropic APIs specifically." Skipping Gmail leaves one of the three questions unanswered. Gmail OAuth is the same shape as QBO (standard OAuth 2.0 authorization code), so the marginal ~1.5h cost buys a direct answer to a question the client asked.

### Q2 — Tenant identification on the wire

- **Alternatives**: (A) HTTP-only cookie set by `/api/tenant/current`, mirrored to localStorage for dropdown rendering. (B) `X-Tenant-Id` header sent by client from localStorage. (C) URL path prefix `/t/[tenantId]/inbox`.
- **Decision**: A simplified — cookie only, no localStorage.
- **Why**: Next.js App Router has first-class `cookies()` helper for server reads. localStorage is redundant (server can't read it) and creates sync bugs across cookie ↔ localStorage. Dropdown reads current tenant from `<TenantProvider>` context populated by server layout; switch → `POST /api/tenant/current` → server sets cookie → `router.refresh()` → layout re-reads → whole tree re-renders with new data. One storage, one re-render path, zero sync bugs.
- **Key addition**: OAuth callbacks also read `tenant_id` from cookie — no need to round-trip it through the OAuth `state` param.

### Q3 — OAuth identifier display

- **Alternatives**: (A) Free identifiers — QBO `realmId`, Gmail email from `id_token`. (B) One follow-up API call per provider — QBO `companyinfo`, Gmail still free. (C) Heavier post-connect (invoice count, unread count).
- **Decision**: B.
- **Why**: Upgrades demo from "I did the OAuth handshake" to "I authenticated AND called the QuickBooks API" — which is what the client is hiring for. ~30 extra minutes. Side effect worth it: forces us to implement the token-refresh helper + crypto integration, which are production-shape signals in their own right.
- **Key additions**:
  - Gmail authorize URL must force `prompt=consent` + `access_type=offline` together, else Google omits `refresh_token` on re-consent — silent footgun after 1h.
  - Gmail identifier parsed from `id_token` JWT payload (free, no extra call) with signature-verification **deliberately skipped + commented** (TLS-issued server-to-server, not attacker-controlled).
  - `display_name` denormalized column + `metadata_json` for extensibility (not schema churn per provider).
  - AES-GCM token encryption at rest from the start (not plaintext) — reviewer opens `lib/crypto.ts` and sees storage done right.

### Q4 — Streaming protocol

- **Alternatives**: (A) Raw `ReadableStream` plain text + separate `GET` for usage metadata. (B) SSE / NDJSON framing — two round-trips become one. (C) Vercel AI SDK `useCompletion` hook.
- **Decision**: B — specifically NDJSON, not SSE.
- **Why SSE lost**: Overhead for no benefit here. SSE's `event:` / `retry:` / `id:` fields are unused; `EventSource` adds client complexity over `fetch` + `reader.read()`. NDJSON is also curl-debuggable on-demo.
- **Why Vercel AI SDK lost**: Hides the Anthropic SDK behind an abstraction — client hiring us to demonstrate Anthropic SDK experience shouldn't see `ai` + `@ai-sdk/anthropic` in `package.json`. Also adds two deps for a 4-screen demo.
- **Why B won**: One request carries both token deltas and final usage. Three event types locked as fixed contract (`delta` / `done` / `error`). `firstTokenMs` and `totalMs` measured **server-side** — accurate on bad hotel wifi during Loom; client-side timing would include network jitter visible to the viewer.
- **Key additions**: `error` event with `retryable` boolean (429/5xx → Retry button that preserves partial text; 4xx → no retry), `AbortController` wired to `req.signal` (client navigates away mid-stream → Claude stops burning tokens), single-writer persistence on `done` only (not partial, not client-side), file split: route handler + `lib/claude.ts` + `lib/ndjson.ts` (reusable for future streaming endpoints).

### Q5 — Prompt caching correctness

- **Alternatives**: (A) Per-tenant brand-voice guide inflates cached system block past Anthropic's **1024-token minimum**. (B) Generic "Cashlo reply engine" preamble, cached across all tenants. (C) Don't hit threshold, relabel UI honestly.
- **Decision**: A.
- **Why this matters (the silent failure)**: Anthropic's Sonnet prompt caching has a hard 1024-token floor. Blocks below that are silently not cached and `cache_read_input_tokens` stays at `0` forever. The original prototype_spec.md's ~150-token system prompt would have produced `cache_read: 0` on every call — demo narrative "look, 1180 tokens cached" would be a lie.
- **Why A beat B**: Per-tenant guides are what a real Cashlo customer would configure in settings — the demo artifact *is* the product. B's generic preamble feels like demo scaffolding; sophisticated clients notice.
- **Key additions**:
  - Default 5-min TTL: Loom recording must go first-click → second-click in <3 min to land the cache hit reliably. Extended-TTL beta explicitly cut to keep the SDK call surface minimal and portable across any API key.
  - **Honest cost math**: Sonnet 4.6 is $3/M input → $0.30/M cached read. Difference per 1180-token prefix is ~$0.003/call, not $0.015 I had initially drafted. Operator caught the 10× error; UI label and README use real numbers.
  - **Fail-loud cache guard** (`lib/claude-cache-guard.ts`): runs in seed, throws with the offending filename if composed prompt < 1024 tokens. Cannot accidentally ship a demo with `cache_read: 0`.
  - `tenant.brand_voice_md` column stores markdown. Brand-voice files live at `seeds/brand-voice/*.md` — diffable in PRs, editable without touching code, product-shape artifact a reviewer can open.

### Q6 — Webhook quality signals

- **Alternatives**: (A) Accept-and-log minimum. (B) Production-shape: HMAC verify + idempotency + tenant routing. (C) B + retry persistence + background workers.
- **Decision**: B.
- **Why**: Client explicitly lists webhooks as one of three skills evaluated. Every check (raw-body HMAC, timing-safe compare, timestamp window, idempotency key, tenant routing) is a specific thing junior devs get wrong on webhooks. A reviewer scanning `app/api/webhooks/quickbooks/route.ts` sees those checks in the first 40 lines and forms an opinion instantly.
- **Key additions**:
  - **Raw body → verify → parse order** (not parse → verify): protects against JSON-parser DoS on malicious payloads.
  - **Length-guarded `timingSafeEqual`** (`crypto.timingSafeEqual` throws on length mismatch, so wrap with length check first).
  - **Real Intuit `intuit-signature` format**: base64 HMAC-SHA256 using the **Verifier Token** (not `client_secret` — different app-settings value). Reviewer sees specific-knowledge signal, not generic HMAC.
  - **Idempotency via `sha256(raw_body)`** rather than event_id: QBO payloads are batches of `eventNotifications[]` with per-entity timestamps — no single event_id to key on. `sha256(raw_body)` is provider-agnostic.
  - **Tenant resolution in its own helper** (`lib/webhook-tenant.ts`) with explicit `reason` failure codes — visible multi-tenant routing, not implicit.
  - **Simulate endpoint signs server-side** with the real secret and POSTs to the real webhook endpoint. Secret never touches the client. Demo path === production path byte-for-byte post-network.
  - **Gmail webhook `// NOTE:` comment** — production reality is Pub/Sub OIDC JWT, not HMAC. We use HMAC for demo symmetry; comment proves we know the real path.
  - **Structured JSON logs** inline (`console.log(JSON.stringify({ ... }))`) — no pino/winston dep, but Vercel logs are grep-able.

### Q7 — Webhook side effects

- **Alternatives**: (A) Passive log only. (B) Gmail simulate creates a lead in inbox + runs risk scoring; QBO simulate logs only. (C) B + live UX update via polling/SSE.
- **Decision**: B.
- **Why**: Converts three isolated demos into one 90-second narrative for Loom: click Simulate Gmail → webhook arrives → new lead in `/inbox` (with HOT badge if ≥75) → click Generate Reply → Claude streams with cache hit. One continuous story across all three pillars. C's polling adds perceived value only for real-time use cases, not for a demo where the user is the one clicking.
- **Why QBO stays logging-only**: We have no invoices UI for `invoice.paid` to affect; adding fake invoice state to have something to mutate would be scope creep. The log row *is* the artifact for QBO; a code comment telegraphs the real side-effect matrix.
- **Key additions**:
  - **Atomic transaction** around `webhook_event + lead` insert. If lead insert fails, webhook_event rolls back — on provider retry, `sha256(raw_body)` would otherwise dedupe and the lead would never be created (orphan state).
  - **Hot-lead badge** on `/inbox` list when `score ≥ 75` + toast on `/webhooks` page saying "in production this SMS-bypasses quiet hours" — §7 of the brief awareness telegraphed through UI and toast copy.
  - **`risk_factors[]` tooltip** on risk badge (`baseline 50 + urgency +30 + same-day intent +15 + inbound channel +5 = 82`). Client DNA™ signal — proprietary scoring should be inspectable, not black-box LLM.
  - **Paired `webhook.side_effect` structured log** alongside `webhook.received` — reviewer greps `webhook.` and sees the full chain.
  - **QBO handler comment** lists the three production behaviors (update invoice.status, clear Payment Risk recalc, enqueue held-until-8am alert) — three levels of awareness via one comment.

### Q8 — OAuth hygiene

- **Alternatives**: (A) Demo shortcut — no state, no consent-denial handling, happy path only. (B) Production-shape minimum — state + consent-denial + redirect URI strategy. (C) B + Gmail scope minimization + post-exchange token test-ping.
- **Decision**: C.
- **Why each piece**:
  - **State parameter**: non-negotiable in 2026; skipping = red flag.
  - **Consent-denial handling**: ~10 lines; covers the most common error during demo recording (user misclicks the first time).
  - **PKCE for Google**: mandatory-looking-good per OAuth 2.1; reviewer sees `code_verifier`/`code_challenge` and knows we read current guidance.
  - **Scope narrowing** (drop `gmail.readonly`, keep only `openid email gmail.send`): privacy posture signal. Demo only ever sends — requesting readonly would be overreach. Code comment explains this *is* the production Phase-1 caveat.
  - **Post-exchange test-ping**: catches "token issued but invalid" edge cases; user sees inline error instead of `✓ Connected` followed by silent failure on first API call. For QBO, the test-ping *is* the `companyinfo` call from Q3 — single API call, double duty.
- **Key additions**:
  - **State value is random 32-byte nonce** (not HMAC-signed — unnecessary with HttpOnly + SameSite=Lax cookie; random unguessability is the security).
  - **State + PKCE verifier in one scoped cookie** (`path: '/api/oauth'`) — one SET, one READ, one DELETE.
  - **`finally` cleanup** of state cookie regardless of callback outcome — stale cookie would cause confusing mismatches on retry.
  - **5 enumerated error codes** in URL query param (`denied`, `state_mismatch`, `token_invalid`, `provider_error`, `connected=<provider>`) — URL-debuggable during Loom, unit-testable, single `<ErrorBanner>` switch.
  - **Intuit requires exact-match redirect URIs** (no wildcards) — register both `localhost:3000` and final Vercel URL. `NEXT_PUBLIC_APP_URL` composes at runtime; **preview deploys don't do OAuth** (disabled-with-tooltip on preview builds).

### Q9 — DB layer + seeding + first-boot bootstrap

- **Alternatives (ORM)**: Drizzle / Prisma / raw SQL / Supabase JS client.
- **Alternatives (seed mechanism)**: SQL file / Node script / Prisma seed / Supabase dashboard.
- **Alternatives (first-boot)**: Layout defaulting / middleware writing cookie / 307 redirect to set cookie.
- **Decision**: Drizzle + `postgres-js` driver + TypeScript seed script + layout-level defaulting without cookie-write.
- **Why**:
  - Drizzle is current-generation (2024–2026), schema-as-code in TS, types auto-derived; migrations produce committed SQL files a reviewer can diff. Prisma is equally fine but adds a separate DSL and heavier runtime.
  - `postgres-js` (not `node-postgres`) is the Supabase-canonical driver and first-class with Drizzle.
  - Layout defaulting is cleanest — no "mystery cookie" on first visit. Cookie exists only when user has expressed a choice via the switcher.
- **Key additions**:
  - **`prepare: false`** on `postgres()` is **required** for Supabase transaction pooler — without it, prepared statements break through pgbouncer.
  - **Split connection strings**: `DATABASE_URL` (pooler port 6543, runtime queries, serverless-safe) vs `DIRECT_URL` (direct port 5432, migrations only — pooler doesn't handle DDL). Both in `.env.example`.
  - **`getCurrentTenant()` single helper**: one file, server-only, stale-cookie cleanup inline, throws "run `npm run db:seed`" on empty DB.
  - **Seed prod-guard**: originally `NODE_ENV === 'production'` check, **later changed to `ALLOW_RESEED=true`** (Section 6 flag) — intent-based rather than environment-based, no jankiness of `NODE_ENV=development` workaround in deploy docs.
  - **Markdown brand-voice files** (not inline TS strings) — diffable in PRs, editable without touching code, product-shape artifact.
  - **Migrations committed in `drizzle/`**, applied locally against `DIRECT_URL` before deploy (**not** in Vercel build command — build stays fast and doesn't need `DIRECT_URL` in build-env).

### Q10 — Remaining locks (7 sub-decisions)

All accepted with operator-added details:

- **10a — Token encryption at rest**: Hand-rolled `node:crypto` AES-256-GCM. 32-byte key from `TOKEN_ENCRYPTION_KEY` env (base64). Fresh 12-byte IV per encrypt. Storage: `base64url(iv).base64url(ciphertext+tag)`. Skips `iron-session`/`jose` deps. **Added**: boot-time key-length validation that throws with the `openssl rand -base64 32` hint — fails at module load, not at first OAuth callback.
- **10b — Testing scope**: Two Vitest files (signatures + risk-score), 10 assertions total. No integration tests, no mocks, no browser tests. Tests colocated with source.
- **10c — Next.js dynamic convention**: `export const dynamic = 'force-dynamic'` on every route handler that reads cookies / calls Anthropic / touches external APIs. Locked as spec convention so the implementation plan can't silently miss any.
- **10d — `.env.example` structure**: 11 variables, with **source URLs as comments** (`# register at https://developer.intuit.com/...`). Saves a browser-tab lookup for setup.
- **10e — Error UI states**: enumerated per screen (empty inbox, stream-error retry matrix, 5 OAuth banner codes, webhook toast reason map).
- **10f — README outline**: 6 headings, scannable in 30s, no screenshots in the repo (those live in the Upwork proposal + Loom).
- **10g — `docs/webhooks.md` outline**: ~300 lines. Signature verification model, idempotency rationale, tenant resolution failure modes, Gmail Pub/Sub-vs-HMAC **ASCII diagram** (operator addition — two 4-line blocks side-by-side beat any paragraph), side-effect matrix table, retry/backoff references.

---

### Design-review-round changes (section-by-section)

Beyond the Q1–Q10 rationale above, the body of the spec incorporates targeted flags raised during per-section approval:

- **§1** — `lib/tenant-context.tsx` split from `lib/tenant.ts`; `components/` folder with 8 client components; root-level configs visible in tree; inbox selection via `?lead=<id>` searchParam (not nested route).
- **§2** — Gmail `prompt=consent` + `access_type=offline` flagged on authorize URL (refresh_token footgun); structured-vs-prose role split documented; `onConflictDoUpdate` pattern locked for reconnect (in-place update preserves `id` + `created_at`).
- **§3** — `lib/leads.ts` added for tenant-scoped queries; `drafting` dropped from `reply_status` enum (streaming persists only on success — cleaner than defensive warning path); `error.retryable` matrix (429/5xx vs 4xx) on banner; Regenerate button documented as pitch instrument (triggers cache-hit demo moment), not UX affordance.
- **§4** — `QBO_ENV` env var removed (no consumer, swap-point in code comment instead); Gmail test-ping endpoint tied to scope-narrowing policy via comment; Disconnect is POST-not-DELETE (verb action, not resource operation).
- **§5** — `mapSimulateResponse` with structured `reason` field (not generic ok:false); `x-timestamp` validation made optional with production note (real Intuit doesn't send it); symmetric Gmail `tenant_unmapped` surfacing; demo-payloads pool ≥8 messages with 60/40 HOT bias to guarantee demo narrative.
- **§6** — `app/error.tsx` + `app/inbox/error.tsx` as 5th error-handling pattern (white-screen guard during Loom); `ALLOW_RESEED=true` explicit intent flag replaces `NODE_ENV` bypass; **7** canonical `// Production:` hits (list in §6.8); invariant #8 added (zero `TODO|FIXME|XXX` in source).

### Spec-reviewer-round fixes (all applied)

Second-pass review by `spec-document-reviewer` subagent flagged and verified-fixed: concrete Anthropic SDK iteration pattern (`for await` + `finalMessage()` + `Anthropic.Messages.Usage` typed import); `lib/db.ts` wiring shown; `safeCompareB64` / `safeCompareUtf8` split in `lib/crypto.ts`; QBO simulate code shown symmetrically to Gmail's; `OAuthError` class defined in `lib/oauth/errors.ts`; Gmail callback diff-from-QBO specified; test files added to tree; `getCurrentTenant()` 5-step fallback specified; "Transactionally" → "Atomically" in §3.4; `extractQboEventType` + `buildLeadFromGmailPayload` defined; risk-score algorithm consolidated in §5.9 with regex constants + weights + threshold; `metadata_json` per-provider shape declared; wordmark-vs-branding clarification; README outline §6.9 added.

## Appendix B — Environment variables reference

See §6.6 (`.env.example`) above.

## Appendix C — Line count summary

| Area | Lines |
| :-- | :-- |
| Pillar 1 (Inbox + Claude) | ~330 |
| Pillar 2 (OAuth + Integrations) | ~450 |
| Pillar 3 (Webhooks + Side Effects) | ~600 |
| Cross-cutting (layout, crypto, tests, landing) | ~250 |
| Total code | ~1,630 lines |
| Plus `docs/webhooks.md` | ~300 lines |

---

**End of spec.**
