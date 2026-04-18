'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export function AnthropicKeyInput({ hasKey }: { hasKey: boolean }) {
  const router = useRouter()
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setSaving(true)
    setError(null)
    const res = await fetch('/api/anthropic-key', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey: value.trim() }),
    })
    if (!res.ok) {
      setError(await res.text())
      setSaving(false)
      return
    }
    setValue('')
    setSaving(false)
    router.refresh()
  }

  async function clearKey() {
    await fetch('/api/anthropic-key', { method: 'DELETE' })
    router.refresh()
  }

  if (hasKey) {
    return (
      <div className="flex items-center gap-3 text-sm rounded border border-green-200 bg-green-50 px-3 py-2">
        <span className="text-green-800">Anthropic key set ✓</span>
        <button onClick={clearKey} className="text-gray-600 hover:text-gray-900 underline text-xs">Clear</button>
      </div>
    )
  }

  return (
    <div className="rounded border border-amber-200 bg-amber-50 p-3">
      <div className="font-medium text-amber-900 text-sm">Bring your own Anthropic API key</div>
      <p className="mt-1 text-xs text-amber-800">
        This demo is shared — paste your own Anthropic key to generate replies. Stored encrypted in a session cookie (HttpOnly). Get one at console.anthropic.com.
      </p>
      <div className="mt-2 flex gap-2">
        <input
          type="password"
          placeholder="sk-ant-..."
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="flex-1 rounded border px-2 py-1 text-sm font-mono"
        />
        <button
          onClick={save}
          disabled={saving || !value.trim()}
          className="rounded bg-gray-900 text-white px-3 py-1 text-sm hover:bg-gray-700 disabled:opacity-50"
        >
          Save
        </button>
      </div>
      {error && <div className="mt-2 text-xs text-red-700">{error}</div>}
    </div>
  )
}
