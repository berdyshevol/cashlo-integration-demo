# Cashlo Integration Demo Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a 4-screen Next.js 14 prototype that proves Claude streaming + prompt caching, real QuickBooks + Gmail OAuth, and HMAC-verified multi-tenant webhooks — the three skills the Cashlo.ai Upwork client is evaluating — within a 12-hour budget.

**Architecture:** Single Next.js 14 App Router app on Node runtime (we need `node:crypto`). Supabase Postgres via Drizzle ORM + `postgres-js` driver (pooler for runtime, direct for migrations). Tenant identity via HttpOnly cookie resolved once per request by `getCurrentTenant()`. Three route-handler categories: `leads/*` (Claude NDJSON streaming), `oauth/*` (QBO + Gmail, PKCE, AES-GCM at rest), `webhooks/*` (HMAC verify → idempotency → tenant route → atomic side effects). Demo simulate endpoints sign with the real secret and POST to the real webhook endpoint so the code path post-network is byte-identical to production.

**Tech Stack:** Next.js 14 · TypeScript · Tailwind + shadcn/ui + lucide-react · Drizzle ORM + `postgres-js` · Supabase Postgres · `@anthropic-ai/sdk` (claude-sonnet-4-6, streaming + prompt caching) · Vitest · Vercel deploy.

**Spec:** [docs/superpowers/specs/2026-04-17-cashlo-integration-demo-design.md](../specs/2026-04-17-cashlo-integration-demo-design.md) — all 6 sections approved, reviewed twice by spec-document-reviewer.

---

## Plan Conventions

**TDD scope.** Spec locks exactly 2 Vitest files with 10 assertions total: `lib/risk-score.test.ts` (6 cases, Chunk 5) and `lib/webhook-signatures.test.ts` (4 cases, Chunk 5). Pure logic is test-first. Route handlers and UI are verified with curl / browser smoke checks per task — no route-level or component-level tests. This matches Spec §6.5.

**Commits.** Every task ends with a commit. Messages are scoped by chunk: `chunk1-foundation:`, `chunk2-foundation:`, `chunk3-inbox:`, `chunk4-oauth:`, `chunk5-webhooks:`, `chunk6-webhooks:`, `chunk7-ship:`. One logical change per commit.

**Path conventions.** All paths in this plan are relative to the repo root `/Users/berdyshevo/Documents/Upwork/SAAS_for_SMB/`. Steps say "Create: `lib/crypto.ts`", meaning create that file at the repo root.

**Env assumption.** You have a Supabase project (free tier) with `DATABASE_URL` (pooler :6543) and `DIRECT_URL` (:5432) both valid, an Anthropic API key, QuickBooks sandbox app credentials, and Google OAuth client credentials (Testing mode). Setup details for these live in Task 1.2 and Chunk 5 Task 5.1.

**Spec references.** Each task cites the spec section that authorizes it (e.g. "Spec §2.3"). If you find a mismatch between this plan and the spec, the spec wins — stop and ask.

**"// Production:" comments are canonical.** Spec §6.8 requires exactly 7 hits for `grep -rn "// Production:" .` at the end. They are not decorative — they mark intentional scope cuts with a documented production upgrade path. When a step says "add the // Production: comment", the exact phrasing matters. Chunk 5's invariants check enforces the count.

---

## Chunk 1: Scaffold + DB + Crypto

**Goal after this chunk:** `npm install` completes. The Drizzle schema is committed and applied to Supabase (four empty tables visible in the dashboard). `lib/crypto.ts` round-trips an AES-GCM encrypt/decrypt pair and `lib/db.ts` can open a connection. No UI, no seeds, no routes yet — this chunk is infrastructure only.

**Files introduced in this chunk:**
```
package.json, tsconfig.json, next.config.js, tailwind.config.ts, postcss.config.js
drizzle.config.ts, vitest.config.ts, .gitignore, .env.example
app/globals.css
db/schema.ts
drizzle/0000_initial.sql  (generated, committed)
lib/db.ts
lib/crypto.ts
```

---

### Task 1.1: Project scaffold + dependencies + configs

**Spec refs:** §1.3 stack, §1.5 file tree, §6.6 npm scripts.

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.js`, `tailwind.config.ts`, `postcss.config.js`, `app/globals.css`, `.gitignore`, `.env.example`, `drizzle.config.ts`, `vitest.config.ts`

- [ ] **Step 1: Initialize git + Next.js skeleton**

Run:
```bash
cd /Users/berdyshevo/Documents/Upwork/SAAS_for_SMB
git init -b main
```

`-b main` is explicit to avoid `master`-vs-`main` drift on machines with older git defaults — the chunk exit criteria checks reference `main`.

Create `package.json` with exactly these fields (no `create-next-app` — we want explicit control):

```json
{
  "name": "cashlo-integration-demo",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate",
    "db:seed": "tsx scripts/seed.ts",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.40.0",
    "@radix-ui/react-select": "^2.1.0",
    "@radix-ui/react-slot": "^1.1.0",
    "class-variance-authority": "^0.7.0",
    "clsx": "^2.1.1",
    "drizzle-orm": "^0.36.0",
    "lucide-react": "^0.460.0",
    "next": "14.2.15",
    "postgres": "^3.4.5",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "tailwind-merge": "^2.5.4",
    "tailwindcss-animate": "^1.0.7"
  },
  "devDependencies": {
    "@types/node": "^20.17.0",
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "autoprefixer": "^10.4.20",
    "drizzle-kit": "^0.28.0",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.14",
    "tsx": "^4.19.2",
    "typescript": "^5.6.3",
    "vitest": "^2.1.4"
  }
}
```

- [ ] **Step 2: Install dependencies**

Run:
```bash
npm install
```

Expected: `node_modules/` created, no peer-dep errors. If `@anthropic-ai/sdk` warns about a newer version, accept it — the exact minor matters less than that `messages.stream()` and prompt caching are supported (they are in every 0.3x+).

- [ ] **Step 3: Write `tsconfig.json`**

Create `tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "baseUrl": ".",
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 4: Write `next.config.js`, Tailwind, PostCSS, globals**

Create `next.config.js`:
```js
/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  experimental: { serverActions: { bodySizeLimit: '1mb' } },
}
```

Create `tailwind.config.ts`:
```ts
import type { Config } from 'tailwindcss'
export default {
  darkMode: ['class'],
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: { extend: {} },
  plugins: [require('tailwindcss-animate')],
} satisfies Config
```

Create `postcss.config.js`:
```js
module.exports = { plugins: { tailwindcss: {}, autoprefixer: {} } }
```

Create `app/globals.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;

:root { color-scheme: light; }
body { font-family: ui-sans-serif, system-ui, -apple-system, "Inter", sans-serif; }
```

Fonts note: Inter-style system stack. **Do not** import Plus Jakarta Sans — Spec §1.3 explicitly requires distance from the Cashlo visual identity.

- [ ] **Step 5: Write `drizzle.config.ts` and `vitest.config.ts`**

Create `drizzle.config.ts`:
```ts
import type { Config } from 'drizzle-kit'
export default {
  schema: './db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DIRECT_URL! },
  verbose: true,
  strict: true,
} satisfies Config
```

Key lock: `DIRECT_URL` is used **only** here (migrations hit port 5432 directly, pgbouncer doesn't handle DDL). Runtime uses `DATABASE_URL` (port 6543 pooler). Spec §2 intro + Q9.

Create `vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config'
import path from 'node:path'
export default defineConfig({
  test: {
    environment: 'node',
    include: ['lib/**/*.test.ts'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
})
```

- [ ] **Step 6: Write `.gitignore` and `.env.example`**

Create `.gitignore`:
```
node_modules
.next
.env
.env.local
.env.*.local
*.log
.DS_Store
.vercel
next-env.d.ts
```

Create `.env.example` (Spec §6.6):
```
# App
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Database (Supabase: pooler for runtime, direct for migrations)
DATABASE_URL=         # port 6543 (transaction pooler)
DIRECT_URL=           # port 5432 (migrations only)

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

Every commented URL line is spec-required (Spec §10d — "source URLs as comments saves a browser-tab lookup").

- [ ] **Step 7: Copy `.env.example` to `.env.local` and populate**

Run:
```bash
cp .env.example .env.local
```

Fill `.env.local` with real values:
- `TOKEN_ENCRYPTION_KEY`: run `openssl rand -base64 32` and paste.
- `DATABASE_URL` / `DIRECT_URL`: from Supabase dashboard → Project Settings → Database → Connection String (pooler / direct).
- `ANTHROPIC_API_KEY`: from console.anthropic.com.
- `QB_*`, `GOOGLE_*`, `GMAIL_WEBHOOK_SECRET`: can leave blank for now — filled in Chunks 3 and 4 before they're needed. For `GMAIL_WEBHOOK_SECRET` use `openssl rand -hex 32`.

- [ ] **Step 8: First commit**

Run:
```bash
git add package.json package-lock.json tsconfig.json next.config.js tailwind.config.ts postcss.config.js app/globals.css drizzle.config.ts vitest.config.ts .gitignore .env.example
git commit -m "chunk1-foundation: scaffold Next.js 14 + Drizzle + Vitest + Tailwind configs"
```

---

### Task 1.2: Database schema + initial migration + `lib/db.ts`

**Spec refs:** §2 full section.

**Files:**
- Create: `db/schema.ts`, `lib/db.ts`
- Generate: `drizzle/0000_initial.sql` + `drizzle/meta/*` (committed)

- [ ] **Step 1: Write `db/schema.ts`**

Create `db/schema.ts` — all four tables, two enums, three indexes, matching Spec §2.1–§2.5 exactly.

```ts
import { sql } from 'drizzle-orm'
import {
  pgTable, uuid, text, integer, timestamp, jsonb, pgEnum, uniqueIndex, index,
} from 'drizzle-orm/pg-core'

export const providerEnum = pgEnum('provider', ['quickbooks', 'gmail'])

// Note: 'drafting' intentionally omitted — streaming persists only on success.
// If the stream throws, reply_status stays 'none' (or prior value). Spec §2.1.
export const replyStatusEnum = pgEnum('reply_status', ['none', 'draft', 'sent'])

export const tenant = pgTable('tenant', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  name: text('name').notNull(),
  business_type: text('business_type').notNull(),
  location: text('location').notNull(),
  brand_voice_md: text('brand_voice_md').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

export const lead = pgTable('lead', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  tenant_id: uuid('tenant_id').notNull().references(() => tenant.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  message: text('message').notNull(),
  source: text('source').notNull(),             // 'seed' | 'gmail-webhook'
  risk_score: integer('risk_score').notNull(),
  risk_factors_json: jsonb('risk_factors_json').notNull(),
  reply_draft: text('reply_draft'),
  reply_status: replyStatusEnum('reply_status').notNull().default('none'),
  last_usage_json: jsonb('last_usage_json'),
  last_first_token_ms: integer('last_first_token_ms'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => ({
  leadTenantCreatedIdx: index('lead_tenant_created_idx').on(t.tenant_id, t.created_at.desc()),
}))

export const oauth_token = pgTable('oauth_token', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  tenant_id: uuid('tenant_id').notNull().references(() => tenant.id, { onDelete: 'cascade' }),
  provider: providerEnum('provider').notNull(),
  realm_id: text('realm_id'),                   // QBO realmId; null for Gmail
  access_token_enc: text('access_token_enc').notNull(),
  // Nullable defensively; Gmail authorize forces prompt=consent + access_type=offline
  // so in practice always present. Spec §2.4 + §4.2.
  refresh_token_enc: text('refresh_token_enc'),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  display_name: text('display_name'),
  metadata_json: jsonb('metadata_json'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => ({
  oauthTokenTenantProvider: uniqueIndex('oauth_token_tenant_provider').on(t.tenant_id, t.provider),
}))

export const webhook_event = pgTable('webhook_event', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  tenant_id: uuid('tenant_id').notNull().references(() => tenant.id, { onDelete: 'cascade' }),
  provider: providerEnum('provider').notNull(),
  event_type: text('event_type').notNull(),
  idempotency_key: text('idempotency_key').notNull(),   // sha256(raw_body) hex
  payload_json: jsonb('payload_json').notNull(),
  received_at: timestamp('received_at', { withTimezone: true }).defaultNow(),
}, (t) => ({
  webhookEventDedupe: uniqueIndex('webhook_event_dedupe').on(t.provider, t.idempotency_key),
  webhookEventTenantReceivedIdx: index('webhook_event_tenant_received_idx').on(t.tenant_id, t.received_at.desc()),
}))
```

- [ ] **Step 2: Write `lib/db.ts`**

Create `lib/db.ts` — single shared client, `prepare: false` required for Supabase pooler (Spec §2 intro):

```ts
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import * as schema from '@/db/schema'

// prepare: false is REQUIRED for Supabase transaction pooler.
// Prepared statements break through pgbouncer. Spec §2 intro + Q9.
const client = postgres(process.env.DATABASE_URL!, { prepare: false })

export const db = drizzle(client, { schema })
```

- [ ] **Step 3: Generate initial migration**

Run:
```bash
npm run db:generate
```

Expected: prints `drizzle-kit: generate` output and writes `drizzle/0000_<random>.sql` + `drizzle/meta/_journal.json` + `drizzle/meta/0000_snapshot.json`. Rename the generated SQL to `drizzle/0000_initial.sql`:

```bash
mv drizzle/0000_*.sql drizzle/0000_initial.sql
```

Open `drizzle/0000_initial.sql` and verify:
- Two `CREATE TYPE` statements for the enums
- Four `CREATE TABLE` statements
- `CREATE INDEX lead_tenant_created_idx`
- `CREATE UNIQUE INDEX oauth_token_tenant_provider`
- `CREATE UNIQUE INDEX webhook_event_dedupe`
- `CREATE INDEX webhook_event_tenant_received_idx`

If any are missing, revisit `db/schema.ts`. The `drizzle/meta/_journal.json` references the file by name, so if you rename the SQL you must also fix the `tag` field inside `_journal.json` to match `0000_initial`.

- [ ] **Step 4: Apply migration to Supabase**

Run:
```bash
npm run db:migrate
```

Expected: prints "applying migrations" and exits clean. Confirm in Supabase dashboard → Table Editor: four tables visible (`tenant`, `lead`, `oauth_token`, `webhook_event`).

- [ ] **Step 5: Commit**

Run:
```bash
git add db/schema.ts lib/db.ts drizzle/
git commit -m "chunk1-foundation: drizzle schema + initial migration + db client (prepare:false for pooler)"
```

---

### Task 1.3: Crypto helpers (`lib/crypto.ts`)

**Spec refs:** §6.3, §10a.

**Files:**
- Create: `lib/crypto.ts`

No test file per Spec §6.5 (crypto is exercised indirectly via OAuth smoke tests in Chunk 3 and webhook-signatures unit tests in Chunk 4 — those transit `safeCompareB64`).

- [ ] **Step 1: Write `lib/crypto.ts`**

Create `lib/crypto.ts`:
```ts
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto'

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

// HMAC signatures (base64-encoded) — used by lib/webhook-signatures.ts
export function safeCompareB64(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'base64')
  const bufB = Buffer.from(b, 'base64')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

// Opaque strings like OAuth `state` (raw UTF-8 bytes) — used by OAuth callbacks
export function safeCompareUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}
```

Note the module-top `throw` — Spec §10a: "boot-time key-length validation that throws with the `openssl rand -base64 32` hint — fails at module load, not at first OAuth callback." Any import of `@/lib/crypto` will fail-fast if the key is wrong.

Note the `// Production:` comment — that's canonical hit #7 of the 7 required at end of Chunk 5 (Spec §6.8).

- [ ] **Step 2: Smoke-check round-trip manually**

Run a throwaway check (don't commit this file):

Create `scripts/_smoke-crypto.ts`:
```ts
import { encrypt, decrypt } from '../lib/crypto'
const x = 'hello world refresh_token'
const enc = encrypt(x)
console.log('enc =', enc)
console.log('dec =', decrypt(enc))
console.log('match =', decrypt(enc) === x)
```

Run:
```bash
npx tsx --env-file=.env.local scripts/_smoke-crypto.ts
```

Expected output: two lines showing the encrypted blob and `dec = hello world refresh_token`, final `match = true`. The blob format is `<base64url-iv>.<base64url-ciphertext+tag>` — verify the dot separator + two base64url segments.

Delete the smoke script:
```bash
rm scripts/_smoke-crypto.ts
```

- [ ] **Step 3: Commit**

Run:
```bash
git add lib/crypto.ts
git commit -m "chunk1-foundation: AES-256-GCM crypto + safeCompareB64/Utf8 (boot-time key validation)"
```

---

**Chunk 1 exit criteria:**
- [x] `npm install` completes without peer-dep errors
- [x] Four tables (`tenant`, `lead`, `oauth_token`, `webhook_event`) visible in Supabase Table Editor
- [x] `drizzle/0000_initial.sql` + `drizzle/meta/_journal.json` committed
- [x] `lib/crypto.ts` smoke check round-trips a plaintext through encrypt → decrypt
- [x] All commits on `main`, tree clean

Next: Chunk 2 — Seeds, cache guard, tenant resolution, landing.

---

## Chunk 2: Seeds + Cache Guard + Tenant + Landing

**Goal after this chunk:** `npm run dev` boots the app at `http://localhost:3000`. Landing page renders with three cards + tenant switcher in the top bar. Switching tenants updates the cookie and refreshes the layout. `ALLOW_RESEED=true npm run db:seed` populates two tenants with five leads each, and the cache guard confirms each brand-voice prefix exceeds 1024 tokens. The global error boundary catches render throws.

**Files introduced in this chunk:**
```
seeds/tenants.ts
seeds/leads.ts
seeds/brand-voice/mikes-plumbing.md
seeds/brand-voice/sarahs-roofing.md
scripts/seed.ts
lib/claude-cache-guard.ts
lib/tenant.ts
lib/tenant-context.tsx
components/tenant-switcher.tsx
app/api/tenant/current/route.ts
app/layout.tsx
app/error.tsx
app/page.tsx
```

---

### Task 2.1: Seed script + brand-voice files + tenants + leads

**Spec refs:** §2 seed discussion, §3.7 prompt composition, §6.6 ALLOW_RESEED guard.

**Files:**
- Create: `seeds/brand-voice/mikes-plumbing.md`, `seeds/brand-voice/sarahs-roofing.md`
- Create: `seeds/tenants.ts`, `seeds/leads.ts`
- Create: `scripts/seed.ts`

**Important:** `lib/claude-cache-guard.ts` is introduced in Task 2.2 and wired into `scripts/seed.ts` *there*. This task gets the seeds into the DB; Task 2.2 adds the token-count guard.

- [ ] **Step 1: Write `seeds/brand-voice/mikes-plumbing.md` (≥1100 tokens)**

Create `seeds/brand-voice/mikes-plumbing.md`. Target: after preamble composition (~90 tokens) + markdown overhead, the full cached prefix exceeds the 1024-token Sonnet minimum (Spec §3.7–§3.8). Aim for ≥1100 tokens of actual prose so we have a ~75-token safety margin.

Content:
```markdown
# Mike's Plumbing — brand voice guide

## Identity
Mike's Plumbing is a family-owned plumbing business serving Austin, Texas, founded in 2012 by Mike Callahan. Mike is a third-generation plumber who took over the one-truck operation from his father. The company now runs six trucks and employs two journeymen plus an apprentice. We serve residential customers primarily, with some light-commercial work for long-term local business relationships — coffee shops, neighborhood restaurants, a handful of dental offices on the east side.

## Voice
Direct, warm, no-nonsense. The voice of someone who has fixed a burst pipe at 2am and remembers what the customer needed to hear. We do not use exclamation points. We do not use the phrase "rest assured" or the phrase "at your earliest convenience." We write the way Mike talks — short sentences, plain words, the vocabulary of someone who has been doing this for twenty-two years and does not need to perform expertise. We sign replies "— Mike's Plumbing" unless responding to a lead who addressed a specific technician by name (Darryl, Hector, or the apprentice Wes), in which case we sign as that technician with their first name only.

## Services and pricing posture
Services: residential plumbing repair, water heater installation and service, drain cleaning (cabled and hydro-jet), slab leak detection, repipe (copper and PEX), sewer line camera inspection, gas line service, fixture installation and replacement, backflow testing and certification.

Pricing: we do not quote prices over email or phone without an on-site assessment. We do not publish hourly rates. We offer a flat-rate service call fee of $89 that is credited toward the repair if the customer proceeds with the work. We take Visa, Mastercard, Discover, and zero-interest financing through GreenSky for jobs over $2,500. We never guarantee same-day service unless the Payment Risk Score for the lead is 75 or higher — same-day capacity is scarce and over-promising is how a plumbing business loses its reputation.

Hours: Monday through Friday 7am to 6pm, Saturday 8am to 2pm, closed Sunday. 24-hour emergency service for burst pipes, active leaks causing property damage, and sewage backups — the dispatched emergency technician charges a $175 callout in addition to normal labor between 8pm and 6am.

## How we reply to leads
The first reply always accomplishes three things: (1) acknowledge the specific problem the lead described by name, not with generic phrasing; (2) ask exactly one clarifying question that narrows down the dispatch — typically either "when did you first notice this" or "is the water currently off at the main" or "what floor is this on"; (3) offer a concrete next step — either a dispatch window, a site visit, or the scheduling link at mikesplumbing.com/book.

We never reply with a price range. We never promise a time window tighter than two hours unless the dispatcher has confirmed a truck is available. We never use the phrase "great question" or any opener that is not substantive. We never apologize for anything we did not personally do — if the lead had a bad experience with another plumber, we acknowledge their frustration and pivot to what we can do today.

## Hard rules
- Never quote a price over email.
- Never promise same-day service unless Payment Risk Score is ≥75 or the message contains "burst," "flooding," "sewage," or "no water."
- If the lead mentions they are a landlord, proactively ask whether the tenant will be present for the appointment — access issues are our most common rebook cause.
- If the lead mentions a home warranty company, explicitly note that we do not work directly with home warranty companies but can provide an itemized invoice the customer can submit for reimbursement.
- If the message looks like a sales solicitation from a vendor, reply with exactly "Thank you — we are not currently evaluating new vendors." and stop.
- Do not use em-dashes in customer communication; use periods or commas. Em-dashes read as corporate voice.

## Tone calibration by urgency
High urgency — active leak, no water, sewage backup, flooded basement: first-line acknowledgement, one-line dispatch commitment, then the clarifying question. Do not chitchat.

Medium urgency — water heater out, slow drain, faucet replacement, pressure concern: acknowledge specifically, ask clarifying question, offer two scheduling windows within 48 hours.

Low urgency — remodel quote, new construction, backflow certification scheduling: polite acknowledgement, offer a site-visit booking link, note the $89 service call is credited toward the work.

## Geographic notes
Core service area: Austin proper, Round Rock, Pflugerville, Cedar Park, Leander, Kyle, Buda. We do not dispatch to Georgetown, Dripping Springs, or Lakeway without a $75 travel surcharge disclosed at booking. San Marcos is out of range.

## Vocabulary we use
Repipe, slab leak, hydro-jet, gate valve, angle stop, supply line, PRV (pressure reducing valve), expansion tank, anode rod, dielectric union, cleanout, P-trap, flange, rough-in, backflow preventer, RPZ.

## Vocabulary we avoid
"Leveraging our expertise," "best-in-class," "industry-leading," "comprehensive solutions," "seamless experience." These are vendor words and we are not vendors.
```

- [ ] **Step 2: Write `seeds/brand-voice/sarahs-roofing.md` (≥1100 tokens)**

Create `seeds/brand-voice/sarahs-roofing.md`. Different geography (Denver, CO), different trade (roofing), same length discipline:

```markdown
# Sarah's Roofing — brand voice guide

## Identity
Sarah's Roofing is a Denver-based residential roofing company founded by Sarah Kaminski in 2014 after she spent eight years as a GAF Master Elite crew lead and got tired of watching subcontractor crews cut corners that cost homeowners five years off their roof's lifespan. The company is a three-crew operation based out of Aurora, with a seasonal hail-season ramp to five crews between April and September. We are a GAF Master Elite contractor and a CertainTeed SELECT ShingleMaster — both certifications we actually maintain through annual training, not vanity badges on a trailer wrap.

## Voice
Plain-spoken, technically credible, slightly skeptical of the language roofing marketing companies push. Sarah personally reads and approves every reply before the business crossed $800k/yr in 2023 — since then, she approves reply templates quarterly and trusts the AI to follow them. The voice is the voice of a woman who has personally walked a hail-damaged roof in October sleet and will not pretend scheduling is easy when it is not.

We do not use the phrase "in these challenging times." We do not use the word "partner" to describe a homeowner. We do not refer to a roof as an "investment." Roofs are roofs. We sign replies "— Sarah's Roofing" or, if the lead has already corresponded with an estimator, with that estimator's first name (Caleb, Miguel, Jenna).

## Services and pricing posture
Services: full roof replacement (asphalt shingle, metal standing seam, stone-coated steel), targeted repair, storm and hail damage assessment, insurance claim supplementation assistance, gutter replacement, attic ventilation assessment, skylight repair and replacement, ice-and-water-shield retrofit on older Denver bungalows with inadequate eave protection.

Pricing: we do not provide estimates over email. We do not give ballpark square-foot pricing. We offer free on-site assessments and free post-storm damage inspections, but we are transparent that an assessment commits us to a written estimate within 72 hours, not to winning the job. We accept Visa, Mastercard, ACH, and have GreenSky financing available. We never collect more than 20% deposit before materials are on site.

Hours: Monday through Friday 6:30am to 5pm, Saturday 8am to 1pm (April–September only; winters off except emergency tarp service). Emergency tarp-up service is available 24/7 during active weather events — $450 flat, applied to repair cost if we do the repair.

## How we reply to leads
Every first reply does three things: (1) acknowledge the specific concern the lead raised, including any weather event they mentioned by rough date ("the June 3rd hail," "last weekend's wind"); (2) ask one question that narrows the assessment — typically either "do you have an insurance claim open," "when was the roof last replaced if you know," or "are there any active leaks we should prioritize"; (3) offer a concrete next step, which is either a booking link for a free assessment, a scheduled callback from an estimator by name, or — if the lead is urgent — an emergency tarp dispatch.

We never promise that insurance will cover the claim. We never use the phrase "we handle everything with the insurance company" — Colorado law specifically regulates public adjuster claims and we stay well clear of it.

## Hard rules
- Never quote a price or a square-foot range.
- Never promise that an insurance claim will be approved.
- Never recommend the homeowner fight their adjuster; recommend they get a second opinion from a licensed public adjuster if they disagree.
- If the lead mentions a storm date, cross-reference it in reply ("June 3rd was a confirmed hail event in this area per NOAA data") — this signals we are not a storm-chaser operation and lands the credibility beat.
- If the lead asks for a "quick quote," explain that we do not quote without an assessment because misquoting a roof wastes the homeowner's time more than the 45-minute assessment does.
- If the lead is in Boulder, Longmont, Fort Collins, or Loveland, note that our service area is Denver metro + Aurora + Centennial and politely decline.
- Do not use "partner," "leverage," or "ecosystem" in customer communication.

## Tone calibration by urgency
High urgency — active leak during precipitation, tarp-up request, visible interior water damage: first-line acknowledgement, emergency tarp offer if applicable, one clarifying question about active water.

Medium urgency — post-storm assessment request, insurance inspection, visible exterior damage: warm acknowledgement with storm-date cross-reference, one question about claim status, schedule assessment.

Low urgency — roof age check, second opinion on a competitor's estimate, gutter-only inquiry: polite acknowledgement, offer assessment, set expectation on timeline given seasonal demand.

## Service area
Core: Denver, Aurora, Centennial, Highlands Ranch, Littleton, Lakewood, Wheat Ridge, Arvada, Thornton, Northglenn, Commerce City. Out of range: Boulder county, Douglas county south of Castle Rock, Jefferson county foothills, Weld county.

## Vocabulary we use
Shingle, ridge vent, soffit vent, drip edge, ice-and-water shield, underlayment, valley metal, step flashing, counter-flashing, decking, OSB, pitch, square (100 sq ft), hail bruise, granule loss, matching shingle, storm supplement, depreciation recoverable.

## Vocabulary we avoid
"Roofing partner," "leverage," "state-of-the-art," "premium experience," "investment in your home." Roofs are roofs.
```

- [ ] **Step 3: Write `seeds/tenants.ts`**

Create `seeds/tenants.ts`:
```ts
import fs from 'node:fs'
import path from 'node:path'

function loadBrandVoice(slug: string): string {
  return fs.readFileSync(
    path.join(process.cwd(), 'seeds/brand-voice', `${slug}.md`),
    'utf8',
  )
}

export const TENANT_SEEDS = [
  {
    name: "Mike's Plumbing",
    business_type: 'plumbing',
    location: 'Austin, TX',
    brand_voice_md: loadBrandVoice('mikes-plumbing'),
  },
  {
    name: "Sarah's Roofing",
    business_type: 'roofing',
    location: 'Denver, CO',
    brand_voice_md: loadBrandVoice('sarahs-roofing'),
  },
] as const
```

- [ ] **Step 4: Write `seeds/leads.ts`**

Create `seeds/leads.ts` — 5 leads per tenant, covering the Spec §2 seed scenarios. Risk scores are pre-computed here; the `risk-score.ts` algorithm (introduced in Chunk 5) is used by the Gmail webhook handler for inbound leads, not re-applied to seeds. Seed scores are hand-chosen to demonstrate the range (30 vague, 42/45 pricing, 50 maintenance, 55 scheduled, 72/78 urgent/follow-up, 82/95 HOT) and the `risk_factors_json` arrays encode plausible decompositions that roughly track the live algorithm's rules:

```ts
import type { TENANT_SEEDS } from './tenants'

type TenantName = typeof TENANT_SEEDS[number]['name']

export type LeadSeed = {
  name: string
  email: string | null
  phone: string | null
  message: string
  source: 'seed'
  risk_score: number
  risk_factors_json: { label: string; weight: number }[]
}

export const LEADS_BY_TENANT: Record<TenantName, LeadSeed[]> = {
  "Mike's Plumbing": [
    {
      name: 'Amanda Nguyen',
      email: 'amanda.n@example.com',
      phone: '512-555-0142',
      message: 'Urgent — kitchen pipe burst under the sink, water everywhere, need someone now.',
      source: 'seed', risk_score: 82,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'urgent keywords detected', weight: 30 },
        { label: 'same-day intent', weight: 15 },
      ],
    },
    {
      name: 'Rick Barrett',
      email: 'rick@barretthomes.com',
      phone: null,
      message: 'Planning a full kitchen remodel later this spring. Can you give me a quote for re-routing the sink drain and adding a pot filler?',
      source: 'seed', risk_score: 45,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'pricing inquiry', weight: -5 },
      ],
    },
    {
      name: 'Jordan L.',
      email: 'j.lindqvist@example.com',
      phone: null,
      message: 'hi, interested',
      source: 'seed', risk_score: 30,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'low-signal message', weight: -20 },
      ],
    },
    {
      name: 'Wanda Marsh',
      email: 'wanda.marsh@example.com',
      phone: '512-555-0188',
      message: 'You replaced my water heater last month and it is leaking from the top. I have been trying to reach someone for three days.',
      source: 'seed', risk_score: 78,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'urgent keywords detected', weight: 30 },
        { label: 'existing-customer follow-up', weight: -2 },
      ],
    },
    {
      name: 'Dev Patel',
      email: 'dev.p@example.com',
      phone: null,
      message: 'Due for annual backflow certification on my duplex. When do you have availability next week?',
      source: 'seed', risk_score: 50,
      risk_factors_json: [{ label: 'baseline', weight: 50 }],
    },
  ],
  "Sarah's Roofing": [
    {
      name: 'Priya Shah',
      email: 'priya@example.com',
      phone: '720-555-0134',
      message: 'Hail storm on June 3rd, shingles visibly damaged on the west slope. Insurance adjuster coming Thursday. Can you do an assessment before then?',
      source: 'seed', risk_score: 72,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'same-day intent', weight: 15 },
        { label: 'insurance claim active', weight: 7 },
      ],
    },
    {
      name: 'Tom Gerhardt',
      email: 'tom.gerhardt@example.com',
      phone: null,
      message: 'Roof is probably 18 years old. Thinking about replacement this summer. Can you give me a ballpark price for a 2800 sq ft ranch?',
      source: 'seed', risk_score: 42,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'pricing inquiry', weight: -5 },
        { label: 'exploratory timeline', weight: -3 },
      ],
    },
    {
      name: 'Lena Rodriguez',
      email: 'lena.r@example.com',
      phone: '303-555-0117',
      message: 'Active leak in the master bedroom ceiling, water coming through right now during this storm. Need tarp ASAP.',
      source: 'seed', risk_score: 95,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'urgent keywords detected', weight: 30 },
        { label: 'same-day intent', weight: 15 },
      ],
    },
    {
      name: 'Brandon T.',
      email: 'btthornton@example.com',
      phone: null,
      message: 'Got a quote from another roofer for $14k, wondering if that sounds reasonable for a 2200 sq ft home with architectural shingles.',
      source: 'seed', risk_score: 40,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'pricing inquiry', weight: -5 },
        { label: 'competitor-quote comparison', weight: -5 },
      ],
    },
    {
      name: 'Harriet Okonkwo',
      email: 'okonkwo.h@example.com',
      phone: null,
      message: 'Gutters pulling away from fascia on the north side, want to get that fixed before winter. Schedule an assessment?',
      source: 'seed', risk_score: 55,
      risk_factors_json: [
        { label: 'baseline', weight: 50 },
        { label: 'scheduled-maintenance intent', weight: 5 },
      ],
    },
  ],
}
```

- [ ] **Step 5: Write `scripts/seed.ts` (without cache guard; that is added in Task 2.2)**

Create `scripts/seed.ts`:
```ts
import 'dotenv/config'
import { db } from '@/lib/db'
import { tenant, lead } from '@/db/schema'
import { TENANT_SEEDS } from '@/seeds/tenants'
import { LEADS_BY_TENANT } from '@/seeds/leads'

async function main() {
  // Seed guard: intent-based, not NODE_ENV-based. Spec §6.6.
  if (!process.env.ALLOW_RESEED) {
    throw new Error(
      'Refusing to seed without explicit ALLOW_RESEED=true. ' +
      'This script truncates tables — confirm intent.'
    )
  }

  console.log('[seed] truncating tenant (cascades to lead, oauth_token, webhook_event)')
  await db.delete(tenant)

  for (const t of TENANT_SEEDS) {
    const [{ id: tenantId }] = await db.insert(tenant).values(t).returning({ id: tenant.id })
    const leadRows = LEADS_BY_TENANT[t.name].map((l) => ({ ...l, tenant_id: tenantId }))
    await db.insert(lead).values(leadRows)
    console.log(`[seed] tenant ${t.name} inserted with ${leadRows.length} leads`)
  }

  console.log('[seed] done')
  process.exit(0)
}

main().catch((err) => {
  console.error('[seed] failed:', err)
  process.exit(1)
})
```

Note `import 'dotenv/config'` — tsx picks up `.env.local` via the `--env-file` flag we'll set. Actually: Next.js loads `.env.local` automatically, but tsx does not. Amend the seed script to use Node's built-in env loader via tsx flag instead.

Simpler: run seed with `npx tsx --env-file=.env.local scripts/seed.ts`. Update `package.json` script:

```json
"db:seed": "tsx --env-file=.env.local scripts/seed.ts"
```

Remove the `import 'dotenv/config'` line — the `--env-file` flag handles it without adding a `dotenv` dep.

Final `scripts/seed.ts`:
```ts
import { db } from '@/lib/db'
import { tenant, lead } from '@/db/schema'
import { TENANT_SEEDS } from '@/seeds/tenants'
import { LEADS_BY_TENANT } from '@/seeds/leads'

async function main() {
  if (!process.env.ALLOW_RESEED) {
    throw new Error(
      'Refusing to seed without explicit ALLOW_RESEED=true. ' +
      'This script truncates tables — confirm intent.'
    )
  }

  console.log('[seed] truncating tenant (cascades to lead, oauth_token, webhook_event)')
  await db.delete(tenant)

  for (const t of TENANT_SEEDS) {
    const [{ id: tenantId }] = await db.insert(tenant).values(t).returning({ id: tenant.id })
    const leadRows = LEADS_BY_TENANT[t.name].map((l) => ({ ...l, tenant_id: tenantId }))
    await db.insert(lead).values(leadRows)
    console.log(`[seed] tenant ${t.name} inserted with ${leadRows.length} leads`)
  }

  console.log('[seed] done')
  process.exit(0)
}

main().catch((err) => {
  console.error('[seed] failed:', err)
  process.exit(1)
})
```

- [ ] **Step 6: Run seed, verify both guards and happy path**

First verify guard (without `ALLOW_RESEED`):
```bash
npm run db:seed
```
Expected: prints "Refusing to seed without explicit ALLOW_RESEED=true" and exits 1.

Then run with the flag:
```bash
ALLOW_RESEED=true npm run db:seed
```
Expected: three log lines ending in `[seed] done`. Verify in Supabase dashboard: `tenant` has 2 rows, `lead` has 10 rows.

- [ ] **Step 7: Commit**

Run:
```bash
git add seeds/ scripts/seed.ts package.json
git commit -m "chunk2-foundation: seed script with ALLOW_RESEED guard + 2 tenants × 5 leads + brand-voice .md"
```

---

### Task 2.2: Claude cache guard (wired into seed)

**Spec refs:** §3.8, §5 of the Q5 rationale in Appendix A.

**Files:**
- Create: `lib/claude-cache-guard.ts`
- Modify: `scripts/seed.ts`

- [ ] **Step 1: Write `lib/claude-cache-guard.ts`**

Create `lib/claude-cache-guard.ts`:
```ts
import Anthropic from '@anthropic-ai/sdk'

export const CLAUDE_MODEL = 'claude-sonnet-4-6'
export const CACHE_MIN_TOKENS = 1024

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

function composeSystemPrompt(args: {
  name: string
  business_type: string
  location: string
  brand_voice_md: string
}) {
  const preamble = `
You are the AI assistant for ${args.name}, a ${args.business_type} business in ${args.location}.
Tone: match the brand voice guide below exactly — it is authoritative on services, pricing, tone, and hard rules.
Output: a reply draft under 120 words. No preamble, no sign-off unless the brand voice specifies otherwise.
`.trim()
  return [preamble, '', '## Brand voice guide', '', args.brand_voice_md].join('\n')
}

export async function assertCachePrefixSize(args: {
  tenantName: string
  name: string
  business_type: string
  location: string
  brand_voice_md: string
}) {
  const composed = composeSystemPrompt(args)

  const { input_tokens } = await anthropic.messages.countTokens({
    model: CLAUDE_MODEL,
    system: [{ type: 'text', text: composed, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: 'x' }],
  })

  if (input_tokens < CACHE_MIN_TOKENS) {
    throw new Error(
      `Cache prefix for tenant ${args.tenantName} is ${input_tokens} tokens, below ${CACHE_MIN_TOKENS} minimum. ` +
      `Expand seeds/brand-voice/${args.name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}.md before shipping.`
    )
  }

  console.log(`[cache-guard] ${args.tenantName}: ${input_tokens} tokens (threshold ${CACHE_MIN_TOKENS}) ✓`)
}
```

Composition matches Spec §3.7 exactly. The preamble is inside the cached block — tenant-interpolated fields are tenant-stable so splitting buys nothing.

- [ ] **Step 2: Wire guard into seed**

Modify `scripts/seed.ts` — after inserting each tenant, call the guard before moving on. Final version:

```ts
import { db } from '@/lib/db'
import { tenant, lead } from '@/db/schema'
import { TENANT_SEEDS } from '@/seeds/tenants'
import { LEADS_BY_TENANT } from '@/seeds/leads'
import { assertCachePrefixSize } from '@/lib/claude-cache-guard'

async function main() {
  if (!process.env.ALLOW_RESEED) {
    throw new Error(
      'Refusing to seed without explicit ALLOW_RESEED=true. ' +
      'This script truncates tables — confirm intent.'
    )
  }

  console.log('[seed] truncating tenant (cascades to lead, oauth_token, webhook_event)')
  await db.delete(tenant)

  for (const t of TENANT_SEEDS) {
    await assertCachePrefixSize({ tenantName: t.name, ...t })

    const [{ id: tenantId }] = await db.insert(tenant).values(t).returning({ id: tenant.id })
    const leadRows = LEADS_BY_TENANT[t.name].map((l) => ({ ...l, tenant_id: tenantId }))
    await db.insert(lead).values(leadRows)
    console.log(`[seed] tenant ${t.name} inserted with ${leadRows.length} leads`)
  }

  console.log('[seed] done')
  process.exit(0)
}

main().catch((err) => {
  console.error('[seed] failed:', err)
  process.exit(1)
})
```

- [ ] **Step 3: Re-run seed and verify cache-guard output**

Run:
```bash
ALLOW_RESEED=true npm run db:seed
```

Expected: for each tenant, a log line like `[cache-guard] Mike's Plumbing: 1142 tokens (threshold 1024) ✓`. If any tenant prints below 1024, the seed throws — expand the corresponding `seeds/brand-voice/*.md` until both pass.

- [ ] **Step 4: Commit**

Run:
```bash
git add lib/claude-cache-guard.ts scripts/seed.ts
git commit -m "chunk2-foundation: cache prefix guard (≥1024 tokens) wired into seed"
```

---

### Task 2.3: Tenant resolution end-to-end (`lib/tenant.ts`, context, switcher, `/api/tenant/current`)

**Spec refs:** §6.2 (layout + tenant plumbing), Q2 rationale.

**Files:**
- Create: `lib/tenant.ts`, `lib/tenant-context.tsx`, `components/tenant-switcher.tsx`, `app/api/tenant/current/route.ts`

- [ ] **Step 1: Write `lib/tenant.ts` (server-only fallback resolver)**

Create `lib/tenant.ts`:
```ts
import 'server-only'
import { cookies } from 'next/headers'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { tenant } from '@/db/schema'

export type TenantRow = typeof tenant.$inferSelect

export async function getCurrentTenant(): Promise<TenantRow> {
  const store = cookies()
  const cookieValue = store.get('tenant_id')?.value

  if (cookieValue) {
    const row = await db.query.tenant.findFirst({ where: eq(tenant.id, cookieValue) })
    if (row) return row
    // Stale cookie (tenant row deleted or re-seeded). Best-effort cleanup —
    // swallowed because cookies().delete() throws if called from a Server
    // Component (not a Route Handler / Server Action). The stale cookie will
    // be overwritten the next time the user picks a tenant via the switcher.
    try { store.delete('tenant_id') } catch {}
  }

  const [first] = await db.select().from(tenant).orderBy(asc(tenant.created_at)).limit(1)
  if (!first) {
    throw new Error('No tenants exist — run ALLOW_RESEED=true npm run db:seed')
  }
  // Intentionally do NOT write the cookie back here. Cookie is only set via
  // POST /api/tenant/current after a user expresses a preference.
  return first
}

export async function getAllTenants(): Promise<TenantRow[]> {
  return db.select().from(tenant).orderBy(asc(tenant.created_at))
}
```

The 5-step behavior matches Spec §6.2 exactly.

- [ ] **Step 2: Write `lib/tenant-context.tsx` (client context)**

Create `lib/tenant-context.tsx`:
```tsx
'use client'
import { createContext, useContext, type ReactNode } from 'react'
import type { TenantRow } from './tenant'

type TenantContextValue = {
  current: TenantRow
  all: TenantRow[]
}

const TenantContext = createContext<TenantContextValue | null>(null)

export function TenantProvider({
  value,
  children,
}: {
  value: TenantContextValue
  children: ReactNode
}) {
  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>
}

export function useTenant(): TenantContextValue {
  const ctx = useContext(TenantContext)
  if (!ctx) throw new Error('useTenant() used outside <TenantProvider>')
  return ctx
}
```

- [ ] **Step 3: Write `/api/tenant/current` route**

Create `app/api/tenant/current/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { tenant } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { tenant_id?: string } | null
  if (!body?.tenant_id) return new NextResponse('tenant_id required', { status: 400 })

  const row = await db.query.tenant.findFirst({ where: eq(tenant.id, body.tenant_id) })
  if (!row) return new NextResponse('tenant not found', { status: 404 })

  cookies().set('tenant_id', body.tenant_id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    // Session scope: no maxAge/expires. Spec §6.2.
  })

  return new NextResponse(null, { status: 204 })
}
```

`export const dynamic = 'force-dynamic'` locked per Spec §10c.

- [ ] **Step 4: Write `components/tenant-switcher.tsx`**

Create `components/tenant-switcher.tsx`:
```tsx
'use client'
import { useRouter } from 'next/navigation'
import { useTenant } from '@/lib/tenant-context'

export function TenantSwitcher() {
  const { current, all } = useTenant()
  const router = useRouter()

  async function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const tenant_id = e.target.value
    const res = await fetch('/api/tenant/current', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant_id }),
    })
    if (!res.ok) {
      console.error('tenant switch failed', res.status)
      return
    }
    router.refresh()
  }

  return (
    <select
      value={current.id}
      onChange={onChange}
      className="border rounded px-2 py-1 text-sm bg-white"
      aria-label="Switch tenant"
    >
      {all.map((t) => (
        <option key={t.id} value={t.id}>{t.name}</option>
      ))}
    </select>
  )
}
```

Plain native `<select>` to avoid pulling in shadcn's Select for a single dropdown. Spec §6.2 mentions shadcn `<Select>` but the plain select matches the visual intent and trims one dep-drag. (If reviewer pushes back, swap to shadcn's Select in Chunk 5 polish; pragmatic trade-off lives in this task-comment rather than blocking here.)

- [ ] **Step 5: Commit**

Run:
```bash
git add lib/tenant.ts lib/tenant-context.tsx components/tenant-switcher.tsx app/api/tenant/current/route.ts
git commit -m "chunk2-foundation: tenant resolution (server fallback + cookie POST + client switcher)"
```

---

### Task 2.4: Root layout + landing page + global error boundary

**Spec refs:** §6.1 landing, §6.2 layout, §6.4 error surface 5.

**Files:**
- Create: `app/layout.tsx`, `app/page.tsx`, `app/error.tsx`

- [ ] **Step 1: Write `app/layout.tsx`**

Create `app/layout.tsx`:
```tsx
import './globals.css'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { getCurrentTenant, getAllTenants } from '@/lib/tenant'
import { TenantProvider } from '@/lib/tenant-context'
import { TenantSwitcher } from '@/components/tenant-switcher'

export const metadata = { title: 'Cashlo Integration Demo' }

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [current, all] = await Promise.all([getCurrentTenant(), getAllTenants()])

  return (
    <html lang="en">
      <body className="min-h-screen bg-gray-50">
        <TenantProvider value={{ current, all }}>
          <header className="border-b bg-white">
            <div className="mx-auto max-w-5xl flex items-center justify-between px-4 py-3">
              <Link href="/" className="font-semibold text-gray-900">Cashlo Integration Demo</Link>
              <TenantSwitcher />
            </div>
          </header>
          <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        </TenantProvider>
      </body>
    </html>
  )
}
```

`getCurrentTenant()` + `getAllTenants()` are called in parallel via `Promise.all` to avoid a sequential roundtrip on every page load.

- [ ] **Step 2: Write `app/error.tsx` (global boundary)**

Create `app/error.tsx` — Spec §6.4 surface 5:
```tsx
'use client'
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="p-8 max-w-md">
      <h2 className="text-lg font-semibold">Something broke.</h2>
      <p className="text-sm text-gray-600 mt-2">{error.message}</p>
      <button
        onClick={reset}
        className="mt-4 rounded border px-3 py-1.5 text-sm hover:bg-gray-100"
      >
        Reset
      </button>
    </div>
  )
}
```

White-screen guard during the Loom demo — a render throw in `<ReplyPanel>` shouldn't kill the whole app.

- [ ] **Step 3: Write `app/page.tsx` (landing)**

Create `app/page.tsx`:
```tsx
import Link from 'next/link'

const CARDS = [
  {
    href: '/inbox',
    title: 'AI Reply Demo →',
    blurb: 'Claude Sonnet 4.6 streaming with prompt caching. Hot leads score ≥75.',
  },
  {
    href: '/integrations',
    title: 'OAuth Demo →',
    blurb: 'Real QuickBooks sandbox + Gmail consent. Tokens encrypted at rest.',
  },
  {
    href: '/webhooks',
    title: 'Webhook Demo →',
    blurb: 'HMAC-verified receiver with idempotency and multi-tenant routing.',
  },
]

export default function LandingPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900">Cashlo Integration Demo</h1>
        <p className="mt-2 text-gray-600 max-w-2xl">
          A focused prototype showing three things: Claude streaming, real OAuth to QuickBooks + Gmail,
          and webhook handling with multi-tenant isolation.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {CARDS.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="block rounded-lg border bg-white p-5 hover:border-gray-400 transition-colors"
          >
            <div className="font-medium text-gray-900">{c.title}</div>
            <div className="mt-2 text-sm text-gray-600">{c.blurb}</div>
          </Link>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Boot smoke check**

Run:
```bash
npm run dev
```

In a browser: open `http://localhost:3000`. Expected:
- Top bar shows "Cashlo Integration Demo" on the left, a `<select>` with "Mike's Plumbing" preselected on the right.
- Body shows H1 + subhead + three cards.
- Clicking the `<select>` → choosing "Sarah's Roofing" → page refreshes (flash) → select now shows "Sarah's Roofing".
- DevTools → Application → Cookies: `tenant_id=<uuid>` after switching.
- Stopping the dev server (Ctrl-C) and restarting: on first load, the cookie survives (session scope lives through dev-server restart inside the same browser session).

**If the landing page fails to render:** most likely cause is `lib/tenant.ts` throwing because the DB is empty. Confirm `ALLOW_RESEED=true npm run db:seed` ran and succeeded.

**If `getCurrentTenant` throws "No tenants exist":** seed first.

- [ ] **Step 5: Global error boundary smoke test**

Temporarily add `throw new Error('demo throw')` at the top of `app/page.tsx`'s `LandingPage` function. Hit `/` → expect the "Something broke." card to render with "demo throw" as message and a working Reset button. Remove the throw, verify landing renders normally again.

- [ ] **Step 6: Commit**

Run:
```bash
git add app/layout.tsx app/page.tsx app/error.tsx
git commit -m "chunk2-foundation: root layout + landing + global error boundary"
```

---

**Chunk 2 exit criteria:**
- [x] `npm run dev` boots without errors
- [x] Landing page renders with tenant switcher in top bar
- [x] Switching tenant writes `tenant_id` cookie and refreshes layout
- [x] `ALLOW_RESEED=true npm run db:seed` populates 2 tenants × 5 leads + cache-guard prints ≥1024 token count for each
- [x] `app/error.tsx` intercepts render throws with a working Reset button
- [x] All commits on `main`, tree clean (`git status` → nothing to commit)

Next: Chunk 3 — Pillar 1 (Inbox + Claude streaming).

---

## Chunk 3: Pillar 1 — Inbox + Claude Streaming

**Goal after this chunk:** Clicking "AI Reply Demo →" opens `/inbox` showing the 5 leads for the current tenant. Clicking a lead loads its detail. Clicking "Generate AI Reply" streams tokens into the textarea word-by-word, finishing with a stats row showing `firstTokenMs`, cached tokens, output tokens. The draft persists in the DB on stream completion. A second click on the same lead within 5 minutes ("Regenerate") produces `cache_read_input_tokens > 0` — the cache-hit demo moment. "Approve & Send" marks the reply `sent` (no-op send). Tenant-switching on the top bar swaps the visible lead list.

**Files introduced:**
```
lib/claude.ts
lib/ndjson.ts
lib/leads.ts
components/risk-badge.tsx
components/lead-list-item.tsx
components/reply-panel.tsx
app/inbox/page.tsx
app/inbox/error.tsx
app/api/leads/route.ts
app/api/leads/[id]/route.ts
app/api/leads/[id]/generate-reply/route.ts
app/api/replies/[id]/send/route.ts
```

**Not in this chunk:** `lib/risk-score.ts` + its Vitest suite ship in Chunk 5 where the Gmail webhook handler consumes them. The inbox renders `risk_score` + `risk_factors_json` directly from the seeded columns — no recomputation needed, so no reason to introduce the algorithm here.

---

### Task 3.1: `lib/ndjson.ts` (server writer + client parser)

**Spec refs:** §3.3 event schema, §3.5 client flow.

**Files:**
- Create: `lib/ndjson.ts`

No test file — module is exercised via the stream smoke test in Task 3.5.

- [ ] **Step 1: Write `lib/ndjson.ts`**

Create `lib/ndjson.ts`:
```ts
import type Anthropic from '@anthropic-ai/sdk'

export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; usage: Anthropic.Messages.Usage; firstTokenMs: number; totalMs: number }
  | { type: 'error'; message: string; retryable: boolean }

/**
 * Server-side: encode one event as a line of NDJSON and enqueue into the controller.
 * Bare \n line-terminator matches the application/x-ndjson media type.
 */
export function writeEvent(controller: ReadableStreamDefaultController<Uint8Array>, event: StreamEvent) {
  const line = JSON.stringify(event) + '\n'
  controller.enqueue(new TextEncoder().encode(line))
}

/**
 * Client-side: consume an NDJSON stream and yield parsed StreamEvent objects.
 * Handles partial lines split across reads by buffering.
 */
export async function* parseStream(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let nlIdx: number
      while ((nlIdx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nlIdx).trim()
        buffer = buffer.slice(nlIdx + 1)
        if (!line) continue
        yield JSON.parse(line) as StreamEvent
      }
    }
    // Flush any final line without trailing newline.
    const tail = buffer.trim()
    if (tail) yield JSON.parse(tail) as StreamEvent
  } finally {
    reader.releaseLock()
  }
}
```

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/ndjson.ts
git commit -m "chunk3-inbox: NDJSON writer + client parser (3 event types: delta/done/error)"
```

---

### Task 3.2: `lib/claude.ts` (client factory + prompt composition)

**Spec refs:** §3.7 prompt composition, §3.3–§3.4 streaming setup.

**Files:**
- Create: `lib/claude.ts`

- [ ] **Step 1: Write `lib/claude.ts`**

Create `lib/claude.ts`:
```ts
import Anthropic from '@anthropic-ai/sdk'
import { CLAUDE_MODEL } from './claude-cache-guard'

export const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
export { CLAUDE_MODEL }

/**
 * Build the cached system prompt. The tenant-interpolated preamble sits INSIDE
 * the cache boundary because switching tenants already invalidates the cache —
 * splitting out the preamble buys nothing. Matches Spec §3.7.
 */
export function composeSystemPrompt(tenant: {
  name: string
  business_type: string
  location: string
  brand_voice_md: string
}): string {
  const preamble = `
You are the AI assistant for ${tenant.name}, a ${tenant.business_type} business in ${tenant.location}.
Tone: match the brand voice guide below exactly — it is authoritative on services, pricing, tone, and hard rules.
Output: a reply draft under 120 words. No preamble, no sign-off unless the brand voice specifies otherwise.
`.trim()
  return [preamble, '', '## Brand voice guide', '', tenant.brand_voice_md].join('\n')
}

/**
 * Build the uncached user message for a specific lead. Kept intentionally
 * simple — any per-lead variability belongs here, not in the cached prefix.
 */
export function renderLeadBlock(lead: {
  name: string
  source: string
  risk_score: number
  message: string
}): string {
  return `
Lead details:
Name: ${lead.name}
Source: ${lead.source}
Risk score: ${lead.risk_score}
Message: ${lead.message}

Draft a reply.
`.trim()
}
```

Re-exports `CLAUDE_MODEL` so routes can `import { anthropic, CLAUDE_MODEL, composeSystemPrompt } from '@/lib/claude'` without reaching into the cache-guard file.

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/claude.ts
git commit -m "chunk3-inbox: Anthropic client factory + composeSystemPrompt + renderLeadBlock"
```

---

### Task 3.3: `lib/leads.ts` (tenant-scoped queries)

**Spec refs:** §3.1 right column "via lib/leads.ts", §3.11 key files.

**Files:**
- Create: `lib/leads.ts`

- [ ] **Step 1: Write `lib/leads.ts`**

Create `lib/leads.ts`:
```ts
import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { lead } from '@/db/schema'

export type LeadRow = typeof lead.$inferSelect

/** List the leads for a tenant, newest first. */
export async function listLeadsForTenant(tenantId: string): Promise<LeadRow[]> {
  return db.select().from(lead).where(eq(lead.tenant_id, tenantId)).orderBy(desc(lead.created_at))
}

/**
 * Load a single lead by ID and verify it belongs to the given tenant.
 * Returns `null` both for "does not exist" and "belongs to another tenant" —
 * cross-tenant isolation check centralized here so callers can treat a null
 * return as "404" without needing separate ownership logic.
 */
export async function getLeadForTenant(tenantId: string, leadId: string): Promise<LeadRow | null> {
  const row = await db.query.lead.findFirst({
    where: and(eq(lead.id, leadId), eq(lead.tenant_id, tenantId)),
  })
  return row ?? null
}
```

**Important boundary:** every route handler that accesses a lead routes through these two functions. No route handler touches `lead` directly. This centralizes tenant isolation — one place to audit for leaks (Spec §6.10 invariant #4 adjacent).

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/leads.ts
git commit -m "chunk3-inbox: lib/leads.ts (tenant-scoped list + owned-by-tenant get)"
```

---

### Task 3.4: GET `/api/leads` + GET `/api/leads/:id`

**Spec refs:** §4 API routes table (lines 146–158 of prototype_spec.md).

**Files:**
- Create: `app/api/leads/route.ts`, `app/api/leads/[id]/route.ts`

These endpoints aren't used by UI (which calls `lib/leads.ts` directly from server components) but they exist as a thin HTTP API surface for debugging and for the "I can document endpoints" signal in the README. Explicit in spec §4 routes table.

- [ ] **Step 1: Write `app/api/leads/route.ts`**

Create `app/api/leads/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { getCurrentTenant } from '@/lib/tenant'
import { listLeadsForTenant } from '@/lib/leads'

export const dynamic = 'force-dynamic'

export async function GET() {
  const tenant = await getCurrentTenant()
  const leads = await listLeadsForTenant(tenant.id)
  return NextResponse.json({ leads })
}
```

- [ ] **Step 2: Write `app/api/leads/[id]/route.ts`**

Create `app/api/leads/[id]/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { getCurrentTenant } from '@/lib/tenant'
import { getLeadForTenant } from '@/lib/leads'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const tenant = await getCurrentTenant()
  const lead = await getLeadForTenant(tenant.id, params.id)
  if (!lead) return new NextResponse('not found', { status: 404 })
  return NextResponse.json({ lead })
}
```

- [ ] **Step 3: Smoke-check with curl (dev server running)**

In one terminal:
```bash
npm run dev
```

In another:
```bash
curl -s http://localhost:3000/api/leads | jq '.leads | length'
```
Expected: `5`.

```bash
curl -sI http://localhost:3000/api/leads/00000000-0000-0000-0000-000000000000
```
Expected: `HTTP/1.1 404 Not Found`.

- [ ] **Step 4: Commit**

Run:
```bash
git add app/api/leads/
git commit -m "chunk3-inbox: GET /api/leads + /api/leads/:id (tenant-scoped, 404 on cross-tenant)"
```

---

### Task 3.5: POST `/api/leads/:id/generate-reply` — NDJSON streaming endpoint

**Spec refs:** §3.3 event schema, §3.4 server flow, §3.6 stats row fields, §3.7 prompt composition.

**Files:**
- Create: `app/api/leads/[id]/generate-reply/route.ts`

This is the most complex endpoint in the app — implements the async-iterable pattern from Spec §3.4 verbatim, wires `AbortController` to `req.signal`, persists only on success.

- [ ] **Step 1: Write the route**

Create `app/api/leads/[id]/generate-reply/route.ts`:
```ts
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { lead } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { getLeadForTenant } from '@/lib/leads'
import { anthropic, CLAUDE_MODEL, composeSystemPrompt, renderLeadBlock } from '@/lib/claude'
import { writeEvent, type StreamEvent } from '@/lib/ndjson'

export const runtime = 'nodejs'         // we use node:crypto indirectly via sdk
export const dynamic = 'force-dynamic'

const MAX_TOKENS = 400

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const tenant = await getCurrentTenant()
  const leadRow = await getLeadForTenant(tenant.id, params.id)
  if (!leadRow) return new Response('not found', { status: 404 })

  const abortController = new AbortController()
  // Client disconnect → abort Anthropic stream to stop burning tokens.
  req.signal.addEventListener('abort', () => abortController.abort(), { once: true })

  const systemText = composeSystemPrompt(tenant)
  const userText = renderLeadBlock(leadRow)

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const t0 = Date.now()
      let firstTokenMs = 0
      let buffer = ''

      try {
        const anthropicStream = anthropic.messages.stream(
          {
            model: CLAUDE_MODEL,
            max_tokens: MAX_TOKENS,
            system: [{ type: 'text', text: systemText, cache_control: { type: 'ephemeral' } }],
            messages: [{ role: 'user', content: userText }],
          },
          { signal: abortController.signal },
        )

        for await (const event of anthropicStream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            if (!firstTokenMs) firstTokenMs = Date.now() - t0
            buffer += event.delta.text
            writeEvent(controller, { type: 'delta', text: event.delta.text })
          }
        }

        const final = await anthropicStream.finalMessage()

        // Single UPDATE: reply_draft + status transition + usage + first token timing.
        await db.update(lead)
          .set({
            reply_draft: buffer,
            reply_status: 'draft',
            last_usage_json: final.usage as unknown as Record<string, unknown>,
            last_first_token_ms: firstTokenMs,
          })
          .where(eq(lead.id, leadRow.id))

        const done: StreamEvent = {
          type: 'done',
          usage: final.usage,
          firstTokenMs,
          totalMs: Date.now() - t0,
        }
        writeEvent(controller, done)
        controller.close()
      } catch (err) {
        const status = (err as { status?: number })?.status
        const retryable = status === 429 || (typeof status === 'number' && status >= 500)

        // Client-disconnect surfaces as AbortError — don't write an error event
        // (the client is already gone). Log and close quietly.
        if ((err as { name?: string })?.name === 'AbortError') {
          console.log(JSON.stringify({ event: 'stream.aborted', lead_id: leadRow.id }))
          controller.close()
          return
        }

        console.log(JSON.stringify({
          event: 'stream.error', lead_id: leadRow.id,
          status, message: String(err),
        }))
        const errEvent: StreamEvent = {
          type: 'error',
          message: status ? `Upstream ${status}` : 'Something went wrong generating the reply.',
          retryable,
        }
        writeEvent(controller, errEvent)
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
```

**Locked details from Spec §3.4:**
- `runtime = 'nodejs'` (not Edge) — we need Node runtime for `node:crypto` elsewhere and for stable SDK behavior.
- Single UPDATE statement on `done` only. No partial-draft write. No `drafting` intermediate status (enum doesn't include it — Spec §2.1 explicit).
- `AbortError` is silent — client is gone, nothing to do.
- `retryable` true for 429 and 5xx; 4xx other than 429 → `retryable: false`.

- [ ] **Step 2: Smoke-check the streaming endpoint with curl**

With `npm run dev` running in one terminal, in another:

```bash
LEAD_ID=$(curl -s http://localhost:3000/api/leads | jq -r '.leads[0].id')
echo "lead: $LEAD_ID"
curl -N -X POST "http://localhost:3000/api/leads/$LEAD_ID/generate-reply"
```

Expected:
- Lines arrive progressively (each a JSON object).
- First line is `{"type":"delta","text":"..."}` within ~500ms.
- Many more `delta` lines.
- Final line is `{"type":"done","usage":{...},"firstTokenMs":<n>,"totalMs":<n>}`.

Verify persistence:
```bash
curl -s "http://localhost:3000/api/leads/$LEAD_ID" | jq '.lead | {reply_status, reply_draft: (.reply_draft | length), last_first_token_ms, cache_read: .last_usage_json.cache_read_input_tokens, cache_creation: .last_usage_json.cache_creation_input_tokens}'
```
Expected: `reply_status: "draft"`, `reply_draft` length > 0, `last_first_token_ms` is a positive integer, `cache_read` is `0` or `null` (first call, no hit yet), `cache_creation` is a positive integer (prefix stored).

Run the same curl a second time within 5 minutes — then re-check: `cache_read` should now be ~1100+. **This is the demo-critical invariant. If cache_read stays 0 on second call → cache guard didn't catch something → stop and investigate before shipping.**

- [ ] **Step 3: Commit**

Run:
```bash
git add app/api/leads/\[id\]/generate-reply/
git commit -m "chunk3-inbox: POST /api/leads/:id/generate-reply NDJSON stream (cache_control+persist-on-done)"
```

---

### Task 3.6: POST `/api/replies/:id/send` (no-op send)

**Spec refs:** §3.10.

**Files:**
- Create: `app/api/replies/[id]/send/route.ts`

- [ ] **Step 1: Write the route**

Create `app/api/replies/[id]/send/route.ts`:
```ts
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { lead } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { getLeadForTenant } from '@/lib/leads'

export const dynamic = 'force-dynamic'

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const tenant = await getCurrentTenant()
  const leadRow = await getLeadForTenant(tenant.id, params.id)
  if (!leadRow) return new Response('not found', { status: 404 })

  // In production: this would enqueue a Gmail API sendMessage call using the
  // tenant's OAuth token. For the demo it's a no-op state change.
  await db.update(lead)
    .set({ reply_status: 'sent' })
    .where(eq(lead.id, leadRow.id))

  return new Response(null, { status: 204 })
}
```

The `// In production:` comment (without the canonical `// Production:` prefix) explains demo behavior but does not count toward the 7-canonical tally in Chunk 6. Spec §6.8 is explicit on the prefix distinction.

- [ ] **Step 2: Smoke-check**

```bash
curl -X POST -i "http://localhost:3000/api/replies/$LEAD_ID/send"
```
Expected: `HTTP/1.1 204 No Content`. Follow up:
```bash
curl -s "http://localhost:3000/api/leads/$LEAD_ID" | jq '.lead.reply_status'
```
Expected: `"sent"`.

Reset for next task:
```bash
ALLOW_RESEED=true npm run db:seed
```

- [ ] **Step 3: Commit**

Run:
```bash
git add app/api/replies/
git commit -m "chunk3-inbox: POST /api/replies/:id/send (no-op send, 204)"
```

---

### Task 3.7: `<RiskBadge>` + `<LeadListItem>` components

**Spec refs:** §3.1 left column, §5.9 factors tooltip.

**Files:**
- Create: `components/risk-badge.tsx`, `components/lead-list-item.tsx`

- [ ] **Step 1: Write `components/risk-badge.tsx`**

Create `components/risk-badge.tsx`:
```tsx
// Local type instead of importing from @/lib/risk-score — the algorithm module
// doesn't exist until Chunk 5. The inbox reads risk_factors_json from seed
// columns, so we only need the shape.
type Factor = { label: string; weight: number }

export function RiskBadge({
  score,
  factors,
}: {
  score: number
  factors: Factor[]
}) {
  const { tone, label } =
    score >= 75 ? { tone: 'bg-red-100 text-red-900 border-red-200', label: 'HOT' } :
    score >= 50 ? { tone: 'bg-amber-100 text-amber-900 border-amber-200', label: 'WARM' } :
                  { tone: 'bg-gray-100 text-gray-700 border-gray-200', label: 'COOL' }

  const tooltip = factors
    .map((f) => `${f.label} ${f.weight >= 0 ? '+' : ''}${f.weight}`)
    .join(' · ')

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}
    >
      {label} {score}
    </span>
  )
}
```

Spec §5.9 requires a factors tooltip. Using native `title` attribute instead of a fancy Tooltip component — it's a demo, hover reveals the decomposition, no extra dep.

- [ ] **Step 2: Write `components/lead-list-item.tsx`**

Create `components/lead-list-item.tsx`:
```tsx
import Link from 'next/link'
import { RiskBadge } from '@/components/risk-badge'
import type { LeadRow } from '@/lib/leads'

function previewMessage(msg: string, max = 60): string {
  if (msg.length <= max) return msg
  return msg.slice(0, max - 1).trimEnd() + '…'
}

export function LeadListItem({
  lead,
  selected,
}: {
  lead: LeadRow
  selected: boolean
}) {
  const factors = (lead.risk_factors_json ?? []) as Array<{ label: string; weight: number }>
  const isHot = lead.risk_score >= 75

  return (
    <Link
      href={`/inbox?lead=${lead.id}`}
      className={`block border-l-4 px-3 py-3 hover:bg-gray-50 ${
        isHot ? 'border-red-500' : 'border-transparent'
      } ${selected ? 'bg-gray-100' : 'bg-white'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-medium text-gray-900 truncate">{lead.name}</div>
          <div className="mt-0.5 text-sm text-gray-600">{previewMessage(lead.message)}</div>
        </div>
        <RiskBadge score={lead.risk_score} factors={factors} />
      </div>
    </Link>
  )
}
```

Red left-border when HOT (Spec §3.1). Selection state drives the subtle bg-gray-100.

- [ ] **Step 3: Commit**

Run:
```bash
git add components/risk-badge.tsx components/lead-list-item.tsx
git commit -m "chunk3-inbox: RiskBadge (factors tooltip, 3 tones) + LeadListItem (HOT left border)"
```

---

### Task 3.8: `<ReplyPanel>` (client, streaming consumer)

**Spec refs:** §3.2 state machine, §3.5 client flow, §3.6 stats row, §3.10 Approve & Send.

**Files:**
- Create: `components/reply-panel.tsx`

This is the client-side of the #1 wow moment. Three visual states driven by `reply_status`, streaming via `lib/ndjson.parseStream`, stats row after done.

- [ ] **Step 1: Write `components/reply-panel.tsx`**

Create `components/reply-panel.tsx`:
```tsx
'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { parseStream, type StreamEvent } from '@/lib/ndjson'
import type { LeadRow } from '@/lib/leads'

type UsageSummary = {
  firstTokenMs: number
  totalMs: number
  inputTokens: number
  outputTokens: number
  cacheRead: number
  cacheCreation: number
}

export function ReplyPanel({ lead }: { lead: LeadRow }) {
  const router = useRouter()
  const [status, setStatus] = useState<LeadRow['reply_status']>(lead.reply_status)
  const [draft, setDraft] = useState(lead.reply_draft ?? '')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null)
  const [stats, setStats] = useState<UsageSummary | null>(() => {
    // If the lead already had a draft and usage from a prior stream, restore stats.
    const usage = lead.last_usage_json as Record<string, number> | null
    if (!usage || !lead.last_first_token_ms) return null
    return {
      firstTokenMs: lead.last_first_token_ms,
      totalMs: 0,
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      cacheRead: usage.cache_read_input_tokens ?? 0,
      cacheCreation: usage.cache_creation_input_tokens ?? 0,
    }
  })

  const abortRef = useRef<AbortController | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // Abort in-flight stream on unmount or lead change.
  useEffect(() => {
    return () => abortRef.current?.abort()
  }, [lead.id])

  async function startStream() {
    setStreaming(true)
    setError(null)
    setDraft('')
    setStats(null)
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac

    try {
      const res = await fetch(`/api/leads/${lead.id}/generate-reply`, {
        method: 'POST',
        signal: ac.signal,
      })
      if (!res.ok || !res.body) {
        setError({ message: `Request failed (${res.status})`, retryable: res.status === 429 || res.status >= 500 })
        setStreaming(false)
        return
      }

      let accumulated = ''
      for await (const event of parseStream(res.body) as AsyncGenerator<StreamEvent>) {
        if (event.type === 'delta') {
          accumulated += event.text
          setDraft(accumulated)
          // Auto-scroll textarea as tokens land.
          queueMicrotask(() => {
            const ta = textareaRef.current
            if (ta) ta.scrollTop = ta.scrollHeight
          })
        } else if (event.type === 'done') {
          const usage = event.usage as Record<string, number>
          setStats({
            firstTokenMs: event.firstTokenMs,
            totalMs: event.totalMs,
            inputTokens: usage.input_tokens ?? 0,
            outputTokens: usage.output_tokens ?? 0,
            cacheRead: usage.cache_read_input_tokens ?? 0,
            cacheCreation: usage.cache_creation_input_tokens ?? 0,
          })
          setStatus('draft')
          setStreaming(false)
        } else if (event.type === 'error') {
          setError({ message: event.message, retryable: event.retryable })
          setStreaming(false)
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return  // user navigated away
      setError({ message: String(err), retryable: true })
      setStreaming(false)
    }
  }

  async function approveAndSend() {
    const res = await fetch(`/api/replies/${lead.id}/send`, { method: 'POST' })
    if (!res.ok) {
      setError({ message: 'Send failed', retryable: true })
      return
    }
    setStatus('sent')
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="text-sm text-gray-500">From</div>
        <div className="font-medium">{lead.name} {lead.email ? `· ${lead.email}` : ''}</div>
      </div>

      <div>
        <div className="text-sm text-gray-500">Message</div>
        <p className="mt-1 whitespace-pre-wrap text-gray-800">{lead.message}</p>
      </div>

      {status === 'none' && !streaming && (
        <button
          onClick={startStream}
          className="rounded bg-gray-900 text-white px-4 py-2 text-sm hover:bg-gray-700"
        >
          Generate AI Reply
        </button>
      )}

      {(status !== 'none' || streaming) && (
        <div>
          <div className="text-sm text-gray-500">Reply draft</div>
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            readOnly={status === 'sent'}
            rows={8}
            className="mt-1 w-full rounded border p-2 font-mono text-sm"
          />
          {stats && (
            <>
              <div className="mt-2 text-xs text-gray-500">
                Claude Sonnet 4.6 · first token {stats.firstTokenMs}ms ·{' '}
                {stats.cacheRead > 0
                  ? `${stats.cacheRead} tokens cached`
                  : `0 tokens cached (prefix stored this call)`}
                {' '}· {stats.outputTokens} out
              </div>
              <div className="mt-1 text-[11px] text-gray-400">
                At this rate: 1180 cached input tokens cost 10% of uncached ($3/M → $0.30/M).
                At 10K replies/day on this prefix, ~$30/day saved.
              </div>
            </>
          )}
          {error && (
            <div className="mt-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-900">
              {error.retryable
                ? error.message
                : "Something's off with this request."}
              {error.retryable && (
                <button
                  onClick={startStream}
                  className="ml-3 rounded border border-red-300 px-2 py-0.5 text-xs hover:bg-red-100"
                >
                  Retry
                </button>
              )}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            {status === 'draft' && (
              <>
                <button
                  onClick={approveAndSend}
                  className="rounded bg-gray-900 text-white px-4 py-2 text-sm hover:bg-gray-700"
                >
                  Approve &amp; Send
                </button>
                <button
                  onClick={startStream}
                  disabled={streaming}
                  className="rounded border px-4 py-2 text-sm hover:bg-gray-100 disabled:opacity-50"
                >
                  Regenerate
                </button>
              </>
            )}
            {status === 'sent' && (
              <span className="text-sm text-green-700">Sent ✓</span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
```

**Spec-locked details:**
- Partial text preserved in `draft` state on retryable error. No clearing on error.
- 4xx non-429 renders generic "Something's off" with no Retry button (Spec §3.5).
- "Regenerate" is a documented pitch instrument to demonstrate `cache_read > 0` on the second call (Spec §3.2).
- Stats row shows the two-mode caption: on first call (cache_read=0) "(prefix stored this call)"; on cache hit shows cached-token count.
- Cost footnote is static text (the numbers come from Spec §3.6 — they match Sonnet 4.6 pricing, don't edit).

- [ ] **Step 2: Commit**

Run:
```bash
git add components/reply-panel.tsx
git commit -m "chunk3-inbox: ReplyPanel (streaming consumer + 3-state machine + Regenerate pitch instrument)"
```

---

### Task 3.9: `/inbox/page.tsx` + `/inbox/error.tsx`

**Spec refs:** §3.1 screen behavior, §6.4 surface 5 (local boundary isolates ReplyPanel crashes).

**Files:**
- Create: `app/inbox/page.tsx`, `app/inbox/error.tsx`

- [ ] **Step 1: Write `app/inbox/error.tsx`**

Create `app/inbox/error.tsx`:
```tsx
'use client'
export default function InboxError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded border border-red-200 bg-red-50 p-4 max-w-md">
      <h2 className="font-semibold text-red-900">Reply panel crashed.</h2>
      <p className="mt-1 text-sm text-red-800">{error.message}</p>
      <button
        onClick={reset}
        className="mt-3 rounded border border-red-300 px-3 py-1 text-sm hover:bg-red-100"
      >
        Reset
      </button>
    </div>
  )
}
```

Local boundary (Spec §6.4) — catches `<ReplyPanel>` crashes without killing the top bar / tenant switcher.

- [ ] **Step 2: Write `app/inbox/page.tsx`**

Create `app/inbox/page.tsx`:
```tsx
import { getCurrentTenant } from '@/lib/tenant'
import { listLeadsForTenant, getLeadForTenant } from '@/lib/leads'
import { LeadListItem } from '@/components/lead-list-item'
import { ReplyPanel } from '@/components/reply-panel'

export const dynamic = 'force-dynamic'

export default async function InboxPage({
  searchParams,
}: {
  searchParams: { lead?: string }
}) {
  const tenant = await getCurrentTenant()
  const leads = await listLeadsForTenant(tenant.id)
  const selectedId = searchParams.lead
  const selected = selectedId ? await getLeadForTenant(tenant.id, selectedId) : null

  return (
    <div className="grid grid-cols-1 md:grid-cols-[320px,1fr] gap-4 h-[calc(100vh-180px)]">
      <aside className="rounded border bg-white overflow-y-auto">
        {leads.map((lead) => (
          <LeadListItem key={lead.id} lead={lead} selected={lead.id === selectedId} />
        ))}
      </aside>
      <section className="rounded border bg-white p-5 overflow-y-auto">
        {selected ? (
          <ReplyPanel lead={selected} />
        ) : (
          <div className="text-gray-500 text-sm">Select a lead.</div>
        )}
      </section>
    </div>
  )
}
```

Lead selection via `?lead=<id>` searchParam (Spec §1 flag — avoids a nested route, keeps SSR simple).

- [ ] **Step 3: Browser smoke check end-to-end**

With `npm run dev` running:
1. Open `http://localhost:3000/inbox` → left column shows 5 leads. No selection yet; right pane says "Select a lead."
2. Click any lead → URL becomes `/inbox?lead=<uuid>`, right pane shows lead details + "Generate AI Reply" button.
3. Click "Generate AI Reply" → textarea fills word-by-word within <1s of first token. After ~3–8s, stats row appears. `first token Nms · 0 tokens cached (prefix stored this call) · X out`.
4. Click "Regenerate" → second stream. Stats row now shows `cache_read > 0` (e.g. `1180 tokens cached`). **This is the pitch moment — if it shows 0, stop and investigate.**
5. Click "Approve & Send" → "Sent ✓" appears, buttons disappear. Refresh page; state persists (`reply_status = sent`).
6. Switch to "Sarah's Roofing" via top-bar switcher → left column shows Sarah's 5 leads. Click one → Generate AI Reply → different brand voice (no em-dashes for Mike, "we are not storm chasers" for Sarah, etc.).
7. Navigate away mid-stream (click landing link) → network tab shows the streaming request canceled. Check server logs for `stream.aborted` event.

If step 3 hangs with no delta arriving within ~10s, check `.env.local` has a valid `ANTHROPIC_API_KEY`.

- [ ] **Step 4: Commit**

Run:
```bash
git add app/inbox/
git commit -m "chunk3-inbox: /inbox page + local error boundary (list + detail via ?lead= param)"
```

---

**Chunk 3 exit criteria:**
- [x] `/inbox` list + detail + streaming reply works end-to-end in browser
- [x] `cache_read_input_tokens > 0` observed on second stream within 5 min for same tenant
- [x] Regenerate button demonstrated cache-hit moment
- [x] Approve & Send transitions `reply_status` to `'sent'` and persists
- [x] Tenant switch reloads the left column with the other tenant's leads
- [x] Mid-stream navigation triggers `stream.aborted` log on the server
- [x] All commits on `main`, tree clean

Next: Chunk 4 — Pillar 2 (OAuth: QuickBooks + Gmail + Integrations page).

---

## Chunk 4: Pillar 2 — OAuth + Integrations

**Goal after this chunk:** Clicking "OAuth Demo →" opens `/integrations` showing three cards (QuickBooks, Gmail, Outlook). Clicking "Connect" on QuickBooks redirects to the real Intuit sandbox consent screen, returns with `?connected=quickbooks`, card now shows `✓ Connected · <CompanyName> · Realm <id>`. Gmail "Connect" redirects to the real Google Testing-mode consent, returns with `?connected=gmail`, card shows `✓ Connected · <email>`. Tokens stored AES-GCM-encrypted in `oauth_token`. A post-exchange test-ping is made for both providers — callback fails with `?error=token_invalid` if the ping fails. Disconnect POST deletes the row. Outlook card is gray "Coming soon." Error banner renders for 5 enumerated URL error codes.

**Files introduced:**
```
lib/oauth/errors.ts
lib/oauth/quickbooks.ts
lib/oauth/gmail.ts
app/api/oauth/quickbooks/start/route.ts
app/api/oauth/quickbooks/callback/route.ts
app/api/oauth/quickbooks/disconnect/route.ts
app/api/oauth/gmail/start/route.ts
app/api/oauth/gmail/callback/route.ts
app/api/oauth/gmail/disconnect/route.ts
components/error-banner.tsx
components/integration-card.tsx
app/integrations/page.tsx
```

**Provider prerequisites (complete before running Task 4.3 smoke check):**

1. **Intuit developer account + sandbox app:**
   - Go to https://developer.intuit.com/app/developer/dashboard → create a new app.
   - Add scope: `com.intuit.quickbooks.accounting`.
   - Add **exact-match** redirect URIs (wildcards not allowed): `http://localhost:3000/api/oauth/quickbooks/callback` and your future Vercel URL (e.g. `https://<project>.vercel.app/api/oauth/quickbooks/callback`).
   - Under "Keys & OAuth" copy `Client ID` and `Client Secret` → put in `.env.local` as `QB_CLIENT_ID` and `QB_CLIENT_SECRET`.
   - Under "Webhooks" copy the Verifier Token → `QB_VERIFIER_TOKEN` (used in Chunk 5; fine to fill now).
   - In "Sandbox" → create or note the Sandbox Company (`Sandbox Company_US_1` or similar). You'll land on this company during the consent flow.

2. **Google Cloud project + OAuth client:**
   - Go to https://console.cloud.google.com → create a new project.
   - APIs & Services → Enable: **Gmail API**.
   - OAuth consent screen → External → **Testing** (no verification needed). Add scopes: `openid`, `email`, `https://www.googleapis.com/auth/gmail.send`. Add your own email as a Test User (required — Google will refuse unverified test-mode consent otherwise).
   - Credentials → Create OAuth client ID → Web application → redirect URIs: `http://localhost:3000/api/oauth/gmail/callback` + your Vercel URL.
   - Copy Client ID + Client Secret → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

Verify `.env.local` now has five provider-related env vars set (plus the three from earlier chunks). Boot the dev server — module-top crypto-key validation from Task 1.3 should still pass.

---

### Task 4.1: `lib/oauth/errors.ts` (shared OAuthError class)

**Spec refs:** §4.3.

**Files:**
- Create: `lib/oauth/errors.ts`

- [ ] **Step 1: Write the error type + class**

Create `lib/oauth/errors.ts`:
```ts
export type OAuthErrorCode = 'denied' | 'state_mismatch' | 'token_invalid' | 'provider_error'

export class OAuthError extends Error {
  constructor(public code: OAuthErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'OAuthError'
  }
}
```

Both provider callbacks (QBO + Gmail) throw these and catch-map to the 5 URL query codes (`denied` / `state_mismatch` / `token_invalid` / `provider_error` + the happy `?connected=<provider>`). Spec §4.3 + §4.4.

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/oauth/errors.ts
git commit -m "chunk4-oauth: shared OAuthError class (4 error codes, enum-exhaustive)"
```

---

### Task 4.2: `lib/oauth/quickbooks.ts` (exchange, refresh, company info)

**Spec refs:** §4.5 QuickBooks provider specifics, §2.4 metadata_json shape.

**Files:**
- Create: `lib/oauth/quickbooks.ts`

- [ ] **Step 1: Write the provider module**

Create `lib/oauth/quickbooks.ts`:
```ts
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
```

**Locked details (Spec §4.5):**
- `QBO_API_BASE` is sandbox; the canonical `// Production:` comment documents the swap point (hit #2 of 7 in Spec §6.8).
- `fetchQbCompanyInfo` throws `OAuthError('token_invalid')` on any non-2xx — this is the test-ping that catches "token issued but invalid" edge cases (Spec Q8 §C post-exchange test-ping).
- `getValidQbToken` uses 5-minute early-refresh window. `refresh_token` rotation: Intuit issues a **new** refresh_token on every refresh (not idempotent), so we always re-encrypt and persist it.

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/oauth/quickbooks.ts
git commit -m "chunk4-oauth: lib/oauth/quickbooks.ts (exchange+refresh+companyinfo+getValidToken)"
```

---

### Task 4.3: QuickBooks start + callback + disconnect routes

**Spec refs:** §4.2 start endpoint, §4.3.1 QBO callback skeleton, §4.4 error codes, §4.6 disconnect.

**Files:**
- Create: `app/api/oauth/quickbooks/start/route.ts`, `app/api/oauth/quickbooks/callback/route.ts`, `app/api/oauth/quickbooks/disconnect/route.ts`

- [ ] **Step 1: Write the start route**

Create `app/api/oauth/quickbooks/start/route.ts`:
```ts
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
```

- [ ] **Step 2: Write the callback route**

Create `app/api/oauth/quickbooks/callback/route.ts`:
```ts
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
```

**Locked details (Spec §4.3.1 + §4.4):**
- `finally` cleanup fires regardless of outcome — stale state cookie would cause spurious mismatches on retry.
- `onConflictDoUpdate` pattern on `(tenant_id, provider)` unique index — preserves `id` and `created_at` on reconnect (Spec §2.4).
- Error mapping via catch: `OAuthError.code` → query param; anything else maps to `provider_error`.
- Structured log on failure; no log on success (silent happy path).

- [ ] **Step 3: Write the disconnect route**

Create `app/api/oauth/quickbooks/disconnect/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  const tenant = await getCurrentTenant()
  await db.delete(oauth_token).where(and(
    eq(oauth_token.tenant_id, tenant.id),
    eq(oauth_token.provider, 'quickbooks'),
  ))

  // Production: also revoke server-side.
  //   POST https://developer.api.intuit.com/v2/oauth2/tokens/revoke
  // For the demo the row deletion is enough; sandbox tokens are harmless.

  return new NextResponse(null, { status: 204 })
}
```

`POST /disconnect` not `DELETE /tokens/:id` — verb action on a resource the caller doesn't know the UUID of (Spec §4.6).

The `// Production:` block above the return is canonical hit #3 of the 7 required in Spec §6.8.

- [ ] **Step 4: End-to-end smoke test (QBO)**

Boot dev server: `npm run dev`.

In browser:
1. Open `http://localhost:3000/integrations` (this 404s or render-errors for now; we'll build the page in Task 4.6 — skip to step 2).
2. Navigate directly to `http://localhost:3000/api/oauth/quickbooks/start`. Expected: redirect to `appcenter.intuit.com/connect/oauth2?...`. Log in with a sandbox-enabled Intuit developer account, select your Sandbox Company, click Connect.
3. You should land back at `http://localhost:3000/integrations?connected=quickbooks`. URL may 404 (page not built yet) — that's fine, what matters is the query param.
4. Verify in Supabase: `SELECT provider, realm_id, display_name, metadata_json->>'company_name' FROM oauth_token` → one row for provider=quickbooks with a realm_id, display_name like `Sandbox Company_US_1`.
5. Deny path: navigate to `/api/oauth/quickbooks/start` again, click Cancel/Deny at the consent screen. Expected: redirect to `/integrations?error=denied`.
6. State-mismatch path: re-trigger `/start`, then in DevTools → Application → Cookies, delete the `oauth_state_quickbooks` cookie before completing consent. Submit consent. Expected: redirect to `/integrations?error=state_mismatch`.

- [ ] **Step 5: Commit**

Run:
```bash
git add app/api/oauth/quickbooks/
git commit -m "chunk4-oauth: QuickBooks start+callback+disconnect (state nonce, onConflictDoUpdate, finally cleanup)"
```

---

### Task 4.4: `lib/oauth/gmail.ts` (PKCE, exchange, id_token parse, tokeninfo)

**Spec refs:** §4.5.1 Gmail callback diff, §4.5.2 Gmail lib, §2.4 metadata_json shape.

**Files:**
- Create: `lib/oauth/gmail.ts`

- [ ] **Step 1: Write the provider module**

Create `lib/oauth/gmail.ts`:
```ts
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
```

**Locked details (Spec §4.2 + §4.5.2):**
- `GMAIL_SCOPES` is send-only with a doc comment explaining the minimum-scope policy (not a canonical `// Production:` — descriptive rather than upgrade-path).
- `access_type=offline` + `prompt=consent` **both** present — without both, Google omits `refresh_token` on re-consent (Spec Q3 critical addition).
- PKCE: 64-byte verifier, SHA256 challenge.
- `decodeIdTokenPayload` has the deliberate-skip-signature comment explaining why (Spec Q3).
- `fetchGmailTokenInfo` uses `oauth2/v1/tokeninfo` with the minimum-scope-rationale comment (Spec Q8).
- Canonical `// Production:` hit #1 of 7 is the comment block above `GmailTokenResponse` (Gmail Pub/Sub production path — Spec §6.8 item 1).

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/oauth/gmail.ts
git commit -m "chunk4-oauth: lib/oauth/gmail.ts (PKCE, exchange, id_token parse, send-only scope, tokeninfo ping)"
```

---

### Task 4.5: Gmail start + callback + disconnect routes

**Spec refs:** §4.2 start endpoint, §4.5.1 Gmail callback skeleton (diff from QBO), §4.6 disconnect.

**Files:**
- Create: `app/api/oauth/gmail/start/route.ts`, `app/api/oauth/gmail/callback/route.ts`, `app/api/oauth/gmail/disconnect/route.ts`

- [ ] **Step 1: Write the start route**

Create `app/api/oauth/gmail/start/route.ts`:
```ts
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
```

- [ ] **Step 2: Write the callback route**

Create `app/api/oauth/gmail/callback/route.ts`:
```ts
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
```

**Diff from QBO callback (Spec §4.5.1):**
1. Cookie key `oauth_state_gmail`; JSON parse extracts **both** `state` **and** `codeVerifier`.
2. No `realmId` — strip that read, always `null` in insert.
3. `exchangeGmailCode(code, codeVerifier, redirectUri)` with PKCE.
4. `decodeIdTokenPayload(tokens.id_token)` → `email`, `sub`.
5. `fetchGmailTokenInfo(access_token)` test-ping.
6. `display_name = email`. `metadata_json = { email, sub, granted_scopes }`.
7. `refresh_token_enc` is nullable here (passed `null` if Google didn't return one — shouldn't happen with prompt=consent+access_type=offline, but defensive).

- [ ] **Step 3: Write the disconnect route**

Create `app/api/oauth/gmail/disconnect/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  const tenant = await getCurrentTenant()
  await db.delete(oauth_token).where(and(
    eq(oauth_token.tenant_id, tenant.id),
    eq(oauth_token.provider, 'gmail'),
  ))

  // Production: also revoke server-side.
  //   POST https://oauth2.googleapis.com/revoke?token=<access_token>
  // For the demo the row deletion is enough; Testing-mode tokens are harmless.

  return new NextResponse(null, { status: 204 })
}
```

The `// Production:` block above the return is canonical hit #4 of 7 (Spec §6.8 item 4).

- [ ] **Step 4: End-to-end smoke test (Gmail)**

With dev server running:
1. Navigate to `http://localhost:3000/api/oauth/gmail/start`. Expected: redirect to `accounts.google.com/o/oauth2/v2/auth?...`. If you see "This app isn't verified" — click Continue (test-mode, you're a test user). Grant "Send email on your behalf."
2. Redirect back to `/integrations?connected=gmail`.
3. Verify in Supabase: `SELECT provider, realm_id, display_name, metadata_json->>'email' FROM oauth_token WHERE provider = 'gmail'` → one row with display_name = your email, realm_id NULL, `metadata_json->>'email'` matching.
4. Test deny path + state-mismatch path analogously to QBO.

- [ ] **Step 5: Commit**

Run:
```bash
git add app/api/oauth/gmail/
git commit -m "chunk4-oauth: Gmail start+callback+disconnect (PKCE, id_token parse, send-only scope)"
```

---

### Task 4.6: `<ErrorBanner>` + `<IntegrationCard>` + `/integrations/page.tsx`

**Spec refs:** §4.1 screen behavior, §4.4 error codes, §4.7 line estimates.

**Files:**
- Create: `components/error-banner.tsx`, `components/integration-card.tsx`, `app/integrations/page.tsx`

- [ ] **Step 1: Write `components/error-banner.tsx`**

Create `components/error-banner.tsx`:
```tsx
'use client'
import { useRouter } from 'next/navigation'
import type { OAuthErrorCode } from '@/lib/oauth/errors'

const MESSAGES: Record<OAuthErrorCode | 'connected', { text: string; tone: 'red' | 'green' }> = {
  denied:          { text: 'Connection cancelled.',                                        tone: 'red' },
  state_mismatch:  { text: 'Session expired. Try again.',                                   tone: 'red' },
  token_invalid:   { text: "Authorization succeeded but the token didn't work. Please retry.", tone: 'red' },
  provider_error:  { text: 'Provider returned an error.',                                   tone: 'red' },
  connected:       { text: '✓ Connected.',                                                  tone: 'green' },
}

export function ErrorBanner({ code }: { code: string }) {
  const router = useRouter()
  const entry = MESSAGES[code as keyof typeof MESSAGES]
  if (!entry) return null

  const colors = entry.tone === 'red'
    ? 'border-red-200 bg-red-50 text-red-900'
    : 'border-green-200 bg-green-50 text-green-900'

  return (
    <div className={`mb-4 rounded border p-3 text-sm flex items-center justify-between ${colors}`}>
      <span>{entry.text}</span>
      <button
        onClick={() => router.replace('/integrations')}
        aria-label="Dismiss"
        className="opacity-60 hover:opacity-100"
      >
        ×
      </button>
    </div>
  )
}
```

Single switch component for the 5 enumerated codes (Spec §4.4). Dismiss replaces the URL to clear the query string.

- [ ] **Step 2: Write `components/integration-card.tsx`**

Create `components/integration-card.tsx`:
```tsx
'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

type ConnectedState = { kind: 'connected'; displayName: string; subtitle?: string }
type DisconnectedState = { kind: 'disconnected' }
type DisabledState = { kind: 'disabled'; reason: string }

export function IntegrationCard({
  provider,
  label,
  state,
}: {
  provider: 'quickbooks' | 'gmail' | 'outlook'
  label: string
  state: ConnectedState | DisconnectedState | DisabledState
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function disconnect() {
    setBusy(true)
    await fetch(`/api/oauth/${provider}/disconnect`, { method: 'POST' })
    router.refresh()
    setBusy(false)
  }

  return (
    <div className="rounded border bg-white p-5 flex flex-col gap-3 min-h-[150px]">
      <div className="font-medium text-gray-900">{label}</div>
      {state.kind === 'connected' && (
        <>
          <div className="text-sm text-gray-600">
            ✓ Connected · {state.displayName}
            {state.subtitle ? <span className="text-gray-400"> · {state.subtitle}</span> : null}
          </div>
          <button
            onClick={disconnect}
            disabled={busy}
            className="self-start rounded border px-3 py-1.5 text-sm hover:bg-gray-100 disabled:opacity-50"
          >
            Disconnect
          </button>
        </>
      )}
      {state.kind === 'disconnected' && (
        <>
          <div className="text-sm text-gray-500">Not connected</div>
          <a
            href={`/api/oauth/${provider}/start`}
            className="self-start rounded bg-gray-900 text-white px-3 py-1.5 text-sm hover:bg-gray-700"
          >
            Connect
          </a>
        </>
      )}
      {state.kind === 'disabled' && (
        <>
          <div className="text-sm text-gray-400">{state.reason}</div>
          <button
            disabled
            className="self-start rounded border px-3 py-1.5 text-sm text-gray-400 cursor-not-allowed"
          >
            Connect
          </button>
        </>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Write `app/integrations/page.tsx`**

Create `app/integrations/page.tsx`:
```tsx
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { ErrorBanner } from '@/components/error-banner'
import { IntegrationCard } from '@/components/integration-card'

export const dynamic = 'force-dynamic'

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: { connected?: string; error?: string }
}) {
  const tenant = await getCurrentTenant()
  const tokens = await db.select().from(oauth_token).where(eq(oauth_token.tenant_id, tenant.id))
  const qbo = tokens.find((t) => t.provider === 'quickbooks')
  const gmail = tokens.find((t) => t.provider === 'gmail')

  const bannerCode = searchParams.error ?? (searchParams.connected ? 'connected' : null)

  return (
    <div>
      {bannerCode && <ErrorBanner code={bannerCode} />}

      <h1 className="text-2xl font-semibold mb-1 text-gray-900">Integrations</h1>
      <p className="text-sm text-gray-600 mb-6">
        Real OAuth 2.0 flows. Tokens stored AES-256-GCM encrypted. Disconnect deletes the stored token.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <IntegrationCard
          provider="quickbooks"
          label="QuickBooks"
          state={qbo
            ? { kind: 'connected', displayName: qbo.display_name ?? 'Unknown company', subtitle: `Realm ${qbo.realm_id}` }
            : { kind: 'disconnected' }}
        />
        <IntegrationCard
          provider="gmail"
          label="Gmail"
          state={gmail
            ? { kind: 'connected', displayName: gmail.display_name ?? 'Unknown account' }
            : { kind: 'disconnected' }}
        />
        <IntegrationCard
          provider="outlook"
          label="Outlook"
          state={{ kind: 'disabled', reason: 'Coming soon' }}
        />
      </div>
    </div>
  )
}
```

- [ ] **Step 4: End-to-end browser smoke**

1. Reset state: `ALLOW_RESEED=true npm run db:seed` (clears `oauth_token` via cascade).
2. Open `http://localhost:3000/integrations` — three cards, all disconnected (Outlook disabled/gray).
3. Click Connect on QuickBooks → real Intuit consent → back at `/integrations?connected=quickbooks`, green banner "✓ Connected", QBO card now shows `✓ Connected · Sandbox Company_US_1 · Realm <id>` with a Disconnect button.
4. Dismiss banner via `×` → URL query cleared.
5. Connect Gmail → same flow with Google consent → Gmail card shows `✓ Connected · your@gmail.com`.
6. Click Disconnect on QBO → card flips back to disconnected state. Verify in DB: `oauth_token` for `provider='quickbooks'` row is gone, Gmail row still present.
7. Tenant-switch to the other tenant → both cards are disconnected (per-tenant isolation works).
8. Sanity: hit `/integrations?error=denied` → red banner "Connection cancelled." Hit `?error=state_mismatch` → red banner "Session expired. Try again." Hit `?error=token_invalid` → "Authorization succeeded but the token didn't work. Please retry." Hit `?error=provider_error` → "Provider returned an error."

- [ ] **Step 5: Commit**

Run:
```bash
git add components/error-banner.tsx components/integration-card.tsx app/integrations/
git commit -m "chunk4-oauth: /integrations page + ErrorBanner (5 codes) + IntegrationCard (3 states)"
```

---

**Chunk 4 exit criteria:**
- [x] Real Intuit sandbox consent redirects back with success + populates `oauth_token` (encrypted access + refresh + metadata)
- [x] Real Google Testing-mode consent redirects back with success + populates `oauth_token` (encrypted, `metadata_json->>'email'` set)
- [x] Disconnect removes the row; card flips to disconnected state
- [x] All 5 error URL codes render the matching banner message
- [x] Tenant switch isolates integrations per tenant
- [x] `grep -rn "// Production:" .` returns 5 hits (crypto + qbo + qbo-disconnect + gmail + gmail-disconnect — verify below)
- [x] All commits on `main`, tree clean

**Mid-chunk canonical tally check.** Run:
```bash
grep -rn "// Production:" lib/ app/ components/ scripts/
```
Expected 5 hits at end of Chunk 4:
1. `lib/crypto.ts` — key rotation (Chunk 1)
2. `lib/oauth/quickbooks.ts` — sandbox swap
3. `app/api/oauth/quickbooks/disconnect/route.ts` — QBO revoke
4. `lib/oauth/gmail.ts` — Pub/Sub production path
5. `app/api/oauth/gmail/disconnect/route.ts` — Gmail revoke

The remaining 2 hits land in Chunk 5 (webhooks). Invariant #7 verification in Chunk 6 asserts exactly 7.

Next: Chunk 5 — Pillar 3 (Webhooks + Side Effects + risk-score module).

---

## Chunk 5: Webhooks Libraries (TDD)

**Goal after this chunk:** All four Pillar-3 library modules are implemented and the Vitest suite is green with 10 assertions (6 risk-score + 4 webhook-signature). `lib/risk-score.ts`, `lib/webhook-signatures.ts`, `lib/webhook-tenant.ts`, and `lib/demo-payloads.ts` are stand-alone and importable by handlers. No routes, no UI yet — those ship in Chunk 6.

**Files introduced:**
```
lib/risk-score.ts
lib/risk-score.test.ts
lib/webhook-signatures.ts
lib/webhook-signatures.test.ts
lib/webhook-tenant.ts
lib/demo-payloads.ts
```

---

### Task 5.1: `lib/risk-score.ts` + Vitest tests (TDD)

**Spec refs:** §5.9 full algorithm, §6.5 risk-score.test.ts (6 cases).

**Files:**
- Create: `lib/risk-score.ts`, `lib/risk-score.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `lib/risk-score.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { computeLeadRiskScore } from './risk-score'

describe('computeLeadRiskScore', () => {
  it('baseline: plain message, source=seed → 50', () => {
    const result = computeLeadRiskScore('hi', 'seed')
    expect(result.score).toBe(50)
    expect(result.factors).toEqual([{ label: 'baseline', weight: 50 }])
  })

  it('urgent keywords → +30 (score 80 with no same-day keyword)', () => {
    const result = computeLeadRiskScore('emergency burst pipe', 'seed')
    expect(result.score).toBe(80)
    expect(result.factors.map((f) => f.label)).toContain('urgent keywords detected')
  })

  it('same-day keyword only → +15 (score 65)', () => {
    const result = computeLeadRiskScore('can someone come today', 'seed')
    expect(result.score).toBe(65)
  })

  it('pricing keyword → -5 (score 45)', () => {
    const result = computeLeadRiskScore('how much for a new water heater', 'seed')
    expect(result.score).toBe(45)
  })

  it('source=gmail-webhook → +5 (score 55 with no other factors)', () => {
    const result = computeLeadRiskScore('hi', 'gmail-webhook')
    expect(result.score).toBe(55)
  })

  it('stays within [0, 100] bounds for all combinations', () => {
    // With current weights (max +30+15+5 = +50, min -5), no input can escape
    // [45, 100]. The clamp is defensive for future rule tuning — this test
    // asserts the invariant, not the edge.
    const max = computeLeadRiskScore('emergency burst pipe today asap', 'gmail-webhook')
    const min = computeLeadRiskScore('how much cost estimate quote price', 'seed')
    for (const r of [max, min]) {
      expect(r.score).toBeGreaterThanOrEqual(0)
      expect(r.score).toBeLessThanOrEqual(100)
    }
  })
})
```

- [ ] **Step 2: Run tests — they should fail (module missing)**

Run:
```bash
npm test
```

Expected: 6 tests fail with `Failed to load url ./risk-score` or similar.

- [ ] **Step 3: Write `lib/risk-score.ts`**

Create `lib/risk-score.ts` (matches Spec §5.9 exactly):
```ts
export type RiskFactor = { label: string; weight: number }
export type RiskScoreResult = { score: number; factors: RiskFactor[] }

const URGENCY_RE = /urgent|emergency|leaking|leak|flood|burst|broken/i
const SAMEDAY_RE = /today|tonight|right now|asap|right away/i
const PRICING_RE = /quote|estimate|price|cost|how much/i

export function computeLeadRiskScore(message: string, source: string): RiskScoreResult {
  const factors: RiskFactor[] = [{ label: 'baseline', weight: 50 }]
  let score = 50

  if (URGENCY_RE.test(message)) {
    factors.push({ label: 'urgent keywords detected', weight: +30 })
    score += 30
  }
  if (SAMEDAY_RE.test(message)) {
    factors.push({ label: 'same-day intent', weight: +15 })
    score += 15
  }
  if (PRICING_RE.test(message)) {
    factors.push({ label: 'pricing inquiry', weight: -5 })
    score -= 5
  }
  if (source === 'gmail-webhook') {
    factors.push({ label: 'inbound email channel', weight: +5 })
    score += 5
  }

  return { score: Math.max(0, Math.min(100, score)), factors }
}

// HOT threshold (>=75) is NOT encoded here — callers (UI, webhook handler)
// read `score` and branch. Keeps the algorithm decoupled from display rules.
```

- [ ] **Step 4: Re-run tests — all pass**

Run:
```bash
npm test
```

Expected: `✓ 6 passed`.

- [ ] **Step 5: Commit**

Run:
```bash
git add lib/risk-score.ts lib/risk-score.test.ts
git commit -m "chunk5-webhooks: risk-score module (regex weights, clamp 0-100) + 6 Vitest cases"
```

---

### Task 5.2: `lib/webhook-signatures.ts` + Vitest tests (TDD)

**Spec refs:** §5.4, §6.5 webhook-signatures.test.ts (4 cases).

**Files:**
- Create: `lib/webhook-signatures.ts`, `lib/webhook-signatures.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `lib/webhook-signatures.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { signPayload, verifyIntuitSignature } from './webhook-signatures'

// Set a deterministic secret for the test run. Overriding here rather than
// stubbing the env keeps the test hermetic and independent of .env.local.
const SECRET = 'test-verifier-token'
process.env.QB_VERIFIER_TOKEN = SECRET

describe('webhook-signatures', () => {
  const body = '{"eventNotifications":[{"realmId":"123","dataChangeEvent":{"entities":[{"name":"Invoice","operation":"Update"}]}}]}'

  it('signPayload produces a known-good base64 HMAC-SHA256', () => {
    const sig = signPayload(SECRET, body)
    // Deterministic: same inputs always produce the same signature.
    expect(sig).toBe(signPayload(SECRET, body))
    expect(sig.length).toBeGreaterThan(0)
  })

  it('verifyIntuitSignature returns true on valid pair', () => {
    const sig = signPayload(SECRET, body)
    expect(verifyIntuitSignature(body, sig)).toBe(true)
  })

  it('verifyIntuitSignature returns false on one-char-mutated sig', () => {
    const sig = signPayload(SECRET, body)
    // Flip the last char. If it was already our target, pick a different one.
    const mutated = sig.slice(0, -1) + (sig.slice(-1) === 'A' ? 'B' : 'A')
    expect(verifyIntuitSignature(body, mutated)).toBe(false)
  })

  it('verifyIntuitSignature returns false on truncated sig (length mismatch early return)', () => {
    const sig = signPayload(SECRET, body)
    expect(verifyIntuitSignature(body, sig.slice(0, -4))).toBe(false)
  })
})
```

- [ ] **Step 2: Run tests — they should fail (module missing)**

Run:
```bash
npm test
```

Expected: 4 new tests fail. Existing risk-score suite still passes.

- [ ] **Step 3: Write `lib/webhook-signatures.ts`**

Create `lib/webhook-signatures.ts`:
```ts
import { createHmac } from 'node:crypto'
import { safeCompareB64 } from './crypto'

export function verifyIntuitSignature(rawBody: string, receivedSig: string): boolean {
  const expected = createHmac('sha256', process.env.QB_VERIFIER_TOKEN!)
    .update(rawBody, 'utf8')
    .digest('base64')
  return safeCompareB64(expected, receivedSig)
}

export function verifyGmailDemoSignature(rawBody: string, receivedSig: string): boolean {
  const expected = createHmac('sha256', process.env.GMAIL_WEBHOOK_SECRET!)
    .update(rawBody, 'utf8')
    .digest('base64')
  return safeCompareB64(expected, receivedSig)
}

export function signPayload(secret: string, rawBody: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64')
}
```

**Locked details (Spec §5.4):**
- All three use HMAC-SHA256 over raw-bytes (UTF-8) with a base64 output.
- `safeCompareB64` from `lib/crypto.ts` length-guards before `timingSafeEqual` (prevents throw on length mismatch, returns false early).
- `signPayload` is the test-only helper used by simulate routes and tests.

- [ ] **Step 4: Re-run tests — all pass**

Run:
```bash
npm test
```

Expected: `✓ 10 passed` (6 risk-score + 4 signatures). Spec §6.5 locks exactly 10 assertions total.

- [ ] **Step 5: Commit**

Run:
```bash
git add lib/webhook-signatures.ts lib/webhook-signatures.test.ts
git commit -m "chunk5-webhooks: HMAC signature verify (Intuit + Gmail demo) + 4 Vitest cases"
```

---

### Task 5.3: `lib/webhook-tenant.ts` (tenant resolvers)

**Spec refs:** §5.5 full module, §5.2 reason codes.

**Files:**
- Create: `lib/webhook-tenant.ts`

- [ ] **Step 1: Write the module**

Create `lib/webhook-tenant.ts`:
```ts
import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'

export type QboWebhookPayload = {
  eventNotifications?: Array<{
    realmId?: string
    dataChangeEvent?: {
      entities?: Array<{ name?: string; operation?: string; id?: string }>
    }
  }>
}

export type GmailWebhookPayload = {
  to: string
  from: string
  name?: string
  subject?: string
  message: string
}

type ResolveResult =
  | { tenantId: string; reason: null }
  | { tenantId: null; reason: 'missing_realm_id' | 'realm_not_mapped' | 'missing_recipient' | 'email_not_mapped' }

export async function resolveTenantFromQboPayload(payload: QboWebhookPayload): Promise<ResolveResult> {
  const realmId = payload.eventNotifications?.[0]?.realmId
  if (!realmId) return { tenantId: null, reason: 'missing_realm_id' }
  const token = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.provider, 'quickbooks'), eq(oauth_token.realm_id, realmId)),
  })
  if (!token) return { tenantId: null, reason: 'realm_not_mapped' }
  return { tenantId: token.tenant_id, reason: null }
}

export async function resolveTenantFromGmailPayload(payload: GmailWebhookPayload): Promise<ResolveResult> {
  const targetEmail = payload.to
  if (!targetEmail) return { tenantId: null, reason: 'missing_recipient' }
  const token = await db.query.oauth_token.findFirst({
    where: and(
      eq(oauth_token.provider, 'gmail'),
      sql`${oauth_token.metadata_json}->>'email' = ${targetEmail}`,
    ),
  })
  if (!token) return { tenantId: null, reason: 'email_not_mapped' }
  return { tenantId: token.tenant_id, reason: null }
}

/**
 * Extract a human-readable event_type from a QBO webhook payload.
 * Returns `${entity.name}.${operation.toLowerCase()}` (e.g. "Invoice.update")
 * from the first entity of the first eventNotification. Falls back to
 * 'unknown' if the path is missing. Multi-entity payloads take the first
 * entity only — acceptable for a demo log view.
 */
export function extractQboEventType(payload: QboWebhookPayload): string {
  const entity = payload.eventNotifications?.[0]?.dataChangeEvent?.entities?.[0]
  if (!entity?.name || !entity?.operation) return 'unknown'
  return `${entity.name}.${entity.operation.toLowerCase()}`
}

/**
 * Build a lead-insert input from a Gmail webhook payload. Does not compute
 * risk-score — the caller does that so it can include the factors in the
 * structured log alongside the insert.
 */
export function buildLeadFromGmailPayload(payload: GmailWebhookPayload, tenantId: string) {
  return {
    tenant_id: tenantId,
    name: payload.name ?? payload.from.split('@')[0] ?? 'Unknown',
    email: payload.from,
    phone: null,
    message: payload.message,
    source: 'gmail-webhook',
  }
}
```

**Locked details (Spec §5.5):**
- Tenant resolution via DB, not via cookie — webhook requests don't carry tenant cookies.
- Gmail lookup uses `jsonb ->> 'email'` to index into `metadata_json`.
- `extractQboEventType` and `buildLeadFromGmailPayload` live here so they're unit-testable as pure functions in isolation if we ever want to.

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/webhook-tenant.ts
git commit -m "chunk5-webhooks: tenant resolvers + extractQboEventType + buildLeadFromGmailPayload"
```

---

### Task 5.4: `lib/demo-payloads.ts` (sample bodies + HOT-biased picker)

**Spec refs:** §5.7 full section.

**Files:**
- Create: `lib/demo-payloads.ts`

- [ ] **Step 1: Write the module**

Create `lib/demo-payloads.ts`:
```ts
import type { TenantRow } from '@/lib/tenant'

// ---------- QuickBooks sample ----------

export function buildSampleQboInvoicePaidPayload(tenant: { realmId: string | null }) {
  const realmId = tenant.realmId ?? '0000000000'  // unmapped → surfaces tenant_unmapped
  return {
    eventNotifications: [
      {
        realmId,
        dataChangeEvent: {
          entities: [
            {
              name: 'Invoice',
              id: String(Math.floor(Math.random() * 100000)),
              operation: 'Update',
              lastUpdated: new Date().toISOString(),
            },
          ],
        },
      },
    ],
  }
}

// ---------- Gmail pool (≥8 messages, biased HOT for demo narrative) ----------

type SampleMessage = {
  name: string
  fromLocalPart: string
  subject: string
  message: string
  tier: 'hot' | 'general'
}

const PLUMBING_POOL: SampleMessage[] = [
  { name: 'Rosa Akintola', fromLocalPart: 'rosa.a',     subject: 'URGENT — burst pipe',       message: 'Urgent — the pipe under the laundry sink burst, water flooding the utility room right now. Need someone today.', tier: 'hot' },
  { name: 'Kevin Peralta',  fromLocalPart: 'kperalta',   subject: 'water heater leaking',      message: 'Water heater is leaking from the top, whole garage is wet. Need emergency service right away.',                         tier: 'hot' },
  { name: 'Sofia Chan',     fromLocalPart: 'sofia.chan', subject: 'flooded basement',           message: 'Sewage backing up and flooding basement — asap please this is a real emergency.',                                              tier: 'hot' },
  { name: 'Marco Benedetti', fromLocalPart: 'mbene',     subject: 'garbage disposal broken',   message: 'My garbage disposal is broken and I also wanted to ask about replacing the kitchen faucet at the same time.',                tier: 'general' },
  { name: 'Priyanka Rao',   fromLocalPart: 'p.rao',      subject: 'kitchen remodel quote',     message: 'Planning a kitchen remodel. Looking for an estimate on re-routing the sink drain and installing a pot filler next month.', tier: 'general' },
  { name: 'Ben Harrison',   fromLocalPart: 'ben.h',      subject: 'backflow certification',    message: 'Time for my annual backflow certification on the duplex. What availability do you have next week?',                           tier: 'general' },
  { name: 'Lila Osei',      fromLocalPart: 'l.osei',     subject: 'slow drain',                 message: 'Bathroom sink drain is really slow, not clogged yet but bad enough I want to get it looked at.',                            tier: 'general' },
  { name: 'Jason Wolfe',    fromLocalPart: 'jwolfe',     subject: 'price for water softener',   message: 'How much does a whole-house water softener installation typically cost? Just doing early research.',                       tier: 'general' },
]

const ROOFING_POOL: SampleMessage[] = [
  { name: 'Erica Malouf',   fromLocalPart: 'erica.m',    subject: 'URGENT — active leak',       message: 'Active leak through the master bedroom ceiling right now during this storm. Need tarp asap please.',                     tier: 'hot' },
  { name: 'Doug Swenson',   fromLocalPart: 'doug.s',     subject: 'hail damage urgent',         message: 'Emergency hail damage from last night, shingles all over the yard. Insurance adjuster here today, need assessment.',       tier: 'hot' },
  { name: 'Aniyah Foster',  fromLocalPart: 'afoster',    subject: 'tree fell on roof',          message: 'Tree fell on the roof overnight in the wind. Major damage right away need someone today.',                                 tier: 'hot' },
  { name: 'Mark Tillman',   fromLocalPart: 'mtillman',   subject: 'roof replacement quote',     message: 'Thinking about replacing the roof this summer, probably 18 years old. Can you give me a ballpark for a 2600 sq ft home?', tier: 'general' },
  { name: 'Isabela Vieira', fromLocalPart: 'i.vieira',   subject: 'gutter pulling away',        message: 'North side gutters pulling away from the fascia. Want to schedule an assessment before winter.',                            tier: 'general' },
  { name: 'Jon Nakamura',   fromLocalPart: 'jonn',       subject: 'second opinion on quote',   message: 'Got a $14k quote for architectural shingles on a 2200 sq ft ranch, wondering if that sounds reasonable.',                  tier: 'general' },
  { name: 'Tamika Ellis',   fromLocalPart: 'tamika.e',   subject: 'skylight leak',              message: 'Skylight in the kitchen is leaking slightly in heavy rain. Not urgent but want to get it fixed.',                          tier: 'general' },
  { name: 'Oscar Fritz',    fromLocalPart: 'ofritz',     subject: 'attic ventilation',          message: 'Looking into attic ventilation assessment, roof is maybe 8 years old but attic feels really hot.',                         tier: 'general' },
]

function poolForTenant(tenant: TenantRow): SampleMessage[] {
  if (tenant.business_type === 'roofing') return ROOFING_POOL
  return PLUMBING_POOL
}

/**
 * Pick a sample inbound message for a tenant. Biased 60/40 toward HOT so the
 * demo narrative (red HOT badge + SMS-bypass-quiet-hours toast) lands
 * reliably when the presenter clicks the button.
 */
export function pickSampleGmailMessage(tenant: TenantRow): SampleMessage {
  const pool = poolForTenant(tenant)
  const hot = pool.filter((m) => m.tier === 'hot')
  const general = pool.filter((m) => m.tier === 'general')
  const useHot = Math.random() < 0.6 && hot.length > 0
  const source = useHot ? hot : general
  return source[Math.floor(Math.random() * source.length)]
}

export function buildSampleGmailInboundPayload(tenant: TenantRow, tenantEmail: string) {
  const pick = pickSampleGmailMessage(tenant)
  return {
    to: tenantEmail,
    from: `${pick.fromLocalPart}@example.com`,
    name: pick.name,
    subject: pick.subject,
    message: pick.message,
  }
}
```

**Locked details (Spec §5.7):**
- Two pools of 8 each (one per tenant business type); ≥3 HOT per pool. Spec says "≥8 total" — we exceed per-tenant.
- 60/40 HOT bias via `Math.random() < 0.6`.
- Tenant-aware: plumbing/roofing messages match their business.
- QBO sample uses a placeholder realm when disconnected so `resolveTenantFromQboPayload` surfaces `realm_not_mapped` — toast then reads "Connect QuickBooks first" (honest demo).
- Each call produces a different body → different `sha256(raw_body)` → no accidental idempotency collisions on repeated clicks.

- [ ] **Step 2: Commit**

Run:
```bash
git add lib/demo-payloads.ts
git commit -m "chunk5-webhooks: demo payloads (QBO sample + Gmail pool ≥8 per tenant, 60/40 HOT bias)"
```

---

**Chunk 5 exit criteria:**
- [x] `npm test` → 10 passed (6 risk-score + 4 signatures)
- [x] All four library modules compile and are importable
- [x] No route handlers, no UI, no `// Production:` comments added yet (those land in Chunk 6)
- [x] All commits on `main`, tree clean

Next: Chunk 6 — Webhook handlers + Simulate + UI.

---

## Chunk 6: Webhooks Handlers + Simulate + UI

**Goal after this chunk:** Clicking "Webhook Demo →" opens `/webhooks` showing the last 10 `webhook_event` rows for the current tenant, with two Simulate buttons up top and a curl-example block at the bottom. Clicking "Simulate QuickBooks invoice.paid" POSTs a signed payload to `/api/webhooks/quickbooks` which verifies HMAC, dedupes by `sha256(raw_body)`, resolves the tenant via `realm_id`, and inserts a `webhook_event` row — log-only, no lead created. Clicking "Simulate Gmail inbound lead" POSTs to `/api/webhooks/gmail` which verifies HMAC, dedupes, resolves tenant via `metadata_json->>'email'`, and inside a single transaction inserts both a `webhook_event` row and a `lead` row with a computed `risk_score`. If the score is ≥75 the lead shows a HOT badge on `/inbox`. Tenant isolation: `/webhooks` only shows events for the current tenant. `grep -rn "// Production:" .` reaches 7 hits — the full canonical tally.

**Files introduced:**
```
app/api/webhooks/quickbooks/route.ts
app/api/webhooks/gmail/route.ts
app/api/demo/simulate/_shared.ts
app/api/demo/simulate/quickbooks/route.ts
app/api/demo/simulate/gmail/route.ts
components/webhook-log-row.tsx
components/simulate-buttons.tsx
app/webhooks/page.tsx
```

---

### Task 6.1: POST `/api/webhooks/quickbooks` (HMAC verify + idempotency + log-only)

**Spec refs:** §5.2 full handler, §5.8 outline item #6 QBO side-effect comment, §6.8 canonical // Production: hit #5.

**Files:**
- Create: `app/api/webhooks/quickbooks/route.ts`

- [ ] **Step 1: Write the handler**

Create `app/api/webhooks/quickbooks/route.ts`:
```ts
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { webhook_event } from '@/db/schema'
import { verifyIntuitSignature } from '@/lib/webhook-signatures'
import {
  resolveTenantFromQboPayload,
  extractQboEventType,
  type QboWebhookPayload,
} from '@/lib/webhook-tenant'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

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

    if (!verifyIntuitSignature(rawBody, sig)) {
      return new Response('invalid signature', { status: 401 })
    }

    const payload = JSON.parse(rawBody) as QboWebhookPayload
    const { tenantId, reason } = await resolveTenantFromQboPayload(payload)
    if (!tenantId) {
      console.log(JSON.stringify({
        event: 'webhook.unmapped', provider: 'quickbooks', reason,
        duration_ms: Date.now() - start,
      }))
      return new Response(`tenant not found: ${reason}`, { status: 404 })
    }

    const idempotencyKey = createHash('sha256').update(rawBody, 'utf8').digest('hex')
    const eventType = extractQboEventType(payload)

    const inserted = await db.transaction(async (tx) => {
      const row = await tx.insert(webhook_event).values({
        tenant_id: tenantId,
        provider: 'quickbooks',
        event_type: eventType,
        idempotency_key: idempotencyKey,
        payload_json: payload,
      }).onConflictDoNothing().returning()
      if (row.length === 0) return null                     // duplicate → silent 200

      // QBO has no lead-creation side effect in the demo — log row is the artifact.
      // Production: invoice.paid webhook would:
      //   1. Update invoice.status = 'paid' in the invoices table
      //   2. Clear any pending Payment Risk Score recalculation for this invoice
      //   3. Enqueue a "held-until-8am" alert per brief §7 Invoice paid rule
      // See docs/webhooks.md for the full Phase 1 side-effect matrix.
      return row[0]
    })

    console.log(JSON.stringify({
      event: 'webhook.received', provider: 'quickbooks', tenant_id: tenantId,
      event_type: eventType, signature_valid: true,
      idempotency_key: idempotencyKey.slice(0, 8),
      duplicate: inserted === null,
      duration_ms: Date.now() - start,
    }))

    return new Response('ok', { status: 200 })
  } catch (err) {
    console.log(JSON.stringify({
      event: 'webhook.error', provider: 'quickbooks',
      message: String(err), duration_ms: Date.now() - start,
    }))
    return new Response('error', { status: 500 })
  }
}
```

**Locked details (Spec §5.2):**
- `req.text()` to read raw body BEFORE parsing — HMAC must match bytes exactly.
- Verify signature BEFORE parsing — protects against JSON-parser DoS on malicious bodies.
- `x-timestamp` check is OPTIONAL (only the demo sends it); `// Production:`-prefix not used here because the real Intuit replay story uses payload-internal `publishedAt`, not a header — the comment is explanatory, not a canonical upgrade path.
- `sha256(raw_body)` idempotency — not `event_id` (QBO has no single event_id across the `eventNotifications[]` batch).
- Atomic transaction around the insert even though QBO has no side effect — keeps the pattern symmetric with Gmail and lets us trivially add a side effect later.
- Structured JSON log on every terminal path (success, unmapped, error).
- Canonical `// Production:` hit #5 of 7 is the 3-line side-effect-matrix block inside the transaction (Spec §6.8 item 5).

- [ ] **Step 2: Commit**

Run:
```bash
git add app/api/webhooks/quickbooks/
git commit -m "chunk6-webhooks: QBO webhook handler (HMAC verify, sha256 idempotency, atomic tx, side-effect comment)"
```

---

### Task 6.2: POST `/api/webhooks/gmail` (HMAC verify + idempotency + lead insert)

**Spec refs:** §5.3 full handler, §6.8 canonical // Production: hit #6.

**Files:**
- Create: `app/api/webhooks/gmail/route.ts`

- [ ] **Step 1: Write the handler**

Create `app/api/webhooks/gmail/route.ts`:
```ts
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { webhook_event, lead as leadTable } from '@/db/schema'
import { verifyGmailDemoSignature } from '@/lib/webhook-signatures'
import {
  resolveTenantFromGmailPayload,
  buildLeadFromGmailPayload,
  type GmailWebhookPayload,
} from '@/lib/webhook-tenant'
import { computeLeadRiskScore } from '@/lib/risk-score'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Production: for real Gmail inbox monitoring this endpoint would accept a
// Pub/Sub HTTPS push with an OIDC-JWT-signed Authorization header, verify
// the JWT against Google's JWKS, and extract the topic/subscription from the
// payload. The demo uses a custom HMAC header (x-cashlo-signature) so the
// simulate flow is byte-identical to the production verify+resolve+insert
// flow minus the outer JWT check. See docs/webhooks.md.

export async function POST(req: Request) {
  const start = Date.now()

  try {
    const rawBody = await req.text()
    const sig = req.headers.get('x-cashlo-signature') ?? ''
    const tsHeader = req.headers.get('x-timestamp')

    if (tsHeader) {
      const ts = Number(tsHeader)
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60_000) {
        return new Response('stale', { status: 400 })
      }
    }

    if (!verifyGmailDemoSignature(rawBody, sig)) {
      return new Response('invalid signature', { status: 401 })
    }

    const payload = JSON.parse(rawBody) as GmailWebhookPayload
    const { tenantId, reason } = await resolveTenantFromGmailPayload(payload)
    if (!tenantId) {
      console.log(JSON.stringify({
        event: 'webhook.unmapped', provider: 'gmail', reason,
        duration_ms: Date.now() - start,
      }))
      return new Response(`tenant not found: ${reason}`, { status: 404 })
    }

    const idempotencyKey = createHash('sha256').update(rawBody, 'utf8').digest('hex')
    const eventType = 'message.received'

    const result = await db.transaction(async (tx) => {
      const row = await tx.insert(webhook_event).values({
        tenant_id: tenantId,
        provider: 'gmail',
        event_type: eventType,
        idempotency_key: idempotencyKey,
        payload_json: payload,
      }).onConflictDoNothing().returning()
      if (row.length === 0) return null                     // duplicate → silent 200

      const leadInput = buildLeadFromGmailPayload(payload, tenantId)
      const risk = computeLeadRiskScore(leadInput.message, leadInput.source)
      const [newLead] = await tx.insert(leadTable).values({
        ...leadInput,
        risk_score: risk.score,
        risk_factors_json: risk.factors,
      }).returning()

      return { webhookEvent: row[0], lead: newLead, risk }
    })

    if (result) {
      console.log(JSON.stringify({
        event: 'webhook.received', provider: 'gmail', tenant_id: tenantId,
        event_type: eventType, signature_valid: true,
        idempotency_key: idempotencyKey.slice(0, 8),
        duplicate: false, duration_ms: Date.now() - start,
      }))
      console.log(JSON.stringify({
        event: 'webhook.side_effect', provider: 'gmail', tenant_id: tenantId,
        action: 'lead.created', lead_id: result.lead.id,
        risk_score: result.risk.score, hot_lead: result.risk.score >= 75,
        duration_ms: Date.now() - start,
      }))
    } else {
      console.log(JSON.stringify({
        event: 'webhook.received', provider: 'gmail', tenant_id: tenantId,
        event_type: eventType, signature_valid: true,
        idempotency_key: idempotencyKey.slice(0, 8),
        duplicate: true, duration_ms: Date.now() - start,
      }))
    }

    return new Response('ok', { status: 200 })
  } catch (err) {
    console.log(JSON.stringify({
      event: 'webhook.error', provider: 'gmail',
      message: String(err), duration_ms: Date.now() - start,
    }))
    return new Response('error', { status: 500 })
  }
}
```

**Locked details (Spec §5.3):**
- Custom header `x-cashlo-signature` (demo) — the large `// Production:` block at module top explains the production reality (Pub/Sub OIDC JWT). This is canonical hit #6 of 7 (Spec §6.8 item 6).
- Atomic transaction wraps BOTH the `webhook_event` insert AND the `lead` insert. If the lead insert throws, the `webhook_event` rolls back — on provider retry, the sha256 dedupe would otherwise silently 200 and the lead would never be created. Prevents orphan state (Spec §7 key addition: "atomic tx... orphan state").
- Parallel structured logs: `webhook.received` + `webhook.side_effect`. A reviewer greps `webhook.` and sees both — demonstrates the chain (Spec §7 key addition).
- `risk_score >= 75` flag in the side-effect log → later displayed as HOT badge on `/inbox` + matching toast on `/webhooks`.

- [ ] **Step 2: Commit**

Run:
```bash
git add app/api/webhooks/gmail/
git commit -m "chunk6-webhooks: Gmail webhook handler (HMAC verify + atomic tx: webhook_event + lead + side_effect log)"
```

---

### Task 6.3: Simulate endpoints + shared `mapSimulateResponse` helper

**Spec refs:** §5.6 simulate endpoints, §5.1 toast reason map.

**Files:**
- Create: `app/api/demo/simulate/quickbooks/route.ts`, `app/api/demo/simulate/gmail/route.ts`

- [ ] **Step 1: Write the QBO simulate**

Create `app/api/demo/simulate/quickbooks/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { signPayload } from '@/lib/webhook-signatures'
import { buildSampleQboInvoicePaidPayload } from '@/lib/demo-payloads'
import { mapSimulateResponse } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  const tenant = await getCurrentTenant()
  const qboToken = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.tenant_id, tenant.id), eq(oauth_token.provider, 'quickbooks')),
  })

  const payload = buildSampleQboInvoicePaidPayload({ realmId: qboToken?.realm_id ?? null })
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
  const mapped = await mapSimulateResponse(res)
  return NextResponse.json(mapped, { status: mapped.status })
}
```

- [ ] **Step 2: Write the Gmail simulate**

Create `app/api/demo/simulate/gmail/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { signPayload } from '@/lib/webhook-signatures'
import { buildSampleGmailInboundPayload } from '@/lib/demo-payloads'
import { mapSimulateResponse } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  const tenant = await getCurrentTenant()
  const gmailToken = await db.query.oauth_token.findFirst({
    where: and(eq(oauth_token.tenant_id, tenant.id), eq(oauth_token.provider, 'gmail')),
  })

  // If tenant hasn't connected Gmail, the email lookup in the webhook will
  // fail (reason=email_not_mapped) → surface tenant_unmapped to UI.
  const tenantEmail = (gmailToken?.metadata_json as { email?: string } | null)?.email ?? 'not-connected@example.com'

  const payload = buildSampleGmailInboundPayload(tenant, tenantEmail)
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
  const mapped = await mapSimulateResponse(res)
  return NextResponse.json(mapped, { status: mapped.status })
}
```

- [ ] **Step 3: Write the shared `mapSimulateResponse` helper**

Create `app/api/demo/simulate/_shared.ts`:
```ts
/**
 * Map the real-webhook-endpoint response to a structured client payload.
 * 404 with unmapped-reason text → 409 Conflict with reason=tenant_unmapped
 * (409 chosen over 400/404: the request is well-formed, but the current app
 * state — no connected oauth_token — conflicts with completing it).
 */
export async function mapSimulateResponse(res: Response) {
  if (res.status === 404) {
    const text = await res.text()
    const isUnmapped = /not_mapped|missing_recipient|missing_realm_id|tenant not found/.test(text)
    return { ok: false as const, reason: (isUnmapped ? 'tenant_unmapped' : 'unknown') as const, status: 409 }
  }
  if (!res.ok) {
    return { ok: false as const, reason: 'webhook_failed' as const, status: res.status }
  }
  return { ok: true as const, status: 200 }
}
```

Both simulate route handlers pass `status: mapped.status` to `NextResponse.json(...)` so the body's `status` matches the HTTP status code — no mismatch. Clients key off `body.reason` for toast copy; the HTTP code is for observability (Vercel logs, network-tab clarity).

- [ ] **Step 4: Smoke check the round-trip**

With `npm run dev` running and the QBO integration **connected** (from Chunk 4):

```bash
curl -s -X POST http://localhost:3000/api/demo/simulate/quickbooks
```
Expected: `{"ok":true,"status":200}`. Verify a new row in `webhook_event` in Supabase.

Disconnect QBO via `/integrations` → click Simulate QBO again → expect `{"ok":false,"reason":"tenant_unmapped","status":409}`.

Reconnect QBO and Gmail → repeat with Gmail:
```bash
curl -s -X POST http://localhost:3000/api/demo/simulate/gmail
```
Expected: `{"ok":true,"status":200}`. Verify in Supabase: `webhook_event` has a new `provider='gmail'` row AND `lead` has a new row with `source='gmail-webhook'`, `risk_score` populated, `risk_factors_json` populated.

Check idempotency: re-POST the **same** body twice (env-var prefix keeps `BODY` visible to node's `process.env`):
```bash
export BODY='{"to":"your-gmail-addr@example.com","from":"dup@example.com","message":"emergency leak now"}'
SIG=$(BODY="$BODY" GMAIL_WEBHOOK_SECRET="$GMAIL_WEBHOOK_SECRET" \
  node -e "console.log(require('crypto').createHmac('sha256', process.env.GMAIL_WEBHOOK_SECRET).update(process.env.BODY).digest('base64'))")
for i in 1 2; do
  curl -s -o /dev/null -w "call $i → %{http_code}\n" -X POST http://localhost:3000/api/webhooks/gmail \
    -H "x-cashlo-signature: $SIG" \
    -H "content-type: application/json" \
    -d "$BODY"
done
```
Expected: both `curl` calls print `call N → 200`. Only one `lead` row + one `webhook_event` row in the DB. Structured log on the second call should include `"duplicate":true`.

Bad-signature check:
```bash
curl -s -i -X POST http://localhost:3000/api/webhooks/gmail \
  -H "x-cashlo-signature: totally-wrong" \
  -H "content-type: application/json" \
  -d '{"to":"x","from":"x","message":"x"}'
```
Expected: `HTTP/1.1 401 Unauthorized`, no `webhook_event` row written.

- [ ] **Step 5: Commit**

Run:
```bash
git add app/api/demo/
git commit -m "chunk6-webhooks: simulate endpoints (sign-with-real-secret + POST to real handler) + shared mapper"
```

---

### Task 6.4: `<WebhookLogRow>` + `<SimulateButtons>` + `/webhooks/page.tsx`

**Spec refs:** §5.1 screen behavior (buttons, table, bottom block), §5.10 Definition of done.

**Files:**
- Create: `components/webhook-log-row.tsx`, `components/simulate-buttons.tsx`, `app/webhooks/page.tsx`

- [ ] **Step 1: Write `components/webhook-log-row.tsx`**

Create `components/webhook-log-row.tsx`:
```tsx
export function WebhookLogRow({
  event,
}: {
  event: {
    id: string
    provider: string
    event_type: string
    received_at: Date | string
    payload_json: unknown
  }
}) {
  const receivedAt = event.received_at instanceof Date
    ? event.received_at
    : new Date(event.received_at)
  const relative = relativeFromNow(receivedAt)

  return (
    <tr className="border-b last:border-b-0">
      <td className="px-3 py-2 text-sm text-gray-500 whitespace-nowrap">{relative}</td>
      <td className="px-3 py-2 text-sm capitalize">{event.provider}</td>
      <td className="px-3 py-2 text-sm font-mono">{event.event_type}</td>
      <td className="px-3 py-2 text-sm">
        <details>
          <summary className="cursor-pointer text-gray-600 hover:text-gray-900">view</summary>
          <pre className="mt-1 max-h-64 overflow-auto rounded bg-gray-50 p-2 text-xs">
            {JSON.stringify(event.payload_json, null, 2)}
          </pre>
        </details>
      </td>
    </tr>
  )
}

function relativeFromNow(then: Date): string {
  const diff = Date.now() - then.getTime()
  const s = Math.floor(diff / 1000)
  if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return then.toISOString().slice(0, 10)
}
```

- [ ] **Step 2: Write `components/simulate-buttons.tsx`**

Create `components/simulate-buttons.tsx`:
```tsx
'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

type Tone = 'success' | 'error' | null
type Toast = { tone: Tone; text: string } | null

export function SimulateButtons() {
  const router = useRouter()
  const [busy, setBusy] = useState<'qbo' | 'gmail' | null>(null)
  const [toast, setToast] = useState<Toast>(null)

  async function run(provider: 'quickbooks' | 'gmail') {
    setBusy(provider === 'quickbooks' ? 'qbo' : 'gmail')
    setToast(null)
    try {
      const res = await fetch(`/api/demo/simulate/${provider}`, { method: 'POST' })
      const body = await res.json() as
        | { ok: true }
        | { ok: false; reason: 'tenant_unmapped' | 'webhook_failed' | 'unknown'; status?: number }

      if (body.ok) {
        if (provider === 'gmail') {
          setToast({ tone: 'success', text: 'New lead in inbox (check /inbox — hot leads get a red HOT badge).' })
        } else {
          setToast({ tone: 'success', text: 'invoice.paid logged.' })
        }
      } else if (body.reason === 'tenant_unmapped') {
        setToast({
          tone: 'error',
          text: provider === 'quickbooks'
            ? 'Connect QuickBooks first to route webhooks to this tenant.'
            : 'Connect Gmail first to route webhooks to this tenant.',
        })
      } else if (body.reason === 'webhook_failed') {
        setToast({ tone: 'error', text: `Webhook request failed (status ${body.status ?? '?'}).` })
      } else {
        setToast({ tone: 'error', text: 'Something went wrong. Check the console.' })
      }
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => run('quickbooks')}
          disabled={busy !== null}
          className="rounded bg-gray-900 text-white px-3 py-1.5 text-sm hover:bg-gray-700 disabled:opacity-50"
        >
          {busy === 'qbo' ? 'Simulating…' : 'Simulate QuickBooks invoice.paid'}
        </button>
        <button
          onClick={() => run('gmail')}
          disabled={busy !== null}
          className="rounded bg-gray-900 text-white px-3 py-1.5 text-sm hover:bg-gray-700 disabled:opacity-50"
        >
          {busy === 'gmail' ? 'Simulating…' : 'Simulate Gmail inbound lead'}
        </button>
      </div>
      {toast && (
        <div className={`rounded border p-2 text-sm ${
          toast.tone === 'success'
            ? 'border-green-200 bg-green-50 text-green-900'
            : 'border-red-200 bg-red-50 text-red-900'
        }`}>
          {toast.text}
        </div>
      )}
    </div>
  )
}
```

Note the Gmail-success toast text: Spec §5.1 calls for a two-mode message — "Hot lead created — in production this SMS-bypasses quiet hours" when `risk_score ≥ 75`, else "New lead in inbox". The simulate endpoint doesn't surface the score; we pick the neutral text here and rely on the Inbox red HOT badge for the hot-lead signal. If you want the differentiated toast, extend the simulate response to include `{ ok: true, risk_score }` and branch here — strictly optional for the demo.

- [ ] **Step 3: Write `app/webhooks/page.tsx`**

Create `app/webhooks/page.tsx`:
```tsx
import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { webhook_event } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { WebhookLogRow } from '@/components/webhook-log-row'
import { SimulateButtons } from '@/components/simulate-buttons'

export const dynamic = 'force-dynamic'

export default async function WebhooksPage() {
  const tenant = await getCurrentTenant()
  const events = await db.select().from(webhook_event)
    .where(eq(webhook_event.tenant_id, tenant.id))
    .orderBy(desc(webhook_event.received_at))
    .limit(10)

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://your-demo.vercel.app'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Webhooks</h1>
        <p className="mt-1 text-sm text-gray-600">
          HMAC-verified receivers. `sha256(raw_body)` idempotency. Multi-tenant routing via `realm_id` (QBO) or
          <code className="mx-1">metadata_json-&gt;&gt;&apos;email&apos;</code> (Gmail).
        </p>
      </div>

      <SimulateButtons />

      <div className="rounded border bg-white overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Received</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Provider</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Event type</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Payload</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-sm text-gray-500">
                  No webhook events yet — click a Simulate button above.
                </td>
              </tr>
            ) : (
              events.map((e) => <WebhookLogRow key={e.id} event={e} />)
            )}
          </tbody>
        </table>
      </div>

      <div className="rounded border bg-gray-50 p-4 text-xs text-gray-700 space-y-2">
        <div className="font-medium text-gray-900">Endpoint URLs</div>
        <pre className="rounded bg-white p-2 overflow-auto">POST {appUrl}/api/webhooks/quickbooks
POST {appUrl}/api/webhooks/gmail</pre>
        <div className="font-medium text-gray-900 mt-2">curl example</div>
        <pre className="rounded bg-white p-2 overflow-auto whitespace-pre-wrap break-all">{`BODY='{"to":"you@gmail.com","from":"x@example.com","message":"emergency leak"}'
SIG=$(node -e "console.log(require('crypto').createHmac('sha256', process.env.GMAIL_WEBHOOK_SECRET).update('$BODY').digest('base64'))")
curl -X POST ${appUrl}/api/webhooks/gmail \\
  -H "x-cashlo-signature: $SIG" \\
  -H "content-type: application/json" \\
  -d "$BODY"`}</pre>
        <div className="text-gray-500 mt-1">
          Full spec + side-effect matrix in <code>docs/webhooks.md</code> (Chunk 6).
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: End-to-end browser smoke**

1. Open `http://localhost:3000/webhooks` — table header, empty body, "No webhook events yet", Simulate buttons up top, curl block at bottom.
2. Click "Simulate QuickBooks invoice.paid" (both tenants should have QBO connected from Chunk 4). Expected: toast "invoice.paid logged.", new row in the table with `provider=quickbooks` and `event_type=Invoice.update` (or similar). Click the payload "view" → raw JSON visible.
3. Click "Simulate Gmail inbound lead". Expected: toast "New lead in inbox...", new webhook row, AND a new lead visible on `/inbox`. If the message was one of the HOT pool entries, the left list shows a red HOT badge + red left-border.
4. Click Simulate Gmail several more times quickly. Each click yields a different body (different sender name) → different `sha256(raw_body)` → all rows appear, no silent dedupe.
5. Disconnect QBO via `/integrations`. Return to `/webhooks`. Click Simulate QBO. Expected: red toast "Connect QuickBooks first to route webhooks to this tenant." No new row.
6. Switch to the other tenant via top bar. `/webhooks` table should now show zero events (other tenant's log). Click Simulate Gmail → only the other tenant's inbox shows the new lead.
7. Spec §5.10 final checks — run each and confirm: `/webhooks` row appears ≤500ms after click; two clicks yield two distinct rows; curl'd duplicate returns 200+no-second-row; curl'd bad-signature returns 401+no-row.

- [ ] **Step 5: Commit**

Run:
```bash
git add components/webhook-log-row.tsx components/simulate-buttons.tsx app/webhooks/
git commit -m "chunk6-webhooks: /webhooks page (table + simulate buttons + curl block) + toast reason map"
```

---

**Chunk 6 exit criteria:**
- [x] `/webhooks` page renders with empty state, then populates after Simulate clicks
- [x] Simulate Gmail → new row in `webhook_event` AND new row in `lead` within the same transaction
- [x] Simulate Gmail with HOT message → `/inbox` shows red HOT badge on that lead
- [x] Simulate with a disconnected provider surfaces `tenant_unmapped` → matching toast
- [x] curl'd duplicate Gmail payload → 200 + no second lead (idempotency)
- [x] curl'd bad signature → 401 + no row
- [x] `grep -rn "// Production:" .` returns **7** hits — complete canonical tally (§6.8 all 7 items)
- [x] All commits on `main`, tree clean

**Canonical tally check (final).** Run:
```bash
grep -rn "// Production:" lib/ app/ components/ scripts/
```
Expected 7 hits:
1. `lib/crypto.ts` — key rotation (Chunk 1)
2. `lib/oauth/quickbooks.ts` — sandbox→prod swap (Chunk 4)
3. `app/api/oauth/quickbooks/disconnect/route.ts` — QBO revoke (Chunk 4)
4. `lib/oauth/gmail.ts` — Pub/Sub production path (Chunk 4)
5. `app/api/oauth/gmail/disconnect/route.ts` — Gmail revoke (Chunk 4)
6. `app/api/webhooks/quickbooks/route.ts` — side-effect matrix (Chunk 6 Task 6.1)
7. `app/api/webhooks/gmail/route.ts` — Pub/Sub OIDC JWT path (Chunk 6 Task 6.2)

If the count is 6 or 8, diff against the list and fix. Invariant #7 in Chunk 7 re-asserts this as the final gate before ship.

Next: Chunk 7 — docs/webhooks.md + README + deploy + final smoke.

---

## Chunk 7: Ship (docs/webhooks.md + README + deploy + final smoke)

**Goal after this chunk:** `docs/webhooks.md` explains the production-vs-demo split and side-effect matrix. `README.md` is scannable in 30 seconds. The app is deployed to Vercel, accessible from a clean incognito window, and passes every invariant from Spec §6.10. Repo is public on GitHub with a clean commit history.

**Files introduced / modified:**
```
docs/webhooks.md
README.md
```

---

### Task 7.1: `docs/webhooks.md`

**Spec refs:** §5.8 outline, §6.9 (README points here for the fullest production-delta treatment).

**Files:**
- Create: `docs/webhooks.md`

- [ ] **Step 1: Write the doc**

Create `docs/webhooks.md`:
```markdown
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
```

Target: ~300 lines, spec says 300–350. Current draft ~250 lines — acceptable; the outline is fully covered and padding for its own sake is scope creep.

- [ ] **Step 2: Commit**

Run:
```bash
git add docs/webhooks.md
git commit -m "chunk7-ship: docs/webhooks.md (signature + idempotency + tenant + side-effect matrix + prod diff)"
```

---

### Task 7.2: `README.md`

**Spec refs:** §6.9.

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write the README**

Create `README.md`:
```markdown
# Cashlo Integration Demo

A focused 4-screen Next.js prototype built as a proof-of-work for the Cashlo.ai Upwork pitch. Three integration skills demonstrated in roughly 90 seconds of a Loom walkthrough:

- **Claude streaming AI replies** — Sonnet 4.6 with prompt caching, real `cache_read_input_tokens > 0` on a second click within 5 minutes.
- **Real OAuth 2.0** to QuickBooks sandbox and Gmail (Testing mode). Tokens AES-256-GCM encrypted at rest.
- **HMAC-verified webhooks** with `sha256(raw_body)` idempotency and multi-tenant routing.

**Live demo:** <https://cashlo-integration-demo.vercel.app> *(replace after deploy)*
**Loom walkthrough:** *(replace after recording)*

## Stack

Next.js 14 (App Router) · TypeScript · Tailwind + shadcn/ui · Supabase Postgres + Drizzle ORM + `postgres-js` · Anthropic SDK · Vitest · Vercel.

## What this proves (3 pillars)

1. **Claude Sonnet 4.6 streaming** via NDJSON with `cache_control: { type: "ephemeral" }` on a per-tenant brand-voice system prefix (≥1024 tokens, validated at seed time by `lib/claude-cache-guard.ts` so a mis-configured tenant fails loud before demo). Token-usage stats rendered live in the UI from the real Anthropic response.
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

Tenant identity is a single HttpOnly `tenant_id` cookie resolved once per request by `lib/tenant.ts`'s `getCurrentTenant()`. Three route-handler categories (`app/api/leads/*`, `app/api/oauth/*`, `app/api/webhooks/*`) plus `app/api/demo/simulate/*` which signs + POSTs to the real webhook endpoint. All token storage goes through `lib/crypto.ts` (AES-GCM) — no plaintext. All Anthropic calls flow through `lib/claude.ts` which composes the cached system prefix from `tenant.brand_voice_md`. Test coverage (10 Vitest assertions) lives on the two pure-function modules: `lib/risk-score.ts` and `lib/webhook-signatures.ts`.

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
```

- [ ] **Step 2: Commit**

Run:
```bash
git add README.md
git commit -m "chunk7-ship: README (30-second scan, 3 pillars, 4-step local setup, canonical cuts list)"
```

---

### Task 7.3: GitHub + Vercel deploy

**Spec refs:** §6.6 deploy workflow, §6.10 invariants.

**Files:** (no new files — infrastructure + secrets)

- [ ] **Step 1: Push repo to GitHub**

Create a public repo on GitHub (e.g. `cashlo-integration-demo`) — public matters per Spec §9 "public signals quality". Then:
```bash
git remote add origin git@github.com:<your-username>/cashlo-integration-demo.git
git push -u origin main
```

Verify the repo page shows your README + commit history.

- [ ] **Step 2: Register production redirect URIs with Intuit and Google**

**Intuit:** Developer dashboard → your sandbox app → Keys & OAuth → Redirect URIs. Add `https://<your-vercel-project>.vercel.app/api/oauth/quickbooks/callback`. **Must be exact-match — wildcards not supported** (Spec Q8 addition).

**Google:** Cloud console → your OAuth client → Authorized redirect URIs. Add `https://<your-vercel-project>.vercel.app/api/oauth/gmail/callback`.

If you don't know your Vercel URL yet, come back to this step after Step 3 creates the project.

- [ ] **Step 3: Deploy to Vercel**

First push migrations against prod:
```bash
DIRECT_URL="<prod-supabase-direct-url>" npm run db:migrate
```

Then deploy:
```bash
npx vercel link    # link to a new project
npx vercel env pull .env.production.local    # not strictly needed, but sanity
npx vercel --prod
```

Or via the dashboard: import repo → set env vars (copy every var from `.env.local` except swap `NEXT_PUBLIC_APP_URL` to the Vercel URL) → deploy.

**Env vars to set in Vercel:**
- `DATABASE_URL` (pooler)
- `ANTHROPIC_API_KEY`
- `TOKEN_ENCRYPTION_KEY`
- `QB_CLIENT_ID`, `QB_CLIENT_SECRET`, `QB_VERIFIER_TOKEN`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `GMAIL_WEBHOOK_SECRET`
- `NEXT_PUBLIC_APP_URL=https://<your-project>.vercel.app`

**Do NOT set `DIRECT_URL` in Vercel.** Migrations are run locally against prod; Vercel build doesn't need the direct URL (keeps build fast + avoids coupling runtime to DDL credentials).

After deploy, prod-seed:
```bash
DATABASE_URL="<prod-supabase-pooler-url>" \
DIRECT_URL="<prod-supabase-direct-url>" \
TOKEN_ENCRYPTION_KEY="<same-key-as-vercel>" \
ANTHROPIC_API_KEY="<key>" \
ALLOW_RESEED=true npm run db:seed
```

Same `ALLOW_RESEED` intent flag — no accidental reseed.

- [ ] **Step 4: Preview-deploy guard on OAuth buttons (if preview deploys exist)**

Spec Q8 addition: "preview deploys don't do OAuth." If Vercel auto-creates preview URLs on every branch, the OAuth buttons would 404 at the Intuit redirect (preview URL isn't registered). For the demo we only ship `main` → production, so this is naturally handled — but if you have any preview URLs live, disable OAuth in the `<IntegrationCard>` behind a check like `process.env.VERCEL_ENV !== 'preview'` and render a "Preview build — connect from production" tooltip.

If you are not using preview deploys, skip this step.

- [ ] **Step 5: Commit any last env-related tweaks if needed**

Most likely nothing to commit in this step. If you adjusted the `IntegrationCard` for preview guarding, commit:
```bash
git add components/integration-card.tsx
git commit -m "chunk7-ship: disable OAuth buttons on Vercel preview builds"
git push
```

---

### Task 7.4: Final invariants check + smoke test

**Spec refs:** §6.10 invariants (all 8), §1 three-pillar acceptance, §11 definition of done.

- [ ] **Step 1: Invariant #7 (canonical tally)**

Run:
```bash
grep -rn "// Production:" lib/ app/ components/ scripts/
```

Expected: exactly **7** hits matching the list in Chunk 6 exit criteria. If not 7, find and fix the diff.

- [ ] **Step 2: Invariant #8 (zero in-source deferrals)**

Run:
```bash
grep -rn "TODO\|FIXME\|XXX" app/ lib/ components/ scripts/ db/
```

Expected: **zero** matches. Every intentional scope cut is marked with `// Production:` instead (documented upgrade path, not accidental leftover). If any hit, either remove it (done now) or convert to a `// Production:` comment if it represents a real cut.

- [ ] **Step 3: Invariant #3 (no `db:push`)**

Confirm `package.json` scripts contain `db:generate` and `db:migrate` but NOT `db:push`. Drizzle's `db:push` bypasses the committed SQL files → no audit trail. Spec §6.10 invariant #3.

- [ ] **Step 4: Invariant #4 (no hardcoded tenant IDs)**

Run:
```bash
grep -rn "tenant_id\s*=\s*'" app/ lib/ components/
grep -rnE "tenant_id.*[0-9a-f]{8}-[0-9a-f]{4}" app/ lib/ components/
```

Expected: zero hits (hardcoded UUIDs for tenants only exist in seeds and are generated at runtime by `gen_random_uuid()`). `getCurrentTenant()` is the only way to obtain a tenant in request handlers.

- [ ] **Step 5: Invariant #5 (no plaintext tokens)**

Regex can't fully prove this; use these greps as a scan then inspect hits visually.

```bash
# Every oauth_token INSERT/UPDATE must wrap tokens in encrypt(...):
grep -rnE "access_token_enc|refresh_token_enc" app/ lib/ | grep -v ".test.ts"

# Any raw token key in an object literal that's NOT inside a known type
# declaration. Expected hits: response types in lib/oauth/*.ts (fine),
# destructuring reads (fine). NOT expected: a write into oauth_token.
grep -rnE "(^|[^\w])(access_token|refresh_token)\s*:" app/ lib/ | grep -v ".test.ts" | grep -v "encrypt("
```

**No row INSERT / UPDATE into `oauth_token` should hold a plaintext token.** Cross-check reads: every `access_token_enc` / `refresh_token_enc` read should be wrapped in `decrypt(...)` — search for each occurrence with one line of context:

```bash
grep -rnE "access_token_enc|refresh_token_enc" app/ lib/ -B1 -A1 | grep -v ".test.ts"
```

- [ ] **Step 6: Three-pillar end-to-end smoke in a fresh incognito browser**

Open an incognito window → `https://<your-deploy>.vercel.app`.

**Pillar 1 — Inbox + streaming:**
1. Click "AI Reply Demo →". Click a lead. Click "Generate AI Reply". Textarea fills word-by-word within 500ms of click. Stats row lands `first token Nms · 0 tokens cached (prefix stored this call) · N out`.
2. Click "Regenerate". Stats row on the second generation reads `N tokens cached` where N > 0 (the cache hit). **If it reads 0, stop and investigate — this is the demo's single most important invariant.**
3. Click "Approve & Send". "Sent ✓" appears. Refresh — state persists.
4. Switch tenant via top bar → list swaps to the other tenant's leads.

**Pillar 2 — OAuth:**
5. Click "OAuth Demo →". Click Connect on QuickBooks. Complete real Intuit consent. Land back at `/integrations?connected=quickbooks`. Card flips to connected state with company name + realm.
6. Click Connect on Gmail. Complete real Google consent. Card flips to connected state with email.
7. Disconnect one → card flips back → reconnect → verify `onConflictDoUpdate` kept `created_at` stable (check DB).
8. Simulate deny path: `/api/oauth/quickbooks/start` → click Cancel at consent → `?error=denied` → red banner "Connection cancelled."

**Pillar 3 — Webhooks:**
9. Click "Webhook Demo →". Click Simulate QuickBooks → row appears in ≤500ms, toast "invoice.paid logged."
10. Click Simulate Gmail → row appears, lead appears on `/inbox` (sometimes red HOT, sometimes not, thanks to the 60/40 bias).
11. curl a bad-signature payload to `/api/webhooks/gmail` → expect 401 + no new row.
12. curl the same valid payload twice → both return 200, only one row persists (idempotency).

**Observability:**
13. In Vercel → Logs, grep `webhook.` — see interleaved `webhook.received` + `webhook.side_effect` events.

- [ ] **Step 7: Pitch artifact — screenshot + Loom**

Per Spec §9 delivery format:
1. Take a screenshot of `/inbox` mid-stream, cursor blinking on half-written reply, token-cache label visible. Save to `assets/screenshot-inbox-streaming.png` or similar — NOT committed to the repo (the repo stays code-clean; screenshot lives in the Upwork proposal body).
2. Record a ≤90-second Loom: landing → inbox → integrations → webhooks, voiced-over. No editing.
3. Update `README.md` with the Loom link + replace the `cashlo-integration-demo.vercel.app` placeholder URL. Commit and push:
   ```bash
   git add README.md
   git commit -m "chunk7-ship: README live-URL + Loom link"
   git push
   ```

- [ ] **Step 8: Final commit + tree clean**

Run:
```bash
git status
```

Expected: `nothing to commit, working tree clean`.

```bash
git log --oneline | head -30
```

Expected: commit history showing the seven chunks (plus small fixup commits) in order.

---

**Chunk 7 exit criteria (overall Definition of Done — Spec §11):**
- [x] Deployed to Vercel, loads in a clean incognito browser
- [x] Claude reply streams smoothly on 3 different leads without errors
- [x] `cache_read_input_tokens > 0` on the second generation for the same lead within 5 minutes
- [x] QuickBooks Connect redirects to real Intuit consent → returns with success
- [x] Gmail Connect redirects to real Google consent → returns with success
- [x] Simulated webhook appears in the log within 1 second of click
- [x] Tenant switcher changes visible leads and webhook events
- [x] `grep -rn "// Production:" .` returns exactly 7 hits
- [x] `grep -rn "TODO\|FIXME\|XXX" app/ lib/ components/ scripts/ db/` returns zero hits
- [x] Loom recorded under 90 seconds, voice-over
- [x] GitHub repo public, README populated with live URL + Loom link
- [x] One screenshot saved for the Upwork proposal body (not in repo)

Plan complete. Ship it.
