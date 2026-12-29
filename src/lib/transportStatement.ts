/** One transporter's payment statement as a PDF. The PDF font has no rupee sign, so the page says "All amounts in rupees". */
import { formatISTDate, formatISTDateTime } from './dateUtils'
import { basisText, count, plain2, tonnes } from './payables'
import type { TripLedger } from '../types/payables'

const sum = (ns: (number | null)[]) => ns.reduce<number>((a, n) => a + Math.round((n ?? 0) * 100), 0) / 100
const signed = (n: number) => (n < 0 ? `-${plain2(-n)}` : plain2(n))

export function statementLines(l: TripLedger) {
  const ours = l.trips.filter((t) => t.state === 'PENDING' || t.state === 'PART' || t.state === 'PAID')
  const missing = l.trips.filter((t) => t.state === 'NO_FREIGHT').length
  const others = l.trips.filter((t) => t.state === 'NOT_OURS').length
  const notes: string[] = []
  if (missing > 0) notes.push(`${count(missing, 'trip')} ${missing === 1 ? 'has' : 'have'} no freight entered and ${missing === 1 ? 'is' : 'are'} not included.`)
  if (others > 0) notes.push(`${count(others, 'trip')} paid by the supplier or customer ${others === 1 ? 'is' : 'are'} not included.`)
  return {
    trips: ours.map((t) => [
      formatISTDate(t.date), t.lorry_no ?? '-', t.party ?? '-', tonnes(t.mt), t.rate !== null && t.basis ? `${plain2(t.rate)} ${basisText(t.basis)}` : '-',
      plain2(t.freight ?? 0), plain2(sum([t.hamali, t.weighment])), plain2(t.advance ?? 0), plain2(t.paid ?? 0), plain2(t.open_balance ?? 0),
    ]),
    tripTotals: ['Total', '', '', tonnes(ours.reduce((a, t) => a + Math.round(t.mt * 1000), 0) / 1000), '', plain2(sum(ours.map((t) => t.freight))), plain2(sum(ours.flatMap((t) => [t.hamali, t.weighment]))),
      plain2(sum(ours.map((t) => t.advance))), plain2(sum(ours.map((t) => t.paid))), plain2(sum(ours.map((t) => t.open_balance)))],
    payments: l.payments.map((p) => [formatISTDate(p.date), p.kind === 'REVERSAL' ? 'Payment reversed' : p.reversed ? 'Payment (reversed later)' : 'Payment', p.payment_mode, p.utr ?? '-', signed(p.kind === 'REVERSAL' ? -p.amount : p.amount)]),
    opening: signed(l.opening ?? 0),
    closing: signed(l.closing ?? 0),
    notes,
  }
}

export async function downloadStatement(l: TripLedger): Promise<void> {
  if (!l.transporter) return
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const s = statementLines(l)
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const right = doc.internal.pageSize.getWidth() - 12
  const green: [number, number, number] = [6, 78, 59]
  const end = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY

  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(...green).text('Transporter Payment Statement', 12, 15)
  doc.setFontSize(11).setTextColor(15, 23, 42).text(l.transporter.name, 12, 22)
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(71, 85, 105)
  doc.text([l.transporter.city, l.transporter.phone, l.transporter.gstin && `GSTIN ${l.transporter.gstin}`].filter(Boolean).join('  |  '), 12, 26.5)
  doc.text(`${l.from ? `${formatISTDate(l.from)} to` : 'Up to'} ${formatISTDate(l.to)}`, right, 15, { align: 'right' })
  doc.text('All amounts in rupees', right, 19, { align: 'right' })
  doc.text(`Printed ${formatISTDateTime(new Date())}`, right, 23, { align: 'right' })

  const table = { margin: { left: 12, right: 12, bottom: 14 }, theme: 'grid' as const, styles: { fontSize: 7, cellPadding: 1.4 }, headStyles: { fillColor: green }, footStyles: { fillColor: [236, 253, 245] as [number, number, number], textColor: 20 }, showFoot: 'lastPage' as const }
  autoTable(doc, {
    ...table, startY: 31, head: [['Date', 'Lorry', 'Party', 'MT', 'Rate', 'Freight', 'Hamali +\nweighment', 'Advance', 'Paid', 'Balance']], body: s.trips, foot: [s.tripTotals],
    columnStyles: Object.fromEntries([0, 1, 3, 4, 5, 6, 7, 8, 9].map((i) => [i, { cellWidth: 'wrap' as const }])),
    didParseCell: (c) => { if (c.column.index >= 3) c.cell.styles.halign = 'right' }, // headings and totals too
  })
  if (s.payments.length > 0) {
    autoTable(doc, { ...table, startY: end() + 5, head: [['Date', 'Entry', 'Mode', 'UTR / Cheque No.', 'Amount']], body: s.payments, didParseCell: (c) => { if (c.column.index === 4) c.cell.styles.halign = 'right' } })
  }
  let y = end() + 7
  if (y > doc.internal.pageSize.getHeight() - 45) { doc.addPage(); y = 18 }
  doc.setFontSize(9).setTextColor(15, 23, 42)
  doc.text(`Balance brought forward: ${s.opening}`, right, y, { align: 'right' })
  doc.setFont('helvetica', 'bold').text(`${(l.closing ?? 0) < 0 ? 'Paid in advance' : 'Balance to pay'}: ${(l.closing ?? 0) < 0 ? s.closing.slice(1) : s.closing}`, right, y + 5, { align: 'right' })
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(71, 85, 105)
  s.notes.forEach((n, i) => doc.text(n, 12, y + i * 4))
  doc.text('Prepared by', 12, y + 26).text("Transporter's signature", right, y + 26, { align: 'right' })
  doc.save(`transporter_statement_${l.transporter.name.replace(/[^\w-]+/g, '_')}_${l.to}.pdf`)
}
