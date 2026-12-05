import {
  ArrowLeftRight, Boxes, ClipboardList, FileText, History, KeyRound, LogOut, Package, ShieldCheck, Truck, Users, Warehouse,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, Navigate, Outlet } from 'react-router'
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'

const NAV = [
  { to: '/', label: 'Stock levels', icon: Boxes },
  { to: '/movements', label: 'Movements', icon: History },
  { to: '/transfers', label: 'Transfers', icon: ArrowLeftRight },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/warehouses', label: 'Warehouses', icon: Warehouse },
  { to: '/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/purchase-orders', label: 'Purchase orders', icon: ClipboardList },
  { to: '/reports', label: 'Reports', icon: FileText },
]
const ADMIN_NAV = [
  { to: '/audit', label: 'Audit trail', icon: ShieldCheck },
  { to: '/users', label: 'Users', icon: Users },
]

/** Sidebar + page area for logged-in users. Sends anyone else to /login. */
export function AppLayout() {
  const { user, loading, isAdmin, logout } = useAuth()
  const [changingPassword, setChangingPassword] = useState(false)

  if (loading) return <div className="grid min-h-screen place-items-center text-muted-foreground">Loading…</div>
  if (!user) return <Navigate to="/login" replace />

  const links = isAdmin ? [...NAV, ...ADMIN_NAV] : NAV
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col border-r bg-muted/30 p-4">
        <div className="mb-6 flex items-center gap-2 px-2 font-semibold">
          <Boxes className="size-5" /> Inventory
        </div>
        <nav className="grid gap-1">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                  isActive ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                }`
              }
            >
              <Icon className="size-4" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto grid gap-2 border-t pt-4 text-sm">
          <div className="truncate" title={user.email}>{user.email}</div>
          <Badge variant={isAdmin ? 'default' : 'secondary'}>{user.role}</Badge>
          <Button variant="ghost" size="sm" onClick={() => setChangingPassword(true)}>
            <KeyRound /> Change password
          </Button>
          <Button variant="outline" size="sm" onClick={logout}>
            <LogOut /> Log out
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">
        <Outlet />
      </main>
      <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />
    </div>
  )
}

/** Only admins see these pages; viewers who type the URL get sent home. */
export function AdminRoute() {
  const { isAdmin } = useAuth()
  return isAdmin ? <Outlet /> : <Navigate to="/" replace />
}
