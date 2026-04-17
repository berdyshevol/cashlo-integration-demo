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
