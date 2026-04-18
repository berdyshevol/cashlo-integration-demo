'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

type ConnectedState = { kind: 'connected'; displayName: string; subtitle?: string }
type DisconnectedState = { kind: 'disconnected' }
type DisabledState = { kind: 'disabled'; reason: string }

export function IntegrationCard({
  provider,
  label,
  state,
}: {
  provider: 'quickbooks' | 'gmail' | 'outlook'
  label: string
  state: ConnectedState | DisconnectedState | DisabledState
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function disconnect() {
    setBusy(true)
    await fetch(`/api/oauth/${provider}/disconnect`, { method: 'POST' })
    router.refresh()
    setBusy(false)
  }

  return (
    <div className="rounded border bg-white p-5 flex flex-col gap-3 min-h-[150px]">
      <div className="font-medium text-gray-900">{label}</div>
      {state.kind === 'connected' && (
        <>
          <div className="text-sm text-gray-600">
            ✓ Connected · {state.displayName}
            {state.subtitle ? <span className="text-gray-400"> · {state.subtitle}</span> : null}
          </div>
          <button
            onClick={disconnect}
            disabled={busy}
            className="self-start rounded border px-3 py-1.5 text-sm hover:bg-gray-100 disabled:opacity-50"
          >
            Disconnect
          </button>
        </>
      )}
      {state.kind === 'disconnected' && (
        <>
          <div className="text-sm text-gray-500">Not connected</div>
          <a
            href={`/api/oauth/${provider}/start`}
            className="self-start rounded bg-gray-900 text-white px-3 py-1.5 text-sm hover:bg-gray-700"
          >
            Connect
          </a>
        </>
      )}
      {state.kind === 'disabled' && (
        <>
          <div className="text-sm text-gray-400">{state.reason}</div>
          <button
            disabled
            className="self-start rounded border px-3 py-1.5 text-sm text-gray-400 cursor-not-allowed"
          >
            Connect
          </button>
        </>
      )}
    </div>
  )
}
