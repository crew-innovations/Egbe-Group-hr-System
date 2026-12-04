import { MyShiftsWeek } from './MyShiftsWeek';

/** Compact week board for Home — full page is /me/shifts. */
export function PendingShifts({ onChanged, showToolbar = true }) {
  return <MyShiftsWeek compact showToolbar={showToolbar} onChanged={onChanged} />;
}
