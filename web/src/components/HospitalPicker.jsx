import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { usePoll } from '../hooks'
import { HOSPITAL_TYPES } from '../content'
import DistrictSelect from './DistrictSelect.jsx'

const EMPTY = { name: '', type: 'hospital', address: '', phone: '' }

/**
 * Search the hospital list (thousands, all over Bangladesh) and pick one. If it is missing,
 * a doctor adds it: it waits for the admin, but they can use it for their chamber at once (F7).
 */
export default function HospitalPicker({ value, onChange, current, label = 'Hospital / clinic' }) {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [q, setQ] = useState('')
  const [district, setDistrict] = useState(current?.area || '')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(null)

  const params = new URLSearchParams({ limit: 50, mine: 1, q })
  if (district) params.set('district', district)
  const { data } = usePoll(() => api(`/hospitals?${params}`), [q, district])
  const items = data?.items || []
  const extra = [added, current].filter((h) => h && !items.some((x) => x.id === h.id))
  const options = [...extra, ...items]
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  function openForm() {
    setForm({ ...EMPTY, name: q })
    setMsg(null)
    setAdding(true)
  }

  async function add() {
    setMsg(null)
    if (!form.name.trim() || !district) {
      setMsg({ ok: false, text: 'Give the name and choose the district above.' })
      return
    }
    setBusy(true)
    try {
      const h = await api('/hospitals', { method: 'POST', body: { ...form, district } })
      setAdded(h)
      onChange(String(h.id))
      setAdding(false)
      setMsg({
        ok: true,
        text: isAdmin ? `${h.name} added to the list.` : `${h.name} is chosen for your chamber. The admin will check it before it shows in the public list.`,
      })
    } catch (err) {
      if (err.code === 'HOSPITAL_EXISTS' && err.data?.hospital_id) {
        onChange(String(err.data.hospital_id))
        setQ(form.name)
        setAdding(false)
        setMsg({ ok: true, text: `${err.message.replace(': pick it instead', '')}. We chose it for you.` })
      } else {
        setMsg({ ok: false, text: err.message })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack picker">
      <label>{label}</label>
      <div className="row">
        <DistrictSelect value={district} onChange={setDistrict} allLabel="All districts" aria-label="District" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search hospitals…" aria-label="Search hospitals" style={{ flex: 1 }} />
      </div>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <option value="">— No hospital (private chamber) —</option>
        {options.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name}{h.area ? ` (${h.area})` : ''}{h.status === 'pending' ? ' · waiting for admin' : ''}
          </option>
        ))}
      </select>
      {data && (
        <p className="muted small">
          {data.total > options.length ? `Showing ${items.length} of ${data.total}. Type more of the name to narrow down. ` : ''}
          {!adding && <>Not in the list? <button type="button" className="link" onClick={openForm}>Add a missing hospital</button></>}
        </p>
      )}
      {adding && (
        <div className="subcard stack">
          <strong>Add a missing hospital or clinic</strong>
          <span className="muted small">
            {isAdmin ? 'It is listed at once.' : 'You can use it for your chamber now. The admin checks it before patients see it in the hospital list.'}
          </span>
          <label>Name<input value={form.name} onChange={set('name')} maxLength={200} placeholder="e.g. Green Leaf Clinic" /></label>
          <div className="row">
            <label>Type
              <select value={form.type} onChange={set('type')}>
                {Object.entries(HOSPITAL_TYPES).map(([k, t]) => <option key={k} value={k}>{t.en} · {t.bn}</option>)}
              </select>
            </label>
            <label>District<DistrictSelect value={district} onChange={setDistrict} /></label>
          </div>
          <label>Address<input value={form.address} onChange={set('address')} maxLength={255} placeholder="Road, area, town" /></label>
          <label>Phone (optional)<input value={form.phone} onChange={set('phone')} maxLength={50} /></label>
          <div className="row">
            <button type="button" onClick={add} disabled={busy}>{busy ? 'Adding…' : 'Add hospital'}</button>
            <button type="button" className="secondary" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className={`small ${msg.ok ? 'success' : 'error'}`}>{msg.text}</p>}
    </div>
  )
}
