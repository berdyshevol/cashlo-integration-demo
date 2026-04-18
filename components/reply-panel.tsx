'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { parseStream, type StreamEvent } from '@/lib/ndjson'
import type { LeadRow } from '@/lib/leads'

type UsageSummary = {
  firstTokenMs: number
  totalMs: number
  inputTokens: number
  outputTokens: number
  cacheRead: number
  cacheCreation: number
}

export function ReplyPanel({ lead }: { lead: LeadRow }) {
  const router = useRouter()
  const [status, setStatus] = useState<LeadRow['reply_status']>(lead.reply_status)
  const [draft, setDraft] = useState(lead.reply_draft ?? '')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null)
  const [stats, setStats] = useState<UsageSummary | null>(() => {
    // If the lead already had a draft and usage from a prior stream, restore stats.
    const usage = lead.last_usage_json as Record<string, number> | null
    if (!usage || !lead.last_first_token_ms) return null
    return {
      firstTokenMs: lead.last_first_token_ms,
      totalMs: 0,
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      cacheRead: usage.cache_read_input_tokens ?? 0,
      cacheCreation: usage.cache_creation_input_tokens ?? 0,
    }
  })

  const abortRef = useRef<AbortController | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // Abort in-flight stream on unmount or lead change.
  useEffect(() => {
    return () => abortRef.current?.abort()
  }, [lead.id])

  async function startStream() {
    setStreaming(true)
    setError(null)
    setDraft('')
    setStats(null)
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac

    try {
      const res = await fetch(`/api/leads/${lead.id}/generate-reply`, {
        method: 'POST',
        signal: ac.signal,
      })
      if (!res.ok || !res.body) {
        setError({ message: `Request failed (${res.status})`, retryable: res.status === 429 || res.status >= 500 })
        setStreaming(false)
        return
      }

      let accumulated = ''
      for await (const event of parseStream(res.body) as AsyncGenerator<StreamEvent>) {
        if (event.type === 'delta') {
          accumulated += event.text
          setDraft(accumulated)
          // Auto-scroll textarea as tokens land.
          queueMicrotask(() => {
            const ta = textareaRef.current
            if (ta) ta.scrollTop = ta.scrollHeight
          })
        } else if (event.type === 'done') {
          const usage = event.usage as unknown as Record<string, number>
          setStats({
            firstTokenMs: event.firstTokenMs,
            totalMs: event.totalMs,
            inputTokens: usage.input_tokens ?? 0,
            outputTokens: usage.output_tokens ?? 0,
            cacheRead: usage.cache_read_input_tokens ?? 0,
            cacheCreation: usage.cache_creation_input_tokens ?? 0,
          })
          setStatus('draft')
          setStreaming(false)
        } else if (event.type === 'error') {
          setError({ message: event.message, retryable: event.retryable })
          setStreaming(false)
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return  // user navigated away
      setError({ message: String(err), retryable: true })
      setStreaming(false)
    }
  }

  async function approveAndSend() {
    const res = await fetch(`/api/replies/${lead.id}/send`, { method: 'POST' })
    if (!res.ok) {
      setError({ message: 'Send failed', retryable: true })
      return
    }
    setStatus('sent')
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="text-sm text-gray-500">From</div>
        <div className="font-medium">{lead.name} {lead.email ? `· ${lead.email}` : ''}</div>
      </div>

      <div>
        <div className="text-sm text-gray-500">Message</div>
        <p className="mt-1 whitespace-pre-wrap text-gray-800">{lead.message}</p>
      </div>

      {status === 'none' && !streaming && (
        <button
          onClick={startStream}
          className="rounded bg-gray-900 text-white px-4 py-2 text-sm hover:bg-gray-700"
        >
          Generate AI Reply
        </button>
      )}

      {(status !== 'none' || streaming) && (
        <div>
          <div className="text-sm text-gray-500">Reply draft</div>
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            readOnly={status === 'sent'}
            rows={8}
            className="mt-1 w-full rounded border p-2 font-mono text-sm"
          />
          {stats && (
            <>
              <div className="mt-2 text-xs text-gray-500">
                Claude Sonnet 4.6 · first token {stats.firstTokenMs}ms ·{' '}
                {stats.cacheRead > 0
                  ? `${stats.cacheRead} tokens cached`
                  : `0 tokens cached (prefix stored this call)`}
                {' '}· {stats.outputTokens} out
              </div>
              <div className="mt-1 text-[11px] text-gray-400">
                At this rate: 1180 cached input tokens cost 10% of uncached ($3/M → $0.30/M).
                At 10K replies/day on this prefix, ~$30/day saved.
              </div>
            </>
          )}
          {error && (
            <div className="mt-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-900">
              {error.retryable
                ? error.message
                : "Something's off with this request."}
              {error.retryable && (
                <button
                  onClick={startStream}
                  className="ml-3 rounded border border-red-300 px-2 py-0.5 text-xs hover:bg-red-100"
                >
                  Retry
                </button>
              )}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            {status === 'draft' && (
              <>
                <button
                  onClick={approveAndSend}
                  className="rounded bg-gray-900 text-white px-4 py-2 text-sm hover:bg-gray-700"
                >
                  Approve &amp; Send
                </button>
                <button
                  onClick={startStream}
                  disabled={streaming}
                  className="rounded border px-4 py-2 text-sm hover:bg-gray-100 disabled:opacity-50"
                >
                  Regenerate
                </button>
              </>
            )}
            {status === 'sent' && (
              <span className="text-sm text-green-700">Sent ✓</span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
