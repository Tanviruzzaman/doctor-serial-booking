// Small fetch wrapper. The token is kept in localStorage after login.
const BASE = import.meta.env.VITE_API_BASE || '/api'

export function getToken() {
  return localStorage.getItem('token')
}

export function setToken(token) {
  if (token) localStorage.setItem('token', token)
  else localStorage.removeItem('token')
}

export class ApiError extends Error {
  constructor(status, code, message, data) {
    super(message || code)
    this.status = status
    this.code = code
    this.data = data // the whole error body, e.g. { hospital_id } when a hospital already exists
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your internet connection.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(res.status, data?.error || 'ERROR', data?.message || `Request failed (${res.status})`, data)
  }
  return data
}

/** Today's date (YYYY-MM-DD) in Bangladesh time, matching the server. */
export function todayDhaka(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

/** OpenStreetMap link for a place with coordinates, or null. */
export function mapUrl(h) {
  if (h.lat == null || h.lon == null) return null
  return `https://www.openstreetmap.org/?mlat=${h.lat}&mlon=${h.lon}#map=17/${h.lat}/${h.lon}`
}

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function formatDate(s) {
  if (!s) return ''
  const d = new Date(`${s}T00:00:00Z`)
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** A time like "7:40 PM", in Bangladesh time. */
export function formatTime(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Dhaka' })
}

/** "7:40 PM" for today, "Thu 24 Dec, 7:40 PM" for another day. */
export function formatWhen(iso) {
  if (!iso) return ''
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(iso))
  if (day === todayDhaka()) return formatTime(iso)
  const date = new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' })
  return `${date}, ${formatTime(iso)}`
}

/** Status label; a booked patient passed by "Next" shows as skipped. */
export function statusLabel(a) {
  return a.skipped ? 'Skipped (not arrived)' : STATUS_LABEL[a.status]
}

export const STATUS_LABEL = {
  booked: 'Booked',
  waiting: 'Checked in',
  in_progress: 'With doctor',
  done: 'Done',
  no_show: 'No-show',
  cancelled: 'Cancelled',
}
