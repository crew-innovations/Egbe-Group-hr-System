/**
 * Offline smoke checks for docs crossmatch gates (Flows A–G enforcement points).
 * Run: node src/smoke-gates.mjs
 */
import { readinessOf, readyAllowed, hireTypes } from './rules.js';
import { isSummerMidday, money, moneyText } from './settings.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
  console.log('OK', msg);
}

// Flow C/D readiness gate shape
const blockedWorker = {
  hireType: 'office',
  immigration: {},
  contract: {},
  pay: {},
  steps: [],
};
const blocked = readinessOf(blockedWorker);
assert(blocked.status === 'blocked', 'incomplete worker is blocked');
assert(!readyAllowed(blockedWorker), 'incomplete worker not readyAllowed');

const readyWorker = {
  hireType: 'office',
  immigration: {},
  contract: { contractStart: '2020-01-01' },
  pay: { basic: '5000' },
  steps: hireTypes.office.steps.map((key) => ({ key, done: true })),
};
const ready = readinessOf(readyWorker);
assert(ready.status === 'ready', 'fully ticked office worker is ready');
assert(readyAllowed(readyWorker), 'fully ticked office worker readyAllowed');

// Flow E outdoor midday: 15 Jun–15 Sep
const settings = {
  summerMonths: [6, 7, 8, 9],
  summerMiddayStart: '12:30',
  summerMiddayEnd: '15:00',
};
assert(isSummerMidday('2026-06-14', '12:00', '14:00', settings) === false, 'Jun 14 outside ban window');
assert(isSummerMidday('2026-06-15', '12:00', '14:00', settings) === true, 'Jun 15 midday blocked');
assert(isSummerMidday('2026-09-15', '13:00', '16:00', settings) === true, 'Sep 15 midday blocked');
assert(isSummerMidday('2026-09-16', '13:00', '16:00', settings) === false, 'Sep 16 outside ban window');
assert(isSummerMidday('2026-07-01', '08:00', '12:00', settings) === false, 'morning July not blocked');

// Flow F money helpers
assert(moneyText(money(12.3)) === '12.30', 'moneyText formats');
assert(Object.keys(hireTypes).includes('gcc'), 'GCC hire type present');

console.log('\nSmoke gates passed (Flows C–F enforcement helpers).');
