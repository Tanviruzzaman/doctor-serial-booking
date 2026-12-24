import { useState } from 'react'
import { STATUS_LABEL, api, formatDate, formatTime, todayDhaka } from '../api'
import { usePoll } from '../hooks'

/**
 * Today's patient list for one doctor. With `controls`, shows the staff buttons:
 * Next patient, Pause/Resume, Done, No-show and Add walk-in.
 */
export default function QueueBoard({ doctorId, controls = false }) {
  const date = todayDhaka()
  const { data: q, error, reload, setData } = usePoll(
    () => api(`/queue/${doctorId}/list?date=${date}`), [doctorId, date], 10000,
  )
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [walkIn, setWalkIn] = useState({ name: '', phone: '' })

  async function run(fn) {
    setBusy(true)
    setMsg('')
    try {
      const res = await fn()
      if (res?.appointments) setData(res)
      else await reload()
    } catch (err) {
      setMsg(err.message)
    } finally {
      setBusy(false)
    }
  }

  const next = () => run(() => api(`/queue/${doctorId}/next`, { method: 'POST' }))
  const pause = (paused) => run(() => api(`/queue/${doctorId}/pause`, { method: 'POST', body: { paused } }))
  const mark = (id, what) => run(() => api(`/appointments/${id}/${what}`, { method: 'POST' }))
  const addWalkIn = (e) => {
    e.preventDefault()
    run(async () => {
      const a = await api('/walk-in', {
        method: 'POST',
        body: { doctor_id: doctorId, name: walkIn.name.trim(), phone: walkIn.phone.trim() || undefined },
      })
      setWalkIn({ name: '', phone: '' })
      setMsg(`Walk-in added with serial #${a.serial_no}.`)
    })
  }

  if (error) return <p className="error">{error.message}</p>
  if (!q) return <p className="muted">Loading…</p>

  const list = q.appointments
  const current = list.find((a) => a.status === 'in_progress')
  const waiting = list.filter((a) => a.status === 'booked' || a.status === 'waiting')
  const done = list.filter((a) => a.status === 'done').length
  const active = (a) => ['booked', 'waiting', 'in_progress'].includes(a.status)

  return (
    <>
      <div className="card">
        <div className="row spread">
          <h2>Today · {formatDate(date)}</h2>
          {q.is_paused && <span className="badge paused">Paused</span>}
        </div>
        <div className="stats">
          <div className="stat"><div className="label">Now serving</div><div className="big-number">{current ? `#${current.serial_no}` : '–'}</div></div>
          <div className="stat"><div className="label">Waiting</div><div className="big-number">{waiting.length}</div></div>
          <div className="stat"><div className="label">Done</div><div className="big-number">{done}</div></div>
          <div className="stat"><div className="label">Min / patient</div><div className="big-number">{Math.round(q.avg_minutes_per_patient)}</div></div>
        </div>
        {controls && (
          <div className="row" style={{ marginTop: '1rem' }}>
            <button className="big" onClick={next} disabled={busy || q.is_paused || (!current && waiting.length === 0)}>
              Next patient ▶
            </button>
            {q.is_paused
              ? <button className="secondary" onClick={() => pause(false)} disabled={busy}>Resume queue</button>
              : <button className="secondary" onClick={() => pause(true)} disabled={busy}>Pause queue</button>}
          </div>
        )}
        {msg && <p className={msg.startsWith('Walk-in') ? 'success' : 'error'}>{msg}</p>}
      </div>

      {controls && (
        <div className="card">
          <h3>Add a walk-in patient</h3>
          <form className="row" onSubmit={addWalkIn}>
            <input placeholder="Name" value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })} required />
            <input placeholder="Phone (optional)" value={walkIn.phone} onChange={(e) => setWalkIn({ ...walkIn, phone: e.target.value })} inputMode="tel" />
            <button disabled={busy}>Add</button>
          </form>
        </div>
      )}

      <div className="card">
        <h3>Patients ({list.filter((a) => a.status !== 'cancelled').length})</h3>
        {list.length === 0 && <p className="muted">No patients yet today.</p>}
        {list.length > 0 && (
          <table>
            <thead>
              <tr><th>Serial</th><th>Patient</th><th>Phone</th><th>Status</th><th>Called</th>{controls && <th />}</tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className={a.status === 'in_progress' ? 'current' : active(a) ? '' : 'faded'}>
                  <td><strong>#{a.serial_no}</strong></td>
                  <td>{a.patient_name}{a.is_walk_in && <span className="muted small"> (walk-in)</span>}</td>
                  <td className="small">{a.patient_phone || '–'}</td>
                  <td><span className={`badge ${a.status}`}>{STATUS_LABEL[a.status]}</span></td>
                  <td className="small">{formatTime(a.called_at)}</td>
                  {controls && (
                    <td className="row">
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
