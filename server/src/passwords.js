import { scryptSync, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

const ROUNDS = 12;

export function hashPassword(password) {
  return bcrypt.hash(password, ROUNDS);
}

function checkLegacy(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash || salt.startsWith('$2')) return false;
  const next = scryptSync(password, salt, 32);
  const previous = Buffer.from(hash, 'hex');
  if (next.length !== previous.length) return false;
  return timingSafeEqual(next, previous);
}

export async function checkPassword(password, stored) {
  const value = String(stored || '');
  if (value.startsWith('$2')) return bcrypt.compare(password, value);
  return checkLegacy(password, value);
}

export function isBcrypt(stored) {
  return String(stored || '').startsWith('$2');
}
