import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Bell, LogIn, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react'
import { useAuth, useEffectiveRole } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { RoleSwitcher } from '@/components/layout/RoleSwitcher'
import { listPatientsLookup, listDoctorsLookup } from '@/lib/api/lookups'
import type { LookupPatient, LookupDoctor } from '@/lib/api/lookups'
import { listNotifications } from '@/lib/api/automation'
import type { BackendNotification } from '@/lib/api/automation'

interface HeaderProps {
  collapsed: boolean
  onToggleCollapse: () => void
  onOpenMobileNav: () => void
}

interface SearchResult {
  kind: 'patient' | 'doctor'
  id: string
  label: string
  sub: string
}

export function Header({ collapsed, onToggleCollapse, onOpenMobileNav }: HeaderProps) {
  const { roleMeta } = useEffectiveRole()
  const { user, isDemo, logout } = useAuth()
  const { success } = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [search, setSearch] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [notifications, setNotifications] = useState<BackendNotification[]>([])

  // Global search: query patients and doctors, show a results dropdown.
  useEffect(() => {
    const q = search.trim()
    if (q.length < 2) {
      setSearchResults([])
      return
    }
    let active = true
    const load = async () => {
      try {
        const [patientsPage, doctorsPage] = await Promise.all([
          listPatientsLookup({ search: q, page_size: 5 }),
          listDoctorsLookup({ search: q, page_size: 5 }),
        ])
        if (!active) return
        const results: SearchResult[] = [
          ...(patientsPage.results ?? []).map((p: LookupPatient) => ({
            kind: 'patient' as const,
            id: p.id,
            label: p.name,
            sub: p.phone,
          })),
          ...(doctorsPage.results ?? []).map((d: LookupDoctor) => ({
            kind: 'doctor' as const,
            id: d.id,
            label: d.name,
            sub: d.specialization,
          })),
        ]
        setSearchResults(results.slice(0, 8))
      } catch {
        if (active) setSearchResults([])
      }
    }
    load()
    return () => {
      active = false
    }
  }, [search])

  // Unread notification count for the bell badge.
  useEffect(() => {
    if (!user) {
      setNotifications([])
      return
    }
    let active = true
    listNotifications({ page_size: 20 })
      .then((page) => {
        if (!active) return
        setNotifications((page.results ?? []).filter((n) => !n.read))
      })
      .catch(() => {
        /* notifications are optional in the header */
      })
    return () => {
      active = false
    }
  }, [user, location.pathname])

  const unreadCount = notifications.length

  async function handleLogout() {
    await logout()
    success('Signed out', 'Your session has ended.')
    navigate('/login')
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/80 px-3 backdrop-blur sm:px-4">
      {/* Mobile hamburger */}
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMobileNav} aria-label="Open navigation">
        <Menu className="h-5 w-5" />
      </Button>

      {/* Desktop collapse toggle */}
      <Button
        variant="ghost"
        size="icon"
        className="hidden lg:inline-flex"
        onClick={onToggleCollapse}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
      </Button>

      {/* Search with results dropdown */}
      <div className="relative hidden w-64 md:block lg:w-80">
        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search patients, doctors…"
          className="pl-9"
          aria-label="Global search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search.trim().length >= 2 && searchResults.length > 0 && (
          <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover p-1 shadow-md">
            {searchResults.map((r) => (
              <button
                key={`${r.kind}-${r.id}`}
                type="button"
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => {
                  if (r.kind === 'patient') navigate(`/patients/${r.id}`)
                  else navigate(`/doctors/${r.id}`)
                  setSearch('')
                }}
              >
                <span className="font-medium">{r.label}</span>
                <span className="text-xs text-muted-foreground">{r.sub}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <Badge variant="secondary" className="mr-1 hidden xl:inline-flex">
          {roleMeta.label} view
        </Badge>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Notifications"
          onClick={() => navigate('/notifications')}
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>

        <ThemeToggle />

        {/* Compact role switcher visible on small screens in header */}
        <div className="hidden sm:block lg:hidden">
          <RoleSwitcher compact />
        </div>

        {user && !isDemo ? (
          <>
            <Link to="/profile" className="hidden max-w-40 truncate text-sm font-medium md:block" title="Profile">
              {user.name}
            </Link>
            <Button variant="ghost" size="icon" onClick={handleLogout} aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </Button>
          </>
        ) : (
          <Button variant="ghost" size="sm" asChild>
            <Link to="/login">
              <LogIn className="mr-1 h-4 w-4" />
              <span className="hidden sm:inline">Sign in</span>
            </Link>
          </Button>
        )}

        <Link to="/profile" aria-label="Profile">
          <Avatar className="h-9 w-9 border">
            <AvatarFallback className="bg-primary/10 text-xs font-bold text-primary">
              {roleMeta.initials}
            </AvatarFallback>
          </Avatar>
        </Link>
      </div>
    </header>
  )
}
