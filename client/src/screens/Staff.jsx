import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { IconButton } from '../icons';
import { Notice } from '../toast';

export function Staff() {
  const { user } = useAuth();
  const { t } = useT();
  const canManage = Boolean(user?.caps?.staffManage);
  const [staff, setStaff] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [edits, setEdits] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [account, setAccount] = useState({ name: '', email: '', password: '', role: 'hr' });

  useEffect(() => {
    if (!canManage) return;
    api.staff().then((data) => {
      setStaff(data.staff);
      setDrafts(Object.fromEntries(data.staff.map((person) => [person.id, (person.sites || []).join(', ')])));
      setEdits(Object.fromEntries(data.staff.map((person) => [person.id, { name: person.name, role: person.role }])));
    }).catch((err) => setError(err.message));
  }, [canManage]);

  if (!canManage) return <p className="page">{t('common.noAccess')}</p>;

  async function createAccount(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setMessage('');
    try {
      const created = await api.createStaff({
        name: String(form.get('name') || ''),
        email: String(form.get('email') || ''),
        password: String(form.get('password') || ''),
        role: String(form.get('role') || account.role),
      });
      setStaff((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
      setDrafts((current) => ({ ...current, [created.id]: '' }));
      setEdits((current) => ({ ...current, [created.id]: { name: created.name, role: created.role } }));
      setAccount({ name: '', email: '', password: '', role: 'hr' });
      setMessage(`Login created for ${created.email}. They sign in on the staff page.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('Access')}</p>
      <h1>{t('staff.title')}</h1>
      <p className="lede">Only an administrator can create these. The person then signs in with that email and password.</p>
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />
      <form className="grid" onSubmit={createAccount}>
        <label>{t('Name')}<input name="name" value={account.name} onChange={(event) => setAccount({ ...account, name: event.target.value })} /></label>
        <label>{t('Email')}<input name="email" type="email" required value={account.email} onChange={(event) => setAccount({ ...account, email: event.target.value })} /></label>
        <label>{t('Password')}<input name="password" type="password" value={account.password} onChange={(event) => setAccount({ ...account, password: event.target.value })} /></label>
        <label>Role
          <select name="role" value={account.role} onChange={(event) => setAccount({ ...account, role: event.target.value })}>
            <option value="hr">{t('HR')}</option>
            <option value="recruiter">{t('Recruiter')}</option>
            <option value="pro">{t('PRO')}</option>
            <option value="payroll">{t('Payroll')}</option>
            <option value="finance">{t('Finance')}</option>
            <option value="sales">{t('Sales')}</option>
            <option value="operations">{t('Operations')}</option>
            <option value="supervisor">{t('Supervisor')}</option>
            <option value="auditor">{t('Auditor')}</option>
          </select>
        </label>
        <button className="button" type="submit">Create staff login</button>
      </form>
      <form className="panel form-card" onSubmit={async (event) => {
        event.preventDefault();
        const formEl = event.currentTarget;
        const form = new FormData(formEl);
        setError('');
        try {
          await api.createClientLogin({
            clientId: Number(form.get('clientId')),
            name: String(form.get('clientName') || ''),
            email: String(form.get('clientEmail') || ''),
            password: String(form.get('clientPassword') || ''),
          });
          setMessage('Client login created. They sign in at /client/login.');
          formEl.reset();
        } catch (err) {
          setError(err.message);
        }
      }}>
        <h2>Client company login</h2>
        <div className="grid">
          <label>Client ID<input name="clientId" required placeholder="Numeric client id" /></label>
          <label>{t('Name')}<input name="clientName" required /></label>
          <label>{t('Email')}<input name="clientEmail" type="email" required /></label>
          <label>{t('Password')}<input name="clientPassword" type="password" required /></label>
        </div>
        <div className="actions"><button className="button" type="submit">Create client login</button></div>
      </form>
      <ul className="plain">
        {staff.map((person) => (
          <li key={person.id}>
            <strong>{person.email}</strong>
            <label>Name
              <input value={edits[person.id]?.name || ''} onChange={(event) => setEdits((current) => ({ ...current, [person.id]: { ...current[person.id], name: event.target.value } }))} />
            </label>
            <label>Role
              <select value={edits[person.id]?.role || person.role} onChange={(event) => setEdits((current) => ({ ...current, [person.id]: { ...current[person.id], role: event.target.value } }))} disabled={person.role === 'administrator'}>
                {person.role === 'administrator' ? <option value="administrator">{t('Administrator')}</option> : null}
                <option value="hr">{t('HR')}</option>
                <option value="recruiter">{t('Recruiter')}</option>
                <option value="pro">{t('PRO')}</option>
                <option value="payroll">{t('Payroll')}</option>
                <option value="finance">{t('Finance')}</option>
                <option value="sales">{t('Sales')}</option>
                <option value="operations">{t('Operations')}</option>
                <option value="supervisor">{t('Supervisor')}</option>
                <option value="auditor">{t('Auditor')}</option>
              </select>
            </label>
            <label>Sites
              <input value={drafts[person.id] || ''} onChange={(event) => setDrafts({ ...drafts, [person.id]: event.target.value })} />
            </label>
            <div className="actions">
              <button className="button button-quiet" type="button" onClick={async () => {
                setError('');
                try {
                  const saved = await api.updateStaff(person.id, {
                    name: edits[person.id]?.name || person.name,
                    ...(person.role === 'administrator' ? {} : { role: edits[person.id]?.role || person.role }),
                    sites: (drafts[person.id] || '').split(',').map((site) => site.trim()).filter(Boolean),
                  });
                  setStaff((current) => current.map((item) => (item.id === saved.id ? saved : item)));
                  setMessage(`Updated ${saved.name}.`);
                } catch (err) {
                  setError(err.message);
                }
              }}>{t('Save')}</button>
              <IconButton name="trash" tone="danger" label={`Delete ${person.name}`} onClick={async () => {
                if (!window.confirm(`Delete the login for ${person.name}?`)) return;
                setError('');
                try {
                  await api.deleteStaff(person.id);
                  setStaff((current) => current.filter((item) => item.id !== person.id));
                } catch (err) {
                  setError(err.message);
                }
              }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
