/**
 * Who is logged in. On page load we try the saved refresh token; if it works the user
 * stays logged in, otherwise they see the login page.
 */
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as http from './http'

interface AuthState {
  user: http.User | null
  loading: boolean
  isAdmin: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<http.User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    http.refreshSession().then((restored) => {
      setUser(restored)
      setLoading(false)
    })
    http.session.onExpired(() => {
      setUser(null)
      queryClient.clear()
    })
  }, [queryClient])

  const login = useCallback(async (email: string, password: string) => {
    setUser(await http.login(email, password))
  }, [])

  const logout = useCallback(async () => {
    await http.logout()
    setUser(null)
    queryClient.clear() // forget data cached for the previous user
  }, [queryClient])

  const value = useMemo(
    () => ({ user, loading, isAdmin: user?.role === 'admin', login, logout }),
    [user, loading, login, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
