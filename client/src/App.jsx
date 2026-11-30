import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Apply } from './screens/Apply';
import { Candidate } from './screens/Candidate';
import { Candidates } from './screens/Candidates';
import { Forbidden } from './screens/Forbidden';
import { Home } from './screens/Home';
import { Onboarding } from './screens/Onboarding';
import { LetterPage } from './screens/LetterPage';
import { Letters } from './screens/Letters';
import { Login } from './screens/Login';
import { MeDocuments } from './screens/MeDocuments';
import { MeHome } from './screens/MeHome';
import { MeLetters } from './screens/MeLetters';
import { MeProfile } from './screens/MeProfile';
import { MeShell } from './screens/MeShell';
import { Register } from './screens/Register';
import { Requests } from './screens/Requests';
import { Shell } from './screens/Shell';
import { Staff } from './screens/Staff';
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
        <Route path="workers/:id/onboarding" element={<WorkerOnboarding />} />
        <Route path="onboarding" element={<Onboarding />} />
        <Route path="staff" element={<Staff />} />
        <Route path="requests" element={<Requests />} />
        <Route path="letters" element={<Letters />} />
        <Route path="letters/:id" element={<LetterPage back="/hr/letters" />} />
        <Route path="vacancies" element={<Vacancies />} />
        <Route path="candidates" element={<Candidates />} />
        <Route path="candidates/:id" element={<Candidate />} />
        <Route path="*" element={<Forbidden />} />
      </Route>
      <Route path="/me" element={<Gate portal="me"><MeShell /></Gate>}>
        <Route index element={<MeHome />} />
        <Route path="profile" element={<MeProfile />} />
        <Route path="documents" element={<MeDocuments />} />
        <Route path="letters" element={<MeLetters />} />
        <Route path="letters/:id" element={<LetterPage back="/me/letters" />} />
      </Route>
      <Route path="/" element={<Navigate to="/hr/login" replace />} />
      <Route path="*" element={<Navigate to="/hr/login" replace />} />
    </Routes>
  );
}
