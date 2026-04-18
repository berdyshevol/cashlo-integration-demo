'use client'
import { useRouter } from 'next/navigation'
import { useTenant } from '@/lib/tenant-context'

export function TenantSwitcher() {
  const { current, all } = useTenant()
  const router = useRouter()

  async function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const tenant_id = e.target.value
    const res = await fetch('/api/tenant/current', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant_id }),
    })
    if (!res.ok) {
      console.error('tenant switch failed', res.status)
      return
    }
    router.refresh()
  }

  return (
    <select
      value={current.id}
      onChange={onChange}
      className="border rounded px-2 py-1 text-sm bg-white"
      aria-label="Switch tenant"
    >
      {all.map((t) => (
        <option key={t.id} value={t.id}>{t.name}</option>
      ))}
    </select>
  )
}
