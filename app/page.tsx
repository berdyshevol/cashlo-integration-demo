import Link from 'next/link'

const CARDS = [
  {
    href: '/inbox',
    title: 'AI Reply Demo →',
    blurb: 'Claude Sonnet 4.6 streaming with prompt caching. Hot leads score ≥75.',
  },
  {
    href: '/integrations',
    title: 'OAuth Demo →',
    blurb: 'Real QuickBooks sandbox + Gmail consent. Tokens encrypted at rest.',
  },
  {
    href: '/webhooks',
    title: 'Webhook Demo →',
    blurb: 'HMAC-verified receiver with idempotency and multi-tenant routing.',
  },
]

export default function LandingPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900">Cashlo Integration Demo</h1>
        <p className="mt-2 text-gray-600 max-w-2xl">
          A focused prototype showing three things: Claude streaming, real OAuth to QuickBooks + Gmail,
          and webhook handling with multi-tenant isolation.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {CARDS.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="block rounded-lg border bg-white p-5 hover:border-gray-400 transition-colors"
          >
            <div className="font-medium text-gray-900">{c.title}</div>
            <div className="mt-2 text-sm text-gray-600">{c.blurb}</div>
          </Link>
        ))}
      </div>
    </div>
  )
}
