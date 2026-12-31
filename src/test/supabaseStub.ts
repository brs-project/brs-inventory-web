/** Test-only. A stand-in for the Supabase client: no network, records every write, returns fixtures. */
export interface WriteOp { table: string; op: 'insert' | 'update' | 'upsert' | 'delete'; payload?: unknown }

export const writes: WriteOp[] = []
export const rpcCalls: { name: string; args: unknown }[] = []
/** table name (or "rpc:<name>") -> rows */
export const fixtures: Record<string, unknown[]> = {}
/** Tables whose reads fail, as if the connection dropped. */
export const failReads = new Map<string, { code?: string; message: string }>()
/** Tables whose reads wait for this promise first, so a test can act while a list is still loading. */
export const heldReads = new Map<string, Promise<void>>()
/** The database refuses the next inserts, updates or deletes of a table, one error for each: table -> functions that return the error. */
export const refuseWrites: Record<string, (() => { code: string; message: string; details?: string })[]> = {}
let seq = 0

export const resetStub = () => {
  writes.length = 0
  rpcCalls.length = 0
  failReads.clear()
  heldReads.clear()
  for (const k of Object.keys(refuseWrites)) delete refuseWrites[k]
  for (const k of Object.keys(fixtures)) delete fixtures[k]
  seq = 0
}
export const writesTo = (table: string, op?: WriteOp['op']) => writes.filter((w) => w.table === table && (!op || w.op === op))

function builder(table: string) {
  const st: { op: 'select' | WriteOp['op']; payload?: unknown; single: boolean } = { op: 'select', single: false }
  const result = () => {
    const refuse = (st.op === 'insert' || st.op === 'update' || st.op === 'delete') && refuseWrites[table]?.shift()
    if (refuse) return { data: null, error: refuse() }
    if (st.op === 'insert' || st.op === 'update' || st.op === 'upsert') {
      const row = Array.isArray(st.payload) ? st.payload[0] : st.payload
      const out = { id: `zz-row-${++seq}`, ...(row as object) }
      return { data: st.single ? out : [out], error: null }
    }
    if (st.op === 'delete') return { data: null, error: null }
    if (failReads.has(table)) return { data: null, error: failReads.get(table) }
    const rows = fixtures[table] ?? []
    return { data: st.single ? rows[0] ?? null : rows, error: null, count: rows.length }
  }
  const proxy: unknown = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => (st.op === 'select' && heldReads.has(table) ? heldReads.get(table)!.then(result) : Promise.resolve(result())).then(res, rej)
      if (prop === 'insert' || prop === 'update' || prop === 'upsert' || prop === 'delete') {
        return (payload?: unknown) => { st.op = prop; st.payload = payload; writes.push({ table, op: prop, payload }); return proxy }
      }
      if (prop === 'single' || prop === 'maybeSingle') return () => { st.single = true; return proxy }
      return () => proxy // select, eq, order, limit, in, ilike, ...
    },
  })
  return proxy
}

export const stub = {
  from: (table: string) => builder(table),
  rpc: (name: string, args?: unknown) => { rpcCalls.push({ name, args }); return builder(`rpc:${name}`) },
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    getUser: async () => ({ data: { user: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
  channel: () => ({ on() { return this }, subscribe() { return this }, unsubscribe() {} }),
  removeChannel: () => {},
}
/** Use as: vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock) */
export const moduleMock = { default: stub, supabase: stub }
