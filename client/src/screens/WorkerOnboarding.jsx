import { Link, Navigate, useParams } from 'react-router-dom';
import { OnboardingChecklist } from './OnboardingChecklist';

export function WorkerOnboarding() {
  const { id } = useParams();
  // Prefer the profile tab, but keep this route working for old links.
  if (id) {
    return <Navigate to={`/hr/workers/${id}?section=onboarding`} replace />;
  }
  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/onboarding">Onboarding</Link></p>
      <OnboardingChecklist workerId={id} />
    </section>
  );
}
