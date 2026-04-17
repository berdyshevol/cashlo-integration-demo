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
