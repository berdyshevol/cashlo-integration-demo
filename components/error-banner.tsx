'use client'
import { useRouter } from 'next/navigation'
import type { OAuthErrorCode } from '@/lib/oauth/errors'

const MESSAGES: Record<OAuthErrorCode | 'connected', { text: string; tone: 'red' | 'green' }> = {
  denied:          { text: 'Connection cancelled.',                                        tone: 'red' },
  state_mismatch:  { text: 'Session expired. Try again.',                                   tone: 'red' },
  token_invalid:   { text: "Authorization succeeded but the token didn't work. Please retry.", tone: 'red' },
  provider_error:  { text: 'Provider returned an error.',                                   tone: 'red' },
  connected:       { text: '✓ Connected.',                                                  tone: 'green' },
}

export function ErrorBanner({ code }: { code: string }) {
  const router = useRouter()
  const entry = MESSAGES[code as keyof typeof MESSAGES]
  if (!entry) return null

  const colors = entry.tone === 'red'
    ? 'border-red-200 bg-red-50 text-red-900'
    : 'border-green-200 bg-green-50 text-green-900'

  return (
    <div className={`mb-4 rounded border p-3 text-sm flex items-center justify-between ${colors}`}>
      <span>{entry.text}</span>
      <button
        onClick={() => router.replace('/integrations')}
        aria-label="Dismiss"
        className="opacity-60 hover:opacity-100"
      >
        ×
      </button>
    </div>
  )
}
