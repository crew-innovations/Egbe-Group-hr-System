export function isoDays(offset) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function addMonths(iso, months) {
  if (!iso) return '';
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  date.setMonth(date.getMonth() + months);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function addDays(iso, days) {
  if (!iso) return '';
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const stepCatalog = [
  ['offer', 'Offer accepted'],
  ['documents', 'Documents collected'],
  ['permit', 'MOHRE work permit'],
  ['arrival', 'Entry and arrival'],
  ['medical', 'Medical fitness'],
  ['eid', 'Emirates ID biometrics'],
  ['contract', 'MOHRE contract registration'],
  ['visa', 'Residence visa'],
  ['insurance', 'Health insurance'],
  ['bank', 'WPS bank or exchange card'],
  ['accommodation', 'Accommodation and transport'],
  ['ppe', 'PPE issued'],
  ['induction', 'Safety and site induction'],
  ['policies', 'Policy acknowledgement'],
  ['supervisor', 'Supervisor assigned'],
  ['ready', 'Ready to deploy'],
];

const allSteps = stepCatalog.map(([key]) => key);
const standardGate = ['permit', 'contract', 'induction', 'ready'];

export const hireTypes = {
  overseas: { label: 'Overseas hire', steps: allSteps, gate: standardGate, skipExpiry: [] },
  transfer: { label: 'In-country transfer', steps: allSteps.filter((key) => key !== 'arrival'), gate: standardGate, skipExpiry: [] },
  partTime: { label: 'Part-time', steps: allSteps.filter((key) => key !== 'arrival' && key !== 'accommodation'), gate: standardGate, skipExpiry: [] },
  emirati: {
    label: 'Emirati',
    steps: ['offer', 'documents', 'eid', 'contract', 'insurance', 'bank', 'accommodation', 'ppe', 'induction', 'policies', 'supervisor', 'ready'],
    gate: ['contract', 'induction', 'ready'],
    skipExpiry: ['visa', 'permit'],
  },
  office: {
    label: 'Office staff',
    steps: ['offer', 'documents', 'contract', 'bank', 'policies', 'supervisor', 'ready'],
    gate: ['contract', 'policies', 'supervisor', 'ready'],
    skipExpiry: ['visa', 'eid', 'permit'],
  },
  gcc: { label: 'GCC national', steps: ['permit', 'ready'], gate: ['permit', 'ready'], skipExpiry: ['visa', 'eid'] },
};

const extraTick = {
  permit: ['pro'],
  arrival: ['pro'],
  medical: ['pro'],
  eid: ['pro'],
  contract: ['pro'],
  visa: ['pro'],
  bank: ['payroll'],
  induction: ['supervisor'],
};

export function stepLabel(key) {
  return stepCatalog.find(([step]) => step === key)?.[1] || key;
}

export function canTickStep(role, key) {
  if (role === 'administrator' || role === 'hr') return true;
  return (extraTick[key] || []).includes(role);
}

export function canSetHireType(role) {
  return role === 'administrator' || role === 'hr';
}

function stepDone(worker, key) {
  return Boolean((worker.steps || []).find((step) => step.key === key && step.done));
}

export function contractWindowOpen(worker) {
  const start = worker.contract?.contractStart || '';
  if (!start) return false;
  const today = isoDays(0);
  return today >= start && today <= addDays(start, 14);
}

export function readyAllowed(worker) {
  const type = hireTypes[worker.hireType];
  if (!type) return false;
  return type.gate.filter((key) => key !== 'ready').every((key) => {
    if (stepDone(worker, key)) return true;
    return key === 'contract' && contractWindowOpen(worker);
  });
}

export function onboardingState(worker) {
  const type = hireTypes[worker.hireType];
  const reasons = [];
  const warnings = [];
  if (!type) {
    return { reasons: ['Onboarding has not started.'], warnings, open: true, nextKey: '', done: 0, total: 0 };
  }
  let done = 0;
  let nextKey = '';
  for (const key of type.steps) {
    if (stepDone(worker, key)) done += 1;
    else if (!nextKey) nextKey = key;
  }
  for (const key of type.gate) {
    if (key === 'ready' || stepDone(worker, key)) continue;
    if (key === 'contract' && contractWindowOpen(worker)) {
      warnings.push('MOHRE contract is still inside the 14-day window.');
    } else {
      reasons.push(`${stepLabel(key)} is not ticked.`);
    }
  }
  if (!stepDone(worker, 'ready')) reasons.push('Ready to deploy is not ticked.');
  return { reasons, warnings, open: done < type.steps.length, nextKey, done, total: type.steps.length };
}

export function readinessOf(worker) {
  const today = isoDays(0);
  const immigration = worker.immigration || {};
  const contract = worker.contract || {};
  const pay = worker.pay || {};
  const skip = new Set(hireTypes[worker.hireType]?.skipExpiry || []);
  const reasons = [];
  if (!skip.has('visa') && (!immigration.visaExpiry || immigration.visaExpiry < today)) reasons.push('Visa is missing or expired.');
  if (!skip.has('eid') && (!immigration.eidExpiry || immigration.eidExpiry < today)) reasons.push('Emirates ID is missing or expired.');
  if (!skip.has('permit') && (!immigration.permitExpiry || immigration.permitExpiry < today)) reasons.push('Work permit is missing or expired.');
  if (!skip.has('passport') && !String(immigration.passportNo || '').trim()) reasons.push('Passport number is missing.');
  if (!skip.has('visa') && !String(immigration.visaNo || '').trim()) reasons.push('Visa number is missing.');
  if (!skip.has('eid') && !String(immigration.eidNo || '').trim()) reasons.push('Emirates ID number is missing.');
  if (!skip.has('permit') && !String(immigration.permitNo || '').trim()) reasons.push('Work permit number is missing.');
  if (pay.basic === '' || pay.basic === null || pay.basic === undefined) reasons.push('Basic salary is empty.');
  const onboarding = onboardingState(worker);
  reasons.push(...onboarding.reasons);

  const warnings = [...onboarding.warnings];
  if (contract.workModel === 'part-time' && contract.hoursWeek !== '' && Number(contract.hoursWeek) < 20) {
    warnings.push('Part-time is under 20 hours a week.');
  }
  if (contract.contractStart && contract.probationEnd && contract.probationEnd > addMonths(contract.contractStart, 6)) {
    warnings.push('Probation is longer than 6 months.');
  }
  if (contract.contractStart && contract.contractEnd && contract.contractEnd > addMonths(contract.contractStart, 36)) {
    warnings.push('Contract is longer than 3 years.');
  }
  if (pay.emirati && pay.basic !== '' && Number(pay.basic) < 6000) {
    warnings.push('Emirati basic salary is under AED 6,000.');
  }
  return { status: reasons.length ? 'blocked' : 'ready', reasons, warnings };
}

export function isScoped(user) {
  return Boolean(user?.caps?.siteScoped);
}

export function siteAllowed(site, allowed) {
  const name = String(site || '').trim().toLowerCase();
  if (!name) return false;
  return (allowed || []).some((item) => String(item).trim().toLowerCase() === name);
}

export function currentAssignment(placements) {
  const current = (placements || []).find((row) => row.status === 'current');
  if (!current) return '';
  return `${current.client} / ${current.site}`.replace(/\s+\/\s+$/, '').replace(/^\s*\/\s*/, '').trim();
}

const expiringFields = ['visaExpiry', 'eidExpiry', 'permitExpiry', 'passportExpiry', 'insuranceExpiry'];

export function daysUntil(date) {
  if (!date) return null;
  const today = new Date(`${isoDays(0)}T12:00:00`);
  const target = new Date(`${date}T12:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function expiryBand(date) {
  const days = daysUntil(date);
  if (days === null) return '';
  if (days < 0) return 'expired';
  if (days <= 7) return '7';
  if (days <= 30) return '30';
  if (days <= 60) return '60';
  if (days <= 90) return '90';
  return '';
}

export function isExpiring(worker) {
  const today = isoDays(0);
  const until = isoDays(90);
  const dates = [
    ...expiringFields.map((key) => worker.immigration?.[key]),
    worker.contract?.contractEnd,
  ];
  return dates.some((date) => date && date >= today && date <= until);
}
