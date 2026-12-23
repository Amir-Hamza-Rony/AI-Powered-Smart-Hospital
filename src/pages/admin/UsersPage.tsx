import { useEffect, useState } from 'react'
import { Eye, Users as UsersIcon } from 'lucide-react'
import { useToast } from '@/context/ToastContext'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { ApiErrorState, ApiLoading } from '@/components/shared/ApiState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { USER_ROLES, listUsers, getUser, setUserActive } from '@/lib/api/users'
import type { BackendUser } from '@/lib/api/auth'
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

  return (
    <div className="space-y-4">
      <PageHeader
        title="Users"
        description={`${total} user${total === 1 ? '' : 's'} · admin-only management`}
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
                      <TableCell>{u.role}</TableCell>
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
              <div><dt className="text-muted-foreground">Role</dt><dd>{detail.role}</dd></div>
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
