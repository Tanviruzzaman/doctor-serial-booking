import { useEffect, useState } from 'react'
import { api } from '../api'

/**
 * Log in or sign up with a 6-digit SMS code (F10). Step 1: phone (and name, to sign up) → send.
 * Step 2: type the code. In test mode (no SMS company set up yet) the code is shown here.
 * onDone receives { token, user }.
 */
export default function OtpForm({ purpose = 'login', onDone }) {
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState('phone')
  const [testCode, setTestCode] = useState(null)
  const [wait, setWait] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (wait <= 0) return undefined
    const id = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(id)
  }, [wait])

  async function send(e) {
    e?.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await api('/otp/send', { method: 'POST', body: { phone: phone.trim(), purpose } })
      setTestCode(res.dev_code || null)
      setStep('code')
      setWait(60)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function verify(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = { phone: phone.trim(), code: code.trim() }
      if (purpose === 'register') body.name = name.trim()
      const res = await api(`/otp/${purpose}`, { method: 'POST', body })
      onDone(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (step === 'phone') {
    return (
      <form className="stack" onSubmit={send}>
        {purpose === 'register' && (
          <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} /></label>
        )}
        <label>Phone number
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01712345678" inputMode="tel" required maxLength={11} />
        </label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Sending…' : 'Send me a code by SMS'}</button>
        <p className="muted small bn" lang="bn">আপনার ফোনে ৬ সংখ্যার কোড যাবে। পাসওয়ার্ড মনে রাখতে হবে না।</p>
      </form>
    )
  }

  return (
    <form className="stack" onSubmit={verify}>
      <p className="small">We sent a 6-digit code to <strong>{phone}</strong>. It works for 5 minutes.</p>
      {testCode && (
        <div className="notice warn">
          <span className="icon">🧪</span>
          <div><p><strong>Test mode:</strong> no real SMS is sent yet. Your code is <span className="code">{testCode}</span></p></div>
        </div>
      )}
      <label>Code
        <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code"
          placeholder="6 digits" required maxLength={6} style={{ fontSize: '1.3rem', letterSpacing: '0.3em', maxWidth: '12rem' }} />
      </label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy}>{busy ? 'Checking…' : purpose === 'register' ? 'Create account' : 'Log in'}</button>
      <p className="small">
        {wait > 0 ? <span className="muted">No SMS? You can ask again in {wait} s.</span>
          : <button type="button" className="link" onClick={send} disabled={busy}>Send a new code</button>}
        {' · '}<button type="button" className="link" onClick={() => { setStep('phone'); setCode(''); setError('') }}>Change number</button>
      </p>
    </form>
  )
}
