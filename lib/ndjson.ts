import type Anthropic from '@anthropic-ai/sdk'

export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; usage: Anthropic.Messages.Usage; firstTokenMs: number; totalMs: number }
  | { type: 'error'; message: string; retryable: boolean }

/**
 * Server-side: encode one event as a line of NDJSON and enqueue into the controller.
 * Bare \n line-terminator matches the application/x-ndjson media type.
 */
export function writeEvent(controller: ReadableStreamDefaultController<Uint8Array>, event: StreamEvent) {
  const line = JSON.stringify(event) + '\n'
  controller.enqueue(new TextEncoder().encode(line))
}

/**
 * Client-side: consume an NDJSON stream and yield parsed StreamEvent objects.
 * Handles partial lines split across reads by buffering.
 */
export async function* parseStream(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let nlIdx: number
      while ((nlIdx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nlIdx).trim()
        buffer = buffer.slice(nlIdx + 1)
        if (!line) continue
        yield JSON.parse(line) as StreamEvent
      }
    }
    // Flush any final line without trailing newline.
    const tail = buffer.trim()
    if (tail) yield JSON.parse(tail) as StreamEvent
  } finally {
    reader.releaseLock()
  }
}
