import { useState, useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Loader2, Printer, X } from 'lucide-react'
import { formatISTDate } from '@lib/dateUtils'
import { SlipSheet } from '@components/print/SlipSheet'
import { PageHeader } from '@components/ui/PageHeader'
import supabase from '@/services/supabaseClient'
import { useInvalidatePartyAutofill, usePartyAutofill } from '@hooks/usePartyAutofill'
import { availableMt, overDispatchMessage } from '@lib/dispatchGuard'

interface FormDataState {
  dispatchDate: string
  lorryNo: string
  partyId: string
  qualityGradeId: string
  billWtMt: string
  transporterId: string
  outwardBillNo: string
}

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const newBillNo = () => `DB-${Date.now().toString().slice(-4)}`

const emptyForm = (): FormDataState => ({
  dispatchDate: todayIST(),
  lorryNo: '',
  partyId: '',
  qualityGradeId: '',
  billWtMt: '',
  transporterId: '',
  outwardBillNo: newBillNo(),
})

const inputCls =
  'h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20'

function Field({
  label,
  htmlFor,
  labelRight,
  error,
  help,
  children,
}: {
  label: string
  /** id of the control this label belongs to */
  htmlFor?: string
  labelRight?: React.ReactNode
  error?: string
  help?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-800">{label}</label>
        {labelRight}
      </div>
      {children}
      {error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : help ? (
        <p className="text-xs text-slate-500">{help}</p>
      ) : null}
    </div>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="space-y-2.5">
      <div className="border-b border-slate-100 pb-1.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">{title}</h2>
      </div>
      {children}
    </section>
  )
}

export function AddDispatch() {
  const [parties, setParties] = useState<any[]>([])
  const [grades, setGrades] = useState<any[]>([])
  const [transporters, setTransporters] = useState<Array<{ id: string; name: string; city: string | null }>>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [form, setForm] = useState<FormDataState>(emptyForm)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [saved, setSaved] = useState<any | null>(null)
  const [stockKg, setStockKg] = useState<Record<string, number>>({})
  // Fields the person has set themselves (or that came from "Dispatch Next"): auto-fill never overwrites these.
  const touchedRef = useRef<Set<string>>(new Set())
  const [params] = useSearchParams()
  const invalidateAutofill = useInvalidatePartyAutofill()
  const formRef = useRef<HTMLFormElement>(null)
  const lorryInteractedRef = useRef(false)

  useEffect(() => {
    async function load() {
      try {
        const [pRes, gRes, tRes] = await Promise.all([
          supabase.from('parties').select('id, code, name, types, city').eq('is_active', true),
          supabase.from('quality_grades').select('id, name').eq('is_active', true),
          supabase.from('transporters').select('id, name, city').eq('is_active', true).order('name'),
        ])
        if (pRes.data) setParties(pRes.data)
        if (gRes.data) setGrades(gRes.data)
        if (tRes.data) setTransporters(tRes.data)
        const sRes = await supabase.from('inventory_stocks').select('quality_grade_id, current_stock_kg')
        if (sRes.data) {
          setStockKg(Object.fromEntries(sRes.data.map((s) => [s.quality_grade_id, Number(s.current_stock_kg ?? 0)])))
        }
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  useEffect(() => {
    if (!loading) formRef.current?.querySelector<HTMLElement>('[data-seq="1"]')?.focus()
  }, [loading, saved])

  // "Dispatch Next" (Admin) arrives with ?grade=<id>&qty=<MT>. Used once, then it behaves like typing.
  useEffect(() => {
    const g = params.get('grade')
    const q = Number(params.get('qty'))
    if (!g && !(q > 0)) return
    setForm((f) => ({ ...f, qualityGradeId: g ?? f.qualityGradeId, billWtMt: q > 0 ? String(Math.round(q * 1000) / 1000) : f.billWtMt }))
    if (g) touchedRef.current.add('qualityGradeId')
    if (q > 0) touchedRef.current.add('billWtMt')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Pre-fill grade and transporter from this buyer's last dispatch. Never overwrites typing.
  const suggestion = usePartyAutofill('dispatch', form.partyId || undefined)
  useEffect(() => {
    if (!suggestion) return
    setForm((f) => ({
      ...f,
      qualityGradeId: !touchedRef.current.has('qualityGradeId') && !f.qualityGradeId && suggestion.qualityGradeId ? suggestion.qualityGradeId : f.qualityGradeId,
      transporterId: !touchedRef.current.has('transporterId') && !f.transporterId && suggestion.transporterId ? suggestion.transporterId : f.transporterId,
    }))
  }, [suggestion])

  const buyers = useMemo(() => {
    const b = parties.filter((p) => (Array.isArray(p?.types) ? p.types.includes('BUYER') : p?.types === 'BUYER'))
    return b.length > 0 ? b : parties
  }, [parties])

  const set = (k: keyof FormDataState, v: string) => {
    touchedRef.current.add(k)
    setForm((f) => ({ ...f, [k]: v }))
    if (serverError) setServerError(null)
  }
  const touch = (k: string) => setTouched((t) => ({ ...t, [k]: true }))

  const wt = Number(form.billWtMt)
  const errors: Partial<Record<keyof FormDataState, string>> = {}
  if (!form.lorryNo.trim()) errors.lorryNo = 'Enter the lorry number.'
  if (!form.partyId) errors.partyId = 'Pick a buyer.'
  if (!form.qualityGradeId) errors.qualityGradeId = 'Pick a grade.'
  if (!form.billWtMt || !(wt > 0)) errors.billWtMt = 'Enter the weight on the bill.'
  // Convenience only. The database refuses an over-dispatch whatever this form says.
  const availMt = form.qualityGradeId && form.qualityGradeId in stockKg ? availableMt(stockKg[form.qualityGradeId]) : null
  if (!errors.billWtMt && availMt != null && wt > availMt) errors.billWtMt = overDispatchMessage(availMt)
  if (form.dispatchDate > todayIST()) errors.dispatchDate = 'Date cannot be in the future.'
  const err = (k: keyof FormDataState) => (touched[k] ? errors[k] : undefined)

  const focusSeq = (n: number) => formRef.current?.querySelector<HTMLElement>(`[data-seq="${n}"]`)?.focus()

  const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter') return
    const el = e.target as HTMLElement
    const seq = Number(el.getAttribute('data-seq'))
    if (!seq) return
    e.preventDefault()
    const max = 7
    if (seq >= max) {
      formRef.current?.requestSubmit()
    } else {
      focusSeq(seq + 1)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setTouched({ lorryNo: true, partyId: true, qualityGradeId: true, billWtMt: true, dispatchDate: true })
    if (Object.keys(errors).length > 0) {
      const first = (['lorryNo', 'partyId', 'qualityGradeId', 'billWtMt', 'dispatchDate'] as const).find((k) => errors[k])
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      return
    }
    try {
      setSubmitting(true)
      const { data, error } = await supabase
        .from('dispatch_records')
        .insert({
          outward_bill_no: form.outwardBillNo.trim() || newBillNo(),
          dispatch_date: form.dispatchDate || todayIST(),
          quality_grade_id: form.qualityGradeId,
          party_id: form.partyId,
          transporter_id: form.transporterId || null,
          lorry_no: form.lorryNo.toUpperCase().trim(),
          bill_wt_mt: wt,
          purchase_bill_no: `PB-${Date.now().toString().slice(-4)}`,
          status: 'dispatched',
        })
        .select('*, parties!party_id(id, name, code, city), transporter:transporters!transporter_id(id, name), quality_grades(id, name)')
        .single()
      if (error) {
        setServerError(overDispatchMessage(null, error.message) || 'Could not save. Try again.')
        return
      }
      invalidateAutofill()
      setStockKg((s) => ({ ...s, [form.qualityGradeId]: Math.max(0, (s[form.qualityGradeId] ?? 0) - Math.round(wt * 1000)) }))
      touchedRef.current = new Set()
      setSaved(data)
      setForm(emptyForm())
      setTouched({})
      lorryInteractedRef.current = false
    } catch (ex: unknown) {
      setServerError(ex instanceof Error ? ex.message : 'Could not save. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const formattedDate = formatISTDate(form.dispatchDate, '')
  const weightKg = wt > 0 ? Math.round(wt * 1000) : 0

  return (
    <div className="mx-auto max-w-4xl space-y-3 pb-4">
      <PageHeader
        className="print:hidden"
        title="Add dispatch"
        subtitle="Record outward vehicle dispatch, buyer, grade, and bill weight."
        actions={
          <Link to="/inventory?tab=dispatch" className="text-[13px] font-medium text-primary hover:underline">
            All dispatches
          </Link>
        }
      />

      {saved && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 print:hidden">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              Saved. Slip ready to print.{' '}
              <span className="font-mono text-xs text-emerald-800 tabular-nums">
                {saved.lorry_no} · {formatISTDate(saved.dispatch_date)} · {Number(saved.bill_wt_mt).toFixed(3)} MT
              </span>
            </span>
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-white hover:bg-primary-700"
            >
              <Printer className="h-4 w-4" />
              Print slip
            </button>
            <button type="button" onClick={() => setSaved(null)} aria-label="Dismiss" className="text-emerald-700 hover:text-emerald-900">
              <X className="h-4 w-4" />
            </button>
          </span>
        </div>
      )}

      {serverError && (
        <p className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 print:hidden">{serverError}</p>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-8 text-center text-sm text-slate-500 print:hidden">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-primary" />
          Loading…
        </div>
      ) : (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onKeyDown={handleKeyDown}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 print:hidden"
        >
          {/* Group 1: Vehicle & Customer */}
          <Section title="Vehicle & Customer">
            <div className="grid grid-cols-1 gap-x-5 gap-y-2.5 md:grid-cols-2">
              <Field label="Lorry no." error={err('lorryNo')}>
                <input
                  data-seq="1"
                  name="lorryNo"
                  value={form.lorryNo}
                  onPointerDown={() => {
                    lorryInteractedRef.current = true
                  }}
                  onChange={(e) => {
                    lorryInteractedRef.current = true
                    set('lorryNo', e.target.value.toUpperCase())
                  }}
                  onBlur={() => {
                    if (lorryInteractedRef.current) touch('lorryNo')
                  }}
                  placeholder="MH12AB1234"
                  autoComplete="off"
                  className={`${inputCls} font-mono uppercase tracking-wide`}
                />
              </Field>

              <Field label="Buyer" error={err('partyId')}>
                <select
                  data-seq="2"
                  name="partyId"
                  value={form.partyId}
                  onChange={(e) => set('partyId', e.target.value)}
                  onBlur={() => touch('partyId')}
                  className={inputCls}
                >
                  <option value="">Pick a buyer</option>
                  {buyers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.city ? `, ${p.city}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Section>

          {/* Group 2: Grade & Weight */}
          <Section title="Grade & Weight">
            <div className="grid grid-cols-1 gap-x-5 gap-y-2.5 md:grid-cols-2">
              <Field label="Grade" error={err('qualityGradeId')}>
                <select
                  data-seq="3"
                  name="qualityGradeId"
                  value={form.qualityGradeId}
                  onChange={(e) => set('qualityGradeId', e.target.value)}
                  onBlur={() => touch('qualityGradeId')}
                  className={inputCls}
                >
                  <option value="">Pick a grade</option>
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field
                help={availMt != null ? `In stock for this grade: ${availMt.toLocaleString('en-IN', { maximumFractionDigits: 3 })} MT` : undefined}
                label="Weight on bill (MT)"
                labelRight={
                  weightKg > 0 ? (
                    <span className="font-mono text-xs text-slate-600 tabular-nums">
                      {weightKg.toLocaleString('en-IN')} kg
                    </span>
                  ) : null
                }
                error={err('billWtMt')}
              >
                <input
                  data-seq="4"
                  name="billWtMt"
                  type="number"
                  inputMode="decimal"
                  step="0.001"
                  min="0"
                  value={form.billWtMt}
                  onChange={(e) => set('billWtMt', e.target.value)}
                  onBlur={() => touch('billWtMt')}
                  placeholder="0.000"
                  className={`${inputCls} text-right font-mono tabular-nums`}
                />
              </Field>
            </div>
          </Section>

          {/* Group 3 & 4: Transporter, Bill Reference & Date */}
          <Section title="Transporter, Bill Reference & Date">
            <div className="grid grid-cols-1 gap-x-5 gap-y-2.5 md:grid-cols-3">
              <Field label="Transporter" htmlFor="dispatch-transporter">
                <select
                  id="dispatch-transporter"
                  data-seq="5"
                  name="transporterId"
                  value={form.transporterId}
                  onChange={(e) => set('transporterId', e.target.value)}
                  className={inputCls}
                >
                  <option value="">Own vehicle</option>
                  {transporters.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.city ? `, ${t.city}` : ''}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Bill no.">
                <input
                  data-seq="6"
                  name="outwardBillNo"
                  value={form.outwardBillNo}
                  onChange={(e) => set('outwardBillNo', e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>

              <Field
                label="Date"
                labelRight={
                  formattedDate ? (
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
                      {formattedDate}
                    </span>
                  ) : null
                }
                error={err('dispatchDate')}
              >
                <input
                  data-seq="7"
                  name="dispatchDate"
                  type="date"
                  max={todayIST()}
                  value={form.dispatchDate}
                  onChange={(e) => set('dispatchDate', e.target.value)}
                  onBlur={() => touch('dispatchDate')}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
            </div>
          </Section>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => {
                setForm(emptyForm())
                setTouched({})
                lorryInteractedRef.current = false
                setServerError(null)
                focusSeq(1)
              }}
              className="h-9 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-6 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </button>
          </div>
        </form>
      )}

      {saved && (
        <div className="hidden print:block">
          <SlipSheet
            title="Dispatch slip"
            number={saved.outward_bill_no}
            stamp={formatISTDate(saved.dispatch_date)}
            rows={[
              { label: 'Lorry no.', value: saved.lorry_no, mono: true },
              { label: 'Buyer', value: saved.parties?.name },
              { label: 'Grade', value: saved.quality_grades?.name },
              { label: 'Transporter', value: saved.transporter?.name || 'Own vehicle' },
            ]}
            total={{
              label: 'Weight on bill',
              value: `${Number(saved.bill_wt_mt).toFixed(3)} MT`,
              note: `${Math.round(Number(saved.bill_wt_mt) * 1000).toLocaleString('en-IN')} kg`,
            }}
            signatures={['Driver', 'Gate', 'Godown']}
          />
        </div>
      )}
    </div>
  )
}

export default AddDispatch
