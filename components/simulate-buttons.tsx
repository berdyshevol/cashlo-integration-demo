'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

type Tone = 'success' | 'error' | null
type Toast = { tone: Tone; text: string } | null

export function SimulateButtons() {
  const router = useRouter()
  const [busy, setBusy] = useState<'qbo' | 'gmail' | null>(null)
  const [toast, setToast] = useState<Toast>(null)

  async function run(provider: 'quickbooks' | 'gmail') {
    setBusy(provider === 'quickbooks' ? 'qbo' : 'gmail')
    setToast(null)
    try {
      const res = await fetch(`/api/demo/simulate/${provider}`, { method: 'POST' })
      const body = await res.json() as
        | { ok: true }
        | { ok: false; reason: 'tenant_unmapped' | 'webhook_failed' | 'unknown'; status?: number }

      if (body.ok) {
        if (provider === 'gmail') {
          setToast({ tone: 'success', text: 'New lead in inbox (check /inbox — hot leads get a red HOT badge).' })
        } else {
          setToast({ tone: 'success', text: 'invoice.paid logged.' })
        }
      } else if (body.reason === 'tenant_unmapped') {
        setToast({
          tone: 'error',
          text: provider === 'quickbooks'
            ? 'Connect QuickBooks first to route webhooks to this tenant.'
            : 'Connect Gmail first to route webhooks to this tenant.',
        })
      } else if (body.reason === 'webhook_failed') {
        setToast({ tone: 'error', text: `Webhook request failed (status ${body.status ?? '?'}).` })
      } else {
        setToast({ tone: 'error', text: 'Something went wrong. Check the console.' })
      }
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => run('quickbooks')}
          disabled={busy !== null}
          className="rounded bg-gray-900 text-white px-3 py-1.5 text-sm hover:bg-gray-700 disabled:opacity-50"
        >
          {busy === 'qbo' ? 'Simulating…' : 'Simulate QuickBooks invoice.paid'}
        </button>
        <button
          onClick={() => run('gmail')}
          disabled={busy !== null}
          className="rounded bg-gray-900 text-white px-3 py-1.5 text-sm hover:bg-gray-700 disabled:opacity-50"
        >
          {busy === 'gmail' ? 'Simulating…' : 'Simulate Gmail inbound lead'}
        </button>
      </div>
      {toast && (
        <div className={`rounded border p-2 text-sm ${
          toast.tone === 'success'
            ? 'border-green-200 bg-green-50 text-green-900'
            : 'border-red-200 bg-red-50 text-red-900'
        }`}>
          {toast.text}
        </div>
      )}
    </div>
  )
}
