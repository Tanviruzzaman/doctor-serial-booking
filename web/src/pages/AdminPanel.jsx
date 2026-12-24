import { useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { DAYS, api, formatWhen, todayDhaka } from '../api'
import { usePoll } from '../hooks'
import ChamberManager from '../components/ChamberManager.jsx'
import HospitalPicker from '../components/HospitalPicker.jsx'
import DistrictSelect from '../components/DistrictSelect.jsx'

export default function AdminPanel() {
  const pending = usePoll(() => api('/admin/verifications'), [], 30000)
  const hospitalsPending = usePoll(() => api('/admin/hospital-requests'), [], 30000)
  const n = (pending.data?.counts.pending || 0) + (hospitalsPending.data?.counts.pending || 0)
  const reloadCounts = () => { pending.reload(); hospitalsPending.reload() }
  return (
    <>
      <h1>Admin</h1>
      <div className="tabs">
        <NavLink to="/admin/verify">Verify{n > 0 && <span className="badge skipped" style={{ marginLeft: '0.35rem' }}>{n}</span>}</NavLink>
        <NavLink to="/admin" end>Doctors</NavLink>
        <NavLink to="/admin/hospitals">Hospitals</NavLink>
        <NavLink to="/admin/staff">Staff</NavLink>
        <NavLink to="/admin/reports">Reports</NavLink>
        <NavLink to="/admin/messages">SMS</NavLink>
      </div>
      <Routes>
        <Route index element={<DoctorsAdmin />} />
        <Route path="verify" element={<VerificationsAdmin onChange={reloadCounts} />} />
        <Route path="verify/hospitals" element={<HospitalRequestsAdmin onChange={reloadCounts} />} />
        <Route path="hospitals" element={<HospitalsAdmin />} />
        <Route path="staff" element={<StaffAdmin />} />
        <Route path="reports" element={<Reports />} />
        <Route path="messages" element={<MessagesAdmin />} />
      </Routes>
    </>
  )
}

const EMPTY_DOCTOR = {
  name: '', phone: '', password: '', specialty: '', degree: '', bmdc_no: '', hospital_id: '', room: '', area: '', fee: '',
}

function DoctorsAdmin() {
  const { data, error, reload } = usePoll(() => api('/admin/doctors'), [])
  const [form, setForm] = useState(EMPTY_DOCTOR)
  const [editing, setEditing] = useState(null) // doctor being edited
  const [scheduleFor, setScheduleFor] = useState(null)
  const [msg, setMsg] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setMsg(null)
    try {
      const body = { ...form, fee: form.fee === '' ? undefined : Number(form.fee), hospital_id: form.hospital_id || null }
      if (editing) {
        delete body.phone
        delete body.password
        await api(`/admin/doctors/${editing.id}`, { method: 'PUT', body })
        setMsg({ ok: true, text: 'Doctor updated.' })
      } else {
        await api('/admin/doctors', { method: 'POST', body })
        setMsg({ ok: true, text: 'Doctor added. They can log in with this phone and password.' })
      }
      setForm(EMPTY_DOCTOR)
      setEditing(null)
      reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    }
  }

  function edit(d) {
    setEditing(d)
    setForm({
      ...EMPTY_DOCTOR,
      name: d.name,
      specialty: d.specialty || '',
      degree: d.degree || '',
      bmdc_no: d.bmdc_no || '',
      hospital_id: d.hospital ? String(d.hospital.id) : '',
      room: d.chambers?.[0]?.room || '',
      area: d.area || '',
      fee: d.fee ?? '',
    })
  }

  async function setActive(d, active) {
    if (!active && !window.confirm(`Remove ${d.name}? Patients will no longer see this doctor.`)) return
    await (active
      ? api(`/admin/doctors/${d.id}`, { method: 'PUT', body: { active: true } })
      : api(`/admin/doctors/${d.id}`, { method: 'DELETE' }))
    reload()
  }

  return (
    <>
      <div className="card">
        <h2>{editing ? `Edit ${editing.name}` : 'Add a doctor'}</h2>
        <form className="stack" onSubmit={submit}>
          <label>Name<input value={form.name} onChange={set('name')} required /></label>
          {!editing && <label>Phone (login)<input value={form.phone} onChange={set('phone')} required inputMode="tel" /></label>}
          {!editing && <label>Password<input type="password" value={form.password} onChange={set('password')} minLength={6} required /></label>}
          <label>Specialty<input value={form.specialty} onChange={set('specialty')} placeholder="Medicine" /></label>
          <label>Degree<input value={form.degree} onChange={set('degree')} placeholder="MBBS, FCPS (Medicine)" /></label>
          <label>BMDC registration no.<input value={form.bmdc_no} onChange={set('bmdc_no')} placeholder="Check it on bmdc.org.bd" /></label>
          <p className="muted small">First chamber below. More chambers: use <strong>Chambers</strong> in the list, or the doctor adds them in their own panel.</p>
          <HospitalPicker label="Hospital of the first chamber" value={form.hospital_id} onChange={(v) => setForm({ ...form, hospital_id: v })} current={editing?.hospital} />
          <label>Room (number, floor)<input value={form.room} onChange={set('room')} /></label>
          <label>Area<input value={form.area} onChange={set('area')} /></label>
          <label>Fee (৳)<input type="number" min={0} value={form.fee} onChange={set('fee')} /></label>
          <div className="row">
            <button>{editing ? 'Save' : 'Add doctor'}</button>
            {editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setForm(EMPTY_DOCTOR) }}>Cancel</button>}
          </div>
          {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
        </form>
      </div>

      {error && <p className="error">{error.message}</p>}
      <div className="card">
        <h2>Doctors</h2>
        <table>
          <thead><tr><th>Name</th><th>Specialty</th><th>Chambers</th><th>Fee</th><th /></tr></thead>
          <tbody>
            {data?.map((d) => (
              <tr key={d.id} className={d.active ? '' : 'faded'}>
                <td>
                  {d.name}{!d.active && ' (removed)'}
                  {d.status !== 'approved' && <span className={`badge ${d.status === 'rejected' ? 'cancelled' : 'skipped'}`} style={{ marginLeft: '0.35rem' }}>{d.status}</span>}
                  <div className="muted small">{d.degree || '—'} · {d.phone} · BMDC {d.bmdc_no || '—'}</div>
                </td>
                <td>{d.specialty}</td>
                <td>
                  {d.chambers.length === 0 && '—'}
                  {d.chambers.map((c) => <div key={c.id}>{c.name}<span className="muted small"> · {c.area || '—'}</span></div>)}
                </td>
                <td>৳{d.fee}</td>
                <td className="row">
                  <button className="secondary" onClick={() => edit(d)}>Edit</button>
                  <button className="secondary" onClick={() => setScheduleFor(d)}>Chambers</button>
                  {d.active
                    ? <button className="danger" onClick={() => setActive(d, false)}>Remove</button>
                    : <button onClick={() => setActive(d, true)}>Restore</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {scheduleFor && (
        <>
          <h2>Chambers of {scheduleFor.name}</h2>
          <ChamberManager key={scheduleFor.id} doctorId={scheduleFor.id} asAdmin />
        </>
      )}
    </>
  )
}

const ACTION_LABEL = {
  signed_up: 'Signed up', resubmitted: 'Sent again', approved: 'Approved', rejected: 'Rejected', added_by_admin: 'Added by admin',
}

/**
 * Verification queue (F13). The admin checks each doctor's BMDC number in the BMDC register,
 * then approves (profile goes public with a Verified badge) or rejects with a reason the doctor sees.
 */
function VerificationsAdmin({ onChange }) {
  const [status, setStatus] = useState('pending')
  const { data, error, reload } = usePoll(() => api(`/admin/verifications?status=${status}`), [status])
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function decide(d, approve) {
    let body
    if (approve) {
      if (!window.confirm(`Approve ${d.name} (BMDC ${d.bmdc_no})? Patients will see this profile and can book.`)) return
    } else {
      const reason = window.prompt(`Why can't ${d.name} be verified? The doctor will see this.`, 'BMDC register shows a different name or number.')
      if (!reason) return
      body = { reason }
    }
    setBusy(true)
    setMsg(null)
    try {
      await api(`/admin/doctors/${d.id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body })
      setMsg({ ok: true, text: `${d.name}: ${approve ? 'approved' : 'rejected'}.` })
      await reload()
      onChange?.()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const counts = data?.counts || {}
  return (
    <>
      <div className="card">
        <VerifySwitch />
        <div className="row spread">
          <h2>Verify doctors</h2>
          <div className="row">
            {['pending', 'rejected', 'approved'].map((s) => (
              <button key={s} className={status === s ? '' : 'secondary'} onClick={() => setStatus(s)}>
                {s[0].toUpperCase() + s.slice(1)} ({counts[s] ?? 0})
              </button>
            ))}
          </div>
        </div>
        <p className="muted small">
          For each doctor, search their BMDC number on the <a href="https://www.bmdc.org.bd/" target="_blank" rel="noreferrer">BMDC website</a> and
          check that the name and degree match. Then approve, or reject with a reason they can fix.
        </p>
        {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
        {error && <p className="error">{error.message}</p>}
        {data?.items.length === 0 && <p className="muted">Nobody here.</p>}
      </div>

      {data?.items.map((d) => (
        <div className="card" key={d.id}>
          <div className="row spread">
            <div>
              <h3>{d.name}</h3>
              <div className="degree">{d.degree}</div>
              <p className="muted small">{d.specialty} · 📞 {d.phone}{d.experience_years != null && ` · ${d.experience_years} years`}{d.languages && ` · ${d.languages}`}</p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="muted small">BMDC no.</div>
              <div className="code" style={{ fontSize: '1.4rem', letterSpacing: '0.05em' }}>{d.bmdc_no}</div>
              <div className="muted small">sent {formatWhen(d.submitted_at)}</div>
            </div>
          </div>
          {d.about && <p>{d.about}</p>}
          {d.rejection_reason && <p className="error small">Rejected because: {d.rejection_reason}</p>}
          <p className="small"><strong>Chambers:</strong>{' '}
            {d.chambers.length === 0 ? <span className="muted">none yet</span> : d.chambers.map((c) => (
              <span key={c.id} className="chip" style={{ marginRight: '0.35rem' }}>
                {c.name}{c.area && ` · ${c.area}`}{c.schedules.length > 0 && ` · ${c.schedules.map((x) => DAYS[x.day_of_week].slice(0, 3)).join(', ')}`}
              </span>
            ))}
          </p>
          <details className="small">
            <summary>History ({d.history.length})</summary>
            <ul>
              {d.history.map((h, i) => (
                <li key={i}>{formatWhen(h.created_at)} · {ACTION_LABEL[h.action] || h.action}{h.by && ` by ${h.by}`}{h.note && `: ${h.note}`}</li>
              ))}
            </ul>
          </details>
          <div className="row" style={{ marginTop: '0.75rem' }}>
            {d.status !== 'approved' && <button onClick={() => decide(d, true)} disabled={busy}>✔ Approve</button>}
            <button className="danger" onClick={() => decide(d, false)} disabled={busy}>
              {d.status === 'approved' ? 'Unpublish (reject)' : '✖ Reject'}
            </button>
          </div>
        </div>
      ))}
    </>
  )
}

const SMS_BADGE = { sent: 'ok', pending: 'skipped', failed: 'cancelled' }

/** The SMS outbox (F14). In test mode nothing is sent, so this is where you see the messages. */
function MessagesAdmin() {
  const [status, setStatus] = useState('')
  const { data, error } = usePoll(() => api(`/admin/notifications${status ? `?status=${status}` : ''}`), [status], 10000)
  const counts = data?.counts || {}
  return (
    <div className="card">
      <div className="row spread">
        <h2>SMS messages</h2>
        <div className="row">
          {['', 'pending', 'sent', 'failed'].map((s) => (
            <button key={s || 'all'} className={status === s ? '' : 'secondary'} onClick={() => setStatus(s)}>
              {s ? `${s[0].toUpperCase()}${s.slice(1)} (${counts[s] ?? 0})` : 'All'}
            </button>
          ))}
        </div>
      </div>
      {data?.test_mode && (
        <div className="notice warn">
          <span className="icon">🧪</span>
          <div><p><strong>Test mode:</strong> these messages are not really sent (no SMS company is set up yet). &quot;Sent&quot; means
            the system would have sent it. To send real SMS, set <code>SMS_PROVIDER=http</code> and <code>SMS_HTTP_URL</code> in
            <code>backend/.env</code> (see <code>.env.example</code>).</p></div>
        </div>
      )}
      {error && <p className="error">{error.message}</p>}
      {data?.items.length === 0 && <p className="muted">No messages yet.</p>}
      {data?.items.length > 0 && (
        <table>
          <thead><tr><th>When</th><th>To</th><th>Type</th><th>Message</th><th>Status</th></tr></thead>
          <tbody>
            {data.items.map((n) => (
              <tr key={n.id}>
                <td className="small muted">{formatWhen(n.created_at)}</td>
                <td className="small">{n.phone || 'app only'}</td>
                <td className="small">{n.type}</td>
                <td className="bn small" lang="bn">{n.body}</td>
                <td>
                  <span className={`badge ${SMS_BADGE[n.status] || ''}`}>{n.status}</span>
                  {n.error && <div className="error small">{n.error} (tries: {n.tries})</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function VerifySwitch() {
  return (
    <div className="tabs" style={{ marginTop: 0 }}>
      <NavLink to="/admin/verify" end>👨‍⚕️ Doctors</NavLink>
      <NavLink to="/admin/verify/hospitals">🏥 Hospitals</NavLink>
    </div>
  )
}

/**
 * Hospitals doctors asked to add (F7). Check it is real and not already listed under another
 * spelling. Approve, merge it into the listed one (its chambers move there), or reject with a reason.
 */
function HospitalRequestsAdmin({ onChange }) {
  const [status, setStatus] = useState('pending')
  const { data, error, reload } = usePoll(() => api(`/admin/hospital-requests?status=${status}`), [status])
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function act(h, action, into) {
    let body
    if (action === 'approve' && !window.confirm(`Add ${h.name} (${h.area}) to the public list?`)) return
    if (action === 'merge') {
      if (!window.confirm(`${h.name} is the same place as ${into.name}? Its chambers move to ${into.name} and the copy is deleted.`)) return
      body = { into_id: into.id }
    }
    if (action === 'reject') {
      const reason = window.prompt(`Why can't ${h.name} be added? The doctor will see this.`, 'We could not find this place.')
      if (!reason) return
      body = { reason }
    }
    setBusy(true)
    setMsg(null)
    try {
      await api(`/admin/hospitals/${h.id}/${action}`, { method: 'POST', body })
      setMsg({ ok: true, text: `${h.name}: ${action === 'merge' ? `merged into ${into.name}` : `${action}d`}.` })
      await reload()
      onChange?.()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const counts = data?.counts || {}
  return (
    <>
      <div className="card">
        <VerifySwitch />
        <div className="row spread">
          <h2>Hospitals doctors asked to add</h2>
          <div className="row">
            {['pending', 'rejected', 'approved'].map((s) => (
              <button key={s} className={status === s ? '' : 'secondary'} onClick={() => setStatus(s)}>
                {s[0].toUpperCase() + s.slice(1)} ({counts[s] ?? 0})
              </button>
            ))}
          </div>
        </div>
        <p className="muted small">
          Check that the place is real (call its phone, or look it up on a map) and that it is not already in the list
          under another spelling. If it is, merge it: the doctor&apos;s chamber moves to the listed one.
        </p>
        {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
        {error && <p className="error">{error.message}</p>}
        {data?.items.length === 0 && <p className="muted">Nobody here.</p>}
      </div>

      {data?.items.map((h) => (
        <div className="card" key={h.id}>
          <div className="row spread">
            <div>
              <h3>{h.name}{h.name_bn && <span className="bn muted"> · {h.name_bn}</span>}</h3>
              <p className="muted small">{h.type} · {[h.address, h.area, h.division && `${h.division} division`].filter(Boolean).join(', ')}{h.phone && <> · 📞 <a href={`tel:${h.phone}`}>{h.phone}</a></>}</p>
            </div>
            <div className="muted small" style={{ textAlign: 'right' }}>
              asked by {h.added_by.name}<br />{h.added_by.phone}<br />{h.created_at && formatWhen(h.created_at)}
            </div>
          </div>
          <p className="small"><strong>Chambers here:</strong>{' '}
            {h.chambers.length === 0 ? <span className="muted">none yet</span> : h.chambers.map((c) => c.doctor_name).join(', ')}
          </p>
          {h.rejection_reason && <p className="error small">Rejected because: {h.rejection_reason}</p>}
          <p className="small">
            <a href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(`${h.name} ${h.area || ''}`)}`} target="_blank" rel="noreferrer">Search on the map ↗</a>
          </p>
          {h.possible_duplicates.length > 0 && (
            <div className="notice warn">
              <span className="icon">⚠</span>
              <div>
                <p><strong>Maybe already listed:</strong></p>
                {h.possible_duplicates.map((d) => (
                  <div key={d.id} className="row spread small" style={{ marginBottom: '0.3rem' }}>
                    <span>{d.name}{d.address && ` · ${d.address}`}</span>
                    <button className="secondary" disabled={busy} onClick={() => act(h, 'merge', d)}>Same place: merge</button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {h.status === 'pending' && (
            <div className="row" style={{ marginTop: '0.75rem' }}>
              <button onClick={() => act(h, 'approve')} disabled={busy}>✔ Approve</button>
              <button className="danger" onClick={() => act(h, 'reject')} disabled={busy}>✖ Reject</button>
            </div>
          )}
        </div>
      ))}
    </>
  )
}

const EMPTY_HOSPITAL = { name: '', name_bn: '', type: 'hospital', area: '', address: '', phone: '', website: '', lat: '', lon: '' }

function HospitalsAdmin() {
  const [q, setQ] = useState('')
  const { data, error, reload } = usePoll(() => api(`/hospitals?limit=100&q=${encodeURIComponent(q)}`), [q])
  const [form, setForm] = useState(EMPTY_HOSPITAL)
  const [editing, setEditing] = useState(null)
  const [msg, setMsg] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setMsg(null)
    try {
      if (editing) await api(`/hospitals/${editing.id}`, { method: 'PUT', body: form })
      else await api('/hospitals', { method: 'POST', body: form })
      setMsg({ ok: true, text: editing ? 'Hospital updated.' : 'Hospital added.' })
      setForm(EMPTY_HOSPITAL)
      setEditing(null)
      reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    }
  }

  function edit(h) {
    setEditing(h)
    const f = { ...EMPTY_HOSPITAL }
    for (const k of Object.keys(f)) f[k] = h[k] ?? ''
    setForm(f)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function remove(h) {
    if (!window.confirm(`Delete ${h.name}?`)) return
    try {
      await api(`/hospitals/${h.id}`, { method: 'DELETE' })
      reload()
    } catch (err) {
      window.alert(err.message)
    }
  }

  return (
    <>
      <div className="card">
        <h2>{editing ? `Edit ${editing.name}` : 'Add a hospital or clinic'}</h2>
        <p className="muted small">
          Many hospitals come from OpenStreetMap with only a name and location. Add the address and phone here.
          Re-import with <code>npm run import:osm</code> in the backend folder; your edits to these fields stay unless OpenStreetMap has its own value.
        </p>
        <form className="stack" onSubmit={submit}>
          <label>Name (English)<input value={form.name} onChange={set('name')} required /></label>
          <label>Name (বাংলা)<input value={form.name_bn} onChange={set('name_bn')} /></label>
          <label>Type
            <select value={form.type} onChange={set('type')}>
              <option value="hospital">Hospital</option>
              <option value="clinic">Clinic</option>
              <option value="diagnostic">Diagnostic centre</option>
              <option value="doctors">Doctors&apos; chamber</option>
            </select>
          </label>
          <label>District<DistrictSelect value={form.area} onChange={(v) => setForm({ ...form, area: v })} /></label>
          <label>Address<input value={form.address} onChange={set('address')} /></label>
          <label>Phone<input value={form.phone} onChange={set('phone')} /></label>
          <label>Website<input value={form.website} onChange={set('website')} /></label>
          <div className="row">
            <label>Latitude<input value={form.lat} onChange={set('lat')} placeholder="24.3745" /></label>
            <label>Longitude<input value={form.lon} onChange={set('lon')} placeholder="88.6042" /></label>
          </div>
          <div className="row">
            <button>{editing ? 'Save' : 'Add hospital'}</button>
            {editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setForm(EMPTY_HOSPITAL) }}>Cancel</button>}
          </div>
          {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
        </form>
      </div>

      <div className="card">
        <div className="row spread">
          <h2>Hospitals {data && <span className="muted small">({data.total})</span>}</h2>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" />
        </div>
        {error && <p className="error">{error.message}</p>}
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>Area</th><th>Doctors</th><th>Source</th><th /></tr></thead>
          <tbody>
            {data?.items.map((h) => (
              <tr key={h.id}>
                <td>{h.name}<div className="muted small">{h.address || '—'} {h.phone && `· ${h.phone}`}</div></td>
                <td>{h.type}</td>
                <td>{h.area || '—'}</td>
                <td>{h.doctors_count}</td>
                <td><span className="badge">{h.source === 'osm' ? 'OpenStreetMap' : 'Manual'}</span></td>
                <td className="row">
                  <button className="secondary" onClick={() => edit(h)}>Edit</button>
                  {h.doctors_count === 0 && <button className="danger" onClick={() => remove(h)}>Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.total > data.items.length && <p className="muted small">Showing {data.items.length} of {data.total}. Search to narrow down.</p>}
      </div>
    </>
  )
}

function StaffAdmin() {
  const staff = usePoll(() => api('/admin/staff'), [])
  const doctors = usePoll(() => api('/admin/doctors'), [])
  const [form, setForm] = useState({ name: '', phone: '', password: '', doctor_id: '' })
  const [msg, setMsg] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const doctorName = (id) => doctors.data?.find((d) => d.id === id)?.name || '–'

  async function submit(e) {
    e.preventDefault()
    setMsg(null)
    try {
      await api('/admin/staff', { method: 'POST', body: { ...form, doctor_id: Number(form.doctor_id) } })
      setForm({ name: '', phone: '', password: '', doctor_id: '' })
      setMsg({ ok: true, text: 'Staff account created.' })
      staff.reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    }
  }

  return (
    <>
      <div className="card">
        <h2>Add a staff member</h2>
        <form className="stack" onSubmit={submit}>
          <label>Name<input value={form.name} onChange={set('name')} required /></label>
          <label>Phone (login)<input value={form.phone} onChange={set('phone')} required inputMode="tel" /></label>
          <label>Password<input type="password" value={form.password} onChange={set('password')} minLength={6} required /></label>
          <label>Works for
            <select value={form.doctor_id} onChange={set('doctor_id')} required>
              <option value="">Choose a doctor</option>
              {doctors.data?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <button>Add staff</button>
          {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
        </form>
      </div>
      <div className="card">
        <h2>Staff</h2>
        <table>
          <thead><tr><th>Name</th><th>Phone</th><th>Doctor</th></tr></thead>
          <tbody>
            {staff.data?.map((s) => (
              <tr key={s.id}><td>{s.name}</td><td>{s.phone}</td><td>{doctorName(s.doctor_id)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Reports() {
  const [range, setRange] = useState({ from: todayDhaka(-6), to: todayDhaka() })
  const { data, error } = usePoll(() => api(`/reports?from=${range.from}&to=${range.to}`), [range.from, range.to])

  return (
    <>
      <div className="card row">
        <label>From<input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To<input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
      </div>
      {error && <p className="error">{error.message}</p>}
      {data && (
        <>
          <div className="card stats">
            <div className="stat"><div className="label">Bookings</div><div className="big-number">{data.totals.bookings}</div></div>
            <div className="stat"><div className="label">Seen</div><div className="big-number">{data.totals.done}</div></div>
            <div className="stat"><div className="label">No-show rate</div><div className="big-number">{data.no_show_rate}%</div></div>
            <div className="stat"><div className="label">Avg min / patient</div><div className="big-number">{data.avg_minutes_per_patient ?? '–'}</div></div>
          </div>
          <div className="card">
            <h2>Per day</h2>
            {data.days.length === 0 && <p className="muted">No bookings in this range.</p>}
            {data.days.length > 0 && (
              <table>
                <thead><tr><th>Date</th><th>Bookings</th><th>Done</th><th>No-show</th><th>Cancelled</th></tr></thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.date}><td>{d.date}</td><td>{d.bookings}</td><td>{d.done}</td><td>{d.no_show}</td><td>{d.cancelled}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </>
  )
}
