import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useCreateUser, useUsers } from '@/api/admin'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { PageHeader } from '@/components/PageHeader'
import { SelectField } from '@/components/SelectField'
import { TableState } from '@/components/TableState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDateTime } from '@/lib/format'

export function UsersPage() {
  const [creating, setCreating] = useState(false)
  const users = useUsers()
  const items = users.data?.items ?? []

  return (
    <>
      <PageHeader
        title="Users"
        description="Admins can change data. Viewers can only look."
        actions={<Button onClick={() => setCreating(true)}><Plus /> New user</Button>}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Email</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={3} isLoading={users.isLoading} error={users.error} isEmpty={items.length === 0} />
          {items.map((u) => (
            <TableRow key={u.id}>
              <TableCell>{u.email}</TableCell>
              <TableCell><Badge variant={u.role === 'admin' ? 'default' : 'secondary'}>{u.role}</Badge></TableCell>
              <TableCell className="text-muted-foreground">{formatDateTime(u.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={creating} onOpenChange={(open) => setCreating(open)}>
        <DialogContent>{creating && <NewUserForm onDone={() => setCreating(false)} />}</DialogContent>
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
        <SelectField id="user-role" value={role} onChange={(value) => setRole(value as 'admin' | 'viewer')}
          options={[{ value: 'viewer', label: 'Viewer (read only)' }, { value: 'admin', label: 'Admin' }]} />
      </Field>
      <FormError error={createUser.error} />
      <DialogFooter>
        <Button type="submit" disabled={createUser.isPending}>{createUser.isPending ? 'Creating…' : 'Create user'}</Button>
      </DialogFooter>
    </form>
  )
}
