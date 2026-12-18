import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { PdfPreviewModal } from './PdfPreviewModal';
import { Notice } from '../toast';

export function RecruitmentFinance() {
  const { user } = useAuth();
  const { t } = useT();
  const [tab, setTab] = useState('agreements');
  // Opened from a request's Agreement step: client and request come pre-selected.
  const [params, setParams] = useSearchParams();
  const linkedClientId = params.get('clientId') || '';
  const linkedRequestId = params.get('requestId') || '';
  const fromRequest = Boolean(linkedClientId && linkedRequestId);
  const [agreements, setAgreements] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [clients, setClients] = useState([]);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [form, setForm] = useState({
    clientId: linkedClientId,
    recruitmentRequestId: linkedRequestId,
    feeMethod: 'fixed',
    feeValue: '',
    currency: 'AED',
    feeTrigger: 'selection',
    advanceEnabled: false,
    advancePercentage: '50',
    refundPolicy: 'refund_if_no_selection',
    termsText: 'Candidates introduced by the agency are protected. Fees follow the agreed trigger. Where a refundable advance applies, if the interview process ends with no candidate selected, the advance is returned.',
  });
  const [payForm, setPayForm] = useState({ invoiceId: '', amount: '', paymentMethod: 'bank', transactionReference: '' });
  // When set, the agreement form edits this (not yet accepted) agreement instead of creating one.
  const [editingAgreement, setEditingAgreement] = useState(null);

  function startAgreementEdit(row) {
    setEditingAgreement(row);
    setForm({
      clientId: String(row.clientId || ''),
      recruitmentRequestId: row.recruitmentRequestId ? String(row.recruitmentRequestId) : '',
      feeMethod: row.feeMethod || 'fixed',
      feeValue: String(row.feeValue ?? ''),
      currency: row.currency || 'AED',
      feeTrigger: row.feeTrigger || 'selection',
      advanceEnabled: Boolean(row.advanceEnabled),
      advancePercentage: String(row.advancePercentage || '50'),
      refundPolicy: row.refundPolicy || 'refund_if_no_selection',
      termsText: row.termsText || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelAgreementEdit() {
    setEditingAgreement(null);
    setForm((current) => ({
      ...current,
      clientId: fromRequest ? linkedClientId : '',
      recruitmentRequestId: fromRequest ? linkedRequestId : '',
      feeValue: '',
    }));
  }

  async function removeAgreement(row) {
    if (!window.confirm(`Delete agreement ${row.agreementReference} for ${row.clientName}? Any unpaid invoice raised from it will be cancelled. This cannot be undone.`)) return;
    try {
      await api.deleteRecruitmentAgreement(row.id);
      if (editingAgreement?.id === row.id) cancelAgreementEdit();
      setMessage(`Agreement ${row.agreementReference} deleted.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeRecruitmentInvoice(row) {
    if (!window.confirm(`Delete invoice ${row.invoiceReference} for ${row.clientName}? This cannot be undone.`)) return;
    try {
      await api.deleteRecruitmentInvoice(row.id);
      setMessage(`Invoice ${row.invoiceReference} deleted.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function load() {
    Promise.all([
      api.recruitmentAgreements(),
      api.recruitmentInvoices(),
      api.recruitmentRefunds(),
    ]).then(([a, i, r]) => {
      setAgreements(a.agreements || []);
      setInvoices(i.invoices || []);
      setRefunds(r.refunds || []);
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.recruitmentRead && !user.caps.recruitmentFinance) return;
    load();
    if (user.caps.clientRead) {
      api.clients().then((data) => setClients(data.clients || [])).catch(() => {});
      api.recruitmentRequests({}).then((data) => setRequests(data.requests || [])).catch(() => {});
    }
  }, [user]);

  if (!user.caps.recruitmentRead && !user.caps.recruitmentFinance) {
    return <p className="page">{t('You do not have access to this screen.')}</p>;
  }

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Fees & agreements')}
      lede={t('Fee terms, advance invoices, payments, and refundable advances.')}
      tabs={[
        { value: 'agreements', label: t('Agreements') },
        { value: 'invoices', label: t('Invoices') },
        { value: 'refunds', label: t('Refunds') },
      ]}
      tab={tab}
      onTab={setTab}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      {tab === 'agreements' ? (
        <>
          {user.caps.recruitmentFinance ? (
            <SectionCard title={editingAgreement ? `${t('Edit agreement')} · ${editingAgreement.agreementReference}` : t('New agreement')}>
              {editingAgreement ? (
                <p className="hint">{t('Only agreements the client has not accepted yet can be edited. The client will see the updated terms.')}</p>
              ) : null}
              {fromRequest && !editingAgreement ? (
                <div className="linked-record">
                  <div>
                    <span className="hint">{t('For request')}</span>
                    <strong>{params.get('ref') || `#${linkedRequestId}`}</strong>
                    <span>{params.get('client') || (clients.find((c) => String(c.id) === linkedClientId)?.legalName) || ''}</span>
                  </div>
                  <div className="actions">
                    <Link className="button button-quiet" to={`/hr/recruitment/requests/${linkedRequestId}?step=agreement`}>{t('Back to request')}</Link>
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={() => {
                        setParams({}, { replace: true });
                        setForm((current) => ({ ...current, clientId: '', recruitmentRequestId: '' }));
                      }}
                    >
                      {t('Choose another')}
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="form-grid">
                {fromRequest ? null : (<>
                <label>{t('Client')}
                  <select required value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
                    <option value="">{t('Select…')}</option>
                    {(Array.isArray(clients) ? clients : []).map((c) => (
                      <option key={c.id} value={c.id}>{c.legalName || c.name}</option>
                    ))}
                  </select>
                </label>
                <label>{t('Request (optional)')}
                  <select value={form.recruitmentRequestId} onChange={(e) => setForm({ ...form, recruitmentRequestId: e.target.value })}>
                    <option value="">{t('Client-wide')}</option>
                    {requests.filter((r) => String(r.clientId) === String(form.clientId)).map((r) => (
                      <option key={r.id} value={r.id}>{r.requestReference} — {r.title}</option>
                    ))}
                  </select>
                </label>
                </>)}
                <label>{t('Fee method')}
                  <select value={form.feeMethod} onChange={(e) => setForm({ ...form, feeMethod: e.target.value })}>
                    <option value="fixed">Fixed</option>
                    <option value="percent_salary">% of salary</option>
                    <option value="custom">Custom</option>
                  </select>
                </label>
                <label>{t('Fee value')}<input value={form.feeValue} onChange={(e) => setForm({ ...form, feeValue: e.target.value })} /></label>
                <label>{t('Currency')}<input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} /></label>
                <label>{t('Fee trigger')}
                  <select value={form.feeTrigger} onChange={(e) => setForm({ ...form, feeTrigger: e.target.value })}>
                    <option value="joining">Joining</option>
                    <option value="offer_acceptance">Offer acceptance</option>
                    <option value="selection">Selection</option>
                  </select>
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={form.advanceEnabled} onChange={(e) => setForm({ ...form, advanceEnabled: e.target.checked })} />
                  {t('Enable advance payment')}
                </label>
                {form.advanceEnabled ? (
                  <label>{t('Advance %')}<input value={form.advancePercentage} onChange={(e) => setForm({ ...form, advancePercentage: e.target.value })} /></label>
                ) : null}
                <label>{t('Terms')}
                  <textarea rows={5} value={form.termsText} onChange={(e) => setForm({ ...form, termsText: e.target.value })} />
                </label>
              </div>
              <button
                className="button"
                type="button"
                onClick={async () => {
                  if (editingAgreement) {
                    try {
                      await api.updateRecruitmentAgreement(editingAgreement.id, {
                        ...form,
                        recruitmentRequestId: form.recruitmentRequestId ? Number(form.recruitmentRequestId) : null,
                      });
                      setMessage(`Agreement ${editingAgreement.agreementReference} updated.`);
                      cancelAgreementEdit();
                      load();
                    } catch (err) {
                      setError(err.message);
                    }
                    return;
                  }
                  try {
                    await api.createRecruitmentAgreement({
                      ...form,
                      clientId: Number(form.clientId),
                      recruitmentRequestId: form.recruitmentRequestId ? Number(form.recruitmentRequestId) : null,
                    });
                    setForm({
                      clientId: fromRequest ? linkedClientId : '',
                      recruitmentRequestId: fromRequest ? linkedRequestId : '',
                      feeMethod: 'fixed',
                      feeValue: '',
                      currency: 'AED',
                      feeTrigger: 'selection',
                      advanceEnabled: false,
                      advancePercentage: '50',
                      refundPolicy: 'refund_if_no_selection',
                      termsText: form.termsText,
                    });
                    setMessage(t('Agreement created. Form cleared — see the list below. The client can accept it at any time; sharing candidates does not require acceptance first.'));
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {editingAgreement ? t('Save agreement') : t('Create agreement')}
              </button>
              {editingAgreement ? (
                <>
                  {' '}
                  <button className="button button-quiet" type="button" onClick={cancelAgreementEdit}>{t('Cancel')}</button>
                </>
              ) : null}
            </SectionCard>
          ) : null}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Reference')}</th>
                  <th>{t('Client')}</th>
                  <th>{t('Fee')}</th>
                  <th>{t('Advance')}</th>
                  <th>{t('Trigger')}</th>
                  <th>{t('Status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {agreements.map((row) => (
                  <tr key={row.id}>
                    <td>{row.agreementReference}</td>
                    <td>{row.clientName}</td>
                    <td>{row.feeMethod} {row.feeValue} {row.currency}</td>
                    <td>{row.advanceEnabled ? `${row.advancePercentage}%` : '—'}</td>
                    <td>{row.feeTrigger}</td>
                    <td>{row.status}</td>
                    <td className="row-actions">
                      <button
                        className="button button-quiet"
                        type="button"
                        onClick={() => setPdfPreview({
                          title: row.agreementReference,
                          src: api.recruitmentAgreementPdfUrl(row.id),
                          downloadHref: api.recruitmentAgreementPdfUrl(row.id, { download: true }),
                        })}
                      >
                        {t('PDF')}
                      </button>
                      <a className="button button-quiet" href={api.recruitmentAgreementPdfUrl(row.id, { download: true })}>
                        {t('Download')}
                      </a>
                      {user.caps.recruitmentFinance && row.status !== 'accepted' ? (
                        <>
                          <button className="button button-quiet" type="button" onClick={() => startAgreementEdit(row)}>{t('Edit')}</button>
                          <button className="button button-quiet button-danger-quiet" type="button" onClick={() => removeAgreement(row)}>{t('Delete')}</button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {tab === 'invoices' ? (
        <>
          {user.caps.recruitmentFinance ? (
            <SectionCard title={t('Record payment')}>
              <div className="form-grid">
                <label>{t('Invoice')}
                  <select value={payForm.invoiceId} onChange={(e) => setPayForm({ ...payForm, invoiceId: e.target.value })}>
                    <option value="">{t('Select…')}</option>
                    {invoices.filter((i) => i.status !== 'paid' && i.status !== 'cancelled').map((i) => (
                      <option key={i.id} value={i.id}>{i.invoiceReference} — {i.amountDue} {i.currency} due</option>
                    ))}
                  </select>
                </label>
                <label>{t('Amount')}<input value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} /></label>
                <label>{t('Method')}<input value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })} /></label>
                <label>{t('Reference')}<input value={payForm.transactionReference} onChange={(e) => setPayForm({ ...payForm, transactionReference: e.target.value })} /></label>
              </div>
              <button
                className="button"
                type="button"
                onClick={async () => {
                  try {
                    await api.recordRecruitmentPayment(payForm.invoiceId, payForm);
                    setMessage(t('Payment recorded.'));
                    setPayForm({ invoiceId: '', amount: '', paymentMethod: 'bank', transactionReference: '' });
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {t('Verify payment')}
              </button>
            </SectionCard>
          ) : null}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Reference')}</th>
                  <th>{t('Client')}</th>
                  <th>{t('Type')}</th>
                  <th>{t('Due')}</th>
                  <th>{t('Paid')}</th>
                  <th>{t('Status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invoices.map((row) => (
                  <tr key={row.id}>
                    <td>{row.invoiceReference}</td>
                    <td>{row.clientName}</td>
                    <td>{row.invoiceType}</td>
                    <td>{row.amountDue} {row.currency}</td>
                    <td>{row.amountPaid}</td>
                    <td>{row.status}</td>
                    <td className="row-actions">
                      <button
                        className="button button-quiet"
                        type="button"
                        onClick={() => setPdfPreview({
                          title: row.invoiceReference,
                          src: api.recruitmentInvoicePdfUrl(row.id),
                          downloadHref: api.recruitmentInvoicePdfUrl(row.id, { download: true }),
                        })}
                      >
                        {t('PDF')}
                      </button>
                      <a className="button button-quiet" href={api.recruitmentInvoicePdfUrl(row.id, { download: true })}>
                        {t('Download')}
                      </a>
                      {user.caps.recruitmentFinance && Number(row.amountPaid || 0) <= 0 ? (
                        <button className="button button-quiet button-danger-quiet" type="button" onClick={() => removeRecruitmentInvoice(row)}>{t('Delete')}</button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {tab === 'refunds' ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Client')}</th>
                <th>{t('Amount')}</th>
                <th>{t('Reason')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {refunds.map((row) => (
                <tr key={row.id}>
                  <td>{row.clientName}</td>
                  <td>{row.amount} {row.currency}</td>
                  <td>{row.reason}</td>
                  <td>{row.approvalStatus}</td>
                  <td>
                    {user.caps.recruitmentFinance && row.approvalStatus === 'requested' ? (
                      <>
                        <button
                          className="button"
                          type="button"
                          onClick={async () => {
                            try {
                              await api.decideRecruitmentRefund(row.id, {
                                approve: true,
                                refundMethod: 'bank',
                                refundReference: `REF-${row.id}`,
                              });
                              load();
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
                        >
                          {t('Approve')}
                        </button>
                        {' '}
                        <button
                          className="button button-quiet"
                          type="button"
                          onClick={async () => {
                            try {
                              await api.decideRecruitmentRefund(row.id, { approve: false, reason: 'Not eligible' });
                              load();
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
                        >
                          {t('Reject')}
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </ListShell>
  );
}
