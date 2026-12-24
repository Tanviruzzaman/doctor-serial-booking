import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { DAYS, api, formatDate, formatTime, todayDhaka } from '../api'
import { useAuth } from '../auth.jsx'
import { usePoll } from '../hooks'

const REASONS = {
  FULL: 'No serial left for this date.',
  NO_SCHEDULE: 'The doctor does not sit in this chamber on this day.',
  DATE_IN_PAST: 'This date has passed.',
  DATE_TOO_FAR: 'This date is too far ahead.',
  ON_LEAVE: 'The doctor is on leave on this date.',
}

/** The first date from today (within 30 days) on which the chamber sits. */
function nextSittingDate(chamber) {
  for (let i = 0; i <= 30; i += 1) {
    const date = todayDhaka(i)
    if (chamber.days.includes(new Date(`${date}T00:00:00Z`).getUTCDay())) return date
  }
  return todayDhaka()
}

export default function DoctorDetail() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [picked, setPicked] = useState(params.get('chamber') ? Number(params.get('chamber')) : null)
  const [pickedDate, setPickedDate] = useState(null)
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)

  const doctor = usePoll(() => api(`/doctors/${id}`), [id])
  const d = doctor.data
  const chamber = d?.chambers.find((c) => c.id === picked) || d?.chambers[0] || null
  const date = pickedDate || (chamber ? nextSittingDate(chamber) : todayDhaka())
  const slots = usePoll(
    () => (chamber ? api(`/doctors/${id}/slots?date=${date}&chamber_id=${chamber.id}`) : Promise.resolve(null)),
    [id, date, chamber?.id],
  )

  function pickChamber(c) {
    setPicked(c.id)
    setPickedDate(null)
    setMessage(null)
  }

  async function book() {
    if (!user) return navigate('/login')
    setBusy(true)
    setMessage(null)
    try {
      const a = await api('/appointments', { method: 'POST', body: { chamber_id: chamber.id, date } })
      setMessage({
        ok: true,
        text: `Booked! Serial #${a.serial_no} at ${a.chamber} on ${formatDate(a.date)}`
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
  if (!d) return <p className="muted">Loading…</p>
  const s = slots.data

  return (
    <>
      <div className="card">
        <h1>{d.name}</h1>
        {d.degree && <div className="degree">{d.degree}</div>}
        <p className="muted">
          {d.specialty}{d.bmdc_no && <> · BMDC reg. {d.bmdc_no}</>}
          {d.verified && <span className="badge ok" style={{ marginLeft: '0.5rem' }} title="The admin checked this number in the BMDC register">✔ BMDC verified</span>}
        </p>
        {(d.experience_years != null || d.languages) && (
          <p className="small">
            {d.experience_years != null && <>🩺 {d.experience_years} years of experience</>}
            {d.experience_years != null && d.languages && ' · '}
            {d.languages && <>🗣️ {d.languages}</>}
          </p>
        )}
        {d.about && <p>{d.about}</p>}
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

      <h2 className="section-title">চেম্বার<span>Chambers ({d.chambers.length}): pick where you want to go</span></h2>
      {d.chambers.length === 0 && <p className="muted">This doctor has no chamber yet.</p>}
      <div className="grid">
        {d.chambers.map((c) => (
          <div role="button" tabIndex={0} key={c.id} aria-pressed={chamber?.id === c.id}
            onClick={() => pickChamber(c)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickChamber(c) } }}
            className={`card chamber-card${chamber?.id === c.id ? ' selected' : ''}`}>
            <strong>🏥 {c.name}</strong>
            <div className="muted small">{[c.room, c.address || c.area].filter(Boolean).join(' · ')}</div>
            <div className="fee">{c.fee == null ? '' : `৳${c.fee}`}</div>
            <table className="small">
              <tbody>
                {c.schedules.map((x) => (
                  <tr key={x.day_of_week}>
                    <td>{DAYS[x.day_of_week]}</td>
                    <td>{x.start_time} – {x.end_time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {c.schedules.length === 0 && <p className="muted small">No days set yet.</p>}
            {c.hospital && c.hospital.status !== 'pending' && <Link to={`/hospitals/${c.hospital.id}`} onClick={(e) => e.stopPropagation()} className="small">Hospital page</Link>}
          </div>
        ))}
      </div>

      {chamber && (
        <div className="card" style={{ marginTop: '1.25rem' }}>
          <h2>Book a serial at {chamber.name}</h2>
          <div className="row">
            <label>Date
              <input type="date" value={date} min={todayDhaka()} max={todayDhaka(30)}
                onChange={(e) => { setPickedDate(e.target.value); setMessage(null) }} />
            </label>
            <span className="muted small">Sits on {chamber.days.map((x) => DAYS[x].slice(0, 3)).join(', ') || '—'}</span>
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
            <Link to={`/queue/${id}?date=${date}&chamber=${chamber.id}`}><button className="secondary">See live queue</button></Link>
          </div>
          {message && <p className={message.ok ? 'success' : 'error'}>{message.text}</p>}
        </div>
      )}
    </>
  )
}
