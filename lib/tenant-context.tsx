'use client'
import { createContext, useContext, type ReactNode } from 'react'
import type { TenantRow } from './tenant'

type TenantContextValue = {
  current: TenantRow
  all: TenantRow[]
}

const TenantContext = createContext<TenantContextValue | null>(null)

export function TenantProvider({
  value,
  children,
}: {
  value: TenantContextValue
  children: ReactNode
}) {
  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>
}

export function useTenant(): TenantContextValue {
  const ctx = useContext(TenantContext)
  if (!ctx) throw new Error('useTenant() used outside <TenantProvider>')
  return ctx
}
