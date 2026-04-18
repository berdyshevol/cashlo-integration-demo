import Link from 'next/link'
import { RiskBadge } from '@/components/risk-badge'
import type { LeadRow } from '@/lib/leads'

function previewMessage(msg: string, max = 60): string {
  if (msg.length <= max) return msg
  return msg.slice(0, max - 1).trimEnd() + '…'
}

export function LeadListItem({
  lead,
  selected,
}: {
  lead: LeadRow
  selected: boolean
}) {
  const factors = (lead.risk_factors_json ?? []) as Array<{ label: string; weight: number }>
  const isHot = lead.risk_score >= 75

  return (
    <Link
      href={`/inbox?lead=${lead.id}`}
      className={`block border-l-4 px-3 py-3 hover:bg-gray-50 ${
        isHot ? 'border-red-500' : 'border-transparent'
      } ${selected ? 'bg-gray-100' : 'bg-white'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-medium text-gray-900 truncate">{lead.name}</div>
          <div className="mt-0.5 text-sm text-gray-600">{previewMessage(lead.message)}</div>
        </div>
        <RiskBadge score={lead.risk_score} factors={factors} />
      </div>
    </Link>
  )
}
