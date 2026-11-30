import { useEffect, useState } from 'react';
import { api } from '../api';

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

export function MeDocuments() {
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.myDocuments().then((data) => setDocuments(data.documents)).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!documents) return <p className="page">Opening your documents…</p>;

  return (
    <section className="page">
      <p className="eyebrow">Vault</p>
      <h1>Documents</h1>
      <p className="lede">Dates within 90, 60, 30, or 7 days are marked here.</p>
      <ul className="plain">
        {documents.map((doc, index) => (
          <li key={`${doc.label}-${index}`}>
            <strong>{doc.label}</strong>
            <div>{doc.number || 'No number'} · {doc.date || 'No expiry'}</div>
            {doc.band ? <span className={bandClass(doc.band)}>{bandText(doc.band)}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
