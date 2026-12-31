import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { fetchAppSettings } from '@/services/appSettingsService'
import { PageHeader } from '@components/ui/PageHeader'
import { ErrorState } from '@components/ui/ErrorState'
import { errorText } from '@lib/errorText'

function Row({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">{label}</p>
        <p className="mt-0.5 max-w-md text-sm text-slate-600">{help}</p>
      </div>
      <span className="inline-flex h-9 shrink-0 items-center text-sm tabular-nums text-slate-900">{children}</span>
    </div>
  )
}

/**
 * Shows the two settings the app really uses. Six more are stored in app_settings but nothing reads them
 * (scale tolerance, tare approval, high rate difference, GST, lock settled bills, starting date range),
 * so they are not shown, and this page never writes: their stored values stay as they are.
 */
export function AppSettings() {
  const [rateUnit, setRateUnit] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      setRateUnit((await fetchAppSettings()).rate_unit)
    } catch (err) {
      setLoadError(errorText(err, 'Check your connection and try again.'))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" subtitle="Rules the whole team works to." />

      <div className="mt-5">
        {loadError ? (
          <ErrorState title="Could not load the settings" error={loadError} onRetry={() => void load()} />
        ) : rateUnit === null ? (
          <p role="status" className="py-16 text-center text-sm text-slate-600">Loading settings…</p>
        ) : (
          <section aria-labelledby="s-units" className="rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-xs">
            <h2 id="s-units" className="py-1 text-base font-semibold text-slate-900">Units</h2>
            <div className="divide-y divide-slate-100 border-t border-slate-200">
              <Row label="Weight unit" help="Weights are kept in MT with 3 decimals everywhere. 1 MT = 1,000 kg.">MT, 0.000</Row>
              <Row label="Rate unit" help="Contract and bill rates are kept in this unit with 2 decimals.">{rateUnit}, 0.00</Row>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

export default AppSettings
