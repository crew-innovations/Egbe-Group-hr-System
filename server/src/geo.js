const EARTH_M = 6371000;

function toRad(value) {
  return (Number(value) * Math.PI) / 180;
}

export function distanceMeters(lat1, lng1, lat2, lng2) {
  if (![lat1, lng1, lat2, lng2].every((value) => Number.isFinite(Number(value)))) return null;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function insideGeofence(site, lat, lng, accuracyM) {
  if (!site || site.lat == null || site.lng == null) {
    return { inside: null, distance: null, reason: 'Site has no coordinates.' };
  }
  if (accuracyM != null && Number(accuracyM) > 300) {
    return { inside: null, distance: null, reason: 'GPS accuracy is too weak. Try again or use the office punch.' };
  }
  const distance = distanceMeters(site.lat, site.lng, lat, lng);
  if (distance == null) return { inside: null, distance: null, reason: 'Location was missing.' };
  const radius = Number(site.radius_m || site.radiusM || 150);
  return { inside: distance <= radius, distance, reason: '' };
}

export function descriptorDistance(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return null;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = Number(a[i]) - Number(b[i]);
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function faceMatch(stored, live, threshold = 0.55) {
  const distance = descriptorDistance(stored, live);
  if (distance == null) return { result: 'skipped', score: null };
  return { result: distance <= threshold ? 'matched' : 'not_matched', score: distance };
}
