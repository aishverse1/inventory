/** Any logged-in user can change their own password. Their other devices are logged out. */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiError, changePassword } from '@/lib/http'

export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent>{open && <ChangePasswordForm onDone={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const newPassword = String(form.get('newPassword'))
    if (newPassword !== String(form.get('confirmPassword'))) {
      setError(new ApiError(422, 'PASSWORD_MISMATCH', 'The new passwords do not match.', ''))
      return
    }
    setSaving(true)
    setError(null)
    try {
      await changePassword(String(form.get('currentPassword')), newPassword)
      toast.success('Password changed. Your other devices have been logged out.')
      onDone()
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Change password</DialogTitle>
        <DialogDescription>You stay logged in here; other devices are logged out.</DialogDescription>
      </DialogHeader>
      <Field label="Current password" htmlFor="currentPassword">
        <Input id="currentPassword" name="currentPassword" type="password" required autoComplete="current-password" />
      </Field>
      <Field label="New password (12+ characters)" htmlFor="newPassword">
        <Input id="newPassword" name="newPassword" type="password" minLength={12} required autoComplete="new-password" />
      </Field>
      <Field label="Repeat new password" htmlFor="confirmPassword">
        <Input id="confirmPassword" name="confirmPassword" type="password" minLength={12} required autoComplete="new-password" />
      </Field>
      <FormError error={error} />
      <DialogFooter>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Change password'}</Button>
      </DialogFooter>
    </form>
  )
}
