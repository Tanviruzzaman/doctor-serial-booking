import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { usePoll } from '../hooks'
import QueueBoard from '../components/QueueBoard.jsx'
import ChamberManager from '../components/ChamberManager.jsx'
import LeaveEditor from '../components/LeaveEditor.jsx'
import StaffManager from '../components/StaffManager.jsx'
import DoctorProfileFields, { profileBody } from '../components/DoctorProfileFields.jsx'

function toForm(d) {
  return {
    name: d.name || '',
    specialty: d.specialty || '',
    degree: d.degree || '',
    bmdc_no: d.bmdc_no || '',
    experience_years: d.experience_years ?? '',
    languages: d.languages || '',
    about: d.about || '',
  }
}

/** Where the doctor's verification stands (F6, F13). */
function StatusBanner({ me }) {
  if (me.status === 'approved') {
    return (
      <div className="notice info">
        <span className="icon">✔</span>
        <div><p><strong>BMDC verified.</strong> Patients can find you and book serials. <Link to={`/doctors/${me.id}`}>See your public page</Link></p></div>
      </div>
    )
  }
  if (me.status === 'rejected') {
    return (
      <div className="notice danger">
        <span className="icon">✖</span>
        <div>
          <p><strong>The admin could not verify your profile.</strong></p>
          <p>Reason: {me.rejection_reason}</p>
          <p>Fix your profile below and press <strong>Save and send again</strong>.</p>
        </div>
      </div>
    )
  }
  return (
    <div className="notice warn">
      <span className="icon">⏳</span>
      <div>
        <p><strong>Waiting for verification.</strong> The admin is checking your BMDC number ({me.bmdc_no}). Patients
          will see you after that.</p>
        <p>Meanwhile, add your chambers and their days and hours below, so you are ready on day one.</p>
        <p className="bn" lang="bn">আপনার বিএমডিসি নম্বর যাচাই হচ্ছে। এর মধ্যে চেম্বার ও সময় যোগ করে রাখুন।</p>
      </div>
    </div>
  )
}

/** Hospitals this doctor asked the admin to add (F7), and what happened to each. */
function HospitalRequests() {
  const { data } = usePoll(() => api('/hospitals/mine/requests'), [], 60000)
  if (!data?.length) return null
  const label = { pending: ['⏳ waiting for the admin', 'skipped'], approved: ['✔ added to the list', 'ok'], rejected: ['✖ not added', 'cancelled'] }
  return (
    <div className="card">
      <h2>🏥 Hospitals you asked to add</h2>
      <ul className="plain">
        {data.map((h) => (
          <li key={h.id} style={{ marginBottom: '0.4rem' }}>
            <strong>{h.name}</strong> <span className="muted small">({h.area})</span>{' '}
            <span className={`badge ${label[h.status][1]}`}>{label[h.status][0]}</span>
            {h.rejection_reason && <div className="small muted">Reason: {h.rejection_reason}. Your chamber there still works as a private chamber.</div>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ProfileEditor({ me, onSaved }) {
  const [form, setForm] = useState(() => toForm(me))
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const body = { name: form.name.trim(), ...profileBody(form) }
      if (me.status === 'approved') delete body.bmdc_no
      await api('/doctors/me', { method: 'PUT', body })
      setMsg({ ok: true, text: me.status === 'rejected' ? 'Sent again for verification.' : 'Profile saved.' })
      onSaved()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <h2>👨‍⚕️ My profile</h2>
      <form className="stack" onSubmit={save}>
        <label>Full name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={100} /></label>
        <DoctorProfileFields form={form} setForm={setForm} bmdcLocked={me.status === 'approved'} />
        <div className="row">
          <button disabled={busy}>{me.status === 'rejected' ? 'Save and send again' : 'Save profile'}</button>
          {msg && <span className={msg.ok ? 'success' : 'error'}>{msg.text}</span>}
        </div>
      </form>
    </div>
  )
}

export default function DoctorPanel() {
  const { user, refresh } = useAuth()
  const { data: me, error, reload } = usePoll(() => api('/doctors/me'), [user.doctor_id])
  if (!user.doctor_id) return <p className="error">Your account has no doctor profile. Ask the admin.</p>
  if (error) return <p className="error">{error.message}</p>
  if (!me) return <p className="muted">Loading…</p>

  const saved = async () => {
    await reload()
    await refresh()
  }
  const approved = me.status === 'approved'

  return (
    <>
      <h1>{me.name}</h1>
      <StatusBanner me={me} />
      {approved && <QueueBoard doctorId={user.doctor_id} controls />}
      <ChamberManager doctorId={user.doctor_id} />
      <HospitalRequests />
      {approved && <LeaveEditor doctorId={user.doctor_id} />}
      {approved && <StaffManager />}
      <ProfileEditor key={`${me.status}-${me.bmdc_no}`} me={me} onSaved={saved} />
    </>
  )
}
