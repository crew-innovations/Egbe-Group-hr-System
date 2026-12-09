import { useT } from '../i18n';
import { useSearchParams } from 'react-router-dom';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { MyShiftsWeek } from './MyShiftsWeek';

export function MeShifts() {
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'week' ? 'week' : 'month';

  function setView(next) {
    const nextParams = new URLSearchParams(params);
    if (next === 'week') nextParams.set('view', 'week');
    else nextParams.delete('view');
    setParams(nextParams, { replace: true });
  }

  return (
    <ListShell
      eyebrow={t('Operations')}
      title={t('My shifts')}
      lede={t('Week and month calendars — same assign/accept flow as HR. Pending shifts need your accept.')}
      tabs={[
        { value: 'month', label: t('Month') },
        { value: 'week', label: t('Week') },
      ]}
      tab={view}
      onTab={setView}
    >
      <SectionCard
        title={view === 'week' ? t('Week calendar') : t('Month calendar')}
        lede={t('Tap a shift for site map, pay, and accept or reject.')}
      >
        <MyShiftsWeek view={view} calendar />
      </SectionCard>
    </ListShell>
  );
}
