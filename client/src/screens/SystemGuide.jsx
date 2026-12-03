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
        </li>
      ))}
    </ol>
  );
}

/** Horizontal flowchart with SVG connectors (desktop) / vertical stack (mobile via CSS). */
function FlowChart({ title, steps }) {
  const width = Math.max(640, steps.length * 160);
  const height = 160;
  const boxW = 120;
  const boxH = 64;
  const gap = (width - steps.length * boxW) / (steps.length + 1);

  return (
    <div className="flowchart-wrap">
      {title ? <h4>{title}</h4> : null}
      <div className="flowchart-scroll">
        <svg className="flowchart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title || 'Flow chart'}>
          <defs>
            <marker id="flow-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6 Z" fill="#1c7a35" />
            </marker>
          </defs>
          {steps.map((step, index) => {
            const x = gap + index * (boxW + gap);
            const y = 40;
            const nextX = gap + (index + 1) * (boxW + gap);
            return (
              <g key={step.label}>
                {index < steps.length - 1 ? (
                  <line
                    x1={x + boxW}
                    y1={y + boxH / 2}
                    x2={nextX}
                    y2={y + boxH / 2}
                    stroke="#1c7a35"
                    strokeWidth="2"
                    markerEnd="url(#flow-arrow)"
                  />
                ) : null}
                <rect
                  x={x}
                  y={y}
                  width={boxW}
                  height={boxH}
                  rx="12"
                  fill={step.tone === 'gold' ? 'rgba(240,181,1,0.16)' : 'rgba(95,181,54,0.14)'}
                  stroke={step.tone === 'gold' ? '#f0b501' : '#1c7a35'}
                  strokeWidth="1.5"
                />
                <text x={x + boxW / 2} y={y + 28} textAnchor="middle" fill="#0f4a22" fontSize="13" fontWeight="700">
                  {step.label}
                </text>
                {step.hint ? (
                  <text x={x + boxW / 2} y={y + 46} textAnchor="middle" fill="#5b6b5e" fontSize="10">
                    {step.hint}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
      <ol className="flowchart-mobile">
        {steps.map((step, index) => (
          <li key={step.label}>
            <span className="guide-num">{index + 1}</span>
            <div>
              <strong>{step.label}</strong>
              {step.hint ? <p>{step.hint}</p> : null}
            </div>
          </li>
        ))}
      </ol>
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
      lede="Visual flow charts and plain steps — who does what, in what order, and where to click."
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
            <p className="hint" style={{ marginTop: '0.75rem' }}>
              You can stay signed in on <strong>two devices/browsers</strong> for the same account.
              Office, worker, and client sessions are separate — open them in different tabs without kicking each other out.
            </p>
          </article>

          <article className="section-card">
            <h3>End-to-end flow chart</h3>
            <FlowChart
              title="Hire → Place → Attend → Pay"
              steps={[
                { label: 'Hire', hint: 'Candidate', tone: 'gold' },
                { label: 'Worker', hint: 'Profile', tone: 'green' },
                { label: 'Client/Site', hint: 'Contract', tone: 'gold' },
                { label: 'Roster', hint: 'Shifts', tone: 'green' },
                { label: 'Clock', hint: 'Attendance', tone: 'gold' },
                { label: 'Timesheet', hint: 'Hours', tone: 'green' },
                { label: 'Payroll', hint: 'Invoice', tone: 'gold' },
              ]}
            />
          </article>

          <article className="section-card">
            <h3>First-week checklist</h3>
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
            <h3>How HR teammates get accounts</h3>
            <FlowChart
              title="Staff account creation"
              steps={[
                { label: 'Admin', hint: 'Signed in', tone: 'gold' },
                { label: 'Staff access', hint: 'Create form', tone: 'green' },
                { label: 'Role + email', hint: 'Temp password', tone: 'gold' },
                { label: '/hr/login', hint: 'Teammate signs in', tone: 'green' },
              ]}
            />
            <Flow
              steps={[
                { title: 'Open Staff access', body: 'Only administrators (Staff manage) can create office logins. Staff do not self-register.', to: '/hr/staff', cta: 'Open Staff access' },
                { title: 'Name, email, password, role', body: 'Roles: HR, Recruiter, PRO, Payroll, Finance, Operations, Supervisor.' },
                { title: 'Teammate signs in', body: 'They use /hr/login. Same person can stay signed in on up to two browsers/devices.' },
                { title: 'Worker logins are separate', body: 'Create those from the worker profile → Account, then they use /me/login.' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'hire' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Recruitment flow chart</h3>
            <FlowChart
              title="Vacancy → Worker"
              steps={[
                { label: 'Vacancy', hint: 'Publish', tone: 'green' },
                { label: 'Candidate', hint: 'Website/manual', tone: 'gold' },
                { label: 'Screen', hint: 'Status', tone: 'green' },
                { label: 'Convert', hint: 'Worker', tone: 'gold' },
                { label: 'Onboard', hint: 'Docs ready', tone: 'green' },
              ]}
            />
            <Flow
              steps={[
                { title: 'Publish a vacancy', body: 'Recruitment → Vacancies. WP_USER must be able to edit egbe_vacancy posts (Admin/Editor + Application Password).', to: '/hr/vacancies', cta: 'Vacancies' },
                { title: 'Review candidates', body: 'Needs EGBE HR Candidate Bridge plugin + Permalinks Save + WEBSITE_SYNC_KEY. Sync URL: /wp-json/egbe/v1/candidates.', to: '/hr/candidates', cta: 'Candidates' },
                { title: 'Finish worker profile', body: 'Identity, immigration, optional pay, documents.', to: '/hr/workers', cta: 'Workers' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'clients' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Commercial flow chart</h3>
            <FlowChart
              title="Client ready for labour"
              steps={[
                { label: 'Client', hint: 'KYC', tone: 'green' },
                { label: 'Docs', hint: 'Licence/TRN', tone: 'gold' },
                { label: 'Site', hint: 'Map fence', tone: 'green' },
                { label: 'Contract', hint: 'Rates', tone: 'gold' },
                { label: 'Job order', hint: 'Headcount', tone: 'green' },
              ]}
            />
            <Flow
              steps={[
                { title: 'Add client', body: 'Legal name and contacts.', to: '/hr/clients', cta: 'Clients' },
                { title: 'Upload KYC', body: 'Trade licence + TRN on the client page.' },
                { title: 'Add site fence', body: 'Click the map; set radius.', to: '/hr/sites', cta: 'Sites' },
                { title: 'Contract + rates', body: 'Activate when compliance is verified.', to: '/hr/contracts', cta: 'Contracts' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'ops' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Daily operations flow chart</h3>
            <FlowChart
              title="Roster → Clock → Hours"
              steps={[
                { label: 'Roster', hint: 'Assign', tone: 'gold' },
                { label: 'Clock in', hint: 'Face+GPS', tone: 'green' },
                { label: 'Attendance', hint: 'Review', tone: 'gold' },
                { label: 'Timesheet', hint: 'Approve', tone: 'green' },
                { label: 'Lock', hint: 'Ready for pay', tone: 'gold' },
              ]}
            />
            <Flow
              steps={[
                { title: 'Build roster', body: 'Site + week + shifts.', to: '/hr/roster', cta: 'Roster' },
                { title: 'Watch attendance', body: 'Month matrix and punch exceptions.', to: '/hr/attendance', cta: 'Attendance' },
                { title: 'Approve timesheets', body: 'Draft → approve → lock.', to: '/hr/timesheets', cta: 'Timesheets' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'money' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Pay & billing flow chart</h3>
            <FlowChart
              title="Hours become money"
              steps={[
                { label: 'Locked hrs', hint: 'Timesheets', tone: 'green' },
                { label: 'Money Q', hint: 'Advances', tone: 'gold' },
                { label: 'Payroll', hint: 'Payslips', tone: 'green' },
                { label: 'Invoice', hint: 'Client bill', tone: 'gold' },
                { label: 'Accounts', hint: 'Balances', tone: 'green' },
              ]}
            />
            <Flow
              steps={[
                { title: 'Finance · Own', body: 'Worker ledgers, advances, payslips.', to: '/hr/finance?tab=own', cta: 'Own' },
                { title: 'Finance · Supplied', body: 'Shift pay ledger and period pay.', to: '/hr/finance?tab=supplied', cta: 'Supplied' },
                { title: 'Finance · Clients', body: 'AR ledger and payments received.', to: '/hr/finance?tab=clients', cta: 'Clients' },
              ]}
            />
          </article>
        </div>
      ) : null}

      {tab === 'worker' ? (
        <div className="guide-stack">
          <article className="section-card">
            <h3>Worker app flow chart</h3>
            <FlowChart
              title="What workers do each day"
              steps={[
                { label: 'Home', hint: 'Status', tone: 'green' },
                { label: 'Clock', hint: 'In / out', tone: 'gold' },
                { label: 'Attendance', hint: 'Month', tone: 'green' },
                { label: 'Hours', hint: 'Timesheet', tone: 'gold' },
                { label: 'Pay', hint: 'Leave/slip', tone: 'green' },
                { label: 'Docs', hint: 'Letters', tone: 'gold' },
              ]}
            />
            <p className="hint">Workers sign in at <code>/me/login</code>. On phones use the bottom bar: Home, Clock, Hours, Pay, More.</p>
          </article>
        </div>
      ) : null}

      <p className="hint guide-foot">
        Viewing: <strong>{chapter.label}</strong>
        {' · '}
        Need access help? <Link to="/hr/staff">Staff access</Link>.
      </p>
    </ListShell>
  );
}
