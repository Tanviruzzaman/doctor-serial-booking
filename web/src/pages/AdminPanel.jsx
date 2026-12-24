import { useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { api, todayDhaka } from '../api'
import { usePoll } from '../hooks'
import ScheduleEditor from '../components/ScheduleEditor.jsx'

export default function AdminPanel() {
  return (
    <>
      <h1>Admin</h1>
      <div className="tabs">
        <NavLink to="/admin" end>Doctors</NavLink>
        <NavLink to="/admin/hospitals">Hospitals</NavLink>
        <NavLink to="/admin/staff">Staff</NavLink>
        <NavLink to="/admin/reports">Reports</NavLink>
      </div>
      <Routes>
        <Route index element={<DoctorsAdmin />} />
        <Route path="hospitals" element={<HospitalsAdmin />} />
        <Route path="staff" element={<StaffAdmin />} />
        <Route path="reports" element={<Reports />} />
      </Routes>
    </>
  )
}

const EMPTY_DOCTOR = {
  name: '', phone: '', password: '', specialty: '', degree: '', bmdc_no: '', hospital_id: '', chamber: '', area: '', fee: '',
}

/** Search the hospital list (it can hold hundreds imported from OpenStreetMap) and pick one. */
function HospitalPicker({ value, onChange, current }) {
  const [q, setQ] = useState('')
  const { data } = usePoll(() => api(`/hospitals?limit=50&q=${encodeURIComponent(q)}`), [q])
  const items = data?.items || []
  const options = current && !items.some((h) => h.id === current.id) ? [current, ...items] : items
  return (
    <label>Hospital / chamber
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search hospitals…" />
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— No hospital —</option>
        {options.map((h) => <option key={h.id} value={h.id}>{h.name}{h.area ? ` (${h.area})` : ''}</option>)}
      </select>
    </label>
  )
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
      const body = { ...form, fee: form.fee === '' ? undefined : Number(form.fee) }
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
      chamber: d.chamber || '',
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
          <HospitalPicker value={form.hospital_id} onChange={(v) => setForm({ ...form, hospital_id: v })} current={editing?.hospital} />
          <label>Chamber note (room, floor)<input value={form.chamber} onChange={set('chamber')} /></label>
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
          <thead><tr><th>Name</th><th>Specialty</th><th>Hospital</th><th>Fee</th><th /></tr></thead>
          <tbody>
            {data?.map((d) => (
              <tr key={d.id} className={d.active ? '' : 'faded'}>
                <td>{d.name}{!d.active && ' (removed)'}<div className="muted small">{d.degree || '—'} · {d.phone}</div></td>
                <td>{d.specialty}</td>
                <td>{d.hospital?.name || '—'}<div className="muted small">{d.area}</div></td>
                <td>৳{d.fee}</td>
                <td className="row">
                  <button className="secondary" onClick={() => edit(d)}>Edit</button>
                  <button className="secondary" onClick={() => setScheduleFor(d)}>Schedule</button>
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
          <h2>Schedule of {scheduleFor.name}</h2>
          <ScheduleEditor key={scheduleFor.id} doctorId={scheduleFor.id} />
        </>
      )}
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
          <label>Area / city<input value={form.area} onChange={set('area')} placeholder="Rajshahi" /></label>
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
