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
