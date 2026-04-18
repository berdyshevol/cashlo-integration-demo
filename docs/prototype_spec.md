# Cashlo — Prototype Spec (Upwork Pitch Demo)

**Purpose:** Win the Cashlo.ai Upwork contract by proving three things the client asked about in "How to Apply":
1. Claude API experience
2. QuickBooks + Gmail OAuth experience
3. Webhooks + multi-tenant architecture

**Not purpose:** Rebuild Cashlo. Client has the full design and spec. Do not replicate their UI.

**Positioning:** This is an **Integration Demo**, not a Cashlo clone. Landing page title is literally "Integration Demo — Cashlo Pitch".

**Time budget:** 6–8 hours with AI assistance.

---

## 1. Stack

| Layer | Choice |
| :--- | :--- |
| Framework | Next.js 14 (App Router) |
| UI | Tailwind + shadcn/ui |
| DB | Supabase Postgres (free tier) |
| AI | `@anthropic-ai/sdk`, model `claude-sonnet-4-6`, streaming + prompt caching |
| OAuth | Intuit QuickBooks sandbox + Google OAuth (Testing mode) |
| Deploy | Vercel |
| Env vars | `.env.local` for dev, Vercel env for prod |

No auth, no real billing, no RLS. Tenant isolation is by a `tenant_id` column + a hardcoded switcher.

---

## 2. Database schema

```sql
create table tenant (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now()
);

create table lead (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenant(id),
  name text not null,
  email text,
  phone text,
  message text not null,
  source text,
  risk_score int,
  reply_draft text,
  reply_status text default 'none',  -- none | drafting | draft | sent
  created_at timestamptz default now()
);

create table oauth_token (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenant(id),
  provider text not null,  -- 'quickbooks' | 'gmail'
  realm_id text,
  access_token_enc text,
  refresh_token_enc text,
  expires_at timestamptz,
  created_at timestamptz default now()
);

create table webhook_event (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenant(id),
  provider text not null,
  event_type text,
  payload_json jsonb not null,
  received_at timestamptz default now()
);
```

### Seeds

- **2 tenants:** `Mike's Plumbing (Austin, TX)` and `Sarah's Roofing (Denver, CO)`.
- **5 leads per tenant**, varied scenarios:
  - Urgent pipe leak (high risk_score, 82)
  - Kitchen remodel quote (risk_score 45)
  - Vague "hi, interested" (risk_score 30)
  - Angry client follow-up (risk_score 78)
  - Routine maintenance request (risk_score 50)

---

## 3. Screens (4 total)

### `/` — Landing

Headline: **"Cashlo Integration Demo"**
Subhead: "A focused prototype showing three things: Claude streaming, real OAuth to QuickBooks + Gmail, and webhook handling with multi-tenant isolation."

Three buttons:
- `AI Reply Demo →` links to `/inbox`
- `OAuth Demo →` links to `/integrations`
- `Webhook Demo →` links to `/webhooks`

Top-right: tenant switcher dropdown — `Mike's Plumbing ▼` / `Sarah's Roofing`. Persist selection in `localStorage`.

### `/inbox` — Lead Inbox (Claude streaming)

Layout: 2 columns.
- Left: list of 5 leads for current tenant. Each row shows: name · preview · risk badge (colored by score).
- Right: selected lead detail + message + reply panel.

Actions in reply panel:
- If no draft: button **`Generate AI Reply`** → calls `POST /api/leads/:id/generate-reply` → streams tokens into a textarea that fills word-by-word.
- When streaming: show live indicator `Claude Sonnet 4.6 · streaming · first token 340ms · cached` (real numbers from API response).
- When done: draft editable, button `Approve & Send` → `POST /api/replies/:id/send` → toast "Sent ✓" (no-op).

**This is the #1 wow moment. Must feel smooth. Use the `stream` helper from the Anthropic SDK, not polling.**

### `/integrations` — OAuth Demo

Three cards, each with:
- Provider logo (QuickBooks, Gmail, Outlook)
- Status: `Not connected` or `✓ Connected · <identifier>`
- Button: `Connect` (or `Disconnect`)

On click:
- Redirects to **real** Intuit / Google consent screen (sandbox / testing mode).
- On return, callback stores tokens in `oauth_token`, redirects back to `/integrations` with success state.

**Critical:** use sandbox / testing credentials, not mocks. The moment the client sees a real Intuit consent screen, the proposal is won.

Outlook is optional — if time is tight, show a disabled "Coming soon" card.

### `/webhooks` — Webhook Log

Layout: single column table.
- Columns: `Received at · Provider · Event type · Payload (expandable)`.
- Shows last 10 webhook events for current tenant.

Top of page: two buttons:
- `Simulate QuickBooks invoice.paid` → hits `POST /api/webhooks/quickbooks` with a realistic QBO payload → page refreshes with new row.
- `Simulate Gmail new message` → same for Gmail.

Bottom: a small code block showing the webhook endpoint URL + a `curl` example. This signals "I know how to build and document webhooks", which is what clients hiring for integrations care about.

---

## 4. API routes

| Route | Method | Purpose |
| :--- | :--- | :--- |
| `/api/leads` | GET | List leads for current tenant |
| `/api/leads/:id` | GET | Lead detail |
| `/api/leads/:id/generate-reply` | POST | Stream Claude reply, save to `lead.reply_draft` |
| `/api/replies/:id/send` | POST | Mark `reply_status = sent` (no-op send) |
| `/api/oauth/quickbooks/start` | GET | Redirect to Intuit consent |
| `/api/oauth/quickbooks/callback` | GET | Exchange code → save tokens |
| `/api/oauth/gmail/start` | GET | Redirect to Google consent |
| `/api/oauth/gmail/callback` | GET | Exchange code → save tokens |
| `/api/webhooks/quickbooks` | POST | Accept payload, store in `webhook_event` |
| `/api/webhooks/gmail` | POST | Same |
| `/api/tenant/current` | GET/POST | Read/set current tenant (via cookie) |

---

## 5. Claude prompt structure

System prompt (cached via `cache_control: ephemeral`):

```
You are the AI assistant for {tenant.name}, a {business_type} in {location}.
Tone: friendly, professional, direct. Match how a skilled owner would reply.
Always:
- Acknowledge the lead's specific request.
- Ask one clarifying question if needed (availability, scope).
- Offer a next step: quote, site visit, or booking link.
Never:
- Make up pricing.
- Guarantee same-day service unless score >= 75.
Keep replies under 120 words.
```

User message:

```
Lead details:
Name: {lead.name}
Source: {lead.source}
Risk score: {lead.risk_score}
Message: {lead.message}

Draft a reply.
```

Response via `anthropic.messages.stream()` with `cache_control` on the system block.

Log `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens` on the response — display the `cache_read` count in the UI as proof caching works.

---

## 6. OAuth setup — exact steps

### QuickBooks sandbox

1. Go to [developer.intuit.com](https://developer.intuit.com) → create app.
2. Choose scope: `com.intuit.quickbooks.accounting`.
3. Set redirect URI: `https://your-demo.vercel.app/api/oauth/quickbooks/callback` + `http://localhost:3000/api/oauth/quickbooks/callback` for dev.
4. Copy `Client ID` + `Client Secret` → env vars `QB_CLIENT_ID`, `QB_CLIENT_SECRET`.
5. Use the **Sandbox** environment. Create a sandbox company in the developer dashboard.
6. Flow:
   - `/api/oauth/quickbooks/start` redirects to `https://appcenter.intuit.com/connect/oauth2?client_id=...&scope=...&redirect_uri=...&state=...&response_type=code`
   - Callback receives `code` + `realmId`, exchanges at `https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer` for `access_token` + `refresh_token`.
   - Store in `oauth_token` with `provider = 'quickbooks'`, `realm_id`.

### Gmail (Google OAuth)

1. Go to [console.cloud.google.com](https://console.cloud.google.com) → new project.
2. Enable Gmail API.
3. OAuth consent screen → **Testing** mode (no verification needed for demo).
4. Add scopes: `gmail.readonly`, `gmail.send`.
5. Add your email as a test user.
6. Create OAuth client ID (Web application) with same redirect pattern.
7. Copy to env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
8. Flow: standard Google OAuth 2.0 authorization code flow.

---

## 7. What NOT to build

- ❌ Dashboard with KPI cards (client has their own design)
- ❌ Invoice screens, Quote screens, Contacts, Analytics
- ❌ Stripe Billing
- ❌ PWA, service worker, push notifications, quiet hours
- ❌ Payment Risk Score™ / Client DNA™ full logic (hardcoded values in seeds is enough)
- ❌ Embeddable widget
- ❌ Full auth (no login screen, tenant switcher is enough)
- ❌ RLS / production-grade multi-tenant isolation
- ❌ Cashlo branding, logos, product copy

---

## 8. Time budget

| Task | Hours |
| :--- | :--- |
| Next.js + Supabase scaffold + tenant switcher | 1.0 |
| Lead Inbox + Claude streaming + prompt caching | 2.0 |
| QuickBooks sandbox OAuth (real flow) | 1.5 |
| Gmail OAuth (real flow) | 1.5 |
| Webhook receiver + log UI + simulate buttons | 1.0 |
| Landing + deploy to Vercel + README | 1.0 |
| **Total** | **~8 hours** |

**5-hour cut:** drop Gmail OAuth — show QuickBooks + Claude + webhooks only.

---

## 9. Delivery format for the Upwork pitch

Order matters — put the strongest signal first:

1. **One screenshot** in the proposal text — Lead Inbox mid-streaming, cursor blinking on half-written reply, token-cache label visible.
2. **60-second Loom** with voiceover walking through: inbox → integrations → webhooks. No editing, no polish — raw confidence.
3. **Live demo URL** on Vercel (something like `cashlo-integration-demo.vercel.app`).
4. **Public GitHub repo link** (even if client never opens it, the fact it's public signals quality).

---

## 10. README for the repo

Short and scannable. Client scans in 20 seconds max.

```markdown
# Cashlo Integration Demo

A focused prototype built in 8 hours to prove three integration skills for the Cashlo.ai Upwork pitch:

- Claude streaming AI replies (Sonnet 4.6, prompt caching)
- Real OAuth 2.0 flow to QuickBooks sandbox and Gmail
- Webhook receiver with multi-tenant isolation

**Live:** https://cashlo-integration-demo.vercel.app
**Loom walkthrough:** [link]

Stack: Next.js 14 · Supabase Postgres · Tailwind · shadcn/ui · Anthropic SDK

Not the final product. The final Cashlo has 12 screens, PWA, Stripe Billing, Calendly,
Google Business Profile — those are not in scope for the demo, only for the paid build.
```

---

## 11. Definition of done

- [ ] Deployed to Vercel, accessible from a clean browser (incognito)
- [ ] Claude reply streams smoothly on 3 different leads without errors
- [ ] QuickBooks "Connect" button redirects to real Intuit consent → returns with success
- [ ] Gmail "Connect" button redirects to real Google consent → returns with success
- [ ] Simulated webhook appears in the log within 1 second of click
- [ ] Tenant switcher changes visible leads and webhook events
- [ ] Loom recorded, under 90 seconds, with voiceover
- [ ] GitHub repo public, README populated
- [ ] One screenshot saved for the proposal text

Everything else is scope creep.
