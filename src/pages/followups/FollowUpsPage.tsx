import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, CalendarCheck, CheckCircle2, Eye, MoreHorizontal, Plus, Search, Trash2, XCircle } from 'lucide-react'
import { useToast } from '@/context/ToastContext'
import { PageHeader } from '@/components/shared/PageHeader'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { StatCard } from '@/components/shared/StatCard'
import { DataPagination } from '@/components/shared/DataPagination'
import { ApiErrorState, ApiForbiddenState, ApiLoading } from '@/components/shared/ApiState'
import { FollowUpStatusBadge } from '@/components/phase3/StatusBadges'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ApiError } from '@/lib/api/client'
import { getApiErrorMessage } from '@/lib/api/errors'
import { listPatientsLookup, type LookupPatient } from '@/lib/api/lookups'
import {
  FOLLOW_UP_STATUSES,
  FOLLOW_UP_TYPES,
  createFollowUp,
  deleteFollowUp,
  getFollowUp,
  listFollowUps,
  updateFollowUp,
  type BackendFollowUp,
  type BackendFollowUpStatus,
  type BackendFollowUpType,
} from '@/lib/api/followups'

const PAGE_SIZE = 8

function todayInputValue(): string {
  const d = new Date()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function FollowUpsPage() {
  const { success, error } = useToast()
  const [items, setItems] = useState<BackendFollowUp[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [errorStatus, setErrorStatus] = useState<number | null>(null)
  const [nonce, setNonce] = useState(0)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)

  // Add dialog state
  const [addOpen, setAddOpen] = useState(false)
  const [patients, setPatients] = useState<LookupPatient[]>([])
  const [patientId, setPatientId] = useState('')
  const [date, setDate] = useState(todayInputValue())
  const [type, setType] = useState<BackendFollowUpType>('Consultation')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Detail dialog state
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detail, setDetail] = useState<BackendFollowUp | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // Delete confirm state
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError(null)
    setErrorStatus(null)
    listFollowUps({ page_size: 100 })
      .then((result) => {
        if (active) setItems(result.results)
      })
      .catch((err: unknown) => {
        if (!active) return
        if (err instanceof ApiError) {
          setLoadError(err.message)
          setErrorStatus(err.status)
        } else {
          setLoadError('Failed to load follow-ups.')
        }
        setItems([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [nonce])

  useEffect(() => {
    listPatientsLookup().then((result) => setPatients(result.results)).catch(() => setPatients([]))
  }, [])

  const refresh = () => setNonce((n) => n + 1)

  const pendingCount = items.filter((f) => f.status === 'Pending').length
  const upcomingCount = items.filter((f) => f.status === 'Upcoming').length
  const completedCount = items.filter((f) => f.status === 'Completed').length
  const missedCount = items.filter((f) => f.status === 'Missed').length

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((f) => {
      if (status !== 'all' && f.status !== status) return false
      if (!q) return true
      return (
        f.patient_name.toLowerCase().includes(q) ||
        (f.doctor_name ?? '').toLowerCase().includes(q) ||
        f.note.toLowerCase().includes(q) ||
        f.type.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q)
      )
    })
  }, [items, query, status])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const openAdd = () => {
    setPatientId('')
    setDate(todayInputValue())
    setType('Consultation')
    setNote('')
    setFormError(null)
    setAddOpen(true)
  }

  const saveFollowUp = async () => {
    if (!patientId) {
      setFormError('Patient is required.')
      return
    }
    if (!date) {
      setFormError('Follow-up date is required.')
      return
    }
    if (!note.trim()) {
      setFormError('Note is required.')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const created = await createFollowUp({
        patient: patientId,
        date,
        type,
        note: note.trim(),
      })
      success('Follow-up added', `${created.patient_name} scheduled for ${created.date}.`)
      setAddOpen(false)
      setPage(1)
      refresh()
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Failed to create follow-up.'))
    } finally {
      setSaving(false)
    }
  }

  const mark = async (f: BackendFollowUp, next: BackendFollowUpStatus) => {
    try {
      await updateFollowUp(f.id, { status: next })
      success('Follow-up updated', `${f.patient_name} marked as ${next}.`)
      refresh()
    } catch (err) {
      error('Update failed', getApiErrorMessage(err, 'Request failed.'))
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteFollowUp(id)
      success('Follow-up deleted', `${id} removed.`)
      setPendingDelete(null)
      refresh()
    } catch (err) {
      error('Delete failed', getApiErrorMessage(err, 'Request failed.'))
    }
  }

  const openDetail = async (id: string) => {
    setDetailId(id)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    try {
      const result = await getFollowUp(id)
      setDetail(result)
    } catch (err) {
      setDetailError(getApiErrorMessage(err, 'Failed to load follow-up.'))
    } finally {
      setDetailLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Follow-ups"
        description="Follow-up appointments and tasks"
        actions={<Button onClick={openAdd}><Plus className="mr-1 h-4 w-4" /> Add Follow-up</Button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={CalendarClock} label="Pending" value={pendingCount} hint="Awaiting confirmation" />
        <StatCard icon={CalendarCheck} label="Upcoming" value={upcomingCount} hint="Scheduled ahead" />
        <StatCard icon={CheckCircle2} label="Completed" value={completedCount} hint="Done" />
        <StatCard icon={XCircle} label="Missed" value={missedCount} hint="Did not attend" />
      </div>
      <Card>
        <CardContent className="flex flex-col gap-2 p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search by patient, doctor, note or type…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }} className="pl-9" aria-label="Search follow-ups" />
          </div>
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
            <SelectTrigger className="sm:w-[200px]" aria-label="Status filter"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {FOLLOW_UP_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>
      {loading ? (
        <ApiLoading label="Loading follow-ups…" />
      ) : errorStatus === 403 ? (
        <ApiForbiddenState message={loadError} />
      ) : loadError ? (
        <ApiErrorState message={loadError} onRetry={refresh} />
      ) : pageItems.length === 0 ? (
        <EmptyState title="No follow-ups found" description="Try adjusting search or status filter — or add a follow-up." />
      ) : (
        <Card>
          <CardContent className="p-2 sm:p-4">
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Patient</TableHead>
                    <TableHead>Doctor</TableHead>
                    <TableHead>Follow-up Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell className="whitespace-nowrap font-medium">
                        <button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => openDetail(f.id)}>
                          {f.patient_name}
                        </button>
                        <span className="block text-[11px] font-normal text-muted-foreground">{f.id}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{f.doctor_name || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap">{f.date}</TableCell>
                      <TableCell className="whitespace-nowrap">{f.type_display || f.type}</TableCell>
                      <TableCell className="max-w-[220px] truncate" title={f.note}>{f.note}</TableCell>
                      <TableCell><FollowUpStatusBadge status={f.status} /></TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions for ${f.patient_name}`}><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem className="cursor-pointer" onClick={() => openDetail(f.id)}>
                              <Eye className="mr-2 h-4 w-4" /> View details
                            </DropdownMenuItem>
                            <DropdownMenuItem className="cursor-pointer" onClick={() => mark(f, 'Completed')}>Mark completed</DropdownMenuItem>
                            <DropdownMenuItem className="cursor-pointer" onClick={() => mark(f, 'Missed')}>Mark missed</DropdownMenuItem>
                            <DropdownMenuItem className="cursor-pointer" onClick={() => mark(f, 'Upcoming')}>Move to upcoming</DropdownMenuItem>
                            <DropdownMenuItem className="cursor-pointer" onClick={() => mark(f, 'Pending')}>Reopen (Pending)</DropdownMenuItem>
                            <DropdownMenuItem className="cursor-pointer text-destructive focus:text-destructive" onClick={() => setPendingDelete(f.id)}>
                              <Trash2 className="mr-2 h-4 w-4" /> Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <DataPagination page={safePage} totalPages={totalPages} total={filtered.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </CardContent>
        </Card>
      )}

      {/* Add Follow-up dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Follow-up</DialogTitle></DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="fu-patient">Patient *</Label>
              <Select value={patientId} onValueChange={setPatientId}>
                <SelectTrigger id="fu-patient" aria-label="Patient"><SelectValue placeholder="Select a patient" /></SelectTrigger>
                <SelectContent>
                  {patients.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="fu-date">Follow-up Date *</Label>
                <Input id="fu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fu-type">Type</Label>
                <Select value={type} onValueChange={(v) => setType(v as BackendFollowUpType)}>
                  <SelectTrigger id="fu-type" aria-label="Follow-up type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FOLLOW_UP_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fu-note">Note *</Label>
              <Textarea id="fu-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason / instructions for the follow-up" rows={3} />
            </div>
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>Cancel</Button>
            <Button onClick={saveFollowUp} disabled={saving}>{saving ? 'Saving…' : 'Save Follow-up'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Follow-up detail dialog */}
      <Dialog open={detailId !== null} onOpenChange={(open) => { if (!open) setDetailId(null) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Follow-up details</DialogTitle></DialogHeader>
          <div className="py-2 text-sm">
            {detailLoading ? (
              <p className="text-muted-foreground">Loading follow-up…</p>
            ) : detailError ? (
              <p role="alert" className="text-destructive">{detailError}</p>
            ) : detail ? (
              <dl className="grid gap-2 sm:grid-cols-2">
                <div><dt className="text-xs uppercase text-muted-foreground">Patient</dt><dd className="font-medium">{detail.patient_name}</dd></div>
                <div><dt className="text-xs uppercase text-muted-foreground">Doctor</dt><dd>{detail.doctor_name || '—'}</dd></div>
                <div><dt className="text-xs uppercase text-muted-foreground">Follow-up Date</dt><dd>{detail.date}</dd></div>
                <div><dt className="text-xs uppercase text-muted-foreground">Type</dt><dd>{detail.type_display || detail.type}</dd></div>
                <div><dt className="text-xs uppercase text-muted-foreground">Status</dt><dd><FollowUpStatusBadge status={detail.status} /></dd></div>
                <div><dt className="text-xs uppercase text-muted-foreground">ID</dt><dd className="break-all text-xs">{detail.id}</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs uppercase text-muted-foreground">Note</dt><dd className="whitespace-pre-wrap">{detail.note}</dd></div>
              </dl>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailId(null)}>Close</Button>
            {detail && (
              <Button
                variant="destructive"
                onClick={() => {
                  setPendingDelete(detail.id)
                  setDetailId(null)
                }}
              >
                Delete
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm dialog */}
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => { if (!o) setPendingDelete(null) }}
        title="Delete follow-up?"
        description="This permanently removes the follow-up. This action cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => { if (pendingDelete) handleDelete(pendingDelete) }}
      />
    </div>
  )
}
