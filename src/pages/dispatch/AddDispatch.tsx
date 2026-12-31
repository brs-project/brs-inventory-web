import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Printer, X } from 'lucide-react'
import { formatISTDate } from '@lib/dateUtils'
import { FormSection } from '@components/inventory/transaction-form/FormSection'
import { SlipSheet } from '@components/print/SlipSheet'
import { Field } from '@components/ui/Field'
import { PageHeader } from '@components/ui/PageHeader'
import supabase from '@/services/supabaseClient'
import { useInvalidatePartyAutofill, usePartyAutofill } from '@hooks/usePartyAutofill'
import { availableMt, overDispatchMessage } from '@lib/dispatchGuard'
import { fetchStockSummary } from '@/services/stockService'
import { fetchLorriesFromInward } from '@/services/inwardLorryService'
import { lorryKey, type InwardLorry } from '@lib/lorryFromInward'
import { FIELD_LABELS } from '@lib/fieldLabels'
import { NOT_AVAILABLE } from '@lib/payables'
import { errorText } from '@lib/errorText'
import { ErrorState } from '@components/ui/ErrorState'
import { LoadingState } from '@components/ui/LoadingState'
import { button, card, iconButton, input } from '@components/ui/styles'
import { cn } from '@lib/utils'
import { OWN_VEHICLE } from '@lib/transporterText'

interface FormDataState {
  dispatchDate: string
  lorryNo: string
  partyId: string
  qualityGradeId: string
  billWtMt: string
  transporterId: string
  outwardBillNo: string
  purchaseRef: string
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
  purchaseRef: '',
})


export function AddDispatch() {
  const [parties, setParties] = useState<any[]>([])
  const [grades, setGrades] = useState<any[]>([])
  const [transporters, setTransporters] = useState<Array<{ id: string; name: string; city: string | null }>>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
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
  // Kept fresh, because lorries come in and go out while this page stays open.
  const inwardLorries = useQuery({
    queryKey: ['lorries-from-inward'],
    queryFn: fetchLorriesFromInward,
    staleTime: 0,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
  const [picked, setPicked] = useState<InwardLorry | null>(null)

  const load = useCallback(async () => {
      setLoading(true)
      setLoadError(null)
      try {
        const [pRes, gRes, tRes] = await Promise.all([
          supabase.from('parties').select('id, code, name, types, city').eq('is_active', true),
          supabase.from('quality_grades').select('id, name').eq('is_active', true),
          supabase.from('transporters').select('id, name, city').eq('is_active', true).order('name'),
        ])
        const failed = pRes.error ?? gRes.error ?? tRes.error
        if (failed) throw failed
        setParties(pRes.data ?? [])
        setGrades(gRes.data ?? [])
        setTransporters(tRes.data ?? [])
        // Only an early answer: if stock cannot be read, the form still works and the database makes the check.
        const stock = await fetchStockSummary().catch(() => [])
        setStockKg(Object.fromEntries(stock.map((s) => [s.gradeId, s.closingMt * 1000])))
      } catch (e) {
        setLoadError(errorText(e, 'Check your connection and try again.'))
      } finally {
        setLoading(false)
      }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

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

  // The picked lorry stays listed until this form is saved or cleared.
  const lorryList = useMemo(() => {
    const list = inwardLorries.data ?? []
    return picked && !list.some((l) => l.id === picked.id) ? [picked, ...list] : list
  }, [inwardLorries.data, picked])
  const activeTransporter = (l: InwardLorry) => transporters.find((t) => t.id === l.transporterId)?.id ?? ''

  const set = (k: keyof FormDataState, v: string) => {
    touchedRef.current.add(k)
    setForm((f) => ({ ...f, [k]: v }))
    if (serverError) setServerError(null)
  }
  /** Copies the lorry number and transporter of an Inward entry. That entry itself is never changed. */
  const pickLorry = (id: string) => {
    const next = lorryList.find((l) => l.id === id) ?? null
    setServerError(null)
    if (next) {
      // Set even for an own vehicle, so the buyer's last transporter does not fill in over it.
      touchedRef.current.add('transporterId')
      setForm((f) => ({ ...f, lorryNo: next.lorryNo, transporterId: activeTransporter(next) }))
    } else if (picked) {
      touchedRef.current.delete('transporterId')
      setForm((f) => ({
        ...f,
        lorryNo: f.lorryNo === picked.lorryNo ? '' : f.lorryNo,
        transporterId: f.transporterId === activeTransporter(picked) ? '' : f.transporterId,
      }))
    }
    setPicked(next)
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
  const otherLorry = !!picked && !!form.lorryNo.trim() && lorryKey(form.lorryNo) !== lorryKey(picked.lorryNo)
  const transporterNote = !picked
    ? undefined
    : otherLorry
    ? 'This is not the lorry picked above. Check the transporter.'
    : picked.transporterId && !activeTransporter(picked) && !form.transporterId
    ? `${picked.transporterName ?? 'The saved transporter'} is not an active transporter. Pick the right one.`
    : undefined
  const err = (k: keyof FormDataState) => (touched[k] ? errors[k] : undefined)

  const focusSeq = (n: number) => formRef.current?.querySelector<HTMLElement>(`[data-seq="${n}"]`)?.focus()

  const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter') return
    const el = e.target as HTMLElement
    const seq = Number(el.getAttribute('data-seq') ?? -1) // the Inward picker is 0: optional, so typing starts at Date
    if (seq < 0) return
    e.preventDefault()
    const max = 8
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
      const first = (['dispatchDate', 'partyId', 'lorryNo', 'qualityGradeId', 'billWtMt'] as const).find((k) => errors[k])
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      return
    }
    const billNo = form.outwardBillNo.trim() || newBillNo()
    try {
      setSubmitting(true)
      const { data, error } = await supabase
        .from('dispatch_records')
        .insert({
          outward_bill_no: billNo,
          dispatch_date: form.dispatchDate || todayIST(),
          quality_grade_id: form.qualityGradeId,
          party_id: form.partyId,
          transporter_id: form.transporterId || null,
          lorry_no: form.lorryNo.toUpperCase().trim(),
          bill_wt_mt: wt,
          // Only what was typed. Blank is stored as empty text: the column does not take null.
          purchase_bill_no: form.purchaseRef.trim(),
          status: 'dispatched',
        })
        .select('*, parties!party_id(id, name, code, city), transporter:transporters!transporter_id(id, name), quality_grades(id, name)')
        .single()
      if (error) {
        setServerError(error.code === '23505' ? `Dispatch bill no. ${billNo} is already used. Type another number.` : overDispatchMessage(null, error.message) || 'Could not save. Try again.')
        return
      }
      invalidateAutofill()
      setPicked(null)
      void inwardLorries.refetch()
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
    <div className="space-y-4 pb-4">
      <PageHeader
        className="print:hidden"
        title="Add dispatch"
        subtitle="Record outward vehicle dispatch, buyer, grade, and bill weight."
        actions={
          <Link to="/inventory?tab=dispatch" className={button()}>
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
              className={button()}
            >
              <Printer className="h-4 w-4" />
              Print slip
            </button>
            <button type="button" onClick={() => setSaved(null)} aria-label="Dismiss" className={iconButton()}>
              <X className="h-4 w-4" />
            </button>
          </span>
        </div>
      )}

      {serverError && (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 print:hidden">{serverError}</p>
      )}

      {loading ? (
        <div className={cn(card, 'print:hidden')}>
          <LoadingState />
        </div>
      ) : loadError ? (
        <ErrorState title="Could not load the lists for this form" error={loadError} onRetry={() => void load()} />
      ) : (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onKeyDown={handleKeyDown}
          className={cn(card, 'space-y-4 p-4 print:hidden')}
        >
          <Field
            label="Lorry from Inward"
            htmlFor="dispatch-inward-lorry"
            help={
              inwardLorries.isError
                ? 'The Inward lorries could not be loaded. Type the number below.'
                : inwardLorries.isPending
                ? 'Loading…'
                : lorryList.length === 0
                ? 'No lorry waiting from today or yesterday. Type the number below.'
                : 'Optional. Fills in the lorry number and transporter. The Inward entry is not changed.'
            }
          >
            <select
              id="dispatch-inward-lorry"
              data-seq="0"
              name="inwardLorry"
              value={picked?.id ?? ''}
              disabled={lorryList.length === 0}
              onChange={(e) => pickLorry(e.target.value)}
              className={input(false, 'cursor-pointer tabular-nums disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600')}
            >
              <option value="">Pick a lorry that came in today or yesterday</option>
              {lorryList.map((l) => (
                <option key={l.id} value={l.id}>
                  {[l.lorryNo, formatISTDate(l.date), l.transporterId ? l.transporterName ?? NOT_AVAILABLE : OWN_VEHICLE].join(' · ')}
                </option>
              ))}
            </select>
          </Field>

          {/* 1. Consignment */}
          <FormSection variant="plain" title="Consignment">
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
              <Field
                label={FIELD_LABELS.date}
                labelRight={
                  formattedDate ? (
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
                      {formattedDate}
                    </span>
                  ) : null
                }
                htmlFor="dispatch-dispatchDate" error={err('dispatchDate')}
              >
                <input
                  data-seq="1"
                  id="dispatch-dispatchDate"
                  name="dispatchDate"
                  type="date"
                  max={todayIST()}
                  value={form.dispatchDate}
                  onChange={(e) => set('dispatchDate', e.target.value)}
                  onBlur={() => touch('dispatchDate')}
                  className={input(!!err('dispatchDate'), 'font-id tabular-nums')}
                />
              </Field>

              <Field label={FIELD_LABELS.buyer} htmlFor="dispatch-partyId" error={err('partyId')}>
                <select
                  data-seq="2"
                  id="dispatch-partyId"
                  name="partyId"
                  value={form.partyId}
                  onChange={(e) => set('partyId', e.target.value)}
                  onBlur={() => touch('partyId')}
                  className={input(!!err('partyId'), 'cursor-pointer')}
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

              <Field label={FIELD_LABELS.lorryNo} htmlFor="dispatch-lorryNo" error={err('lorryNo')}>
                <input
                  data-seq="3"
                  id="dispatch-lorryNo"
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
                  className={input(!!err('lorryNo'), 'font-id uppercase tracking-wide')}
                />
              </Field>

              <Field label={FIELD_LABELS.grade} htmlFor="dispatch-qualityGradeId" error={err('qualityGradeId')}>
                <select
                  data-seq="4"
                  id="dispatch-qualityGradeId"
                  name="qualityGradeId"
                  value={form.qualityGradeId}
                  onChange={(e) => set('qualityGradeId', e.target.value)}
                  onBlur={() => touch('qualityGradeId')}
                  className={input(!!err('qualityGradeId'), 'cursor-pointer')}
                >
                  <option value="">Pick a grade</option>
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </FormSection>

          {/* 2. Weights */}
          <FormSection variant="plain" title="Weights">
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
              <Field
                help={availMt != null ? `In stock for this grade: ${availMt.toLocaleString('en-IN', { maximumFractionDigits: 3 })} MT` : undefined}
                label={FIELD_LABELS.weightOnBill}
                labelRight={
                  weightKg > 0 ? (
                    <span className="font-mono text-xs text-slate-600 tabular-nums">
                      {weightKg.toLocaleString('en-IN')} kg
                    </span>
                  ) : null
                }
                htmlFor="dispatch-billWtMt" error={err('billWtMt')}
              >
                <input
                  data-seq="5"
                  id="dispatch-billWtMt"
                  name="billWtMt"
                  type="number"
                  inputMode="decimal"
                  step="0.001"
                  min="0"
                  value={form.billWtMt}
                  onChange={(e) => set('billWtMt', e.target.value)}
                  onBlur={() => touch('billWtMt')}
                  className={input(!!err('billWtMt'), 'text-right font-mono tabular-nums')}
                />
              </Field>
            </div>
          </FormSection>

          {/* 3. Bill and delivery */}
          <FormSection variant="plain" title="Bill and delivery">
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
              <Field label={FIELD_LABELS.transporter} htmlFor="dispatch-transporter" error={transporterNote}>
                <select
                  id="dispatch-transporter"
                  data-seq="6"
                  name="transporterId"
                  value={form.transporterId}
                  onChange={(e) => set('transporterId', e.target.value)}
                  className={input(false, 'cursor-pointer')}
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

              <Field label={FIELD_LABELS.dispatchBillNo} htmlFor="dispatch-bill-no">
                <input
                  data-seq="7"
                  id="dispatch-bill-no"
                  name="outwardBillNo"
                  value={form.outwardBillNo}
                  onChange={(e) => set('outwardBillNo', e.target.value)}
                  className={input(false, 'font-id tabular-nums')}
                />
              </Field>

              <Field label={FIELD_LABELS.purchaseRef} htmlFor="dispatch-purchase-ref" help="Optional.">
                <input
                  id="dispatch-purchase-ref"
                  data-seq="8"
                  name="purchaseRef"
                  maxLength={64}
                  value={form.purchaseRef}
                  onChange={(e) => set('purchaseRef', e.target.value)}
                  className={input(false, 'font-id tabular-nums')}
                />
              </Field>
            </div>
          </FormSection>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => {
                setForm(emptyForm())
                setPicked(null)
                touchedRef.current = new Set()
                setTouched({})
                lorryInteractedRef.current = false
                setServerError(null)
                focusSeq(1)
              }}
              className={button('outline', 'mr-auto')}
            >
              Clear
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={button('main', 'md:px-6')}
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
