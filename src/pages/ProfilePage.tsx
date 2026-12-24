import { useEffect, useState } from 'react'
import { useToast } from '@/context/ToastContext'
import { PageHeader } from '@/components/shared/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { getCurrentUser, updateCurrentUser, changePassword, type BackendUser } from '@/lib/api/auth'
import { getApiErrorMessage } from '@/lib/api/errors'
import { formatDepartmentLabel, formatRoleLabel } from '@/lib/format'
import { ApiError } from '@/lib/api/client'

type EditState = { first_name: string; last_name: string; phone: string }

export function ProfilePage() {
  const { success, error } = useToast()
  const [profile, setProfile] = useState<BackendUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Edit profile form
  const [edit, setEdit] = useState<EditState>({ first_name: '', last_name: '', phone: '' })
  const [editSaving, setEditSaving] = useState(false)

  // Change password form
  const [currentPw, setCurrentPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwSaving, setPwSaving] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError(null)
    getCurrentUser()
      .then((me) => {
        if (!active) return
        setProfile(me)
        setEdit({ first_name: me.first_name, last_name: me.last_name, phone: me.phone })
      })
      .catch((err: unknown) => {
        if (!active) return
        setLoadError(err instanceof ApiError ? err.message : 'Failed to load profile.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  if (loading) {
    return <div className="p-8 text-sm text-muted-foreground">Loading profile…</div>
  }
  if (loadError || !profile) {
    return (
      <div className="space-y-4">
        <PageHeader title="Profile" />
        <p role="alert" className="text-sm text-destructive">{loadError ?? 'Profile unavailable.'}</p>
      </div>
    )
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setEditSaving(true)
    try {
      const updated = await updateCurrentUser({
        first_name: edit.first_name,
        last_name: edit.last_name,
        phone: edit.phone,
      })
      setProfile(updated)
      success('Profile updated', `${updated.name} saved.`)
    } catch (err) {
      error('Update failed', getApiErrorMessage(err, 'Request failed.'))
    } finally {
      setEditSaving(false)
    }
  }

  const changePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPw !== confirmPw) {
      error('Password mismatch', 'New password and confirmation must match.')
      return
    }
    setPwSaving(true)
    try {
      await changePassword({ current_password: currentPw, new_password: newPw })
      success('Password changed', 'Use the new password next time you sign in.')
      setCurrentPw('')
      setNewPw('')
      setConfirmPw('')
    } catch (err) {
      error('Password change failed', getApiErrorMessage(err, 'Request failed.'))
    } finally {
      setPwSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Profile" description="Your account details and role extras." />

      <Card>
        <CardHeader><CardTitle className="text-base">Profile</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Name</span><strong>{profile.name}</strong></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Email</span><strong>{profile.email}</strong></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Role</span><strong>{formatRoleLabel(profile.role)}</strong></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Phone</span><strong>{profile.phone || '—'}</strong></div>
          {profile.role === 'DOCTOR' && (
            <>
              <div className="flex justify-between"><span className="text-muted-foreground">Specialty</span><strong>{profile.specialization || '—'}</strong></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Department</span><strong>{profile.department ? formatDepartmentLabel(profile.department) : '—'}</strong></div>
            </>
          )}
          <p className="text-xs text-muted-foreground">Photo/avatar is not supported by the account model.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Edit Profile</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="pf-first">First name</Label>
              <Input id="pf-first" value={edit.first_name} onChange={(e) => setEdit((p) => ({ ...p, first_name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-last">Last name</Label>
              <Input id="pf-last" value={edit.last_name} onChange={(e) => setEdit((p) => ({ ...p, last_name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-phone">Phone</Label>
              <Input id="pf-phone" value={edit.phone} onChange={(e) => setEdit((p) => ({ ...p, phone: e.target.value }))} />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={editSaving}>{editSaving ? 'Saving…' : 'Save Changes'}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Change Password</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={changePasswordSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="pw-current">Current password</Label>
              <Input id="pw-current" type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw-new">New password</Label>
              <Input id="pw-new" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw-confirm">Confirm new password</Label>
              <Input id="pw-confirm" type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={pwSaving}>{pwSaving ? 'Saving…' : 'Change Password'}</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
