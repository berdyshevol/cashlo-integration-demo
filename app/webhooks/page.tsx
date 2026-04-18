import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { webhook_event } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { WebhookLogRow } from '@/components/webhook-log-row'
import { SimulateButtons } from '@/components/simulate-buttons'

export const dynamic = 'force-dynamic'

export default async function WebhooksPage() {
  const tenant = await getCurrentTenant()
  const events = await db.select().from(webhook_event)
    .where(eq(webhook_event.tenant_id, tenant.id))
    .orderBy(desc(webhook_event.received_at))
    .limit(10)

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://your-demo.vercel.app'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Webhooks</h1>
        <p className="mt-1 text-sm text-gray-600">
          HMAC-verified receivers. `sha256(raw_body)` idempotency. Multi-tenant routing via `realm_id` (QBO) or
          <code className="mx-1">metadata_json-&gt;&gt;&apos;email&apos;</code> (Gmail).
        </p>
      </div>

      <SimulateButtons />

      <div className="rounded border bg-white overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Received</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Provider</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Event type</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Payload</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-sm text-gray-500">
                  No webhook events yet — click a Simulate button above.
                </td>
              </tr>
            ) : (
              events.map((e) => <WebhookLogRow key={e.id} event={e} />)
            )}
          </tbody>
        </table>
      </div>

      <div className="rounded border bg-gray-50 p-4 text-xs text-gray-700 space-y-2">
        <div className="font-medium text-gray-900">Endpoint URLs</div>
        <pre className="rounded bg-white p-2 overflow-auto">POST {appUrl}/api/webhooks/quickbooks
POST {appUrl}/api/webhooks/gmail</pre>
        <div className="font-medium text-gray-900 mt-2">curl example</div>
        <pre className="rounded bg-white p-2 overflow-auto whitespace-pre-wrap break-all">{`BODY='{"to":"you@gmail.com","from":"x@example.com","message":"emergency leak"}'
SIG=$(node -e "console.log(require('crypto').createHmac('sha256', process.env.GMAIL_WEBHOOK_SECRET).update('$BODY').digest('base64'))")
curl -X POST ${appUrl}/api/webhooks/gmail \\
  -H "x-cashlo-signature: $SIG" \\
  -H "content-type: application/json" \\
  -d "$BODY"`}</pre>
        <div className="text-gray-500 mt-1">
          Full spec + side-effect matrix in <code>docs/webhooks.md</code> (Chunk 6).
        </div>
      </div>
    </div>
  )
}
