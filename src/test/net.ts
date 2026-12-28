/** Test-only. Calls recorded by the blocker installed in setup.ts. */
export interface NetCall { kind: 'fetch' | 'xhr'; url: string }
const g = globalThis as unknown as { __NET_CALLS__?: NetCall[] }
export const netCalls = (): NetCall[] => (g.__NET_CALLS__ ??= [])
export const resetNet = () => { netCalls().length = 0 }
/** Every test file calls this in afterAll: not one request was attempted, and none reached supabase.co. */
export function expectNoNetwork(expect: (v: unknown) => { toEqual: (x: unknown) => void }) {
  expect(netCalls()).toEqual([])
}
