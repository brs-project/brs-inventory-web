import { useState, useEffect, useMemo, useCallback } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@hooks/useAuth'
import { cn } from '@lib/utils'
import { errorText } from '@lib/errorText'
import { ConfirmDialog, Dialog } from '@components/ui/Dialog'
import { Field } from '@components/ui/Field'
import { LoadingState } from '@components/ui/LoadingState'
import { SearchBox } from '@components/ui/SearchBox'
import { button, card, input, table as look } from '@components/ui/styles'
import { PageHeader } from '@components/ui/PageHeader'
import { ErrorState } from '@components/ui/ErrorState'
import { StatusDot } from '@components/ui/StatusDot'
import { RowMenu, type RowMenuItem } from '@components/ui/RowMenu'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import {
  fetchUsers,
  createUser,
  updateUserRole,
  toggleUserStatus,
  deleteUser,
  type UserProfileItem,
  type UserRole,
} from '@/services/userService'

const ROLES: { id: UserRole; name: string; scope: string; guidance: string }[] = [
  {
    id: 'ADMIN',
    name: 'ADMIN',
    scope: 'Full Control',
    guidance: 'Full Control: Access all system modules, global configurations, security settings, user roles, and weighbridge workflows.',
  },
  {
    id: 'MANAGER',
    name: 'MANAGER',
    scope: 'Yard & Commercial Ops',
    guidance: 'Yard & Commercial Ops: Full access to weighments, godown chits, outward dispatches, billing settlements, and analytical reports.',
  },
  {
    id: 'ACCOUNTANT',
    name: 'ACCOUNTANT',
    scope: 'Rates & Billing',
    guidance: 'Rates & Billing: Enters invoice rates, settles bills and reads rate reports. Cannot enter weighbridge weights.',
  },
  {
    id: 'OPERATOR',
    name: 'OPERATOR',
    scope: 'Weighbridge & Inward Only',
    guidance: 'Weighbridge & Inward Only: Restricted to live weighbridge scale capturing, gross/tare recordings, and inward chits.',
  },
  {
    id: 'VIEWER',
    name: 'VIEWER',
    scope: 'Read-Only',
    guidance: 'Read-Only: Can view weights, stock and dispatch sheets. Rates, bills and rate reports are hidden. Cannot add or change anything.',
  },
  {
    id: 'AUDITOR',
    name: 'AUDITOR',
    scope: 'Read-Only Auditor',
    guidance: 'Read-Only Auditor: Read-only access to everything, including rates, bills and rate reports. Cannot add or change anything.',
  },
]

const ROLE_MAP = ROLES.reduce(
  (acc, r) => {
    acc[r.id] = r
    return acc
  },
  {} as Record<UserRole, (typeof ROLES)[number]>
)

export function UserManagement() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<UserProfileItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<'ALL' | UserRole>('ALL')

  // Add User Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [addName, setAddName] = useState('')
  const [addEmail, setAddEmail] = useState('')
  const [addPhone, setAddPhone] = useState('')
  const [addRole, setAddRole] = useState<UserRole>('OPERATOR')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formErrors, setFormErrors] = useState<{ name?: string; email?: string }>({})

  // Delete User Dialog State
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [userToDelete, setUserToDelete] = useState<UserProfileItem | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Load Users from Supabase / UserService
  const loadUsers = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await fetchUsers()
      setUsers(data)
    } catch (err: unknown) {
      setLoadError(errorText(err, 'Check the connection and try again.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadUsers()
  }, [loadUsers])

  // Filter Users
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (selectedRoleFilter !== 'ALL' && u.role !== selectedRoleFilter) {
        return false
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim()
        const matchesName = u.full_name.toLowerCase().includes(q)
        const matchesEmail = u.email.toLowerCase().includes(q)
        const matchesPhone = u.phone ? u.phone.toLowerCase().includes(q) : false
        return matchesName || matchesEmail || matchesPhone
      }
      return true
    })
  }, [users, searchTerm, selectedRoleFilter])

  // Check if target user is current signed-in user (self-lockout prevention)
  const isCurrentSignedInUser = useCallback(
    (targetUser: UserProfileItem) => {
      if (!currentUser) return false
      // Match either by ID or email
      if (currentUser.id && targetUser.id === currentUser.id) return true
      if (currentUser.email && targetUser.email.toLowerCase() === currentUser.email.toLowerCase()) {
        return true
      }
      return false
    },
    [currentUser]
  )

  const activeAdmins = users.filter((u) => u.role === 'ADMIN' && u.is_active).length
  const isLastAdmin = (u: UserProfileItem) => u.role === 'ADMIN' && u.is_active && activeAdmins <= 1

  // Picking a role only asks. The change is saved after a yes.
  const [roleChange, setRoleChange] = useState<{ user: UserProfileItem; role: UserRole } | null>(null)
  const [isChangingRole, setIsChangingRole] = useState(false)
  const handleRoleChange = (targetUser: UserProfileItem, newRole: UserRole) => {
    if (isLastAdmin(targetUser) && newRole !== 'ADMIN') {
      toast.error('This is the only admin. Make someone else admin first.')
      return
    }
    if (isCurrentSignedInUser(targetUser) && newRole !== 'ADMIN') {
      toast.error('Self-lockout prevented', {
        description: 'You cannot demote or alter your own administrative role.',
      })
      return
    }
    setRoleChange({ user: targetUser, role: newRole })
  }

  const confirmRoleChange = async () => {
    if (!roleChange) return
    const { user: targetUser, role: newRole } = roleChange
    setIsChangingRole(true)
    try {
      await updateUserRole(targetUser.id, newRole, currentUser?.id)
      toast.success(`Role updated for ${targetUser.full_name}`, {
        description: `New security role: ${newRole}`,
      })
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to update role', {
        description: err.message || 'An unexpected error occurred',
      })
    } finally {
      setIsChangingRole(false)
      setRoleChange(null)
    }
  }

  // Handle Status Toggle
  const handleStatusToggle = async (targetUser: UserProfileItem) => {
    if (isCurrentSignedInUser(targetUser) && targetUser.is_active) {
      toast.error('Self-lockout prevented', {
        description: 'You cannot deactivate your own active user account.',
      })
      return
    }

    if (isLastAdmin(targetUser)) {
      toast.error('This is the only admin. Make someone else admin first.')
      return
    }
    const nextStatus = !targetUser.is_active
    try {
      await toggleUserStatus(targetUser.id, nextStatus, currentUser?.id)
      toast.success(
        nextStatus
          ? `${targetUser.full_name} is now Active`
          : `${targetUser.full_name} has been Deactivated`
      )
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to change status', {
        description: err.message || 'An unexpected error occurred',
      })
    }
  }

  // Handle Delete Confirmation
  const confirmDelete = async () => {
    if (!userToDelete) return
    if (isCurrentSignedInUser(userToDelete)) {
      toast.error('Self-lockout prevented', {
        description: 'You cannot delete your own account.',
      })
      setDeleteDialogOpen(false)
      setUserToDelete(null)
      return
    }

    if (isLastAdmin(userToDelete)) {
      toast.error('This is the only admin. Make someone else admin first.')
      setDeleteDialogOpen(false)
      setUserToDelete(null)
      return
    }

    setIsDeleting(true)
    try {
      await deleteUser(userToDelete.id, currentUser?.id)
      toast.success(`User ${userToDelete.full_name} removed successfully`)
      setDeleteDialogOpen(false)
      setUserToDelete(null)
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to remove user', {
        description: err.message || 'An unexpected error occurred',
      })
    } finally {
      setIsDeleting(false)
    }
  }

  // Form Validation & Submit for Add User Modal
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    const errors: { name?: string; email?: string } = {}

    if (!addName.trim()) {
      errors.name = 'Full name is required'
    }

    const emailTrimmed = addEmail.trim().toLowerCase()
    if (!emailTrimmed) {
      errors.email = 'Email address is required'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      errors.email = 'Please enter a valid email address'
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }

    setFormErrors({})
    setIsSubmitting(true)

    try {
      await createUser({
        full_name: addName.trim(),
        email: emailTrimmed,
        phone: addPhone.trim() || null,
        role: addRole,
      })

      toast.success('User account created successfully', {
        description: `${addName} has the ${addRole} role. Create their sign-in in Supabase Authentication with this email.`,
      })

      // Reset and close
      setAddName('')
      setAddEmail('')
      setAddPhone('')
      setAddRole('OPERATOR')
      setIsAddModalOpen(false)
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to create user', {
        description: err.message || 'An unexpected error occurred',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <ConfirmDialog
        open={!!roleChange}
        busy={isChangingRole}
        title="Change this person's role?"
        message={roleChange ? `${roleChange.user.full_name} (${roleChange.user.email}) is ${roleChange.user.role} and will become ${roleChange.role}. This changes what they can see and do.` : ''}
        confirmLabel="Change role"
        onConfirm={() => void confirmRoleChange()}
        onCancel={() => setRoleChange(null)}
      />
      <PageHeader
        title="Users"
        subtitle="Who can sign in, and what they can do."
        actions={
          <button
            type="button"
            onClick={() => {
              setFormErrors({})
              setIsAddModalOpen(true)
            }}
            className={button('main')}
          >
            Invite user
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox placeholder="Search name, email, phone" value={searchTerm} onChange={setSearchTerm} />
        <label className="inline-flex w-full items-center gap-2 text-sm font-medium text-slate-800 sm:w-auto">
          <span>Role</span>
          <select
            value={selectedRoleFilter}
            onChange={(e) => setSelectedRoleFilter(e.target.value as 'ALL' | UserRole)}
            aria-label="Filter by role"
            className={input(false, 'font-normal sm:w-44')}
          >
            <option value="ALL">All</option>
            {(['ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR', 'VIEWER', 'AUDITOR'] as const).map((r) => (
              <option key={r} value={r}>
                {ROLE_MAP[r]?.name ?? r}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={cn(card, 'overflow-hidden')}>
        {loading ? (
          <LoadingState label="Loading users…" />
        ) : loadError ? (
          <ErrorState title="Could not load the users" error={loadError} onRetry={() => void loadUsers()} />
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-700">{searchTerm ? 'No users match.' : 'No users yet.'}</p>
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className={button('outline', 'mt-3')}
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <div className={look.scroll}>
            <table className={cn(look.root, look.cards)}>
              <thead className={look.head}>
                <tr>
                  {['Name', 'Email', 'Phone', 'Role', 'Status'].map((h) => <th key={h} scope="col" className={look.th}>{h}</th>)}
                  <th scope="col" className={cn(look.th, look.pinned, 'bg-slate-50')}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const isSelf = isCurrentSignedInUser(u)
                  const menu: RowMenuItem[] = isSelf ? [] : [
                    { label: u.is_active ? 'Mark inactive' : 'Mark active', onClick: () => handleStatusToggle(u) },
                    { label: 'Delete', danger: true, onClick: () => { setUserToDelete(u); setDeleteDialogOpen(true) } },
                  ]
                  return (
                    <tr key={u.id} className={look.row}>
                      <td className={cn(look.td, 'card-title font-medium')}>
                        {u.full_name}
                        {isSelf && <span className="ml-2 font-normal text-slate-600">(you)</span>}
                      </td>
                      <td data-label="Email" className={look.td}><span className="min-w-0 break-all">{u.email}</span></td>
                      <td data-label="Phone" className={cn(look.td, 'whitespace-nowrap tabular-nums')}>{u.phone || '—'}</td>
                      <td data-label="Role" className={look.td}>
                        {isSelf ? (
                          ROLE_MAP[u.role]?.name ?? u.role
                        ) : (
                          <select value={u.role} onChange={(e) => handleRoleChange(u, e.target.value as UserRole)} aria-label={`Role for ${u.full_name}`} className={input(false, 'w-40 md:h-9')}>
                            {ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </select>
                        )}
                      </td>
                      <td data-label="Status" className={look.td}><StatusDot active={u.is_active} /></td>
                      <td className={cn(look.td, look.pinned, 'card-corner bg-white text-right group-hover:bg-slate-50')}>
                        {menu.length > 0 && <RowMenu items={menu} label={`Actions for ${u.full_name}`} />}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog
        open={isAddModalOpen}
        title="Invite user"
        description="Saves the role. The person can sign in once a Supabase Auth user with the same email exists."
        dirty={[addName, addEmail, addPhone].some((v) => v.trim() !== '')}
        busy={isSubmitting}
        onClose={() => setIsAddModalOpen(false)}
        footer={
          <>
            <button type="button" disabled={isSubmitting} onClick={() => setIsAddModalOpen(false)} className={button()}>Cancel</button>
            <button type="submit" form="invite-user" disabled={isSubmitting} className={button('main')}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isSubmitting ? 'Saving…' : 'Add user'}
            </button>
          </>
        }
      >
        <form id="invite-user" onSubmit={handleCreateUser} noValidate className="space-y-4">
          <Field label="Full Name" htmlFor="invite-name" required error={formErrors.name}>
            <input id="invite-name" type="text" value={addName} onChange={(e) => setAddName(e.target.value)} className={input(!!formErrors.name)} />
          </Field>
          <Field label="Email Address" htmlFor="invite-email" required error={formErrors.email}>
            <input id="invite-email" type="email" value={addEmail} onChange={(e) => setAddEmail(e.target.value)} className={input(!!formErrors.email)} />
          </Field>
          <Field label="Official Phone (optional)" htmlFor="invite-phone">
            <input id="invite-phone" type="tel" value={addPhone} onChange={(e) => setAddPhone(e.target.value)} className={input()} />
          </Field>
          <Field label="Security Role" htmlFor="invite-role" required help={ROLE_MAP[addRole].guidance}>
            <select id="invite-role" value={addRole} onChange={(e) => setAddRole(e.target.value as UserRole)} className={input()}>
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.name} — {r.scope}</option>)}
            </select>
          </Field>
        </form>
      </Dialog>

      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onClose={() => {
          setDeleteDialogOpen(false)
          setUserToDelete(null)
        }}
        onConfirm={confirmDelete}
        itemName={userToDelete ? `User "${userToDelete.full_name}"` : 'User'}
        isDeleting={isDeleting}
      />
    </div>
  )
}

export default UserManagement
