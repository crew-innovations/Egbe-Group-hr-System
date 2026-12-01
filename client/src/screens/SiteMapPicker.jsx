import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const defaultCenter = [25.2697, 55.3095];

const pinIcon = L.divIcon({
  className: 'site-map-pin',
  html: '<span></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export function SiteMapPicker({
  lat,
  lng,
  radiusM = 150,
  disabled = false,
  onChange,
}) {
  const mapRef = useRef(null);
  const mapObj = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);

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
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    mapObj.current = map;

    function place(nextLat, nextLng) {
      if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;
      if (!markerRef.current) {
        markerRef.current = L.marker([nextLat, nextLng], { icon: pinIcon, draggable: !disabled }).addTo(map);
        markerRef.current.on('dragend', () => {
          const pos = markerRef.current.getLatLng();
          onChange?.({ lat: pos.lat, lng: pos.lng });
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
      onChange?.({ lat: event.latlng.lat, lng: event.latlng.lng });
    });

    return () => {
      map.remove();
      mapObj.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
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
        onChange?.({ lat: pos.lat, lng: pos.lng });
      });
    } else {
      markerRef.current.setLatLng(next);
      markerRef.current.dragging?.[disabled ? 'disable' : 'enable']?.();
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
  }, [lat, lng, radiusM, disabled, onChange]);

  return (
    <div className="site-map-wrap">
      <p className="hint">{disabled ? 'Site pin on the map.' : 'Click the map (or drag the pin) to set the exact site location.'}</p>
      <div ref={mapRef} className="site-map" />
      {Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) ? (
        <p className="hint">Pin set · fence {Number(radiusM) || 150}m</p>
      ) : (
        <p className="hint">No pin yet — click the map.</p>
      )}
    </div>
  );
}
