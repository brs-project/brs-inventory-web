import { supabase } from './supabaseClient'
import type { UserProfile } from '@types'

const ROLES: UserProfile['role'][] = ['admin', 'manager', 'accountant', 'operator', 'viewer', 'auditor']

/** Loads the signed-in person's name and role from user_profiles. Returns null if none exists. */
export async function loadProfileForAuthUser(authUserId: string, email?: string | null): Promise<UserProfile | null> {
  let { data } = await supabase.from('user_profiles').select('*').eq('auth_user_id', authUserId).maybeSingle()
  if (!data && email) {
    const res = await supabase.from('user_profiles').select('*').ilike('email', email).maybeSingle()
    data = res.data
  }
  if (!data) return null

  const rawRole = (data.role || '').trim().toLowerCase() as UserProfile['role']
  const role = ROLES.includes(rawRole) ? rawRole : 'viewer'
  return {
    id: data.id,
    full_name: data.full_name,
    email: data.email,
    phone: data.phone ?? undefined,
    role,
    is_active: Boolean(data.is_active),
    created_at: data.created_at,
  }
}

export async function signInWithEmail(email: string, password: string): Promise<UserProfile> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
  // No answer from the server is not a wrong password.
  if (error && (!error.status || error.status >= 500)) {
    throw new Error('Could not reach the server. Check your connection and try again.')
  }
  if (error || !data.user) {
    throw new Error('Wrong email or password. Check them and try again.')
  }
  const profile = await loadProfileForAuthUser(data.user.id, data.user.email)
  if (!profile) {
    await supabase.auth.signOut()
    throw new Error('Your account has no role yet. Ask the admin to set it up.')
  }
  return profile
}

/** Restores a saved session on page load. Returns null when nobody is signed in. */
export async function restoreSession(): Promise<UserProfile | null> {
  const { data } = await supabase.auth.getSession()
  const user = data.session?.user
  if (!user) return null
  return loadProfileForAuthUser(user.id, user.email)
}

export async function sendPasswordReset(email: string): Promise<void> {
  const redirectTo = `${window.location.origin}${import.meta.env.BASE_URL}login`
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo })
  if (error) throw new Error('Could not send the reset link. Try again in a minute.')
}

export async function signOutEverywhere(): Promise<void> {
  await supabase.auth.signOut()
}
