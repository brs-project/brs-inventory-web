/**
 * Makes one test login per role in the scratch database. Run from the project folder: node scripts/scratch/seed-logins.ts
 * It stops unless .env.scratch.local points at 127.0.0.1.
 */
import { randomBytes } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { scratchEnv } from './guard.ts'

const ROLES = ['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer']
const connectLocal = (url: string, key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
export type Connect = typeof connectLocal

export async function seedLogins(dir: string, connect: Connect = connectLocal): Promise<void> {
  const env = scratchEnv(dir)
  const key = env.SCRATCH_SERVICE_ROLE_KEY
  if (!key) throw new Error('SCRATCH_SERVICE_ROLE_KEY is missing from .env.scratch.local. See docs/scratch-testing.md.')

  let password = env.SCRATCH_LOGIN_PASSWORD
  if (!password) {
    password = randomBytes(12).toString('base64url')
    appendFileSync(join(dir, '.env.scratch.local'), `\nSCRATCH_LOGIN_PASSWORD=${password}\n`)
  }

  const db = connect(env.VITE_SUPABASE_URL, key)
  const listed = await db.auth.admin.listUsers({ perPage: 1000 })
  if (listed.error) throw listed.error
  const profiles = await db.from('user_profiles').select('email')
  if (profiles.error) throw profiles.error

  for (const role of ROLES) {
    const email = `scratch-${role}@example.test`
    let id = listed.data.users.find((u) => u.email === email)?.id
    if (id) {
      const { error } = await db.auth.admin.updateUserById(id, { password })
      if (error) throw error
    } else {
      const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
      if (error) throw error
      id = data.user.id
    }
    if (!profiles.data.some((p) => p.email === email)) {
      const { error } = await db.from('user_profiles').insert({ email, full_name: `Scratch ${role}`, role, is_active: true, auth_user_id: id })
      if (error) throw error
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await seedLogins(process.cwd())
    console.log(`Logins ready: ${ROLES.map((r) => `scratch-${r}@example.test`).join(', ')}`)
    console.log('Their password is SCRATCH_LOGIN_PASSWORD in .env.scratch.local.')
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
