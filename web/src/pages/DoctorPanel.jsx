import { useAuth } from '../auth.jsx'
import QueueBoard from '../components/QueueBoard.jsx'
import ChamberManager from '../components/ChamberManager.jsx'
import LeaveEditor from '../components/LeaveEditor.jsx'

export default function DoctorPanel() {
  const { user } = useAuth()
  if (!user.doctor_id) return <p className="error">Your account has no doctor profile. Ask the admin.</p>
  return (
    <>
      <h1>My chambers</h1>
      <QueueBoard doctorId={user.doctor_id} controls />
      <ChamberManager doctorId={user.doctor_id} />
      <LeaveEditor doctorId={user.doctor_id} />
    </>
  )
}
