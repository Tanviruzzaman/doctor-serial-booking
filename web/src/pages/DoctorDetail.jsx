import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DAYS, api, formatDate, formatTime, todayDhaka } from '../api'
import { useAuth } from '../auth.jsx'
import { usePoll } from '../hooks'

const REASONS = {
  FULL: 'No serial left for this date.',
  NO_SCHEDULE: 'The doctor does not sit on this day.',
  DATE_IN_PAST: 'This date has passed.',
  DATE_TOO_FAR: 'This date is too far ahead.',
  ON_LEAVE: 'The doctor is on leave on this date.',
}

export default function DoctorDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [date, setDate] = useState(todayDhaka())
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)

  const doctor = usePoll(() => api(`/doctors/${id}`), [id])
  const slots = usePoll(() => api(`/doctors/${id}/slots?date=${date}`), [id, date])

  async function book() {
    if (!user) return navigate('/login')
    setBusy(true)
    setMessage(null)
    try {
      const a = await api('/appointments', { method: 'POST', body: { doctor_id: Number(id), date } })
      setMessage({
        ok: true,
        text: `Booked! Your serial number is ${a.serial_no} on ${formatDate(a.date)}`
          + (a.expected_at ? `, expected time about ${formatTime(a.expected_at)}.` : '.')
          + ' Open the live queue on the day to see when to leave home.',
      })
      slots.reload()
    } catch (err) {
      setMessage({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  if (doctor.error) return <p className="error">{doctor.error.message}</p>
  const d = doctor.data
  if (!d) return <p className="muted">Loading…</p>
  const s = slots.data

  return (
    <>
      <div className="card">
        <h1>{d.name}</h1>
        {d.degree && <div className="degree">{d.degree}</div>}
        <p className="muted">{d.specialty} · Fee ৳{d.fee}{d.bmdc_no && <> · BMDC reg. {d.bmdc_no}</>}</p>
        {d.hospital ? (
          <p>🏥 <Link to={`/hospitals/${d.hospital.id}`}>{d.hospital.name}</Link>{d.hospital.address && <> · 📍 {d.hospital.address}</>}</p>
        ) : (
          <p>{d.chamber}</p>
        )}
        <h3>Weekly schedule</h3>
        {d.schedules.length === 0 && <p className="muted">No schedule yet.</p>}
        <table>
          <tbody>
            {d.schedules.map((x) => (
              <tr key={x.day_of_week}>
                <td>{DAYS[x.day_of_week]}</td>
                <td>{x.start_time} – {x.end_time}</td>
                <td className="muted small">up to {x.max_patients} patients</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.leaves?.length > 0 && (
          <div className="notice danger" style={{ marginTop: '1rem' }}>
            <span className="icon">🏖️</span>
            <div>
              <p><strong>On leave:</strong></p>
              {d.leaves.map((l) => (
                <p key={l.id}>
                  {formatDate(l.from_date)}{l.to_date !== l.from_date && <> – {formatDate(l.to_date)}</>}
                  {l.reason && <span className="muted"> · {l.reason}</span>}
                </p>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Book a serial</h2>
        <div className="row">
          <label>Date
            <input type="date" value={date} min={todayDhaka()} max={todayDhaka(30)} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        {s && (
          <p>
            {s.available
              ? <span className="success">{s.remaining} of {s.schedule.max_patients} serials free ({s.schedule.start_time}–{s.schedule.end_time})</span>
              : <span className="error">{REASONS[s.reason] || s.reason}{s.leave?.reason && ` (${s.leave.reason})`}</span>}
          </p>
        )}
        {s?.available && s.expected_at_if_booked_now && (
          <p>If you book now, your expected time is <strong>about {formatTime(s.expected_at_if_booked_now)}</strong>.</p>
        )}
        {user && user.role !== 'patient' && <p className="muted">Log in with a patient account to book.</p>}
        <div className="row">
          <button onClick={book} disabled={busy || !s?.available || (user && user.role !== 'patient')}>
            {user ? 'Book serial' : 'Log in to book'}
          </button>
          <Link to={`/queue/${id}?date=${date}`}><button className="secondary">See live queue</button></Link>
        </div>
        {message && <p className={message.ok ? 'success' : 'error'}>{message.text}</p>}
      </div>
    </>
  )
}
