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
