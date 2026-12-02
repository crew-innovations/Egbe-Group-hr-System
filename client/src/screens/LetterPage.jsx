import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { PageSkeleton } from './Skeleton';

function statusText(status) {
  if (status === 'approved') return 'Ready';
  if (status === 'refused') return 'Refused';
  return 'Pending';
}

function certificateText(letter) {
  const { name, trade, basic, contractStart, contractEnd } = letter.certificate;
  const role = trade ? ` as ${trade}` : '';
  if (letter.type === 'salary') {
    return `This confirms that ${name} works with EGBE Group${role}. Basic salary: AED ${basic === '' ? 'not set' : basic}.`;
  }
  if (letter.type === 'noc') {
    return `EGBE Group records no objection for ${name}${role}.`;
  }
  const dates = contractStart || contractEnd ? ` Contract: ${contractStart || '—'} to ${contractEnd || '—'}.` : '';
  return `${name} is employed with EGBE Group${role}.${dates}`;
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

export function LetterPage({ back }) {
  const { id } = useParams();
  const { user } = useAuth();
  const [letter, setLetter] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const canManage = Boolean(user?.caps?.requestManage);

  useEffect(() => {
    api.letter(id).then(setLetter).catch((err) => setError(err.message));
  }, [id]);

  if (error && !letter) return <p className="page banner banner-bad">{error}</p>;
  if (!letter) return <PageSkeleton />;

  const workerCanDownload = letter.status === 'approved' && letter.hasFile;
  const hrCanDownload = canManage && letter.hasFile;

  async function upload(file) {
    if (!file) return;
    setError('');
    setMessage('');
    try {
      const fileData = await readFile(file);
      setLetter(await api.uploadLetterFile(letter.id, { fileName: file.name, fileData }));
      setMessage(`Uploaded ${file.name}. Saved on the worker profile Documents too.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to={back}>Letters</Link></p>
      <h1>{letter.typeLabel}</h1>
      <p className="lede">
        {canManage ? <Link to={`/hr/workers/${letter.workerId}`}>{letter.workerName}</Link> : letter.workerName}
        {' · '}{statusText(letter.status)}
      </p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {letter.note ? <p>{letter.note}</p> : null}
      {letter.reason ? <p className="banner banner-bad">{letter.reason}</p> : null}
      {letter.certificate ? <article className="certificate"><p>{certificateText(letter)}</p></article> : null}
      {workerCanDownload || hrCanDownload ? (
        <p>
          <a className="button" href={api.letterFileUrl(letter.id)} target="_blank" rel="noreferrer">
            Download {letter.fileName || 'letter'}
          </a>
        </p>
      ) : null}
      {letter.status === 'pending' && !canManage ? <p>HR has not marked this letter ready yet.</p> : null}
      {canManage && letter.status !== 'refused' ? (
        <div className="panel form-card">
          <h2>Upload document</h2>
          <p className="hint">PDF or image of the issued letter. It is stored on this request and on the worker’s Documents tab.</p>
          <label>File
            <input
              type="file"
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                upload(file);
              }}
            />
          </label>
          {letter.hasFile ? <p className="hint">Current file: {letter.fileName}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
