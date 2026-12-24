import { Link, useParams } from 'react-router-dom'
import { api, mapUrl } from '../api'
import { usePoll } from '../hooks'
import { HOSPITAL_TYPES } from '../content'
import DoctorCard from '../components/DoctorCard.jsx'

export default function HospitalDetail() {
  const { id } = useParams()
  const { data: h, error } = usePoll(() => api(`/hospitals/${id}`), [id])

  if (error) return <p className="error">{error.message}</p>
  if (!h) return <p className="muted">Loading…</p>
  const type = HOSPITAL_TYPES[h.type] || HOSPITAL_TYPES.hospital
  const map = mapUrl(h)

  return (
    <>
      <div className="card hospital-hero">
        <div className="row spread">
          <span className="chip">{type.icon} {type.en} · <span className="bn">{type.bn}</span></span>
          {h.bookable ? <span className="badge ok">✓ অনলাইন সিরিয়াল চালু</span> : <span className="badge">শুধু তথ্য</span>}
        </div>
        <h1>{h.name}</h1>
        {h.name_bn && <div className="bn muted" style={{ fontSize: '1.15rem' }}>{h.name_bn}</div>}
        <div className="doctor-info" style={{ marginTop: '0.75rem' }}>
          {(h.address || h.area) && <div>📍 {[h.address, h.address?.includes(h.area) ? null : h.area].filter(Boolean).join(', ')}</div>}
          {h.phone && <div>📞 <a href={`tel:${h.phone}`}>{h.phone}</a></div>}
          {h.website && <div>🌐 <a href={h.website} target="_blank" rel="noreferrer">{h.website}</a></div>}
        </div>
        {map && <a href={map} target="_blank" rel="noreferrer"><button className="secondary">🗺 Open in map</button></a>}
        {h.source === 'osm' && (
          <p className="muted small">
            Information from <a href={`https://www.openstreetmap.org/${h.osm_id}`} target="_blank" rel="noreferrer">OpenStreetMap</a>.
            It may be incomplete. Please call before visiting.
          </p>
        )}
      </div>

      <h2 className="section-title">ডাক্তার <span>Doctors taking online serials</span></h2>
      {h.doctors.length === 0 ? (
        <div className="card">
          <p>এই প্রতিষ্ঠানে এখনো অনলাইন সিরিয়াল চালু হয়নি।</p>
          <p className="muted small">This place has not joined online booking yet. You can <Link to="/doctors">book another doctor</Link>.</p>
        </div>
      ) : (
        <div className="grid">
          {h.doctors.map((d) => <DoctorCard key={d.id} doctor={d} hideHospital />)}
        </div>
      )}
    </>
  )
}
