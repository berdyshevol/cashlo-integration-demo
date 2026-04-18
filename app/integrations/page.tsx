import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { oauth_token } from '@/db/schema'
import { getCurrentTenant } from '@/lib/tenant'
import { ErrorBanner } from '@/components/error-banner'
import { IntegrationCard } from '@/components/integration-card'

export const dynamic = 'force-dynamic'

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: { connected?: string; error?: string }
}) {
  const tenant = await getCurrentTenant()
  const tokens = await db.select().from(oauth_token).where(eq(oauth_token.tenant_id, tenant.id))
  const qbo = tokens.find((t) => t.provider === 'quickbooks')
  const gmail = tokens.find((t) => t.provider === 'gmail')

  const bannerCode = searchParams.error ?? (searchParams.connected ? 'connected' : null)

  return (
    <div>
      {bannerCode && <ErrorBanner code={bannerCode} />}

      <h1 className="text-2xl font-semibold mb-1 text-gray-900">Integrations</h1>
      <p className="text-sm text-gray-600 mb-6">
        Real OAuth 2.0 flows. Tokens stored AES-256-GCM encrypted. Disconnect deletes the stored token.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <IntegrationCard
          provider="quickbooks"
          label="QuickBooks"
          state={qbo
            ? { kind: 'connected', displayName: qbo.display_name ?? 'Unknown company', subtitle: `Realm ${qbo.realm_id}` }
            : { kind: 'disconnected' }}
        />
        <IntegrationCard
          provider="gmail"
          label="Gmail"
          state={gmail
            ? { kind: 'connected', displayName: gmail.display_name ?? 'Unknown account' }
            : { kind: 'disconnected' }}
        />
        <IntegrationCard
          provider="outlook"
          label="Outlook"
          state={{ kind: 'disabled', reason: 'Coming soon' }}
        />
      </div>
    </div>
  )
}
