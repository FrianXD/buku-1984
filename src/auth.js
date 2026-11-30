import { db, newId, save } from './db.js';
import {
  hashPassword,
  newToken,
  safeEqual,
  sha256,
  verifyPassword,
} from './security.js';

const COOKIE_NAME = 'arsip_sesi';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_EVENTS = 5000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;

const failures = new Map();

function parseCookies(header = '') {
  const jar = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      jar[key] = decodeURIComponent(raw);
    } catch {
      jar[key] = raw;
    }
  }
  return jar;
}

function readToken(req) {
  return parseCookies(req.headers.cookie)[COOKIE_NAME] || null;
}

export function getSession(req) {
  const token = readToken(req);
  if (!token) return null;

  const tokenHash = sha256(token);
  const record = db.sessions.find((session) => session.tokenHash === tokenHash);
  if (!record) return null;

  if (Number(record.expiresAt) <= Date.now()) {
    db.sessions = db.sessions.filter((session) => session.tokenHash !== tokenHash);
    return null;
  }

  const user = db.users.find((candidate) => candidate.id === record.userId);
  if (!user) return null;

  return { user, csrf: record.csrf, token, session: record };
}

function sessionCookie(token, maxAgeSeconds) {
  const bits = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (process.env.COOKIE_SECURE === '1') bits.push('Secure');
  return bits.join('; ');
}

export async function createSession(res, user, req) {
  const oldToken = req ? readToken(req) : null;
  if (oldToken) {
    const oldHash = sha256(oldToken);
    db.sessions = db.sessions.filter((session) => session.tokenHash !== oldHash);
  }

  const now = Date.now();
  db.sessions = db.sessions.filter((session) => Number(session.expiresAt) > now);

  const token = newToken(32);
  const csrf = newToken(24);
  db.sessions.push({
    tokenHash: sha256(token),
    userId: user.id,
    csrf,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + SESSION_MS,
  });

  res.setHeader('Set-Cookie', sessionCookie(token, Math.floor(SESSION_MS / 1000)));
  await save();
  return { token, csrf };
}

export async function destroySession(req, res) {
  const token = readToken(req);
  if (token) {
    const tokenHash = sha256(token);
    db.sessions = db.sessions.filter((session) => session.tokenHash !== tokenHash);
  }
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  await save();
}

export function noteLogin(user) {
  user.lastLoginAt = new Date().toISOString();
  user.loginCount = Number(user.loginCount || 0) + 1;
}

export async function authenticate(username, password) {
  const lookup = String(username || '').trim().toLowerCase();
  if (!lookup || !password) return null;

  const user = db.users.find((candidate) => candidate.usernameLower === lookup);
  if (!user) {
    await verifyPassword(password, 'tidak-ada', '00'.repeat(64));
    return null;
  }

  const ok = await verifyPassword(password, user.salt, user.passwordHash);
  return ok ? user : null;
}

export async function createUser(username, password) {
  const { salt, hash } = await hashPassword(password);
  const now = new Date().toISOString();
  const user = {
    id: newId('u'),
    username,
    usernameLower: username.toLowerCase(),
    salt,
    passwordHash: hash,
    role: 'pengguna',
    createdAt: now,
    lastLoginAt: null,
    loginCount: 0,
  };
  db.users.push(user);
  return user;
}

export async function setPassword(user, password) {
  const { salt, hash } = await hashPassword(password);
  user.salt = salt;
  user.passwordHash = hash;
}

export function clientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) return String(forwarded).split(',')[0].trim();
  }
  return String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '') || 'lokal';
}

export function logEvent(type, req, user = null, extra = {}) {
  const event = {
    id: newId('ev'),
    type,
    userId: user?.id || null,
    username: user?.username || extra.username || '—',
    at: new Date().toISOString(),
    ip: req ? clientIp(req) : '—',
    ua: req ? String(req.headers['user-agent'] || '').slice(0, 300) : '',
  };
  db.events.unshift(event);
  if (db.events.length > MAX_EVENTS) db.events.length = MAX_EVENTS;
  return event;
}

export function originValid(req) {
  const host = req.headers.host;
  if (!host) return true;

  const candidate = req.headers.origin || req.headers.referer;
  if (!candidate) return true;

  try {
    return new URL(candidate).host === host;
  } catch {
    return false;
  }
}

export function csrfValid(req, session, token) {
  if (!session) return false;
  if (!originValid(req)) return false;
  return safeEqual(token, session.csrf);
}

function failureKey(ip, scope) {
  return `${scope}:${ip}`;
}

export function loginBlocked(ip, scope = 'umum') {
  const key = failureKey(ip, scope);
  const entry = failures.get(key);
  if (!entry) return false;
  const now = Date.now();
  entry.list = entry.list.filter((time) => now - time < WINDOW_MS);
  if (!entry.list.length) {
    failures.delete(key);
    return false;
  }
  return entry.list.length >= MAX_FAILURES;
}

export function noteLoginFailure(ip, scope = 'umum') {
  const key = failureKey(ip, scope);
  const now = Date.now();
  const entry = failures.get(key) || { list: [] };
  entry.list = entry.list.filter((time) => now - time < WINDOW_MS);
  entry.list.push(now);
  failures.set(key, entry);
}

export function clearLoginFailures(ip, scope = 'umum') {
  failures.delete(failureKey(ip, scope));
}
