import { useDistricts } from '../hooks'

/** A district dropdown grouped by division: "Rajshahi · রাজশাহী (65)". */
export default function DistrictSelect({ value, onChange, allLabel, required, counts = false, ...rest }) {
  const divisions = useDistricts()
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} required={required} {...rest}>
      <option value="">{allLabel || '— Choose district —'}</option>
      {divisions.map((v) => (
        <optgroup key={v.name} label={`${v.name} division · ${v.name_bn}`}>
          {v.districts.map((d) => (
            <option key={d.name} value={d.name}>{d.name} · {d.name_bn}{counts ? ` (${d.count})` : ''}</option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}
