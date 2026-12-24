import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { usePoll } from '../hooks'
import QueueBoard from '../components/QueueBoard.jsx'
import LeaveEditor from '../components/LeaveEditor.jsx'

// Staff work the queue of their own doctor; the admin can pick any doctor.
export default function StaffPanel() {
  const { user } = useAuth()
  const isAdmin = user.role === 'admin'
  const doctors = usePoll(() => (isAdmin ? api('/admin/doctors') : api(`/doctors/${user.doctor_id}`).then((d) => [d])), [isAdmin])
  const [picked, setPicked] = useState(null)
  const list = doctors.data?.filter((d) => d.active) || []
  const doctorId = isAdmin ? (picked ?? list[0]?.id) : user.doctor_id

  if (!isAdmin && !user.doctor_id) return <p className="error">Your staff account is not linked to a doctor. Ask the admin.</p>

  return (
    <>
      <div className="card row spread">
        <h1>Queue desk</h1>
        {isAdmin ? (
          <select value={doctorId || ''} onChange={(e) => setPicked(Number(e.target.value))}>
            {list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        ) : (
          <strong>{list[0]?.name}</strong>
        )}
      </div>
      {doctorId && <QueueBoard key={doctorId} doctorId={doctorId} controls />}
      {doctorId && <LeaveEditor key={`leave-${doctorId}`} doctorId={doctorId} />}
    </>
  )
}
