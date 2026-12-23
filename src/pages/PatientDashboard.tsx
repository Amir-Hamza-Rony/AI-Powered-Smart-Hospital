import { useEffect, useState } from 'react'
import {
  CalendarCheck,
  CheckCircle2,
  FileCheck,
  FlaskConical,
  Hourglass,
  Receipt,
  Wallet,
} from 'lucide-react'
import { useAuth, useEffectiveRole } from '@/context/AuthContext'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { AppointmentStatusBadge } from '@/components/appointments/AppointmentStatusBadge'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatBDT } from '@/data/billing'
import { listAppointments, type BackendAppointment } from '@/lib/api/appointments'
import { listLabOrders, type BackendLabOrder } from '@/lib/api/laboratory'
import {
  getPatientBillingSummary,
  type BackendPatientBillingSummary,
} from '@/lib/api/billing'
import { formatTimeLabel } from '@/lib/time'

/**
 * Patient portal dashboard: ONLY the signed-in patient's own summary.
 * All three data sources are scoped server-side to the linked Patient profile
 * (appointments + lab orders via patient scoping, dues via /billing/me/summary/).
 * Hospital-wide totals are never requested or rendered here.
 */
export function PatientDashboard() {
  const { user } = useAuth()
  const { roleMeta } = useEffectiveRole()

  const [appointments, setAppointments] = useState<BackendAppointment[] | null>(null)
  const [labOrders, setLabOrders] = useState<BackendLabOrder[] | null>(null)
  const [billing, setBilling] = useState<BackendPatientBillingSummary | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    Promise.allSettled([
      listAppointments({ page_size: 100 }),
      listLabOrders({ page_size: 100 }),
      getPatientBillingSummary(),
    ]).then(([appts, labs, bill]) => {
      if (!active) return
      setAppointments(appts.status === 'fulfilled' ? appts.value.results : null)
      setLabOrders(labs.status === 'fulfilled' ? labs.value.results : null)
      setBilling(bill.status === 'fulfilled' ? bill.value : null)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  const myAppointments = appointments ?? []
  const pendingAppointments = myAppointments.filter((a) => a.status === 'Pending').length
  const completedAppointments = myAppointments.filter((a) => a.status === 'Completed').length

  const myLabOrders = labOrders ?? []
  const inProgressLabs = myLabOrders.filter(
    (o) => o.status === 'Pending' || o.status === 'Processing',
  ).length
  const readyLabs = myLabOrders.filter((o) => o.status === 'Ready' || o.status === 'Completed').length

  const unpaidInvoices = billing?.invoices ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={`Your personal summary — viewing as ${roleMeta.label}${user?.name ? ` (${user.name})` : ''}`}
      />

      {/* Own appointments */}
      <section aria-label="My appointments">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          My Appointments
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard
            icon={CalendarCheck}
            label="My Appointments"
            value={loading || !appointments ? '…' : myAppointments.length}
            hint="Your bookings only"
          />
          <StatCard
            icon={Hourglass}
            label="Pending"
            value={loading || !appointments ? '…' : pendingAppointments}
            hint="Awaiting confirmation"
          />
          <StatCard
            icon={CheckCircle2}
            label="Completed"
            value={loading || !appointments ? '…' : completedAppointments}
            hint="Finished visits"
          />
        </div>
        <Card className="mt-3">
          <CardHeader>
            <CardTitle className="text-base">My Appointment Schedule</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading your appointments…</p>
            ) : !appointments ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Appointments unavailable.</p>
            ) : myAppointments.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No appointments booked yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {myAppointments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {a.date} · {formatTimeLabel(a.time)} — {a.doctor_name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {a.specialty || a.type}
                        {a.reason ? ` · ${a.reason}` : ''}
                      </p>
                    </div>
                    <AppointmentStatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Own lab reports */}
      <section aria-label="My lab reports">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          My Lab Reports
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard
            icon={FlaskConical}
            label="My Lab Orders"
            value={loading || !labOrders ? '…' : myLabOrders.length}
            hint="Your orders only"
          />
          <StatCard
            icon={Hourglass}
            label="In Progress"
            value={loading || !labOrders ? '…' : inProgressLabs}
            hint="Pending or processing"
          />
          <StatCard
            icon={FileCheck}
            label="Ready Reports"
            value={loading || !labOrders ? '…' : readyLabs}
            hint="Ready or completed"
          />
        </div>
        <Card className="mt-3">
          <CardHeader>
            <CardTitle className="text-base">My Lab Orders</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading your lab orders…</p>
            ) : !labOrders ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Lab reports unavailable.</p>
            ) : myLabOrders.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No lab orders yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {myLabOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {o.items.map((i) => i.test_name).join(', ') || 'Lab order'}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {o.order_date} · {o.doctor_name} · {o.priority}
                      </p>
                    </div>
                    <Badge>{o.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Own dues */}
      <section aria-label="My outstanding dues">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          My Outstanding Dues
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard
            icon={Wallet}
            label="My Outstanding Dues"
            value={loading || !billing ? '…' : formatBDT(Number(billing.outstanding_dues))}
            hint="Your unpaid balance"
          />
          <StatCard
            icon={Receipt}
            label="Unpaid Invoices"
            value={loading || !billing ? '…' : billing.unpaid_invoices}
            hint="Your open invoices"
          />
          <StatCard
            icon={Receipt}
            label="My Invoices"
            value={loading || !billing ? '…' : billing.total_invoices}
            hint="Your billing history"
          />
        </div>
        <Card className="mt-3">
          <CardHeader>
            <CardTitle className="text-base">My Unpaid Invoices</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading your dues…</p>
            ) : !billing ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Billing summary unavailable.</p>
            ) : unpaidInvoices.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No outstanding dues.</p>
            ) : (
              <ul className="divide-y divide-border">
                {unpaidInvoices.map((inv) => (
                  <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{inv.invoice_number}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        Issued {inv.issue_date} · Due {inv.due_date}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">{formatBDT(Number(inv.due_amount))}</p>
                      <p className="text-xs text-muted-foreground">{inv.status}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
