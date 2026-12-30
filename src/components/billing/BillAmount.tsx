import { hasBeenPaid, type Balance } from '@lib/agreedRate'

const plain = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const small = 'text-[11px] font-normal text-slate-500'

/** What is still to be paid or received on one bill, with who owes it and the full amount below it. */
export function BillAmount({ balance }: { balance: Balance | null }) {
  if (!balance) return <>—</>
  return (
    <span className="inline-flex flex-col items-end">
      {/* Read first, shown below the amount. */}
      {balance.direction === 'RECEIVE' && <span className={`order-1 font-sans ${small}`}>Supplier owes you </span>}
      <span>{plain(balance.left)}</span>
      {hasBeenPaid(balance) && <span className={`order-2 ${small}`}>of {plain(balance.owed)}</span>}
    </span>
  )
}
