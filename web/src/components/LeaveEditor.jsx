import { useState } from 'react'
import { api, formatDate, todayDhaka } from '../api'
import { usePoll } from '../hooks'

/** Leave or holiday (F4): block dates; bookings on them are cancelled and patients are told. */
export default function LeaveEditor({ doctorId }) {
  const { data: leaves, error, reload } = usePoll(() => api(`/doctors/${doctorId}/leaves`), [doctorId])
  const [form, setForm] = useState({ from_date: todayDhaka(1), to_date: todayDhaka(1), reason: '' })
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function add(e) {
    e.preventDefault()
    const range = form.from_date === form.to_date ? formatDate(form.from_date) : `${formatDate(form.from_date)} to ${formatDate(form.to_date)}`
    if (!window.confirm(`Block ${range}? Every booking on these days will be cancelled.`)) return
    setBusy(true)
    setMsg(null)
    try {
      const res = await api(`/doctors/${doctorId}/leaves`, {
        method: 'POST',
        body: { from_date: form.from_date, to_date: form.to_date, reason: form.reason.trim() || undefined },
      })
      setMsg({ ok: true, text: `Leave saved. ${res.cancelled_bookings} booking${res.cancelled_bookings === 1 ? '' : 's'} cancelled; those patients see the notice in My bookings.` })
      setForm({ ...form, reason: '' })
      reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function remove(l) {
    if (!window.confirm('Remove this leave? Cancelled bookings stay cancelled; patients can book again.')) return
    try {
      await api(`/doctors/${doctorId}/leaves/${l.id}`, { method: 'DELETE' })
      reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    }
  }

  return (
    <div className="card">
      <h2>🏖️ Leave and holidays</h2>
      <p className="muted small">Block days when the doctor will not sit. New bookings stop, and booked patients are told so they don&apos;t travel for nothing.</p>
      <form className="row" onSubmit={add}>
        <label>From <input type="date" value={form.from_date} min={todayDhaka()}
          onChange={(e) => setForm({ ...form, from_date: e.target.value, to_date: e.target.value > form.to_date ? e.target.value : form.to_date })} required /></label>
        <label>To <input type="date" value={form.to_date} min={form.from_date}
          onChange={(e) => setForm({ ...form, to_date: e.target.value })} required /></label>
        <input placeholder="Reason (optional), e.g. Conference" value={form.reason}
          onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={200} />
        <button disabled={busy}>Add leave</button>
      </form>
      {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
      {error && <p className="error">{error.message}</p>}
      {leaves?.length > 0 && (
        <table style={{ marginTop: '1rem' }}>
          <tbody>
            {leaves.map((l) => (
              <tr key={l.id}>
                <td>{formatDate(l.from_date)}{l.to_date !== l.from_date && <> – {formatDate(l.to_date)}</>}</td>
                <td className="muted">{l.reason || ''}</td>
                <td><button className="danger" onClick={() => remove(l)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {leaves?.length === 0 && <p className="muted small" style={{ marginTop: '0.75rem' }}>No upcoming leave.</p>}
    </div>
  )
}
