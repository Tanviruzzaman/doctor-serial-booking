import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { api, formatDate, formatTime, todayDhaka } from '../api'
import { usePoll } from '../hooks'

const TRAVEL_CHOICES = [0, 10, 15, 20, 30, 45, 60, 90, 120]

/** "Doctor running late" and "on leave" notices (F3, F4). */
export function QueueNotices({ q }) {
  return (
    <>
      {q.leave && (
        <div className="notice danger">
          <span className="icon">🏖️</span>
          <div>
            <p><strong>The doctor is on leave</strong> from {formatDate(q.leave.from_date)} to {formatDate(q.leave.to_date)}.
              {q.leave.reason && <> {q.leave.reason}</>}</p>
            <p className="bn" lang="bn">ডাক্তার এই দিন ছুটিতে আছেন। অন্য দিনের সিরিয়াল নিন।</p>
          </div>
        </div>
      )}
      {q.delay && (
        <div className="notice warn">
          <span className="icon">⏰</span>
          <div>
            <p><strong>The doctor is running about {q.delay.minutes} minutes late.</strong>
              {q.delay.note && <> {q.delay.note}</>} Expected to start at <strong>{formatTime(q.delay.until)}</strong>.</p>
            <p className="bn" lang="bn">ডাক্তার প্রায় {q.delay.minutes} মিনিট দেরিতে আসবেন। সময় মতো রওনা দিন।</p>
          </div>
        </div>
      )}
    </>
  )
}

// Live queue screen. Refreshes every 10 seconds.
export default function QueueView() {
  const { doctorId } = useParams()
  const [params] = useSearchParams()
  const date = params.get('date') || todayDhaka()
  const chamber = params.get('chamber')
  const doctor = usePoll(() => api(`/doctors/${doctorId}`), [doctorId])
  const { data: q, error, reload } = usePoll(
    () => api(`/queue/${doctorId}?date=${date}${chamber ? `&chamber_id=${chamber}` : ''}`), [doctorId, date, chamber], 10000,
  )
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function run(fn, okText) {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      if (okText) setMsg({ ok: true, text: okText })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const checkIn = (e) => {
    e.preventDefault()
    run(() => api(`/appointments/${q.mine.appointment_id}/check-in`, { method: 'POST', body: { code: code.trim() } }),
      'You are checked in. Please wait to be called.')
  }
  const setTravel = (minutes) => run(() => api('/me', { method: 'PUT', body: { travel_minutes: minutes } }))

  if (error) return <p className="error">{error.message}</p>
  if (!q) return <p className="muted">Loading…</p>
  const mine = q.mine
  const active = mine && (mine.status === 'booked' || mine.status === 'waiting')

  return (
    <>
      <div className="card">
        <div className="row spread">
          <div>
            <h1>{doctor.data?.name || 'Live queue'}</h1>
            <p className="muted">
              {formatDate(date)} · 🏥 {q.chamber_name}{q.chamber_room && <> · {q.chamber_room}</>}
              {q.session ? <> · {q.session.start_time}–{q.session.end_time}</> : <> · does not sit here on this day</>}
            </p>
          </div>
          {q.is_paused && <span className="badge paused">Queue paused</span>}
        </div>
        <QueueNotices q={q} />
        <div className="stats">
          <div className="stat">
            <div className="label">Now serving</div>
            <div className="big-number">{q.now_serving ? `#${q.now_serving}` : '–'}</div>
          </div>
          <div className="stat">
            <div className="label">Still waiting</div>
            <div className="big-number">{q.waiting_count}</div>
          </div>
          <div className="stat">
            <div className="label">Minutes per patient</div>
            <div className="big-number">{Math.round(q.avg_minutes_per_patient)}</div>
          </div>
        </div>
      </div>

      {mine && (
        <div className="card">
          <h2>Your serial: #{mine.serial_no}</h2>
          {mine.status === 'in_progress' && <p className="success"><strong>It is your turn now. Please go in.</strong></p>}
          {mine.status === 'done' && <p className="muted">Your visit is finished.</p>}
          {mine.status === 'no_show' && <p className="error">You were marked as not present. Please talk to the staff.</p>}

          {mine.skipped && (
            <div className="notice warn">
              <span className="icon">⚠️</span>
              <div>
                <p><strong>Your serial was passed because you had not checked in.</strong> Check in when you
                  arrive and you will be called after at most 2 more patients.</p>
                <p className="bn" lang="bn">আপনি উপস্থিত না থাকায় সিরিয়াল পার হয়ে গেছে। এসে চেক-ইন করুন, ২ জনের পরেই ডাকা হবে।</p>
              </div>
            </div>
          )}

          {active && !mine.skipped && (
            <>
              <p>
                {mine.patients_before_you === 0
                  ? <strong>You are next.</strong>
                  : <>There {mine.patients_before_you === 1 ? 'is' : 'are'} <strong>{mine.patients_before_you}</strong> patient{mine.patients_before_you === 1 ? '' : 's'} before you.</>}
              </p>
              {mine.expected_at && (
                <div className="time-box">
                  <div>
                    <div className="label">Your expected time</div>
                    <div className="value">{formatTime(mine.expected_at)}</div>
                    <div className="small muted">about {mine.estimated_wait_minutes} min from now{q.is_paused && ', queue paused'}</div>
                  </div>
                  {mine.status === 'booked' && mine.leave_by && (
                    <div className="leave">
                      <div className="label">Leave home by</div>
                      <div className="value">{mine.leave_now ? 'Now' : formatTime(mine.leave_by)}</div>
                      <div className="small muted">{mine.travel_minutes} min travel + 10 min spare</div>
                    </div>
                  )}
                </div>
              )}
              {mine.status === 'booked' && (
                <label className="small">My travel time to the chamber{' '}
                  <select value={mine.travel_minutes} onChange={(e) => setTravel(Number(e.target.value))} disabled={busy}>
                    {TRAVEL_CHOICES.map((m) => <option key={m} value={m}>{m} min</option>)}
                  </select>
                </label>
              )}
              {mine.patients_before_you <= 3 && mine.status === 'booked' && <p className="success">Please start coming to the chamber.</p>}
            </>
          )}

          {mine.status === 'waiting' && <p className="success">✅ You are checked in. Please wait near the chamber.</p>}

          {mine.can_check_in && (
            <form className="notice info" onSubmit={checkIn}>
              <span className="icon">📍</span>
              <div>
                <p><strong>Arrived at the chamber?</strong> Enter the 4-digit code shown at the desk{q.require_checkin && ' (this chamber calls only patients who have checked in)'}.</p>
                <div className="row">
                  <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={4}
                    placeholder="Code" style={{ width: '7rem' }} required />
                  <button disabled={busy}>Check in</button>
                </div>
              </div>
            </form>
          )}
          {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
        </div>
      )}
      <p className="muted small">Updates every 10 seconds.</p>
    </>
  )
}
