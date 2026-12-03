import { Link } from 'react-router-dom';
import { MyShiftsWeek } from './MyShiftsWeek';

/** Compact week board for Home / Attendance — full page is /me/shifts. */
export function PendingShifts({ onChanged }) {
  return (
    <div className="stack" style={{ marginBottom: '1rem' }}>
      <div className="section-card-head" style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'center' }}>
        <div>
          <h3 style={{ margin: 0 }}>This week’s shifts</h3>
          <p className="hint" style={{ margin: '0.25rem 0 0' }}>
            Tap a shift for details and map. Accept or reject pending ones.
          </p>
        </div>
        <Link className="button button-quiet" to="/me/shifts">Open shifts</Link>
      </div>
      <MyShiftsWeek compact showToolbar onChanged={onChanged} />
    </div>
  );
}
