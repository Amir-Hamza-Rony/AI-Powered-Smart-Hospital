import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { AppointmentType } from '@/data/types'
import { useToast } from '@/context/ToastContext'
import { DoctorSchedule } from '@/components/doctors/DoctorSchedule'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { listPatients, type BackendPatient } from '@/lib/api/patients'
import { listDoctors, type BackendDoctor } from '@/lib/api/doctors'
import { createAppointment } from '@/lib/api/appointments'
import { toPatient } from '@/lib/api/adapters'
import { toDoctor } from '@/lib/api/adapters'
import { useApiList } from '@/lib/api/hooks'
import { getApiErrorMessage, mapApiFieldErrors } from '@/lib/api/errors'
import { formatTimeLabel, toTimeInputValue } from '@/lib/time'

type AppointmentField = 'patient' | 'doctor' | 'date' | 'time' | 'type' | 'reason' | 'notes'

const APPOINTMENT_API_FIELDS: Partial<Record<string, AppointmentField>> = {
  patient: 'patient',
  doctor: 'doctor',
  date: 'date',
  time: 'time',
  type: 'type',
  reason: 'reason',
  notes: 'notes',
}

export function AppointmentForm() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { success, error: toastError } = useToast()

  const patientsList = useApiList<BackendPatient>(
    ({ page, page_size }) => listPatients({ page, page_size }),
    [],
    100,
  )
  const doctorsList = useApiList<BackendDoctor>(
    ({ page, page_size }) => listDoctors({ page, page_size }),
    [],
    100,
  )

  const patients = patientsList.items.map(toPatient)
  const doctors = doctorsList.items.map(toDoctor)

  const [patientId, setPatientId] = useState('')
  const [doctorId, setDoctorId] = useState(params.get('doctor') ?? '')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [type, setType] = useState<AppointmentType>('In-person')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [errorMsg, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AppointmentField, string>>>({})
  const [submitting, setSubmitting] = useState(false)

  const clearFieldError = (key: AppointmentField) =>
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev))

  const doctor = useMemo(() => doctors.find((d) => d.id === doctorId), [doctors, doctorId])
  const slots = useMemo(() => doctor?.schedule.flatMap((s) => (s.available ? s.slots : [])) ?? [], [doctor])
  const uniqueSlots = useMemo(() => [...new Set(slots)], [slots])
  const slotOptions = useMemo(
    () =>
      uniqueSlots
        .map((label) => ({ label, value: toTimeInputValue(label) }))
        .filter((slot) => slot.value !== ''),
    [uniqueSlots],
  )

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!patientId) return setError('Please select a patient.')
    if (!doctorId) return setError('Please select a doctor.')
    if (!date) return setError('Please choose an appointment date.')
    if (!time) return setError('Please choose a time slot or enter a time.')
    if (!reason.trim()) return setError('Please enter a reason for the visit.')

    const normalizedTime = toTimeInputValue(time)
    if (!normalizedTime) return setError('Please enter a valid time in HH:MM format.')

    const patient = patients.find((p) => p.id === patientId)
    const doc = doctors.find((d) => d.id === doctorId)
    if (!patient || !doc) return setError('Invalid patient or doctor.')

    setError('')
    setFieldErrors({})
    setSubmitting(true)
    try {
      await createAppointment({
        patient: patient.id,
        doctor: doc.id,
        date,
        time: normalizedTime,
        type,
        reason: reason.trim(),
        notes: notes.trim(),
      })
      success(
        'Appointment booked',
        `${patient.firstName} ${patient.lastName} with ${doc.name} on ${date} at ${formatTimeLabel(normalizedTime)}.`,
      )
      navigate('/appointments')
    } catch (err) {
      const { fieldErrors: apiFieldErrors, toastMessage } = mapApiFieldErrors(
        err,
        APPOINTMENT_API_FIELDS,
      )
      setFieldErrors(apiFieldErrors)
      const message = toastMessage || getApiErrorMessage(err, 'Booking failed.')
      setError(Object.keys(apiFieldErrors).length === 0 ? message : '')
      toastError('Booking failed', message)
    } finally {
      setSubmitting(false)
    }
  }

  if (patientsList.loading || doctorsList.loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Button variant="ghost" size="sm" asChild className="w-fit">
          <Link to="/appointments">Back to appointments</Link>
        </Button>
        <div className="p-8 text-center text-sm text-muted-foreground">Loading patients and doctors…</div>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Appointment Details</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="af-patient">Patient *</Label>
              <div className="mt-1.5">
                <Select value={patientId} onValueChange={(v) => { setPatientId(v); clearFieldError('patient') }} disabled={submitting}>
                  <SelectTrigger id="af-patient"><SelectValue placeholder="Select patient" /></SelectTrigger>
                  <SelectContent>
                    {patients.map((p) => <SelectItem key={p.id} value={p.id}>{p.firstName} {p.lastName} · {p.id}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {fieldErrors.patient && <p className="mt-1 text-xs text-destructive">{fieldErrors.patient}</p>}
            </div>
            <div>
              <Label htmlFor="af-doctor">Doctor *</Label>
              <div className="mt-1.5">
                <Select value={doctorId} onValueChange={(v) => { setDoctorId(v); setTime(''); clearFieldError('doctor'); clearFieldError('time') }} disabled={submitting}>
                  <SelectTrigger id="af-doctor"><SelectValue placeholder="Select doctor" /></SelectTrigger>
                  <SelectContent>
                    {doctors.filter((d) => d.status === 'Active').map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.name} · {d.specialty}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {fieldErrors.doctor && <p className="mt-1 text-xs text-destructive">{fieldErrors.doctor}</p>}
            </div>
            <div>
              <Label htmlFor="af-date">Appointment Date *</Label>
              <Input id="af-date" type="date" value={date} onChange={(e) => { setDate(e.target.value); clearFieldError('date') }} className="mt-1.5" disabled={submitting} />
              {fieldErrors.date && <p className="mt-1 text-xs text-destructive">{fieldErrors.date}</p>}
            </div>
            <div>
              <Label htmlFor="af-type">Appointment Type</Label>
              <div className="mt-1.5">
                <Select value={type} onValueChange={(v) => { setType(v as AppointmentType); clearFieldError('type') }} disabled={submitting}>
                  <SelectTrigger id="af-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(['In-person', 'Follow-up', 'Emergency', 'Online'] as AppointmentType[]).map((t) => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {fieldErrors.type && <p className="mt-1 text-xs text-destructive">{fieldErrors.type}</p>}
            </div>
            <div className="sm:col-span-2">
              <Label>Available Time Slots {doctor ? `— ${doctor.name}` : ''}</Label>
              {!doctor ? (
                <p className="mt-1.5 text-sm text-muted-foreground">Select a doctor to see available slots.</p>
              ) : slotOptions.length === 0 ? (
                <p className="mt-1.5 text-sm text-muted-foreground">This doctor has no open slots this week. Enter a time manually below.</p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {slotOptions.map((slot) => (
                    <button
                      key={slot.label}
                      type="button"
                      disabled={submitting}
                      onClick={() => { setTime(slot.value); clearFieldError('time') }}
                      className={cn(
                        'rounded-md border px-3 py-1.5 text-sm font-medium transition-colors',
                        time === slot.value
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input bg-background hover:bg-accent hover:text-accent-foreground',
                      )}
                      aria-pressed={time === slot.value}
                    >
                      {slot.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="af-time">Appointment Time * <span className="font-normal text-muted-foreground">(24-hour HH:MM)</span></Label>
              <Input
                id="af-time"
                type="time"
                value={time}
                onChange={(e) => { setTime(e.target.value); clearFieldError('time') }}
                className="mt-1.5 sm:max-w-xs"
                disabled={submitting}
              />
              {fieldErrors.time && <p className="mt-1 text-xs text-destructive">{fieldErrors.time}</p>}
              {time && (
                <p className="mt-1 text-xs text-muted-foreground">Selected time: {formatTimeLabel(time)}</p>
              )}
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="af-reason">Reason for Visit *</Label>
              <Input id="af-reason" value={reason} onChange={(e) => { setReason(e.target.value); clearFieldError('reason') }} placeholder="e.g. Chest pain review, fever, ANC checkup" className="mt-1.5" disabled={submitting} />
              {fieldErrors.reason && <p className="mt-1 text-xs text-destructive">{fieldErrors.reason}</p>}
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="af-notes">Notes</Label>
              <Textarea id="af-notes" value={notes} onChange={(e) => { setNotes(e.target.value); clearFieldError('notes') }} placeholder="Optional notes for the doctor…" className="mt-1.5" disabled={submitting} />
              {fieldErrors.notes && <p className="mt-1 text-xs text-destructive">{fieldErrors.notes}</p>}
            </div>
            {errorMsg && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errorMsg}</p>}
          </CardContent>
        </Card>

        {doctor && (
          <Card>
            <CardHeader><CardTitle className="text-base">Doctor Weekly Availability</CardTitle></CardHeader>
            <CardContent><DoctorSchedule schedule={doctor.schedule} compact /></CardContent>
          </Card>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={submitting} onClick={() => navigate(-1)}>Cancel</Button>
          <Button type="submit" disabled={submitting}>Book Appointment</Button>
        </div>
      </div>
    </form>
  )
}
