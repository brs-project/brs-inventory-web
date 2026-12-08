import { Link } from 'react-router-dom'
import { InwardWeighbridgeWorkflow } from '@components/inventory/inward/InwardWeighbridgeWorkflow'
import { PageHeader } from '@components/ui/PageHeader'

export function AddTransaction() {
  return (
    <div className="mx-auto max-w-xl pb-12">
      <PageHeader
        className="print:hidden"
        title="Add inward"
        actions={
          <Link to="/inventory/list" className="text-[13px] text-primary hover:underline">
            All inward entries
          </Link>
        }
      />
      <InwardWeighbridgeWorkflow />
    </div>
  )
}

export default AddTransaction
