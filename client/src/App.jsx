import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Apply } from './screens/Apply';
import { Attendance } from './screens/Attendance';
import { Candidate } from './screens/Candidate';
import { Candidates } from './screens/Candidates';
import { Client } from './screens/Client';
import { Clients } from './screens/Clients';
import { Contract } from './screens/Contract';
import { Contracts } from './screens/Contracts';
import { Forbidden } from './screens/Forbidden';
import { Home } from './screens/Home';
import { Onboarding } from './screens/Onboarding';
import { LetterPage } from './screens/LetterPage';
import { Leave } from './screens/Leave';
import { Letters } from './screens/Letters';
import { Login } from './screens/Login';
import { MeAccount } from './screens/MeAccount';
import { MeAttendance } from './screens/MeAttendance';
import { MeClock } from './screens/MeClock';
import { MeDocuments } from './screens/MeDocuments';
import { MeHome } from './screens/MeHome';
import { MeLetters } from './screens/MeLetters';
import { MePay } from './screens/MePay';
import { MeProfile } from './screens/MeProfile';
import { MeShell } from './screens/MeShell';
import { MeTimesheets } from './screens/MeTimesheets';
import { Payroll } from './screens/Payroll';
import { WorkerAccount } from './screens/WorkerAccount';
import { Register } from './screens/Register';
import { Requests } from './screens/Requests';
import { Roster } from './screens/Roster';
import { Shell } from './screens/Shell';
import { Site } from './screens/Site';
import { Sites } from './screens/Sites';
import { Staff } from './screens/Staff';
import { Timesheet } from './screens/Timesheet';
import { Timesheets } from './screens/Timesheets';
import { Vacancies } from './screens/Vacancies';
import { WorkerOnboarding } from './screens/WorkerOnboarding';
import { WorkerProfile } from './screens/WorkerProfile';
import { Workers } from './screens/Workers';

function Gate({ portal, children }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="boot">Opening EGBE HR…</p>;
  if (!user) return <Navigate to={portal === 'me' ? '/me/login' : '/hr/login'} replace />;
  if (user.portal !== portal) return <Navigate to={user.portal === 'me' ? '/me' : '/hr'} replace />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/apply" element={<Apply />} />
      <Route path="/hr/login" element={<Login portal="hr" />} />
      <Route path="/hr/register" element={<Register />} />
      <Route path="/me/login" element={<Login portal="me" />} />
      <Route path="/hr" element={<Gate portal="hr"><Shell /></Gate>}>
        <Route index element={<Home />} />
        <Route path="workers" element={<Workers />} />
        <Route path="workers/new" element={<WorkerProfile creating />} />
        <Route path="workers/:id" element={<WorkerProfile />} />
        <Route path="workers/:id/account" element={<WorkerAccount />} />
        <Route path="workers/:id/onboarding" element={<WorkerOnboarding />} />
        <Route path="onboarding" element={<Onboarding />} />
        <Route path="staff" element={<Staff />} />
        <Route path="requests" element={<Requests />} />
        <Route path="letters" element={<Letters />} />
        <Route path="letters/:id" element={<LetterPage back="/hr/letters" />} />
        <Route path="vacancies" element={<Vacancies />} />
        <Route path="candidates" element={<Candidates />} />
        <Route path="candidates/:id" element={<Candidate />} />
        <Route path="clients" element={<Clients />} />
        <Route path="clients/:id" element={<Client />} />
        <Route path="sites" element={<Sites />} />
        <Route path="sites/:id" element={<Site />} />
        <Route path="contracts" element={<Contracts />} />
        <Route path="contracts/:id" element={<Contract />} />
        <Route path="roster" element={<Roster />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="timesheets" element={<Timesheets />} />
        <Route path="timesheets/:id" element={<Timesheet />} />
        <Route path="leave" element={<Leave />} />
        <Route path="payroll" element={<Payroll />} />
        <Route path="*" element={<Forbidden />} />
      </Route>
      <Route path="/me" element={<Gate portal="me"><MeShell /></Gate>}>
        <Route index element={<MeHome />} />
        <Route path="clock" element={<MeClock />} />
        <Route path="attendance" element={<MeAttendance />} />
        <Route path="timesheets" element={<MeTimesheets />} />
        <Route path="pay" element={<MePay />} />
        <Route path="profile" element={<MeProfile />} />
        <Route path="account" element={<MeAccount />} />
        <Route path="documents" element={<MeDocuments />} />
        <Route path="letters" element={<MeLetters />} />
        <Route path="letters/:id" element={<LetterPage back="/me/letters" />} />
      </Route>
      <Route path="/" element={<Navigate to="/hr/login" replace />} />
      <Route path="*" element={<Navigate to="/hr/login" replace />} />
    </Routes>
  );
}
