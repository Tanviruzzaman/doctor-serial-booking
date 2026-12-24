import { useState } from 'react'
import { api, formatDate, formatTime, statusLabel, todayDhaka } from '../api'
import { usePoll } from '../hooks'

const LATE_CHOICES = [15, 30, 60]

/**
 * Today's patient list for one chamber, in call order. A doctor with several chambers gets a
 * chamber picker; it starts on the chamber that sits today. With `controls`, shows the staff buttons:
 * Next patient, Pause/Resume, Running late, check-in setting, Check in, Done, No-show and Add walk-in.
 */
export default function QueueBoard({ doctorId, controls = false }) {
  const date = todayDhaka()
  const [picked, setPicked] = useState(null)
  const chambers = usePoll(() => api(`/chambers?doctor_id=${doctorId}`), [doctorId])
  const { data: q, error, reload, setData } = usePoll(
    () => api(`/queue/${doctorId}/list?date=${date}${picked ? `&chamber_id=${picked}` : ''}`), [doctorId, date, picked], 10000,
  )
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [walkIn, setWalkIn] = useState({ name: '', phone: '' })
  const [lateNote, setLateNote] = useState('')

  async function run(fn, okText) {
    setBusy(true)
    setMsg(null)
    try {
      const res = await fn()
      if (res?.appointments) setData(res)
      else await reload()
      if (okText) setMsg({ ok: true, text: typeof okText === 'function' ? okText(res) : okText })
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  // Every action goes to the chamber on screen.
  const cq = q ? `?chamber_id=${q.chamber_id}` : ''
  const next = () => run(() => api(`/queue/${doctorId}/next${cq}`, { method: 'POST' }))
  const pause = (paused) => run(() => api(`/queue/${doctorId}/pause${cq}`, { method: 'POST', body: { paused } }))
  const mark = (id, what) => run(() => api(`/appointments/${id}/${what}`, { method: 'POST' }))
  const late = (minutes) => run(
    () => api(`/queue/${doctorId}/delay${cq}`, { method: 'POST', body: { minutes, note: lateNote.trim() || undefined } }),
    minutes ? `Patients now see "Doctor running about ${minutes} minutes late".` : 'Running-late notice removed.',
  )
  const setCheckin = (on) => run(() => api(`/queue/${doctorId}/settings${cq}`, { method: 'POST', body: { require_checkin: on } }))
  const addWalkIn = (e) => {
    e.preventDefault()
    run(async () => {
      const a = await api('/walk-in', {
        method: 'POST',
        body: { doctor_id: doctorId, chamber_id: q.chamber_id, name: walkIn.name.trim(), phone: walkIn.phone.trim() || undefined },
      })
      setWalkIn({ name: '', phone: '' })
      return a
    }, (a) => `Walk-in added with serial #${a.serial_no}.`)
  }

  const chamberList = chambers.data || []
  const picker = chamberList.length > 1 && (
    <label className="row small">Chamber
      <select value={picked ?? q?.chamber_id ?? ''} onChange={(e) => { setMsg(null); setPicked(Number(e.target.value)) }}>
        {chamberList.map((c) => (
          <option key={c.id} value={c.id}>{c.name}{c.schedules.some((s) => s.day_of_week === new Date(`${date}T00:00:00Z`).getUTCDay()) ? ' (today)' : ''}</option>
        ))}
      </select>
    </label>
  )

  if (error) return <>{picker}<p className="error">{error.message}</p></>
  if (!q) return <p className="muted">Loading…</p>

  const list = q.appointments
  const current = list.find((a) => a.status === 'in_progress')
  const waiting = list.filter((a) => (a.status === 'booked' && !a.skipped) || a.status === 'waiting')
  const callable = q.require_checkin ? list.filter((a) => a.status === 'waiting') : waiting
  const skipped = list.filter((a) => a.skipped).length
  const done = list.filter((a) => a.status === 'done').length
  const active = (a) => ['booked', 'waiting', 'in_progress'].includes(a.status)

  return (
    <>
      <div className="card">
        <div className="row spread">
          <div>
            <h2>Today · {formatDate(date)}</h2>
            <p className="muted small">
              🏥 {q.chamber_name}{q.chamber_room && ` · ${q.chamber_room}`}
              {q.session ? ` · ${q.session.start_time}–${q.session.end_time}` : ' · does not sit here today'}
            </p>
            {picker}
          </div>
          <div className="row">
            {q.delay && <span className="badge paused">Running {q.delay.minutes} min late</span>}
            {q.is_paused && <span className="badge paused">Paused</span>}
          </div>
        </div>
        <div className="stats">
          <div className="stat"><div className="label">Now serving</div><div className="big-number">{current ? `#${current.serial_no}` : '–'}</div></div>
          <div className="stat"><div className="label">Waiting</div><div className="big-number">{waiting.length}</div></div>
          {q.require_checkin && <div className="stat"><div className="label">Checked in</div><div className="big-number">{callable.length}</div></div>}
          {skipped > 0 && <div className="stat"><div className="label">Skipped</div><div className="big-number">{skipped}</div></div>}
          <div className="stat"><div className="label">Done</div><div className="big-number">{done}</div></div>
          <div className="stat"><div className="label">Min / patient</div><div className="big-number">{Math.round(q.avg_minutes_per_patient)}</div></div>
        </div>
        {controls && (
          <>
            <div className="row" style={{ marginTop: '1rem' }}>
              <button className="big" onClick={next} disabled={busy || q.is_paused || (!current && callable.length === 0)}>
                Next patient ▶
              </button>
              {q.is_paused
                ? <button className="secondary" onClick={() => pause(false)} disabled={busy}>Resume queue</button>
                : <button className="secondary" onClick={() => pause(true)} disabled={busy}>Pause queue</button>}
            </div>
            {q.require_checkin && !current && callable.length === 0 && waiting.length > 0 && (
              <p className="muted small">Nobody has checked in yet. Press <strong>Check in</strong> next to a patient when they arrive.</p>
            )}
          </>
        )}
        {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
      </div>

      {controls && (
        <div className="grid">
          <div className="card">
            <h3>⏰ Doctor running late?</h3>
            {q.delay ? (
              <>
                <p>Patients see: <strong>about {q.delay.minutes} minutes late</strong>{q.delay.note && <> ({q.delay.note})</>},
                  start at {formatTime(q.delay.until)}. It clears when you press Next.</p>
                <button className="secondary" onClick={() => late(0)} disabled={busy}>Remove notice</button>
              </>
            ) : (
              <>
                <p className="muted small">Tell every waiting patient, so they stay home longer.</p>
                <input placeholder="Note (optional), e.g. In the OT" value={lateNote}
                  onChange={(e) => setLateNote(e.target.value)} maxLength={200} style={{ width: '100%', marginBottom: '0.5rem' }} />
                <div className="row">
                  {LATE_CHOICES.map((m) => (
                    <button key={m} className="secondary" onClick={() => late(m)} disabled={busy}>{m} min late</button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="card">
            <h3>📍 Check-in</h3>
            <p className="muted small">Patients check in on their phone with today&apos;s code, or you press Check in.</p>
            <div className="code">{q.checkin_code}</div>
            <label className="row small" style={{ marginTop: '0.5rem' }}>
              <input type="checkbox" checked={q.require_checkin} onChange={(e) => setCheckin(e.target.checked)} disabled={busy} />
              Call only checked-in patients (skip anyone not here; they rejoin after 2 patients)
            </label>
          </div>

          <div className="card">
            <h3>Add a walk-in patient</h3>
            <form onSubmit={addWalkIn}>
              <input placeholder="Name" value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })}
                required style={{ width: '100%', marginBottom: '0.5rem' }} />
              <div className="row">
                <input placeholder="Phone (optional)" value={walkIn.phone} onChange={(e) => setWalkIn({ ...walkIn, phone: e.target.value })} inputMode="tel" />
                <button disabled={busy}>Add</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="card" style={{ marginTop: controls ? '1.25rem' : 0 }}>
        <h3>Patients in call order ({list.filter((a) => a.status !== 'cancelled').length})</h3>
        {list.length === 0 && <p className="muted">No patients yet today.</p>}
        {list.length > 0 && (
          <table>
            <thead>
              <tr><th>Serial</th><th>Patient</th><th>Phone</th><th>Status</th><th>Arrived</th><th>Called</th>{controls && <th />}</tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className={a.status === 'in_progress' ? 'current' : active(a) ? '' : 'faded'}>
                  <td><strong>#{a.serial_no}</strong></td>
                  <td>{a.patient_name}{a.is_walk_in && <span className="muted small"> (walk-in)</span>}</td>
                  <td className="small">{a.patient_phone || '–'}</td>
                  <td><span className={`badge ${a.skipped ? 'skipped' : a.status}`}>{statusLabel(a)}</span></td>
                  <td className="small">{formatTime(a.checked_in_at)}</td>
                  <td className="small">{formatTime(a.called_at)}</td>
                  {controls && (
                    <td className="row">
                      {a.status === 'booked' && <button onClick={() => mark(a.id, 'check-in')} disabled={busy}>Check in</button>}
                      {active(a) && <button className="secondary" onClick={() => mark(a.id, 'done')} disabled={busy}>Done</button>}
                      {active(a) && <button className="danger" onClick={() => mark(a.id, 'no-show')} disabled={busy}>No-show</button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}
