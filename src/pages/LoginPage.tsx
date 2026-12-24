/**
 * Login page (Phase 7). Talks to the Django JWT backend when reachable;
 * "Continue with demo access" preserves the existing mock-data experience.
 */

import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Activity, LogIn } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { ApiError } from '@/lib/api/client'
import { formatRoleLabel } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const DEMO_ACCOUNTS = [
  { role: 'Super Admin', email: 'admin@smarthospital.local' },
  { role: 'Doctor', email: 'doctor@smarthospital.local' },
  { role: 'Nurse', email: 'nurse@smarthospital.local' },
  { role: 'Receptionist', email: 'receptionist@smarthospital.local' },
  { role: 'Pharmacist', email: 'pharmacist@smarthospital.local' },
  { role: 'Pathologist', email: 'pathologist@smarthospital.local' },
  { role: 'Patient', email: 'patient@smarthospital.local' },
]

export function LoginPage() {
  const { isAuthenticated, loading, login, demoLogin, isDemo, clearDemoSession } = useAuth()
  const { success } = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard'

  // A leftover mock/demo session must never hide the login form. Clear it on
  // the login route; only a real backend session may redirect away.
  useEffect(() => {
    if (isDemo) clearDemoSession()
  }, [isDemo, clearDemoSession])

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  if (!loading && isAuthenticated && !isDemo) {
    return <Navigate to={from} replace />
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!email.trim() || !password) {
      setFormError('Enter both email and password.')
      return
    }
    setSubmitting(true)
    try {
      await login(email.trim(), password)
      if (isDemo) {
        success('Demo access', 'Backend unavailable — running in demo mode.')
      } else {
        success('Signed in', 'Welcome back.')
      }
      navigate(from, { replace: true })
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Login failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleDemo() {
    demoLogin()
    success('Demo access', 'Running in demo mode.')
    navigate(from, { replace: true })
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Activity className="h-6 w-6" />
          </span>
          <CardTitle className="mt-3 text-2xl">Smart Hospital</CardTitle>
          <CardDescription>Sign in to access the hospital workspace</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="login-email">Email</Label>
              <Input
                id="login-email"
                name="hospital-staff-email"
                type="email"
                autoComplete="off"
                placeholder="you@hospital.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="login-password">Password</Label>
              <Input
                id="login-password"
                name="hospital-staff-passcode"
                type="text"
                autoComplete="off"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ WebkitTextSecurity: 'disc' } as CSSProperties}
              />
            </div>
            {formError && (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
                {formError}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={submitting || loading}>
              <LogIn className="mr-1 h-4 w-4" />
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>

          <div className="mt-4 border-t border-border pt-4 text-center">
            <p className="text-sm text-muted-foreground">
              New patient?{' '}
              <Link to="/register" className="font-medium text-primary hover:underline">
                Create an account
              </Link>
            </p>
            <Button variant="outline" className="mt-3 w-full" onClick={handleDemo}>
              Continue with demo access
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">
              Demo access keeps the existing mock-data workspace without a backend session.
            </p>
          </div>

          <div className="mt-4 rounded-md bg-muted p-3 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">Development accounts</p>
            <ul className="mt-1 space-y-0.5">
              {DEMO_ACCOUNTS.map((a) => (
                <li key={a.email}>
                  {formatRoleLabel(a.role)} — {a.email}
                </li>
              ))}
            </ul>
            <p className="mt-1.5">Password for all seeded accounts: Demo1234!</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
