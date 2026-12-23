export type PatientStatus = 'Active' | 'Inactive' | 'Critical' | 'Recovered'
export type Gender = 'Male' | 'Female' | 'Other'
export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-'

export interface MedicalVisit {
  id: string
  date: string
  visitType: string
  doctor: string
  diagnosis: string
  treatment: string
  notes: string
}

export interface Prescription {
  id: string
  date: string
  doctor: string
  medicines: string
  dosage: string
  status: 'Active' | 'Completed'
}

export interface LabReport {
  id: string
  date: string
  test: string
  result: string
  status: 'Normal' | 'Abnormal' | 'Pending'
  doctor: string
}

export interface PatientDocument {
  id: string
  name: string
  type: 'Lab Report' | 'Prescription' | 'Imaging' | 'Discharge' | 'Other'
  date: string
  size: string
}

export interface Patient {
  id: string
  firstName: string
  lastName: string
  dob: string
  age: number
  gender: Gender
  bloodGroup: BloodGroup
  phone: string
  email: string
  nid: string
  address: string
  emergencyContact: string
  emergencyPhone: string
  allergies: string[]
  chronicConditions: string[]
  surgeries: string[]
  currentMedications: string[]
  familyHistory: string
  notes: string
  status: PatientStatus
  lastVisit: string
  totalVisits: number
  upcomingAppointments: number
  history: MedicalVisit[]
  prescriptions: Prescription[]
  labReports: LabReport[]
  documents: PatientDocument[]
}

export type DoctorAvailability = 'Available' | 'On Leave' | 'Off Duty'
export type DoctorStatus = 'Active' | 'Inactive'

export interface DaySchedule {
  day: string
  available: boolean
  slots: string[]
  /** Backend weekday index (0 = Monday … 6 = Sunday) when known. */
  dayIndex?: number
  /** 24-hour HH:MM duty window for editable schedules. */
  startTime?: string
  endTime?: string
}

export interface Doctor {
  id: string
  name: string
  specialty: string
  qualification: string
  experienceYears: number
  registrationNo: string
  phone: string
  email: string
  department: string
  room: string
  consultationFee: number
  availability: DoctorAvailability
  status: DoctorStatus
  patientCount: number
  rating: number
  schedule: DaySchedule[]
}

export type AppointmentStatus = 'Pending' | 'Confirmed' | 'Completed' | 'Cancelled'
export type AppointmentType = 'In-person' | 'Follow-up' | 'Emergency' | 'Online'

export interface Appointment {
  id: string
  patientId: string
  patientName: string
  doctorId: string
  doctorName: string
  specialty: string
  date: string
  time: string
  type: AppointmentType
  status: AppointmentStatus
  reason: string
  notes: string
  createdAt: string
}

/* ---------- Phase 3: Prescriptions ---------- */
export type PrescriptionStatus = 'Active' | 'Completed' | 'Cancelled'

export interface PrescriptionMedicine {
  name: string
  strength: string
  dosage: string
  frequency: string
  duration: string
  route: string
  instructions: string
}

export interface FullPrescription {
  id: string
  patientId: string
  patientName: string
  patientAge: number
  patientGender: Gender
  patientBloodGroup: BloodGroup
  patientPhone: string
  doctorId: string
  doctorName: string
  doctorSpecialty: string
  doctorRegistrationNo: string
  date: string
  chiefComplaint: string
  diagnosis: string
  symptoms: string
  clinicalNotes: string
  medicines: PrescriptionMedicine[]
  followUpRequired: boolean
  followUpDate: string
  followUpInstructions: string
  status: PrescriptionStatus
}

/* ---------- Phase 3: Medicine directory ---------- */
export interface Medicine {
  id: string
  name: string
  genericName: string
  strength: string
  dosageForm: string
  manufacturer: string
  category: string
  prescriptionRequired: boolean
  status: 'Available' | 'Discontinued' | 'Low Stock'
}

/* ---------- Phase 3: Follow-ups ---------- */
export type FollowUpStatus = 'Pending' | 'Upcoming' | 'Due Today' | 'Completed' | 'Missed'

export interface FollowUp {
  id: string
  patientId: string
  patientName: string
  doctorId: string
  doctorName: string
  originalVisit: string
  followUpDate: string
  reason: string
  status: FollowUpStatus
}

/* ---------- Phase 3: Laboratory ---------- */
export type LabOrderStatus = 'Pending' | 'Processing' | 'Ready' | 'Completed' | 'Cancelled'
export type LabPriority = 'Normal' | 'Urgent' | 'Emergency'

export interface LabTestResult {
  testName: string
  sampleType: string
  referenceRange: string
  result: string
  unit: string
  status: 'Normal' | 'Abnormal' | 'Pending'
}

export interface LabOrder {
  id: string
  patientId: string
  patientName: string
  doctorId: string
  doctorName: string
  tests: LabTestResult[]
  orderedDate: string
  priority: LabPriority
  status: LabOrderStatus
  instructions: string
  notes: string
}

export interface LabTest {
  id: string
  name: string
  category: string
  sampleType: string
  turnaroundTime: string
  price: number
  status: 'Active' | 'Inactive'
}

/* ---------- Phase 3: Pharmacy ---------- */
export type StockStatus = 'In Stock' | 'Low Stock' | 'Near Expiry' | 'Out of Stock'

export interface InventoryItem {
  id: string
  medicine: string
  genericName: string
  category: string
  strength: string
  dosageForm: string
  manufacturer: string
  supplier: string
  batchNumber: string
  quantity: number
  unitPrice: number
  purchasePrice: number
  expiryDate: string
  reorderLevel: number
  stockStatus: StockStatus
}

export type StockMovementType = 'Stock In' | 'Dispensed' | 'Adjustment' | 'Return'

export interface StockMovement {
  id: string
  inventoryId: string
  date: string
  type: StockMovementType
  quantity: number
  reference: string
  performedBy: string
}

export type DispensingStatus = 'Pending' | 'Partially Dispensed' | 'Dispensed' | 'Cancelled'

export interface DispensingRecord {
  id: string
  prescriptionId: string
  patientName: string
  doctorName: string
  medicine: string
  prescribedQuantity: number
  dispensedQuantity: number
  status: DispensingStatus
}

/* ---------- Phase 4: Billing & Financial Operations ---------- */
export type InvoiceStatus = 'Draft' | 'Pending' | 'Partially Paid' | 'Paid' | 'Overdue' | 'Cancelled'
export type InvoiceServiceType = 'Consultation' | 'Laboratory' | 'Pharmacy' | 'Procedure' | 'Package' | 'Other'
export type BillingCategory = 'Consultation' | 'Laboratory' | 'Medicine' | 'Procedure' | 'Other'
export type PaymentMethod = 'Cash' | 'Card' | 'Mobile Banking' | 'Bank Transfer' | 'Insurance'
export type PaymentStatus = 'Completed' | 'Pending' | 'Failed' | 'Refunded'
export type ClaimStatus = 'Draft' | 'Submitted' | 'Under Review' | 'Approved' | 'Partially Approved' | 'Rejected' | 'Paid'
export type LedgerType =
  | 'Consultation Revenue'
  | 'Laboratory Revenue'
  | 'Pharmacy Revenue'
  | 'Procedure Revenue'
  | 'Refund'
  | 'Insurance Payment'
  | 'Adjustment'

export interface InvoiceItem {
  id: string
  name: string
  category: BillingCategory
  quantity: number
  unitPrice: number
  discount: number
  tax: number
  total: number
}

export interface Invoice {
  id: string
  /** Human-friendly backend invoice number (INV-…); id stays the UUID. */
  invoiceNumber?: string
  patientId: string
  patientName: string
  patientPhone: string
  serviceType: InvoiceServiceType
  issueDate: string
  dueDate: string
  paymentTerms: string
  items: InvoiceItem[]
  subtotal: number
  discount: number
  tax: number
  total: number
  paid: number
  due: number
  status: InvoiceStatus
  paymentMethod?: PaymentMethod
  referenceNumber?: string
  notes?: string
  createdBy: string
}

export interface Payment {
  id: string
  invoiceId: string
  patientId: string
  patientName: string
  amount: number
  paymentMethod: PaymentMethod
  reference: string
  status: PaymentStatus
  date: string
  recordedBy: string
  notes?: string
}

export interface DueRecord {
  id: string
  patientId: string
  patientName: string
  patientPhone: string
  invoiceId: string
  invoiceDate: string
  dueDate: string
  totalAmount: number
  paid: number
  outstanding: number
  daysOverdue: number
  status: 'Due Soon' | 'Overdue' | 'Partially Paid'
}

export interface InsuranceClaim {
  id: string
  patientId: string
  patientName: string
  provider: string
  policyNumber: string
  invoiceId: string
  claimAmount: number
  approvedAmount: number
  submittedDate: string
  processedDate: string
  status: ClaimStatus
  notes?: string
}

export interface LedgerTransaction {
  id: string
  date: string
  time: string
  type: LedgerType
  reference: string
  description: string
  debit: number
  credit: number
  balance: number
  recordedBy: string
}

/* ---------- Phase 5: AI Clinical & Operational Intelligence (mock only) ---------- */
export type AITriageLevel = 'Emergency' | 'Urgent' | 'Moderate' | 'Low'
export type AISymptomSeverity = 'Mild' | 'Moderate' | 'Severe'

export interface AISymptomEntry {
  name: string
  category: string
  severity: AISymptomSeverity
  duration: string
  notes: string
}

export interface AIVitals {
  temperature: string
  bloodPressure: string
  heartRate: string
  oxygenSaturation: string
  recentMedications: string
  additionalNotes: string
}

export interface AITriageResult {
  level: AITriageLevel
  department: string
  considerations: string[]
  riskIndicators: string[]
  nextAction: string
  confidence: number
}

export interface AISymptomAssessment {
  id: string
  patientId: string
  patientName: string
  age: number
  gender: Gender
  conditions: string[]
  allergies: string[]
  symptoms: AISymptomEntry[]
  vitals: AIVitals
  result: AITriageResult
  createdAt: string
  status: 'Completed' | 'Reviewed' | 'Pending Review'
}

export interface AIClinicalMessage {
  id: string
  role: 'doctor' | 'ai'
  text: string
  timestamp: string
}

export type AIAdvisorySeverity = 'Informational' | 'Caution' | 'High Attention'

export interface AIAdvisoryFinding {
  category: string
  severity: AIAdvisorySeverity
  message: string
}

export interface AIProposedMedicine {
  medicine: string
  dose: string
  frequency: string
  duration: string
  route: string
}

export interface AIPrescriptionAdvisory {
  findings: AIAdvisoryFinding[]
  overallSeverity: AIAdvisorySeverity
  summary: string
  generatedAt: string
}

export type AINoShowRisk = 'High' | 'Medium' | 'Low'
export type AIReminderPriority = 'High' | 'Normal' | 'Low'

export interface AINoShowPrediction {
  appointmentId: string
  patientId: string
  patientName: string
  doctorName: string
  specialty: string
  date: string
  time: string
  previousAttendance: string
  riskLevel: AINoShowRisk
  riskScore: number
  reminderPriority: AIReminderPriority
  factors: string[]
}

export type AIActivityStatus = 'Completed' | 'Reviewed' | 'Pending Review'
export type AIModule = 'Symptom Checker' | 'Clinical Assistant' | 'Prescription Advisory' | 'No-Show Prediction' | 'Health Analytics'

export interface AIActivityLog {
  id: string
  user: string
  role: string
  module: AIModule
  patient: string
  action: string
  timestamp: string
  status: AIActivityStatus
}

/* ---------- Phase 6: Workflow Automation & Real-Time Operations (mock only) ---------- */
export type WorkflowStatus = 'Active' | 'Paused' | 'Live'
export type WorkflowId = 'appointment-reminder' | 'lab-alert' | 'stock-alert' | 'queue'

export interface WorkflowAutomation {
  id: WorkflowId
  name: string
  description: string
  status: WorkflowStatus
  enabled: boolean
  lastExecution: string
  nextExecution: string
  eventCount: number
  href: string
}

export type ReminderStatus = 'Scheduled' | 'Pending' | 'Sent' | 'Failed' | 'Cancelled'
export type ReminderChannel = 'SMS' | 'Email' | 'In-App'

export interface ReminderHistoryEntry {
  at: string
  channel: ReminderChannel
  result: 'Sent' | 'Failed'
}

export interface AppointmentReminder {
  id: string
  appointmentId: string
  patientId: string
  patientName: string
  doctorName: string
  specialty: string
  date: string
  time: string
  status: ReminderStatus
  noShowRisk: 'High' | 'Medium' | 'Low'
  channels: ReminderChannel[]
  lastReminder: string
  messagePreview: string
  history: ReminderHistoryEntry[]
}

export type LabAlertStatus = 'Processing' | 'Ready' | 'Reviewed' | 'Notification Sent'
export type NotificationState = 'Pending' | 'Sent'

export interface LabCompletionAlert {
  id: string
  labOrderId: string
  patientName: string
  test: string
  orderedBy: string
  status: LabAlertStatus
  completedAt: string
  doctorNotification: NotificationState
  patientNotification: NotificationState
  resultStatus: 'Normal' | 'Abnormal' | 'Pending'
  recipients: string[]
  channels: ReminderChannel[]
  history: string[]
}

export type StockAlertStatus = 'Normal' | 'Low' | 'Critical' | 'Near Expiry'

export interface StockAlert {
  id: string
  medicine: string
  sku: string
  currentStock: number
  minimumLevel: number
  status: StockAlertStatus
  expiryDate: string
  supplier: string
  lastUpdated: string
  resolved: boolean
}

export interface PurchaseRequest {
  id: string
  medicine: string
  sku: string
  currentStock: number
  requiredQuantity: number
  supplier: string
  priority: 'High' | 'Normal' | 'Low'
  notes: string
  createdAt: string
  status: 'Requested' | 'Approved'
}

export type QueueStatus = 'Waiting' | 'Called' | 'In Consultation' | 'Completed' | 'Skipped'
export type QueuePriority = 'Normal' | 'Priority' | 'Emergency'

export interface QueuePatient {
  serial: string
  patientName: string
  patientId: string
  doctorName: string
  department: string
  status: QueueStatus
  arrivalTime: string
  waitingMinutes: number
  priority: QueuePriority
}

export type AutomationEventStatus = 'Success' | 'Pending' | 'Failed' | 'Warning'
export type AutomationWorkflow = 'Appointment Reminders' | 'Lab Alerts' | 'Stock Alerts' | 'Waiting Queue' | 'System'

export interface AutomationEvent {
  id: string
  workflow: AutomationWorkflow
  eventType: string
  description: string
  triggeredAt: string
  status: AutomationEventStatus
  triggeredBy: string
}

export type NotificationCategory = 'Appointments' | 'Laboratory' | 'Pharmacy' | 'Queue' | 'System'

export interface HospitalNotification {
  id: string
  category: NotificationCategory
  title: string
  description: string
  time: string
  read: boolean
  module: string
  href: string
}
