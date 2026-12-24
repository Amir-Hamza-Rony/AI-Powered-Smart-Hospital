import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search, Trash2 } from 'lucide-react'
import { MEDICINE_CATEGORIES, DOSAGE_FORMS } from '@/data/phase3'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState } from '@/components/shared/EmptyState'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { DataPagination } from '@/components/shared/DataPagination'
import { ApiErrorState, ApiForbiddenState, ApiLoading } from '@/components/shared/ApiState'
import { deleteMedicine, listBatches, listMedicines } from '@/lib/api/pharmacy'
import { toMedicine } from '@/lib/api/adapters'
import { canManageInventory, useApiList } from '@/lib/api/hooks'
import { getApiErrorMessage } from '@/lib/api/errors'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const PAGE_SIZE = 10

export function MedicinesPage() {
  const { user } = useAuth()
  const { success, error } = useToast()
  const manageable = canManageInventory(user?.role ?? null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [form, setForm] = useState('all')
  const [status, setStatus] = useState('all')
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)

  // Map medicine id -> first batch id (for View/Edit links). Batches are
  // optional for the directory; missing mappings just hide the links.
  const [batchByMedicine, setBatchByMedicine] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    let active = true
    listBatches({ page_size: 100 })
      .then((page) => {
        if (!active) return
        const map = new Map<string, string>()
        for (const b of page.results) {
          if (!map.has(b.medicine)) map.set(b.medicine, b.id)
        }
        setBatchByMedicine(map)
      })
      .catch(() => { /* batches are optional for the directory links */ })
    return () => { active = false }
  }, [])

  // Backend supports category + active/low-stock filters; dosage form is
  // applied to the loaded page since the API has no form filter.
  const list = useApiList(
    ({ page, page_size }) =>
      listMedicines({
        search: query.trim() || undefined,
        category: category !== 'all' ? category : undefined,
        is_active: status === 'Discontinued' ? false : status === 'Available' || status === 'Low Stock' ? true : undefined,
        low_stock: status === 'Low Stock' ? true : undefined,
        page,
        page_size,
      }),
    [query, category, status],
    PAGE_SIZE,
  )

  const reset = () => list.setPage(1)
  const medicines = list.items.map(toMedicine).filter((m) => {
    if (form !== 'all' && m.dosageForm !== form) return false
    if (status === 'Available' && m.status !== 'Available') return false
    return true
  })

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteMedicine(deleteTarget.id)
      success('Medicine deleted', `${deleteTarget.name} removed.`)
      list.refresh()
    } catch (err) {
      error('Delete failed', getApiErrorMessage(err, 'Request failed.'))
    } finally {
      setDeleteTarget(null)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Medicines"
        description={`${list.total} medicines in directory`}
        actions={manageable ? <Button asChild><Link to="/pharmacy/inventory/new"><Plus className="mr-1 h-4 w-4" /> Add Medicine</Link></Button> : undefined}
      />
      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search by name, generic or manufacturer…" value={query} onChange={(e) => { setQuery(e.target.value); reset() }} className="pl-9" aria-label="Search medicines" />
          </div>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            <Select value={category} onValueChange={(v) => { setCategory(v); reset() }}>
              <SelectTrigger aria-label="Category filter"><SelectValue placeholder="Category" /></SelectTrigger>
              <SelectContent><SelectItem value="all">All categories</SelectItem>{MEDICINE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={form} onValueChange={(v) => { setForm(v); reset() }}>
              <SelectTrigger aria-label="Form filter"><SelectValue placeholder="Form" /></SelectTrigger>
              <SelectContent><SelectItem value="all">All forms</SelectItem>{DOSAGE_FORMS.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={status} onValueChange={(v) => { setStatus(v); reset() }}>
              <SelectTrigger aria-label="Status filter"><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent><SelectItem value="all">All statuses</SelectItem>{['Available', 'Low Stock', 'Discontinued'].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>
      {list.loading ? (
        <ApiLoading label="Loading medicines…" />
      ) : list.errorStatus === 403 ? (
        <ApiForbiddenState message={list.error} />
      ) : list.error ? (
        <ApiErrorState message={list.error} onRetry={list.refresh} />
      ) : medicines.length === 0 ? (
        <EmptyState title="No medicines found" description="Try adjusting search or filters." />
      ) : (
        <Card>
          <CardContent className="p-2 sm:p-4">
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Medicine</TableHead>
                    <TableHead>Generic</TableHead>
                    <TableHead>Strength</TableHead>
                    <TableHead>Form</TableHead>
                    <TableHead>Manufacturer</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Rx Req.</TableHead>
                    <TableHead>Status</TableHead>
                    {manageable && <TableHead className="text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {medicines.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="font-medium">{m.name}</TableCell>
                      <TableCell>{m.genericName}</TableCell>
                      <TableCell className="whitespace-nowrap">{m.strength}</TableCell>
                      <TableCell><Badge variant="outline">{m.dosageForm}</Badge></TableCell>
                      <TableCell>{m.manufacturer}</TableCell>
                      <TableCell>{m.category}</TableCell>
                      <TableCell>{m.prescriptionRequired ? 'Yes' : 'No'}</TableCell>
                      <TableCell><Badge variant={m.status === 'Available' ? 'secondary' : m.status === 'Low Stock' ? 'default' : 'destructive'} className="whitespace-nowrap">{m.status}</Badge></TableCell>
                      {manageable && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {batchByMedicine.get(m.id) && (
                              <Button variant="ghost" size="sm" asChild>
                                <Link to={`/pharmacy/inventory/${batchByMedicine.get(m.id)}`}>View</Link>
                              </Button>
                            )}
                            {batchByMedicine.get(m.id) && (
                              <Button variant="outline" size="sm" asChild>
                                <Link to={`/pharmacy/inventory/${batchByMedicine.get(m.id)}/edit`}>Edit</Link>
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                              aria-label={`Delete ${m.name}`}
                              onClick={() => setDeleteTarget({ id: m.id, name: m.name })}
                            >
                              <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <DataPagination page={list.page} totalPages={list.totalPages} total={list.total} pageSize={PAGE_SIZE} onPageChange={list.setPage} />
          </CardContent>
        </Card>
      )}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}
        title={`Delete medicine ${deleteTarget?.name ?? ''}?`}
        description="This permanently removes the medicine from the catalog. Medicines used in dispensing records cannot be deleted."
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
      />
    </div>
  )
}
