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
