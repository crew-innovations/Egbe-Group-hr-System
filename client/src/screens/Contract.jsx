import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

const types = [
  { value: 'hourly', label: 'Hourly manpower' },
  { value: 'fixed_monthly', label: 'Fixed monthly' },
  { value: 'project', label: 'Project' },
  { value: 'recruitment', label: 'Recruitment fee' },
  { value: 'pro_fee', label: 'PRO fee' },
];

const blankRate = {
  trade: 'Cleaner', effectiveFrom: '', effectiveTo: '',
  billNormal: '', billOt: '', billNight: '', billHoliday: '',
  payNormal: '', payOt: '', payNight: '', payHoliday: '',
};

export function Contract() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [contract, setContract] = useState(null);
  const [rate, setRate] = useState(blankRate);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.contract(id).then(setContract).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !contract) return <p className="page banner banner-bad">{error}</p>;
  if (!contract) return <p className="page">Opening the contract…</p>;

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = await api.updateContract(contract.id, contract);
      setContract({ ...saved, rates: contract.rates });
      setMessage('Contract saved.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function addRate(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createRate(contract.id, rate);
      setRate(blankRate);
      setMessage('Rate card added. Older cards stay as they were.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/contracts">Contracts</Link> · <Link to={`/hr/clients/${contract.clientId}`}>{contract.clientName}</Link></p>
      <h1>Contract</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <form className="panel" onSubmit={save}>
        <div className="grid">
          <label>Type
            <select disabled={!user.caps.contractWrite} value={contract.type} onChange={(e) => setContract({ ...contract, type: e.target.value })}>
              {types.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </label>
          <label>Start<input type="date" disabled={!user.caps.contractWrite} value={contract.startDate} onChange={(e) => setContract({ ...contract, startDate: e.target.value })} /></label>
          <label>End<input type="date" disabled={!user.caps.contractWrite} value={contract.endDate} onChange={(e) => setContract({ ...contract, endDate: e.target.value })} /></label>
          <label className="check"><input type="checkbox" disabled={!user.caps.contractWrite} checked={contract.timesheetApproval} onChange={(e) => setContract({ ...contract, timesheetApproval: e.target.checked })} /> Client must approve timesheets</label>
        </div>
        {user.caps.contractWrite ? (
          <div className="actions">
            <button className="button" type="submit">Save</button>
            <IconButton name="trash" tone="danger" label="Delete contract" onClick={async () => {
              if (!window.confirm('Delete this contract and its rate cards?')) return;
              try {
                await api.deleteContract(contract.id);
                navigate('/hr/contracts');
              } catch (err) {
                setError(err.message);
              }
            }} />
          </div>
        ) : null}
      </form>

      <h2>Rate cards</h2>
      <div className="queue">
        {(contract.rates || []).map((row) => (
          <article className="queue-card" key={row.id}>
            <div className="queue-head">
              <div>
                <strong>{row.trade}</strong>
                <p>From {row.effectiveFrom}{row.effectiveTo ? ` to ${row.effectiveTo}` : ''}</p>
                <p>Bill {row.billNormal || '—'} / OT {row.billOt || '—'} · Pay {row.payNormal || '—'} / OT {row.payOt || '—'}</p>
              </div>
              {user.caps.contractWrite ? (
                <IconButton name="trash" tone="danger" label="Delete rate card" onClick={async () => {
                  if (!window.confirm('Delete this rate card?')) return;
                  try {
                    await api.deleteRate(contract.id, row.id);
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }} />
              ) : null}
            </div>
          </article>
        ))}
      </div>
      {!contract.rates?.length ? <p className="empty-card">No rate cards yet.</p> : null}

      {user.caps.contractWrite ? (
        <form className="panel" onSubmit={addRate}>
          <h2>Add rate card</h2>
          <p className="lede">Do not edit an old card to change a price. Add a new one with a new effective-from date.</p>
          <div className="grid">
            <label>Trade<input required value={rate.trade} onChange={(e) => setRate({ ...rate, trade: e.target.value })} /></label>
            <label>Effective from<input type="date" required value={rate.effectiveFrom} onChange={(e) => setRate({ ...rate, effectiveFrom: e.target.value })} /></label>
            <label>Effective to<input type="date" value={rate.effectiveTo} onChange={(e) => setRate({ ...rate, effectiveTo: e.target.value })} /></label>
            <label>Bill normal<input value={rate.billNormal} onChange={(e) => setRate({ ...rate, billNormal: e.target.value })} /></label>
            <label>Bill OT<input value={rate.billOt} onChange={(e) => setRate({ ...rate, billOt: e.target.value })} /></label>
            <label>Bill night<input value={rate.billNight} onChange={(e) => setRate({ ...rate, billNight: e.target.value })} /></label>
            <label>Bill holiday<input value={rate.billHoliday} onChange={(e) => setRate({ ...rate, billHoliday: e.target.value })} /></label>
            <label>Pay normal<input value={rate.payNormal} onChange={(e) => setRate({ ...rate, payNormal: e.target.value })} /></label>
            <label>Pay OT<input value={rate.payOt} onChange={(e) => setRate({ ...rate, payOt: e.target.value })} /></label>
            <label>Pay night<input value={rate.payNight} onChange={(e) => setRate({ ...rate, payNight: e.target.value })} /></label>
            <label>Pay holiday<input value={rate.payHoliday} onChange={(e) => setRate({ ...rate, payHoliday: e.target.value })} /></label>
          </div>
          <div className="actions"><button className="button" type="submit">Add rate card</button></div>
        </form>
      ) : null}
    </section>
  );
}
