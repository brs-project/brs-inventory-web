import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@components/ui/PageHeader'
import { useBill } from '@hooks/useBill'
import { useAuth } from '@hooks/useAuth'
import { BillEntryForm } from '@components/billing/BillEntryForm'
import { BillSuccessCard } from '@components/billing/BillSuccessCard'
import type { BillEntry } from '@types'

export function AddBillEntry() {
  const { user } = useAuth()
  const { createBillEntry, isSaving } = useBill()
  const [savedEntry, setSavedEntry] = useState<BillEntry | null>(null)
  const [formKey, setFormKey] = useState<number>(1)

  const handleCreateBill = async (
    data: Parameters<typeof createBillEntry>[0]
  ) => {
    try {
      const created = await createBillEntry(data)
      setSavedEntry(created)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err: unknown) {
      console.error('Submission failed in AddBillEntry:', err)
    }
  }

  const handleAddAnother = () => {
    setSavedEntry(null)
    setFormKey((k) => k + 1)
  }

  return (
    <div className="space-y-4 select-none ">
      <PageHeader
        title="Add bill entry"
        subtitle="Work out what to pay or recover for one load."
        actions={
          <Link
            to="/billing/list"
            className="inline-flex h-[38px] items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            All bills
          </Link>
        }
      />

      {/* ─────────────────────────────────────────────────────────────
          SECTION 2 & 7: FORM OR SUCCESS STATE
          ───────────────────────────────────────────────────────────── */}
      {savedEntry ? (
        <BillSuccessCard
          entry={savedEntry}
          onAddAnother={handleAddAnother}
        />
      ) : (
        <BillEntryForm
          key={formKey}
          onSubmit={handleCreateBill}
          onCancel={() => window.history.back()}
          isSubmitting={isSaving}
          isAdmin={user?.role === 'admin'}
        />
      )}
    </div>
  )
}

export default AddBillEntry
