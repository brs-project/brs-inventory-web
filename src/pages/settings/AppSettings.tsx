import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  fetchAppSettings,
  updateAppSettings,
  DEFAULT_APP_SETTINGS,
  type AppSettingsData,
} from '@/services/appSettingsService'
import { PageHeader } from '@components/ui/PageHeader'
import { cn } from '@lib/utils'

function Row({ id, label, help, children }: { id: string; label: string; help: string; children: React.ReactNode }) {
  return (
  <div className="flex items-start justify-between gap-6 py-3">
    <div className="min-w-0">
      <label htmlFor={id} className="text-sm font-medium text-slate-900">{label}</label>
      <p className="mt-0.5 max-w-md text-sm text-slate-600">{help}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
  )
}

function Switch({ id, on, set }: { id: string; on: boolean; set: (v: boolean) => void }) {
  return (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={on}
    onClick={() => set(!on)}
    className={cn(
      'inline-flex h-9 min-w-[88px] items-center justify-center rounded-md border px-3 text-sm font-medium cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30',
      on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-800'
    )}
  >
    {on ? 'On' : 'Off'}
  </button>
  )
}


export function AppSettings() {
  const [loading, setLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  // Section 1: Weighbridge & Gate Validation Rules
  const [weighbridgeToleranceKg, setWeighbridgeToleranceKg] = useState<number | string>(50)
  const [requireSupervisorTareOverride, setRequireSupervisorTareOverride] = useState<boolean>(true)

  // Section 2: Commercial Sauda & Rate Difference Rules
  const [highRateDiffThreshold, setHighRateDiffThreshold] = useState<number | string>(1000)
  const [defaultGstRate, setDefaultGstRate] = useState<number | string>(18)
  const [lockSettledBills, setLockSettledBills] = useState<boolean>(true)

  // Section 3: Reporting & View Defaults
  const [defaultDatePreset, setDefaultDatePreset] = useState<string>('CURRENT_MONTH')

  // Populate form with loaded data
  const populateForm = (data: AppSettingsData) => {
    setWeighbridgeToleranceKg(data.weighbridge_tolerance_kg ?? DEFAULT_APP_SETTINGS.weighbridge_tolerance_kg)
    setRequireSupervisorTareOverride(data.require_supervisor_tare_override ?? DEFAULT_APP_SETTINGS.require_supervisor_tare_override)
    setHighRateDiffThreshold(data.high_rate_diff_threshold ?? DEFAULT_APP_SETTINGS.high_rate_diff_threshold)
    setDefaultGstRate(data.default_gst_rate ?? DEFAULT_APP_SETTINGS.default_gst_rate)
    setLockSettledBills(data.lock_settled_bills ?? DEFAULT_APP_SETTINGS.lock_settled_bills)
    setDefaultDatePreset(data.default_date_preset || DEFAULT_APP_SETTINGS.default_date_preset)
  }

  // Load settings from Supabase on mount
  useEffect(() => {
    async function load() {
      setLoading(true)
      try {
        const data = await fetchAppSettings()
        populateForm(data)
      } catch (err: any) {
        toast.error('Could not load settings', {
          description: err.message || 'Showing the default values.',
        })
        populateForm(DEFAULT_APP_SETTINGS)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  // Save changes directly to Supabase public.app_settings
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSaving(true)

    const payload = {
      weighbridge_tolerance_kg: Number(weighbridgeToleranceKg) || 50,
      require_supervisor_tare_override: Boolean(requireSupervisorTareOverride),
      high_rate_diff_threshold: Number(highRateDiffThreshold) || 1000,
      default_gst_rate: Number(defaultGstRate) || 18,
      lock_settled_bills: Boolean(lockSettledBills),
      default_date_preset: defaultDatePreset,
    }

    try {
      const updated = await updateAppSettings(payload)
      populateForm(updated)
      toast.success('Settings saved')
    } catch (err: any) {
      console.error('Error saving app settings:', err)
      toast.error('Could not save settings', {
        description: err.message || 'Check your connection and try again.',
      })
    } finally {
      setIsSaving(false)
    }
  }

  if (loading) {
    return <p className="py-16 text-center text-sm text-slate-600">Loading settings…</p>
  }

  const inp =
    'h-10 w-32 rounded-md border border-slate-300 bg-white px-3 text-right text-sm tabular-nums text-slate-900 focus:border-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30'

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Settings"
        subtitle="Rules the whole team works to."
        actions={
          <button
            type="submit"
            form="app-settings-form"
            disabled={isSaving}
            className="inline-flex h-[38px] items-center gap-2 rounded-md bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-60"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save settings
          </button>
        }
      />

      <form id="app-settings-form" onSubmit={handleSave} className="mt-5 space-y-6">
        <section aria-labelledby="s-weigh" className="rounded-xl border border-slate-200 bg-white shadow-xs px-5 py-3">
          <h2 id="s-weigh" className="py-1 text-base font-semibold text-slate-900">Weighbridge</h2>
          <div className="divide-y divide-slate-100 border-t border-slate-200">
            <Row id="s-tol" label="Scale tolerance (kg)" help="Largest difference between two weighments of the same truck before it is flagged.">
              <input id="s-tol" type="number" step="0.01" min="0" required value={weighbridgeToleranceKg} onChange={(e) => setWeighbridgeToleranceKg(e.target.value)} className={inp} />
            </Row>
            <Row id="s-tare" label="Supervisor approves tare changes" help="A supervisor must approve when a truck's tare weight is outside the tolerance.">
              <Switch id="s-tare" on={requireSupervisorTareOverride} set={setRequireSupervisorTareOverride} />
            </Row>
            <Row id="s-unit" label="Weight unit" help="Weights are kept in MT with 3 decimals everywhere. 1 MT = 1,000 kg.">
              <span className="inline-flex h-9 items-center text-sm tabular-nums text-slate-900">MT, 0.000</span>
            </Row>
          </div>
        </section>

        <section aria-labelledby="s-rate" className="rounded-xl border border-slate-200 bg-white shadow-xs px-5 py-3">
          <h2 id="s-rate" className="py-1 text-base font-semibold text-slate-900">Rates and bills</h2>
          <div className="divide-y divide-slate-100 border-t border-slate-200">
            <Row id="s-diff" label="High rate difference (₹)" help="A bill is marked when the invoice rate is this far from the agreed rate.">
              <input id="s-diff" type="number" step="1" min="1" required value={highRateDiffThreshold} onChange={(e) => setHighRateDiffThreshold(e.target.value)} className={inp} />
            </Row>
            <Row id="s-gst" label="Default GST (%)" help="Pre-filled on scrap bills.">
              <input id="s-gst" type="number" step="0.01" min="0" max="100" required value={defaultGstRate} onChange={(e) => setDefaultGstRate(e.target.value)} className={inp} />
            </Row>
            <Row id="s-lock" label="Lock settled bills" help="Settled bills can no longer be edited.">
              <Switch id="s-lock" on={lockSettledBills} set={setLockSettledBills} />
            </Row>
          </div>
        </section>

        <section aria-labelledby="s-rep" className="rounded-xl border border-slate-200 bg-white shadow-xs px-5 py-3">
          <h2 id="s-rep" className="py-1 text-base font-semibold text-slate-900">Reports</h2>
          <div className="border-t border-slate-200">
            <Row id="s-range" label="Starting date range" help="The period a report shows when you open it.">
              <select id="s-range" value={defaultDatePreset} onChange={(e) => setDefaultDatePreset(e.target.value)} className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 cursor-pointer focus:border-indigo-600 focus:outline-none">
                <option value="CURRENT_MONTH">This month</option>
                <option value="LAST_30_DAYS">Last 30 days</option>
                <option value="TODAY">Today</option>
              </select>
            </Row>
          </div>
        </section>
      </form>
    </div>
  )
}

export default AppSettings
