import { KeyRound, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useCreateUser, useResetPassword, useUpdateUser, useUsers } from '@/api/admin'
import type { UserAccount } from '@/api/types'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { PageHeader } from '@/components/PageHeader'
import { SelectField } from '@/components/SelectField'
import { TableState } from '@/components/TableState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/lib/auth'
import { toastError } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'

const ROLE_OPTIONS = [
  { value: 'viewer', label: 'Viewer (read only)' },
  { value: 'admin', label: 'Admin' },
]

export function UsersPage() {
  const { user: me } = useAuth()
  const [creating, setCreating] = useState(false)
  const [resetting, setResetting] = useState<UserAccount | null>(null)
  const users = useUsers()
  const updateUser = useUpdateUser()
  const items = users.data?.items ?? []

  // Changes take effect on the user's very next request (the API checks on every request).
  function changeRole(user: UserAccount, role: string) {
    if (role === user.role) return
    updateUser.mutate(
      { id: user.id, role: role as UserAccount['role'] },
      { onSuccess: () => toast.success(`${user.email} is now ${role}.`), onError: toastError },
    )
  }

  function toggleActive(user: UserAccount) {
    if (user.active && !confirm(`Deactivate ${user.email}? They are logged out everywhere immediately.`)) return
    updateUser.mutate(
      { id: user.id, active: !user.active },
      {
        onSuccess: () => toast.success(`${user.email} ${user.active ? 'deactivated' : 'reactivated'}.`),
        onError: toastError,
      },
    )
  }

  return (
    <>
      <PageHeader
        title="Users"
        description="Admins can change data. Viewers can only look. You can't change your own account here."
        actions={<Button onClick={() => setCreating(true)}><Plus /> New user</Button>}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Email</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={5} isLoading={users.isLoading} error={users.error} isEmpty={items.length === 0} />
          {items.map((u) => {
            const isMe = u.id === me?.id
            return (
              <TableRow key={u.id} className={u.active ? '' : 'text-muted-foreground'}>
                <TableCell>
                  {u.email} {isMe && <span className="text-muted-foreground">(you)</span>}
                </TableCell>
                <TableCell>
                  {isMe ? (
                    <Badge>{u.role}</Badge>
                  ) : (
                    <SelectField className="w-44" value={u.role} onChange={(role) => changeRole(u, role)} options={ROLE_OPTIONS} />
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={u.active ? 'secondary' : 'destructive'}>{u.active ? 'active' : 'deactivated'}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDateTime(u.createdAt)}</TableCell>
                <TableCell className="text-right">
                  {!isMe && (
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => setResetting(u)}>
                        <KeyRound /> Reset password
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => toggleActive(u)} disabled={updateUser.isPending}>
                        {u.active ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>

      <Dialog open={creating} onOpenChange={(open) => setCreating(open)}>
        <DialogContent>{creating && <NewUserForm onDone={() => setCreating(false)} />}</DialogContent>
      </Dialog>
      <Dialog open={resetting !== null} onOpenChange={(open) => !open && setResetting(null)}>
        <DialogContent>{resetting && <ResetPasswordForm user={resetting} onDone={() => setResetting(null)} />}</DialogContent>
      </Dialog>
    </>
  )
}

function NewUserForm({ onDone }: { onDone: () => void }) {
  const createUser = useCreateUser()
  const [role, setRole] = useState<'admin' | 'viewer'>('viewer')

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    createUser.mutate(
      { email: String(form.get('email')).trim(), password: String(form.get('password')), role },
      {
        onSuccess: () => {
          toast.success('User created.')
          onDone()
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>New user</DialogTitle>
      </DialogHeader>
      <Field label="Email" htmlFor="user-email">
        <Input id="user-email" name="email" type="email" required />
      </Field>
      <Field label="Password (12+ characters)" htmlFor="user-password">
        <Input id="user-password" name="password" type="password" minLength={12} required autoComplete="new-password" />
      </Field>
      <Field label="Role" htmlFor="user-role">
        <SelectField id="user-role" value={role} onChange={(value) => setRole(value as 'admin' | 'viewer')} options={ROLE_OPTIONS} />
      </Field>
      <FormError error={createUser.error} />
      <DialogFooter>
        <Button type="submit" disabled={createUser.isPending}>{createUser.isPending ? 'Creating…' : 'Create user'}</Button>
      </DialogFooter>
    </form>
  )
}

function ResetPasswordForm({ user, onDone }: { user: UserAccount; onDone: () => void }) {
  const resetPassword = useResetPassword()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    resetPassword.mutate(
      { id: user.id, password },
      {
        onSuccess: () => {
          toast.success(`Password reset. ${user.email} has been logged out everywhere.`)
          onDone()
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Reset password</DialogTitle>
        <DialogDescription>Set a new password for {user.email}. All their sessions end.</DialogDescription>
      </DialogHeader>
      <Field label="New password (12+ characters)" htmlFor="reset-password">
        <Input id="reset-password" name="password" type="password" minLength={12} required autoComplete="new-password" />
      </Field>
      <FormError error={resetPassword.error} />
      <DialogFooter>
        <Button type="submit" disabled={resetPassword.isPending}>{resetPassword.isPending ? 'Saving…' : 'Reset password'}</Button>
      </DialogFooter>
    </form>
  )
}
