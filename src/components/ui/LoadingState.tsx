/** Shown where the data will be. */
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return <p role="status" className="px-4 py-10 text-center text-sm text-slate-600">{label}</p>
}
