import { INITIAL_BILL_TYPE } from '@lib/inwardBillFields'
import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { Printer } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/services/supabaseClient'
import { createInventoryTransaction } from '@/services/inventoryService'
import { useParties, useQualities, useTransporters } from '@hooks/useMasterData'
import { useInventory } from '@hooks/useInventory'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney } from '@lib/permissions'
import { BILL_ROW_FAILED_MESSAGE, canEnterBillRate, inwardBillRatePayload } from '@lib/billRate'
import { toast } from 'sonner'
import { getISTTodayDateString, formatISTDate, formatISTTime } from '@lib/dateUtils'
import { usePartyRateLookup, useRateUnit } from '../../../hooks/usePartyRates'
import { useInvalidatePartyAutofill, usePartyAutofill } from '@hooks/usePartyAutofill'
import { computeAutofillPatch, lastTransporterByLorry, plateKey } from '@lib/partyAutofill'
import { InwardQuickForm } from './InwardQuickForm'
import { WeighbridgeSlipDocument } from './PrintableWeighbridgeSlip'
import type {
  InwardFormData,
  KnownVehicle,
  SavedWeighbridgeRecord,
} from './types'

/** Starting values of the fields a party's last entry may pre-fill. The transporter has its own rule below. */
const AUTOFILL_DEFAULTS: Partial<InwardFormData> = {
  qualityGradeId: '',
  billType: INITIAL_BILL_TYPE,
  billTo: 'Godown',
  targetYardLot: 'Main Yard',
}

export function InwardWeighbridgeWorkflow() {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const { parties } = useParties()
  const { qualities } = useQualities()
  const { transporters } = useTransporters()
  /** Master Hub transporter id for the picked name; null for own lorry or unknown names. */
  const transporterIdForName = (name?: string) =>
    transporters.find((t) => t.name.toLowerCase() === (name || '').trim().toLowerCase())?.id ?? null
  const { transactions, refetch: refetchTransactions } = useInventory()

  const todayIST = useMemo(() => getISTTodayDateString(), [])

  // Known vehicles cache (from transports & vehicles)
  const [knownVehicles, setKnownVehicles] = useState<KnownVehicle[]>([])

  useEffect(() => {
    async function loadKnownVehicles() {
      try {
        const [transportsRes, vehiclesRes] = await Promise.all([
          supabase.from('transports').select('vehicle_number, transporter_name, default_tare_weight_mt, driver_name, driver_phone').limit(100),
          supabase.from('vehicles').select('plate_number, last_known_tare_weight, transporter_name, driver_name, driver_phone').limit(100),
        ])

        const map = new Map<string, KnownVehicle>()

        if (transportsRes.data) {
          for (const t of transportsRes.data) {
            const plate = (t.vehicle_number || '').trim().toUpperCase()
            if (plate) {
              map.set(plate, {
                lorryNumber: plate,
                transporterName: t.transporter_name || undefined,
                registeredTareMt: t.default_tare_weight_mt ? Number(t.default_tare_weight_mt) : undefined,
                driverName: t.driver_name || undefined,
                driverPhone: t.driver_phone || undefined,
              })
            }
          }
        }

        if (vehiclesRes.data) {
          for (const v of vehiclesRes.data) {
            const plate = (v.plate_number || '').trim().toUpperCase()
            if (plate) {
              const existing = map.get(plate) || { lorryNumber: plate }
              if (v.last_known_tare_weight && !existing.registeredTareMt) {
                existing.registeredTareMt = Number(v.last_known_tare_weight) / 1000
              }
              if (v.transporter_name && !existing.transporterName) {
                existing.transporterName = v.transporter_name
              }
              map.set(plate, existing)
            }
          }
        }

        // Also add unique vehicles from recent inventory transactions
        if (transactions && transactions.length > 0) {
          for (const tx of transactions) {
            const lorry = (tx.lorry_number || tx.vehicle_in_id || '').trim().toUpperCase()
            if (lorry && !map.has(lorry)) {
              map.set(lorry, { lorryNumber: lorry })
            }
          }
        }

        setKnownVehicles(Array.from(map.values()))
      } catch (err) {
        console.error('Failed to load known vehicles:', err)
      }
    }

    loadKnownVehicles()
  }, [transactions])

  // Sequence Slip Number Generator: WB-{YYYYMMDD}-{SERIAL}
  const generateNextSlipNumber = useCallback(() => {
    const cleanDate = todayIST.replace(/-/g, '')
    const prefix = `WB-${cleanDate}-`

    let maxSerial = 1000
    if (transactions) {
      for (const t of transactions) {
        const bill = t.bill_number || ''
        if (bill.startsWith(prefix)) {
          const serialPart = bill.slice(prefix.length)
          const num = parseInt(serialPart, 10)
          if (!isNaN(num) && num > maxSerial) {
            maxSerial = num
          }
        }
      }
    }
    return `${prefix}${maxSerial + 1}`
  }, [todayIST, transactions])

  const emptyForm = (slipNumber: string): InwardFormData => ({
    transactionDate: todayIST,
    partyId: '',
    lorryNumber: '',
    transporterName: '',
    supplierChallanNo: '',
    qualityGradeId: '',
    targetYardLot: 'Main Yard',
    saudaRatePerMt: '',
    basicRatePerKg: '',
    billType: INITIAL_BILL_TYPE,
    billTo: 'Godown',
    billRate: '',
    shipToAddress: '',
    grossWeightMt: '',
    tareWeightMt: '',
    deductionValue: '',
    deductionUnit: 'kg',
    isCrossDock: false,
    outwardLorryNumber: '',
    outwardPartyId: '',
    outwardChallanNo: '',
    outwardTargetWeightMt: '',
    slipNumber,
  })

  const [formData, setFormData] = useState<InwardFormData>(() => emptyForm(generateNextSlipNumber()))
  const [savedRecord, setSavedRecord] = useState<SavedWeighbridgeRecord | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [tareFilledFromVisit, setTareFilledFromVisit] = useState(false)

  const isAdmin = (user?.role || '').toLowerCase() === 'admin'
  const showBasicRate = canSeeMoney(user?.role)
  const showAgreedRate = isAdmin
  const showBillRate = canEnterBillRate(user?.role)

  // Contract rate for this firm on this date. Strictly Admin-only: never queried or auto-filled for non-Admin roles.
  const { rate: contractRate, notFound: noContract } = usePartyRateLookup(
    showAgreedRate ? formData.partyId || undefined : undefined,
    formData.transactionDate,
    formData.qualityGradeId || null
  )
  const rateUnit = useRateUnit()
  const autoRate = useRef<number | ''>('')
  useEffect(() => {
    if (!showAgreedRate) return
    // The field holds ₹ per MT; the contract is in the unit set in Settings.
    const perMt: number | '' = contractRate
      ? Math.round(contractRate.actual_rate * (rateUnit === '₹/MT' ? 1 : 1000) * 100) / 100
      : ''
    setFormData((f) =>
      f.saudaRatePerMt === '' || f.saudaRatePerMt === autoRate.current ? { ...f, saudaRatePerMt: perMt } : f
    )
    autoRate.current = perMt
  }, [contractRate, rateUnit, showAgreedRate])

  // Calculations: Net = Gross - Tare - (Deduction kg / 1000), exact to 3 decimal places
  const grossNum =
    typeof formData.grossWeightMt === 'number' && Number.isFinite(formData.grossWeightMt)
      ? formData.grossWeightMt
      : 0
  const tareNum =
    typeof formData.tareWeightMt === 'number' && Number.isFinite(formData.tareWeightMt)
      ? formData.tareWeightMt
      : 0
  const deductionKg =
    typeof formData.deductionValue === 'number' && Number.isFinite(formData.deductionValue)
      ? Math.max(0, formData.deductionValue)
      : 0
  const deductionMt = Math.round((deductionKg / 1000) * 1000) / 1000

  const netWeightMt = useMemo(() => {
    if (grossNum <= 0 || tareNum <= 0 || tareNum >= grossNum) return 0
    return Math.max(0, Math.round((grossNum - tareNum - deductionKg / 1000) * 1000) / 1000)
  }, [grossNum, tareNum, deductionKg])

  const selectedParty = useMemo(() => parties.find((p) => p.id === formData.partyId), [parties, formData.partyId])
  const selectedQuality = useMemo(
    () => qualities.find((q) => q.id === formData.qualityGradeId),
    [qualities, formData.qualityGradeId]
  )

  // Fields the person has typed or picked: auto-fill never overwrites these.
  const touchedRef = useRef<Set<keyof InwardFormData>>(new Set())
  const autoRef = useRef<Partial<InwardFormData>>({})
  const invalidateAutofill = useInvalidatePartyAutofill()

  const updateField = <K extends keyof InwardFormData>(key: K, value: InwardFormData[K]) => {
    if (key === 'tareWeightMt') setTareFilledFromVisit(false)
    touchedRef.current.add(key)
    setFormData((prev) => ({ ...prev, [key]: value }))
  }

  // Pre-fill grade, godown and bill type from this supplier's last entry.
  const suggestion = usePartyAutofill('inward', formData.partyId || undefined)
  useEffect(() => {
    if (!suggestion) return
    const mapped: Partial<InwardFormData> = {}
    if (suggestion.qualityGradeId) mapped.qualityGradeId = suggestion.qualityGradeId
    if (suggestion.billType) mapped.billType = suggestion.billType
    if (suggestion.billTo) mapped.billTo = suggestion.billTo
    if (suggestion.targetYardLot) mapped.targetYardLot = suggestion.targetYardLot
    setFormData((prev) => {
      const patch = computeAutofillPatch(prev, mapped, touchedRef.current, autoRef.current, AUTOFILL_DEFAULTS)
      if (Object.keys(patch).length === 0) return prev
      autoRef.current = { ...autoRef.current, ...patch }
      return { ...prev, ...patch }
    })
  }, [suggestion])

  // A lorry seen before brings back its usual tare, unless already filled in.
  const matchedVehicle = useMemo(() => {
    const clean = plateKey(formData.lorryNumber)
    if (clean.length < 4) return null
    return knownVehicles.find((v) => plateKey(v.lorryNumber) === clean) || null
  }, [knownVehicles, formData.lorryNumber])

  const matchedLorry = matchedVehicle?.lorryNumber
  useEffect(() => {
    if (!matchedVehicle) return
    setFormData((prev) => {
      const next = { ...prev }
      let changed = false
      if (matchedVehicle.registeredTareMt && prev.tareWeightMt === '') {
        next.tareWeightMt = matchedVehicle.registeredTareMt
        changed = true
        setTareFilledFromVisit(true)
      }
      return changed ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchedLorry])

  // Transporter: the lorry's last one, then the one on its Master Hub record, then the supplier's last one.
  // It follows the lorry and supplier until the user picks or clears it; after that it is left alone.
  const lorryHistory = useMemo(() => lastTransporterByLorry(transactions), [transactions])
  const transporterNameOf = (id?: string) => (id ? transporters.find((t) => t.id === id)?.name : undefined)
  const autoTransporter =
    transporterNameOf(lorryHistory.get(plateKey(formData.lorryNumber))) ||
    matchedVehicle?.transporterName ||
    transporterNameOf(suggestion?.transporterId) ||
    ''
  useEffect(() => {
    if (touchedRef.current.has('transporterName')) return
    setFormData((prev) => (prev.transporterName === autoTransporter ? prev : { ...prev, transporterName: autoTransporter }))
  }, [autoTransporter])

  const nextSlipAfter = (slip: string) => {
    const m = slip.match(/^(.*-)(\d+)$/)
    return m ? `${m[1]}${parseInt(m[2], 10) + 1}` : generateNextSlipNumber()
  }

  const resetAutofillState = () => {
    touchedRef.current = new Set()
    autoRef.current = {}
  }

  const handleClear = () => {
    resetAutofillState()
    setFormData(emptyForm(formData.slipNumber))
    setTareFilledFromVisit(false)
    setSubmitError(null)
  }

  const handleSave = async (printAfter = false): Promise<boolean> => {
    setSubmitError(null)
    setIsSubmitting(true)
    try {
      const createdTxn = await createInventoryTransaction({
        transaction_date: formData.transactionDate,
        transporter_id: transporterIdForName(formData.transporterName),
        invoice_no: formData.slipNumber,
        party_id: formData.partyId,
        quality_grade_id: formData.qualityGradeId,
        lorry_number: formData.lorryNumber.trim().toUpperCase(),
        weight_mt: netWeightMt,
        transaction_type: 'INWARD',
        status: 'Completed',
        // Agreed rate is strictly Admin-only: never sent from non-Admin sessions.
        saudaRatePerMt: showAgreedRate ? formData.saudaRatePerMt : '',
        bill_type: formData.billType ?? undefined, // not set stays NULL: never guessed
        bill_to: formData.billTo,
        // Bill rate (per kg) is billing-tier only: null for every other role, so nothing is sent.
        bill_rate: inwardBillRatePayload(user?.role, formData.billRate, rateUnit),
        bill_to_target: (formData.billTo === 'Ship to' ? formData.shipToAddress.trim() : formData.targetYardLot) || undefined,
        // Basic rate is money: never sent from an operator/viewer session.
        basic_rate_per_kg: showBasicRate && formData.basicRatePerKg !== '' && formData.basicRatePerKg != null ? Number(formData.basicRatePerKg) : null,
      })
      const notices: string[] = []
      if (createdTxn.billFieldsSkipped) {
        notices.push('Saved, but some bill details (bill type, bill to or basic rate) were not stored. Check that both database migrations have been run.')
      }
      if (createdTxn.billRowFailed) {
        notices.push(BILL_ROW_FAILED_MESSAGE)
        toast.warning(BILL_ROW_FAILED_MESSAGE, { duration: 12000 })
      }
      if (notices.length) setSubmitError(notices.join(' '))

      // Remember this lorry's tare for next time (not critical if it fails)
      try {
        const cleanLorry = formData.lorryNumber.trim().toUpperCase()
        await supabase
          .from('transports')
          .update({ default_tare_weight_mt: tareNum, updated_at: new Date().toISOString() })
          .ilike('vehicle_number', cleanLorry)
        await supabase
          .from('vehicles')
          .update({
            last_known_tare_weight: Math.round(tareNum * 1000),
            tare_captured_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .ilike('plate_number', cleanLorry)
      } catch (err) {
        console.warn('Non-critical vehicle tare update warning:', err)
      }

      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] })
      queryClient.invalidateQueries({ queryKey: ['stocks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-metrics-live'] })

      setSavedRecord({
        transactionId: createdTxn.id,
        slipNumber: formData.slipNumber,
        transactionDate: formData.transactionDate,
        inwardTime: formatISTTime(new Date()),
        partyName: selectedParty?.name || selectedParty?.party_name || 'Supplier',
        partyCode: selectedParty?.code || selectedParty?.party_code,
        partyCity: selectedParty?.city,
        qualityName: selectedQuality?.name || selectedQuality?.quality_name || 'Grade',
        qualityCode: selectedQuality?.hsn_code || selectedQuality?.quality_code,
        targetYardLot: formData.targetYardLot,
        billType: formData.billType,
        billTo: formData.billTo,
        shipToAddress: formData.billTo === 'Ship to' ? formData.shipToAddress.trim() || undefined : undefined,
        lorryNumber: formData.lorryNumber.trim().toUpperCase(),
        transporterName: formData.transporterName || undefined,
        supplierChallanNo: formData.supplierChallanNo || undefined,
        grossWeightMt: grossNum,
        tareWeightMt: tareNum,
        deductionMt,
        netWeightMt,
        netWeightKg: Math.round(netWeightMt * 1000),
      })

      if (printAfter) setTimeout(() => window.print(), 200)

      // Ready for the next truck straight away
      invalidateAutofill()
      void refetchTransactions() // so this trip counts as the lorry's last one
      resetAutofillState()
      setFormData(emptyForm(nextSlipAfter(formData.slipNumber)))
      setTareFilledFromVisit(false)
      setTimeout(() => document.querySelector<HTMLElement>('[data-seq="1"]')?.focus(), 50)
      return true
    } catch (err: any) {
      console.error('Error saving inward transaction:', err)
      setSubmitError(err?.message ? `Could not save. ${err.message}` : 'Could not save. Try again.')
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      {savedRecord && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white shadow-xs px-4 py-2.5 print:hidden"
        >
          <p className="flex items-center gap-2 text-[13px] text-slate-800">
            <span className="h-1.5 w-1.5 rounded-full bg-success-600" />
            Saved. Slip ready.{' '}
            <span className="font-id text-slate-600 tabular-nums">
              {savedRecord.lorryNumber} · {formatISTDate(savedRecord.transactionDate)} · {savedRecord.netWeightMt.toFixed(3)} MT
            </span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-white hover:bg-primary-700"
            >
              <Printer className="h-4 w-4" />
              Print slip
            </button>
            <button
              type="button"
              onClick={() => {
                setSavedRecord(null)
                setTimeout(() => document.querySelector<HTMLElement>('[data-seq="1"]')?.focus(), 30)
              }}
              className="h-8 rounded-md border border-slate-300 px-3 text-[13px] text-slate-700 hover:bg-slate-50"
            >
              Add another
            </button>
          </div>
        </div>
      )}

      <div className="print:hidden">
        <InwardQuickForm
          values={formData}
          onChange={updateField}
          netWeightMt={netWeightMt}
          showRate={showBasicRate}
          showAgreedRate={showAgreedRate}
          showBillRate={showBillRate}
          rateUnit={rateUnit}
          rateHint={showAgreedRate && noContract ? 'No rate contract found for this date. Enter the rate by hand.' : undefined}
          isSubmitting={isSubmitting}
          submitError={submitError}
          tareFilledFromVisit={tareFilledFromVisit}
          onSave={handleSave}
          onClear={handleClear}
        />
      </div>

      {/* Only the slip prints */}
      {savedRecord && (
        <div className="hidden print:block">
          <WeighbridgeSlipDocument record={savedRecord} />
        </div>
      )}
    </div>
  )
}
