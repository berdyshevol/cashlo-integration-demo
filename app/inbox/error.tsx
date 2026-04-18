'use client'
export default function InboxError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded border border-red-200 bg-red-50 p-4 max-w-md">
      <h2 className="font-semibold text-red-900">Reply panel crashed.</h2>
      <p className="mt-1 text-sm text-red-800">{error.message}</p>
      <button
        onClick={reset}
        className="mt-3 rounded border border-red-300 px-3 py-1 text-sm hover:bg-red-100"
      >
        Reset
      </button>
    </div>
  )
}
