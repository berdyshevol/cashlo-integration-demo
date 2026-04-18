# Webhooks — production reality + demo flow

This doc explains *why* the webhook code in this repo looks the way it does,
*what* would change in a real production deployment, and *where* the side
effects land for each provider event. It exists so a reviewer scanning the
webhook handlers can tell the difference between a demo shortcut and a
considered decision.

## 1. Why this doc

A lot of webhook code "works" in a demo and is broken in production. This
doc calls out the shortcuts we took and the canonical production paths they
map to, so there's no confusion during a hand-off.

## 2. Signature verification

Both providers use HMAC-SHA256 over the **raw request body** (not the parsed
JSON — byte-identical matters). Verification runs BEFORE `JSON.parse` so a
malicious payload can't exhaust JSON parser time.

- **QuickBooks.** Header `intuit-signature`. Secret = the **Verifier Token**
  from the Intuit developer dashboard's "Webhooks" tab. Not the same as
  `client_secret`. See `lib/webhook-signatures.ts` → `verifyIntuitSignature`.
- **Gmail (demo).** Header `x-cashlo-signature`. Secret = `GMAIL_WEBHOOK_SECRET`
  (generated locally, not issued by Google). **This is a demo stand-in** —
  real Gmail doesn't use HMAC; see section 5 below.

Comparison uses `safeCompareB64` (from `lib/crypto.ts`), which length-guards
before `timingSafeEqual` to avoid the Node throw on mismatched buffer sizes.

## 3. Idempotency

Idempotency key = `sha256(raw_body)` as hex, unique per `(provider, key)`.

**Why not `event_id`?** QuickBooks webhook payloads are batches of
`eventNotifications[]` — there is no single event_id at the payload level.
Gmail's Pub/Sub messages have a `message_id` but the body we receive via
demo is a flat object. `sha256(raw_body)` is provider-agnostic and makes
retries safely dedupe to a silent 200 from the provider's perspective.

## 4. Tenant resolution + failure modes

Webhook requests don't carry a session cookie, so `getCurrentTenant()` is
not called on these paths. Instead:

- **QuickBooks** → match `payload.eventNotifications[0].realmId` against
  `oauth_token.realm_id WHERE provider='quickbooks'`. Failure reasons:
  `missing_realm_id` (malformed payload), `realm_not_mapped` (no tenant has
  this realm connected).
- **Gmail** → match `payload.to` against
  `oauth_token.metadata_json->>'email' WHERE provider='gmail'`. Failure
  reasons: `missing_recipient` (malformed payload), `email_not_mapped` (no
  tenant has this email connected).

Unresolvable payloads → 404, no `webhook_event` row written, structured log
entry `{event: "webhook.unmapped", reason: "<code>"}` for debugging.

## 5. Two architectural paths

```
Production (real Gmail)
  Gmail inbox → users.watch() → Pub/Sub topic
              → HTTPS push with OIDC JWT in Authorization header
              → /api/webhooks/gmail (verify JWT via Google JWKS)
              → side effect

Demo (this repo)
  Simulate button → /api/demo/simulate/gmail (server-side, HMAC sign)
                  → /api/webhooks/gmail (verify HMAC)
                  → side effect
```

Both paths share the same post-verification code: resolve tenant → dedupe →
atomic transaction → `webhook.received` + `webhook.side_effect` logs. The
only swap in production is the outer verification layer (JWT instead of HMAC)
and the provenance of the incoming request (Google Pub/Sub push instead of
our own simulate endpoint).

For QuickBooks the picture is simpler because Intuit's production webhooks
are already HMAC-based — the sandbox vs prod switch is the `QBO_API_BASE`
constant in `lib/oauth/quickbooks.ts` and app-registration in Intuit's
production dashboard.

## 6. Side-effect matrix

| Provider | Event type | Demo behavior | Production behavior |
| :-- | :-- | :-- | :-- |
| QuickBooks | `Invoice.update` / `invoice.paid` | Row in `webhook_event`. No side effect. | 1) Update `invoice.status='paid'` in the invoices table. 2) Clear pending Payment Risk Score recalculation for this invoice. 3) Enqueue "held-until-8am" alert per brief §7. |
| QuickBooks | `Customer.update` | Row in `webhook_event`. | Sync customer → `contacts` table, recompute Client DNA™. |
| Gmail | `message.received` | Row in `webhook_event` + row in `lead` (atomic tx). Compute `risk_score` via regex rules. If ≥75, log `hot_lead: true`. | Same + if `score ≥ 75`, SMS owner via Twilio regardless of quiet hours (brief §7 "hot lead always immediate"). |
| Gmail | `message.replied` (not in demo) | — | Detect inbound reply to an AI-drafted outbound; promote the lead to "replied" state; if outside quiet hours, notify the owner. |
| Outlook | all | — | Same shape as Gmail — Microsoft Graph webhooks (JSON validation handshake + HMAC) replacing Google Pub/Sub. Not in demo. |

## 7. Retry + backoff references

- **QuickBooks.** Intuit retries with exponential backoff up to **24h** if the
  endpoint returns non-2xx. Relying on `sha256(raw_body)` idempotency means
  our side is retry-safe even if they redeliver the same payload.
- **Gmail Pub/Sub.** Default retry policy is up to **7 days** with exponential
  backoff (subscription-configurable). Same idempotency story.

The demo doesn't simulate retries directly — the Simulate button always
produces a fresh random body so the user never accidentally tests dedupe via
the UI. To verify dedupe: replay the **same** body with curl (see the curl
block on `/webhooks`).

## 8. Testing

`lib/webhook-signatures.test.ts` (Chunk 5): 4 Vitest cases.
1. `signPayload` is deterministic against a known-good vector.
2. `verifyIntuitSignature(body, goodSig)` → `true`.
3. One-char-mutated sig → `false`.
4. Truncated sig → `false` (length-guard early return).

Tenant resolver + event-type extractor + lead-builder are indirectly covered
by the browser/curl smoke checks in Chunk 6 — spec §6.5 locks total at 10
assertions, so route-handler integration tests are deliberately out of scope.

## 9. Scope cuts documented for completeness

- No retry persistence (429/5xx responses to the client).
- No dead-letter queue.
- No `pino`/`winston` observability — just `console.log(JSON.stringify({...}))`
  which Vercel ingests and makes grep-able. Deliberate for a single-instance
  demo.
- Outlook webhooks scaffolded as "Coming soon" disabled card; no Microsoft
  Graph integration.
