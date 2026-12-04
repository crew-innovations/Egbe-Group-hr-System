import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { MyShiftsWeek } from './MyShiftsWeek';

export function MeShifts() {
  return (
    <ListShell
      eyebrow="Operations"
      title="My shifts"
      lede="Your roster for the month — same shift detail and accept/reject flow as HR roster assignments."
    >
      <SectionCard title="Month roster" lede="Tap a shift for site map, pay, and accept or reject.">
        <MyShiftsWeek view="month" />
      </SectionCard>
    </ListShell>
  );
}
