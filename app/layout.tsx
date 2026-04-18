import './globals.css'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { getCurrentTenant, getAllTenants } from '@/lib/tenant'
import { TenantProvider } from '@/lib/tenant-context'
import { TenantSwitcher } from '@/components/tenant-switcher'

export const metadata = { title: 'Cashlo Integration Demo' }

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [current, all] = await Promise.all([getCurrentTenant(), getAllTenants()])

  return (
    <html lang="en">
      <body className="min-h-screen bg-gray-50">
        <TenantProvider value={{ current, all }}>
          <header className="border-b bg-white">
            <div className="mx-auto max-w-5xl flex items-center justify-between px-4 py-3">
              <Link href="/" className="font-semibold text-gray-900">Cashlo Integration Demo</Link>
              <TenantSwitcher />
            </div>
          </header>
          <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        </TenantProvider>
      </body>
    </html>
  )
}
