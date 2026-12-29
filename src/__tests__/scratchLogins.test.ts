/** The scratch login helper may only write to a database on this computer. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedLogins, type Connect } from '../../scripts/scratch/seed-logins'

type Row = { id: string; email: string; role?: string; auth_user_id?: string }
let dir = ''
let users: Row[] = []
let profiles: Row[] = []
const passwords: Record<string, string> = {}
const connect = vi.fn(() => ({
  auth: { admin: {
    listUsers: async () => ({ data: { users }, error: null }),
    createUser: async (u: { email: string; password: string }) => {
      const user = { id: `id-${u.email}`, email: u.email }
      users.push(user); passwords[u.email] = u.password
      return { data: { user }, error: null }
    },
    updateUserById: async (id: string, u: { password: string }) => {
      passwords[users.find((x) => x.id === id)!.email] = u.password
      return { data: {}, error: null }
    },
  } },
  from: () => ({
    select: async () => ({ data: profiles, error: null }),
    insert: async (row: Row) => { profiles.push(row); return { error: null } },
  }),
}))
const run = () => seedLogins(dir, connect as unknown as Connect)
const env = (text: string) => writeFileSync(join(dir, '.env.scratch.local'), text)
const LOCAL = 'VITE_SUPABASE_URL=http://127.0.0.1:54321\nSCRATCH_SERVICE_ROLE_KEY=local-key\n'

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'scratch-')); users = []; profiles = []; connect.mockClear()
  for (const k of ['VITE_SUPABASE_URL', 'SCRATCH_SERVICE_ROLE_KEY', 'SCRATCH_LOGIN_PASSWORD']) vi.stubEnv(k, undefined)
})
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }) })

describe('scratch logins', () => {
  it.each([
    ['a live address', 'VITE_SUPABASE_URL=https://live-project.supabase.co\nSCRATCH_SERVICE_ROLE_KEY=k\n', /Scratch mode refused/],
    ['no address', 'SCRATCH_SERVICE_ROLE_KEY=k\n', /Scratch mode refused/],
    ['no local key', 'VITE_SUPABASE_URL=http://127.0.0.1:54321\n', /SCRATCH_SERVICE_ROLE_KEY/],
  ])('with %s it stops before connecting', async (_, text, message) => {
    env(text)
    await expect(run()).rejects.toThrow(message)
    expect(connect).not.toHaveBeenCalled()
  })

  it('makes one login per role, each linked to its own profile', async () => {
    env(LOCAL)
    await run()
    expect(profiles.map((p) => p.role)).toEqual(['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer'])
    for (const p of profiles) expect(p.auth_user_id).toBe(`id-${p.email}`)
  })

  it('makes up a password and saves it only in .env.scratch.local', async () => {
    env(LOCAL)
    await run()
    const saved = /^SCRATCH_LOGIN_PASSWORD=(\S{12,})$/m.exec(readFileSync(join(dir, '.env.scratch.local'), 'utf8'))?.[1]
    expect(saved).toBeTruthy()
    expect(new Set(Object.values(passwords))).toEqual(new Set([saved]))
  })

  it('can run twice without making anything twice', async () => {
    env(LOCAL)
    await run(); await run()
    expect([users.length, profiles.length]).toEqual([6, 6])
  })
})
