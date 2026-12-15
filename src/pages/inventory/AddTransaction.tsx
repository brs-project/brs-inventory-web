import { Link } from 'react-router-dom'
import { InwardWeighbridgeWorkflow } from '@components/inventory/inward/InwardWeighbridgeWorkflow'
import { PageHeader } from '@components/ui/PageHeader'

export function AddTransaction() {
  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-12">
      <PageHeader
        className="print:hidden"
        title="Add inward"
        subtitle="Record weighbridge inward tonnage, godown bay, and gate slip."
        actions={
          <Link to="/inventory/list" className="text-[13px] font-medium text-primary hover:underline">
            All inward entries
          </Link>
        }
      />
      <InwardWeighbridgeWorkflow />
    </div>
  )
}

export default AddTransaction
