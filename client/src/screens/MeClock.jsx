import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import {
  formatClockTime, quickSignOut, readLocation, signedInPunch,
} from '../clockState';
import { analyzeVideoFrame, loadFaceModels } from '../face';
import { Icon } from '../icons';
import { PageSkeleton } from './Skeleton';

const GOOD_FRAMES_NEEDED = 3;

export function MeClock() {
  const { t } = useT();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const submittingRef = useRef(false);
  const goodFramesRef = useRef(0);
  const [data, setData] = useState(null);
  const [siteId, setSiteId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [pin, setPin] = useState('');
  const [usePin, setUsePin] = useState(false);
  const [tabletMode, setTabletMode] = useState(() => localStorage.getItem('egbe-tablet-clock') === '1');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [guidance, setGuidance] = useState('');
  const [scanTone, setScanTone] = useState('wait');
  const [location, setLocation] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [locating, setLocating] = useState(false);

  function load() {
    return api.myClock({ closeStale: '1' }).then((payload) => {
      setData(payload);
      const first = payload.sites?.[0];
      if (first) {
        setSiteId(String(first.siteId));
        setShiftId(first.shiftId ? String(first.shiftId) : '');
      }
      return payload;
    }).catch((err) => {
      setError(err.message);
      return null;
    });
  }

  function refreshLocation() {
    setLocating(true);
    setLocationError('');
    readLocation()
      .then((coords) => setLocation(coords))
      .catch((err) => {
        setLocation(null);
        setLocationError(err.message);
      })
      .finally(() => setLocating(false));
  }

  useEffect(() => { load(); }, []);
  useEffect(() => { refreshLocation(); }, []);

  const openIn = signedInPunch(data?.punches || []);
  const pendingIn = data?.pendingSignIn || null;
  const dayDone = Boolean(data?.signedInOnceToday) && !openIn && !pendingIn;
  const needCamera = Boolean(data?.privacyAccepted && !openIn && !pendingIn && !dayDone && !usePin);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      if (!needCamera) {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
        setCameraReady(false);
        return;
      }
      try {
        await loadFaceModels();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraReady(true);
          setGuidance(t('Look straight at the camera'));
          setScanTone('wait');
        }
      } catch {
        setError(t('Camera access is needed for face clock. You can still use a PIN if HR set one.'));
      }
    }
    start();
    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [needCamera]);

  async function punchIn({ photo = '', descriptor = null, pinValue = '' } = {}) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const coords = location || await readLocation();
      setLocation(coords);
      let deviceFingerprint = localStorage.getItem('egbe-device-fp') || '';
      if (!deviceFingerprint) {
        deviceFingerprint = `web-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
        localStorage.setItem('egbe-device-fp', deviceFingerprint);
      }
      const punch = await api.clockPunch({
        siteId: Number(siteId),
        shiftId: shiftId ? Number(shiftId) : null,
        kind: 'in',
        source: tabletMode ? 'tablet' : (usePin ? 'pin' : 'phone'),
        pin: usePin || tabletMode ? (pinValue || pin) : undefined,
        photo,
        descriptor,
        deviceFingerprint,
        ...coords,
      });
      setMessage(punch.exception
        ? t('Punch saved as an exception. A supervisor will review it.')
        : t('Signed in for today.'));
      setPin('');
      goodFramesRef.current = 0;
      await load();
    } catch (err) {
      setError(err.message);
      setGuidance(err.message.includes('Face') || err.message.includes('match')
        ? t('Face did not match your enrolled photo. Remove glasses/cap and try again.')
        : t('Try again — face the camera clearly'));
      setScanTone('bad');
      goodFramesRef.current = 0;
      refreshLocation();
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!needCamera || !cameraReady || busy || !location || !data?.sites?.length) return undefined;
    if (!data.hasFacePhoto) return undefined;
    let cancelled = false;
    let timer;

    async function tick() {
      if (cancelled || submittingRef.current || !videoRef.current) return;
      try {
        const frame = await analyzeVideoFrame(videoRef.current);
        if (cancelled) return;
        const quality = frame.quality || { ok: false, guidance: t('Show your face'), issues: ['no_face'] };
        setGuidance(quality.guidance);
        if (quality.issues?.includes('glasses') || quality.issues?.includes('cap')) {
          setScanTone('bad');
          goodFramesRef.current = 0;
        } else if (!quality.ok) {
          setScanTone('wait');
          goodFramesRef.current = 0;
        } else {
          goodFramesRef.current += 1;
          setScanTone(goodFramesRef.current >= GOOD_FRAMES_NEEDED ? 'good' : 'ready');
          if (goodFramesRef.current >= GOOD_FRAMES_NEEDED && frame.descriptor) {
            setGuidance(t('Face matched pose — signing in…'));
            await punchIn({ photo: frame.photo, descriptor: frame.descriptor });
            return;
          }
        }
      } catch {
        setGuidance(t('Hold still while we scan your face'));
        setScanTone('wait');
        goodFramesRef.current = 0;
      }
      timer = setTimeout(tick, 700);
    }

    timer = setTimeout(tick, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [needCamera, cameraReady, busy, location, siteId, shiftId, data?.sites?.length, data?.hasFacePhoto]);

  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton rows={5} />;

  async function acceptPrivacy() {
    setError('');
    try {
      await api.acceptClockPrivacy();
      setData({ ...data, privacyAccepted: true });
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitPin(event) {
    event.preventDefault();
    await punchIn({ pinValue: pin });
  }

  async function signOutPunch() {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const punch = await quickSignOut(api, { ...data, punches: data.punches });
      const next = await api.myClock();
      setData(next);
      setMessage(punch.exception
        ? t('Sign-out needs review.')
        : t('Sign-in opens again tomorrow.'));
    } catch (err) {
      setError(err.message);
      refreshLocation();
    } finally {
      setBusy(false);
    }
  }

  const locationHint = locating
    ? t('Getting your location…')
    : location
      ? t('Location ready') + ` (±${Math.round(location.accuracyM || 0)}m)`
      : (locationError || t('Waiting for location'));

  if (!data.privacyAccepted) {
    return (
      <ListShell eyebrow={t('Clock')} title={t('Attendance privacy')} lede={t('Face and location are used only to confirm attendance at EGBE sites.')}>
        {error ? <p className="banner banner-bad">{error}</p> : null}
        <SectionCard title={t('Before you continue')}>
          <p>
            {t('Sign-in is rejected if your face or location does not match the site.')}
            {' '}
            {t('No caps or glasses — your face must match the photo HR enrolled.')}
          </p>
          <div className="form-actions">
            <button className="button" type="button" onClick={acceptPrivacy}>{t('I understand — continue')}</button>
          </div>
        </SectionCard>
      </ListShell>
    );
  }

  if (pendingIn) {
    return (
      <ListShell eyebrow={t('Clock')} title={t('Waiting for review')} lede={t('Your punch needs HR approval before the day continues.')}>
        {error ? <p className="banner banner-bad">{error}</p> : null}
        {message ? <p className="banner">{message}</p> : null}
        <SectionCard title={t('Pending sign-in')}>
          <p>
            {t('Your sign-in at')} <strong>{formatClockTime(pendingIn.punchedAt)}</strong> {t('needs HR approval')}
            {pendingIn.exceptionReason ? ` (${pendingIn.exceptionReason})` : ''}.
          </p>
          <p className="hint">{t('Sign-in is once per day. Sign out unlocks after an accepted sign-in.')}</p>
          <p className="hint"><Link to="/me">{t('Back to home')}</Link> · <Link to="/me/attendance">{t('Attendance calendar')}</Link></p>
        </SectionCard>
      </ListShell>
    );
  }

  if (busy && openIn) {
    return <PageSkeleton title rows={3} />;
  }

  if (openIn) {
    return (
      <ListShell eyebrow={t('Clock')} title={t('Signed in')} lede={`${openIn.clientName} / ${openIn.siteName}`}>
        {error ? <p className="banner banner-bad">{error}</p> : null}
        {message ? <p className="banner">{message}</p> : null}
        <div className="clock-dash clock-dash-compact">
          <div className="signed-chip">
            <span className="signed-dot" aria-hidden="true">✓</span>
            <span>{t('Signed in')}<strong>{formatClockTime(openIn.punchedAt)}</strong></span>
          </div>
          <p className="clock-meta">{openIn.clientName} / {openIn.siteName}</p>
          <p className="hint" style={{ color: 'rgba(247,244,239,0.8)' }}>{locationHint}</p>
          <button className="button button-signout" type="button" disabled={locating || !location} onClick={signOutPunch}>
            <Icon name="signout" />
            {t('Sign out')}
          </button>
          <p className="hint" style={{ color: 'rgba(247,244,239,0.75)' }}>{t('Only sign out is available now. Sign-in stays closed until tomorrow.')}</p>
        </div>
      </ListShell>
    );
  }

  if (dayDone) {
    const autoOut = (data.punches || []).find((row) => row.kind === 'out' && row.source === 'auto');
    return (
      <ListShell eyebrow={t('Clock')} title={t('Done for today')} lede={t('Sign-in opens again tomorrow.')}>
        {message ? <p className="banner">{message}</p> : null}
        <SectionCard title={t('Attendance complete')}>
          <p>{t('You already completed attendance for today.')}</p>
          {autoOut ? (
            <p className="hint">{t('You were automatically signed out after 12 hours')} ({formatClockTime(autoOut.punchedAt)}).</p>
          ) : null}
          <p className="hint"><Link to="/me">{t('Back to home')}</Link> · <Link to="/me/attendance">{t('Attendance calendar')}</Link></p>
        </SectionCard>
      </ListShell>
    );
  }

  return (
    <ListShell
      eyebrow={t('Clock')}
      title={t('Sign in')}
      lede={t('Face scans automatically. No caps or glasses. Must match your enrolled photo.')}
      stats={[
        { key: 'sites', label: t('Sites today'), value: data.sites.length, tone: 'green', icon: 'S' },
        { key: 'loc', label: t('Location'), value: location ? t('Ready') : t('Needed'), tone: location ? 'green' : 'gold', icon: 'GPS' },
        { key: 'face', label: t('Face'), value: data.hasFacePhoto ? t('On file') : t('Missing'), tone: data.hasFacePhoto ? 'green' : 'gold', icon: 'F' },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {data.attendanceRequired ? (
        <p className="banner">
          {t('You have a rostered shift today. Attendance is mandatory at the assigned site. Missing punch is marked absent. You must be inside that site location to sign in.')}
        </p>
      ) : null}
      {data.signInByTime ? (
        <p className="banner">
          {t('Sign in by')} <strong>{data.signInByTime}</strong> {t('Dubai time')}
          {data.signInRuleFrom || data.signInRuleTo
            ? ` (${data.signInRuleFrom || '…'} → ${data.signInRuleTo || '…'})`
            : ''}. {t('After that, the punch is sent as an exception for HR.')}
        </p>
      ) : null}
      {!data.hasFacePhoto && !usePin ? (
        <p className="banner banner-bad">
          {t('Add a face photo on')} <Link to="/me/profile">{t('your profile')}</Link>, {t('or use a PIN if HR set one.')}.
        </p>
      ) : null}
      <SectionCard title={t('Today’s punch')}>
        <div className="field-stack">
          <label>{t('Site / shift')}
            <select required value={`${siteId}|${shiftId}`} onChange={(e) => {
              const [nextSite, nextShift] = e.target.value.split('|');
              setSiteId(nextSite);
              setShiftId(nextShift || '');
              goodFramesRef.current = 0;
            }}>
              {data.sites.length === 0 ? <option value="">{t('No rostered site today')}</option> : null}
              {data.sites.map((site) => (
                <option key={`${site.siteId}-${site.shiftId || 'p'}`} value={`${site.siteId}|${site.shiftId || ''}`}>
                  {site.clientName} / {site.siteName}
                  {site.startTime
                    ? ` · ${site.startTime}–${site.endTime}${site.attendanceRequired ? ` · ${t('required')}` : ''}`
                    : ` · ${t('current placement')}`}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className={location ? 'hint' : 'banner banner-bad'}>{locationHint}</p>
        {!location ? (
          <button className="button button-quiet" type="button" onClick={refreshLocation}>{t('Retry location')}</button>
        ) : null}

        {!usePin ? (
          <div className={`camera-box clock-scan clock-scan-${scanTone}`}>
            <video ref={videoRef} playsInline muted />
            <div className="clock-scan-guide" aria-live="polite">
              <strong>{busy ? t('Signing in…') : guidance}</strong>
              <p className="hint">
                {cameraReady
                  ? t('Auto-scan is on. Look left or right if asked. No cap or glasses.')
                  : t('Starting camera…')}
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={submitPin}>
            <label>{t('Clock PIN')}
              <input inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} required={usePin} />
            </label>
            <div className="form-actions">
              <button className="button" type="submit" disabled={busy || !data.sites.length || !location}>
                {busy ? t('Checking…') : t('Sign in with PIN')}
              </button>
            </div>
          </form>
        )}

        {data.hasClockPin ? (
          <label className="check">
            <input type="checkbox" checked={usePin} onChange={(e) => {
              setUsePin(e.target.checked);
              goodFramesRef.current = 0;
            }} />
            {t('Use PIN instead of face')}
          </label>
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={tabletMode}
            onChange={(e) => {
              const on = e.target.checked;
              setTabletMode(on);
              localStorage.setItem('egbe-tablet-clock', on ? '1' : '0');
              if (on) setUsePin(true);
            }}
          />
          {t('Site tablet mode (shared device · PIN preferred)')}
        </label>
      </SectionCard>
    </ListShell>
  );
}
