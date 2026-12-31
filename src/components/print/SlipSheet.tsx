import type { ReactNode } from 'react'
import { cn } from '@lib/utils'

export interface SlipRow {
  label: string
  value: ReactNode
  /** IDs (lorry no., bill no.) print in Plex Mono */
  mono?: boolean
}

interface SlipSheetProps {
  title: string
  number?: string
  /** Shown between the title and the number, e.g. CANCELLED */
  mark?: string
  stamp?: string
  rows: SlipRow[]
  /** The line that matters most, ruled off at the bottom */
  total: { label: string; value: string; note?: string }
  signatures: string[]
  /** Small print under the total, e.g. why a figure is missing */
  note?: string
  id?: string
}

/** A5, black and white, no money. Used for inward and dispatch slips. */
export function SlipSheet({ title, number, mark, stamp, rows, total, signatures, note, id }: SlipSheetProps) {
  return (
    <div id={id} className="slip-sheet mx-auto w-full max-w-[148mm] bg-white p-[8mm] text-[11pt] leading-snug text-black">
      <div className="mb-2 text-center">
        <p className="text-[13pt] font-semibold">BRS Metals Enterprise</p>
        <p className="text-[10pt]">Jalna, Maharashtra</p>
      </div>
      <div className="flex items-baseline justify-between border-b-2 border-black pb-2">
        <h2 className="text-[14pt] font-semibold">{title}</h2>
        {mark && <span className="text-[14pt] font-semibold">{mark}</span>}
        {number && <span className="font-id text-[12pt] font-semibold">{number}</span>}
      </div>
      {stamp && <p className="mt-1 text-[10pt] tabular-nums">{stamp}</p>}

      <dl className="mt-3 divide-y divide-black/30 border-y border-black/30">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-6 py-1.5">
            <dt>{r.label}</dt>
            <dd className={cn('text-right font-semibold tabular-nums', r.mono && 'font-id')}>{r.value || '—'}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 flex items-baseline justify-between gap-6 border-y-2 border-black py-2">
        <span className="text-[12pt] font-semibold">{total.label}</span>
        <span className="text-right">
          <span className="block text-[16pt] font-semibold tabular-nums">{total.value}</span>
          {total.note && <span className="block text-[10pt] tabular-nums">{total.note}</span>}
        </span>
      </div>
      {note && <p className="mt-2 text-[9pt]">{note}</p>}

      <div className="mt-14 grid gap-6 text-center text-[10pt]" style={{ gridTemplateColumns: `repeat(${signatures.length}, 1fr)` }}>
        {signatures.map((s) => (
          <div key={s} className="border-t border-black pt-1">
            {s}
          </div>
        ))}
      </div>
    </div>
  )
}
