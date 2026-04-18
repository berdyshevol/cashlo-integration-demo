import { cookies } from 'next/headers'
import { getCurrentTenant } from '@/lib/tenant'
import { listLeadsForTenant, getLeadForTenant } from '@/lib/leads'
import { LeadListItem } from '@/components/lead-list-item'
import { ReplyPanel } from '@/components/reply-panel'
import { AnthropicKeyInput } from '@/components/anthropic-key-input'
import { ANTHROPIC_KEY_COOKIE } from '@/lib/session-key'

export const dynamic = 'force-dynamic'

export default async function InboxPage({
  searchParams,
}: {
  searchParams: { lead?: string }
}) {
  const tenant = await getCurrentTenant()
  const leads = await listLeadsForTenant(tenant.id)
  const selectedId = searchParams.lead
  const selected = selectedId ? await getLeadForTenant(tenant.id, selectedId) : null
  const hasKey = !!cookies().get(ANTHROPIC_KEY_COOKIE)?.value

  return (
    <div className="space-y-4">
      <AnthropicKeyInput hasKey={hasKey} />
      <div className="grid grid-cols-1 md:grid-cols-[320px,1fr] gap-4 h-[calc(100vh-260px)]">
        <aside className="rounded border bg-white overflow-y-auto">
          {leads.map((lead) => (
            <LeadListItem key={lead.id} lead={lead} selected={lead.id === selectedId} />
          ))}
        </aside>
        <section className="rounded border bg-white p-5 overflow-y-auto">
          {selected ? (
            <ReplyPanel lead={selected} />
          ) : (
            <div className="text-gray-500 text-sm">Select a lead.</div>
          )}
        </section>
      </div>
    </div>
  )
}
