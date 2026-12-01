import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { descriptorFromImage } from '../face';
import { IconButton } from '../icons';

const trades = ['General helper', 'Cleaner', 'Housekeeping', 'Electrician', 'Plumber', 'AC technician', 'Mason', 'Painter', 'Carpenter', 'Warehouse assistant', 'Factory worker', 'Hospitality staff', 'Construction worker', 'Supervisor', 'Office / administration', 'Professional / executive', 'Other'];
const languages = ['English', 'Arabic', 'Hindi', 'Urdu', 'Bengali', 'Malayalam', 'Nepali', 'Tamil', 'Tagalog', 'Other'];
const labels = {
  passportNo: 'Passport number', passportExpiry: 'Passport expiry', visaType: 'Visa type', visaNo: 'Visa number',
  visaExpiry: 'Visa expiry', eidNo: 'Emirates ID', eidExpiry: 'Emirates ID expiry', permitNo: 'Work permit',
  permitExpiry: 'Work permit expiry', sponsor: 'Sponsor', medical: 'Medical fitness', insuranceExpiry: 'Insurance expiry',
  iloe: 'ILOE', category: 'Category', hoursWeek: 'Hours per week', mohreContract: 'MOHRE contract',
  contractStart: 'Contract start', contractEnd: 'Contract end', probationEnd: 'Probation end', notice: 'Notice',
  division: 'Division', supervisor: 'Supervisor', shift: 'Shift', accommodation: 'Accommodation', transport: 'Transport',
  basic: 'Basic salary', allowHousing: 'Housing allowance', allowTransport: 'Transport allowance',
  allowFood: 'Food allowance', allowOther: 'Other allowance', paidLeavePerMonth: 'Paid leave days / month',
  iban: 'IBAN', wpsId: 'WPS person ID',
};
const sections = ['identity', 'immigration', 'contract', 'pay', 'documents', 'placements'];

function Field({ label, children }) {
  return <label>{label}{children}</label>;
}

function Text({ label, value, onChange, disabled, type = 'text' }) {
  return <Field label={label}><input type={type} value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></Field>;
}

export function WorkerProfile({ creating = false }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [worker, setWorker] = useState(null);
  const [draft, setDraft] = useState({ name: '', relationship: 'own', trade: '', phone: '', nationality: '' });
  const [section, setSection] = useState('identity');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [placement, setPlacement] = useState({ status: 'planned', client: '', site: '', start: '', end: '', clientId: '', siteId: '' });
  const [documentDraft, setDocumentDraft] = useState({ type: 'certificate', number: '', expiry: '' });
  const [clientOptions, setClientOptions] = useState([]);
  const [siteOptions, setSiteOptions] = useState([]);

  useEffect(() => {
    if (creating) return;
    if (params.get('panel') === 'sign-in') {
      navigate(`/hr/workers/${id}/account`, { replace: true });
      return;
    }
    api.worker(id).then(setWorker).catch((err) => setError(err.message));
  }, [creating, id, params, navigate]);

  useEffect(() => {
    if (creating) return;
    api.clients().then((data) => setClientOptions(data.clients || [])).catch(() => setClientOptions([]));
  }, [creating]);

  useEffect(() => {
    if (!placement.clientId) {
      setSiteOptions([]);
      return;
    }
    api.sites({ clientId: placement.clientId }).then((data) => setSiteOptions(data.sites || [])).catch(() => setSiteOptions([]));
  }, [placement.clientId]);

  async function createWorker(event) {
    event.preventDefault();
    setError('');
    try {
      const created = await api.createWorker(draft);
      navigate(`/hr/workers/${created.id}`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveSection(name) {
    setError('');
    setMessage('');
    const body = name === 'identity' ? { name: worker.name, identity: { ...worker.identity } } : { [name]: worker[name] };
    try {
      setWorker(await api.updateWorker(worker.id, body));
      setMessage('Saved.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function addPlacement(event) {
    event.preventDefault();
    setError('');
    try {
      const saved = placement.id
        ? await api.updatePlacement(worker.id, placement.id, placement)
        : await api.addPlacement(worker.id, placement);
      setWorker(saved);
      setPlacement({ status: 'planned', client: '', site: '', start: '', end: '', clientId: '', siteId: '' });
      setMessage(placement.id ? 'Placement saved.' : 'Placement added. Earlier rows stay on the profile.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function finishPlacement(row) {
    setError('');
    try {
      setWorker(await api.updatePlacement(worker.id, row.id, { status: 'finished' }));
      setMessage('That placement is finished and still listed.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveDocument(event) {
    event.preventDefault();
    setError('');
    try {
      setWorker(await api.saveDocument(worker.id, documentDraft));
      setDocumentDraft({ type: 'certificate', number: '', expiry: '' });
      setMessage('Document saved.');
    } catch (err) {
      setError(err.message);
    }
  }

  if (creating) {
    return (
      <section className="page">
        <p className="eyebrow">New profile</p>
        <h1>Add worker</h1>
        {error ? <p className="banner banner-bad">{error}</p> : null}
        <form className="grid" onSubmit={createWorker}>
          <Text label="English name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
          <Field label="Relationship">
            <select value={draft.relationship} onChange={(event) => setDraft({ ...draft, relationship: event.target.value })}>
              <option value="own">Own employee</option>
              <option value="supplied">Supplied worker</option>
            </select>
          </Field>
          <Field label="Trade">
            <select value={draft.trade} onChange={(event) => setDraft({ ...draft, trade: event.target.value })}>
              <option value="">—</option>
              {trades.map((trade) => <option key={trade}>{trade}</option>)}
            </select>
          </Field>
          <Text label="Phone" value={draft.phone} onChange={(phone) => setDraft({ ...draft, phone })} />
          <Text label="Nationality" value={draft.nationality} onChange={(nationality) => setDraft({ ...draft, nationality })} />
          <div className="actions">
            <button className="button" type="submit">Create profile</button>
            <Link to="/hr/workers">Cancel</Link>
          </div>
        </form>
      </section>
    );
  }

  if (error && !worker) return <p className="page banner banner-bad">{error}</p>;
  if (!worker) return <p className="page">Opening the profile…</p>;

  const setIdentity = (key, value) => setWorker({ ...worker, identity: { ...worker.identity, [key]: value } });

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/workers">Workers</Link></p>
      <h1>{worker.name}</h1>
      {worker.candidate ? <p>From candidate <Link to={`/hr/candidates/${worker.candidate.id}`}>{worker.candidate.reference}</Link></p> : null}
      <p className={worker.readiness.status === 'blocked' ? 'pill pill-bad' : 'pill'}>{worker.readiness.status === 'blocked' ? 'Blocked' : 'Ready'}</p>
      <p>
        <Link to={`/hr/workers/${worker.id}/onboarding`}>Onboarding checklist</Link>
        {' · '}
        <Link to={`/hr/workers/${worker.id}/account`}>{worker.loginEmail ? 'Account' : 'Create login'}</Link>
      </p>
      {worker.readiness.reasons?.length ? <ul>{worker.readiness.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      {worker.warnings?.length ? <ul className="warn">{worker.warnings.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {worker.can.identity ? (
        <section className="panel">
          <h2>Face photo for clock</h2>
          <p className="hint">{worker.hasFacePhoto ? 'A face photo is on file.' : 'No face photo yet.'}</p>
          {worker.hasFacePhoto ? <img className="thumb" src={`/api/workers/${worker.id}/face-photo`} alt="" /> : null}
          <label>Upload face photo
            <input type="file" accept="image/*" onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setError('');
              setMessage('');
              try {
                const bitmap = await createImageBitmap(file);
                const canvas = document.createElement('canvas');
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                canvas.getContext('2d').drawImage(bitmap, 0, 0);
                const descriptor = await descriptorFromImage(canvas);
                if (!descriptor) throw new Error('No face found in that photo.');
                const photo = canvas.toDataURL('image/jpeg', 0.85);
                setWorker(await api.uploadWorkerFace(worker.id, { photo, descriptor }));
                setMessage('Face photo saved.');
              } catch (err) {
                setError(err.message);
              } finally {
                event.target.value = '';
              }
            }} />
          </label>
        </section>
      ) : null}
      {worker.can.identity ? (
        <div className="row-actions">
          <IconButton name="trash" tone="danger" label={`Delete ${worker.name}`} onClick={async () => {
            if (!window.confirm(`Delete ${worker.name}? Their login and documents go with the profile.`)) return;
            try {
              await api.deleteWorker(worker.id);
              navigate('/hr/workers');
            } catch (err) {
              setError(err.message);
            }
          }} />
        </div>
      ) : null}
      <div className="tabs">
        {sections.map((item) => (
          <button key={item} type="button" className={section === item ? 'tab tab-on' : 'tab'} onClick={() => setSection(item)}>{item}</button>
        ))}
      </div>
      {section === 'identity' && worker.identity ? (
        <div className="grid">
          <Text label="English name" value={worker.name} disabled={!worker.can.identity} onChange={(name) => setWorker({ ...worker, name })} />
          <Text label="Arabic name" value={worker.identity.nameAr} disabled={!worker.can.identity} onChange={(value) => setIdentity('nameAr', value)} />
          <Text label="Date of birth" type="date" value={worker.identity.dob} disabled={!worker.can.identity} onChange={(value) => setIdentity('dob', value)} />
          <Text label="Phone" value={worker.identity.phone} disabled={!worker.can.identity} onChange={(value) => setIdentity('phone', value)} />
          <Text label="WhatsApp" value={worker.identity.whatsapp} disabled={!worker.can.identity} onChange={(value) => setIdentity('whatsapp', value)} />
          <Text label="Nationality" value={worker.identity.nationality} disabled={!worker.can.identity} onChange={(value) => setIdentity('nationality', value)} />
          <Field label="Language">
            <select value={worker.identity.language || ''} disabled={!worker.can.identity} onChange={(event) => setIdentity('language', event.target.value)}>
              {languages.map((language) => <option key={language}>{language}</option>)}
            </select>
          </Field>
          <Field label="Trade">
            <select value={worker.identity.trade || ''} disabled={!worker.can.identity} onChange={(event) => setIdentity('trade', event.target.value)}>
              <option value="">—</option>
              {trades.map((trade) => <option key={trade}>{trade}</option>)}
            </select>
          </Field>
          <Field label="Relationship">
            <select value={worker.identity.relationship} disabled={!worker.can.identity} onChange={(event) => setIdentity('relationship', event.target.value)}>
              <option value="own">Own employee</option>
              <option value="supplied">Supplied worker</option>
            </select>
          </Field>
          <Text label="Skills" value={worker.identity.skills} disabled={!worker.can.identity} onChange={(value) => setIdentity('skills', value)} />
          <Text label="Experience (years)" value={worker.identity.experience} disabled={!worker.can.identity} onChange={(value) => setIdentity('experience', value)} />
          <Text label="Emergency contact" value={worker.identity.emergencyName} disabled={!worker.can.identity} onChange={(value) => setIdentity('emergencyName', value)} />
          <Text label="Emergency phone" value={worker.identity.emergencyPhone} disabled={!worker.can.identity} onChange={(value) => setIdentity('emergencyPhone', value)} />
          {worker.can.identity ? <div className="actions"><button className="button" type="button" onClick={() => saveSection('identity')}>Save identity</button></div> : null}
        </div>
      ) : null}
      {section === 'immigration' && worker.immigration ? (
        <div className="grid">
          {['passportNo', 'passportExpiry', 'visaType', 'visaNo', 'visaExpiry', 'eidNo', 'eidExpiry', 'permitNo', 'permitExpiry', 'sponsor', 'medical', 'insuranceExpiry', 'iloe'].map((key) => (
            <Text key={key} label={labels[key] || key} type={key.toLowerCase().includes('expiry') || key === 'medical' ? 'date' : 'text'} value={worker.immigration[key]} disabled={!worker.can.immigration} onChange={(value) => setWorker({ ...worker, immigration: { ...worker.immigration, [key]: value } })} />
          ))}
          {worker.can.immigration ? <div className="actions"><button className="button" type="button" onClick={() => saveSection('immigration')}>Save immigration</button></div> : null}
        </div>
      ) : null}
      {section === 'contract' && worker.contract ? (
        <div className="grid">
          <Field label="Work model">
            <select value={worker.contract.workModel || ''} disabled={!worker.can.identity} onChange={(event) => setWorker({ ...worker, contract: { ...worker.contract, workModel: event.target.value } })}>
              <option value="">—</option>
              {['full-time', 'part-time', 'temporary', 'flexible', 'job-share'].map((item) => <option key={item}>{item}</option>)}
            </select>
          </Field>
          {['category', 'hoursWeek', 'mohreContract', 'contractStart', 'contractEnd', 'probationEnd', 'notice', 'division', 'supervisor', 'shift', 'accommodation', 'transport'].map((key) => (
            <Text key={key} label={labels[key] || key} type={key.toLowerCase().includes('start') || key.toLowerCase().includes('end') ? 'date' : 'text'} value={worker.contract[key]} disabled={!worker.can.identity} onChange={(value) => setWorker({ ...worker, contract: { ...worker.contract, [key]: value } })} />
          ))}
          {worker.can.identity ? <div className="actions"><button className="button" type="button" onClick={() => saveSection('contract')}>Save contract</button></div> : null}
        </div>
      ) : null}
      {section === 'pay' && worker.pay ? (
        <div className="grid">
          {['basic', 'allowHousing', 'allowTransport', 'allowFood', 'allowOther', 'paidLeavePerMonth', 'iban', 'wpsId'].map((key) => (
            <Text key={key} label={labels[key] || key} value={worker.pay[key] ?? ''} disabled={!worker.can.pay} onChange={(value) => setWorker({ ...worker, pay: { ...worker.pay, [key]: value } })} />
          ))}
          <Field label="Pay basis">
            <select value={worker.pay.payBasis} disabled={!worker.can.pay} onChange={(event) => setWorker({ ...worker, pay: { ...worker.pay, payBasis: event.target.value } })}>
              <option value="monthly">monthly</option>
              <option value="daily">daily</option>
              <option value="hourly">hourly</option>
            </select>
          </Field>
          <label className="check"><input type="checkbox" checked={Boolean(worker.pay.emirati)} disabled={!worker.can.pay} onChange={(event) => setWorker({ ...worker, pay: { ...worker.pay, emirati: event.target.checked } })} /> Emirati</label>
          {worker.can.pay ? <div className="actions"><button className="button" type="button" onClick={() => saveSection('pay')}>Save pay</button></div> : null}
        </div>
      ) : null}
      {section === 'documents' ? (
        <div>
          <ul className="plain">
            {(worker.documents || []).map((doc) => (
              <li key={doc.id}>
                {doc.type} {doc.number} {doc.expiry}
                {worker.can.documents ? (
                  <div className="row-actions">
                    <IconButton name="edit" label={`Edit ${doc.type}`} onClick={() => setDocumentDraft({ docId: doc.id, type: doc.type, number: doc.number, expiry: doc.expiry })} />
                    <IconButton name="trash" tone="danger" label={`Delete ${doc.type}`} onClick={async () => {
                      if (!window.confirm('Delete this document?')) return;
                      setError('');
                      try {
                        setWorker(await api.deleteDocument(worker.id, doc.id));
                        setMessage('Document deleted.');
                      } catch (err) {
                        setError(err.message);
                      }
                    }} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {worker.can.documents ? (
            <form className="grid" onSubmit={saveDocument}>
              <Text label="Type" value={documentDraft.type} onChange={(type) => setDocumentDraft({ ...documentDraft, type })} />
              <Text label="Number" value={documentDraft.number} onChange={(number) => setDocumentDraft({ ...documentDraft, number })} />
              <Text label="Expiry" type="date" value={documentDraft.expiry} onChange={(expiry) => setDocumentDraft({ ...documentDraft, expiry })} />
              <div className="actions">
                <button className="button" type="submit">{documentDraft.docId ? 'Save document' : 'Add document'}</button>
                {documentDraft.docId ? <button className="button button-quiet" type="button" onClick={() => setDocumentDraft({ type: 'certificate', number: '', expiry: '' })}>Cancel</button> : null}
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
      {section === 'placements' ? (
        <div>
          <p className="lede">
            Long-term company and site assignment. For a specific date and clock time, use{' '}
            <Link to="/hr/roster">Roster</Link> only — do not duplicate shift times here.
          </p>
          <ul className="plain">
            {(worker.placements || []).map((row) => (
              <li key={row.id}>
                {row.status}: {row.client} / {row.site} {row.start} {row.end}
                {worker.can.placements ? (
                  <div className="row-actions">
                    <IconButton name="edit" label="Edit placement" onClick={() => setPlacement({
                      id: row.id,
                      status: row.status,
                      client: row.client,
                      site: row.site,
                      start: row.start,
                      end: row.end,
                      clientId: row.clientId || '',
                      siteId: row.siteId || '',
                    })} />
                    {row.status !== 'finished' ? <button type="button" className="button button-quiet" onClick={() => finishPlacement(row)}>Mark finished</button> : null}
                    <IconButton name="trash" tone="danger" label="Delete placement" onClick={async () => {
                      if (!window.confirm('Delete this placement?')) return;
                      setError('');
                      try {
                        setWorker(await api.deletePlacement(worker.id, row.id));
                        setMessage('Placement deleted.');
                      } catch (err) {
                        setError(err.message);
                      }
                    }} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {worker.can.placements ? (
            <form className="grid" onSubmit={addPlacement}>
              <Field label="Status">
                <select value={placement.status} onChange={(event) => setPlacement({ ...placement, status: event.target.value })}>
                  <option value="planned">planned</option>
                  <option value="current">current</option>
                  <option value="finished">finished</option>
                </select>
              </Field>
              {clientOptions.length ? (
                <>
                  <Field label="Client">
                    <select
                      value={placement.clientId || ''}
                      onChange={(event) => setPlacement({
                        ...placement,
                        clientId: event.target.value,
                        siteId: '',
                        client: clientOptions.find((item) => String(item.id) === event.target.value)?.legalName || '',
                        site: '',
                      })}
                    >
                      <option value="">—</option>
                      {clientOptions.map((client) => <option key={client.id} value={client.id}>{client.legalName}</option>)}
                    </select>
                  </Field>
                  <Field label="Site">
                    <select
                      value={placement.siteId || ''}
                      onChange={(event) => setPlacement({
                        ...placement,
                        siteId: event.target.value,
                        site: siteOptions.find((item) => String(item.id) === event.target.value)?.name || '',
                      })}
                    >
                      <option value="">—</option>
                      {siteOptions.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
                    </select>
                  </Field>
                </>
              ) : (
                <>
                  <Text label="Client" value={placement.client} onChange={(client) => setPlacement({ ...placement, client })} />
                  <Text label="Site" value={placement.site} onChange={(site) => setPlacement({ ...placement, site })} />
                </>
              )}
              <Text label="Start" type="date" value={placement.start} onChange={(start) => setPlacement({ ...placement, start })} />
              <Text label="End" type="date" value={placement.end} onChange={(end) => setPlacement({ ...placement, end })} />
              <div className="actions">
                <button className="button" type="submit">{placement.id ? 'Save placement' : 'Add placement'}</button>
                {placement.id ? <button className="button button-quiet" type="button" onClick={() => setPlacement({ status: 'planned', client: '', site: '', start: '', end: '', clientId: '', siteId: '' })}>Cancel</button> : null}
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
