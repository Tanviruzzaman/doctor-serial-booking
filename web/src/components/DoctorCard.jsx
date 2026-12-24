import { Link } from 'react-router-dom'
import { DAY_SHORT, SPECIALTIES } from '../content'

const AVATAR_COLORS = ['#0f766e', '#0369a1', '#7c3aed', '#be185d', '#b45309', '#15803d']

function initials(name) {
  return name.replace(/^Dr\.?\s*/i, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
}

/** "৳800", or "৳1,200–1,500" when the chambers charge differently. */
function feeText(d) {
  const fees = (d.chambers || []).map((c) => c.fee).filter((f) => f != null)
  if (!fees.length) return d.fee == null ? '৳–' : `৳${d.fee}`
  const lo = Math.min(...fees)
  const hi = Math.max(...fees)
  return lo === hi ? `৳${lo}` : `৳${lo}–${hi}`
}

/**
 * Doctor card. `hideHospital` is used on a hospital's own page, where repeating
 * the hospital name and address on every card adds nothing.
 */
export default function DoctorCard({ doctor: d, hideHospital = false }) {
  const sp = SPECIALTIES.find((s) => s.value === d.specialty)
  const color = AVATAR_COLORS[d.id % AVATAR_COLORS.length]
  return (
    <div className="card doctor-card">
      <div className="doctor-head">
        <div className="avatar" style={{ background: color }}>{initials(d.name)}</div>
        <div className="doctor-name">
          <h3>{d.name}{d.verified && <span className="verified" title="BMDC registration checked by the admin"> ✔</span>}</h3>
          {d.degree && <div className="degree" title={d.degree}>{d.degree}</div>}
        </div>
      </div>

      {d.specialty && (
        <div><span className="chip" title={sp ? `${d.specialty} · ${sp.bn}` : d.specialty}>{sp?.icon} {d.specialty}</span></div>
      )}

      {!hideHospital && (
        <div className="doctor-info">
          {d.hospital ? (
            <div className="line">🏥 {d.hospital.status === 'pending'
              ? <span>{d.hospital.name}</span>
              : <Link to={`/hospitals/${d.hospital.id}`}>{d.hospital.name}</Link>}</div>
          ) : d.chamber && <div className="line">🏥 <span>{d.chamber}</span></div>}
          {(d.hospital?.address || d.area) && <div className="line">📍 <span>{d.hospital?.address || d.area}</span></div>}
          {d.chambers?.length > 1 && (
            <div className="line small">➕ <span>{d.chambers.length - 1} more chamber{d.chambers.length > 2 ? 's' : ''}: {d.chambers.slice(1).map((c) => c.name).join(', ')}</span></div>
          )}
        </div>
      )}

      {d.days?.length > 0 && (
        <div className="days" aria-label="Days the doctor sits">
          {DAY_SHORT.map((day, i) => (
            <span key={day} className={d.days.includes(i) ? 'day on' : 'day'}>{day}</span>
          ))}
        </div>
      )}

      <div className="doctor-foot">
        <div>
          <div className="muted small">Consultation fee</div>
          <div className="fee">{feeText(d)}</div>
        </div>
        <Link to={`/doctors/${d.id}`} className="profile-link">Profile</Link>
      </div>
      <Link to={`/doctors/${d.id}`} className="block-link"><button className="block">সিরিয়াল নিন · Book serial</button></Link>
    </div>
  )
}
