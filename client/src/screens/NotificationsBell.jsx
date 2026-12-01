import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api';
import { Icon } from '../icons';

export function NotificationsBell() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [unread, setUnread] = useState(0);

  function load() {
    api.notifications().then((data) => {
      setRows(data.notifications || []);
      setUnread(data.unread || 0);
    }).catch(() => {});
  }

  useEffect(() => {
    load();
    window.addEventListener('egbe-queues', load);
    const timer = setInterval(load, 60000);
    return () => {
      window.removeEventListener('egbe-queues', load);
      clearInterval(timer);
    };
  }, [location.pathname]);

  async function markAll() {
    await api.readNotifications({});
    setUnread(0);
    setRows((current) => current.map((row) => ({ ...row, readAt: row.readAt || new Date().toISOString() })));
    window.dispatchEvent(new Event('egbe-queues'));
  }

  async function openOne(row) {
    if (!row.readAt) {
      await api.readNotifications({ ids: [row.id] }).catch(() => {});
      setUnread((n) => Math.max(0, n - 1));
      setRows((current) => current.map((item) => (
        item.id === row.id ? { ...item, readAt: item.readAt || new Date().toISOString() } : item
      )));
    }
    setOpen(false);
  }

  return (
    <div className="notif-wrap">
      <button
        className="button button-quiet notif-bell"
        type="button"
        aria-label="Notifications"
        title="Notifications"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="requests" />
        {unread > 0 ? <span className="nav-badge">{unread}</span> : null}
      </button>
      {open ? (
        <div className="notif-panel">
          <div className="notif-head">
            <strong>Notifications</strong>
            {unread > 0 ? (
              <button className="button button-quiet" type="button" onClick={markAll}>Mark all read</button>
            ) : null}
          </div>
          {rows.length === 0 ? <p className="hint">No notifications yet.</p> : (
            <ul className="notif-list">
              {rows.map((row) => (
                <li key={row.id} className={row.readAt ? '' : 'notif-unread'}>
                  {row.link ? (
                    <Link to={row.link} onClick={() => openOne(row)}>
                      <strong>{row.title}</strong>
                      {row.body ? <span>{row.body}</span> : null}
                    </Link>
                  ) : (
                    <button type="button" onClick={() => openOne(row)}>
                      <strong>{row.title}</strong>
                      {row.body ? <span>{row.body}</span> : null}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
