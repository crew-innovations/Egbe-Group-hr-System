import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ListShell } from '../components/ListShell';

const chapters = [
  { id: 'start', label: 'Start here' },
  { id: 'accounts', label: 'Staff accounts' },
  { id: 'hire', label: 'Hire people' },
  { id: 'clients', label: 'Clients & sites' },
  { id: 'ops', label: 'Daily operations' },
  { id: 'money', label: 'Pay & billing' },
  { id: 'worker', label: 'Worker app' },
];

function Flow({ steps }) {
  return (
    <ol className="guide-flow">
      {steps.map((step, index) => (
        <li key={step.title} className="guide-step">
          <span className="guide-num">{index + 1}</span>
          <div>
            <strong>{step.title}</strong>
            <p>{step.body}</p>
            {step.to ? <Link className="button button-quiet" to={step.to}>{step.cta || 'Open'}</Link> : null}
          </div>
          {index < steps.length - 1 ? <span className="guide-arrow" aria-hidden="true">→</span> : null}
        </li>
      ))}
    </ol>
  );
}

function Chart({ title, nodes, edges }) {
  return (
    <div className="guide-chart">
      <h4>{title}</h4>
      <div className="guide-chart-nodes">
        {nodes.map((node) => (
          <div key={node.id} className={`guide-node guide-node-${node.tone || 'green'}`}>
            <strong>{node.label}</strong>
            {node.hint ? <span>{node.hint}</span> : null}
          </div>
        ))}
      </div>
      {edges?.length ? (
        <ul className="guide-edges">
          {edges.map((edge) => (
            <li key={edge}>{edge}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function SystemGuide() {
  const [tab, setTab] = useState('start');
  const chapter = useMemo(() => chapters.find((c) => c.id === tab) || chapters[0], [tab]);

  return (
    <ListShell
      eyebrow="Help"
      title="System guide"
      lede="A plain-language tour of EGBE HR — who does what, in what order, and where to click."
      tabs={chapters.map((c) => ({ value: c.id, label: c.label }))}
      tab={tab}
      onTab={setTab}
    >
      {tab === 'start' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Three portals</h3>
            <div className="guide-portal-grid">
              <div className="guide-portal">
                <strong>Office HR</strong>
                <p>Staff run hiring, roster, attendance, pay, and billing.</p>
                <code>/hr/login</code>
              </div>
              <div className="guide-portal">
                <strong>Worker</strong>
                <p>People clock in/out, see hours, pay, documents, and letters.</p>
                <code>/me/login</code>
              </div>
              <div className="guide-portal">
                <strong>Client</strong>
                <p>Customers review timesheets and invoices.</p>
                <code>/client/login</code>
              </div>
            </div>
          </article>

          <article className="section-card">
            <h3>Big picture</h3>
            <Chart
              title="How work moves through EGBE"
              nodes={[
                { id: 'hire', label: 'Hire', hint: 'Vacancy → Candidate → Worker', tone: 'gold' },
                { id: 'place', label: 'Place', hint: 'Client · Site · Contract · Roster', tone: 'green' },
                { id: 'attend', label: 'Attend', hint: 'Clock · Attendance · Timesheet', tone: 'green' },
                { id: 'pay', label: 'Pay & bill', hint: 'Payroll · Invoice · Accounts', tone: 'gold' },
              ]}
              edges={[
                'Hire creates a worker profile (and optional worker login).',
                'Place assigns them to a client site and roster shifts.',
                'Attend records daily presence and hours.',
                'Pay & bill turns hours into payslips and client invoices.',
              ]}
            />
          </article>

          <article className="section-card">
            <h3>Recommended first week</h3>
            <Flow
              steps={[
                { title: 'Create staff logins', body: 'Administrator opens Staff access and creates HR / ops / payroll accounts.', to: '/hr/staff', cta: 'Staff access' },
                { title: 'Add a client + site', body: 'Legal name, KYC docs, then a map pin for the GPS fence.', to: '/hr/clients', cta: 'Clients' },
                { title: 'Add or convert a worker', body: 'From Candidates or Workers, fill identity and documents.', to: '/hr/workers', cta: 'Workers' },
                { title: 'Roster a shift', body: 'Put the worker on a site date/time so they can clock in.', to: '/hr/roster', cta: 'Roster' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'accounts' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>How other HR team members get accounts</h3>
            <p className="lede">
              Staff do <strong>not</strong> self-register. Only an administrator (or a role with Staff access)
              creates their login. Then they sign in on the office page.
            </p>
            <Flow
              steps={[
                {
                  title: 'Open Staff access',
                  body: 'Sidebar → Staff access. You need the Staff manage permission (administrators have it).',
                  to: '/hr/staff',
                  cta: 'Open Staff access',
                },
                {
                  title: 'Fill name, email, password, role',
                  body: 'Roles: HR, Recruiter, PRO, Payroll, Finance, Operations, Supervisor. Each role unlocks different screens.',
                },
                {
                  title: 'Tell them where to sign in',
                  body: 'They go to /hr/login with the email and temporary password you set. They can change password later if you provide account tools.',
                },
                {
                  title: 'Optional: client logins',
                  body: 'On the same Staff page you can create a client portal login linked to a client company.',
                },
              ]}
            />
          </article>

          <article className="section-card">
            <h3>Worker logins (different path)</h3>
            <Flow
              steps={[
                { title: 'Open the worker profile', body: 'Workers → choose person → Account / Create login.', to: '/hr/workers', cta: 'Workers' },
                { title: 'Set email + password', body: 'This is for the Worker portal only (/me/login), not the office.' },
                { title: 'Worker signs in', body: 'They use Clock, Attendance, Pay, Documents, Letters on their phone.' },
              ]}
            />
            <Chart
              title="Who signs where"
              nodes={[
                { id: 'admin', label: 'Administrator', hint: 'Creates staff + settings', tone: 'gold' },
                { id: 'staff', label: 'HR / Ops / Payroll', hint: '/hr/login', tone: 'green' },
                { id: 'worker', label: 'Worker', hint: '/me/login', tone: 'green' },
                { id: 'client', label: 'Client user', hint: '/client/login', tone: 'gold' },
              ]}
              edges={[
                'Administrator → Staff access → creates HR teammate accounts.',
                'HR / Ops → Worker profile → creates worker app logins.',
                'Staff access → can also create client portal users.',
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'hire' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Recruitment flow</h3>
            <Chart
              title="From website vacancy to worker"
              nodes={[
                { id: 'v', label: 'Vacancies', hint: 'Publish open roles', tone: 'green' },
                { id: 'c', label: 'Candidates', hint: 'Website or manual', tone: 'gold' },
                { id: 's', label: 'Screen / hold', hint: 'Update status', tone: 'green' },
                { id: 'w', label: 'Convert → Worker', hint: 'Own or supplied', tone: 'gold' },
                { id: 'o', label: 'Onboarding', hint: 'Checklist + docs', tone: 'green' },
              ]}
              edges={[
                'Vacancies open on the public site.',
                'Candidates arrive (sync from website or add manually).',
                'Move status: new → screening → hold / placed / rejected.',
                'Convert creates a worker profile; finish onboarding before they are “Ready”.',
              ]}
            />
            <Flow
              steps={[
                { title: 'Publish a vacancy', body: 'Recruitment → Vacancies → Publish.', to: '/hr/vacancies', cta: 'Vacancies' },
                { title: 'Review candidates', body: 'Open each lead, set status, convert when ready.', to: '/hr/candidates', cta: 'Candidates' },
                { title: 'Complete worker profile', body: 'Identity, immigration, pay, documents, placements.', to: '/hr/workers', cta: 'Workers' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'clients' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Commercial setup</h3>
            <Chart
              title="Client ready to receive labour"
              nodes={[
                { id: 'cl', label: 'Client', hint: 'KYC + status', tone: 'green' },
                { id: 'doc', label: 'Documents', hint: 'Licence + TRN', tone: 'gold' },
                { id: 'site', label: 'Site + map pin', hint: 'GPS fence', tone: 'green' },
                { id: 'con', label: 'Contract + rates', hint: 'Active supply', tone: 'gold' },
                { id: 'jo', label: 'Job order', hint: 'Headcount request', tone: 'green' },
              ]}
              edges={[
                'Verified compliance unlocks active contracts.',
                'Each site needs a map pin so workers can clock inside the fence.',
                'Rate cards on the contract drive billing later.',
              ]}
            />
            <Flow
              steps={[
                { title: 'Add client', body: 'Legal name, contacts, trade licence fields.', to: '/hr/clients', cta: 'Clients' },
                { title: 'Upload KYC docs', body: 'Trade licence + TRN certificate on the client detail page.' },
                { title: 'Add site with fence', body: 'Click the map; set radius in metres.', to: '/hr/sites', cta: 'Sites' },
                { title: 'Create contract', body: 'Type, dates, headcount, then rate cards.', to: '/hr/contracts', cta: 'Contracts' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'ops' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Daily operations</h3>
            <Chart
              title="Shift → clock → hours"
              nodes={[
                { id: 'r', label: 'Roster', hint: 'Assign date/time', tone: 'gold' },
                { id: 'ck', label: 'Worker clock', hint: 'Face + GPS', tone: 'green' },
                { id: 'a', label: 'Attendance', hint: 'Calendar + punches', tone: 'green' },
                { id: 't', label: 'Timesheets', hint: 'Approve / lock', tone: 'gold' },
              ]}
              edges={[
                'Roster tells the system who should be where.',
                'Worker signs in once per day inside the site fence.',
                'Office reviews exceptions on Attendance → Punches.',
                'Timesheets turn punches into billable / payable hours.',
              ]}
            />
            <Flow
              steps={[
                { title: 'Build the week roster', body: 'Pick site + week, add shifts, assign workers.', to: '/hr/roster', cta: 'Roster' },
                { title: 'Watch attendance', body: 'Month matrix for everyone; Punches tab for exceptions.', to: '/hr/attendance', cta: 'Attendance' },
                { title: 'Approve timesheets', body: 'Draft → approve → lock before payroll/invoice.', to: '/hr/timesheets', cta: 'Timesheets' },
                { title: 'Handle leave / requests', body: 'Workers ask from their app; office decides here.', to: '/hr/leave', cta: 'Leave' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'money' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Pay & billing</h3>
            <Chart
              title="Hours become money"
              nodes={[
                { id: 'h', label: 'Locked hours', hint: 'Timesheets', tone: 'green' },
                { id: 'pr', label: 'Payroll run', hint: 'Payslips', tone: 'gold' },
                { id: 'inv', label: 'Invoice', hint: 'Client billing', tone: 'green' },
                { id: 'ac', label: 'Accounts', hint: 'AR + balances', tone: 'gold' },
              ]}
              edges={[
                'Money queue: advances, expenses, deductions.',
                'Payroll uses worker pay profile (+ optional site rates).',
                'Invoices bill the client from locked hours / contract rates.',
              ]}
            />
            <Flow
              steps={[
                { title: 'Review money queues', body: 'Advances and expenses waiting for decision.', to: '/hr/money', cta: 'Money' },
                { title: 'Run payroll', body: 'Build the month, check lines, issue payslips.', to: '/hr/payroll', cta: 'Payroll' },
                { title: 'Generate invoices', body: 'From client page or Invoices list.', to: '/hr/invoices', cta: 'Invoices' },
                { title: 'Check Accounts hub', body: 'Totals, series, client and worker balances.', to: '/hr/accounts', cta: 'Accounts' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'worker' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>What workers do in their app</h3>
            <Chart
              title="Worker portal map"
              nodes={[
                { id: 'h', label: 'Home', hint: 'Today status', tone: 'green' },
                { id: 'c', label: 'Clock', hint: 'Sign in / out', tone: 'gold' },
                { id: 'a', label: 'Attendance', hint: 'Month P/A', tone: 'green' },
                { id: 't', label: 'Timesheet', hint: 'Hours', tone: 'green' },
                { id: 'p', label: 'Pay', hint: 'Leave · advances · slip', tone: 'gold' },
                { id: 'd', label: 'Docs / Letters', hint: 'Uploads & requests', tone: 'green' },
              ]}
              edges={[
                'Sign in once per day with face + GPS at the rostered site.',
                'After sign-in only Sign out is available until the next day.',
                'Profile changes and letter requests go to the office for approval.',
              ]}
            />
            <p className="hint">
              Workers sign in at <code>/me/login</code>. On phones, the bottom bar jumps to Home, Clock, Timesheet, Pay, and More.
            </p>
          </article>
        </div>
      ) : null}

      <p className="hint guide-foot">
        Viewing: <strong>{chapter.label}</strong>
        {' · '}
        Need access help? Go to <Link to="/hr/staff">Staff access</Link>.
      </p>
    </ListShell>
  );
}
