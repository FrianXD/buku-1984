import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { hashPassword } from './security.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'arsip.json');

export const db = {
  version: 1,
  meta: { createdAt: null },
  users: [],
  books: [],
  entries: [],
  events: [],
  sessions: [],
};

let writeChain = Promise.resolve();

export function newId(prefix) {
  return `${prefix}_${randomUUID()}`;
}

export async function initDb() {
  await mkdir(DATA_DIR, { recursive: true });

  try {
    const raw = await readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    for (const key of ['users', 'books', 'entries', 'events', 'sessions']) {
      db[key] = Array.isArray(parsed[key]) ? parsed[key] : [];
    }
    if (parsed.meta && typeof parsed.meta === 'object') db.meta = parsed.meta;
    if (parsed.version) db.version = parsed.version;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw new Error(
        `Berkas data tidak bisa dibaca (${DB_FILE}): ${error.message}. ` +
          'Cadangkan lalu perbaiki berkas tersebut sebelum menjalankan ulang.',
      );
    }
  }

  if (!db.meta.createdAt) db.meta.createdAt = new Date().toISOString();

  let admin = db.users.find((user) => user.usernameLower === 'fabrian');
  if (!admin) {
    const { salt, hash } = await hashPassword(process.env.ADMIN_PASSWORD || 'fabrian');
    const now = new Date().toISOString();
    admin = {
      id: newId('u'),
      username: 'fabrian',
      usernameLower: 'fabrian',
      salt,
      passwordHash: hash,
      role: 'admin',
      createdAt: now,
      lastLoginAt: null,
      loginCount: 0,
    };
    db.users.push(admin);

    const nowIso = new Date().toISOString();
    db.books.push({
      id: newId('b'),
      title: 'BUKU PRIBADI FABRIAN',
      description: 'Arsip utama. Hanya pemiliknya yang bisa membuka dan menulis di sini.',
      ownerId: admin.id,
      visibility: 'private',
      createdBy: admin.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const nowMs = Date.now();
  db.sessions = db.sessions.filter((session) => Number(session.expiresAt) > nowMs);

  await save();
}

export function save() {
  if (!db.meta.createdAt) db.meta.createdAt = new Date().toISOString();
  const snapshot = JSON.stringify(db, null, 2);
  const file = DB_FILE;

  const task = writeChain.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, snapshot, { encoding: 'utf8', mode: 0o600 });
    await rename(temp, file);
  });

  writeChain = task.catch(() => {});
  return task;
}

export { DATA_DIR, DB_FILE };
