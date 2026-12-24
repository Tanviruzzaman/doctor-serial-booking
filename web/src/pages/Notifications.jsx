import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api, formatWhen } from '../api'
import { usePoll } from '../hooks'

const ICON = { booked: '✅', next: '🔔', ahead3: '🚶', late: '⏰', leave: '🏖️', reminder: '📅' }

// The alerts the patient also gets by SMS (F14): booked, start coming, you're next, late, leave.
export default function Notifications() {
  const { data, error } = usePoll(() => api('/notifications'), [], 30000)
  const hasUnread = data?.unread > 0
  useEffect(() => {
    // Opening the page marks everything read (after a moment, so the new ones still stand out).
    if (!hasUnread) return undefined
    const id = setTimeout(() => api('/notifications/read-all', { method: 'POST' }).catch(() => {}), 1500)
    return () => clearTimeout(id)
  }, [hasUnread])

  return (
    <div className="card">
      <h1>🔔 Notifications <span className="muted small">বার্তা</span></h1>
      <p className="muted small">The same messages are sent to your phone by SMS.</p>
      {error && <p className="error">{error.message}</p>}
      {data?.items.length === 0 && <p className="muted">No messages yet. Book a serial and we&apos;ll tell you when to leave home.</p>}
      {data?.items.map((n) => (
        <div key={n.id} className={`note-item ${n.read ? '' : 'unread'}`}>
          <div className="bn" lang="bn">{ICON[n.type] || '•'} {n.body}</div>
          <div className="muted small">
            {formatWhen(n.created_at)}
            {n.appointment_id && <> · <Link to="/my">My bookings</Link></>}
          </div>
        </div>
      ))}
    </div>
  )
}
