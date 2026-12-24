import { useState } from 'react'
import { api, formatWhen } from '../api'
import { usePoll } from '../hooks'

/**
 * The doctor's own assistants (F8). Invite by name and phone: the doctor gets a 6-digit code to give
 * the assistant in person, who joins at /join-staff. Remove an assistant at any time.
 */
export default function StaffManager() {
  const { data, error, reload } = usePoll(() => api('/staff'), [])
  const [form, setForm] = useState({ name: '', phone: '' })
  const [shown, setShown] = useState(null) // { name, phone, code } just created
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function run(fn, ok) {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      if (ok) setMsg({ ok: true, text: ok })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const invite = (e) => {
    e.preventDefault()
    run(async () => {
      const res = await api('/staff/invites', { method: 'POST', body: { name: form.name.trim(), phone: form.phone.trim() } })
      setShown({ ...res.invite, code: res.code })
      setForm({ name: '', phone: '' })
    })
  }
  const renew = (i) => run(async () => {
    const res = await api(`/staff/invites/${i.id}/code`, { method: 'POST' })
    setShown({ ...res.invite, code: res.code })
  })
  const cancel = (i) => run(() => api(`/staff/invites/${i.id}`, { method: 'DELETE' }), `Invite for ${i.name} cancelled.`)
  const remove = (s) => {
    if (!window.confirm(`Remove ${s.name} as your assistant? They can no longer run your queue.`)) return
    run(() => api(`/staff/${s.id}`, { method: 'DELETE' }), `${s.name} removed.`)
  }

  const full = data && data.staff.length + data.invites.filter((i) => i.status === 'pending').length >= data.max
  const joinUrl = `${window.location.origin}/join-staff`

  return (
    <div className="card">
      <h2>🧑‍💼 My assistants</h2>
      <p className="muted small">
        Your assistant runs the queue desk: calls the next patient, checks patients in, adds walk-ins and sets "running late".
        Up to {data?.max ?? 5} assistants.
      </p>
      {error && <p className="error">{error.message}</p>}

      {shown && (
        <div className="notice info">
          <span className="icon">🔑</span>
          <div>
            <p>Give this code to <strong>{shown.name}</strong> ({shown.phone}) in person:</p>
            <div className="code" style={{ fontSize: '2rem', letterSpacing: '0.3em' }}>{shown.code}</div>
            <p className="small">They open <strong>{joinUrl}</strong> and enter their number and this code. It works once, until {formatWhen(shown.expires_at)}. It is not shown again: if it is lost, make a new one.</p>
            <p className="bn small" lang="bn">এই কোডটি আপনার সহকারীকে দিন। তিনি {joinUrl} পেজে নম্বর ও কোড দিয়ে যোগ দেবেন।</p>
            <button className="secondary" onClick={() => setShown(null)}>Done</button>
          </div>
        </div>
      )}

      {data?.staff.length > 0 && (
        <table>
          <thead><tr><th>Assistant</th><th>Phone</th><th>Since</th><th /></tr></thead>
          <tbody>
            {data.staff.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td><td>{s.phone}</td><td className="small muted">{formatWhen(s.created_at)}</td>
                <td><button className="danger" onClick={() => remove(s)} disabled={busy}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {data?.invites.length > 0 && (
        <>
          <h3>Waiting to join</h3>
          {data.invites.map((i) => (
            <div key={i.id} className="row spread small" style={{ marginBottom: '0.4rem' }}>
              <span>{i.name} · {i.phone} · {i.status === 'expired' ? <span className="error">code expired</span> : <>code valid until {formatWhen(i.expires_at)}</>}</span>
              <span className="row">
                <button className="secondary" onClick={() => renew(i)} disabled={busy}>New code</button>
                <button className="secondary" onClick={() => cancel(i)} disabled={busy}>Cancel</button>
              </span>
            </div>
          ))}
        </>
      )}

      {full ? (
        <p className="muted small">You have the most assistants allowed. Remove one or cancel an invite to add another.</p>
      ) : (
        <form className="row" onSubmit={invite} style={{ marginTop: '0.75rem', alignItems: 'flex-end' }}>
          <label>Name<input value={form.name} onChange={set('name')} required maxLength={100} placeholder="e.g. Rina Begum" /></label>
          <label>Mobile number<input value={form.phone} onChange={set('phone')} required maxLength={11} inputMode="numeric" placeholder="01712345678" /></label>
          <button disabled={busy}>Invite assistant</button>
        </form>
      )}
      {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
    </div>
  )
}
