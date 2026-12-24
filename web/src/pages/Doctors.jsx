import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { usePoll } from '../hooks'
import { SPECIALTIES } from '../content'
import DoctorCard from '../components/DoctorCard.jsx'

// Doctor list. Filters live in the URL (?q=&specialty=&area=) so links from the landing page work.
export default function Doctors() {
  const [params, setParams] = useSearchParams()
  const filters = { q: params.get('q') || '', specialty: params.get('specialty') || '', area: params.get('area') || '' }
  const [q, setQ] = useState(filters.q)
  const [area, setArea] = useState(filters.area)
  const specialties = usePoll(() => api('/doctors/meta/specialties'), [])
  const { data, error, loading } = usePoll(() => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v)
    return api(`/doctors?${p}`)
  }, [filters.q, filters.specialty, filters.area])

  function update(next) {
    const merged = { ...filters, ...next }
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v)
    setParams(p)
  }

  const bn = (value) => SPECIALTIES.find((s) => s.value === value)?.bn

  return (
    <>
      <div className="page-head">
        <h1>ডাক্তার খুঁজুন <span className="muted">Find a doctor</span></h1>
        <form className="filters" onSubmit={(e) => { e.preventDefault(); update({ q: q.trim(), area: area.trim() }) }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, specialty or degree" />
          <input value={area} onChange={(e) => setArea(e.target.value)} placeholder="Area (e.g. Rajshahi)" />
          <select value={filters.specialty} onChange={(e) => update({ specialty: e.target.value })}>
            <option value="">All specialties</option>
            {specialties.data?.map((s) => <option key={s} value={s}>{s}{bn(s) ? ` · ${bn(s)}` : ''}</option>)}
          </select>
          <button>Search</button>
          {(filters.q || filters.area || filters.specialty) && (
            <button type="button" className="secondary" onClick={() => { setQ(''); setArea(''); setParams({}) }}>Clear</button>
          )}
        </form>
      </div>
      {loading && <p className="muted">Loading…</p>}
      {error && <p className="error">{error.message}</p>}
      {data && <p className="muted small">{data.length} doctor{data.length === 1 ? '' : 's'} found</p>}
      {data?.length === 0 && <p>No doctor matches. Try another name or area.</p>}
      <div className="grid">
        {data?.map((d) => <DoctorCard key={d.id} doctor={d} />)}
      </div>
    </>
  )
}
