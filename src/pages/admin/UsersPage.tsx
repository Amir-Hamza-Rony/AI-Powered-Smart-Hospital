import { useEffect, useState } from 'react'
import { Eye, Plus, Users as UsersIcon } from 'lucide-react'
import { useToast } from '@/context/ToastContext'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { ApiErrorState, ApiLoading } from '@/components/shared/ApiState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { USER_ROLES, createUser, listUsers, getUser, setUserActive } from '@/lib/api/users'
import { formatRoleLabel } from '@/lib/format'
import type { BackendUser } from '@/lib/api/auth'
import type { UserRole } from '@/lib/api/users'
import { ApiError } from '@/lib/api/client'
import { getApiErrorMessage } from '@/lib/api/errors'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'

export function UsersPage() {
  const { success, error } = useToast()
  const [users, setUsers] = useState<BackendUser[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  // Detail dialog
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detail, setDetail] = useState<BackendUser | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // Toggle state
  const [toggling, setToggling] = useState<string | null>(null)

  // Create user dialog state
  const [createOpen, setCreateOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    role: 'DOCTOR' as UserRole,
  })
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError(null)
    listUsers({ page_size: 100 })
      .then((result) => {
        if (!active) return
        setUsers(result.results)
      })
      .catch((err: unknown) => {
        if (!active) return
        setLoadError(err instanceof ApiError ? err.message : 'Failed to load users.')
        setUsers([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [nonce])

  const refresh = () => setNonce((n) => n + 1)

  const counts = USER_ROLES.map((role) => ({
    role,
    count: users.filter((u) => u.role === role).length,
  }))
  const total = users.length

  const toggleActive = async (u: BackendUser) => {
    setToggling(u.id)
    try {
      const updated = await setUserActive(u.id, !u.is_active)
      success('User updated', `${updated.name} is now ${updated.is_active ? 'active' : 'inactive'}.`)
      refresh()
    } catch (err) {
      error('Update failed', getApiErrorMessage(err, 'Request failed.'))
    } finally {
      setToggling(null)
    }
  }

  const openDetail = async (id: string) => {
    setDetailId(id)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    try {
      const result = await getUser(id)
      setDetail(result)
    } catch (err) {
      setDetailError(getApiErrorMessage(err, 'Failed to load user.'))
    } finally {
      setDetailLoading(false)
    }
  }

  const setFormField = (key: keyof typeof form, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const submitCreate = async () => {
    setFormError(null)
    if (!form.first_name.trim() || !form.last_name.trim() ||
        !form.email.trim() || !form.password) {
      setFormError('First name, last name, email and password are required.')
      return
    }
    setCreating(true)
    try {
      await createUser({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        password: form.password,
        role: form.role,
        is_active: true,
      })
      success('User created', `${form.first_name} ${form.last_name} was created.`)
      setCreateOpen(false)
      refresh()
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Failed to create user.'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Users"
        description={`${total} user${total === 1 ? '' : 's'} · admin-only management`}
        actions={<Button onClick={() => setCreateOpen(true)}><Plus className="mr-1 h-4 w-4" /> Add User</Button>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={UsersIcon} label="Total" value={total} hint="All roles" />
        {counts.map(({ role, count }) => (
          <StatCard key={role} icon={UsersIcon} label={role.replace('_', ' ')} value={count} hint="count" />
        ))}
      </div>

      {loading ? (
        <ApiLoading label="Loading users…" />
      ) : loadError ? (
        <ApiErrorState message={loadError} onRetry={refresh} />
      ) : (
        <Card>
          <CardContent className="p-2 sm:p-4">
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">{u.name}</TableCell>
                      <TableCell>{u.email}</TableCell>
                      <TableCell>{formatRoleLabel(u.role)}</TableCell>
                      <TableCell>
                        <Badge variant={u.is_active ? 'default' : 'outline'}>
                          {u.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openDetail(u.id)}>
                            <Eye className="mr-1 h-3.5 w-3.5" /> View
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={toggling === u.id}
                            onClick={() => toggleActive(u)}
                          >
                            {u.is_active ? 'Deactivate' : 'Reactivate'}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {users.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-sm text-muted-foreground">No users found.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Create user dialog */}
      <Dialog open={createOpen} onOpenChange={(open) => { if (!open) setCreateOpen(false) }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Create User</DialogTitle>
            <DialogDescription>Create an account with an explicit role.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>First name *</Label>
                <Input value={form.first_name} onChange={(e) => setFormField('first_name', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Last name *</Label>
                <Input value={form.last_name} onChange={(e) => setFormField('last_name', e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Email *</Label>
              <Input type="email" value={form.email} onChange={(e) => setFormField('email', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Phone (optional)</Label>
              <Input value={form.phone} onChange={(e) => setFormField('phone', e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Role</Label>
                <Select value={form.role} onValueChange={(v) => setForm((prev) => ({ ...prev, role: v as UserRole }))}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {USER_ROLES.map((r) => <SelectItem key={r} value={r}>{r.replace('_', ' ')}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Password *</Label>
                <Input type="password" value={form.password} onChange={(e) => setFormField('password', e.target.value)} />
              </div>
            </div>
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={submitCreate} disabled={creating}>{creating ? 'Creating…' : 'Create User'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail dialog */}
      <Dialog open={detailId !== null} onOpenChange={(open) => { if (!open) setDetailId(null) }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>User {detail?.id}</DialogTitle>
            <DialogDescription>Live account details.</DialogDescription>
          </DialogHeader>
          {detailLoading ? (
            <p className="text-sm text-muted-foreground">Loading user…</p>
          ) : detailError ? (
            <p role="alert" className="text-sm text-destructive">{detailError}</p>
          ) : detail ? (
            <dl className="grid gap-2 text-sm">
              <div><dt className="text-muted-foreground">Name</dt><dd>{detail.name}</dd></div>
              <div><dt className="text-muted-foreground">Email</dt><dd>{detail.email}</dd></div>
              <div><dt className="text-muted-foreground">Role</dt><dd>{formatRoleLabel(detail.role)}</dd></div>
              <div><dt className="text-muted-foreground">Status</dt><dd>{detail.is_active ? 'Active' : 'Inactive'}</dd></div>
              <div><dt className="text-muted-foreground">Phone</dt><dd>{detail.phone || '—'}</dd></div>
              <div><dt className="text-muted-foreground">Joined</dt><dd>{detail.date_joined.slice(0, 10)}</dd></div>
            </dl>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailId(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
