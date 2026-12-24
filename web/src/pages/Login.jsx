import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { homeFor, useAuth } from '../auth.jsx'
import OtpForm from '../components/OtpForm.jsx'

export default function Login() {
  const { login, acceptSession } = useAuth()
  const [mode, setMode] = useState('code')
  const navigate = useNavigate()
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const user = await login(phone.trim(), password)
      navigate(homeFor(user))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <h1>Log in</h1>
      <div className="seg">
        <button type="button" className={mode === 'code' ? '' : 'secondary'} onClick={() => setMode('code')}>📱 SMS code</button>
        <button type="button" className={mode === 'password' ? '' : 'secondary'} onClick={() => setMode('password')}>🔑 Password</button>
      </div>
      {mode === 'code' && <OtpForm purpose="login" onDone={(res) => navigate(homeFor(acceptSession(res)))} />}
      {mode === 'password' && <form className="stack" onSubmit={submit}>
        <label>Phone number
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01712345678" inputMode="tel" required />
        </label>
        <label>Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>}
      <p className="small">New patient? <Link to="/register">Create an account</Link></p>
      <p className="small">Assistant with an invite code from your doctor? <Link to="/join-staff">Join here</Link></p>
    </div>
  )
}
