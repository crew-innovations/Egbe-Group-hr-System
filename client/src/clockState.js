/** Signed in = accepted clock-in with no later accepted clock-out the same day. */
export function signedInPunch(punches = []) {
  const rows = [...punches]
    .filter((row) => row.status === 'accepted')
    .sort((a, b) => new Date(a.punchedAt) - new Date(b.punchedAt));
  let open = null;
  for (const row of rows) {
    if (row.kind === 'in') open = row;
    if (row.kind === 'out') open = null;
  }
  return open;
}

export function isPresentToday(punches = []) {
  return punches.some((row) => row.kind === 'in' && row.status === 'accepted');
}

export function formatClockTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

export function formatLongDate(value = new Date()) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(value instanceof Date ? value : new Date(value));
}

export function formatLiveTime(value = new Date()) {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(value);
}

export function readLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Location is not available on this device.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracyM: pos.coords.accuracy,
      }),
      () => reject(new Error('Allow location access to clock in or out.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export async function quickSignOut(api, clock) {
  const open = signedInPunch(clock.punches || []);
  if (!open) throw new Error('You are not signed in.');
  // Prefer the site from the open punch — roster/placement may be empty even after a valid sign-in.
  const fromList = (clock.sites || []).find((row) => Number(row.siteId) === Number(open.siteId))
    || (clock.sites || [])[0];
  const siteId = Number(open.siteId || fromList?.siteId);
  if (!siteId) throw new Error('Your sign-in site is missing. Ask HR to check the punch, then try again.');
  const location = await readLocation();
  return api.clockPunch({
    siteId,
    shiftId: fromList?.shiftId || open.rosterShiftId || null,
    kind: 'out',
    quickOut: true,
    ...location,
  });
}
