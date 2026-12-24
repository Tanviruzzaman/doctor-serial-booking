import { createContext, useContext, useEffect, useState } from 'react'
import { api, getToken, setToken } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(!!getToken())

  useEffect(() => {
    if (!getToken()) return
    api('/me')
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setLoading(false))
  }, [])

  async function login(phone, password) {
    const res = await api('/login', { method: 'POST', body: { phone, password } })
    setToken(res.token)
    setUser(res.user)
    return res.user
  }

  /** Saves a login that came from another route, e.g. OTP login or sign-up (F10). */
  function acceptSession(res) {
    setToken(res.token)
    setUser(res.user)
    return res.user
  }

  async function register(name, phone, password) {
    const res = await api('/register', { method: 'POST', body: { name, phone, password } })
    setToken(res.token)
    setUser(res.user)
    return res.user
  }

  /** Doctor sign-up (F6): the profile waits for the admin to verify the BMDC number. */
  async function signupDoctor(body) {
    const res = await api('/doctors/signup', { method: 'POST', body })
    setToken(res.token)
    setUser(res.user)
    return res.user
  }

  /** An assistant joins a doctor with the invite code (F8). */
  async function joinAsStaff(body) {
    const res = await api('/staff/join', { method: 'POST', body })
    setToken(res.token)
    setUser(res.user)
    return res.user
  }

  /** Reloads the account, e.g. after the admin approved the doctor. */
  async function refresh() {
    if (!getToken()) return null
    const u = await api('/me')
    setUser(u)
    return u
  }

  function logout() {
    setToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, signupDoctor, joinAsStaff, acceptSession, refresh, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext)
}

/** Where each role lands after logging in. */
// eslint-disable-next-line react-refresh/only-export-components
export function homeFor(user) {
  if (!user) return '/'
  return { patient: '/', staff: '/staff', doctor: '/doctor', admin: '/admin' }[user.role] || '/'
}
