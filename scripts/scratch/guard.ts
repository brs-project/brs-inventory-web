import { loadEnv } from 'vite'

/** Why this address may not be used for scratch testing, or null if it is on this computer. Only 127.0.0.1 is allowed: a list of blocked addresses would miss a new live project. */
export function scratchAddressProblem(address: string | undefined): string | null {
  const url = address && URL.canParse(address) ? new URL(address) : null
  if (url?.protocol === 'http:' && url.hostname === '127.0.0.1') return null
  return `VITE_SUPABASE_URL must be on 127.0.0.1, not "${url?.hostname || address || 'missing'}".`
}

/** The settings `--mode scratch` would use from this folder. Throws unless they point at this computer. */
export function scratchEnv(dir: string): Record<string, string> {
  const env = loadEnv('scratch', dir, ['VITE_', 'SCRATCH_'])
  const problem = scratchAddressProblem(env.VITE_SUPABASE_URL)
  if (problem) throw new Error(`Scratch mode refused: ${problem} See docs/scratch-testing.md.`)
  return env
}
