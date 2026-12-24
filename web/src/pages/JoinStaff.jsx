import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.jsx'

// An assistant joins their doctor with the 6-digit invite code the doctor gave them (F8).
export default function JoinStaff() {
  const { joinAsStaff } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ phone: '', code: '', name: '', password: '' })
  const [hasAccount, setHasAccount] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = { phone: form.phone.trim(), code: form.code.trim(), password: form.password }
      if (!hasAccount) body.name = form.name.trim()
      await joinAsStaff(body)
      navigate('/staff')
    } catch (err) {
      if (err.code === 'BAD_LOGIN') setHasAccount(true)
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card" style={{ maxWidth: 480, margin: '0 auto' }}>
      <h1>Join as an assistant</h1>
      <p className="bn" lang="bn">ডাক্তারের দেওয়া ৬ সংখ্যার কোড দিয়ে সহকারী হিসেবে যোগ দিন।</p>
      <p className="muted small">Your doctor added you from their panel and gave you a 6-digit code. After joining you run their queue desk: call the next patient, check patients in, add walk-ins.</p>
      <form className="stack" onSubmit={submit}>
        <label>Your mobile number (the one the doctor entered)
          <input value={form.phone} onChange={set('phone')} inputMode="numeric" placeholder="01712345678" required maxLength={11} />
        </label>
        <label>Invite code
          <input value={form.code} onChange={set('code')} inputMode="numeric" placeholder="6 digits" required maxLength={6}
            style={{ fontSize: '1.3rem', letterSpacing: '0.3em', maxWidth: '12rem' }} />
        </label>
        <label className="check">
          <input type="checkbox" checked={hasAccount} onChange={(e) => setHasAccount(e.target.checked)} />
          This number already has an account here (as a patient)
        </label>
        {!hasAccount && <label>Your name<input value={form.name} onChange={set('name')} required maxLength={100} /></label>}
        <label>{hasAccount ? 'Password of that account' : 'Choose a password (at least 6 characters)'}
          <input type="password" value={form.password} onChange={set('password')} required minLength={hasAccount ? 1 : 6} />
        </label>
        {hasAccount && <p className="muted small">Your account becomes the assistant login. Cancel any upcoming patient bookings first.</p>}
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Joining…' : 'Join'}</button>
      </form>
      <p className="small">No code? Ask your doctor to add you from <strong>My panel → My assistants</strong>. Already joined? <Link to="/login">Log in</Link></p>
    </div>
  )
}
