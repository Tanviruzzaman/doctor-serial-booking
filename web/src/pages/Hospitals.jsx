import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { useDistricts } from '../hooks'
import { HOSPITAL_TYPES } from '../content'
import HospitalCard from '../components/HospitalCard.jsx'
import DistrictSelect from '../components/DistrictSelect.jsx'

const PAGE = 24

export default function Hospitals() {
  const [params, setParams] = useSearchParams()
  const filters = {
    q: params.get('q') || '',
    division: params.get('division') || '',
    district: params.get('district') || params.get('area') || '',
    type: params.get('type') || '',
    bookable: params.get('bookable') || '',
  }
  const [q, setQ] = useState(filters.q)
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const divisions = useDistricts()
  const key = JSON.stringify(filters)

  async function load(offset) {
    setLoading(true)
    try {
      const p = new URLSearchParams({ limit: PAGE, offset })
      for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v)
      const res = await api(`/hospitals?${p}`)
      setItems((prev) => (offset === 0 ? res.items : [...prev, ...res.items]))
      setTotal(res.total)
      setError(null)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(0) }, [key])

  function update(next) {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filters, ...next })) if (v) p.set(k, v)
    setParams(p)
  }

  return (
    <>
      <div className="page-head">
        <h1>হাসপাতাল ও ক্লিনিক <span className="muted">Hospitals & clinics</span></h1>
        <form className="filters" onSubmit={(e) => { e.preventDefault(); update({ q: q.trim() }) }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hospital name" />
          <select value={filters.division} onChange={(e) => update({ division: e.target.value, district: '' })} aria-label="Division">
            <option value="">All divisions</option>
            {divisions.map((v) => <option key={v.name} value={v.name}>{v.name} · {v.name_bn} ({v.count})</option>)}
          </select>
          <DistrictSelect value={filters.district} onChange={(v) => update({ district: v, division: '' })} allLabel="All districts" counts aria-label="District" />
          <select value={filters.type} onChange={(e) => update({ type: e.target.value })}>
            <option value="">All types</option>
            {Object.entries(HOSPITAL_TYPES).map(([k, t]) => <option key={k} value={k}>{t.en} · {t.bn}</option>)}
          </select>
          <label className="check">
            <input type="checkbox" checked={!!filters.bookable} onChange={(e) => update({ bookable: e.target.checked ? '1' : '' })} />
            Online serial only
          </label>
          <button>Search</button>
        </form>
      </div>
      {error && <p className="error">{error.message}</p>}
      {total !== null && <p className="muted small">{total} place{total === 1 ? '' : 's'} found</p>}
      {total === 0 && <p>Nothing matches these filters.</p>}
      <div className="grid">
        {items.map((h) => <HospitalCard key={h.id} hospital={h} />)}
      </div>
      {total !== null && items.length < total && (
        <div className="center">
          <button className="secondary" onClick={() => load(items.length)} disabled={loading}>
            {loading ? 'Loading…' : `Show more (${total - items.length} left)`}
          </button>
        </div>
      )}
    </>
  )
}
