import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Loader2, Printer, X } from 'lucide-react'
import supabase from '@/services/supabaseClient'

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
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20'

function Field({
  label,
  error,
  help,
  children,
}: {
  label: string
  error?: string
  help?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-slate-700">{label}</label>
      {children}
      {error ? (
        <p className="mt-1 text-xs text-red-600">{error}</p>
      ) : help ? (
        <p className="mt-1 text-xs text-slate-500">{help}</p>
      ) : null}
    </div>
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
  const formRef = useRef<HTMLFormElement>(null)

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
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  useEffect(() => {
    if (!loading) formRef.current?.querySelector<HTMLElement>('[data-seq="1"]')?.focus()
  }, [loading, saved])

  const buyers = useMemo(() => {
    const b = parties.filter((p) => (Array.isArray(p?.types) ? p.types.includes('BUYER') : p?.types === 'BUYER'))
    return b.length > 0 ? b : parties
  }, [parties])

  const set = (k: keyof FormDataState, v: string) => {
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
        setServerError(error.message || 'Could not save. Try again.')
        return
      }
      setSaved(data)
      setForm(emptyForm())
      setTouched({})
    } catch (ex: unknown) {
      setServerError(ex instanceof Error ? ex.message : 'Could not save. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-12">
      <div className="flex items-center justify-between text-sm">
        <p className="text-slate-500">Today, {new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}</p>
        <Link to="/dispatch/list" className="text-indigo-600 hover:underline">
          View all dispatches
        </Link>
      </div>

      {saved && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 print:hidden">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Saved. Slip ready to print.
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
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
        <div className="rounded-md border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 print:hidden">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-indigo-600" />
          Loading…
        </div>
      ) : (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onKeyDown={handleKeyDown}
          className="space-y-4 rounded-md border border-slate-200 bg-white p-5 print:hidden"
        >
          <Field label="Lorry no." error={err('lorryNo')}>
            <input
              data-seq="1"
              name="lorryNo"
              value={form.lorryNo}
              onChange={(e) => set('lorryNo', e.target.value.toUpperCase())}
              onBlur={() => touch('lorryNo')}
              placeholder="MH12AB1234"
              autoComplete="off"
              className={`${inputCls} font-mono uppercase`}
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

          <Field label="Weight on bill (MT)" error={err('billWtMt')}>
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
              className={`${inputCls} text-right font-mono`}
            />
          </Field>

          <Field label="Transporter">
            <select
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
              className={`${inputCls} font-mono`}
            />
          </Field>

          <Field label="Date" error={err('dispatchDate')}>
            <input
              data-seq="7"
              name="dispatchDate"
              type="date"
              max={todayIST()}
              value={form.dispatchDate}
              onChange={(e) => set('dispatchDate', e.target.value)}
              onBlur={() => touch('dispatchDate')}
              className={inputCls}
            />
          </Field>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => {
                setForm(emptyForm())
                setTouched({})
                setServerError(null)
                focusSeq(1)
              }}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              Clear
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </button>
          </div>
        </form>
      )}

      {saved && (
        <div className="hidden print:block">
          <div className="mx-auto max-w-sm border border-black p-4 text-sm text-black">
            <h2 className="mb-3 border-b border-black pb-2 text-center text-base font-bold">DISPATCH SLIP</h2>
            <dl className="space-y-1">
              {[
                ['Bill no.', saved.outward_bill_no],
                ['Date', saved.dispatch_date],
                ['Lorry no.', saved.lorry_no],
                ['Buyer', saved.parties?.name],
                ['Grade', saved.quality_grades?.name],
                ['Transporter', saved.transporter?.name || 'Own vehicle'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <dt>{k}</dt>
                  <dd className="font-semibold">{v || '—'}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-t border-black pt-2 text-base font-bold">
                <dt>Weight (MT)</dt>
                <dd>{Number(saved.bill_wt_mt).toFixed(3)}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </div>
  )
}

export default AddDispatch
