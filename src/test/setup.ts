/**
 * Test-only network blocker. Replaces fetch and XMLHttpRequest with recorders.
 * Any call is recorded and refused; a URL containing "supabase.co" also throws a loud, named error.
 * Each test file asserts the recorded list is empty (see expectNoNetwork in net.ts).
 */
import { netCalls } from './net'

const refuse = (kind: 'fetch' | 'xhr', url: string): never => {
  netCalls().push({ kind, url })
  if (url.includes('supabase.co')) throw new Error(`BLOCKED: a test tried to reach supabase.co (${url})`)
  throw new Error(`BLOCKED: a test tried a network call (${url})`)
}

const g = globalThis as unknown as Record<string, unknown>
g.fetch = (input: unknown) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as { url?: string })?.url ?? String(input)
  try { refuse('fetch', url) } catch (e) { return Promise.reject(e) }
  return Promise.reject(new Error('unreachable'))
}
class BlockedXHR {
  open(_method: string, url: string | URL) { refuse('xhr', String(url)) }
  send() { refuse('xhr', 'send') }
  setRequestHeader() {}
  addEventListener() {}
}
g.XMLHttpRequest = BlockedXHR

// jsdom has no layout engine: give it the few browser methods the forms call. Test-only.
if (typeof Element !== 'undefined') {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {}
}

// Many screens are drawn at once in a full run, so a wait may take longer than the usual 1 second. It ends as soon as it is met.
if (typeof document !== 'undefined') {
  const { configure } = await import('@testing-library/react')
  configure({ asyncUtilTimeout: 4000 })
}
