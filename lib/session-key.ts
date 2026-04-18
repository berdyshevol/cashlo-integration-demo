import 'server-only'
import { cookies } from 'next/headers'
import { decrypt } from './crypto'

export const ANTHROPIC_KEY_COOKIE = 'anthropic_key'

/**
 * Read + decrypt the Anthropic API key from the session cookie. Returns null if
 * the cookie is missing or malformed. Runtime endpoints call this per-request;
 * if null, they must refuse the call (typically 400 "set your key first").
 *
 * Cookie is set by POST /api/anthropic-key (Task 3.9).
 */
export function getSessionAnthropicKey(): string | null {
  const enc = cookies().get(ANTHROPIC_KEY_COOKIE)?.value
  if (!enc) return null
  try {
    return decrypt(enc)
  } catch {
    return null
  }
}
