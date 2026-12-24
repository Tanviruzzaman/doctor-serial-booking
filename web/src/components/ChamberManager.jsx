import { useState } from 'react'
import { DAY_SHORT } from '../content'
import { api } from '../api'
import { usePoll } from '../hooks'
import HospitalPicker from './HospitalPicker.jsx'
import ScheduleEditor from './ScheduleEditor.jsx'

const EMPTY = { hospital_id: '', name: '', address: '', area: '', room: '', fee: '' }

function toBody(form) {
  return {
    hospital_id: form.hospital_id || null,
    name: form.name.trim() || undefined,
    address: form.address.trim() || null,
    area: form.area.trim() || null,
    room: form.room.trim() || null,
    fee: form.fee === '' ? null : Number(form.fee),
  }
}

/**
 * A doctor's chambers (F5): each one is a place with its own fee, room, weekly schedule,
 * serial numbers and live queue. `doctorId` is needed by the admin; a doctor manages their own.
 */
export default function ChamberManager({ doctorId, asAdmin = false }) {
  const { data: chambers, error, reload } = usePoll(() => api(`/chambers?doctor_id=${doctorId}&all=1`), [doctorId])
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState(null)
  const [scheduleOf, setScheduleOf] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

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

  function submit(e) {
    e.preventDefault()
    const body = toBody(form)
    run(async () => {
      if (editing) {
        await api(`/chambers/${editing.id}`, { method: 'PUT', body })
      } else {
        const c = await api('/chambers', { method: 'POST', body: asAdmin ? { ...body, doctor_id: doctorId } : body })
        setScheduleOf(c.id)
      }
      setForm(EMPTY)
      setEditing(null)
    }, editing ? 'Chamber saved.' : 'Chamber added. Now set its days and hours below.')
  }

  function edit(c) {
    setEditing(c)
    setForm({
      hospital_id: c.hospital ? String(c.hospital.id) : '',
      name: c.name || '',
      address: c.hospital ? '' : c.address || '',
      area: c.area || '',
      room: c.room || '',
      fee: c.fee ?? '',
    })
  }

  const setActive = (c, active) => {
    if (!active && !window.confirm(`Switch off ${c.name}? Patients can no longer book there.`)) return
    run(() => (active
      ? api(`/chambers/${c.id}`, { method: 'PUT', body: { active: true } })
      : api(`/chambers/${c.id}`, { method: 'DELETE' })))
  }

  return (
    <div className="card">
      <h2>🏥 Chambers</h2>
      <p className="muted small">
        Add every place where the doctor sits: a hospital in the morning, a diagnostic centre in the evening, a home
        chamber on Friday. Each chamber has its own fee, schedule, serial numbers and live queue.
      </p>
      {error && <p className="error">{error.message}</p>}
      {chambers?.length === 0 && <p className="muted">No chamber yet. Add the first one below.</p>}

      {chambers?.length > 0 && (
        <table>
          <thead><tr><th>Chamber</th><th>Days</th><th>Fee</th><th /></tr></thead>
          <tbody>
            {chambers.map((c) => (
              <tr key={c.id} className={c.active ? '' : 'faded'}>
                <td>
                  <strong>{c.name}</strong>{!c.active && ' (switched off)'}
                  <div className="muted small">{[c.room, c.address, c.area].filter(Boolean).join(' · ')}</div>
                </td>
                <td className="small">
                  {c.schedules.length === 0
                    ? <span className="error">No days set</span>
                    : c.schedules.map((s) => <div key={s.day_of_week}>{DAY_SHORT[s.day_of_week]} {s.start_time}–{s.end_time}</div>)}
                </td>
                <td>{c.fee == null ? '–' : `৳${c.fee}`}</td>
                <td className="row">
                  <button className="secondary" onClick={() => edit(c)} disabled={busy}>Edit</button>
                  <button className="secondary" onClick={() => setScheduleOf(scheduleOf === c.id ? null : c.id)}>Days &amp; hours</button>
                  {c.active
                    ? <button className="danger" onClick={() => setActive(c, false)} disabled={busy}>Switch off</button>
                    : <button onClick={() => setActive(c, true)} disabled={busy}>Switch on</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {scheduleOf && chambers?.some((c) => c.id === scheduleOf) && (
        <div style={{ marginTop: '1rem' }}>
          <ScheduleEditor key={scheduleOf} chamberId={scheduleOf} onSaved={reload}
            title={`Days and hours: ${chambers.find((c) => c.id === scheduleOf).name}`} />
        </div>
      )}

      <h3 style={{ marginTop: '1.25rem' }}>{editing ? `Edit ${editing.name}` : 'Add a chamber'}</h3>
      <form className="stack" onSubmit={submit}>
        <HospitalPicker value={form.hospital_id} onChange={(v) => setForm({ ...form, hospital_id: v })} current={editing?.hospital} />
        <label>Chamber name {form.hospital_id ? '(optional: the hospital name is used)' : ''}
          <input value={form.name} onChange={set('name')} placeholder={form.hospital_id ? '' : 'e.g. Home chamber'} required={!form.hospital_id} maxLength={150} />
        </label>
        {!form.hospital_id && (
          <label>Address<input value={form.address} onChange={set('address')} placeholder="Road, area, city" maxLength={255} /></label>
        )}
        <div className="row">
          <label>Area / city<input value={form.area} onChange={set('area')} placeholder={form.hospital_id ? 'From the hospital' : 'Rajshahi'} maxLength={100} /></label>
          <label>Room<input value={form.room} onChange={set('room')} placeholder="Room 204, 2nd floor" maxLength={50} /></label>
          <label>Fee (৳)<input type="number" min={0} value={form.fee} onChange={set('fee')} /></label>
        </div>
        <div className="row">
          <button disabled={busy}>{editing ? 'Save chamber' : 'Add chamber'}</button>
          {editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setForm(EMPTY) }}>Cancel</button>}
        </div>
        {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
      </form>
    </div>
  )
}
