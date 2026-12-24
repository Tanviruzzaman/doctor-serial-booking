import { Link } from 'react-router-dom'
import { mapUrl } from '../api'
import { HOSPITAL_TYPES } from '../content'

export default function HospitalCard({ hospital: h }) {
  const type = HOSPITAL_TYPES[h.type] || HOSPITAL_TYPES.hospital
  const map = mapUrl(h)
  return (
    <div className="card hospital-card">
      <div className="row spread">
        <span className="chip">{type.icon} {type.en} · <span className="bn">{type.bn}</span></span>
        {h.bookable
          ? <span className="badge ok">✓ অনলাইন সিরিয়াল</span>
          : <span className="badge">শুধু তথ্য</span>}
      </div>
      <h3><Link to={`/hospitals/${h.id}`}>{h.name}</Link></h3>
      {h.name_bn && <div className="bn muted">{h.name_bn}</div>}
      <div className="doctor-info">
        {(h.address || h.area) && <div>📍 {[h.address, h.area && !(h.address || '').includes(h.area) ? h.area : null].filter(Boolean).join(', ')}</div>}
        {h.phone && <div>📞 <a href={`tel:${h.phone}`}>{h.phone}</a></div>}
        {h.bookable && <div>👨‍⚕️ {h.doctors_count} doctor{h.doctors_count === 1 ? '' : 's'} take online serials</div>}
      </div>
      <div className="row">
        <Link to={`/hospitals/${h.id}`}><button className={h.bookable ? '' : 'secondary'}>{h.bookable ? 'See doctors' : 'Details'}</button></Link>
        {map && <a href={map} target="_blank" rel="noreferrer"><button className="secondary">🗺 Map</button></a>}
      </div>
    </div>
  )
}
