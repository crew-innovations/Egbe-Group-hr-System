import { useEffect, useMemo, useState } from 'react';
import { useT } from '../i18n';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { IconButton } from '../icons';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

function bandClass(band) {
  if (band === 'expired' || band === '7') return 'pill pill-bad';
  if (band === '30' || band === '60') return 'pill pill-warn';
  if (band === '90') return 'pill';
  return '';
}

function bandText(t, band) {
  if (band === 'expired') return t('Expired');
  if (band) return `${t('Within')} ${band} ${t('days')}`;
  return '';
}

const emptyDraft = { type: '', number: '', expiry: '', fileName: '', fileData: '' };

export function MeDocuments() {
  const { t } = useT();
  const [documents, setDocuments] = useState(null);
  const [files, setFiles] = useState([]);
  const [draft, setDraft] = useState(emptyDraft);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('list');

  function apply(data) {
    setDocuments(data.documents);
    setFiles(data.files || []);
  }

  function load() {
    api.myDocuments().then(apply).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  const flagged = useMemo(
    () => (documents || []).filter((doc) => doc.band === 'expired' || doc.band === '7' || doc.band === '30').length,
    [documents],
  );

  if (error && !documents) return <p className="page banner banner-bad">{error}</p>;
  if (!documents) return <PageSkeleton />;

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const result = await api.saveMyDocument(draft);
      apply(result);
      setDraft(emptyDraft);
      setMessage(draft.docId ? t('Document updated.') : t('Document uploaded.'));
      setTab('list');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('Vault')}
      title={t('Documents')}
      lede={t('Upload and update your files. Expiry within 90 days is flagged.')}
      primary={<button className="button" type="button" onClick={() => { setDraft(emptyDraft); setTab('upload'); }}>{t('Upload')}</button>}
      stats={[
        { key: 'all', label: t('Documents'), value: documents.length, tone: 'green', icon: 'D' },
        { key: 'flag', label: t('Expiring soon'), value: flagged, tone: 'gold', icon: '!' },
        { key: 'files', label: t('Files'), value: files.length, tone: 'green', icon: 'F' },
      ]}
      tabs={[
        { value: 'list', label: t('All'), count: documents.length },
        { value: 'upload', label: draft.docId ? t('Edit') : t('Upload') },
      ]}
      tab={tab}
      onTab={setTab}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {tab === 'upload' ? (
        <SectionCard title={draft.docId ? t('Edit document') : t('Upload document')}>
          <form className="grid" onSubmit={save}>
            <label>{t('Type')}
              <input required value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })} placeholder={t('Passport, visa, certificate…')} />
            </label>
            <label>{t('Number')}
              <input value={draft.number} onChange={(e) => setDraft({ ...draft, number: e.target.value })} />
            </label>
            <label>{t('Expiry')}
              <input type="date" value={draft.expiry} onChange={(e) => setDraft({ ...draft, expiry: e.target.value })} />
            </label>
            <label>{t('File')}
              <input
                type="file"
                accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setDraft((current) => ({
                    ...current,
                    fileName: file.name,
                    fileData: String(reader.result || ''),
                  }));
                  reader.readAsDataURL(file);
                }}
              />
            </label>
            <div className="form-actions">
              <button className="button" type="submit">{draft.docId ? t('Save') : t('Upload')}</button>
              <button className="button button-quiet" type="button" onClick={() => { setDraft(emptyDraft); setTab('list'); }}>{t('Cancel')}</button>
            </div>
          </form>
        </SectionCard>
      ) : (
        <SectionCard title={t('Your documents')}>
          {documents.length === 0 ? <div className="empty-card">{t('No documents yet.')}</div> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>{t('Type')}</th><th>{t('Number')}</th><th>{t('Expiry')}</th><th>{t('Flag')}</th><th></th></tr>
                </thead>
                <tbody>
                  {documents.map((doc) => (
                    <tr key={doc.id}>
                      <td><strong>{doc.type || doc.label}</strong></td>
                      <td>{doc.number || '—'}</td>
                      <td>{doc.expiry || doc.date || '—'}</td>
                      <td>{doc.band ? <span className={bandClass(doc.band)}>{bandText(t, doc.band)}</span> : '—'}</td>
                      <td>
                        <div className="row-actions">
                          <IconButton name="edit" label={`${t('Edit')} ${doc.type}`} onClick={() => {
                            setDraft({
                              docId: doc.id,
                              type: doc.type,
                              number: doc.number || '',
                              expiry: doc.expiry || '',
                              fileName: '',
                              fileData: '',
                            });
                            setTab('upload');
                          }} />
                          <IconButton name="trash" tone="danger" label={`${t('Delete')} ${doc.type}`} onClick={async () => {
                            if (!window.confirm(t('Delete this document?'))) return;
                            try {
                              apply(await api.deleteMyDocument(doc.id));
                              setMessage(t('Document deleted.'));
                            } catch (err) {
                              setError(err.message);
                            }
                          }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </ListShell>
  );
}
