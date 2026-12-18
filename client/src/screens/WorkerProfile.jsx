import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { AuthImage } from '../components/AuthImage';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { descriptorFromImage } from '../face';
import { IconButton } from '../icons';
import { Notice, useToast } from '../toast';
import { OnboardingChecklist } from './OnboardingChecklist';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';
import { WorkerShiftsPanel } from './WorkerShiftsPanel';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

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
const sections = ['identity', 'immigration', 'contract', 'pay', 'onboarding', 'shifts', 'documents', 'placements'];

function Field({ label, children }) {
  return <label>{label}{children}</label>;
}

function Text({ label, value, onChange, disabled, type = 'text' }) {
  return <Field label={label}><input type={type} value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></Field>;
}

function SiteRatesEditor({ rates, onChange, disabled }) {
  const [sites, setSites] = useState([]);
  useEffect(() => {
    api.sites({}).then((data) => setSites(data.sites || [])).catch(() => setSites([]));
  }, []);

  function updateRow(index, patch) {
    const next = rates.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onChange(next);
  }

  return (
    <div className="stack">
      {(rates || []).map((row, index) => (
        <div className="grid" key={`${row.siteId || 'site'}-${index}`}>
          <label>Site
            <select
              disabled={disabled}
              value={row.siteId || ''}
              onChange={(event) => updateRow(index, { siteId: event.target.value ? Number(event.target.value) : '' })}
            >
              <option value="">Choose…</option>
              {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
            </select>
          </label>
          <label>Amount
            <input disabled={disabled} value={row.amount || ''} onChange={(event) => updateRow(index, { amount: event.target.value })} />
          </label>
          <label>Basis
            <select disabled={disabled} value={row.payBasis || 'monthly'} onChange={(event) => updateRow(index, { payBasis: event.target.value })}>
              <option value="monthly">{t('Per month')}</option>
              <option value="daily">{t('Per day')}</option>
              <option value="hourly">{t('Per hour')}</option>
            </select>
          </label>
          {!disabled ? (
            <div className="actions" style={{ alignItems: 'end' }}>
              <button className="button button-quiet" type="button" onClick={() => onChange(rates.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ) : null}
        </div>
      ))}
      {!disabled ? (
        <button
          className="button button-quiet"
          type="button"
          onClick={() => onChange([...(rates || []), { siteId: '', amount: '', payBasis: 'daily' }])}
        >
          Add site rate
        </button>
      ) : null}
    </div>
  );
}

export function WorkerProfile({ creating = false }) {
  const { t } = useT();
  const { user } = useAuth();
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [worker, setWorker] = useState(null);
  const [draft, setDraft] = useState({ name: '', relationship: 'own', trade: '', phone: '', nationality: '' });
  const sectionParam = params.get('section');
  const [section, setSection] = useState(sections.includes(sectionParam) ? sectionParam : 'identity');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [placement, setPlacement] = useState({ status: 'planned', client: '', site: '', start: '', end: '', clientId: '', siteId: '' });
  const [documentDraft, setDocumentDraft] = useState({ type: 'certificate', number: '', expiry: '' });
  const [clientOptions, setClientOptions] = useState([]);
  const [siteOptions, setSiteOptions] = useState([]);
  const [slipDraft, setSlipDraft] = useState(null);
  const [pdfPreview, setPdfPreview] = useState(null);
  const [saving, setSaving] = useState('');

  useEffect(() => {
    if (sections.includes(sectionParam)) setSection(sectionParam);
  }, [sectionParam]);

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
    setSaving(name);
    const body = name === 'identity' ? { name: worker.name, identity: { ...worker.identity } } : { [name]: worker[name] };
    try {
      setWorker(await api.updateWorker(worker.id, body));
      setMessage('Saved.');
      toast.success('Information saved.');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setSaving('');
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
    if (!user.caps.workerEditIdentity) {
      return <p className="page">{t('common.noAccess')}</p>;
    }
    return (
      <DetailShell
        crumbs={[{ label: t('Workers'), to: '/hr/workers' }, { label: t('New') }]}
        title={t('Add worker')}
        subtitle="Create a profile, then fill immigration, pay, and placements."
      >
        <Notice error={error} />
        <SectionCard title={t('Basics')}>
          <form className="grid" onSubmit={createWorker}>
            <Text label="English name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
            <Field label="Relationship">
              <select value={draft.relationship} onChange={(event) => setDraft({ ...draft, relationship: event.target.value })}>
                <option value="own">{t('Own employee')}</option>
                <option value="supplied">{t('Supplied worker')}</option>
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
              <button className="button" type="submit">{t('Create profile')}</button>
              <Link className="button button-quiet" to="/hr/workers">{t('Cancel')}</Link>
            </div>
          </form>
        </SectionCard>
      </DetailShell>
    );
  }

  if (error && !worker) return <p className="page banner banner-bad">{error}</p>;
  if (!worker) return <PageSkeleton />;

  const setIdentity = (key, value) => setWorker({ ...worker, identity: { ...worker.identity, [key]: value } });
  const readinessDone = worker.readiness?.status !== 'blocked';
  const hasPlacement = (worker.placements || []).some((row) => row.status === 'current');
  const progress = {
    title: 'Profile',
    steps: [
      { key: 'identity', label: t('Identity'), hint: worker.identity?.trade || 'Name & trade', state: worker.name ? 'done' : 'todo' },
      { key: 'immigration', label: t('Immigration'), hint: worker.immigration?.visaExpiry ? `Visa ${worker.immigration.visaExpiry}` : 'Visa & EID', state: worker.immigration?.visaNo || worker.immigration?.eidNo ? 'done' : 'todo' },
      { key: 'ready', label: readinessDone ? 'Ready to work' : 'Blocked', hint: readinessDone ? 'Documents clear' : (worker.readiness?.reasons?.[0] || 'Fix blockers'), state: readinessDone ? 'done' : 'current' },
      { key: 'placed', label: t('Placement'), hint: hasPlacement ? 'Currently placed' : 'Assign a site', state: hasPlacement ? 'done' : 'todo' },
    ],
  };

  return (
    <DetailShell
      crumbs={[
        { label: t('Workers'), to: '/hr/workers' },
        { label: worker.name },
      ]}
      title={worker.name}
      subtitle={[
        worker.identity?.trade,
        worker.relationship === 'supplied' ? 'Supplied' : 'Own employee',
        worker.candidate ? `From ${worker.candidate.reference}` : null,
      ].filter(Boolean).join(' · ')}
      pills={[
        { label: readinessDone ? 'Ready' : 'Blocked', tone: readinessDone ? undefined : 'bad' },
        worker.hasFacePhoto ? { label: t('Face on file') } : { label: t('No face photo'), tone: 'warn' },
        worker.loginEmail ? { label: t('Has login') } : { label: t('No login'), tone: 'warn' },
      ]}
      moreActions={(
        <>
          <button className="button button-quiet" type="button" onClick={() => setSection('onboarding')}>{t('Onboarding')}</button>
          <Link className="button button-quiet" to={`/hr/workers/${worker.id}/account`}>{worker.loginEmail ? 'Account' : 'Create login'}</Link>
          {worker.can.identity ? (
            <IconButton name="trash" tone="danger" label={`Delete ${worker.name}`} onClick={async () => {
              if (!window.confirm(`Delete ${worker.name}? Their login and documents go with the profile.`)) return;
              try {
                await api.deleteWorker(worker.id);
                navigate('/hr/workers');
              } catch (err) {
                setError(err.message);
              }
            }} />
          ) : null}
        </>
      )}
      primaryAction={worker.candidate ? <Link className="button" to={`/hr/candidates/${worker.candidate.id}`}>{t('Open candidate')}</Link> : null}
      tabs={sections.map((item) => ({ value: item, label: item.charAt(0).toUpperCase() + item.slice(1) }))}
      tab={section}
      onTab={setSection}
      progress={progress}
    >
      {worker.readiness.reasons?.length ? <ul className="warn">{worker.readiness.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      {worker.warnings?.length ? <ul className="warn">{worker.warnings.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />
      {section === 'identity' && worker.can.identity ? (
        <SectionCard title={t('Face photo for clock')} lede={worker.hasFacePhoto ? 'A face photo is on file.' : 'No face photo yet.'}>
          {worker.hasFacePhoto
            ? <AuthImage className="thumb" src={`/api/workers/${worker.id}/face-photo`} alt="" onErrorHide />
            : null}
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
        </SectionCard>
      ) : null}
      {section === 'identity' && worker.identity ? (
        <SectionCard title={t('Identity')}>
        <div className="grid">
          <Text label="English name" value={worker.name} disabled={!worker.can.identity} onChange={(name) => setWorker({ ...worker, name })} />
          <Text label="Arabic name" value={worker.identity.nameAr} disabled={!worker.can.identity} onChange={(value) => setIdentity('nameAr', value)} />
          <Text label="Date of birth" type="date" value={worker.identity.dob} disabled={!worker.can.identity} onChange={(value) => setIdentity('dob', value)} />
          <Text label="Phone" value={worker.identity.phone} disabled={!worker.can.identity} onChange={(value) => setIdentity('phone', value)} />
          <Text label="WhatsApp" value={worker.identity.whatsapp} disabled={!worker.can.identity} onChange={(value) => setIdentity('whatsapp', value)} />
          <Text label="Nationality" value={worker.identity.nationality} disabled={!worker.can.identity} onChange={(value) => setIdentity('nationality', value)} />
          <Field label={t('Preferred languages')}>
            <select
              multiple
              size={Math.min(6, languages.length)}
              value={Array.isArray(worker.identity.languages)
                ? worker.identity.languages
                : String(worker.identity.language || '').split(',').map((item) => item.trim()).filter(Boolean)}
              disabled={!worker.can.identity}
              onChange={(event) => {
                const selected = Array.from(event.target.selectedOptions).map((option) => option.value);
                setWorker({
                  ...worker,
                  identity: {
                    ...worker.identity,
                    languages: selected,
                    language: selected[0] || '',
                  },
                });
              }}
            >
              {languages.map((language) => <option key={language} value={language}>{language}</option>)}
            </select>
            <small className="hint">{t('Hold Ctrl/Cmd to select more than one.')}</small>
          </Field>
          <Field label="Trade">
            <select value={worker.identity.trade || ''} disabled={!worker.can.identity} onChange={(event) => setIdentity('trade', event.target.value)}>
              <option value="">—</option>
              {trades.map((trade) => <option key={trade}>{trade}</option>)}
            </select>
          </Field>
          <Field label="Relationship">
            <select value={worker.identity.relationship} disabled={!worker.can.identity} onChange={(event) => setIdentity('relationship', event.target.value)}>
              <option value="own">{t('Own employee')}</option>
              <option value="supplied">{t('Supplied worker')}</option>
            </select>
          </Field>
          <Text label="Skills" value={worker.identity.skills} disabled={!worker.can.identity} onChange={(value) => setIdentity('skills', value)} />
          <Text label="Experience (years)" value={worker.identity.experience} disabled={!worker.can.identity} onChange={(value) => setIdentity('experience', value)} />
          <Text label="Emergency contact" value={worker.identity.emergencyName} disabled={!worker.can.identity} onChange={(value) => setIdentity('emergencyName', value)} />
          <Text label="Emergency phone" value={worker.identity.emergencyPhone} disabled={!worker.can.identity} onChange={(value) => setIdentity('emergencyPhone', value)} />
          {worker.can.identity ? <div className="actions"><button className="button" type="button" disabled={saving === 'identity'} onClick={() => saveSection('identity')}>{saving === 'identity' ? 'Saving…' : 'Save identity'}</button></div> : null}
        </div>
        </SectionCard>
      ) : null}
      {section === 'immigration' && worker.immigration ? (
        <SectionCard title={t('Immigration')}>
        <div className="grid">
          {['passportNo', 'passportExpiry', 'visaType', 'visaNo', 'visaExpiry', 'eidNo', 'eidExpiry', 'permitNo', 'permitExpiry', 'sponsor', 'medical', 'insuranceExpiry', 'iloe'].map((key) => (
            <Text key={key} label={labels[key] || key} type={key.toLowerCase().includes('expiry') || key === 'medical' ? 'date' : 'text'} value={worker.immigration[key]} disabled={!worker.can.immigration} onChange={(value) => setWorker({ ...worker, immigration: { ...worker.immigration, [key]: value } })} />
          ))}
          {worker.can.immigration ? <div className="actions"><button className="button" type="button" disabled={saving === 'immigration'} onClick={() => saveSection('immigration')}>{saving === 'immigration' ? 'Saving…' : 'Save immigration'}</button></div> : null}
        </div>
        </SectionCard>
      ) : null}
      {section === 'contract' && worker.contract ? (
        <SectionCard title={t('Employment contract')}>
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
          {worker.can.identity ? <div className="actions"><button className="button" type="button" disabled={saving === 'contract'} onClick={() => saveSection('contract')}>{saving === 'contract' ? 'Saving…' : 'Save contract'}</button></div> : null}
        </div>
        </SectionCard>
      ) : null}
      {section === 'pay' ? (
        <SectionCard title={t('Pay')} lede="Basic accrues on the ledger. Allowances are claim caps — they credit the account only after the worker claims and HR approves.">
        <div className="stack pay-profile-stack">
          {!worker.pay ? (
            <p className="empty-card">Pay details are hidden for your role on this profile.</p>
          ) : (
          <>
          <div className="pay-profile-block">
            <div className="pay-profile-block-head">
              <h3>{t('Basic & banking')}</h3>
              {String(worker.identity?.relationship || '') === 'supplied' ? (
                <p className="hint">Supplied worker — paid from roster shifts. Profile rate suggests shift amounts.</p>
              ) : (
                <p className="hint">Own employee — basic posts monthly; advances/loans recover on the payslip.</p>
              )}
            </div>
            {!worker.can.pay ? <p className="hint">Read-only — you can view pay but not edit it.</p> : null}
            <div className="grid pay-profile-grid">
              <Text label={labels.basic} value={worker.pay.basic ?? ''} disabled={!worker.can.pay} onChange={(value) => setWorker({ ...worker, pay: { ...worker.pay, basic: value } })} />
              <Field label="Pay basis">
                <select value={worker.pay.payBasis || 'monthly'} disabled={!worker.can.pay} onChange={(event) => setWorker({ ...worker, pay: { ...worker.pay, payBasis: event.target.value } })}>
                  <option value="monthly">{t('Per month')}</option>
                  <option value="daily">{t('Per day')}</option>
                  <option value="hourly">{t('Per hour')}</option>
                </select>
              </Field>
              <Text label={labels.paidLeavePerMonth} value={worker.pay.paidLeavePerMonth ?? ''} disabled={!worker.can.pay} onChange={(value) => setWorker({ ...worker, pay: { ...worker.pay, paidLeavePerMonth: value } })} />
              <label className="check pay-profile-check"><input type="checkbox" checked={Boolean(worker.pay.emirati)} disabled={!worker.can.pay} onChange={(event) => setWorker({ ...worker, pay: { ...worker.pay, emirati: event.target.checked } })} /> Emirati</label>
              <Text label={labels.iban} value={worker.pay.iban ?? ''} disabled={!worker.can.pay} onChange={(value) => setWorker({ ...worker, pay: { ...worker.pay, iban: value } })} />
              <Text label={labels.wpsId} value={worker.pay.wpsId ?? ''} disabled={!worker.can.pay} onChange={(value) => setWorker({ ...worker, pay: { ...worker.pay, wpsId: value } })} />
              <Field label={t('Gratuity basis')}>
                <select
                  value={worker.pay.gratuity || 'basic'}
                  disabled={!worker.can.pay}
                  onChange={(event) => setWorker({ ...worker, pay: { ...worker.pay, gratuity: event.target.value } })}
                >
                  <option value="basic">{t('Basic salary only')}</option>
                  <option value="gross">{t('Gross (basic + allowances)')}</option>
                </select>
              </Field>
            </div>
          </div>

          <div className="pay-profile-block">
            <div className="pay-profile-block-head">
              <h3>{t('Claimable allowances')}</h3>
              <p className="hint">Set the monthly cap and turn claim on. Amount reaches ledger/account only when the worker requests it and HR approves.</p>
            </div>
            <div className="pay-allowance-list">
              {[
                { amountKey: 'allowHousing', enabledKey: 'allowHousingEnabled', label: t('Housing') },
                { amountKey: 'allowTransport', enabledKey: 'allowTransportEnabled', label: t('Transport') },
                { amountKey: 'allowFood', enabledKey: 'allowFoodEnabled', label: t('Food') },
                { amountKey: 'allowOther', enabledKey: 'allowOtherEnabled', label: t('Other') },
              ].map((item) => (
                <div className="pay-allowance-row" key={item.amountKey}>
                  <label className="check pay-allowance-toggle">
                    <input
                      type="checkbox"
                      checked={Boolean(worker.pay[item.enabledKey])}
                      disabled={!worker.can.pay}
                      onChange={(event) => setWorker({
                        ...worker,
                        pay: { ...worker.pay, [item.enabledKey]: event.target.checked },
                      })}
                    />
                    <span>{t('Claimable')}</span>
                  </label>
                  <label className="pay-allowance-field">{t(item.label)} cap (AED)
                    <input
                      value={worker.pay[item.amountKey] ?? ''}
                      disabled={!worker.can.pay}
                      onChange={(event) => setWorker({
                        ...worker,
                        pay: { ...worker.pay, [item.amountKey]: event.target.value },
                      })}
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>

          <div className="pay-profile-block">
            <div className="pay-profile-block-head">
              <h3>Site rates (optional)</h3>
              <p className="hint">Override the profile rate when the worker is placed on a specific site.</p>
            </div>
            <SiteRatesEditor
              rates={Array.isArray(worker.pay.siteRates) ? worker.pay.siteRates : []}
              disabled={!worker.can.pay}
              onChange={(siteRates) => setWorker({ ...worker, pay: { ...worker.pay, siteRates } })}
            />
          </div>
          <div className="grid">
            {worker.pay.pendingBank ? (
              <div className="banner" style={{ gridColumn: '1 / -1' }}>
                Pending bank change: IBAN {worker.pay.pendingBank.iban || '—'} · WPS {worker.pay.pendingBank.wpsId || '—'}
                {worker.can.pay ? (
                  <div className="actions" style={{ marginTop: '0.5rem' }}>
                    <button
                      className="button"
                      type="button"
                      onClick={async () => {
                        setError('');
                        try {
                          setWorker(await api.confirmWorkerBank(worker.id));
                          setMessage('Bank details confirmed by second person.');
                        } catch (err) {
                          setError(err.message);
                        }
                      }}
                    >
                      Confirm bank (second person)
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
            {worker.can.pay ? <div className="actions"><button className="button" type="button" disabled={saving === 'pay'} onClick={() => saveSection('pay')}>{saving === 'pay' ? 'Saving…' : 'Save pay'}</button></div> : null}
          </div>
          </>
          )}
          {worker.can.pay ? (
            <div className="panel form-card pay-profile-slip">
              <div className="page-head">
                <div>
                  <h2>{t('Generate payslip')}</h2>
                  <p className="hint">Prefill from basic + approved allowance claims and locked hours, then preview or issue.</p>
                </div>
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={async () => {
                    setError('');
                    try {
                      const period = slipDraft?.period || monthNow();
                      setSlipDraft(await api.payslipPrefill({ workerId: worker.id, period }));
                      toast.success('Payslip prefilled.');
                    } catch (err) {
                      setError(err.message);
                      toast.error(err.message);
                    }
                  }}
                >
                  Prefill period
                </button>
              </div>
              {slipDraft ? (
                <form
                  className="grid"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    setError('');
                    setMessage('');
                    try {
                      const saved = await api.generatePayslip({ ...slipDraft, issue: true });
                      setMessage(`Payslip ${saved.period} issued. Net ${saved.net} AED.`);
                      toast.success(`Payslip ${saved.period} issued.`);
                      setPdfPreview({
                        title: `Payslip · ${saved.period}`,
                        src: api.payslipPdfUrl(saved.id),
                        downloadHref: api.payslipPdfUrl(saved.id, { download: true }),
                      });
                    } catch (err) {
                      setError(err.message);
                      toast.error(err.message);
                    }
                  }}
                >
                  <label>Period
                    <input
                      type="month"
                      required
                      value={slipDraft.period}
                      onChange={async (event) => {
                        const period = event.target.value;
                        try {
                          setSlipDraft(await api.payslipPrefill({ workerId: worker.id, period }));
                        } catch (err) {
                          setSlipDraft({ ...slipDraft, period });
                          setError(err.message);
                        }
                      }}
                    />
                  </label>
                  {[
                    ['basic', 'Basic'],
                    ['allowHousing', 'Housing'],
                    ['allowTransport', 'Transport'],
                    ['allowFood', 'Food'],
                    ['allowOther', 'Other allow.'],
                    ['overtimePay', 'Overtime'],
                    ['leavePay', 'Leave pay'],
                    ['advanceRecovery', 'Advance recovery'],
                    ['otherDeductions', 'Other deductions'],
                    ['unpaidDeduction', 'Unpaid deduction'],
                  ].map(([key, label]) => (
                    <label key={key}>{label}
                      <input
                        value={slipDraft[key] ?? ''}
                        onChange={(event) => setSlipDraft({ ...slipDraft, [key]: event.target.value })}
                      />
                    </label>
                  ))}
                  <div className="actions" style={{ gridColumn: '1 / -1' }}>
                    <button className="button" type="submit">{t('Save & issue')}</button>
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={async () => {
                        setError('');
                        try {
                          const saved = await api.generatePayslip({ ...slipDraft, issue: true });
                          setSlipDraft({ ...slipDraft, ...saved });
                          setPdfPreview({
                            title: `Payslip · ${saved.period}`,
                            src: api.payslipPdfUrl(saved.id),
                            downloadHref: api.payslipPdfUrl(saved.id, { download: true }),
                          });
                        } catch (err) {
                          setError(err.message);
                        }
                      }}
                    >
                      {t('Preview PDF')}
                    </button>
                    {slipDraft.id ? (
                      <a className="button button-quiet" href={api.payslipPdfUrl(slipDraft.id, { download: true })}>
                        {t('Download')}
                      </a>
                    ) : null}
                  </div>
                </form>
              ) : (
                <div className="actions">
                  <button
                    className="button"
                    type="button"
                    onClick={async () => {
                      setError('');
                      try {
                        setSlipDraft(await api.payslipPrefill({ workerId: worker.id, period: monthNow() }));
                        toast.success('Payslip draft ready — edit amounts, then Save & issue.');
                      } catch (err) {
                        setError(err.message);
                        toast.error(err.message);
                      }
                    }}
                  >
                    {t('Generate payslip')}
                  </button>
                </div>
              )}
            </div>
          ) : null}
          <PdfPreviewModal
            title={pdfPreview?.title}
            src={pdfPreview?.src}
            downloadHref={pdfPreview?.downloadHref}
            onClose={() => setPdfPreview(null)}
          />
        </div>
        </SectionCard>
      ) : null}
      {section === 'onboarding' ? (
        <SectionCard title={t('Onboarding checklist')} lede="Tick hire steps here on the worker profile. Incomplete docs warn on roster; they do not block assignment by themselves.">
          <OnboardingChecklist workerId={worker.id} compact />
        </SectionCard>
      ) : null}
      {section === 'shifts' ? (
        <SectionCard title={t('Shifts')} lede="Assigned shifts for this worker. Pending means the worker still needs to accept or reject.">
          <WorkerShiftsPanel workerId={worker.id} />
        </SectionCard>
      ) : null}
      {section === 'documents' ? (
        <SectionCard title={t('Documents')}>
        <div>
          <ul className="plain">
            {(worker.documents || []).map((doc) => (
              <li key={doc.id}>
                {doc.type} {doc.number} {doc.expiry}
                {doc.fileName ? (
                  <>
                    {' · '}
                    <a href={api.workerDocumentFileUrl(worker.id, doc.id)} target="_blank" rel="noreferrer">{t('Download')}</a>
                  </>
                ) : null}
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
              <label>File
                <input type="file" onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setDocumentDraft((current) => ({
                    ...current,
                    fileName: file.name,
                    fileData: String(reader.result || ''),
                  }));
                  reader.readAsDataURL(file);
                }} />
              </label>
              <div className="actions">
                <button className="button" type="submit">{documentDraft.docId ? 'Save document' : 'Add document'}</button>
                {documentDraft.docId ? <button className="button button-quiet" type="button" onClick={() => setDocumentDraft({ type: 'certificate', number: '', expiry: '' })}>{t('Cancel')}</button> : null}
              </div>
            </form>
          ) : null}
        </div>
        </SectionCard>
      ) : null}
      {section === 'placements' ? (
        <SectionCard title={t('Placements')} lede="Long-term company and site assignment. Day/time shifts live under Operations → Shifts / Board.">
        <div>
          <p className="hint"><Link to={`/hr/shifts?worker=${worker.id}`}>{t('Open shifts')}</Link> · <Link to="/hr/board">{t('Board')}</Link></p>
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
                    {row.status !== 'finished' ? <button type="button" className="button button-quiet" onClick={() => finishPlacement(row)}>{t('Mark finished')}</button> : null}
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
                {placement.id ? <button className="button button-quiet" type="button" onClick={() => setPlacement({ status: 'planned', client: '', site: '', start: '', end: '', clientId: '', siteId: '' })}>{t('Cancel')}</button> : null}
              </div>
            </form>
          ) : null}
        </div>
        </SectionCard>
      ) : null}
    </DetailShell>
  );
}
