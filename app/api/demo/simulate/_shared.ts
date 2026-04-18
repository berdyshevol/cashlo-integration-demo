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
    const reason = (isUnmapped ? 'tenant_unmapped' : 'unknown') as 'tenant_unmapped' | 'unknown'
    return { ok: false as const, reason, status: 409 }
  }
  if (!res.ok) {
    return { ok: false as const, reason: 'webhook_failed' as const, status: res.status }
  }
  return { ok: true as const, status: 200 }
}
