import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

const NOC_PURPOSES = [
  'Education',
  'Visa',
  'Travel',
  'Bank',
  'Certification',
  'Part-time',
  'Training',
  'Other',
];

function statusText(status) {
  if (status === 'approved') return 'Ready';
  if (status === 'refused') return 'Refused';
  return 'Pending';
}

function certificateText(letter) {
  const cert = letter.certificate || {};
  const role = cert.trade ? ` as ${cert.trade}` : '';
  const doc = cert.documentNumber ? ` Document No. ${cert.documentNumber}.` : '';
  if (letter.type === 'salary') {
    return `This confirms that ${cert.name} works with EGBE Group${role}. Basic salary: AED ${cert.basic === '' ? 'not set' : cert.basic}.${doc}`;
  }
  if (letter.type === 'noc') {
    return `EGBE Group records no objection for ${cert.name}${role}.${doc}`;
  }
  if (letter.type === 'other') {
    return `General employment letter for ${cert.name}${role}.${doc}`;
  }
  const dates = cert.contractStart || cert.contractEnd
    ? ` Contract: ${cert.contractStart || '—'} to ${cert.contractEnd || '—'}.`
    : '';
  return `${cert.name} is employed with EGBE Group${role}.${dates}${doc}`;
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

function recomputeGross(fields) {
  const parts = [
    fields.basic_salary,
    fields.house_rent_allowance,
    fields.medical_allowance,
    fields.transport_allowance,
    fields.other_allowances,
  ].map((value) => Number(String(value || '').replace(/,/g, '')) || 0);
  const gross = parts.reduce((sum, value) => sum + value, 0);
  return gross > 0 ? gross.toFixed(2) : '';
}

export function LetterPage({ back }) {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const [letter, setLetter] = useState(null);
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdfPreview, setPdfPreview] = useState(null);
  const canManage = Boolean(user?.caps?.requestManage);

  useEffect(() => {
    api.letter(id).then((data) => {
      setLetter(data);
      setFields(data.prefill || data.fields || {});
    }).catch((err) => setError(err.message));
  }, [id]);

  useEffect(() => () => {
    if (pdfPreview?.revoke) URL.revokeObjectURL(pdfPreview.src);
  }, [pdfPreview]);

  if (error && !letter) return <p className="page banner banner-bad">{error}</p>;
  if (!letter) return <PageSkeleton />;

  const workerCanPreview = letter.status === 'approved' && letter.hasFile;
  const hrCanPreview = canManage && letter.hasFile;

  function setField(key, value) {
    setFields((current) => {
      const next = { ...current, [key]: value };
      if ([
        'basic_salary',
        'house_rent_allowance',
        'medical_allowance',
        'transport_allowance',
        'other_allowances',
      ].includes(key)) {
        next.gross_salary = recomputeGross(next);
        if (next.show_deductions) {
          const gross = Number(next.gross_salary) || 0;
          const deductions = Number(String(next.total_deductions || '').replace(/,/g, '')) || 0;
          next.net_salary = (gross - deductions).toFixed(2);
        } else {
          next.net_salary = next.gross_salary;
        }
      }
      if (key === 'total_deductions' || key === 'show_deductions') {
        const gross = Number(String(next.gross_salary || '').replace(/,/g, '')) || 0;
        const deductions = Number(String(next.total_deductions || '').replace(/,/g, '')) || 0;
        if (next.show_deductions) next.net_salary = (gross - deductions).toFixed(2);
        else next.net_salary = next.gross_salary;
      }
      return next;
    });
  }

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

  async function previewDraft() {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const src = await api.letterPreview(letter.id, fields);
      setPdfPreview({
        title: `${letter.typeLabel} preview`,
        src,
        revoke: true,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function previewStored() {
    setPdfPreview({
      title: letter.fileName || letter.typeLabel,
      src: api.letterFileUrl(letter.id),
      downloadHref: api.letterFileUrl(letter.id, { download: true }),
    });
  }

  async function generate(markReady = true) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const saved = await api.generateLetter(letter.id, { ...fields, markReady });
      setLetter(saved);
      setFields(saved.fields || fields);
      setMessage(markReady
        ? 'Branded PDF generated and marked ready — worker can preview and download.'
        : 'Branded PDF generated. Preview it, then mark ready when you are satisfied.');
      setPdfPreview({
        title: saved.fileName || letter.typeLabel,
        src: api.letterFileUrl(saved.id),
        downloadHref: api.letterFileUrl(saved.id, { download: true }),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to={back}>{t('Letters')}</Link></p>
      <h1>{letter.typeLabel}</h1>
      <p className="lede">
        {canManage ? <Link to={`/hr/workers/${letter.workerId}`}>{letter.workerName}</Link> : letter.workerName}
        {' · '}{statusText(letter.status)}
        {letter.documentNumber ? ` · ${letter.documentNumber}` : ''}
      </p>
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />
      {letter.note ? <p>{letter.note}</p> : null}
      {letter.reason ? <p className="banner banner-bad">{letter.reason}</p> : null}
      {letter.certificate ? <article className="certificate"><p>{certificateText(letter)}</p></article> : null}

      {workerCanPreview || hrCanPreview ? (
        <div className="actions" style={{ marginTop: '0.75rem' }}>
          <button className="button" type="button" onClick={previewStored}>{t('Preview PDF')}</button>
          <a className="button button-quiet" href={api.letterFileUrl(letter.id, { download: true })}>
            Download {letter.fileName || 'letter'}
          </a>
        </div>
      ) : null}
      {letter.status === 'pending' && !canManage ? <p>HR has not marked this letter ready yet.</p> : null}

      {canManage && letter.status !== 'refused' ? (
        <div className="panel form-card" style={{ marginTop: '1rem' }}>
          <h2>{t('Generate branded PDF')}</h2>
          <p className="hint">
            Prefill comes from the worker profile. Review the {letter.typeLabel.toLowerCase()} fields,
            preview the one-page PDF, then mark it ready for the worker portal.
          </p>

          <div className="grid">
            <label>Employee full name
              <input value={fields.employee_full_name || ''} onChange={(e) => setField('employee_full_name', e.target.value)} />
            </label>
            <label>Employee ID
              <input value={fields.employee_id || ''} onChange={(e) => setField('employee_id', e.target.value)} />
            </label>
            <label>Job title
              <input value={fields.job_title || ''} onChange={(e) => setField('job_title', e.target.value)} />
            </label>
            <label>Department
              <input value={fields.department || ''} onChange={(e) => setField('department', e.target.value)} />
            </label>
            <label>Joining date
              <input type="date" value={fields.joining_date || ''} onChange={(e) => setField('joining_date', e.target.value)} />
            </label>
            <label>Employment status
              <select value={fields.employment_status || ''} onChange={(e) => setField('employment_status', e.target.value)}>
                <option value="Currently employed">{t('Currently employed')}</option>
                <option value="Former employee">{t('Former employee')}</option>
              </select>
            </label>
            <label>Issue date
              <input type="date" value={fields.issue_date || ''} onChange={(e) => setField('issue_date', e.target.value)} />
            </label>
            <label>Document number
              <input value={fields.document_number || letter.documentNumber || ''} onChange={(e) => setField('document_number', e.target.value)} placeholder={t('Assigned on issue')} />
            </label>
            <label>Signatory name
              <input value={fields.authorized_person_name || ''} onChange={(e) => setField('authorized_person_name', e.target.value)} />
            </label>
            <label>Signatory title
              <input value={fields.authorized_person_designation || ''} onChange={(e) => setField('authorized_person_designation', e.target.value)} />
            </label>
          </div>

          {letter.type === 'experience' ? (
            <div className="grid" style={{ marginTop: '0.75rem' }}>
              <label>Last working date
                <input type="date" value={fields.last_working_date || ''} onChange={(e) => setField('last_working_date', e.target.value)} />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>Job responsibilities
                <textarea
                  rows={4}
                  value={fields.job_responsibilities || ''}
                  onChange={(e) => setField('job_responsibilities', e.target.value)}
                  placeholder={t('Principal duties during employment')}
                />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>Performance remark (optional)
                <textarea
                  rows={2}
                  value={fields.performance_remark || ''}
                  onChange={(e) => setField('performance_remark', e.target.value)}
                />
              </label>
            </div>
          ) : null}

          {letter.type === 'noc' ? (
            <div className="grid" style={{ marginTop: '0.75rem' }}>
              <label>NOC purpose
                <select value={fields.noc_purpose || ''} onChange={(e) => setField('noc_purpose', e.target.value)}>
                  <option value="">{t('Select purpose')}</option>
                  {NOC_PURPOSES.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label>Recipient organization
                <input value={fields.recipient_organization || ''} onChange={(e) => setField('recipient_organization', e.target.value)} />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>Request details
                <textarea
                  rows={3}
                  value={fields.request_details || ''}
                  onChange={(e) => setField('request_details', e.target.value)}
                />
              </label>
              <label>Validity period
                <input value={fields.validity_period || ''} onChange={(e) => setField('validity_period', e.target.value)} placeholder="e.g. 30 days from issue" />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>Conditions (optional)
                <textarea
                  rows={2}
                  value={fields.conditions || ''}
                  onChange={(e) => setField('conditions', e.target.value)}
                />
              </label>
            </div>
          ) : null}

          {letter.type === 'other' ? (
            <div className="grid" style={{ marginTop: '0.75rem' }}>
              <label>Letter subject
                <input
                  value={fields.letter_subject || ''}
                  onChange={(e) => setField('letter_subject', e.target.value)}
                  placeholder={t('e.g. Employment confirmation')}
                />
              </label>
              <label>Recipient organization
                <input value={fields.recipient_organization || ''} onChange={(e) => setField('recipient_organization', e.target.value)} />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>Letter body / details
                <textarea
                  rows={4}
                  value={fields.letter_body || fields.request_details || ''}
                  onChange={(e) => setField('letter_body', e.target.value)}
                  placeholder={t('Extra wording for this letter')}
                />
              </label>
            </div>
          ) : null}

          {letter.type === 'salary' ? (
            <div className="grid" style={{ marginTop: '0.75rem' }}>
              <label>Certificate purpose
                <input value={fields.certificate_purpose || ''} onChange={(e) => setField('certificate_purpose', e.target.value)} />
              </label>
              <label>Recipient organization
                <input value={fields.recipient_organization || ''} onChange={(e) => setField('recipient_organization', e.target.value)} />
              </label>
              <label>Salary effective date
                <input value={fields.salary_effective_date || ''} onChange={(e) => setField('salary_effective_date', e.target.value)} placeholder={t('YYYY-MM')} />
              </label>
              <label>Currency
                <input value={fields.currency || 'AED'} onChange={(e) => setField('currency', e.target.value)} />
              </label>
              <label>Basic salary
                <input value={fields.basic_salary || ''} onChange={(e) => setField('basic_salary', e.target.value)} />
              </label>
              <label>House rent allowance
                <input value={fields.house_rent_allowance || ''} onChange={(e) => setField('house_rent_allowance', e.target.value)} />
              </label>
              <label>Medical allowance
                <input value={fields.medical_allowance || ''} onChange={(e) => setField('medical_allowance', e.target.value)} />
              </label>
              <label>Transport allowance
                <input value={fields.transport_allowance || ''} onChange={(e) => setField('transport_allowance', e.target.value)} />
              </label>
              <label>Other allowances
                <input value={fields.other_allowances || ''} onChange={(e) => setField('other_allowances', e.target.value)} />
              </label>
              <label>Gross monthly salary
                <input value={fields.gross_salary || ''} onChange={(e) => setField('gross_salary', e.target.value)} />
              </label>
              <label>Salary in words
                <input value={fields.salary_in_words || ''} onChange={(e) => setField('salary_in_words', e.target.value)} placeholder={t('Auto-filled from gross if left blank')} />
              </label>
              <label>Show deductions
                <select
                  value={fields.show_deductions ? 'yes' : 'no'}
                  onChange={(e) => setField('show_deductions', e.target.value === 'yes')}
                >
                  <option value="no">{t('No')}</option>
                  <option value="yes">{t('Yes')}</option>
                </select>
              </label>
              {fields.show_deductions ? (
                <>
                  <label>Total deductions
                    <input value={fields.total_deductions || ''} onChange={(e) => setField('total_deductions', e.target.value)} />
                  </label>
                  <label>Net monthly salary
                    <input value={fields.net_salary || ''} onChange={(e) => setField('net_salary', e.target.value)} />
                  </label>
                </>
              ) : null}
            </div>
          ) : null}

          <div className="form-actions">
            <button className="button button-quiet" type="button" disabled={busy} onClick={previewDraft}>
              {busy ? 'Working…' : 'Preview'}
            </button>
            <button className="button" type="button" disabled={busy} onClick={() => generate(true)}>
              {busy ? 'Generating…' : 'Generate & mark ready'}
            </button>
            <button className="button button-quiet" type="button" disabled={busy} onClick={() => generate(false)}>
              Generate PDF only
            </button>
          </div>
          {letter.hasFile ? <p className="hint">Current file: {letter.fileName}</p> : null}
        </div>
      ) : null}

      {canManage && letter.status !== 'refused' ? (
        <div className="panel form-card" style={{ marginTop: '1rem' }}>
          <h2>{t('Or upload manually')}</h2>
          <p className="hint">Optional override — PDF or image. Also stored on the worker Documents tab.</p>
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
        </div>
      ) : null}

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </section>
  );
}
