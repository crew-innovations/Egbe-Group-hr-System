import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import {
  formatClockTime, quickSignOut, readLocation, signedInPunch,
} from '../clockState';
import { captureFromVideo, loadFaceModels } from '../face';
import { Icon } from '../icons';
import { PageSkeleton } from './Skeleton';

export function MeClock() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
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
        }
      } catch {
        setError('Camera access is needed for face clock. You can still use a PIN if HR set one.');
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

  async function submitIn(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const coords = location || await readLocation();
      setLocation(coords);
      let photo = '';
      let descriptor = null;
      if (!usePin) {
        if (!videoRef.current || !cameraReady) throw new Error('Camera is not ready yet.');
        const capture = await captureFromVideo(videoRef.current);
        photo = capture.photo;
        descriptor = capture.descriptor;
        if (!descriptor) throw new Error('No face found. Face the camera and try again.');
      }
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
        pin: usePin || tabletMode ? pin : undefined,
        photo,
        descriptor,
        deviceFingerprint,
        ...coords,
      });
      setMessage(punch.exception
        ? 'Punch saved as an exception. A supervisor will review it.'
        : 'Signed in for today.');
      setPin('');
      await load();
    } catch (err) {
      setError(err.message);
      refreshLocation();
    } finally {
      setBusy(false);
    }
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
        ? 'Sign-out needs review.'
        : 'Signed out. Sign-in opens again tomorrow.');
    } catch (err) {
      setError(err.message);
      refreshLocation();
    } finally {
      setBusy(false);
    }
  }

  const locationHint = locating
    ? 'Getting your location…'
    : location
      ? `Location ready (±${Math.round(location.accuracyM || 0)}m)`
      : (locationError || 'Waiting for location');

  if (!data.privacyAccepted) {
    return (
      <ListShell eyebrow="Clock" title="Attendance privacy" lede="Face and location are used only to confirm attendance at EGBE sites.">
        {error ? <p className="banner banner-bad">{error}</p> : null}
        <SectionCard title="Before you continue">
          <p>
            Sign-in is rejected if your face or location does not match the site.
          </p>
          <div className="form-actions">
            <button className="button" type="button" onClick={acceptPrivacy}>I understand — continue</button>
          </div>
        </SectionCard>
      </ListShell>
    );
  }

  if (pendingIn) {
    return (
      <ListShell eyebrow="Clock" title="Waiting for review" lede="Your punch needs HR approval before the day continues.">
        {error ? <p className="banner banner-bad">{error}</p> : null}
        {message ? <p className="banner">{message}</p> : null}
        <SectionCard title="Pending sign-in">
          <p>
            Your sign-in at <strong>{formatClockTime(pendingIn.punchedAt)}</strong> needs HR approval
            {pendingIn.exceptionReason ? ` (${pendingIn.exceptionReason})` : ''}.
          </p>
          <p className="hint">Sign-in is once per day. Sign out unlocks after an accepted sign-in.</p>
          <p className="hint"><Link to="/me">Back to home</Link> · <Link to="/me/attendance">Attendance calendar</Link></p>
        </SectionCard>
      </ListShell>
    );
  }

  if (busy && openIn) {
    return <PageSkeleton title rows={3} />;
  }

  if (openIn) {
    return (
      <ListShell eyebrow="Clock" title="Signed in" lede={`${openIn.clientName} / ${openIn.siteName}`}>
        {error ? <p className="banner banner-bad">{error}</p> : null}
        {message ? <p className="banner">{message}</p> : null}
        <div className="clock-dash clock-dash-compact">
          <div className="signed-chip">
            <span className="signed-dot" aria-hidden="true">✓</span>
            <span>Signed in <strong>{formatClockTime(openIn.punchedAt)}</strong></span>
          </div>
          <p className="clock-meta">{openIn.clientName} / {openIn.siteName}</p>
          <p className="hint" style={{ color: 'rgba(247,244,239,0.8)' }}>{locationHint}</p>
          <button className="button button-signout" type="button" disabled={locating || !location} onClick={signOutPunch}>
            <Icon name="signout" />
            Sign out
          </button>
          <p className="hint" style={{ color: 'rgba(247,244,239,0.75)' }}>Only sign out is available now. Sign-in stays closed until tomorrow.</p>
        </div>
      </ListShell>
    );
  }

  if (dayDone) {
    const autoOut = (data.punches || []).find((row) => row.kind === 'out' && row.source === 'auto');
    return (
      <ListShell eyebrow="Clock" title="Done for today" lede="Sign-in opens again tomorrow.">
        {message ? <p className="banner">{message}</p> : null}
        <SectionCard title="Attendance complete">
          <p>You already completed attendance for today.</p>
          {autoOut ? (
            <p className="hint">You were automatically signed out after 12 hours ({formatClockTime(autoOut.punchedAt)}).</p>
          ) : null}
          <p className="hint"><Link to="/me">Back to home</Link> · <Link to="/me/attendance">Attendance calendar</Link></p>
        </SectionCard>
      </ListShell>
    );
  }

  return (
    <ListShell
      eyebrow="Clock"
      title="Sign in"
      lede="Face + site location required. Once per day; then only Sign out."
      stats={[
        { key: 'sites', label: 'Sites today', value: data.sites.length, tone: 'green', icon: 'S' },
        { key: 'loc', label: 'Location', value: location ? 'Ready' : 'Needed', tone: location ? 'green' : 'gold', icon: 'GPS' },
        { key: 'face', label: 'Face', value: data.hasFacePhoto ? 'On file' : 'Missing', tone: data.hasFacePhoto ? 'green' : 'gold', icon: 'F' },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {data.signInByTime ? (
        <p className="banner">
          Sign in by <strong>{data.signInByTime}</strong> Dubai time
          {data.signInRuleFrom || data.signInRuleTo
            ? ` (${data.signInRuleFrom || '…'} → ${data.signInRuleTo || '…'})`
            : ''}. After that, the punch is sent as an exception for HR.
        </p>
      ) : null}
      {!data.hasFacePhoto && !usePin ? (
        <p className="banner banner-bad">
          Add a face photo on <Link to="/me/profile">your profile</Link>, or use a PIN if HR set one.
        </p>
      ) : null}
      <SectionCard title="Today’s punch">
        <form onSubmit={submitIn}>
          <div className="field-stack">
            <label>Site / shift
              <select required value={`${siteId}|${shiftId}`} onChange={(e) => {
                const [nextSite, nextShift] = e.target.value.split('|');
                setSiteId(nextSite);
                setShiftId(nextShift || '');
              }}>
                {data.sites.length === 0 ? <option value="">No rostered site today</option> : null}
                {data.sites.map((site) => (
                  <option key={`${site.siteId}-${site.shiftId || 'p'}`} value={`${site.siteId}|${site.shiftId || ''}`}>
                    {site.clientName} / {site.siteName}
                    {site.startTime ? ` · ${site.startTime}–${site.endTime}` : ' · current placement'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className={location ? 'hint' : 'banner banner-bad'}>{locationHint}</p>
          {!location ? (
            <button className="button button-quiet" type="button" onClick={refreshLocation}>Retry location</button>
          ) : null}
          {!usePin ? (
            <div className="camera-box">
              <video ref={videoRef} playsInline muted />
              <p className="hint">{cameraReady ? 'Look at the camera, then submit.' : 'Starting camera…'}</p>
            </div>
          ) : (
            <label>Clock PIN
              <input inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} required={usePin} />
            </label>
          )}
          {data.hasClockPin ? (
            <label className="check">
              <input type="checkbox" checked={usePin} onChange={(e) => setUsePin(e.target.checked)} />
              Use PIN instead of face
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
            Site tablet mode (shared device · PIN preferred)
          </label>
          <div className="form-actions">
            <button className="button" type="submit" disabled={busy || !data.sites.length || !location}>
              {busy ? 'Checking…' : 'Sign in'}
            </button>
          </div>
        </form>
      </SectionCard>
    </ListShell>
  );
}
