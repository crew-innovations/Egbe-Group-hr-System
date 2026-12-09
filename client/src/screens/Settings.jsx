import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

const companyFields = [
  { key: 'companyLegalName', label: 'Legal name' },
  { key: 'companyTradeName', label: 'Trade / brand name' },
  { key: 'companyTagline', label: 'Tagline' },
  { key: 'companyAddress', label: 'Company address' },
  { key: 'companyTrn', label: 'Company TRN' },
  { key: 'companyVat', label: 'Company VAT number' },
  { key: 'companyPhone', label: 'Phone' },
  { key: 'companyEmail', label: 'Email' },
  { key: 'companyWebsite', label: 'Website' },
  { key: 'defaultSignatoryName', label: 'Default letter signatory name' },
  { key: 'defaultSignatoryTitle', label: 'Default letter signatory title' },
  { key: 'bankName', label: 'Bank name' },
  { key: 'bankAccountName', label: 'Account name' },
  { key: 'bankIban', label: 'IBAN' },
  { key: 'bankAccountNumber', label: 'Account number' },
  { key: 'bankSwift', label: 'SWIFT / BIC' },
];

const payrollKeys = [
  'deductionCapPercent', 'vatPercent', 'standardDayHours', 'ramadanDayHours', 'otFlagHours',
  'dayFlagHours', 'emiratiMinBasic', 'partTimeMinHours', 'wpsOnTimePercent', 'selfieRetentionDays',
];

const attendanceFields = [
  { key: 'signInByTime', label: 'Sign-in by (Dubai time HH:MM)', type: 'time' },
  { key: 'signInRuleFrom', label: 'Deadline applies from', type: 'date' },
  { key: 'signInRuleTo', label: 'Deadline applies until', type: 'date' },
];

export function Settings() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const caps = user?.caps || {};
  const canOpen = Boolean(caps.staffManage || caps.workerEditPay || caps.clientWrite);
  const canEditCompany = Boolean(caps.staffManage || caps.clientWrite);
  const canEditPayroll = Boolean(caps.staffManage);
  const canEditAttendance = Boolean(caps.staffManage || caps.clientWrite);

  useEffect(() => {
    if (!canOpen) return;
    let live = true;
    api.settings()
      .then((row) => { if (live) setData(row); })
      .catch((err) => { if (live) setError(err.message); });
    return () => { live = false; };
  }, [user, canOpen]);

  if (!canOpen) {
    return <p className="page">{t('common.noAccess')}</p>;
  }
  if (!data && !error) return <PageSkeleton />;
  if (!data) {
    return (
      <section className="page">
        <p className="banner banner-bad">{error}</p>
      </section>
    );
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('common.control')}</p>
      <h1>{t('settings.title')}</h1>
      <p className="lede">{t('Your company address, TRN, VAT number, and bank details appear on tax invoices and contract PDFs.')}</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <form className="panel form-card" onSubmit={async (event) => {
        event.preventDefault();
        if (!canEditCompany && !canEditPayroll && !canEditAttendance) return;
        setError('');
        try {
          let payload = data;
          if (!canEditPayroll) {
            payload = Object.fromEntries([
              ...companyFields.map(({ key }) => [key, data[key] ?? '']),
              ...attendanceFields.map(({ key }) => [key, data[key] ?? '']),
            ]);
          }
          setData(await api.saveSettings(payload));
          toast.success('Settings saved.');
        } catch (err) {
          setError(err.message);
          toast.error(err.message);
        }
      }}>
        <h2>{t('Company profile')}</h2>
        <div className="grid">
          {companyFields.map((field) => (
            <label key={field.key}>{t(field.label)}
              <input
                value={data[field.key] ?? ''}
                disabled={!canEditCompany}
                onChange={(e) => setData({ ...data, [field.key]: e.target.value })}
              />
            </label>
          ))}
        </div>

        <h2>{t('Attendance sign-in window')}</h2>
        <p className="hint">{t('Workers sign in once per day with face + site location. After the deadline, late punches go to the exception queue for accept/reject.')}</p>
        <div className="grid">
          {attendanceFields.map((field) => (
            <label key={field.key}>{t(field.label)}
              <input
                type={field.type}
                value={data[field.key] ?? ''}
                disabled={!canEditAttendance}
                onChange={(e) => setData({ ...data, [field.key]: e.target.value })}
              />
            </label>
          ))}
        </div>

        {canEditPayroll || user.caps.workerEditPay ? (
          <>
            <h2>{t('UAE / payroll')}</h2>
            <div className="grid">
              {payrollKeys.map((key) => (
                <label key={key}>{key}
                  <input
                    value={data[key] ?? ''}
                    disabled={!canEditPayroll}
                    onChange={(e) => setData({ ...data, [key]: e.target.value })}
                  />
                </label>
              ))}
              <label>{t('Ramadan start')}<input type="date" value={data.ramadanStart || ''} disabled={!canEditPayroll} onChange={(e) => setData({ ...data, ramadanStart: e.target.value })} /></label>
              <label>{t('Ramadan end')}<input type="date" value={data.ramadanEnd || ''} disabled={!canEditPayroll} onChange={(e) => setData({ ...data, ramadanEnd: e.target.value })} /></label>
              <label>{t('Summer midday start')}<input type="time" value={data.summerMiddayStart || ''} disabled={!canEditPayroll} onChange={(e) => setData({ ...data, summerMiddayStart: e.target.value })} /></label>
              <label>{t('Summer midday end')}<input type="time" value={data.summerMiddayEnd || ''} disabled={!canEditPayroll} onChange={(e) => setData({ ...data, summerMiddayEnd: e.target.value })} /></label>
            </div>
          </>
        ) : null}

        {canEditCompany || canEditPayroll ? (
          <div className="actions"><button className="button" type="submit">{t('Save')}</button></div>
        ) : null}
      </form>

      {user.caps.staffManage || user.caps.workerEditPay ? (
        <div className="actions">
          <button className="button button-quiet" type="button" onClick={async () => {
            try {
              const result = await api.runExpiryAlerts();
              setMessage(`Expiry alerts queued (${result.sent}).`);
            } catch (err) {
              setError(err.message);
            }
          }}>{t('Run expiry notifications')}</button>
          <button className="button button-quiet" type="button" onClick={async () => {
            try {
              const result = await api.purgeSelfies();
              setMessage(`Selfie purge: ${result.removedFiles} files cleared (retention ${result.retentionDays} days).`);
            } catch (err) {
              setError(err.message);
            }
          }}>{t('Purge old punch selfies')}</button>
        </div>
      ) : null}
    </section>
  );
}
