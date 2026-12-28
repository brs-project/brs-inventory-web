import { databaseError } from '@lib/databaseError';
import supabase from './supabaseClient';
import { useAuthStore } from '../store/authStore';
import { SETTLE_NEEDS_RATE, settleProblem, toRateOrNull, SETTLE_NEEDS_INVOICE_RATE, invoiceProblem, toInvoiceRateOrNull } from '../lib/agreedRate';
import type { BillEntry, Party } from '../types';
import { BillSavedError } from '../lib/billSavedError';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface BillSettlementRow {
  id: string;
  dispatch_id: string | null;
  party_id: string;
  quality_grade_id?: string | null;
  lorry_no?: string | null;
  bill_date: string;
  quantity_mt: number;
  quantity_kg: number | null;
  /** Absent when row comes from get_bill_settlements_billing (billing tier). */
  actual_rate?: number | null;
  bill_rate: number | null;
  rate_diff?: number | null;
  rtgs_amount?: number | null;
  billing_type?: string | null;
  payment_status: string | null;
  payment_mode: string | null;
  bank_utr: string | null;
  notes: string | null;
  settled_at: string | null;
  settled_by: string | null;
  created_at: string | null;
  amount_paid?: number | null;
  payment_reference?: string | null;
  parties?: {
    id: string;
    name: string;
    code: string;
    gstin?: string | null;
    city?: string | null;
  } | null;
  dispatch_records?: {
    id: string;
    outward_bill_no: string;
    lorry_no: string;
    quality_grade_id?: string;
  } | null;
  quality_grades?: {
    id: string;
    name: string;
  } | null;
}

/** Shape returned by the get_bill_settlements_billing RPC (flat, no rate columns). */
interface RpcBillingRow {
  id: string;
  dispatch_id: string | null;
  party_id: string;
  bill_date: string;
  quantity_mt: number;
  quantity_kg: number | null;
  bill_rate: number | null;
  payment_status: string | null;
  bank_utr: string | null;
  payment_mode: string | null;
  notes: string | null;
  settled_at: string | null;
  settled_by: string | null;
  created_at: string | null;
  quality_grade_id: string | null;
  lorry_no: string | null;
  amount_paid: number | null;
  payment_reference: string | null;
  party_code: string | null;
  party_name: string | null;
  party_gstin: string | null;
  party_city: string | null;
  quality_name: string | null;
  outward_bill_no: string | null;
  dispatch_lorry_no: string | null;
  dispatch_quality_grade_id: string | null;
}

const isAdminSession = () => (useAuthStore.getState().user?.role || '').toLowerCase() === 'admin';

/** RPC call that keeps `this` (the client), unlike pulling supabase.rpc out as a bare function. */
const callRpc = (fn: string, args: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supabase as any).rpc(fn, args) as Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

const BILL_RELATIONS =
  'parties(id, name, code, gstin, city), dispatch_records(id, outward_bill_no, lorry_no, quality_grade_id), quality_grades(id, name)';
/** What a non-admin write may read back. No actual_rate, rate_diff, rtgs_amount or billing_type. */
export const RATE_FREE_COLUMNS =
  'id, dispatch_id, party_id, bill_date, quantity_mt, quantity_kg, bill_rate, payment_status, payment_mode, bank_utr, notes, settled_at, settled_by, created_at, quality_grade_id, lorry_no, amount_paid, payment_reference';
const rowSelect = (admin: boolean): string => (admin ? `*, ${BILL_RELATIONS}` : `${RATE_FREE_COLUMNS}, ${BILL_RELATIONS}`);

/**
 * Admin only. Reads bills WITH the agreed rate through get_bill_settlements_admin(), because the table itself no longer
 * lets anyone select actual_rate, rate_diff, rtgs_amount or billing_type once 20261222 is applied.
 * Until it is applied the function does not exist, so this falls back to the table (and stops needing to after).
 */
export async function fetchAdminBills(select: string, opts: { id?: string; orderBy?: string } = {}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  const run = (q: any) => {
    let r = q;
    if (opts.id) r = r.eq('id', opts.id);
    if (opts.orderBy) r = r.order(opts.orderBy, { ascending: false });
    return r;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let res: { data: any; error: { code?: string; message: string } | null } = await run(sb.rpc('get_bill_settlements_admin').select(select));
  if (res.error && (res.error.code === 'PGRST202' || /could not find the function/i.test(res.error.message))) {
    res = await run(sb.from('bill_settlements').select(select));
  }
  return res;
}

/** One bill, read back with the columns this session may see. */
async function fetchBillRow(id: string, admin: boolean): Promise<BillEntry> {
  if (admin) {
    const { data, error } = await fetchAdminBills(rowSelect(true), { id });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Bill not found');
    return mapRowToBillEntry(row as BillSettlementRow, true);
  }
  const { data, error } = await supabase.from('bill_settlements').select(rowSelect(false)).eq('id', id).single();
  if (error) throw error;
  return mapRowToBillEntry(data as unknown as BillSettlementRow, false);
}

/**
 * Admin only. Which contract the database linked to a bill, or null. Anyone else gets nothing
 * (the table is Admin-only), so this is also safe to call by mistake.
 */
export async function fetchLinkedContractId(billId: string): Promise<string | null> {
  if (!isAdminSession()) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase as any).from('inward_rate_links').select('contract_id').eq('bill_settlement_id', billId).maybeSingle();
  return (data?.contract_id as string | null | undefined) ?? null;
}

export interface CreateBillSettlementInput {
  dispatch_id?: string | null;
  dispatchId?: string | null;
  party_id?: string;
  partyId?: string;
  party_code?: string;
  quality_grade_id?: string;
  quality_id?: string;
  qualityGradeId?: string;
  bill_date?: string;
  billDate?: string;
  bill_number?: string;
  quantity_mt?: number;
  quantityMt?: number;
  actual_rate?: number | null;
  actualRate?: number | null;
  bill_rate?: number | null;
  billRate?: number;
  lorry_no?: string;
  lorry_number?: string;
  lorryNo?: string;
  payment_status?: string;
  paymentStatus?: string;
  bank_utr?: string | null;
  bankUtr?: string | null;
  rtgs_reference?: string | null;
  payment_mode?: string | null;
  paymentMode?: string | null;
  notes?: string | null;
  remarks?: string | null;
}

/**
 * `rateVisible`: whether this session may see the agreed rate. Only then does an empty rate mean "not rated";
 * for everyone else it is hidden, and nothing may suggest that it is missing.
 */
export function mapRowToBillEntry(row: BillSettlementRow, rateVisible: boolean = isAdminSession()): BillEntry {
  const party: Party | undefined = row.parties
    ? {
        id: row.parties.id,
        party_code: row.parties.code,
        party_name: row.parties.name,
        gst_number: row.parties.gstin || undefined,
        city: row.parties.city || undefined,
        is_active: true,
        created_at: row.created_at || '',
      }
    : undefined;

  // actual_rate is absent when the row comes from the billing-safe RPC; treat it
  // as null rather than 0 so derived values don't silently compute nonsense.
  const actualRate = toRateOrNull(row.actual_rate);
  const billRate = toInvoiceRateOrNull(row.bill_rate);
  const quantityMt = Number(row.quantity_mt) || 0;
  const quantityKg = Number(row.quantity_kg ?? quantityMt * 1000);
  const rateDiff =
    actualRate == null || billRate == null ? null
    : row.rate_diff != null ? Number(row.rate_diff)
    : actualRate - billRate;
  const rtgsAmount =
    rateDiff == null ? 0
    : row.rtgs_amount != null ? Number(row.rtgs_amount)
    : Math.round(rateDiff * quantityKg);

  const billingType: BillEntry['billing_type'] =
    actualRate == null || billRate == null ? (rateVisible ? 'unrated' : 'exact')
    : actualRate > billRate ? 'under'
    : actualRate < billRate ? 'over'
    : 'exact';

  const statusRaw = (row.payment_status || 'pending').toLowerCase();
  const paymentStatus: 'pending' | 'paid' | 'partial' | 'na' =
    statusRaw === 'paid' ? 'paid' : statusRaw === 'partial' ? 'partial' : statusRaw === 'na' ? 'na' : 'pending';

  return {
    id: row.id,
    bill_date: row.bill_date,
    bill_number: row.dispatch_records?.outward_bill_no || `BILL-${row.id.substring(0, 8).toUpperCase()}`,
    party_id: row.party_id,
    party_code: row.parties?.code || '',
    quality_id: row.quality_grade_id || row.dispatch_records?.quality_grade_id || '',
    quality_grade_id: row.quality_grade_id || row.dispatch_records?.quality_grade_id || undefined,
    lorry_number: row.lorry_no || row.dispatch_records?.lorry_no || '',
    lorry_no: row.lorry_no || row.dispatch_records?.lorry_no || undefined,
    quantity_mt: quantityMt,
    quantity_kg: quantityKg,
    bill_rate: billRate,
    actual_rate: actualRate,
    rate_difference: rateDiff,
    rtgs_amount: rtgsAmount,
    billing_type: billingType,
    payment_status: paymentStatus,
    rtgs_reference: row.bank_utr || undefined,
    created_by: 'System',
    remarks: row.notes || undefined,
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.settled_at || row.created_at || new Date().toISOString(),
    parties: party,
    qualities: row.quality_grades
      ? { quality_name: row.quality_grades.name } as any
      : undefined,
  };
}

/** Fetch live bill settlements via the billing-safe RPC.
 *  actual_rate, rate_diff, rtgs_amount and billing_type are intentionally
 *  absent from the response so they never reach billing-tier callers. */
export async function fetchBillSettlements(): Promise<BillEntry[]> {
  if (isAdminSession()) {
    // Admin sees the agreed rate, difference and RTGS amount, so it reads the table itself.
    const { data: adminData, error: adminErr } = await fetchAdminBills(rowSelect(true), { orderBy: 'created_at' });
    if (adminErr) {
      console.error('Error fetching bill settlements:', adminErr);
      throw adminErr;
    }
    return ((adminData as unknown as BillSettlementRow[]) || []).map((r) => mapRowToBillEntry(r, true));
  }

  const { data, error } = await callRpc('get_bill_settlements_billing', {});

  if (error) {
    console.error('Error fetching bill settlements:', error);
    throw error;
  }

  return ((data as unknown as RpcBillingRow[]) || []).map((row) =>
    mapRowToBillEntry({
      id: row.id,
      dispatch_id: row.dispatch_id,
      party_id: row.party_id,
      bill_date: row.bill_date,
      quantity_mt: row.quantity_mt,
      quantity_kg: row.quantity_kg,
      actual_rate: null,
      bill_rate: row.bill_rate,
      rate_diff: null,
      rtgs_amount: null,
      billing_type: null,
      payment_status: row.payment_status,
      payment_mode: row.payment_mode,
      bank_utr: row.bank_utr,
      notes: row.notes,
      settled_at: row.settled_at,
      settled_by: row.settled_by,
      created_at: row.created_at,
      quality_grade_id: row.quality_grade_id,
      lorry_no: row.lorry_no,
      amount_paid: row.amount_paid,
      payment_reference: row.payment_reference,
      parties: row.party_name
        ? { id: row.party_id, name: row.party_name, code: row.party_code ?? '', gstin: row.party_gstin, city: row.party_city }
        : null,
      quality_grades: row.quality_name && row.quality_grade_id
        ? { id: row.quality_grade_id, name: row.quality_name }
        : null,
      dispatch_records: row.outward_bill_no && row.dispatch_id
        ? { id: row.dispatch_id, outward_bill_no: row.outward_bill_no, lorry_no: row.dispatch_lorry_no ?? '', quality_grade_id: row.dispatch_quality_grade_id ?? undefined }
        : null,
    }, false)
  );
}

/**
 * What a bill that is marked paid has paid: the whole amount, quantity (MT) x 1,000 x the rate
 * difference. Before this, "paid" was saved with no amount, so reports showed Paid with 0 paid.
 */
function paidInFull(quantityMt: number, actualRate: number, billRate: number) {
  const amount = Math.abs(Math.round(quantityMt * 1000 * (actualRate - billRate) * 100) / 100);
  return { amount_paid: amount, settled_at: new Date().toISOString() };
}

/** Insert a live bill settlement into Supabase */
export async function createBillSettlement(formData: CreateBillSettlementInput): Promise<BillEntry> {
  let party_id = (formData.partyId || formData.party_id || '').trim();
  let quality_grade_id = (formData.quality_grade_id || formData.quality_id || formData.qualityGradeId || '').trim();
  const bill_date = formData.billDate || formData.bill_date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const quantity_mt = Number(formData.quantityMt ?? formData.quantity_mt ?? 0);
  const actual_rate = toRateOrNull(formData.actualRate ?? formData.actual_rate);
  const typedInvoiceRate = toRateOrNull(formData.billRate ?? formData.bill_rate);
  const bill_rate = toInvoiceRateOrNull(typedInvoiceRate);
  const lorry_no = (formData.lorry_no || formData.lorry_number || formData.lorryNo || '').toUpperCase().trim();
  const payment_status = formData.paymentStatus || formData.payment_status || 'pending';
  const bank_utr = formData.bankUtr || formData.bank_utr || formData.rtgs_reference || null;
  const payment_mode = formData.paymentMode || formData.payment_mode || 'RTGS';
  const notes = formData.notes || formData.remarks || null;

  if (!party_id) throw new Error('Party is required');
  if (!quality_grade_id) throw new Error('Quality Grade is required');
  if (isNaN(quantity_mt) || quantity_mt <= 0) throw new Error('Quantity (MT) must be greater than 0');
  if (actual_rate !== null && actual_rate < 0) throw new Error('Actual rate cannot be negative');
  if (typedInvoiceRate !== null && typedInvoiceRate < 0) throw new Error('Bill rate cannot be negative');
  if (!lorry_no) throw new Error('Lorry number is required');

  // Verify party_id UUID format; fallback to lookup by code or name if needed
  if (!UUID_REGEX.test(party_id)) {
    const { data: pMatch } = await supabase
      .from('parties')
      .select('id')
      .or(`code.eq.${party_id},name.eq.${party_id}`)
      .limit(1)
      .maybeSingle();

    if (pMatch?.id && UUID_REGEX.test(pMatch.id)) {
      party_id = pMatch.id;
    } else {
      throw new Error(`Invalid Party ID format: '${party_id}'. Must be a valid UUID.`);
    }
  }

  // Verify quality_grade_id UUID format; fallback to lookup by name if needed
  if (!UUID_REGEX.test(quality_grade_id)) {
    const { data: qMatch } = await supabase
      .from('quality_grades')
      .select('id')
      .eq('name', quality_grade_id)
      .limit(1)
      .maybeSingle();

    if (qMatch?.id && UUID_REGEX.test(qMatch.id)) {
      quality_grade_id = qMatch.id;
    } else {
      throw new Error(`Invalid Quality Grade ID format: '${quality_grade_id}'. Must be a valid UUID.`);
    }
  }

  // Admin may state the agreed rate. Everyone else never sends it: the database links the contract rate itself,
  // and a paid bill is settled by settle_bill() so the amount is worked out where the agreed rate is visible.
  const admin = isAdminSession();
  const rateProblem = invoiceProblem(bill_rate, payment_status) ?? (admin ? settleProblem(actual_rate, payment_status) : null);
  if (rateProblem) throw new Error(rateProblem);
  const insertStatus = admin ? payment_status : (payment_status === 'paid' ? 'pending' : payment_status);

  // Build requested insert payload
  const insertPayload: Record<string, any> = {
    party_id,
    quality_grade_id,
    bill_date,
    quantity_mt,
    lorry_no,
    payment_status: insertStatus,
  };
  // Left out when there is none, so the database keeps it empty.
  if (bill_rate !== null) insertPayload.bill_rate = bill_rate;
  if (admin && actual_rate !== null) insertPayload.actual_rate = actual_rate;
  if (bank_utr) insertPayload.bank_utr = bank_utr;
  if (payment_mode) insertPayload.payment_mode = payment_mode;
  if (notes) insertPayload.notes = notes;
  if (admin && actual_rate !== null && bill_rate !== null && payment_status === 'paid') Object.assign(insertPayload, paidInFull(quantity_mt, actual_rate, bill_rate));

  let resultData: any = null;

  // Primary execution: Direct insert into bill_settlements
  const { data, error } = await supabase
    .from('bill_settlements')
    .insert(insertPayload as any)
    .select('id')
    .single();

  if (error) {
    // If the live database schema cache reports missing quality_grade_id or lorry_no columns on bill_settlements (PGRST204),
    // gracefully route lorry_no & quality_grade_id to dispatch_records as per BRS architecture:
    if (error.code === 'PGRST204' && (error.message.includes('lorry_no') || error.message.includes('quality_grade_id'))) {
      console.warn('Columns quality_grade_id/lorry_no not directly on bill_settlements; linking via dispatch_records...');

      const outward_bill_no = formData.bill_number?.trim() || `OB-${Date.now().toString().slice(-6)}`;
      const { data: dispData, error: dispErr } = await supabase
        .from('dispatch_records')
        .insert({
          outward_bill_no,
          dispatch_date: bill_date,
          quality_grade_id,
          party_id,
          lorry_no,
          bill_wt_mt: quantity_mt,
          purchase_bill_no: formData.bill_number?.trim() || '',
          status: 'dispatched',
        })
        .select()
        .single();

      if (dispErr) {
        console.error('Error creating linked dispatch record:', dispErr);
      }

      const fallbackPayload: Record<string, any> = {
        party_id,
        bill_date,
        quantity_mt,
        payment_status: insertStatus,
        dispatch_id: dispData ? dispData.id : null,
        notes: notes ? `${notes} (Lorry: ${lorry_no})` : `Lorry: ${lorry_no}`,
      };
      if (bill_rate !== null) fallbackPayload.bill_rate = bill_rate;
      if (admin && actual_rate !== null) fallbackPayload.actual_rate = actual_rate;
      if (bank_utr) fallbackPayload.bank_utr = bank_utr;
      if (payment_mode) fallbackPayload.payment_mode = payment_mode;
      if (admin && actual_rate !== null && bill_rate !== null && payment_status === 'paid') Object.assign(fallbackPayload, paidInFull(quantity_mt, actual_rate, bill_rate));

      const { data: fbData, error: fbErr } = await supabase
        .from('bill_settlements')
        .insert(fallbackPayload as any)
        .select('id')
        .single();

      if (fbErr) {
        console.error('Error inserting fallback bill settlement:', fbErr);
        throw fbErr;
      }
      resultData = fbData;
    } else {
      console.error('Error inserting bill settlement:', error);
      throw error;
    }
  } else {
    resultData = data;
  }

  // The bill exists from here on. A failure below must say so: a plain error reads as "not saved" and invites a duplicate.
  const settling = !admin && payment_status === 'paid';
  try {
    return settling ? await settleBillPayment(resultData.id, bank_utr || '') : await fetchBillRow(resultData.id, admin);
  } catch (err: unknown) {
    // Read it (again) for its real status: settling may have worked even though its reply was lost.
    const saved = await fetchBillRow(resultData.id, admin).catch(() => null);
    if (saved && (!settling || saved.payment_status === 'paid')) return saved;
    const reason = (err as { message?: string } | null)?.message || 'The connection failed.';
    throw new BillSavedError(resultData.id, saved?.payment_status ?? null, reason);
  }
}

/** Update bill settlement */
export async function updateBillSettlement(
  id: string,
  formData: Partial<CreateBillSettlementInput>
): Promise<BillEntry> {
  const updateData: Record<string, any> = {};
  const admin = isAdminSession();

  if (formData.dispatchId !== undefined || formData.dispatch_id !== undefined) {
    updateData.dispatch_id = formData.dispatchId ?? formData.dispatch_id;
  }
  if (formData.partyId || formData.party_id) {
    updateData.party_id = formData.partyId || formData.party_id;
  }
  if (formData.billDate || formData.bill_date) {
    updateData.bill_date = formData.billDate || formData.bill_date;
  }
  if (formData.quantityMt !== undefined || formData.quantity_mt !== undefined) {
    updateData.quantity_mt = Number(formData.quantityMt ?? formData.quantity_mt);
  }
  // An empty rate is left out, so editing an unrated bill can never store 0 for it.
  const enteredRate = toRateOrNull(formData.actualRate ?? formData.actual_rate);
  if (admin && enteredRate !== null) updateData.actual_rate = enteredRate;
  // The same for the invoice rate, where 0 also means "not entered".
  const enteredInvoiceRate = toInvoiceRateOrNull(formData.billRate ?? formData.bill_rate);
  if (enteredInvoiceRate !== null) updateData.bill_rate = enteredInvoiceRate;
  if (formData.qualityGradeId || formData.quality_grade_id || formData.quality_id) {
    updateData.quality_grade_id = formData.qualityGradeId || formData.quality_grade_id || formData.quality_id;
  }
  const lorry = (formData.lorry_no || formData.lorry_number || formData.lorryNo || '').toUpperCase().trim();
  if (lorry) updateData.lorry_no = lorry;
  if (formData.paymentStatus || formData.payment_status) {
    updateData.payment_status = formData.paymentStatus || formData.payment_status;
  }
  if (formData.bankUtr !== undefined || formData.bank_utr !== undefined || formData.rtgs_reference !== undefined) {
    updateData.bank_utr = formData.bankUtr ?? formData.bank_utr ?? formData.rtgs_reference;
  }
  if (formData.paymentMode !== undefined || formData.payment_mode !== undefined) {
    updateData.payment_mode = formData.paymentMode ?? formData.payment_mode;
  }
  if (formData.notes !== undefined || formData.remarks !== undefined) {
    updateData.notes = formData.notes ?? formData.remarks;
  }

  if (!admin && enteredInvoiceRate === null && (updateData.payment_status === 'paid' || updateData.payment_status === 'partial')) {
    // Checked before anything is saved. An old bill that is already paid without an invoice rate keeps its payment as it is.
    const saved = await fetchBillRow(id, false);
    const problem = invoiceProblem(saved.bill_rate, updateData.payment_status, saved.payment_status);
    if (problem) throw new Error(problem);
    if (saved.bill_rate === null) delete updateData.payment_status;
  }

  // A non-admin marks a bill paid through settle_bill(), after the other fields are saved.
  const settleAfter = !admin && updateData.payment_status === 'paid';
  if (settleAfter) delete updateData.payment_status;

  if (admin && (updateData.payment_status === 'paid' || updateData.payment_status === 'partial')) {
    // Use the saved numbers for anything the form did not send. A failed read stops the save: it does not mean "no rate".
    const { data: savedRows, error: readErr } = await fetchAdminBills('quantity_mt, actual_rate, bill_rate, payment_status', { id });
    if (readErr) {
      console.error('Error reading bill before saving its payment:', readErr);
      throw readErr;
    }
    const c = (Array.isArray(savedRows) ? savedRows[0] : savedRows) as { quantity_mt: number; actual_rate: number | null; bill_rate: number | null; payment_status: string | null } | undefined;
    if (!c) throw new Error('Bill not found');
    const rate = enteredRate ?? toRateOrNull(c.actual_rate);
    const invoiceRate = enteredInvoiceRate ?? toInvoiceRateOrNull(c.bill_rate);
    const problem = invoiceProblem(invoiceRate, updateData.payment_status, c.payment_status)
      ?? settleProblem(rate, updateData.payment_status, c.payment_status);
    if (problem) throw new Error(problem);
    // A bill with a rate missing that was already paid keeps its recorded payment: a new one cannot be worked out.
    if (rate !== null && invoiceRate !== null && updateData.payment_status === 'paid') {
      Object.assign(updateData, paidInFull(Number(updateData.quantity_mt ?? c.quantity_mt), rate, invoiceRate));
    }
  }

  if (Object.keys(updateData).length > 0) {
    const { error } = await supabase.from('bill_settlements').update(updateData as any).eq('id', id);
    if (error) {
      console.error('Error updating bill settlement:', error);
      throw databaseError(error);
    }
  }

  if (settleAfter) return settleBillPayment(id, String(updateData.bank_utr ?? formData.bank_utr ?? formData.bankUtr ?? formData.rtgs_reference ?? ''));
  return fetchBillRow(id, admin);
}

/** Settle a bill with bank UTR: marks it paid and records the full amount as paid */
export async function settleBillPayment(id: string, utrNumber: string): Promise<BillEntry> {
  if (isAdminSession()) {
    const { data: currentRows, error: readErr } = await fetchAdminBills('quantity_mt, actual_rate, bill_rate', { id });
    if (readErr) {
      console.error('Error reading bill before settling:', readErr);
      throw readErr;
    }
    const current = (Array.isArray(currentRows) ? currentRows[0] : currentRows) as { quantity_mt: number; actual_rate: number | null; bill_rate: number | null };
    if (!current) throw new Error('Bill not found');
    const rate = toRateOrNull(current.actual_rate);
    const invoiceRate = toInvoiceRateOrNull(current.bill_rate);
    if (invoiceRate === null) throw new Error(SETTLE_NEEDS_INVOICE_RATE);
    if (rate === null) throw new Error(SETTLE_NEEDS_RATE);
    const { error } = await supabase
      .from('bill_settlements')
      .update({
        payment_status: 'paid',
        bank_utr: utrNumber || null,
        ...paidInFull(Number(current.quantity_mt), rate, invoiceRate),
      })
      .eq('id', id);
    if (error) {
      console.error('Error settling bill payment:', error);
      throw databaseError(error);
    }
    return fetchBillRow(id, true);
  }

  // Billing tier: the database works out the amount; nothing about the agreed rate comes back.
  const { error } = await callRpc('settle_bill', { p_id: id, p_utr: utrNumber || null });
  if (error) {
    console.error('Error settling bill payment:', error);
    throw new Error(error.message);
  }
  return fetchBillRow(id, false);
}

/** Delete bill settlement */
export async function deleteBillSettlement(id: string): Promise<void> {
  const { error } = await supabase.from('bill_settlements').delete().eq('id', id);
  if (error) {
    console.error('Error deleting bill settlement:', error);
    throw databaseError(error);
  }
}
