import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListTabs } from '../components/ListShell';
import { IconButton } from '../icons';
import { Notice, useToast } from '../toast';

function statusText(status) {
  if (status === 'approved') return 'Ready';
  if (status === 'refused') return 'Refused';
  return 'Waiting';
}

const filters = [
  { id: 'pending', label: 'Waiting' },
  { id: 'decided', label: 'Decided' },
  { id: 'all', label: 'All' },
];

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

export function Letters() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [reasons, setReasons] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.letters().then((data) => setRows(data.letters)).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.requestManage) load();
  }, [user.caps.requestManage]);

  if (!user.caps.requestManage) return <p className="page">You do not have access to this screen.</p>;

  const visible = rows.filter((row) => {
    if (filter === 'pending') return row.status === 'pending';
    if (filter === 'decided') return row.status !== 'pending';
    return true;
  });

  async function remove(row) {
    if (!window.confirm(`Delete this ${row.typeLabel} for ${row.workerName}?`)) return;
    setError('');
    try {
      await api.deleteLetter(row.id);
      setMessage('Letter request deleted.');
      toast.success('Letter request deleted.');
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function upload(row, file) {
    if (!file) return;
    setError('');
    setMessage('');
    try {
      const fileData = await readFile(file);
      await api.uploadLetterFile(row.id, { fileName: file.name, fileData });
      const note = `Uploaded ${file.name}. It also appears on the worker’s Documents.`;
      setMessage(note);
      toast.success(note);
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function decide(row, status) {
    setError('');
    setMessage('');
    try {
      await api.decideLetter(row.id, { status, reason: reasons[row.id] || '' });
      const note = status === 'approved' ? 'Marked ready. The worker can download the letter.' : 'Refused. The worker can read the reason.';
      setMessage(note);
      toast.success(note);
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('Workers')}</p>
      <h1>{t('letters.title')}</h1>
      <p className="lede">Workers ask for a salary certificate, NOC, experience, or other letter. Generate or upload the finished document, then mark it ready — the file is saved on the worker profile too.</p>
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />
      <ListTabs
        tabs={filters.map((item) => ({
          value: item.id,
          label: item.label,
          count: item.id === 'pending'
            ? rows.filter((row) => row.status === 'pending').length
            : item.id === 'decided'
              ? rows.filter((row) => row.status !== 'pending').length
              : rows.length,
        }))}
        value={filter}
        onChange={setFilter}
      />
      {visible.length === 0 ? (
        <p className="empty-card">{filter === 'pending' ? 'No letters are waiting. Workers request them from their own Letters page.' : 'Nothing in this view.'}</p>
      ) : (
        <div className="queue">
          {visible.map((row) => (
            <article className="queue-card" key={row.id}>
              <div className="queue-head">
                <div>
                  <Link to={`/hr/letters/${row.id}`}><strong>{row.typeLabel}</strong></Link>
                  {' · '}
                  <Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link>
                  {' '}
                  <span className={row.status === 'pending' ? 'pill pill-wait' : row.status === 'refused' ? 'pill pill-bad' : 'pill'}>{statusText(row.status)}</span>
                </div>
                <IconButton name="trash" tone="danger" label={`Delete ${row.typeLabel} for ${row.workerName}`} onClick={() => remove(row)} />
              </div>
              {row.note ? <p>{row.note}</p> : null}
              {row.reason ? <p>{row.reason}</p> : null}
              {row.hasFile ? (
                <p className="hint">
                  File: {row.fileName || 'Uploaded'}
                  {' · '}
                  <a href={api.letterFileUrl(row.id, { download: true })}>{t('Download')}</a>
                  {' · '}
                  <Link to={`/hr/letters/${row.id}`}>{t('Open / preview')}</Link>
                  {' · '}
                  <Link to={`/hr/workers/${row.workerId}`}>{t('Open worker profile')}</Link>
                </p>
              ) : (
                <p className="hint">No file uploaded yet.</p>
              )}
              {row.status === 'pending' || row.status === 'approved' ? (
                <div className="actions">
                  <label>Upload letter file
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        upload(row, file);
                      }}
                    />
                  </label>
                </div>
              ) : null}
              {row.status === 'pending' ? (
                <div className="actions">
                  <label>Reason if refused
                    <input value={reasons[row.id] || ''} onChange={(event) => setReasons((current) => ({ ...current, [row.id]: event.target.value }))} />
                  </label>
                  <button className="button" type="button" onClick={() => decide(row, 'approved')} disabled={!row.hasFile}>{t('Mark ready')}</button>
                  <button className="button button-quiet" type="button" onClick={() => decide(row, 'refused')}>{t('Refuse')}</button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
