import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@hooks/useAuth'
import { useAuthStore } from '@store/authStore'
import { PageHeader } from '@components/ui/PageHeader'
import { supabase } from '@/services/supabaseClient'
import {
  fetchUserProfile,
  updateUserProfile,
  type UserRole,
} from '@/services/userService'

const PRIVILEGES_BY_ROLE: Record<UserRole, { title: string; items: string[] }> = {
  ADMIN: {
    title: 'Full Administrator Privileges',
    items: [
      'Full administrative access across all operational modules',
      'Manage staff user accounts, role permissions, and access status',
      'Configure yard operational rules and weighbridge scale tolerances',
      'Full create, edit, and delete permissions on inventory and dispatch records',
      'Commercial billing settlement, rate difference management, and ledger audits',
    ],
  },
  MANAGER: {
    title: 'Yard & Commercial Operations Scope',
    items: [
      'Full access to weighment logs, godown chits, and outward dispatch sheets',
      'Manage party master records and transporter directory',
      'Record commercial billing settlements and rate differences',
      'Access real-time inventory and agreed-rate analytics',
      'Supervisor tare weight override authorization',
    ],
  },
  ACCOUNTANT: {
    title: 'Rates & Billing Scope',
    items: [
      'Enter invoice rates and settle bills against the agreed rate',
      'Read the Agreed Rate and Rate Difference reports',
      'View inward, dispatch and master records',
      'Restricted from entering weighbridge weights',
      'Restricted from user management and global settings',
    ],
  },
  AUDITOR: {
    title: 'Read-Only Auditor Scope',
    items: [
      'Read-only visibility into inward/outward weighment history',
      'Access dispatch sheets, billing summaries, and rate reports',
      'Restricted from creating, editing, or deleting any record',
    ],
  },
  OPERATOR: {
    title: 'Weighbridge & Inward Operations Scope',
    items: [
      'Live weighbridge computerized gross and tare weight capture',
      'Generate inward weight receipts and outward godown chits',
      'Search and verify registered vehicles and transport haulers',
      'Restricted from user management, role assignments, and global settings',
      'Restricted from financial rate alterations and invoice adjustments',
    ],
  },
  VIEWER: {
    title: 'Read-Only Operations Scope',
    items: [
      'Read-only visibility into inward/outward weights, stock and dispatch sheets',
      'Inspect computerized weight receipts',
      'Rates, bills and rate reports are hidden',
      'Restricted from creating, editing, or deleting any record',
    ],
  },
}

export function MyProfile() {
  const { user } = useAuth()
  const setUser = useAuthStore((s) => s.setUser)

  const [loading, setLoading] = useState(true)
  const [profileId, setProfileId] = useState<string>('')
  const [fullName, setFullName] = useState<string>('')
  const [email, setEmail] = useState<string>('')
  const [phone, setPhone] = useState<string>('')
  const [role, setRole] = useState<UserRole>('ADMIN')
  const [isSavingInfo, setIsSavingInfo] = useState(false)

  // Security / Password update state
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false)
  const [pwError, setPwError] = useState<string | null>(null)

  // Load fresh profile from database
  useEffect(() => {
    async function load() {
      setLoading(true)
      try {
        const identifier = user?.id || user?.email || '1'
        const dbProfile = await fetchUserProfile(identifier)
        if (dbProfile) {
          setProfileId(dbProfile.id)
          setFullName(dbProfile.full_name)
          setEmail(dbProfile.email)
          setPhone(dbProfile.phone || '')
          setRole(dbProfile.role)
        } else {
          // Fallback to store auth user
          setProfileId(user?.id || 'default')
          setFullName(user?.full_name || 'Admin User')
          setEmail(user?.email || 'admin@brsmetals.com')
          setPhone(user?.phone || '')
          setRole(
            user?.role ? (user.role.toUpperCase() as UserRole) : 'ADMIN'
          )
        }
      } catch (err: any) {
        console.error('Error loading profile:', err)
        setFullName(user?.full_name || 'Admin User')
        setEmail(user?.email || 'admin@brsmetals.com')
        setPhone(user?.phone || '')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [user])

  // Save Personal Info
  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      toast.error('Enter your name')
      return
    }

    setIsSavingInfo(true)
    try {
      if (profileId && profileId !== 'default') {
        const updated = await updateUserProfile(profileId, {
          full_name: fullName,
          phone: phone,
        })
        setFullName(updated.full_name)
        setPhone(updated.phone || '')
      }

      // Update local auth store so Topbar reflects changes immediately
      if (user) {
        setUser({
          ...user,
          full_name: fullName.trim(),
          phone: phone.trim() || undefined,
        })
      }

      toast.success('Details saved')
    } catch (err: any) {
      console.error('Error saving profile:', err)
      toast.error('Failed to update personal details', {
        description: err.message || 'Please check your connection',
      })
    } finally {
      setIsSavingInfo(false)
    }
  }

  // Update Password
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPwError(null)
    if (!newPassword) {
      setPwError('Enter a new password.')
      return
    }
    if (newPassword.length < 6) {
      setPwError('Use at least 6 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPwError('The two passwords do not match.')
      return
    }

    setIsUpdatingPassword(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error

      toast.success('Password changed')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err: any) {
      console.error('Error updating password:', err)
      toast.error('Failed to update password', {
        description: err.message || 'Please check authentication credentials',
      })
    } finally {
      setIsUpdatingPassword(false)
    }
  }

  const rolePrivileges = PRIVILEGES_BY_ROLE[role] || PRIVILEGES_BY_ROLE.ADMIN

  if (loading) {
    return <p className="py-16 text-center text-sm text-slate-600">Loading your details…</p>
  }

  const lab = 'mb-1 block text-sm font-medium text-slate-700'
  const inp =
    'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30 disabled:bg-slate-50 disabled:text-slate-600'
  const btn =
    'inline-flex h-[38px] items-center gap-2 rounded-md bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-60'

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="My profile" subtitle={`Signed in as ${email}`} />

      <section aria-labelledby="p-details" className="rounded-xl border border-slate-200 bg-white shadow-xs p-5">
        <h2 id="p-details" className="text-base font-semibold text-slate-900">Details</h2>
        <form onSubmit={handleSaveInfo} className="mt-4 space-y-4">
          <div>
            <label htmlFor="p-name" className={lab}>Name</label>
            <input id="p-name" type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={inp} />
          </div>
          <div>
            <label htmlFor="p-email" className={lab}>Email</label>
            <input id="p-email" type="email" value={email} readOnly disabled className={`${inp} font-id`} />
            <p className="mt-1 text-sm text-slate-600">Your email is your sign-in. An admin can change it.</p>
          </div>
          <div>
            <label htmlFor="p-phone" className={lab}>Phone</label>
            <input id="p-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98200 12345" className={inp} />
          </div>
          <button type="submit" disabled={isSavingInfo} className={btn}>
            {isSavingInfo && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save details
          </button>
        </form>
      </section>

      <section aria-labelledby="p-role" className="rounded-xl border border-slate-200 bg-white shadow-xs p-5">
        <h2 id="p-role" className="text-base font-semibold text-slate-900">
          Your role: <span className="capitalize">{role.toLowerCase()}</span>
        </h2>
        <p className="mt-1 text-sm text-slate-600">{rolePrivileges.title}. An admin sets your role under Users.</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {rolePrivileges.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="p-pw" className="rounded-xl border border-slate-200 bg-white shadow-xs p-5">
        <h2 id="p-pw" className="text-base font-semibold text-slate-900">Change password</h2>
        <form onSubmit={handleUpdatePassword} className="mt-4 max-w-sm space-y-4" noValidate>
          <div>
            <label htmlFor="p-new" className={lab}>New password</label>
            <input id="p-new" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inp} />
            <p className="mt-1 text-sm text-slate-600">At least 6 characters.</p>
          </div>
          <div>
            <label htmlFor="p-confirm" className={lab}>Confirm new password</label>
            <input id="p-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inp} />
          </div>
          {pwError && <p role="alert" className="text-sm text-red-600">{pwError}</p>}
          <button type="submit" disabled={isUpdatingPassword} className={btn}>
            {isUpdatingPassword && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Change password
          </button>
        </form>
      </section>
    </div>
  )
}

export default MyProfile

