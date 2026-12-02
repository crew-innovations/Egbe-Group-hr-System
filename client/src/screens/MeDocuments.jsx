import { useEffect, useState } from 'react';
import { api } from '../api';
import { IconButton } from '../icons';
import { PageSkeleton } from './Skeleton';

function bandClass(band) {
  if (band === 'expired' || band === '7') return 'pill pill-bad';
  if (band === '30' || band === '60') return 'pill pill-warn';
  if (band === '90') return 'pill';
  return '';
}

function bandText(band) {
  if (band === 'expired') return 'Expired';
  if (band) return `Within ${band} days`;
  return '';
}

const emptyDraft = { type: '', number: '', expiry: '', fileName: '', fileData: '' };

export function MeDocuments() {
  const [documents, setDocuments] = useState(null);
  const [files, setFiles] = useState([]);
  const [draft, setDraft] = useState(emptyDraft);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function apply(data) {
    setDocuments(data.documents);
    setFiles(data.files || []);
  }

  function load() {
    api.myDocuments().then(apply).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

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
      setMessage(draft.docId ? 'Document updated.' : 'Document uploaded.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Vault</p>
      <h1>Documents</h1>
      <p className="lede">Upload and update your own files. Expiry dates within 90 days are flagged below.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <div className="panel form-card">
        <h2>{draft.docId ? 'Edit document' : 'Upload document'}</h2>
        <form className="grid" onSubmit={save}>
          <label>Type
            <input required value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })} placeholder="Passport, visa, certificate…" />
          </label>
          <label>Number
            <input value={draft.number} onChange={(e) => setDraft({ ...draft, number: e.target.value })} />
          </label>
          <label>Expiry
            <input type="date" value={draft.expiry} onChange={(e) => setDraft({ ...draft, expiry: e.target.value })} />
          </label>
          <label>File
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
          <div className="actions">
            <button className="button" type="submit">{draft.docId ? 'Save changes' : 'Upload'}</button>
            {draft.docId ? <button className="button button-quiet" type="button" onClick={() => setDraft(emptyDraft)}>Cancel</button> : null}
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>Your files</h2>
        {files.length === 0 ? <p className="empty-card">No uploaded files yet.</p> : (
          <ul className="plain">
            {files.map((file) => (
              <li key={file.id}>
                <strong>{file.type || 'Document'}</strong>
                {' · '}{file.number || 'No number'} · {file.expiry || 'No expiry'}
                {file.hasFile ? (
                  <>
                    {' · '}
                    <a href={`/api/me/documents/${file.id}/file`} target="_blank" rel="noreferrer">Download</a>
                  </>
                ) : null}
                <div className="row-actions">
                  <IconButton
                    name="edit"
                    label={`Edit ${file.type}`}
                    onClick={() => setDraft({
                      docId: file.id,
                      type: file.type || '',
                      number: file.number || '',
                      expiry: file.expiry || '',
                      fileName: '',
                      fileData: '',
                    })}
                  />
                  <IconButton
                    name="trash"
                    tone="danger"
                    label={`Delete ${file.type}`}
                    onClick={async () => {
                      if (!window.confirm('Delete this document?')) return;
                      setError('');
                      try {
                        apply(await api.deleteMyDocument(file.id));
                        setMessage('Document deleted.');
                        if (draft.docId === file.id) setDraft(emptyDraft);
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="panel">
        <h2>Profile dates</h2>
        <ul className="plain">
          {documents.map((doc, index) => (
            <li key={`${doc.label}-${index}`}>
              <strong>{doc.label}</strong>
              <div>{doc.number || 'No number'} · {doc.date || 'No expiry'}</div>
              {doc.band ? <span className={bandClass(doc.band)}>{bandText(doc.band)}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
