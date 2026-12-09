import { useEffect, useState } from 'react';
import { fetchAuthedBlobUrl } from '../api';

/**
 * Loads protected /api image routes with the same Bearer + cookie auth as JSON calls.
 * Plain <img src="/api/..."> breaks on live when the session is Bearer-only
 * (and when privacy browsers strip Referer so portal cookies are not selected).
 */
export function AuthImage({
  src,
  className = '',
  alt = '',
  fallback = '—',
  onErrorHide = false,
}) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setFailed(false);
    setUrl('');
    if (!src) {
      setFailed(true);
      return undefined;
    }
    fetchAuthedBlobUrl(src)
      .then((next) => {
        if (!active) {
          URL.revokeObjectURL(next);
          return;
        }
        objectUrl = next;
        setUrl(next);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed || !src) {
    if (onErrorHide) return null;
    return <span className="hint">{fallback}</span>;
  }
  if (!url) return <span className="hint">…</span>;
  return (
    <img
      className={className}
      src={url}
      alt={alt}
      onError={() => setFailed(true)}
    />
  );
}
