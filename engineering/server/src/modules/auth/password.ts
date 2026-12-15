import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { BCRYPT_COST } from '../../config/constants';

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// No 0/O, 1/l/I: the Admin reads it out to the user.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
export function temporaryPassword(length = 10): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET.charAt(randomInt(ALPHABET.length));
  return out;
}

/** A real bcrypt hash of a random value: comparing against it costs the same as a real user. */
let dummyHash: string | undefined;
export async function timingSafeDummyCheck(plain: string): Promise<void> {
  dummyHash ??= await bcrypt.hash(temporaryPassword(24), BCRYPT_COST);
  await bcrypt.compare(plain, dummyHash);
}
