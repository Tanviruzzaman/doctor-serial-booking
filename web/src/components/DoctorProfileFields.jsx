import { SPECIALTIES } from '../content'

/** Profile fields shared by doctor sign-up and "My profile". `form` holds strings. */
export default function DoctorProfileFields({ form, setForm, bmdcLocked = false }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const known = SPECIALTIES.some((s) => s.value === form.specialty)
  const other = !!form.otherSpecialty || (!known && !!form.specialty)
  return (
    <>
      <label>Specialty
        <select value={other ? '__other' : form.specialty} required
          onChange={(e) => setForm({ ...form, specialty: e.target.value === '__other' ? '' : e.target.value, otherSpecialty: e.target.value === '__other' })}>
          <option value="">— Choose —</option>
          {SPECIALTIES.map((s) => <option key={s.value} value={s.value}>{s.value} · {s.bn}</option>)}
          <option value="__other">Other…</option>
        </select>
      </label>
      {other && (
        <label>Your specialty<input value={form.specialty} onChange={set('specialty')} required maxLength={100} placeholder="e.g. Neurology" /></label>
      )}
      <label>Degrees<input value={form.degree} onChange={set('degree')} required maxLength={255} placeholder="MBBS, FCPS (Medicine)" /></label>
      <label>BMDC registration number
        <input value={form.bmdc_no} onChange={set('bmdc_no')} required disabled={bmdcLocked} placeholder="A-12345" maxLength={12} />
        <span className="muted small">
          {bmdcLocked
            ? 'Verified. Ask the admin if it must change.'
            : 'The admin checks this number in the BMDC register before your profile goes public.'}
        </span>
      </label>
      <div className="row">
        <label>Years of experience<input type="number" min={0} max={70} value={form.experience_years} onChange={set('experience_years')} style={{ width: '8rem' }} /></label>
        <label>Languages<input value={form.languages} onChange={set('languages')} maxLength={150} placeholder="Bangla, English" /></label>
      </div>
      <label>About you (shown to patients)
        <textarea value={form.about} onChange={set('about')} maxLength={2000} rows={3}
          placeholder="What you treat, special interests…" />
      </label>
    </>
  )
}

/** Form strings -> API body. */
export function profileBody(form) {
  return {
    specialty: form.specialty.trim(),
    degree: form.degree.trim(),
    bmdc_no: form.bmdc_no.trim(),
    experience_years: form.experience_years === '' ? null : Number(form.experience_years),
    languages: form.languages.trim() || null,
    about: form.about.trim() || null,
  }
}
