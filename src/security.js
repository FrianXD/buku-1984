import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = await scrypt(String(password), salt, KEY_LENGTH);
  return { salt, hash: hash.toString('hex') };
}

export async function verifyPassword(password, salt, expectedHex) {
  try {
    const actual = await scrypt(String(password), String(salt), KEY_LENGTH);
    const expected = Buffer.from(String(expectedHex), 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function newToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}
