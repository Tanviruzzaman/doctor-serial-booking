import { useParams, useSearchParams } from 'react-router-dom'
import { api, formatDate, todayDhaka } from '../api'
import { usePoll } from '../hooks'

// Live queue screen. Refreshes every 10 seconds (plan section 4: "start with auto-refresh").
export default function QueueView() {
  const { doctorId } = useParams()
  const [params] = useSearchParams()
  const date = params.get('date') || todayDhaka()
  const doctor = usePoll(() => api(`/doctors/${doctorId}`), [doctorId])
  const { data: q, error } = usePoll(() => api(`/queue/${doctorId}?date=${date}`), [doctorId, date], 10000)

  if (error) return <p className="error">{error.message}</p>
  if (!q) return <p className="muted">Loading…</p>
  const mine = q.mine

  return (
    <>
      <div className="card">
        <div className="row spread">
          <div>
            <h1>{doctor.data?.name || 'Live queue'}</h1>
            <p className="muted">{formatDate(date)} · {doctor.data?.chamber}</p>
          </div>
          {q.is_paused && <span className="badge paused">Queue paused</span>}
        </div>
        <div className="stats">
          <div className="stat">
            <div className="label">Now serving</div>
            <div className="big-number">{q.now_serving ? `#${q.now_serving}` : '–'}</div>
          </div>
          <div className="stat">
            <div className="label">Still waiting</div>
            <div className="big-number">{q.waiting_count}</div>
          </div>
          <div className="stat">
            <div className="label">Minutes per patient</div>
            <div className="big-number">{Math.round(q.avg_minutes_per_patient)}</div>
          </div>
        </div>
      </div>

      {mine && (
        <div className="card">
          <h2>Your serial: #{mine.serial_no}</h2>
          {mine.status === 'in_progress' && <p className="success"><strong>It is your turn now. Please go in.</strong></p>}
          {mine.status === 'done' && <p className="muted">Your visit is finished.</p>}
          {mine.status === 'no_show' && <p className="error">You were marked as not present. Please talk to the staff.</p>}
          {(mine.status === 'booked' || mine.status === 'waiting') && (
            <>
              <p>
                {mine.patients_before_you === 0
                  ? <strong>You are next.</strong>
                  : <>There {mine.patients_before_you === 1 ? 'is' : 'are'} <strong>{mine.patients_before_you}</strong> patient{mine.patients_before_you === 1 ? '' : 's'} before you.</>}
              </p>
              <p>Estimated wait: <strong>about {mine.estimated_wait_minutes} minutes</strong>
                {q.is_paused && ' (the queue is paused, so it may be longer)'}</p>
              {mine.patients_before_you <= 3 && <p className="success">Please start coming to the chamber.</p>}
            </>
          )}
        </div>
      )}
      <p className="muted small">Updates every 10 seconds.</p>
    </>
  )
}
