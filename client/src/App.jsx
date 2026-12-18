import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Home } from './screens/Home';
import { Login } from './screens/Login';
import { MeHome } from './screens/MeHome';
import { MeShell } from './screens/MeShell';
import { Shell } from './screens/Shell';
import { BootSkeleton, PageSkeleton } from './screens/Skeleton';

const Apply = lazy(() => import('./screens/Apply').then((m) => ({ default: m.Apply })));
const Attendance = lazy(() => import('./screens/Attendance').then((m) => ({ default: m.Attendance })));
const Announcements = lazy(() => import('./screens/Announcements').then((m) => ({ default: m.Announcements })));
const Audit = lazy(() => import('./screens/Audit').then((m) => ({ default: m.Audit })));
const MeAnnouncements = lazy(() => import('./screens/MeAnnouncements').then((m) => ({ default: m.MeAnnouncements })));
const Reports = lazy(() => import('./screens/Reports').then((m) => ({ default: m.Reports })));
const Candidate = lazy(() => import('./screens/Candidate').then((m) => ({ default: m.Candidate })));
const Candidates = lazy(() => import('./screens/Candidates').then((m) => ({ default: m.Candidates })));
const Client = lazy(() => import('./screens/Client').then((m) => ({ default: m.Client })));
const ClientHome = lazy(() => import('./screens/ClientHome').then((m) => ({ default: m.ClientHome })));
const ClientProfile = lazy(() => import('./screens/ClientProfile').then((m) => ({ default: m.ClientProfile })));
const ClientContracts = lazy(() => import('./screens/ClientOps').then((m) => ({ default: m.ClientContracts })));
const ClientContractDetail = lazy(() => import('./screens/ClientOps').then((m) => ({ default: m.ClientContractDetail })));
const ClientJobOrders = lazy(() => import('./screens/ClientOps').then((m) => ({ default: m.ClientJobOrders })));
const ClientJobOrderDetail = lazy(() => import('./screens/ClientOps').then((m) => ({ default: m.ClientJobOrderDetail })));
const ClientPeople = lazy(() => import('./screens/ClientOps').then((m) => ({ default: m.ClientPeople })));
const Clients = lazy(() => import('./screens/Clients').then((m) => ({ default: m.Clients })));
const ClientRequests = lazy(() => import('./screens/ClientRequests').then((m) => ({ default: m.ClientRequests })));
const ClientShell = lazy(() => import('./screens/ClientShell').then((m) => ({ default: m.ClientShell })));
const ClientKyc = lazy(() => import('./screens/ClientKyc').then((m) => ({ default: m.ClientKyc })));
const ClientTimesheets = lazy(() => import('./screens/ClientTimesheets').then((m) => ({ default: m.ClientTimesheets })));
const ClientInvoices = lazy(() => import('./screens/ClientInvoices').then((m) => ({ default: m.ClientInvoices })));
const Contract = lazy(() => import('./screens/Contract').then((m) => ({ default: m.Contract })));
const Contracts = lazy(() => import('./screens/Contracts').then((m) => ({ default: m.Contracts })));
const ForgotPassword = lazy(() => import('./screens/ForgotPassword').then((m) => ({ default: m.ForgotPassword })));
const Forbidden = lazy(() => import('./screens/Forbidden').then((m) => ({ default: m.Forbidden })));
const NotFound = lazy(() => import('./screens/NotFound').then((m) => ({ default: m.NotFound })));
const Invoice = lazy(() => import('./screens/Invoice').then((m) => ({ default: m.Invoice })));
const Invoices = lazy(() => import('./screens/Invoices').then((m) => ({ default: m.Invoices })));
const JobOrder = lazy(() => import('./screens/JobOrder').then((m) => ({ default: m.JobOrder })));
const JobOrders = lazy(() => import('./screens/JobOrders').then((m) => ({ default: m.JobOrders })));
const Onboarding = lazy(() => import('./screens/Onboarding').then((m) => ({ default: m.Onboarding })));
const LetterPage = lazy(() => import('./screens/LetterPage').then((m) => ({ default: m.LetterPage })));
const Leave = lazy(() => import('./screens/Leave').then((m) => ({ default: m.Leave })));
const Letters = lazy(() => import('./screens/Letters').then((m) => ({ default: m.Letters })));
const MeAccount = lazy(() => import('./screens/MeAccount').then((m) => ({ default: m.MeAccount })));
const MeAttendance = lazy(() => import('./screens/MeAttendance').then((m) => ({ default: m.MeAttendance })));
const MeClock = lazy(() => import('./screens/MeClock').then((m) => ({ default: m.MeClock })));
const MeDocuments = lazy(() => import('./screens/MeDocuments').then((m) => ({ default: m.MeDocuments })));
const MeLetters = lazy(() => import('./screens/MeLetters').then((m) => ({ default: m.MeLetters })));
const MePay = lazy(() => import('./screens/MePay').then((m) => ({ default: m.MePay })));
const MeProfile = lazy(() => import('./screens/MeProfile').then((m) => ({ default: m.MeProfile })));
const MeShifts = lazy(() => import('./screens/MeShifts').then((m) => ({ default: m.MeShifts })));
const MeTimesheets = lazy(() => import('./screens/MeTimesheets').then((m) => ({ default: m.MeTimesheets })));
const Finance = lazy(() => import('./screens/Finance').then((m) => ({ default: m.Finance })));
const Payslips = lazy(() => import('./screens/Payslips').then((m) => ({ default: m.Payslips })));
const Shifts = lazy(() => import('./screens/Shifts').then((m) => ({ default: m.Shifts })));
const WorkerAccount = lazy(() => import('./screens/WorkerAccount').then((m) => ({ default: m.WorkerAccount })));
const Register = lazy(() => import('./screens/Register').then((m) => ({ default: m.Register })));
const ClientRegister = lazy(() => import('./screens/ClientRegister').then((m) => ({ default: m.ClientRegister })));
const Requests = lazy(() => import('./screens/Requests').then((m) => ({ default: m.Requests })));
const Roster = lazy(() => import('./screens/Roster').then((m) => ({ default: m.Roster })));
const Settings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.Settings })));
const Site = lazy(() => import('./screens/Site').then((m) => ({ default: m.Site })));
const Sites = lazy(() => import('./screens/Sites').then((m) => ({ default: m.Sites })));
const Staff = lazy(() => import('./screens/Staff').then((m) => ({ default: m.Staff })));
const SystemGuide = lazy(() => import('./screens/SystemGuide').then((m) => ({ default: m.SystemGuide })));
const Timesheet = lazy(() => import('./screens/Timesheet').then((m) => ({ default: m.Timesheet })));
const Timesheets = lazy(() => import('./screens/Timesheets').then((m) => ({ default: m.Timesheets })));
const Vacancies = lazy(() => import('./screens/Vacancies').then((m) => ({ default: m.Vacancies })));
const WorkerOnboarding = lazy(() => import('./screens/WorkerOnboarding').then((m) => ({ default: m.WorkerOnboarding })));
const WorkerProfile = lazy(() => import('./screens/WorkerProfile').then((m) => ({ default: m.WorkerProfile })));
const Workers = lazy(() => import('./screens/Workers').then((m) => ({ default: m.Workers })));
const RecruitmentOverview = lazy(() => import('./screens/RecruitmentOverview').then((m) => ({ default: m.RecruitmentOverview })));
const RecruitmentRequests = lazy(() => import('./screens/RecruitmentRequests').then((m) => ({ default: m.RecruitmentRequests })));
const RecruitmentRequestDetail = lazy(() => import('./screens/RecruitmentRequestDetail').then((m) => ({ default: m.RecruitmentRequestDetail })));
const RecruitmentSubmissions = lazy(() => import('./screens/RecruitmentSubmissions').then((m) => ({ default: m.RecruitmentSubmissions })));
const RecruitmentSubmissionDetail = lazy(() => import('./screens/RecruitmentSubmissions').then((m) => ({ default: m.RecruitmentSubmissionDetail })));
const RecruitmentInterviews = lazy(() => import('./screens/RecruitmentInterviews').then((m) => ({ default: m.RecruitmentInterviews })));
const RecruitmentPlacements = lazy(() => import('./screens/RecruitmentPlacements').then((m) => ({ default: m.RecruitmentPlacements })));
const RecruitmentFinance = lazy(() => import('./screens/RecruitmentFinance').then((m) => ({ default: m.RecruitmentFinance })));
const RecruitmentReports = lazy(() => import('./screens/RecruitmentReports').then((m) => ({ default: m.RecruitmentReports })));
const ClientRecruitmentRequests = lazy(() => import('./screens/ClientRecruitment').then((m) => ({ default: m.ClientRecruitmentRequests })));
const ClientRecruitmentRequestNew = lazy(() => import('./screens/ClientRecruitment').then((m) => ({ default: m.ClientRecruitmentRequestNew })));
const ClientRecruitmentRequestDetail = lazy(() => import('./screens/ClientRecruitment').then((m) => ({ default: m.ClientRecruitmentRequestDetail })));
const ClientRecruitmentFinance = lazy(() => import('./screens/ClientRecruitment').then((m) => ({ default: m.ClientRecruitmentFinance })));

function loginFor(portal) {
  if (portal === 'me') return '/me/login';
  if (portal === 'client') return '/client/login';
  return '/hr/login';
}

function Gate({ portal, children }) {
  const { user, loading } = useAuth();
  if (loading) return <BootSkeleton />;
  // Stay on this portal's login when another portal is signed in elsewhere.
  if (!user || user.portal !== portal) return <Navigate to={loginFor(portal)} replace />;
  return children;
}

function FallBack() {
  return <PageSkeleton cards={4} rows={4} />;
}

export function App() {
  return (
    <Suspense fallback={<FallBack />}>
      <Routes>
        <Route path="/apply" element={<Apply />} />
        <Route path="/hr/login" element={<Login portal="hr" />} />
        <Route path="/hr/forgot" element={<ForgotPassword portal="hr" />} />
        <Route path="/hr/register" element={<Register />} />
        <Route path="/me/login" element={<Login portal="me" />} />
        <Route path="/me/forgot" element={<ForgotPassword portal="me" />} />
        <Route path="/client/login" element={<Login portal="client" />} />
        <Route path="/client/register" element={<ClientRegister />} />
        <Route path="/client/forgot" element={<ForgotPassword portal="client" />} />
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
          <Route path="announcements" element={<Announcements />} />
          <Route path="reports" element={<Reports />} />
          <Route path="vacancies" element={<Vacancies />} />
          <Route path="candidates" element={<Candidates />} />
          <Route path="candidates/:id" element={<Candidate />} />
          <Route path="recruitment" element={<RecruitmentOverview />} />
          <Route path="recruitment/requests" element={<RecruitmentRequests />} />
          <Route path="recruitment/requests/:id" element={<RecruitmentRequestDetail />} />
          <Route path="recruitment/submissions" element={<RecruitmentSubmissions />} />
          <Route path="recruitment/submissions/:id" element={<RecruitmentSubmissionDetail />} />
          <Route path="recruitment/interviews" element={<RecruitmentInterviews />} />
          <Route path="recruitment/placements" element={<RecruitmentPlacements />} />
          <Route path="recruitment/finance" element={<RecruitmentFinance />} />
          <Route path="recruitment/reports" element={<RecruitmentReports />} />
          <Route path="clients" element={<Clients />} />
          <Route path="clients/:id" element={<Client />} />
          <Route path="client-requests" element={<ClientRequests />} />
          <Route path="sites" element={<Sites />} />
          <Route path="sites/:id" element={<Site />} />
          <Route path="contracts" element={<Contracts />} />
          <Route path="contracts/:id" element={<Contract />} />
          <Route path="shifts" element={<Shifts />} />
          <Route path="board" element={<Roster />} />
          <Route path="roster" element={<Navigate to="/hr/board" replace />} />
          <Route path="job-orders" element={<JobOrders />} />
          <Route path="job-orders/:id" element={<JobOrder />} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="payslips" element={<Payslips />} />
          <Route path="timesheets" element={<Timesheets />} />
          <Route path="timesheets/:id" element={<Timesheet />} />
          <Route path="leave" element={<Leave />} />
          <Route path="finance" element={<Navigate to="/hr/finance/own" replace />} />
          <Route path="finance/own" element={<Finance forcedTab="own" />} />
          <Route path="finance/supplied" element={<Finance forcedTab="supplied" />} />
          <Route path="finance/clients" element={<Finance forcedTab="clients" />} />
          <Route path="money" element={<Navigate to="/hr/finance/own" replace />} />
          <Route path="advances" element={<Navigate to="/hr/finance/own" replace />} />
          <Route path="expenses" element={<Navigate to="/hr/finance/own" replace />} />
          <Route path="deductions" element={<Navigate to="/hr/finance/own" replace />} />
          <Route path="payroll" element={<Navigate to="/hr/finance/own" replace />} />
          <Route path="invoices" element={<Invoices />} />
          <Route path="invoices/:id" element={<Invoice />} />
          <Route path="accounts" element={<Navigate to="/hr/finance/clients" replace />} />
          <Route path="settings" element={<Settings />} />
          <Route path="guide" element={<SystemGuide />} />
          <Route path="audit" element={<Audit />} />
          <Route path="*" element={<NotFound homeTo="/hr" />} />
        </Route>
        <Route path="/me" element={<Gate portal="me"><MeShell /></Gate>}>
          <Route index element={<MeHome />} />
          <Route path="clock" element={<MeClock />} />
          <Route path="attendance" element={<MeAttendance />} />
          <Route path="shifts" element={<MeShifts />} />
          <Route path="timesheets" element={<MeTimesheets />} />
          <Route path="pay" element={<MePay />} />
          <Route path="payslips" element={<Navigate to="/me/pay" replace />} />
          <Route path="profile" element={<MeProfile />} />
          <Route path="account" element={<MeAccount />} />
          <Route path="documents" element={<MeDocuments />} />
          <Route path="letters" element={<MeLetters />} />
          <Route path="letters/:id" element={<LetterPage back="/me/letters" />} />
          <Route path="announcements" element={<MeAnnouncements />} />
          <Route path="*" element={<NotFound homeTo="/me" />} />
        </Route>
        <Route path="/client" element={<Gate portal="client"><ClientShell /></Gate>}>
          <Route index element={<ClientHome />} />
          <Route path="kyc" element={<ClientKyc />} />
          <Route path="profile" element={<ClientProfile />} />
          <Route path="people" element={<ClientPeople />} />
          <Route path="job-orders" element={<ClientJobOrders />} />
          <Route path="job-orders/:id" element={<ClientJobOrderDetail />} />
          <Route path="contracts" element={<ClientContracts />} />
          <Route path="contracts/:id" element={<ClientContractDetail />} />
          <Route path="timesheets" element={<ClientTimesheets />} />
          <Route path="invoices" element={<ClientInvoices />} />
          <Route path="recruitment" element={<Navigate to="/client/recruitment/requests" replace />} />
          <Route path="recruitment/requests" element={<ClientRecruitmentRequests />} />
          <Route path="recruitment/requests/new" element={<ClientRecruitmentRequestNew />} />
          <Route path="recruitment/requests/:id" element={<ClientRecruitmentRequestDetail />} />
          <Route path="recruitment/finance" element={<ClientRecruitmentFinance />} />
          <Route path="*" element={<NotFound homeTo="/client" />} />
        </Route>
        <Route path="/" element={<Navigate to="/hr/login" replace />} />
        <Route path="*" element={<Navigate to="/hr/login" replace />} />
      </Routes>
    </Suspense>
  );
}
