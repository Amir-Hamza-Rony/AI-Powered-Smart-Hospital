import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Bell, Building2, CalendarClock, Coins, Loader2, Save } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { getSettings, updateSettings } from '@/lib/api/settings'
import { ApiErrorState, ApiForbiddenState, ApiLoading } from '@/components/shared/ApiState'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Separator } from '@/components/ui/separator'

const TIMEZONES = [
  { value: 'UTC', label: 'UTC' },
  { value: 'America/New_York', label: 'US Eastern (ET)' },
  { value: 'America/Chicago', label: 'US Central (CT)' },
  { value: 'America/Denver', label: 'US Mountain (MT)' },
  { value: 'America/Los_Angeles', label: 'US Pacific (PT)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'Europe/Paris', label: 'Europe/Paris (CET/CEST)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST)' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
]

const CURRENCIES = [
  { value: 'USD', label: 'US Dollar ($)' },
  { value: 'EUR', label: 'Euro (€)' },
  { value: 'GBP', label: 'British Pound (£)' },
  { value: 'AED', label: 'UAE Dirham (د.إ)' },
  { value: 'INR', label: 'Indian Rupee (₹)' },
  { value: 'SGD', label: 'Singapore Dollar (S$)' },
  { value: 'AUD', label: 'Australian Dollar (A$)' },
  { value: 'CAD', label: 'Canadian Dollar (C$)' },
]

interface SettingsForm {
  // Hospital Profile
  hospital_name: string
  hospital_email: string
  hospital_phone: string
  hospital_address: string
  timezone: string
  // Currency & Tax
  currency: string
  tax_rate: string
  invoice_prefix: string
  // Appointment Settings
  slot_duration: string
  buffer_minutes: string
  advance_window_days: string
  max_appointments_per_day: string
  // Notification Preferences
  notify_appointments: boolean
  notify_laboratory: boolean
  notify_pharmacy: boolean
  notify_queue: boolean
  notify_system: boolean
}

const DEFAULT_FORM: SettingsForm = {
  hospital_name: 'Smart Hospital',
  hospital_email: '',
  hospital_phone: '',
  hospital_address: '',
  timezone: 'UTC',
  currency: 'USD',
  tax_rate: '0.00',
  invoice_prefix: 'INV',
  slot_duration: '30',
  buffer_minutes: '5',
  advance_window_days: '90',
  max_appointments_per_day: '50',
  notify_appointments: true,
  notify_laboratory: true,
  notify_pharmacy: true,
  notify_queue: true,
  notify_system: true,
}

export function SettingsPage() {
  useAuth()
  const { success, error } = useToast()
  const [form, setForm] = useState<SettingsForm>(DEFAULT_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [errorStatus, setErrorStatus] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    getSettings()
      .then((data) => {
        if (!active) return
        setForm({
          hospital_name: data?.hospital_name ?? '',
          hospital_email: data?.hospital_email ?? '',
          hospital_phone: data?.hospital_phone ?? '',
          hospital_address: data?.hospital_address ?? '',
          timezone: data?.timezone ?? 'UTC',
          currency: data?.currency ?? 'USD',
          tax_rate: data?.tax_rate ?? '0.00',
          invoice_prefix: data?.invoice_prefix ?? 'INV',
          slot_duration: String(data?.slot_duration ?? 30),
          buffer_minutes: String(data?.buffer_minutes ?? 5),
          advance_window_days: String(data?.advance_window_days ?? 90),
          max_appointments_per_day: String(data?.max_appointments_per_day ?? 50),
          notify_appointments: data?.notify_appointments ?? true,
          notify_laboratory: data?.notify_laboratory ?? true,
          notify_pharmacy: data?.notify_pharmacy ?? true,
          notify_queue: data?.notify_queue ?? true,
          notify_system: data?.notify_system ?? true,
        })
        setLoadError(null)
        setErrorStatus(null)
      })
      .catch((err: unknown) => {
        if (!active) return
        setLoadError(err instanceof Error ? err.message : 'Failed to load settings.')
        setErrorStatus((err as { status?: number })?.status ?? null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const handleChange = (field: keyof SettingsForm, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const payload = {
        hospital_name: form.hospital_name,
        hospital_email: form.hospital_email,
        hospital_phone: form.hospital_phone,
        hospital_address: form.hospital_address,
        timezone: form.timezone,
        currency: form.currency,
        tax_rate: form.tax_rate,
        invoice_prefix: form.invoice_prefix,
        slot_duration: Number(form.slot_duration),
        buffer_minutes: Number(form.buffer_minutes),
        advance_window_days: Number(form.advance_window_days),
        max_appointments_per_day: Number(form.max_appointments_per_day),
        notify_appointments: form.notify_appointments,
        notify_laboratory: form.notify_laboratory,
        notify_pharmacy: form.notify_pharmacy,
        notify_queue: form.notify_queue,
        notify_system: form.notify_system,
      }
      await updateSettings(payload)
      success('Settings saved', 'All changes have been persisted.')
    } catch (err) {
      error('Save failed', err instanceof Error ? err.message : 'Request failed.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Settings"
          description="Hospital configuration · admin only"
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/dashboard">
                <ArrowLeft className="mr-1 h-4 w-4" /> Dashboard
              </Link>
            </Button>
          }
        />
        <ApiLoading label="Loading settings…" />
      </div>
    )
  }

  if (errorStatus === 403) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Settings"
          description="Hospital configuration · admin only"
        />
        <ApiForbiddenState message={loadError ?? 'Admin access required.'} />
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Settings"
          description="Hospital configuration · admin only"
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/dashboard">
                <ArrowLeft className="mr-1 h-4 w-4" /> Dashboard
              </Link>
            </Button>
          }
        />
        <ApiErrorState message={loadError} onRetry={() => window.location.reload()} />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        description="Hospital configuration · admin only"
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link to="/dashboard">
              <ArrowLeft className="mr-1 h-4 w-4" /> Dashboard
            </Link>
          </Button>
        }
      />

      <Tabs defaultValue="profile" className="space-y-4">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="profile">Hospital Profile</TabsTrigger>
          <TabsTrigger value="currency">Currency &amp; Tax</TabsTrigger>
          <TabsTrigger value="appointments">Appointments</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Building2 className="h-4 w-4" /> Hospital Profile</CardTitle>
              <CardDescription>Basic hospital identification and contact information.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="hospital_name">Hospital Name *</Label>
                <Input
                  id="hospital_name"
                  value={form.hospital_name}
                  onChange={(e) => handleChange('hospital_name', e.target.value)}
                  placeholder="e.g. Smart Hospital"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hospital_email">Email</Label>
                <Input
                  id="hospital_email"
                  type="email"
                  value={form.hospital_email}
                  onChange={(e) => handleChange('hospital_email', e.target.value)}
                  placeholder="admin@hospital.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hospital_phone">Phone</Label>
                <Input
                  id="hospital_phone"
                  value={form.hospital_phone}
                  onChange={(e) => handleChange('hospital_phone', e.target.value)}
                  placeholder="+1-555-0100"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="hospital_address">Address</Label>
                <Textarea
                  id="hospital_address"
                  value={form.hospital_address}
                  onChange={(e) => handleChange('hospital_address', e.target.value)}
                  rows={3}
                  placeholder="123 Main St, City, State, ZIP"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="timezone">Timezone *</Label>
                <Select value={form.timezone} onValueChange={(v) => handleChange('timezone', v)}>
                  <SelectTrigger id="timezone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEZONES.map((tz) => (
                      <SelectItem key={tz.value} value={tz.value}>{tz.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="currency">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Coins className="h-4 w-4" /> Currency &amp; Tax</CardTitle>
              <CardDescription>Default currency, tax rate, and invoice numbering prefix.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="currency">Currency *</Label>
                <Select value={form.currency} onValueChange={(v) => handleChange('currency', v)}>
                  <SelectTrigger id="currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax_rate">Tax Rate (%)</Label>
                <Input
                  id="tax_rate"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.tax_rate}
                  onChange={(e) => handleChange('tax_rate', e.target.value)}
                  placeholder="e.g. 5.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invoice_prefix">Invoice Prefix *</Label>
                <Input
                  id="invoice_prefix"
                  value={form.invoice_prefix}
                  onChange={(e) => handleChange('invoice_prefix', e.target.value)}
                  placeholder="e.g. INV"
                  maxLength={10}
                />
                <p className="text-xs text-muted-foreground">Used for new invoice numbers (e.g. INV-2026-123456)</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="appointments">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><CalendarClock className="h-4 w-4" /> Appointment Settings</CardTitle>
              <CardDescription>Default slot duration, buffers, booking window, and daily limits.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="slot_duration">Slot Duration (minutes) *</Label>
                <Select value={form.slot_duration} onValueChange={(v) => handleChange('slot_duration', v)}>
                  <SelectTrigger id="slot_duration">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 15, 20, 30, 45, 60].map((m) => (
                      <SelectItem key={m} value={String(m)}>{m} minutes</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Affects offered slot buttons when booking appointments.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="buffer_minutes">Buffer Minutes</Label>
                <Input
                  id="buffer_minutes"
                  type="number"
                  min="0"
                  max="60"
                  value={form.buffer_minutes}
                  onChange={(e) => handleChange('buffer_minutes', e.target.value)}
                  placeholder="5"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="advance_window_days">Advance Window (days) *</Label>
                <Input
                  id="advance_window_days"
                  type="number"
                  min="1"
                  max="365"
                  value={form.advance_window_days}
                  onChange={(e) => handleChange('advance_window_days', e.target.value)}
                  placeholder="90"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="max_appointments_per_day">Max Appointments/Day *</Label>
                <Input
                  id="max_appointments_per_day"
                  type="number"
                  min="1"
                  max="200"
                  value={form.max_appointments_per_day}
                  onChange={(e) => handleChange('max_appointments_per_day', e.target.value)}
                  placeholder="50"
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bell className="h-4 w-4" /> Notification Preferences</CardTitle>
              <CardDescription>Toggle in-app notification categories for staff.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <p className="font-medium">Appointments</p>
                  <p className="text-sm text-muted-foreground">New bookings, cancellations, reminders</p>
                </div>
                <Switch
                  checked={form.notify_appointments}
                  onCheckedChange={(v: boolean) => handleChange('notify_appointments', v)}
                  aria-label="Appointment notifications"
                />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <p className="font-medium">Laboratory</p>
                  <p className="text-sm text-muted-foreground">Lab report ready, completed, abnormal alerts</p>
                </div>
                <Switch
                  checked={form.notify_laboratory}
                  onCheckedChange={(v: boolean) => handleChange('notify_laboratory', v)}
                  aria-label="Laboratory notifications"
                />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <p className="font-medium">Pharmacy</p>
                  <p className="text-sm text-muted-foreground">Low stock, near expiry, dispensing updates</p>
                </div>
                <Switch
                  checked={form.notify_pharmacy}
                  onCheckedChange={(v: boolean) => handleChange('notify_pharmacy', v)}
                  aria-label="Pharmacy notifications"
                />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <p className="font-medium">Queue</p>
                  <p className="text-sm text-muted-foreground">Patient called, consultation started, completed</p>
                </div>
                <Switch
                  checked={form.notify_queue}
                  onCheckedChange={(v: boolean) => handleChange('notify_queue', v)}
                  aria-label="Queue notifications"
                />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <p className="font-medium">System</p>
                  <p className="text-sm text-muted-foreground">AI insights awaiting review, system alerts</p>
                </div>
                <Switch
                  checked={form.notify_system}
                  onCheckedChange={(v: boolean) => handleChange('notify_system', v)}
                  aria-label="System notifications"
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <div className="flex justify-end">
        <Button
          onClick={handleSave}
          disabled={saving}
          className="w-full sm:w-auto"
        >
          {saving ? (
            <>
              <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Saving…
            </>
          ) : (
            <>
              <Save className="mr-1 h-4 w-4" /> Save Settings
            </>
          )}
        </Button>
      </div>
    </div>
  )
}