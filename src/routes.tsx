import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { RequireAuth, RequireRole } from '@/components/auth/RequireAuth'
import type { MockRole } from '@/context/RoleContext'
import { DashboardPage } from '@/pages/DashboardPage'
import { LoginPage } from '@/pages/LoginPage'
import { RegisterPage } from '@/pages/RegisterPage'
import { UsersPage } from '@/pages/admin/UsersPage'
import { SettingsPage } from '@/pages/admin/SettingsPage'
import { NotFoundPage } from '@/pages/PlaceholderPage'
import { ProfilePage } from '@/pages/ProfilePage'
import { PatientsPage } from '@/pages/patients/PatientsPage'
import { PatientDetailPage } from '@/pages/patients/PatientDetailPage'
import { PatientFormPage } from '@/pages/patients/PatientFormPage'
import { DoctorsPage } from '@/pages/doctors/DoctorsPage'
import { DoctorDetailPage } from '@/pages/doctors/DoctorDetailPage'
import { DoctorFormPage } from '@/pages/doctors/DoctorFormPage'
import { AppointmentsPage } from '@/pages/appointments/AppointmentsPage'
import { AppointmentDetailPage } from '@/pages/appointments/AppointmentDetailPage'
import { NewAppointmentPage } from '@/pages/appointments/NewAppointmentPage'
import { PrescriptionsPage } from '@/pages/prescriptions/PrescriptionsPage'
import { PrescriptionDetailPage } from '@/pages/prescriptions/PrescriptionDetailPage'
import { NewPrescriptionPage } from '@/pages/prescriptions/NewPrescriptionPage'
import { MedicinesPage } from '@/pages/medicines/MedicinesPage'
import { FollowUpsPage } from '@/pages/followups/FollowUpsPage'
import { LabDashboardPage } from '@/pages/lab/LabDashboardPage'
import { LabOrderDetailPage } from '@/pages/lab/LabOrderDetailPage'
import { NewLabOrderPage } from '@/pages/lab/NewLabOrderPage'
import { LabTestsPage } from '@/pages/lab/LabTestsPage'
import { PharmacyDashboardPage } from '@/pages/pharmacy/PharmacyDashboardPage'
import { InventoryPage } from '@/pages/pharmacy/InventoryPage'
import { InventoryDetailPage } from '@/pages/pharmacy/InventoryDetailPage'
import { InventoryFormPage } from '@/pages/pharmacy/InventoryFormPage'
import { DispensingPage } from '@/pages/pharmacy/DispensingPage'
import { AlertsPage } from '@/pages/pharmacy/AlertsPage'
import { BillingDashboardPage } from '@/pages/billing/BillingDashboardPage'
import { InvoiceListPage } from '@/pages/billing/InvoiceListPage'
import { CreateInvoicePage } from '@/pages/billing/CreateInvoicePage'
import { InvoiceDetailPage } from '@/pages/billing/InvoiceDetailPage'
import { PaymentsPage } from '@/pages/billing/PaymentsPage'
import { DuesPage } from '@/pages/billing/DuesPage'
import { ClaimsPage } from '@/pages/billing/ClaimsPage'
import { LedgerPage } from '@/pages/billing/LedgerPage'
import { AIDashboardPage } from '@/pages/ai/AIDashboardPage'
import { SymptomCheckerPage } from '@/pages/ai/SymptomCheckerPage'
import { ClinicalAssistantPage } from '@/pages/ai/ClinicalAssistantPage'
import { PrescriptionAdvisoryPage } from '@/pages/ai/PrescriptionAdvisoryPage'
import { NoShowPredictionPage } from '@/pages/ai/NoShowPredictionPage'
import { HealthAnalyticsPage } from '@/pages/ai/HealthAnalyticsPage'
import { AIActivityPage } from '@/pages/ai/AIActivityPage'
import { AutomationDashboardPage } from '@/pages/automation/AutomationDashboardPage'
import { RemindersPage } from '@/pages/automation/RemindersPage'
import { LabAlertsPage } from '@/pages/automation/LabAlertsPage'
import { StockAlertsPage } from '@/pages/automation/StockAlertsPage'
import { QueuePage } from '@/pages/automation/QueuePage'
import { ActivityPage } from '@/pages/automation/ActivityPage'
import { NotificationsPage } from '@/pages/notifications/NotificationsPage'

const STAFF_ROLES: MockRole[] = ['admin', 'doctor', 'nurse', 'receptionist', 'pharmacist', 'pathologist']
const BILLING_ROLES: MockRole[] = ['admin', 'doctor', 'nurse', 'receptionist', 'pharmacist']
const CLINICAL_ROLES: MockRole[] = ['admin', 'doctor', 'nurse', 'receptionist']
const DOCTOR_ADMIN_ROLES: MockRole[] = ['admin', 'doctor']
const ADMIN_ROLES: MockRole[] = ['admin']

function guard(allowed: MockRole[], element: React.ReactNode) {
  return <RequireRole allowed={allowed}>{element}</RequireRole>
}

/**
 * Phase 5 routing structure.
 * Phase 1 shell + Phase 2 (patients/doctors/appointments) preserved.
 * Phase 3 adds prescriptions, lab and pharmacy (mock data, frontend-only).
 * Phase 4 adds billing & financial operations (mock data, frontend-only).
 * Phase 5 adds AI clinical & operational intelligence (mock AI, frontend-only).
 * Phase 6 adds workflow automation & real-time operations (mock simulation, frontend-only).
 */
export function AppRoutes() {
  return (
    <Routes>
      {/* Public auth routes (Phase 7) — rendered without the app shell */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/profile" element={<ProfilePage />} />

        <Route path="/patients" element={guard([...STAFF_ROLES, 'patient'], <PatientsPage />)} />
        <Route path="/patients/new" element={guard(STAFF_ROLES, <PatientFormPage mode="add" />)} />
        <Route path="/patients/:id" element={guard([...STAFF_ROLES, 'patient'], <PatientDetailPage />)} />
        <Route path="/patients/:id/edit" element={guard(STAFF_ROLES, <PatientFormPage mode="edit" />)} />

        <Route path="/doctors" element={guard(STAFF_ROLES, <DoctorsPage />)} />
        <Route path="/users" element={guard(ADMIN_ROLES, <UsersPage />)} />
        <Route path="/doctors/new" element={guard(STAFF_ROLES, <DoctorFormPage mode="add" />)} />
        <Route path="/doctors/:id" element={guard(STAFF_ROLES, <DoctorDetailPage />)} />
        <Route path="/doctors/:id/edit" element={guard(STAFF_ROLES, <DoctorFormPage mode="edit" />)} />

        <Route path="/appointments" element={guard([...STAFF_ROLES, 'patient'], <AppointmentsPage />)} />
        <Route path="/appointments/new" element={guard(STAFF_ROLES, <NewAppointmentPage />)} />
        <Route path="/appointments/:id" element={guard(STAFF_ROLES, <AppointmentDetailPage />)} />

        <Route path="/prescriptions" element={guard([...STAFF_ROLES, 'patient'], <PrescriptionsPage />)} />
        <Route path="/prescriptions/new" element={guard(STAFF_ROLES, <NewPrescriptionPage />)} />
        <Route path="/prescriptions/:id" element={guard([...STAFF_ROLES, 'patient'], <PrescriptionDetailPage />)} />
        <Route path="/prescriptions/:id/edit" element={guard(STAFF_ROLES, <NewPrescriptionPage mode="edit" />)} />

        <Route path="/medicines" element={guard(STAFF_ROLES, <MedicinesPage />)} />
        <Route path="/follow-ups" element={guard(STAFF_ROLES, <FollowUpsPage />)} />

        <Route path="/lab" element={guard(STAFF_ROLES, <LabDashboardPage />)} />
        <Route path="/lab/orders" element={guard([...STAFF_ROLES, 'patient'], <LabDashboardPage />)} />
        <Route path="/lab/tests" element={guard([...STAFF_ROLES, 'patient'], <LabTestsPage />)} />
        <Route path="/lab/new" element={guard(STAFF_ROLES, <NewLabOrderPage />)} />
        <Route path="/lab/:id" element={guard([...STAFF_ROLES, 'patient'], <LabOrderDetailPage />)} />

        <Route path="/pharmacy" element={guard(STAFF_ROLES, <PharmacyDashboardPage />)} />
        <Route path="/pharmacy/inventory" element={guard(STAFF_ROLES, <InventoryPage />)} />
        <Route path="/pharmacy/inventory/new" element={guard(STAFF_ROLES, <InventoryFormPage mode="add" />)} />
        <Route path="/pharmacy/inventory/:id" element={guard(STAFF_ROLES, <InventoryDetailPage />)} />
        <Route path="/pharmacy/inventory/:id/edit" element={guard(STAFF_ROLES, <InventoryFormPage mode="edit" />)} />
        <Route path="/pharmacy/dispensing" element={guard(STAFF_ROLES, <DispensingPage />)} />
        <Route path="/pharmacy/alerts" element={guard(STAFF_ROLES, <AlertsPage />)} />

        {/* Legacy Phase-2 placeholder paths keep working */}
        <Route path="/laboratory" element={guard(STAFF_ROLES, <LabDashboardPage />)} />

        <Route path="/billing" element={guard(BILLING_ROLES, <BillingDashboardPage />)} />
        <Route path="/billing/invoices" element={guard(BILLING_ROLES, <InvoiceListPage />)} />
        <Route path="/billing/invoices/new" element={guard(BILLING_ROLES, <CreateInvoicePage />)} />
        <Route path="/billing/invoices/:id" element={guard(BILLING_ROLES, <InvoiceDetailPage />)} />
        <Route path="/billing/payments" element={guard(BILLING_ROLES, <PaymentsPage />)} />
        <Route path="/billing/dues" element={guard(BILLING_ROLES, <DuesPage />)} />
        <Route path="/billing/claims" element={guard(BILLING_ROLES, <ClaimsPage />)} />
        <Route path="/billing/ledger" element={guard(BILLING_ROLES, <LedgerPage />)} />

        <Route path="/ai" element={guard(CLINICAL_ROLES, <AIDashboardPage />)} />
        <Route path="/ai/symptom-checker" element={guard(CLINICAL_ROLES, <SymptomCheckerPage />)} />
        <Route path="/ai/clinical-assistant" element={guard(DOCTOR_ADMIN_ROLES, <ClinicalAssistantPage />)} />
        <Route path="/ai/prescription-advisory" element={guard(DOCTOR_ADMIN_ROLES, <PrescriptionAdvisoryPage />)} />
        <Route path="/ai/no-show-prediction" element={guard(CLINICAL_ROLES, <NoShowPredictionPage />)} />
        <Route path="/ai/health-analytics" element={guard(DOCTOR_ADMIN_ROLES, <HealthAnalyticsPage />)} />
        <Route path="/ai/activity" element={guard(DOCTOR_ADMIN_ROLES, <AIActivityPage />)} />

        <Route path="/automation" element={guard(STAFF_ROLES, <AutomationDashboardPage />)} />
        <Route path="/automation/reminders" element={guard(STAFF_ROLES, <RemindersPage />)} />
        <Route path="/automation/lab-alerts" element={guard(STAFF_ROLES, <LabAlertsPage />)} />
        <Route path="/automation/stock-alerts" element={guard(STAFF_ROLES, <StockAlertsPage />)} />
        <Route path="/automation/queue" element={guard(STAFF_ROLES, <QueuePage />)} />
        <Route path="/automation/activity" element={guard(STAFF_ROLES, <ActivityPage />)} />

        <Route path="/notifications" element={<NotificationsPage />} />

        <Route path="/settings" element={guard(ADMIN_ROLES, <SettingsPage />)} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
