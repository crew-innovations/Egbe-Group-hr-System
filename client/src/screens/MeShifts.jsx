import { ListShell } from '../components/ListShell';
import { MyShiftsWeek } from './MyShiftsWeek';

export function MeShifts() {
  return (
    <ListShell
      eyebrow="Your schedule"
      title="My shifts"
      lede="See the whole week assigned to you. Tap a shift for full details and the site map. Accept or reject pending shifts."
    >
      <MyShiftsWeek />
    </ListShell>
  );
}
