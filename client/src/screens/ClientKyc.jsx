import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useT } from '../i18n';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

const REQUIRED = [
  { type: 'trade_licence', label: 'Trade licence' },
  { type: 'trn_certificate', label: 'TRN certificate' },
];

function blank(type) {
  return { type, number: '', expiry: '', fileName: '', fileData: '' };
}

export function ClientKyc() {
  const { t } = useT();
  const navigate = useNavigate();
  const [ready, setReady] = useState(null);
  const [docs, setDocs] = useState([]);
  const [drafts, setDrafts] = useState({
    trade_licence: blank('trade_licence'),
    trn_certificate: blank('trn_certificate'),
  });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const [hiring, profile] = await Promise.all([
      api.clientHiringReady(),
      api.clientProfile(),
    ]);
    setReady(hiring);
    setDocs(profile.documents || []);
    if (hiring.complianceStatus === 'verified') {
      navigate('/client', { replace: true });
    }
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  function hasType(type) {
    return (docs || []).some((d) => d.type === type);
  }

  function docNeedsReplace(type) {
    const today = new Date().toISOString().slice(0, 10);
    if (ready?.complianceStatus === 'expired') return true;
    return (docs || []).some((d) => d.type === type && d.expiry && String(d.expiry) < today);
  }

  async function onFile(type, file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDrafts((current) => ({
        ...current,
        [type]: {
          ...current[type],
          fileName: file.name,
          fileData: String(reader.result || ''),
        },
      }));
    };
    reader.readAsDataURL(file);
  }

  async function uploadOne(type) {
    const draft = drafts[type];
    if (!draft.fileData) throw new Error(t('Choose a file for each required document.'));
    await api.uploadClientProfileDocument({
      type,
      number: draft.number,
      expiry: draft.expiry,
      fileName: draft.fileName,
      fileData: draft.fileData,
    });
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      for (const row of REQUIRED) {
        if (!hasType(row.type) || docNeedsReplace(row.type)) await uploadOne(row.type);
      }
      const result = await api.submitClientKyc();
      setMessage(t('Documents submitted. EGBE will verify your company.'));
      setReady(result);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!ready && !error) return <PageSkeleton cards={2} />;

  const waiting = ready?.complianceStatus === 'under_review';

  return (
    <section className="page client-kyc-page">
      <div className="premium-panel client-kyc-card">
        <p className="eyebrow">{t('Company verification')}</p>
        <h1>{t('Upload company documents')}</h1>
        <p className="lede">
          {waiting
            ? t('Your documents are with EGBE for verification. You can use the portal once approved.')
            : t('Upload exactly these two documents to continue. Your profile will be sent to EGBE for verification.')}
        </p>

        <Notice error={error} />
        <Notice success={message} onShown={() => setMessage('')} />

        {waiting ? (
          <div className="recruit-status-panel">
            <div>
              <span className="hint">{t('Status')}</span>
              <strong className="recruit-status-value">{t('Under review')}</strong>
            </div>
          </div>
        ) : (
          <form onSubmit={submit}>
            <div className="client-kyc-docs">
              {REQUIRED.map((row) => (
                <div key={row.type} className="premium-panel client-kyc-doc">
                  <h3>{t(row.label)}</h3>
                  {hasType(row.type) && !docNeedsReplace(row.type) ? (
                    <p className="hint">{t('Already uploaded')}</p>
                  ) : (
                    <>
                      {docNeedsReplace(row.type) ? (
                        <p className="hint">{t('Replace the expired document to continue.')}</p>
                      ) : null}
                      <label>{t('Document number')}
                        <input
                          value={drafts[row.type].number}
                          onChange={(e) => setDrafts({
                            ...drafts,
                            [row.type]: { ...drafts[row.type], number: e.target.value },
                          })}
                        />
                      </label>
                      <label>{t('Expiry')}
                        <input
                          type="date"
                          required
                          min={new Date().toISOString().slice(0, 10)}
                          value={drafts[row.type].expiry}
                          onChange={(e) => setDrafts({
                            ...drafts,
                            [row.type]: { ...drafts[row.type], expiry: e.target.value },
                          })}
                        />
                      </label>
                      <label>{t('File')}
                        <input
                          type="file"
                          accept=".pdf,image/*"
                          required={!hasType(row.type) || docNeedsReplace(row.type)}
                          onChange={(e) => onFile(row.type, e.target.files?.[0])}
                        />
                      </label>
                      {drafts[row.type].fileName ? <p className="hint">{drafts[row.type].fileName}</p> : null}
                    </>
                  )}
                </div>
              ))}
            </div>
            <div className="client-kyc-actions">
              <button className="button" type="submit" disabled={busy}>
                {t('Submit for verification')}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
