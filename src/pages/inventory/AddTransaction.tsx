import { Link } from 'react-router-dom'
import { InwardWeighbridgeWorkflow } from '@components/inventory/inward/InwardWeighbridgeWorkflow'
import { PageHeader } from '@components/ui/PageHeader'
import { button } from '@components/ui/styles'

export function AddTransaction() {
  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        className="print:hidden"
        title="Add inward"
        subtitle="Record weighbridge inward tonnage, godown bay, and gate slip."
        actions={
          <Link to="/inventory/list" className={button()}>
            All inward entries
          </Link>
        }
      />
      <InwardWeighbridgeWorkflow />
    </div>
  )
}

export default AddTransaction
