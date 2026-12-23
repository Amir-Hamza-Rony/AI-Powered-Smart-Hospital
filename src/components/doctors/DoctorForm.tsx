import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import type { DaySchedule, DoctorAvailability, DoctorStatus } from '@/data/types'
import { useToast } from '@/context/ToastContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { createDoctor, updateDoctor, type DoctorInput, type DoctorScheduleInput } from '@/lib/api/doctors'
import { mapApiFieldErrors } from '@/lib/api/errors'
import { formatTimeLabel } from '@/lib/time'

export interface DoctorFormValues {
  name: string
  specialty: string
  qualification: string
  experienceYears: string
  registrationNo: string
  phone: string
  email: string
  department: string
  room: string
  consultationFee: string
  availability: DoctorAvailability
  status: DoctorStatus
}

interface ScheduleRow {
  key: string
  day: number
  available: boolean
  startTime: string
  endTime: string
  slots: string[]
}

/** Weekday options in Sunday → Saturday order, mapped to backend day indexes. */
const WEEKDAY_OPTIONS = [
  { value: 6, label: 'Sunday' },
  { value: 0, label: 'Monday' },
  { value: 1, label: 'Tuesday' },
  { value: 2, label: 'Wednesday' },
  { value: 3, label: 'Thursday' },
  { value: 4, label: 'Friday' },
  { value: 5, label: 'Saturday' },
]

function weekdayLabel(day: number): string {
  return WEEKDAY_OPTIONS.find((o) => o.value === day)?.label ?? String(day)
}

function slotsFromRange(startTime: string, endTime: string): string[] {
  if (!startTime || !endTime) return []
  const [sh, sm] = startTime.split(':').map(Number)
  const [eh, em] = endTime.split(':').map(Number)
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return []
  const start = sh * 60 + sm
  const end = eh * 60 + em
  if (end <= start) return []
  const out: string[] = []
  for (let m = start; m < end; m += 60) {
    out.push(formatTimeLabel(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`))
  }
  return out.length > 0 ? out : [formatTimeLabel(startTime)]
}

const EMPTY: DoctorFormValues = {
  name: '', specialty: '', qualification: '', experienceYears: '', registrationNo: '',
  phone: '', email: '', department: '', room: '', consultationFee: '',
  availability: 'Available', status: 'Active',
}

function toValues(d?: DoctorFormValues | { name: string; specialty: string; qualification: string; experienceYears: number; registrationNo: string; phone: string; email: string; department: string; room: string; consultationFee: number; availability: DoctorAvailability; status: DoctorStatus }): DoctorFormValues {
  if (!d) return EMPTY
  return {
    name: d.name, specialty: d.specialty, qualification: d.qualification,
    experienceYears: typeof d.experienceYears === 'number' ? String(d.experienceYears) : d.experienceYears,
    registrationNo: d.registrationNo,
    phone: d.phone, email: d.email, department: d.department, room: d.room,
    consultationFee: typeof d.consultationFee === 'number' ? String(d.consultationFee) : d.consultationFee,
    availability: d.availability, status: d.status,
  }
}

function toScheduleRows(schedule: DaySchedule[] | undefined): ScheduleRow[] {
  return (schedule ?? []).map((d, i) => ({
    key: `${d.dayIndex ?? i}-${d.day}-${i}`,
    day: d.dayIndex ?? WEEKDAY_OPTIONS.find((o) => o.label === d.day)?.value ?? 0,
    available: d.available,
    startTime: d.startTime || '09:00',
    endTime: d.endTime || '17:00',
    slots: d.slots,
  }))
}

function toDoctorInput(values: DoctorFormValues, schedule: ScheduleRow[]): DoctorInput {
  const schedules: DoctorScheduleInput[] = schedule.map((row) => ({
    day: row.day,
    is_available: row.available,
    start_time: row.startTime || null,
    end_time: row.endTime || null,
    slots: row.available ? row.slots : [],
  }))
  return {
    first_name: values.name.split(' ').slice(0, -1).join(' ') || values.name,
    last_name: values.name.split(' ').pop() || '',
    specialization: values.specialty,
    qualification: values.qualification,
    experience_years: Number(values.experienceYears) || 0,
    registration_no: values.registrationNo,
    phone: values.phone,
    email: values.email,
    department: values.department,
    room: values.room,
    consultation_fee: Number(values.consultationFee) || 0,
    availability: values.availability,
    status: values.status,
    schedules,
  }
}

const DOCTOR_API_FIELDS: Partial<Record<string, keyof DoctorFormValues | 'schedule'>> = {
  first_name: 'name',
  last_name: 'name',
  specialization: 'specialty',
  qualification: 'qualification',
  experience_years: 'experienceYears',
  registration_no: 'registrationNo',
  consultation_fee: 'consultationFee',
  phone: 'phone',
  email: 'email',
  department: 'department',
  room: 'room',
  availability: 'availability',
  status: 'status',
  schedules: 'schedule',
}

export interface DoctorFormProps {
  mode: 'add' | 'edit'
  doctor?: { id: string; name: string; specialty: string; qualification: string; experienceYears: number; registrationNo: string; phone: string; email: string; department: string; room: string; consultationFee: number; availability: DoctorAvailability; status: DoctorStatus; schedule?: DaySchedule[] }
  onSave?: () => void
}

export function DoctorForm({ mode, doctor, onSave }: DoctorFormProps) {
  const navigate = useNavigate()
  const { success, error } = useToast()
  const [values, setValues] = useState<DoctorFormValues>(() => toValues(doctor))
  const [schedule, setSchedule] = useState<ScheduleRow[]>(() => toScheduleRows(doctor?.schedule))
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({})
  const [submitting, setSubmitting] = useState(false)

  const isEdit = mode === 'edit'

  const set = (k: keyof DoctorFormValues, v: string) => {
    setValues((prev) => ({ ...prev, [k]: v }))
    setErrors((prev) => ({ ...prev, [k]: undefined }))
  }

  const addScheduleDay = () => {
    const used = new Set(schedule.map((r) => r.day))
    const next = WEEKDAY_OPTIONS.find((o) => !used.has(o.value))
    if (!next) {
      setErrors((prev) => ({ ...prev, schedule: 'All seven weekdays already have schedule entries.' }))
      return
    }
    setErrors((prev) => ({ ...prev, schedule: undefined }))
    setSchedule((prev) => [
      ...prev,
      {
        key: `${next.value}-${Date.now()}`,
        day: next.value,
        available: true,
        startTime: '09:00',
        endTime: '17:00',
        slots: slotsFromRange('09:00', '17:00'),
      },
    ])
  }

  const removeScheduleDay = (key: string) => {
    setSchedule((prev) => prev.filter((r) => r.key !== key))
    setErrors((prev) => ({ ...prev, schedule: undefined }))
  }

  const updateScheduleDay = (key: string, patch: Partial<ScheduleRow>) => {
    setSchedule((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row
        const next = { ...row, ...patch }
        if ('startTime' in patch || 'endTime' in patch) {
          next.slots = slotsFromRange(next.startTime, next.endTime)
        }
        return next
      }),
    )
    setErrors((prev) => ({ ...prev, schedule: undefined }))
  }

  const validate = () => {
    const e: Record<string, string> = {}
    if (!values.name.trim()) e.name = 'Doctor name is required'
    if (!values.specialty.trim()) e.specialty = 'Specialty is required'
    if (!values.qualification.trim()) e.qualification = 'Qualification is required'
    if (!values.registrationNo.trim()) e.registrationNo = 'Registration number is required'
    if (!values.phone.trim()) e.phone = 'Phone is required'
    if (values.email && !/^\S+@\S+\.\S+$/.test(values.email)) e.email = 'Enter a valid email'
    if (!values.consultationFee || Number(values.consultationFee) < 0) e.consultationFee = 'Enter a valid fee'
    if (new Set(schedule.map((r) => r.day)).size !== schedule.length) {
      e.schedule = 'Each weekday can only appear once in the schedule.'
    }
    for (const row of schedule) {
      if (!row.startTime || !row.endTime) {
        e.schedule = `${weekdayLabel(row.day)} needs both a start and an end time.`
        break
      }
      if (row.startTime >= row.endTime) {
        e.schedule = `${weekdayLabel(row.day)} end time must be after its start time.`
        break
      }
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!validate()) return
    setSubmitting(true)
    try {
      const input = toDoctorInput(values, schedule)
      if (isEdit && doctor) {
        await updateDoctor(doctor.id, input)
        success('Doctor updated', `${values.name} saved.`)
        onSave?.()
        navigate(`/doctors/${doctor.id}`)
      } else {
        await createDoctor(input)
        success('Doctor added', `${values.name} registered.`)
        onSave?.()
        navigate('/doctors')
      }
    } catch (err) {
      const { fieldErrors, toastMessage } = mapApiFieldErrors(err, DOCTOR_API_FIELDS)
      if (Object.keys(fieldErrors).length > 0) {
        setErrors((prev) => ({ ...prev, ...fieldErrors }))
      }
      error('Save failed', toastMessage)
    } finally {
      setSubmitting(false)
    }
  }

  const field = (k: keyof DoctorFormValues, label: string, node: React.ReactNode) => (
    <div>
      <Label htmlFor={`df-${k}`}>{label}</Label>
      <div className="mt-1.5">{node}</div>
      {errors[k] && <p className="mt-1 text-xs text-destructive">{errors[k]}</p>}
    </div>
  )

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Professional Information</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {field('name', 'Doctor Name *', <Input id="df-name" value={values.name} onChange={(e) => set('name', e.target.value)} placeholder="Dr. Jane Doe" />)}
            {field('specialty', 'Specialty *', <Input id="df-specialty" value={values.specialty} onChange={(e) => set('specialty', e.target.value)} placeholder="Cardiology" />)}
            {field('qualification', 'Qualification *', <Input id="df-qualification" value={values.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="MBBS, MD" />)}
            {field('experienceYears', 'Experience (years)', <Input id="df-experienceYears" type="number" min={0} value={values.experienceYears} onChange={(e) => set('experienceYears', e.target.value)} placeholder="5" />)}
            {field('registrationNo', 'Registration No. *', <Input id="df-registrationNo" value={values.registrationNo} onChange={(e) => set('registrationNo', e.target.value)} placeholder="BMDC-A-00000" />)}
            {field('consultationFee', 'Consultation Fee (৳)', <Input id="df-consultationFee" type="number" min={0} value={values.consultationFee} onChange={(e) => set('consultationFee', e.target.value)} placeholder="1000" />)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Contact & Duty</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {field('phone', 'Phone *', <Input id="df-phone" value={values.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+880 1XXX-XXXXXX" />)}
            {field('email', 'Email', <Input id="df-email" type="email" value={values.email} onChange={(e) => set('email', e.target.value)} placeholder="doctor@hospital.test" />)}
            {field('department', 'Department', <Input id="df-department" value={values.department} onChange={(e) => set('department', e.target.value)} placeholder="Cardiology" />)}
            {field('room', 'Room', <Input id="df-room" value={values.room} onChange={(e) => set('room', e.target.value)} placeholder="Room 301, Block A" />)}
            {field('availability', 'Availability', (
              <Select value={values.availability} onValueChange={(v) => set('availability', v)}>
                <SelectTrigger id="df-availability"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(['Available', 'On Leave', 'Off Duty'] as DoctorAvailability[]).map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                </SelectContent>
              </Select>
            ))}
            {field('status', 'Status', (
              <Select value={values.status} onValueChange={(v) => set('status', v)}>
                <SelectTrigger id="df-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(['Active', 'Inactive'] as DoctorStatus[]).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Weekly Schedule</CardTitle>
            <Button type="button" variant="outline" size="sm" onClick={addScheduleDay} disabled={submitting}>
              <Plus className="mr-1 h-4 w-4" /> Add Day
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {schedule.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No schedule days yet. Use “Add Day” to set a weekday with start and end times.
              </p>
            ) : (
              schedule.map((row) => (
                <div
                  key={row.key}
                  className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1.2fr_1fr_1fr_auto_auto] sm:items-end"
                >
                  <div>
                    <Label htmlFor={`df-schedule-day-${row.key}`}>Weekday</Label>
                    <div className="mt-1.5">
                      <Select
                        value={String(row.day)}
                        onValueChange={(v) => updateScheduleDay(row.key, { day: Number(v) })}
                        disabled={submitting}
                      >
                        <SelectTrigger id={`df-schedule-day-${row.key}`} aria-label={`Weekday for ${weekdayLabel(row.day)}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {WEEKDAY_OPTIONS.map((o) => (
                            <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label htmlFor={`df-schedule-start-${row.key}`}>Start Time</Label>
                    <Input
                      id={`df-schedule-start-${row.key}`}
                      type="time"
                      className="mt-1.5"
                      value={row.startTime}
                      onChange={(e) => updateScheduleDay(row.key, { startTime: e.target.value })}
                      disabled={submitting}
                    />
                  </div>
                  <div>
                    <Label htmlFor={`df-schedule-end-${row.key}`}>End Time</Label>
                    <Input
                      id={`df-schedule-end-${row.key}`}
                      type="time"
                      className="mt-1.5"
                      value={row.endTime}
                      onChange={(e) => updateScheduleDay(row.key, { endTime: e.target.value })}
                      disabled={submitting}
                    />
                  </div>
                  <label className="flex h-9 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary"
                      checked={row.available}
                      onChange={(e) => updateScheduleDay(row.key, { available: e.target.checked })}
                      disabled={submitting}
                    />
                    Available
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${weekdayLabel(row.day)} schedule`}
                    onClick={() => removeScheduleDay(row.key)}
                    disabled={submitting}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              ))
            )}
            {errors.schedule && <p role="alert" className="text-xs text-destructive">{errors.schedule}</p>}
            <p className="text-xs text-muted-foreground">
              Add or remove weekday entries and set each day’s start and end time. Changes are saved to the doctor schedule via the API.
            </p>
          </CardContent>
        </Card>

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={submitting} onClick={() => navigate(-1)}>Cancel</Button>
          <Button type="submit" disabled={submitting}>{isEdit ? 'Save Changes' : 'Add Doctor'}</Button>
        </div>
      </div>
    </form>
  )
}
