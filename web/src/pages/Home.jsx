import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { usePoll } from '../hooks'
import { HEALTH_TIPS, SERVICES, SPECIALTIES, STEPS } from '../content'
import DoctorCard from '../components/DoctorCard.jsx'
import HospitalCard from '../components/HospitalCard.jsx'

function PhoneQueue() {
  return (
    <div className="phone" aria-hidden="true">
      <div className="phone-notch" />
      <div className="qd-label">এখন চলছে · Now serving</div>
      <div className="qd-now">#07</div>
      <div className="qd-row"><span>আপনার সিরিয়াল</span><strong>#12</strong></div>
      <div className="qd-row"><span>আগে আছেন</span><strong>৫ জন</strong></div>
      <div className="qd-row"><span>আনুমানিক অপেক্ষা</span><strong>৫০ মিনিট</strong></div>
      <svg viewBox="0 0 200 40" className="pulse"><polyline points="0,20 50,20 62,5 75,35 88,12 100,20 200,20" /></svg>
      <div className="qd-alert">🔔 ৩ জন আগে — রওনা দিন</div>
    </div>
  )
}

function MapArt() {
  return (
    <div className="art art-map" aria-hidden="true">
      <svg viewBox="0 0 220 160">
        <rect x="0" y="0" width="220" height="160" rx="18" fill="#e0f2f1" />
        <path d="M0 110 C60 90 90 130 140 100 S200 70 220 80" stroke="#99d5cf" strokeWidth="14" fill="none" />
        <path d="M40 0 L70 160 M150 0 L130 160" stroke="#fff" strokeWidth="8" />
        {[[60, 60], [140, 45], [110, 105], [175, 115]].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <path d="M0 -22 C-12 -22 -16 -12 -16 -8 C-16 4 0 16 0 16 S16 4 16 -8 C16 -12 12 -22 0 -22Z" fill={i === 0 ? '#f97360' : '#0f766e'} />
            <circle cy="-8" r="5" fill="#fff" />
          </g>
        ))}
      </svg>
    </div>
  )
}

function CalendarArt() {
  return (
    <div className="art art-cal" aria-hidden="true">
      <div className="cal-head">ডিসেম্বর · December</div>
      <div className="cal-grid">
        {Array.from({ length: 21 }, (_, i) => (
          <span key={i} className={i === 9 ? 'picked' : i % 7 === 5 ? 'off' : ''}>{((i + 13) % 31) + 1}</span>
        ))}
      </div>
      <div className="cal-ticket">🎫 সিরিয়াল <strong>#03</strong> · বিকাল ৫টা</div>
    </div>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [area, setArea] = useState('')
  const stats = usePoll(() => api('/stats'), [])
  const doctors = usePoll(() => api('/doctors'), [])
  const hospitals = usePoll(() => api('/hospitals?bookable=1&limit=3'), [])

  function search(e) {
    e.preventDefault()
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (area.trim()) p.set('area', area.trim())
    navigate(`/doctors?${p}`)
  }

  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-text">
            <span className="hero-tag">🩺 অনলাইন ডাক্তার সিরিয়াল</span>
            <h1>সিরিয়ালের জন্য আর <span className="hl">লম্বা অপেক্ষা</span> নয়</h1>
            <p className="hero-sub">
              ঘরে বসে ডাক্তারের সিরিয়াল নিন, লাইভ দেখুন এখন কত নম্বর চলছে, আর ঠিক সময়ে চেম্বারে আসুন।
            </p>
            <p className="hero-en">Book your doctor&apos;s serial online and follow the live queue from home.</p>
            <form className="hero-search" onSubmit={search}>
              <span className="hs-field">🔍<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ডাক্তার, বিশেষজ্ঞতা বা ডিগ্রি" /></span>
              <span className="hs-field">📍<input value={area} onChange={(e) => setArea(e.target.value)} placeholder="এলাকা (Rajshahi)" /></span>
              <button className="accent">ডাক্তার খুঁজুন</button>
            </form>
            {stats.data && (
              <div className="hero-stats">
                <div><strong>{stats.data.doctors}+</strong><span>ডাক্তার</span></div>
                <div><strong>{stats.data.hospitals}+</strong><span>হাসপাতাল ও ক্লিনিক</span></div>
                <div><strong>{stats.data.bookings}</strong><span>সিরিয়াল</span></div>
              </div>
            )}
          </div>
          <div className="hero-art"><PhoneQueue /></div>
        </div>
      </section>

      <section className="band services-band">
        <div className="container services">
          {SERVICES.map((s) => (
            <Link key={s.title} to={s.to} className="service" style={{ '--tint': s.tint }}>
              <span className="service-icon">{s.icon}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <span className="service-link">{s.cta} →</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="band">
        <div className="container">
          <div className="section-head">
            <h2>বিশেষজ্ঞ ডাক্তার খুঁজুন</h2>
            <p>Find doctors by specialty</p>
          </div>
          <div className="specialty-grid">
            {SPECIALTIES.map((s) => (
              <Link key={s.value} to={`/doctors?specialty=${encodeURIComponent(s.value)}`} className="specialty">
                <span className="sp-icon">{s.icon}</span>
                <span className="bn">{s.bn}</span>
                <span className="small muted">{s.value}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="band band-soft">
        <div className="container">
          <div className="section-head row spread">
            <div>
              <h2>জনপ্রিয় ডাক্তার</h2>
              <p>Popular doctors taking online serials</p>
            </div>
            <Link to="/doctors" className="see-all">সব ডাক্তার →</Link>
          </div>
          <div className="grid">
            {doctors.data?.slice(0, 4).map((d) => <DoctorCard key={d.id} doctor={d} />)}
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container feature">
          <div className="feature-text">
            <span className="eyebrow">লাইভ সিরিয়াল · Live queue</span>
            <h2>চেম্বারে বসে থাকতে হবে না</h2>
            <ul className="checks">
              <li>এখন কত নম্বর চলছে, ঘরে বসেই দেখুন</li>
              <li>আপনার আগে কতজন আছেন আর কত মিনিট বাকি</li>
              <li>ডাক্তার দেরি করলে সাথে সাথে জানতে পারবেন</li>
            </ul>
            <Link to="/my"><button>আমার সিরিয়াল দেখুন</button></Link>
          </div>
          <div className="feature-art"><CalendarArt /></div>
        </div>
      </section>

      <section className="band">
        <div className="container feature reverse">
          <div className="feature-text">
            <span className="eyebrow">হাসপাতাল · Hospitals</span>
            <h2>আপনার কাছের হাসপাতাল ও ক্লিনিক</h2>
            <ul className="checks">
              <li>{stats.data ? `${stats.data.hospitals}+` : 'অনেক'} হাসপাতাল, ক্লিনিক ও ডায়াগনস্টিক সেন্টার</li>
              <li>ম্যাপে লোকেশন আর যোগাযোগের তথ্য</li>
              <li>কোথায় অনলাইন সিরিয়াল চালু আছে, এক নজরে</li>
            </ul>
            <Link to="/hospitals"><button>হাসপাতাল খুঁজুন</button></Link>
          </div>
          <div className="feature-art"><MapArt /></div>
        </div>
      </section>

      <section className="band band-soft">
        <div className="container">
          <div className="section-head">
            <h2>কীভাবে কাজ করে?</h2>
            <p>How it works</p>
          </div>
          <div className="steps">
            {STEPS.map((s) => (
              <div className="step" key={s.n}>
                <div className="step-n">{s.n}</div>
                <h3>{s.title}</h3>
                <div className="small muted">{s.en}</div>
                <p>{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container">
          <div className="section-head">
            <h2>স্বাস্থ্য পরামর্শ</h2>
            <p>Everyday health tips</p>
          </div>
          <div className="tips-grid">
            {HEALTH_TIPS.map((t) => (
              <div className="tip" key={t.title}>
                <div className="tip-icon">{t.icon}</div>
                <h3>{t.title}</h3>
                <p>{t.text}</p>
              </div>
            ))}
          </div>
          <p className="disclaimer">
            ⚠️ এই পরামর্শগুলো সাধারণ স্বাস্থ্য তথ্য, চিকিৎসার বিকল্প নয়। অসুস্থ বোধ করলে চিকিৎসকের পরামর্শ নিন।
          </p>
        </div>
      </section>

      <section className="band band-soft">
        <div className="container">
          <div className="section-head row spread">
            <div>
              <h2>অনলাইন সিরিয়াল চালু আছে</h2>
              <p>Hospitals and clinics with online serials</p>
            </div>
            <Link to="/hospitals" className="see-all">সব হাসপাতাল →</Link>
          </div>
          <div className="grid">
            {hospitals.data?.items.map((h) => <HospitalCard key={h.id} hospital={h} />)}
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>জরুরি প্রয়োজনে কল করুন</h2>
              <p>জাতীয় জরুরি সেবা <a href="tel:999"><strong>৯৯৯</strong></a> · স্বাস্থ্য বাতায়ন (ডাক্তারের ফোন পরামর্শ) <a href="tel:16263"><strong>১৬২৬৩</strong></a></p>
            </div>
            <Link to="/doctors"><button className="accent big">এখনই সিরিয়াল নিন</button></Link>
          </div>
        </div>
      </section>

      <section className="band band-soft">
        <div className="container">
          <div className="section-head row spread">
            <div>
              <h2>আপনি কি ডাক্তার?</h2>
              <p className="muted">Are you a doctor? Put your chambers online for free: patients book serials from home,
                your assistant runs the queue with one button, and the waiting room stays calm.
                Every profile is checked against the BMDC register.</p>
            </div>
            <Link to="/doctor-signup"><button className="big">Join as a doctor · যোগ দিন</button></Link>
          </div>
        </div>
      </section>
    </>
  )
}
