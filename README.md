# Cashlo Integration Demo

A focused 4-screen Next.js prototype built as a proof-of-work for the Cashlo.ai Upwork pitch. Three integration skills demonstrated in roughly 90 seconds of a Loom walkthrough:

- **Claude streaming AI replies** — Sonnet 4.6 with prompt caching, real `cache_read_input_tokens > 0` on a second click within 5 minutes.
- **Real OAuth 2.0** to QuickBooks sandbox and Gmail (Testing mode). Tokens AES-256-GCM encrypted at rest.
- **HMAC-verified webhooks** with `sha256(raw_body)` idempotency and multi-tenant routing.

**Live demo:** <https://cashlo-integration-demo.vercel.app>
**Loom walkthrough:** *(replace after recording)*

## Stack

Next.js 14 (App Router) · TypeScript · Tailwind · Supabase Postgres + Drizzle ORM + `postgres-js` · Anthropic SDK · Vitest · Vercel.

## What this proves (3 pillars)

1. **Claude Sonnet 4.6 streaming** via NDJSON with `cache_control: { type: "ephemeral" }` on a per-tenant brand-voice system prefix (≥2048 tokens, validated at seed time by `lib/claude-cache-guard.ts` so a mis-configured tenant fails loud before demo). Token-usage stats rendered live in the UI from the real Anthropic response. **Bring-your-own-key model:** each visitor pastes their own Anthropic key into the inbox header; it's stored in an HttpOnly, AES-256-GCM-encrypted session cookie (`lib/session-key.ts`) and read per-request — the shared demo never charges the owner's Anthropic account. New route `POST /api/anthropic-key` sets and `DELETE` clears the cookie.
2. **Full OAuth 2.0** — state nonce + PKCE (Gmail) in one scoped HttpOnly cookie, post-exchange test-ping for both providers (QBO `companyinfo`, Gmail `tokeninfo`), `onConflictDoUpdate` upsert pattern on reconnect (preserves row `id` and `created_at`). Tokens encrypted with AES-256-GCM + fresh 12-byte IV per encrypt.
3. **Webhook receivers** — raw-body HMAC verify BEFORE JSON parse, `timingSafeEqual` with length guard, tenant resolved server-side from `realm_id` / `metadata_json->>'email'`, atomic transaction wraps `webhook_event` + `lead` insert so provider retries never produce orphan state. Structured `webhook.received` + `webhook.side_effect` JSON logs for observability. Simulate endpoints sign with the real secret and POST to the real webhook endpoint — demo path is byte-identical to production post-network.

See [`docs/webhooks.md`](docs/webhooks.md) for signature + idempotency + side-effect matrix + production-vs-demo diagram.

## Local setup (4 steps)

1. Copy env template and fill in secrets:
   ```bash
   cp .env.example .env.local
   # edit .env.local — see comments in .env.example for where to grab each value
   # generate TOKEN_ENCRYPTION_KEY via: openssl rand -base64 32
   ```
2. Apply migrations against your Supabase project (uses `DIRECT_URL`, port 5432 — pooler doesn't handle DDL):
   ```bash
   npm install
   npm run db:migrate
   ```
3. Seed two tenants with five leads each (`ALLOW_RESEED=true` is required; the seed script truncates tables):
   ```bash
   ALLOW_RESEED=true npm run db:seed
   ```
   Re-run whenever you edit `seeds/brand-voice/*.md` — the cache-prefix token count is validated at seed time, so expanding a brand voice always requires a re-seed.
4. Boot:
   ```bash
   npm run dev
   ```
   Open <http://localhost:3000>. Three cards on the landing page → inbox / integrations / webhooks.

## How the pieces fit together

Tenant identity is a single HttpOnly `tenant_id` cookie resolved once per request by `lib/tenant.ts`'s `getCurrentTenant()`. Anthropic key identity is a **separate** HttpOnly cookie (`anthropic_key`) read by `lib/session-key.ts` — split so the owner's demo key never leaks and every visitor brings their own credit pool. Three route-handler categories (`app/api/leads/*`, `app/api/oauth/*`, `app/api/webhooks/*`) plus `app/api/demo/simulate/*` which signs + POSTs to the real webhook endpoint, and `app/api/anthropic-key` for the BYO-key flow. All token storage goes through `lib/crypto.ts` (AES-256-GCM + fresh 12-byte IV per encrypt) — no plaintext anywhere (oauth_token rows, anthropic_key cookie, refresh tokens all encrypted). All Anthropic calls flow through `lib/claude.ts`'s `getAnthropic(apiKey)` factory which composes the cached system prefix from `tenant.brand_voice_md`. Test coverage (10 Vitest assertions) lives on the two pure-function modules: `lib/risk-score.ts` and `lib/webhook-signatures.ts`.

## Not in scope (deliberate cuts)

This is an integration demo, not a Cashlo clone. The following are **deliberately** cut — each has a `// Production:` comment in source marking the upgrade path, and the full spec is in [`docs/webhooks.md`](docs/webhooks.md) + the design doc at [`docs/superpowers/specs/2026-04-17-cashlo-integration-demo-design.md`](docs/superpowers/specs/2026-04-17-cashlo-integration-demo-design.md):

- No login / auth (tenant switcher is a dropdown, not a login screen).
- No Stripe Billing, no PWA, no service worker, no push notifications, no quiet-hours logic.
- No full dashboard / invoice / quote / analytics screens — those are Cashlo's own 12-screen prototype.
- No Cashlo branding, logos, or product copy. The words "Cashlo Integration Demo" appear as a plain wordmark on the landing page — it's the pitch hook, not a brand identity.
- No RLS / production-grade multi-tenant isolation — tenant isolation is centralized in `lib/leads.ts` / `lib/webhook-tenant.ts` helpers.
- No retry queue, dead-letter queue, or background jobs.
- No Pub/Sub wiring for real Gmail inbox monitoring — the Gmail webhook path uses HMAC for demo symmetry; production reality is documented.

Find the upgrade paths with:
```bash
grep -rn "// Production:" .
```
Should return exactly 7 hits across the repo — a "tour of intentional cuts" a reviewer can trace in one command.
