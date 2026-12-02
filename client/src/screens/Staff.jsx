import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

export function Staff() {
  const { user } = useAuth();
  const [staff, setStaff] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [edits, setEdits] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [account, setAccount] = useState({ name: '', email: '', password: '', role: 'hr' });

  useEffect(() => {
    if (!user.caps.staffManage) return;
    api.staff().then((data) => {
      setStaff(data.staff);
      setDrafts(Object.fromEntries(data.staff.map((person) => [person.id, (person.sites || []).join(', ')])));
      setEdits(Object.fromEntries(data.staff.map((person) => [person.id, { name: person.name, role: person.role }])));
    }).catch((err) => setError(err.message));
  }, [user.caps.staffManage]);

  if (!user.caps.staffManage) return <p className="page">You do not have access to this screen.</p>;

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
      <p className="eyebrow">Access</p>
      <h1>Staff logins</h1>
      <p className="lede">Only an administrator can create these. The person then signs in with that email and password.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <form className="grid" onSubmit={createAccount}>
        <label>Name<input name="name" value={account.name} onChange={(event) => setAccount({ ...account, name: event.target.value })} /></label>
        <label>Email<input name="email" type="email" required value={account.email} onChange={(event) => setAccount({ ...account, email: event.target.value })} /></label>
        <label>Password<input name="password" type="password" value={account.password} onChange={(event) => setAccount({ ...account, password: event.target.value })} /></label>
        <label>Role
          <select name="role" value={account.role} onChange={(event) => setAccount({ ...account, role: event.target.value })}>
            <option value="hr">HR</option>
            <option value="recruiter">Recruiter</option>
            <option value="pro">PRO</option>
            <option value="payroll">Payroll</option>
            <option value="finance">Finance</option>
            <option value="operations">Operations</option>
            <option value="supervisor">Supervisor</option>
          </select>
        </label>
        <button className="button" type="submit">Create staff login</button>
      </form>
      <form className="panel form-card" onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setError('');
        try {
          await api.createClientLogin({
            clientId: Number(form.get('clientId')),
            name: String(form.get('clientName') || ''),
            email: String(form.get('clientEmail') || ''),
            password: String(form.get('clientPassword') || ''),
          });
          setMessage('Client login created. They sign in at /client/login.');
          event.currentTarget.reset();
        } catch (err) {
          setError(err.message);
        }
      }}>
        <h2>Client company login</h2>
        <div className="grid">
          <label>Client ID<input name="clientId" required placeholder="Numeric client id" /></label>
          <label>Name<input name="clientName" required /></label>
          <label>Email<input name="clientEmail" type="email" required /></label>
          <label>Password<input name="clientPassword" type="password" required /></label>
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
                {person.role === 'administrator' ? <option value="administrator">Administrator</option> : null}
                <option value="hr">HR</option>
                <option value="recruiter">Recruiter</option>
                <option value="pro">PRO</option>
                <option value="payroll">Payroll</option>
                <option value="finance">Finance</option>
                <option value="operations">Operations</option>
                <option value="supervisor">Supervisor</option>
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
              }}>Save</button>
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
