/**
 * Field labels shared by Inward add, Dispatch add and Dispatch edit. Safe for every role to see.
 * Admin-only labels live in adminFieldLabels.ts and must not be added or re-exported here.
 */
import { BILL_TO_LABEL, BILL_TYPE_LABEL, CHALLAN_LABEL, TRANSPORTER_LABEL } from './inwardBillFields'

export const FIELD_LABELS = {
  lorryNo: 'Lorry no.',
  supplier: 'Supplier',
  buyer: 'Buyer',
  partyName: 'Party name',
  grade: 'Grade',
  quality: 'Quality',
  date: 'Date',
  status: 'Status',
  grossWeight: 'Gross weight (MT)',
  tareWeight: 'Tare weight (MT)',
  deduction: 'Deduction (kg)',
  weightOnBill: 'Weight on bill (MT)',
  billWeight: 'Bill wt (MT)',
  billType: BILL_TYPE_LABEL,
  billTo: BILL_TO_LABEL,
  godownBay: 'Godown bay',
  shipTo: 'Ship to',
  transporter: TRANSPORTER_LABEL,
  challanNo: CHALLAN_LABEL,
  /** dispatch_records.outward_bill_no */
  dispatchBillNo: 'Dispatch bill no.',
  /** dispatch_records.purchase_bill_no */
  purchaseRef: 'Purchase ref.',
  remarks: 'Remarks',
} as const
