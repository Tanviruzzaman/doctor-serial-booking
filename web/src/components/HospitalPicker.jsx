import { useState } from 'react'
import { api } from '../api'
import { usePoll } from '../hooks'

/** Search the hospital list (it can hold thousands imported from OpenStreetMap) and pick one. */
export default function HospitalPicker({ value, onChange, current, label = 'Hospital / clinic' }) {
  const [q, setQ] = useState('')
  const { data } = usePoll(() => api(`/hospitals?limit=50&q=${encodeURIComponent(q)}`), [q])
  const items = data?.items || []
  const options = current && !items.some((h) => h.id === current.id) ? [current, ...items] : items
  return (
    <label>{label}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search hospitals…" />
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— No hospital (private chamber) —</option>
        {options.map((h) => <option key={h.id} value={h.id}>{h.name}{h.area ? ` (${h.area})` : ''}</option>)}
      </select>
    </label>
  )
}
