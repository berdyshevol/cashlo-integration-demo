// Local type instead of importing from @/lib/risk-score — the algorithm module
// doesn't exist until Chunk 5. The inbox reads risk_factors_json from seed
// columns, so we only need the shape.
type Factor = { label: string; weight: number }

export function RiskBadge({
  score,
  factors,
}: {
  score: number
  factors: Factor[]
}) {
  const { tone, label } =
    score >= 75 ? { tone: 'bg-red-100 text-red-900 border-red-200', label: 'HOT' } :
    score >= 50 ? { tone: 'bg-amber-100 text-amber-900 border-amber-200', label: 'WARM' } :
                  { tone: 'bg-gray-100 text-gray-700 border-gray-200', label: 'COOL' }

  const tooltip = factors
    .map((f) => `${f.label} ${f.weight >= 0 ? '+' : ''}${f.weight}`)
    .join(' · ')

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}
    >
      {label} {score}
    </span>
  )
}
