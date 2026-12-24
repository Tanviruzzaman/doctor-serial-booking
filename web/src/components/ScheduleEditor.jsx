import { useEffect, useState } from 'react'
import { DAYS, api } from '../api'

/** Edit one chamber's weekly schedule: which days, which hours, and the daily patient limit. */
export default function ScheduleEditor({ chamberId, title = 'Weekly schedule', onSaved }) {
  const [rows, setRows] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api(`/chambers/${chamberId}`).then((c) => {
      const byDay = new Map(c.schedules.map((s) => [s.day_of_week, s]))
      setRows(DAYS.map((_, day) => {
        const s = byDay.get(day)
        return s
          ? { day, on: true, start_time: s.start_time, end_time: s.end_time, max_patients: s.max_patients }
          : { day, on: false, start_time: '17:00', end_time: '21:00', max_patients: 30 }
      }))
    }).catch((e) => setMsg({ ok: false, text: e.message }))
  }, [chamberId])

  const update = (day, patch) => setRows(rows.map((r) => (r.day === day ? { ...r, ...patch } : r)))

  async function save() {
    setBusy(true)
    setMsg(null)
    try {
      const body = rows.filter((r) => r.on).map((r) => ({
        day_of_week: r.day, start_time: r.start_time, end_time: r.end_time, max_patients: Number(r.max_patients),
      }))
      await api(`/chambers/${chamberId}/schedules`, { method: 'PUT', body })
      setMsg({ ok: true, text: 'Schedule saved.' })
      onSaved?.()
    } catch (e) {
      setMsg({ ok: false, text: e.message })
    } finally {
      setBusy(false)
    }
  }

  if (!rows) return msg ? <p className="error">{msg.text}</p> : <p className="muted">Loading…</p>

  return (
    <div>
      <h3>{title}</h3>
      <table>
        <thead>
          <tr><th>Day</th><th>Sits</th><th>From</th><th>To</th><th>Daily limit</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.day} className={r.on ? '' : 'faded'}>
              <td>{DAYS[r.day]}</td>
              <td><input type="checkbox" checked={r.on} onChange={(e) => update(r.day, { on: e.target.checked })} /></td>
              <td><input type="time" value={r.start_time} disabled={!r.on} onChange={(e) => update(r.day, { start_time: e.target.value })} /></td>
              <td><input type="time" value={r.end_time} disabled={!r.on} onChange={(e) => update(r.day, { end_time: e.target.value })} /></td>
              <td><input type="number" min={1} max={500} value={r.max_patients} disabled={!r.on} style={{ width: '6rem' }}
                onChange={(e) => update(r.day, { max_patients: e.target.value })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row" style={{ marginTop: '0.75rem' }}>
        <button onClick={save} disabled={busy}>Save schedule</button>
        {msg && <span className={msg.ok ? 'success' : 'error'}>{msg.text}</span>}
      </div>
    </div>
  )
}
