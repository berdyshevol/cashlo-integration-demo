'use client'
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="p-8 max-w-md">
      <h2 className="text-lg font-semibold">Something broke.</h2>
      <p className="text-sm text-gray-600 mt-2">{error.message}</p>
      <button
        onClick={reset}
        className="mt-4 rounded border px-3 py-1.5 text-sm hover:bg-gray-100"
      >
        Reset
      </button>
    </div>
  )
}
