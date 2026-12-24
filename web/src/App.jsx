import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { homeFor, useAuth } from './auth.jsx'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import Home from './pages/Home.jsx'
import Doctors from './pages/Doctors.jsx'
import Hospitals from './pages/Hospitals.jsx'
import HospitalDetail from './pages/HospitalDetail.jsx'
import DoctorDetail from './pages/DoctorDetail.jsx'
import MyBookings from './pages/MyBookings.jsx'
import QueueView from './pages/QueueView.jsx'
import StaffPanel from './pages/StaffPanel.jsx'
import DoctorPanel from './pages/DoctorPanel.jsx'
import AdminPanel from './pages/AdminPanel.jsx'
import DoctorSignup from './pages/DoctorSignup.jsx'
import JoinStaff from './pages/JoinStaff.jsx'
import Notifications from './pages/Notifications.jsx'
import { api } from './api'
import { usePoll } from './hooks'

function RequireRole({ roles, children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="muted">Loading…</p>
  if (!user) return <Navigate to="/login" replace />
  if (!roles.includes(user.role)) return <p className="error">This page is not for your account.</p>
  return children
}

function Logo() {
  return (
    <Link to="/" className="brand">
      <span className="brand-mark">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </span>
      <span className="brand-text">
        <strong>Doctor<span>Serial</span></strong>
        <small>ডাক্তার সিরিয়াল</small>
      </span>
    </Link>
  )
}

// White sticky bar on desktop; on phones the main links move to a bottom tab bar.
function Nav() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const accountLink = !user ? '/login' : homeFor(user) === '/' ? '/my' : homeFor(user)
  return (
    <>
      <header className="topbar">
        <div className="container topbar-inner">
          <Logo />
          <nav className="nav-links">
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/doctors">Doctors</NavLink>
            <NavLink to="/hospitals">Hospitals</NavLink>
            {user?.role === 'patient' && <NavLink to="/my">My bookings</NavLink>}
            {(user?.role === 'staff' || user?.role === 'admin') && <NavLink to="/staff">Queue desk</NavLink>}
            {user?.role === 'doctor' && <NavLink to="/doctor">My panel</NavLink>}
            {!user && <NavLink to="/doctor-signup">For doctors</NavLink>}
            {user?.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
          </nav>
          <div className="nav-actions">
            {user ? (
              <>
                <Bell userId={user.id} />
                <span className="user-pill" title={user.phone}>👤 {user.name}</span>
                <button className="outline" onClick={() => { logout(); navigate('/') }}>Log out</button>
              </>
            ) : (
              <>
                <Link to="/login"><button className="outline">Log in</button></Link>
                <Link to="/register"><button>Register</button></Link>
              </>
            )}
          </div>
        </div>
      </header>
      <nav className="tabbar">
        <NavLink to="/" end><span>🏠</span>Home</NavLink>
        <NavLink to="/doctors"><span>👨‍⚕️</span>Doctors</NavLink>
        <NavLink to="/hospitals"><span>🏥</span>Hospitals</NavLink>
        <NavLink to={accountLink}><span>👤</span>{user ? 'Account' : 'Log in'}</NavLink>
      </nav>
    </>
  )
}

/** Unread alerts (F14), checked every 30 seconds. */
function Bell({ userId }) {
  const { data } = usePoll(() => api('/notifications'), [userId], 30000)
  const n = data?.unread || 0
  return (
    <NavLink to="/notifications" className="bell" title="Notifications" aria-label={`Notifications${n ? `, ${n} new` : ''}`}>
      🔔{n > 0 && <span className="count">{n}</span>}
    </NavLink>
  )
}

export default function App() {
  const { pathname } = useLocation()
  return (
    <>
      <Nav />
      <main className={pathname === '/' ? 'home-main' : 'container page'}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/doctors" element={<Doctors />} />
          <Route path="/hospitals" element={<Hospitals />} />
          <Route path="/hospitals/:id" element={<HospitalDetail />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/doctor-signup" element={<DoctorSignup />} />
          <Route path="/join-staff" element={<JoinStaff />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/doctors/:id" element={<DoctorDetail />} />
          <Route path="/queue/:doctorId" element={<QueueView />} />
          <Route path="/my" element={<RequireRole roles={['patient']}><MyBookings /></RequireRole>} />
          <Route path="/staff" element={<RequireRole roles={['staff', 'admin']}><StaffPanel /></RequireRole>} />
          <Route path="/doctor" element={<RequireRole roles={['doctor']}><DoctorPanel /></RequireRole>} />
          <Route path="/admin/*" element={<RequireRole roles={['admin']}><AdminPanel /></RequireRole>} />
          <Route path="*" element={<p>Page not found. <Link to="/">Go home</Link></p>} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="container footer-grid">
          <div>
            <div className="footer-brand">Doctor<span>Serial</span></div>
            <p>ঘরে বসে সিরিয়াল, লাইনে কম অপেক্ষা।<br />Book your doctor online and wait less at the clinic.</p>
          </div>
          <div>
            <h4>Patients</h4>
            <Link to="/doctors">Find a doctor</Link>
            <Link to="/hospitals">Hospitals & clinics</Link>
            <Link to="/my">My bookings</Link>
            <Link to="/register">Create account</Link>
          </div>
          <div>
            <h4>Specialties</h4>
            <Link to="/doctors?specialty=Medicine">Medicine</Link>
            <Link to="/doctors?specialty=Child%20Specialist">Child Specialist</Link>
            <Link to="/doctors?specialty=Gynaecology">Gynaecology</Link>
            <Link to="/doctors?specialty=Cardiology">Cardiology</Link>
          </div>
          <div>
            <h4>জরুরি · Emergency</h4>
            <a href="tel:999">জাতীয় জরুরি সেবা: 999</a>
            <a href="tel:16263">স্বাস্থ্য বাতায়ন: 16263</a>
          </div>
        </div>
        <div className="container footer-bottom">
          <span>© 2026 DoctorSerial · Capstone project</span>
          <span>Hospital map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></span>
        </div>
      </footer>
    </>
  )
}
