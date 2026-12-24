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

  async function register(name, phone, password) {
    const res = await api('/register', { method: 'POST', body: { name, phone, password } })
    setToken(res.token)
    setUser(res.user)
    return res.user
  }

  function logout() {
    setToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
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
