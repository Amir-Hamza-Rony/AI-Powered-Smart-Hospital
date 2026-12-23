import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArcElement, Chart as ChartJS, Legend, Tooltip } from 'chart.js'
import { Doughnut } from 'react-chartjs-2'
import {
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  Hourglass,
  Users,
  XCircle,
  FileText,
  FlaskConical,
  Package,
  BellRing,
  Banknote,
  Wallet,
  Receipt,
  Sparkles,
  UserX,
  AlertTriangle,
} from 'lucide-react'
import { useEffectiveRole } from '@/context/AuthContext'
import { PatientDashboard } from '@/pages/PatientDashboard'
import { useTheme } from '@/context/ThemeContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { StatCard } from '@/components/shared/StatCard'
import { AppointmentStatusBadge } from '@/components/appointments/AppointmentStatusBadge'
import { formatBDT } from '@/data/billing'
import { AIActivityStatusBadge } from '@/components/ai/AIBadges'
import { listAIInsights, listNoShowPredictions, type BackendAIInsight } from '@/lib/api/ai'
import { listPatients } from '@/lib/api/patients'
import { listAppointments, type BackendAppointment } from '@/lib/api/appointments'
import { listPrescriptions } from '@/lib/api/prescriptions'
import { listLabOrders } from '@/lib/api/laboratory'
import { listMedicines } from '@/lib/api/pharmacy'
import { listInvoices, listPayments } from '@/lib/api/billing'
import { type Page } from '@/lib/api/common'
import { useAutomationStore } from '@/store/AutomationStore'

ChartJS.register(ArcElement, Tooltip, Legend)

const PAGE_SIZE = 100

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Fetch every page of a paginated list until `results.length >= count`. */
async function fetchAll<T>(pageFn: (page: number) => Promise<Page<T>>): Promise<T[]> {
  const out: T[] = []
  let page = 1
  let count = 0
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const p = await pageFn(page)
    count = p.count
    out.push(...p.results)
    if (out.length >= count) break
    page += 1
  }
  return out
}

/** Run a fetch, returning null on failure instead of rejecting. */
async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn()
  } catch {
    return null
  }
}

export function DashboardPage() {
  const { role } = useEffectiveRole()
  if (role === 'patient') return <PatientDashboard />
  return <StaffDashboard />
}

function StaffDashboard() {
  const { role, roleMeta } = useEffectiveRole()
  const { mode, resolved } = useTheme()
  const canSeeBilling = ['admin', 'doctor', 'nurse', 'receptionist', 'pharmacist'].includes(role)
  const canSeeAI = ['admin', 'doctor', 'nurse', 'receptionist'].includes(role)

  const [dash, setDash] = useState<{
    patients: { total: number; active: number; critical: number } | null
    appointments: {
      today: number
      pending: number
      completed: number
      cancelled: number
      confirmed: number
      list: BackendAppointment[]
    } | null
    prescriptions: { active: number } | null
    lab: { pending: number; ready: number } | null
    pharmacy: { lowStock: number; nearExpiry: number } | null
    billing: {
      todaysRevenue: number
      pendingPayments: number
      outstandingDues: number
      recent: { id: string; patientName: string; invoiceId: string; paymentMethod: string; amount: number; status: string }[]
    } | null
  }>({
    patients: null,
    appointments: null,
    prescriptions: null,
    lab: null,
    pharmacy: null,
    billing: null,
  })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const today = todayStr()

    ;(async () => {
      const [
        patients,
        appointments,
        prescriptions,
        lab,
        pharmacy,
        billing,
      ] = await Promise.all([
        (async () => {
          const [totalPage, activePage, criticalPage] = await Promise.all([
            listPatients({ page_size: 1 }),
            listPatients({ status: 'Active', page_size: 1 }),
            listPatients({ status: 'Critical', page_size: 1 }),
          ])
          return { total: totalPage.count, active: activePage.count, critical: criticalPage.count }
        })(),
        (async () => {
          const [todayPage, pendingPage, completedPage, cancelledPage, confirmedPage] =
            await Promise.all([
              listAppointments({ date: today, page_size: 1 }),
              listAppointments({ status: 'Pending', page_size: 1 }),
              listAppointments({ status: 'Completed', page_size: 1 }),
              listAppointments({ status: 'Cancelled', page_size: 1 }),
              listAppointments({ status: 'Confirmed', page_size: 1 }),
            ])
          const todayPageFull = await listAppointments({ date: today, page_size: PAGE_SIZE })
          return {
            today: todayPage.count,
            pending: pendingPage.count,
            completed: completedPage.count,
            cancelled: cancelledPage.count,
            confirmed: confirmedPage.count,
            list: todayPageFull.results,
          }
        })(),
        safe(async () => {
          const page = await listPrescriptions({ status: 'Active', page_size: 1 })
          return { active: page.count }
        }),
        safe(async () => {
          const [pendingPage, readyPage] = await Promise.all([
            listLabOrders({ status: 'Pending', page_size: 1 }),
            listLabOrders({ status: 'Ready', page_size: 1 }),
          ])
          return { pending: pendingPage.count, ready: readyPage.count }
        }),
        safe(async () => {
          const medicines = await fetchAll((p) => listMedicines({ page_size: PAGE_SIZE, page: p }))
          return {
            lowStock: medicines.filter((m) => m.stock_status === 'Low Stock').length,
            nearExpiry: medicines.filter((m) => m.stock_status === 'Near Expiry').length,
          }
        }),
        safe(async () => {
          const [invoices, payments] = await Promise.all([
            fetchAll((p) => listInvoices({ page_size: PAGE_SIZE, page: p })),
            fetchAll((p) => listPayments({ page_size: PAGE_SIZE, page: p })),
          ])
          const todaysRevenue = payments
            .filter((p) => p.status === 'Completed' && p.payment_date === today)
            .reduce((s, p) => s + parseFloat(p.amount), 0)
          const pendingPayments = invoices
            .filter((i) => i.status === 'Pending')
            .reduce((s, i) => s + parseFloat(i.due_amount), 0)
          const outstandingDues = invoices
            .filter((i) => i.status !== 'Paid' && i.status !== 'Cancelled')
            .reduce((s, i) => s + parseFloat(i.due_amount), 0)
          const recent = payments.slice(0, 4).map((p) => ({
            id: p.id,
            patientName: p.patient_name,
            invoiceId: p.invoice_number,
            paymentMethod: p.payment_method,
            amount: parseFloat(p.amount),
            status: p.status,
          }))
          return { todaysRevenue, pendingPayments, outstandingDues, recent }
        }),
      ])

      if (!active) return
      setDash({ patients, appointments, prescriptions, lab, pharmacy, billing })
      setLoading(false)
    })().catch(() => {
      if (active) setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  const patients = dash.patients
  const appointments = dash.appointments
  const prescriptions = dash.prescriptions
  const lab = dash.lab
  const pharmacy = dash.pharmacy
  const billing = dash.billing

  const todaysAppointments = appointments?.list ?? []
  const chartData = appointments
    ? [appointments.confirmed, appointments.pending, appointments.completed, appointments.cancelled]
    : [0, 0, 0, 0]

  // Live AI summary (AI-02): persisted insights + no-show predictions, no mock data.
  const [aiInsights, setAiInsights] = useState<BackendAIInsight[]>([])
  const [aiInsightTotal, setAiInsightTotal] = useState(0)
  const [aiHighRisk, setAiHighRisk] = useState(0)
  const [aiAtRiskAppointments, setAiAtRiskAppointments] = useState(0)
  const [aiLoading, setAiLoading] = useState(true)
  const [aiAvailable, setAiAvailable] = useState(true)

  useEffect(() => {
    let active = true
    if (!canSeeAI) {
      setAiLoading(false)
      return
    }
    Promise.all([listAIInsights({ page_size: 5 }), listNoShowPredictions()])
      .then(([page, predictions]) => {
        if (!active) return
        setAiInsights(page.results)
        setAiInsightTotal(page.count)
        setAiHighRisk(predictions.filter((p) => p.riskLevel === 'High').length)
        setAiAtRiskAppointments(predictions.filter((p) => p.riskLevel !== 'Low').length)
        setAiAvailable(true)
      })
      .catch(() => {
        if (!active) return
        setAiInsights([])
        setAiAvailable(false)
      })
      .finally(() => {
        if (active) setAiLoading(false)
      })
    return () => {
      active = false
    }
  }, [canSeeAI])

  const aiPendingReviews = aiInsights.filter((i) => i.review_status === 'Pending Review').length

  const { reminders, labAlerts, stockAlerts, queue, events } = useAutomationStore()
  const upcomingReminders = reminders.filter((r) => r.status === 'Scheduled' || r.status === 'Pending').length
  const criticalStock = stockAlerts.filter((s) => !s.resolved && s.status === 'Critical').length
  const readyLabAlerts = labAlerts.filter((l) => l.status === 'Ready')
  const waitingQueue = queue.filter((q) => q.status === 'Waiting')
  const currentSerial = [...queue].reverse().find((q) => q.status === 'Called')?.serial ?? '—'
  const recentAutomationEvents = events.slice(0, 3)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Hospital overview — viewing as <strong>{roleMeta.label}</strong> · theme{' '}
            <strong>
              {mode} ({resolved})
            </strong>
          </p>
        </div>
      </div>

      {/* Patient statistics */}
      <section aria-label="Patient statistics">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Patients</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard
            icon={Users}
            label="Total Patients"
            value={loading || !patients ? '…' : patients.total}
            hint={patients ? `${patients.active} active` : 'unavailable'}
          />
          <StatCard
            icon={AlertTriangle}
            label="Critical Patients"
            value={loading || !patients ? '…' : patients.critical}
            hint="Requires immediate attention"
          />
          <StatCard
            icon={CheckCircle2}
            label="Active Patients"
            value={loading || !patients ? '…' : patients.active}
            hint="Currently under care"
          />
        </div>
      </section>

      {/* Appointment statistics */}
      <section aria-label="Appointment statistics">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Appointments</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            icon={CalendarCheck}
            label="Today's Appointments"
            value={loading || !appointments ? '…' : appointments.today}
            hint={appointments ? todayStr() : 'unavailable'}
          />
          <StatCard
            icon={Hourglass}
            label="Pending"
            value={loading || !appointments ? '…' : appointments.pending}
            hint="Awaiting confirmation"
          />
          <StatCard
            icon={CheckCircle2}
            label="Completed"
            value={loading || !appointments ? '…' : appointments.completed}
            hint="Finished visits"
          />
          <StatCard
            icon={XCircle}
            label="Cancelled"
            value={loading || !appointments ? '…' : appointments.cancelled}
            hint="Terminal state"
          />
        </div>
      </section>

      {/* Prescriptions · Lab · Pharmacy statistics (additive) */}
      <section aria-label="Prescriptions, lab and pharmacy statistics">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Prescriptions · Lab · Pharmacy</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Link to="/prescriptions">
            <StatCard
              icon={FileText}
              label="Active Prescriptions"
              value={loading || !prescriptions ? '…' : prescriptions.active}
              hint="Currently active"
            />
          </Link>
          <Link to="/lab">
            <StatCard
              icon={FlaskConical}
              label="Pending Lab Orders"
              value={loading || !lab ? '…' : lab.pending}
              hint={lab ? `${lab.ready} ready` : 'unavailable'}
            />
          </Link>
          <Link to="/lab">
            <StatCard
              icon={FlaskConical}
              label="Ready Reports"
              value={loading || !lab ? '…' : lab.ready}
              hint="Awaiting delivery"
            />
          </Link>
          <Link to="/pharmacy/alerts">
            <StatCard
              icon={Package}
              label="Low Stock"
              value={loading || !pharmacy ? '…' : pharmacy.lowStock}
              hint="Reorder soon"
            />
          </Link>
          <Link to="/pharmacy/alerts">
            <StatCard
              icon={BellRing}
              label="Near Expiry"
              value={loading || !pharmacy ? '…' : pharmacy.nearExpiry}
              hint="Check batches"
            />
          </Link>
        </div>
      </section>

      {/* Billing / financial summary (Phase 4, additive) */}
      {canSeeBilling && (
      <section aria-label="Billing summary">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Billing & Finance</h2>
          <Link to="/billing" className="text-xs font-medium text-primary hover:underline">
            Open billing →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Link to="/billing">
            <StatCard
              icon={Banknote}
              label="Today's Revenue"
              value={loading || !billing ? '…' : formatBDT(billing.todaysRevenue)}
              hint={todayStr()}
            />
          </Link>
          <Link to="/billing/payments">
            <StatCard
              icon={Hourglass}
              label="Pending Payments"
              value={loading || !billing ? '…' : formatBDT(billing.pendingPayments)}
              hint="Awaiting collection"
            />
          </Link>
          <Link to="/billing/dues">
            <StatCard
              icon={Wallet}
              label="Outstanding Dues"
              value={loading || !billing ? '…' : formatBDT(billing.outstandingDues)}
              hint="Across open invoices"
            />
          </Link>
        </div>
        <Card className="mt-3">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Receipt className="h-4 w-4" /> Recent Transactions
            </CardTitle>
            <Button size="sm" variant="outline" asChild>
              <Link to="/billing/payments">View all</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {loading || !billing ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading transactions…</p>
            ) : billing.recent.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No transactions yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {billing.recent.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <Link to={`/billing/invoices/${t.invoiceId}`} className="font-medium hover:text-primary hover:underline">
                        {t.id} — {t.patientName}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {t.invoiceId} · {t.paymentMethod} · {formatBDT(t.amount)}
                      </p>
                    </div>
                    <Badge>{t.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
      )}

      {/* AI Intelligence summary (Phase 5, additive) */}
      {canSeeAI && (
      <section aria-label="AI insights summary">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">AI Insights</h2>
          <Link to="/ai" className="text-xs font-medium text-primary hover:underline">
            Open AI hub →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Link to="/ai/symptom-checker"><StatCard icon={AlertTriangle} label="High-Risk Cases" value={aiLoading ? '…' : aiHighRisk} hint="High no-show risk" /></Link>
          <Link to="/ai/prescription-advisory"><StatCard icon={FileText} label="Prescription Reviews" value={aiLoading ? '…' : aiPendingReviews} hint="Pending sign-off (recent)" /></Link>
          <Link to="/ai/no-show-prediction"><StatCard icon={UserX} label="High-Risk Appointments" value={aiLoading ? '…' : aiAtRiskAppointments} hint="Medium + high risk" /></Link>
          <Link to="/ai/activity"><StatCard icon={Sparkles} label="AI Queries" value={aiLoading ? '…' : aiInsightTotal} hint="Persisted insights" /></Link>
        </div>
        <Card className="mt-3">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4" /> Recent AI Activity
            </CardTitle>
            <Button size="sm" variant="outline" asChild>
              <Link to="/ai/activity">View all</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {aiLoading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading live AI activity…</p>
            ) : !aiAvailable ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                AI service unavailable — open the AI hub to retry.
              </p>
            ) : aiInsights.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No AI activity yet — run an assessment from the AI hub.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {aiInsights.slice(0, 3).map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{a.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {a.module} · {a.requested_by_email ?? '—'} · {a.created_at.slice(0, 16).replace('T', ' ')}
                      </p>
                    </div>
                    <AIActivityStatusBadge
                      status={a.review_status === 'Reviewed' ? 'Reviewed' : a.review_status === 'Completed' ? 'Completed' : 'Pending Review'}
                    />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
      )}

      {/* Automation & real-time operations summary (Phase 6, additive) */}
      <section aria-label="Automation summary">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Automation & Real-Time Operations</h2>
          <Link to="/automation" className="text-xs font-medium text-primary hover:underline">
            Open automation →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Link to="/automation/reminders"><StatCard icon={CalendarClock} label="Upcoming Reminders" value={upcomingReminders} hint="Scheduled + pending" /></Link>
          <Link to="/automation/stock-alerts"><StatCard icon={Package} label="Critical Stock" value={criticalStock} hint="Needs reorder" /></Link>
          <Link to="/automation/lab-alerts"><StatCard icon={FlaskConical} label="Reports Ready" value={readyLabAlerts.length} hint="Awaiting review" /></Link>
          <Link to="/automation/queue"><StatCard icon={Users} label="Waiting in Queue" value={waitingQueue.length} hint={`Now serving ${currentSerial}`} /></Link>
        </div>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Recent Lab Alerts</CardTitle>
              <Button size="sm" variant="outline" asChild>
                <Link to="/automation/lab-alerts">View all</Link>
              </Button>
            </CardHeader>
            <CardContent>
              {readyLabAlerts.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">No reports awaiting review.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {readyLabAlerts.slice(0, 3).map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {l.labOrderId} — {l.test}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {l.patientName} · {l.orderedBy}
                        </p>
                      </div>
                      <Badge>{l.status}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Recent Automation Events</CardTitle>
              <Button size="sm" variant="outline" asChild>
                <Link to="/automation/activity">View all</Link>
              </Button>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {recentAutomationEvents.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{e.eventType}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {e.workflow} · {e.triggeredAt}
                      </p>
                    </div>
                    <Badge>{e.status}</Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Appointment overview: chart + today's list */}
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader><CardTitle className="text-base">Appointments by Status</CardTitle></CardHeader>
          <CardContent>
            <div className="mx-auto max-w-[240px]">
              <Doughnut
                data={{
                  labels: ['Confirmed', 'Pending', 'Completed', 'Cancelled'],
                  datasets: [
                    {
                      data: chartData,
                      backgroundColor: ['#0d9488', '#f59e0b', '#64748b', '#ef4444'],
                      borderWidth: 2,
                    },
                  ],
                }}
                options={{ plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } } }}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4" /> Today's Schedule ({todayStr()})
            </CardTitle>
            <Button size="sm" variant="outline" asChild>
              <Link to="/appointments">View all</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading schedule…</p>
            ) : !appointments ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Schedule unavailable.</p>
            ) : todaysAppointments.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No appointments scheduled for today.</p>
            ) : (
              <ul className="divide-y divide-border">
                {todaysAppointments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <Link to={`/appointments/${a.id}`} className="font-medium hover:text-primary hover:underline">
                        {a.time} — {a.patient_name}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">{a.doctor_name} · {a.type}</p>
                    </div>
                    <AppointmentStatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
