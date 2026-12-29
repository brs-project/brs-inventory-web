/** `--mode scratch` may only use a database on this computer. The app's built-in default is the live one, so anything unclear is refused. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UserConfig } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scratchAddressProblem, scratchEnv } from '../../scripts/scratch/guard'
import config from '../../vite.config'

const LIVE = 'https://live-project.supabase.co'
const LOCAL = 'http://127.0.0.1:54321'
const settings = (mode: string) => (config as (env: { mode: string; command: 'serve' }) => UserConfig)({ mode, command: 'serve' })
let dir = ''
const file = (name: string, address: string) => writeFileSync(join(dir, name), `VITE_SUPABASE_URL=${address}\n`)

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'scratch-')); vi.stubEnv('VITE_SUPABASE_URL', undefined) })
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }) })

describe('scratch address', () => {
  it('accepts 127.0.0.1 only', () => expect(scratchAddressProblem(LOCAL)).toBeNull())
  it.each([
    ['nothing', undefined], ['empty', ''], ['live', LIVE], ['localhost', 'http://localhost:54321'], ['this network', 'http://192.168.1.5:54321'],
    ['every interface', 'http://0.0.0.0:54321'], ['a look-alike', 'http://127.0.0.1.example.com'], ['a user name trick', 'http://127.0.0.1@live-project.supabase.co'],
    ['no http', '127.0.0.1:54321'], ['another kind of address', 'postgresql://postgres@127.0.0.1:54322/postgres'],
  ])('refuses %s', (_, address) => expect(scratchAddressProblem(address)).toMatch(/must be on 127\.0\.0\.1/))
})

describe('scratch settings files', () => {
  it('uses .env.scratch.local even when the other files point at the live database', () => {
    file('.env', LIVE); file('.env.local', LIVE); file('.env.scratch.local', LOCAL)
    expect(scratchEnv(dir).VITE_SUPABASE_URL).toBe(LOCAL)
  })
  it('refuses when .env.scratch.local is missing, because Vite would fall back to the live address', () => {
    file('.env', LIVE); file('.env.local', LIVE)
    expect(() => scratchEnv(dir)).toThrow(/Scratch mode refused.*live-project\.supabase\.co/)
  })
  it('refuses when no file has an address', () => expect(() => scratchEnv(dir)).toThrow(/Scratch mode refused.*missing/))
  it('refuses a live address set in the terminal, which wins over every file', () => {
    file('.env.scratch.local', LOCAL)
    vi.stubEnv('VITE_SUPABASE_URL', LIVE)
    expect(() => scratchEnv(dir)).toThrow(/Scratch mode refused/)
  })
})

describe('vite.config.ts', () => {
  it('scratch mode does not start with a live address', () => {
    vi.stubEnv('VITE_SUPABASE_URL', LIVE)
    expect(() => settings('scratch')).toThrow(/Scratch mode refused/)
  })
  it('scratch mode with a local address is open to this computer only, on its own port', () => {
    vi.stubEnv('VITE_SUPABASE_URL', LOCAL)
    expect(settings('scratch').server).toMatchObject({ host: '127.0.0.1', port: 5174, strictPort: true, hmr: { clientPort: 5174 } })
  })
  it.each(['development', 'production'])('%s mode is unchanged', (mode) => {
    vi.stubEnv('VITE_SUPABASE_URL', LIVE)
    expect(settings(mode)).toMatchObject({ base: '/brs-inventory-web/', server: { host: '0.0.0.0', port: 5173, strictPort: true, hmr: { clientPort: 5173 } } })
  })
})
