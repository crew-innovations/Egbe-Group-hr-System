import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';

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

export function LetterPage({ back }) {
  const { id } = useParams();
  const [letter, setLetter] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.letter(id).then(setLetter).catch((err) => setError(err.message));
  }, [id]);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!letter) return <p className="page">Opening the letter…</p>;

  return (
    <section className="page">
      <p className="eyebrow"><Link to={back}>Letters</Link></p>
      <h1>{letter.typeLabel}</h1>
      <p className="lede">{letter.workerName} · {statusText(letter.status)}</p>
      {letter.note ? <p>{letter.note}</p> : null}
      {letter.reason ? <p className="banner banner-bad">{letter.reason}</p> : null}
      {letter.certificate ? <article className="certificate"><p>{certificateText(letter)}</p></article> : null}
      {letter.status === 'pending' ? <p>HR has not marked this letter ready yet.</p> : null}
    </section>
  );
}
