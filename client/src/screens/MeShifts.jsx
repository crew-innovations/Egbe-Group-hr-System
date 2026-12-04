import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { MyShiftsWeek } from './MyShiftsWeek';

export function MeShifts() {
  return (
    <ListShell
      eyebrow="Operations"
      title="My shifts"
      lede="Your month board — tap a shift for map, pay, and accept or reject. New assignments show as pending."
    >
      <SectionCard title="Month roster" lede="Full month calendar — tap any shift for map, pay, and accept or reject.">
        <MyShiftsWeek view="month" />
      </SectionCard>
    </ListShell>
  );
}
