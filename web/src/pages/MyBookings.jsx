import { Link } from 'react-router-dom'
import { api, formatDate, formatTime, statusLabel, todayDhaka } from '../api'
import { usePoll } from '../hooks'

export default function MyBookings() {
  const { data, error, loading, reload } = usePoll(() => api('/appointments/my'), [])
  const today = todayDhaka()

  async function cancel(a) {
    if (!window.confirm(`Cancel serial ${a.serial_no} with ${a.doctor_name}?`)) return
    try {
      await api(`/appointments/${a.id}`, { method: 'DELETE' })
      reload()
    } catch (err) {
      window.alert(err.message)
    }
  }

  return (
    <div className="card">
      <h1>My bookings</h1>
      {loading && <p className="muted">Loading…</p>}
      {error && <p className="error">{error.message}</p>}
      {data?.length === 0 && <p className="muted">No bookings yet. <Link to="/">Find a doctor</Link></p>}
      {data?.length > 0 && (
        <table>
          <thead>
            <tr><th>Date</th><th>Doctor</th><th>Serial</th><th>Expected time</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {data.map((a) => (
              <tr key={a.id} className={a.date < today ? 'faded' : ''}>
                <td>{formatDate(a.date)}</td>
                <td>
                  {a.doctor_name}<div className="muted small">🏥 {a.chamber}{a.chamber_room && ` · ${a.chamber_room}`}</div>
                  {a.notice && (
                    <div className={`notice small-notice ${a.notice.type === 'leave' ? 'danger' : 'warn'}`}>
                      {a.notice.type === 'leave' ? '🏖️' : '⏰'} {a.notice.text}
                    </div>
                  )}
                </td>
                <td><strong>#{a.serial_no}</strong></td>
                <td>
                  {a.expected_at && a.date >= today && (a.status === 'booked' || a.status === 'waiting')
                    ? <>about {formatTime(a.expected_at)}<div className="muted small">live time on the queue page</div></>
                    : <span className="muted">–</span>}
                </td>
                <td><span className={`badge ${a.skipped ? 'skipped' : a.status}`}>{statusLabel(a)}</span></td>
                <td className="row">
                  {a.date >= today && a.status !== 'cancelled' && (
                    <Link to={`/queue/${a.doctor_id}?date=${a.date}&chamber=${a.chamber_id}`}><button className="secondary">Live queue</button></Link>
                  )}
                  {a.date >= today && (a.status === 'booked' || a.status === 'waiting') && (
                    <button className="danger" onClick={() => cancel(a)}>Cancel</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
