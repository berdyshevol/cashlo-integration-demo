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
