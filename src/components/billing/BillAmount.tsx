import { hasBeenPaid, type Balance } from '@lib/agreedRate'

const plain = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** What is still to be paid or received on one bill, with the full amount below it once something was paid. */
export function BillAmount({ balance }: { balance: Balance | null }) {
  if (!balance) return <>—</>
  return (
    <>
      <span>{balance.direction === 'RECEIVE' && 'Supplier owes you '}{plain(balance.left)}</span>
      {hasBeenPaid(balance) && <span className="block text-[11px] font-normal text-slate-500">of {plain(balance.owed)}</span>}
    </>
  )
}
