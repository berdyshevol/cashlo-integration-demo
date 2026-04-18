export function WebhookLogRow({
  event,
}: {
  event: {
    id: string
    provider: string
    event_type: string
    received_at: Date | string | null
    payload_json: unknown
  }
}) {
  const receivedAt = event.received_at instanceof Date
    ? event.received_at
    : event.received_at
      ? new Date(event.received_at)
      : new Date()
  const relative = relativeFromNow(receivedAt)

  return (
    <tr className="border-b last:border-b-0">
      <td className="px-3 py-2 text-sm text-gray-500 whitespace-nowrap">{relative}</td>
      <td className="px-3 py-2 text-sm capitalize">{event.provider}</td>
      <td className="px-3 py-2 text-sm font-mono">{event.event_type}</td>
      <td className="px-3 py-2 text-sm">
        <details>
          <summary className="cursor-pointer text-gray-600 hover:text-gray-900">view</summary>
          <pre className="mt-1 max-h-64 overflow-auto rounded bg-gray-50 p-2 text-xs">
            {JSON.stringify(event.payload_json, null, 2)}
          </pre>
        </details>
      </td>
    </tr>
  )
}

function relativeFromNow(then: Date): string {
  const diff = Date.now() - then.getTime()
  const s = Math.floor(diff / 1000)
  if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return then.toISOString().slice(0, 10)
}
