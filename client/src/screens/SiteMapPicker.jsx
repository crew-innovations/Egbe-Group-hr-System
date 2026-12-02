import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const defaultCenter = [25.2697, 55.3095];

const pinIcon = L.divIcon({
  className: 'site-map-pin',
  html: '<span></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function refreshMap(map) {
  if (!map) return;
  map.invalidateSize({ animate: false });
}

export function SiteMapPicker({
  lat,
  lng,
  radiusM = 150,
  disabled = false,
  onChange,
}) {
  const wrapRef = useRef(null);
  const mapRef = useRef(null);
  const mapObj = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const [tileError, setTileError] = useState('');

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!mapRef.current || mapObj.current) return undefined;
    const start = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
      ? [Number(lat), Number(lng)]
      : defaultCenter;
    const map = L.map(mapRef.current, {
      center: start,
      zoom: Number.isFinite(Number(lat)) ? 16 : 12,
      scrollWheelZoom: true,
    });
    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    });
    tiles.on('tileerror', () => {
      setTileError('Map tiles failed to load. Check network access to OpenStreetMap, then refresh.');
    });
    tiles.on('load', () => setTileError(''));
    tiles.addTo(map);
    mapObj.current = map;

    function place(nextLat, nextLng) {
      if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;
      if (!markerRef.current) {
        markerRef.current = L.marker([nextLat, nextLng], { icon: pinIcon, draggable: !disabled }).addTo(map);
        markerRef.current.on('dragend', () => {
          const pos = markerRef.current.getLatLng();
          onChangeRef.current?.({ lat: pos.lat, lng: pos.lng });
        });
      } else {
        markerRef.current.setLatLng([nextLat, nextLng]);
      }
      if (!circleRef.current) {
        circleRef.current = L.circle([nextLat, nextLng], {
          radius: Number(radiusM) > 0 ? Number(radiusM) : 150,
          color: '#1f7a32',
          fillColor: '#67b33a',
          fillOpacity: 0.18,
          weight: 2,
        }).addTo(map);
      } else {
        circleRef.current.setLatLng([nextLat, nextLng]);
        circleRef.current.setRadius(Number(radiusM) > 0 ? Number(radiusM) : 150);
      }
    }

    if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
      place(Number(lat), Number(lng));
    }

    map.on('click', (event) => {
      if (disabled) return;
      place(event.latlng.lat, event.latlng.lng);
      onChangeRef.current?.({ lat: event.latlng.lat, lng: event.latlng.lng });
    });

    const frame = requestAnimationFrame(() => refreshMap(map));
    const timed = setTimeout(() => refreshMap(map), 120);
    const timed2 = setTimeout(() => refreshMap(map), 400);

    let observer;
    if (typeof ResizeObserver !== 'undefined' && wrapRef.current) {
      observer = new ResizeObserver(() => refreshMap(map));
      observer.observe(wrapRef.current);
    }

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timed);
      clearTimeout(timed2);
      observer?.disconnect();
      map.remove();
      mapObj.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // Mount once; lat/lng sync happens in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapObj.current;
    if (!map) return;
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
    const next = [Number(lat), Number(lng)];
    if (!markerRef.current) {
      markerRef.current = L.marker(next, { icon: pinIcon, draggable: !disabled }).addTo(map);
      markerRef.current.on('dragend', () => {
        const pos = markerRef.current.getLatLng();
        onChangeRef.current?.({ lat: pos.lat, lng: pos.lng });
      });
    } else {
      markerRef.current.setLatLng(next);
      if (markerRef.current.dragging) {
        if (disabled) markerRef.current.dragging.disable();
        else markerRef.current.dragging.enable();
      }
    }
    if (!circleRef.current) {
      circleRef.current = L.circle(next, {
        radius: Number(radiusM) > 0 ? Number(radiusM) : 150,
        color: '#1f7a32',
        fillColor: '#67b33a',
        fillOpacity: 0.18,
        weight: 2,
      }).addTo(map);
    } else {
      circleRef.current.setLatLng(next);
      circleRef.current.setRadius(Number(radiusM) > 0 ? Number(radiusM) : 150);
    }
    map.setView(next, Math.max(map.getZoom(), 16), { animate: false });
    refreshMap(map);
  }, [lat, lng, radiusM, disabled]);

  return (
    <div className="site-map-wrap site-map-wrap-full" ref={wrapRef}>
      <p className="hint">{disabled ? 'Site pin on the map.' : 'Click the map (or drag the pin) to set the exact site location.'}</p>
      {tileError ? <p className="banner banner-bad">{tileError}</p> : null}
      <div ref={mapRef} className="site-map" />
      {Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) ? (
        <p className="hint">Pin set · fence {Number(radiusM) || 150}m</p>
      ) : (
        <p className="hint">No pin yet — click the map.</p>
      )}
    </div>
  );
}
