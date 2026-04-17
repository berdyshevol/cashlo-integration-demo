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
