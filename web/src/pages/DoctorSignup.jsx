import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.jsx'
import DoctorProfileFields, { profileBody } from '../components/DoctorProfileFields.jsx'

const EMPTY = { name: '', phone: '', password: '', specialty: '', degree: '', bmdc_no: '', experience_years: '', languages: '', about: '' }

// Doctor sign-up (F6). After the admin checks the BMDC number, the profile goes public.
export default function DoctorSignup() {
  const { signupDoctor } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await signupDoctor({ name: form.name.trim(), phone: form.phone.trim(), password: form.password, ...profileBody(form) })
      navigate('/doctor')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card" style={{ maxWidth: 720, margin: '0 auto' }}>
      <h1>Join as a doctor</h1>
      <p className="bn" lang="bn">ডাক্তার হিসেবে যোগ দিন: অনলাইনে সিরিয়াল নিন, চেম্বারের ভিড় কমান।</p>
      <ol className="small muted">
        <li>Create your account and profile here.</li>
        <li>Add your chambers (hospital, days, hours, fee) from your panel.</li>
        <li>The admin checks your BMDC number. Once approved, patients can find you and book serials, with a ✔ Verified badge.</li>
      </ol>
      <form className="stack" onSubmit={submit}>
        <label>Full name (as in the BMDC register)
          <input value={form.name} onChange={set('name')} required maxLength={100} placeholder="Dr. …" />
        </label>
        <div className="row">
          <label>Mobile number (for login)
            <input value={form.phone} onChange={set('phone')} placeholder="01712345678" inputMode="tel" required />
          </label>
          <label>Password (at least 6 characters)
            <input type="password" value={form.password} onChange={set('password')} minLength={6} required />
          </label>
        </div>
        <DoctorProfileFields form={form} setForm={setForm} />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Sending…' : 'Create doctor account'}</button>
        <p className="small">Already registered? <Link to="/login">Log in</Link> · Patient? <Link to="/register">Create a patient account</Link></p>
      </form>
    </div>
  )
}
