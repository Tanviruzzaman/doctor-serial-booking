import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.jsx'
import OtpForm from '../components/OtpForm.jsx'

export default function Register() {
  const { register, acceptSession } = useAuth()
  const [mode, setMode] = useState('code')
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', phone: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await register(form.name.trim(), form.phone.trim(), form.password)
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <h1>Create a patient account</h1>
      <div className="seg">
        <button type="button" className={mode === 'code' ? '' : 'secondary'} onClick={() => setMode('code')}>📱 With SMS code</button>
        <button type="button" className={mode === 'password' ? '' : 'secondary'} onClick={() => setMode('password')}>🔑 With a password</button>
      </div>
      {mode === 'code' && <OtpForm purpose="register" onDone={(res) => { acceptSession(res); navigate('/') }} />}
      {mode === 'password' && <form className="stack" onSubmit={submit}>
        <label>Full name
          <input value={form.name} onChange={set('name')} required maxLength={100} />
        </label>
        <label>Phone number
          <input value={form.phone} onChange={set('phone')} placeholder="01712345678" inputMode="tel" required />
        </label>
        <label>Password (at least 6 characters)
          <input type="password" value={form.password} onChange={set('password')} minLength={6} required />
        </label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>}
      <p className="small">Already have an account? <Link to="/login">Log in</Link></p>
      <p className="small">Are you a doctor? <Link to="/doctor-signup">Join as a doctor</Link></p>
    </div>
  )
}
