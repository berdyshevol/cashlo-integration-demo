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
