import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { db, initDb, newId, save, DB_FILE } from './src/db.js';
import {
  authenticate,
  clearLoginFailures,
  clientIp,
  createSession,
  createUser,
  csrfValid,
  destroySession,
  getSession,
  logEvent,
  loginBlocked,
  noteLogin,
  noteLoginFailure,
  originValid,
  setPassword,
} from './src/auth.js';
import { sha256 } from './src/security.js';
import {
  canEditEntry,
  canManageBook,
  canReadBook,
  canWriteBook,
  findBook,
  findEntry,
  userById,
} from './src/access.js';
import * as views from './src/views.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, 'public');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 1984);
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,24}$/;
const MAX_CONTENT = 500_000;

const OK_MESSAGES = {
  selamat: 'Arsipmu sudah dibuka. Selamat menulis.',
  simpan: 'Catatan tersimpan.',
  hapus: 'Catatan dihapus.',
  buku: 'Buku baru berhasil dibuat.',
  ubah: 'Perubahan berhasil disimpan.',
  hapus_buku: 'Buku beserta seluruh isinya telah dihapus.',
  sandi: 'Sandi diperbarui. Sesi lain telah dikeluarkan.',
};

const ERR_MESSAGES = {
  kosong: 'Catatan kosong tidak disimpan. Tulis sesuatu dahulu.',
  tidak: 'Data yang diminta tidak ditemukan.',
  akses: 'Kamu tidak memiliki akses ke bagian ini.',
  panjang: 'Catatan terlalu panjang. Maksimal 500.000 karakter.',
};

const STATIC_FILES = {
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/editor.js': ['editor.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml; charset=utf-8'],
};

await initDb();

function securityHeaders() {
  return {
    'Content-Security-Policy':
      "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}

function sendHtml(res, body, status = 200) {
  if (res.headersSent) return;
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendJson(res, payload, status = 200) {
  if (res.headersSent) return;
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function redirect(res, location, status = 303) {
  if (res.headersSent) return;
  res.writeHead(status, {
    ...securityHeaders(),
    Location: location,
    'Cache-Control': 'no-store',
  });
  res.end();
}

function fail(res, session, status, heading, message) {
  sendHtml(
    res,
    views.errorPage({
      user: session?.user || null,
      csrf: session?.csrf || '',
      status,
      heading,
      message,
    }),
    status,
  );
}

function failJson(res, status, message) {
  sendJson(res, { ok: false, error: message }, status);
}

async function readRaw(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error('Isi permintaan terlalu besar.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readForm(req, limit = 2_500_000) {
  return new URLSearchParams(await readRaw(req, limit));
}

async function readJson(req, limit = 1_500_000) {
  const raw = await readRaw(req, limit);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const error = new Error('Format JSON tidak valid.');
    error.status = 400;
    throw error;
  }
}

function safePath(value, fallback = '/') {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}

function messageFor(url) {
  return {
    ok: OK_MESSAGES[url.searchParams.get('ok')] || '',
    err: ERR_MESSAGES[url.searchParams.get('err')] || '',
  };
}

function requireUser(res, session, nextPath) {
  if (!session?.user) {
    redirect(res, `/masuk?next=${encodeURIComponent(safePath(nextPath))}`);
    return null;
  }
  return session.user;
}

function requireAdmin(res, session) {
  if (!session?.user || session.user.role !== 'admin') {
    redirect(res, '/admin');
    return null;
  }
  return session.user;
}

function verifyCsrf(req, res, session, token) {
  if (!session || !csrfValid(req, session, token)) {
    fail(
      res,
      session,
      403,
      'SESI TIDAK VALID',
      'Token keamanan tidak cocok atau sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.',
    );
    return false;
  }
  return true;
}

function cleanText(value, max = 1000) {
  return String(value ?? '').trim().slice(0, max);
}

function validVisibility(value) {
  return value === 'public' ? 'public' : 'private';
}

function validateBookInput(form) {
  const title = cleanText(form.get('title'), 120);
  const description = cleanText(form.get('description'), 1000);
  const visibility = validVisibility(form.get('visibility'));
  if (!title) return { error: 'Judul buku wajib diisi.', values: { title, description, visibility } };
  if (title.length < 2) return { error: 'Judul buku terlalu pendek.', values: { title, description, visibility } };
  return { title, description, visibility, values: { title, description, visibility } };
}

function defaultBookFor(user) {
  const now = new Date().toISOString();
  return {
    id: newId('b'),
    title: `BUKU PRIBADI ${user.username.toUpperCase()}`,
    description: 'Arsip pertama. Halaman ini menunggu kata-kata pertamamu.',
    ownerId: user.id,
    visibility: 'private',
    createdBy: user.id,
    createdAt: now,
    updatedAt: now,
  };
}

function dashboardData() {
  const now = Date.now();
  const users = [...db.users].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const books = [...db.books].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const events = db.events.slice(0, 8);

  const stats = {
    users: db.users.length,
    admins: db.users.filter((user) => user.role === 'admin').length,
    books: db.books.length,
    entries: db.entries.length,
    logins: db.events.filter((event) => event.type === 'masuk' || event.type === 'admin_masuk').length,
    failed: db.events.filter((event) => event.type === 'masuk_gagal').length,
    sessions: db.sessions.filter((session) => Number(session.expiresAt) > now).length,
  };

  const dayKey = (value) => {
    const date = new Date(value);
    return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  };
  const labels = new Intl.DateTimeFormat('id-ID', { day: 'numeric', timeZone: 'Asia/Jakarta' });
  const days = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const key = dayKey(Date.now() - offset * 24 * 60 * 60 * 1000);
    const instant = new Date(`${key}T12:00:00+07:00`);
    days.push({ key, label: labels.format(instant), count: 0, level: 0 });
  }
  for (const event of db.events) {
    if (event.type !== 'masuk' && event.type !== 'admin_masuk') continue;
    const key = dayKey(event.at);
    const day = days.find((item) => item.key === key);
    if (day) day.count += 1;
  }
  const max = Math.max(1, ...days.map((day) => day.count));
  for (const day of days) day.level = Math.min(10, Math.round((day.count / max) * 10));

  return {
    stats,
    events,
    users: users.slice(0, 5),
    books: books.slice(0, 5),
    activity: days,
  };
}

function logCounts() {
  const isLogin = (event) => event.type === 'masuk' || event.type === 'admin_masuk';
  return {
    semua: db.events.length,
    masuk: db.events.filter(isLogin).length,
    daftar: db.events.filter((event) => event.type === 'daftar').length,
    gagal: db.events.filter((event) => event.type === 'masuk_gagal').length,
    admin: db.events.filter((event) => String(event.type).startsWith('admin_')).length,
    keluar: db.events.filter((event) => event.type === 'keluar').length,
  };
}

function adminUsersData(q = '') {
  const needle = String(q).trim().toLowerCase();
  return [...db.users]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .filter((user) => !needle || user.usernameLower.includes(needle))
    .map((user) => ({
      user,
      bookCount: db.books.filter((book) => book.ownerId === user.id).length,
      entryCount: db.entries.filter((entry) => entry.authorId === user.id).length,
    }));
}

function renderAdminBooks(res, session, extra = {}) {
  const books = [...db.books].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const users = [...db.users].sort((a, b) => a.username.localeCompare(b.username));
  sendHtml(
    res,
    views.adminBooksPage({
      user: session.user,
      csrf: session.csrf,
      books,
      users,
      ...extra,
    }),
    extra.status || 200,
  );
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method || 'GET';
  const session = getSession(req);

  if (method === 'GET' && STATIC_FILES[pathname]) {
    const [file, type] = STATIC_FILES[pathname];
    try {
      const content = await readFile(path.join(PUBLIC_DIR, file));
      res.writeHead(200, {
        ...securityHeaders(),
        'Content-Type': type,
        'Cache-Control': 'no-cache',
      });
      res.end(content);
    } catch {
      fail(res, session, 404, 'BERKAS TIDAK DITEMUKAN', 'Aset yang diminta tidak tersedia.');
    }
    return;
  }

  if (method === 'GET' && pathname === '/') {
    sendHtml(res, views.landing({ user: session?.user || null, csrf: session?.csrf || '' }));
    return;
  }

  if (method === 'GET' && pathname === '/masuk') {
    if (session?.user) {
      redirect(res, session.user.role === 'admin' ? '/admin' : '/perpustakaan');
      return;
    }
    const next = safePath(url.searchParams.get('next') || '/perpustakaan');
    sendHtml(
      res,
      views.loginPage({
        user: null,
        csrf: '',
        username: '',
        next,
        error: '',
        blocked: false,
      }),
    );
    return;
  }

  if (method === 'POST' && pathname === '/masuk') {
    if (!originValid(req)) {
      fail(res, session, 403, 'ASAL PERMINTAAN DITOLAK', 'Permintaan masuk harus berasal dari situs ini.');
      return;
    }

    const form = await readForm(req);
    const username = cleanText(form.get('username'), 40);
    const password = String(form.get('password') || '');
    const next = safePath(form.get('next') || '/perpustakaan');
    const ip = clientIp(req);

    if (loginBlocked(ip, 'umum')) {
      sendHtml(
        res,
        views.loginPage({
          user: null,
          csrf: '',
          username,
          next,
          error: 'Terlalu banyak percobaan masuk. Tunggu 15 menit sebelum mencoba lagi.',
          blocked: true,
        }),
        429,
      );
      return;
    }

    if (!username || !password) {
      sendHtml(
        res,
        views.loginPage({
          user: null,
          csrf: '',
          username,
          next,
          error: 'Nama pengguna dan sandi wajib diisi.',
        }),
        400,
      );
      return;
    }

    const user = await authenticate(username, password);
    if (!user) {
      noteLoginFailure(ip, 'umum');
      logEvent('masuk_gagal', req, null, { username });
      await save();
      sendHtml(
        res,
        views.loginPage({
          user: null,
          csrf: '',
          username,
          next,
          error: 'Nama pengguna atau sandi tidak cocok.',
        }),
        401,
      );
      return;
    }

    clearLoginFailures(ip, 'umum');
    noteLogin(user);
    logEvent('masuk', req, user);
    await createSession(res, user, req);
    redirect(res, user.role === 'admin' ? '/admin' : next);
    return;
  }

  if (method === 'GET' && pathname === '/daftar') {
    if (session?.user) {
      redirect(res, session.user.role === 'admin' ? '/admin' : '/perpustakaan');
      return;
    }
    sendHtml(res, views.registerPage({ user: null, csrf: '', username: '', error: '', blocked: false }));
    return;
  }

  if (method === 'POST' && pathname === '/daftar') {
    if (!originValid(req)) {
      fail(res, session, 403, 'ASAL PERMINTAAN DITOLAK', 'Pendaftaran harus dilakukan dari situs ini.');
      return;
    }

    const form = await readForm(req);
    const username = cleanText(form.get('username'), 24);
    const password = String(form.get('password') || '');
    const password2 = String(form.get('password2') || '');
    const ip = clientIp(req);

    if (loginBlocked(ip, 'umum')) {
      sendHtml(
        res,
        views.registerPage({
          user: null,
          csrf: '',
          username,
          error: 'Terlalu banyak percobaan. Tunggu 15 menit sebelum mencoba lagi.',
          blocked: true,
        }),
        429,
      );
      return;
    }

    let error = '';
    if (!USERNAME_RE.test(username)) {
      error = 'Nama pengguna harus 3–24 karakter: huruf, angka, titik, garis bawah, atau tanda hubung.';
    } else if (password.length < 6) {
      error = 'Sandi minimal 6 karakter.';
    } else if (password.length > 200) {
      error = 'Sandi terlalu panjang.';
    } else if (password !== password2) {
      error = 'Ulangi sandi dengan benar.';
    } else if (db.users.some((candidate) => candidate.usernameLower === username.toLowerCase())) {
      error = 'Nama pengguna itu sudah dipakai. Pilih yang lain.';
    }

    if (error) {
      sendHtml(
        res,
        views.registerPage({ user: null, csrf: '', username, error }),
        400,
      );
      return;
    }

    const user = await createUser(username, password);

    // Cegah balapan pendaftaran dengan nama yang sama.
    if (db.users.filter((candidate) => candidate.usernameLower === user.usernameLower).length > 1) {
      db.users = db.users.filter((candidate) => candidate.id !== user.id);
      sendHtml(
        res,
        views.registerPage({
          user: null,
          csrf: '',
          username,
          error: 'Nama pengguna itu baru saja dipakai. Coba nama lain.',
        }),
        409,
      );
      return;
    }

    db.books.push(defaultBookFor(user));
    noteLogin(user);
    logEvent('daftar', req, user);
    await createSession(res, user, req);
    redirect(res, '/perpustakaan?ok=selamat');
    return;
  }

  if (method === 'POST' && pathname === '/keluar') {
    if (!session) {
      redirect(res, '/');
      return;
    }
    const form = await readForm(req, 10_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;
    logEvent('keluar', req, session.user);
    await destroySession(req, res);
    redirect(res, '/');
    return;
  }

  if (method === 'GET' && pathname === '/perpustakaan') {
    const user = requireUser(res, session, '/perpustakaan');
    if (!user) return;
    const { ok, err } = messageFor(url);
    sendHtml(res, views.libraryPage({ user, csrf: session.csrf, ok, err }));
    return;
  }

  if (method === 'GET' && pathname === '/buku/baru') {
    const user = requireUser(res, session, '/buku/baru');
    if (!user) return;
    sendHtml(res, views.newBookPage({ user, csrf: session.csrf }));
    return;
  }

  if (method === 'POST' && pathname === '/buku/baru') {
    const user = requireUser(res, session, '/buku/baru');
    if (!user) return;
    const form = await readForm(req, 20_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const result = validateBookInput(form);
    if (result.error) {
      sendHtml(
        res,
        views.newBookPage({ user, csrf: session.csrf, error: result.error, values: result.values }),
        400,
      );
      return;
    }

    const now = new Date().toISOString();
    const book = {
      id: newId('b'),
      title: result.title,
      description: result.description,
      ownerId: user.id,
      visibility: result.visibility,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.books.push(book);
    await save();
    redirect(res, `/buku/${book.id}?ok=buku`);
    return;
  }

  const bookMatch = pathname.match(/^\/buku\/([\w-]+)$/);
  if (method === 'GET' && bookMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const book = findBook(bookMatch[1]);
    if (!book || !canReadBook(user, book)) {
      fail(res, session, 404, 'ARSIP TIDAK DITEMUKAN', 'Buku ini tidak ada, atau bukan untukmu.');
      return;
    }
    const { ok, err } = messageFor(url);
    sendHtml(res, views.bookPage({ user, csrf: session.csrf, book, ok, err }));
    return;
  }

  const writeMatch = pathname.match(/^\/buku\/([\w-]+)\/tulis$/);
  if (method === 'GET' && writeMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const book = findBook(writeMatch[1]);
    if (!book) {
      fail(res, session, 404, 'ARSIP TIDAK DITEMUKAN', 'Buku ini tidak ada.');
      return;
    }
    if (!canWriteBook(user, book)) {
      fail(res, session, 403, 'ARSIP TERKUNCI', 'Hanya pemilik buku ini yang dapat menulis di sini.');
      return;
    }
    sendHtml(res, views.writePage({ user, csrf: session.csrf, book }));
    return;
  }

  if (method === 'POST' && writeMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const form = await readForm(req);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const book = findBook(writeMatch[1]);
    if (!book) {
      fail(res, session, 404, 'ARSIP TIDAK DITEMUKAN', 'Buku ini tidak ada.');
      return;
    }
    if (!canWriteBook(user, book)) {
      fail(res, session, 403, 'ARSIP TERKUNCI', 'Hanya pemilik buku ini yang dapat menulis di sini.');
      return;
    }

    const title = cleanText(form.get('title'), 200);
    const content = String(form.get('content') || '');
    const entryId = cleanText(form.get('entryId'), 80);

    if (content.length > MAX_CONTENT) {
      fail(res, session, 400, 'CATATAN TERLALU PANJANG', 'Batas maksimal satu catatan adalah 500.000 karakter.');
      return;
    }

    if (!title && !content.trim() && !entryId) {
      redirect(res, `/buku/${book.id}/tulis?err=kosong`);
      return;
    }

    let entry = null;
    if (entryId) {
      entry = findEntry(entryId);
      if (!entry || entry.bookId !== book.id || !canEditEntry(user, entry)) {
        fail(res, session, 403, 'TIDAK BISA MENYIMPAN', 'Catatan ini tidak dapat diubah olehmu.');
        return;
      }
    }

    const now = new Date().toISOString();
    if (entry) {
      entry.title = title;
      entry.content = content;
      entry.updatedAt = now;
    } else {
      entry = {
        id: newId('e'),
        bookId: book.id,
        authorId: user.id,
        title,
        content,
        createdAt: now,
        updatedAt: now,
      };
      db.entries.push(entry);
    }
    book.updatedAt = now;
    await save();
    redirect(res, `/entri/${entry.id}?ok=simpan`);
    return;
  }

  const settingsMatch = pathname.match(/^\/buku\/([\w-]+)\/ubah$/);
  if (method === 'GET' && settingsMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const book = findBook(settingsMatch[1]);
    if (!book || !canReadBook(user, book)) {
      fail(res, session, 404, 'ARSIP TIDAK DITEMUKAN', 'Buku ini tidak ada, atau bukan untukmu.');
      return;
    }
    if (!canManageBook(user, book)) {
      fail(res, session, 403, 'ARSIP TERKUNCI', 'Hanya pemilik buku ini yang dapat mengubah pengaturannya.');
      return;
    }
    sendHtml(res, views.bookSettingsPage({ user, csrf: session.csrf, book }));
    return;
  }

  if (method === 'POST' && settingsMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const form = await readForm(req, 20_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const book = findBook(settingsMatch[1]);
    if (!book || !canManageBook(user, book)) {
      fail(res, session, 403, 'ARSIP TERKUNCI', 'Kamu tidak dapat mengubah buku ini.');
      return;
    }

    const result = validateBookInput(form);
    if (result.error) {
      sendHtml(
        res,
        views.bookSettingsPage({
          user,
          csrf: session.csrf,
          book,
          error: result.error,
          values: result.values,
        }),
        400,
      );
      return;
    }

    book.title = result.title;
    book.description = result.description;
    book.visibility = result.visibility;
    await save();
    redirect(res, `/buku/${book.id}?ok=ubah`);
    return;
  }

  const deleteBookMatch = pathname.match(/^\/buku\/([\w-]+)\/hapus$/);
  if (method === 'POST' && deleteBookMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const form = await readForm(req, 10_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const book = findBook(deleteBookMatch[1]);
    if (!book || !canManageBook(user, book)) {
      fail(res, session, 403, 'ARSIP TERKUNCI', 'Kamu tidak dapat menghapus buku ini.');
      return;
    }

    const index = db.books.findIndex((item) => item.id === book.id);
    if (index >= 0) db.books.splice(index, 1);
    db.entries = db.entries.filter((entry) => entry.bookId !== book.id);
    if (user.role === 'admin') logEvent('admin_buku_hapus', req, user);
    await save();
    redirect(res, '/perpustakaan?ok=hapus_buku');
    return;
  }

  const entryMatch = pathname.match(/^\/entri\/([\w-]+)$/);
  if (method === 'GET' && entryMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const entry = findEntry(entryMatch[1]);
    const book = entry ? findBook(entry.bookId) : null;
    if (!entry || !book || !canReadBook(user, book)) {
      fail(res, session, 404, 'LEMBAR TIDAK DITEMUKAN', 'Catatan ini tidak ada, atau bukan untukmu.');
      return;
    }
    const { ok, err } = messageFor(url);
    sendHtml(res, views.entryPage({ user, csrf: session.csrf, book, entry, ok, err }));
    return;
  }

  const entryEditMatch = pathname.match(/^\/entri\/([\w-]+)\/ubah$/);
  if (method === 'GET' && entryEditMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const entry = findEntry(entryEditMatch[1]);
    const book = entry ? findBook(entry.bookId) : null;
    if (!entry || !book || !canReadBook(user, book)) {
      fail(res, session, 404, 'LEMBAR TIDAK DITEMUKAN', 'Catatan ini tidak ada, atau bukan untukmu.');
      return;
    }
    if (!canEditEntry(user, entry)) {
      fail(res, session, 403, 'LEMBAR TERKUNCI', 'Catatan ini bukan milikmu.');
      return;
    }
    sendHtml(res, views.writePage({ user, csrf: session.csrf, book, entry }));
    return;
  }

  if (method === 'POST' && entryEditMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const form = await readForm(req);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const entry = findEntry(entryEditMatch[1]);
    const book = entry ? findBook(entry.bookId) : null;
    if (!entry || !book) {
      fail(res, session, 404, 'LEMBAR TIDAK DITEMUKAN', 'Catatan ini tidak ada.');
      return;
    }
    if (!canEditEntry(user, entry)) {
      fail(res, session, 403, 'LEMBAR TERKUNCI', 'Catatan ini bukan milikmu.');
      return;
    }

    const title = cleanText(form.get('title'), 200);
    const content = String(form.get('content') || '');
    if (content.length > MAX_CONTENT) {
      fail(res, session, 400, 'CATATAN TERLALU PANJANG', 'Batas maksimal satu catatan adalah 500.000 karakter.');
      return;
    }
    if (!title && !content.trim()) {
      redirect(res, `/entri/${entry.id}/ubah?err=kosong`);
      return;
    }

    const now = new Date().toISOString();
    entry.title = title;
    entry.content = content;
    entry.updatedAt = now;
    if (book) book.updatedAt = now;
    await save();
    redirect(res, `/entri/${entry.id}?ok=simpan`);
    return;
  }

  const entryDeleteMatch = pathname.match(/^\/entri\/([\w-]+)\/hapus$/);
  if (method === 'POST' && entryDeleteMatch) {
    const user = requireUser(res, session, pathname);
    if (!user) return;
    const form = await readForm(req, 10_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const entry = findEntry(entryDeleteMatch[1]);
    const book = entry ? findBook(entry.bookId) : null;
    if (!entry || !book) {
      fail(res, session, 404, 'LEMBAR TIDAK DITEMUKAN', 'Catatan ini tidak ada.');
      return;
    }
    if (!canEditEntry(user, entry)) {
      fail(res, session, 403, 'LEMBAR TERKUNCI', 'Catatan ini bukan milikmu.');
      return;
    }

    db.entries = db.entries.filter((item) => item.id !== entry.id);
    book.updatedAt = new Date().toISOString();
    if (user.role === 'admin') logEvent('admin_entri_hapus', req, user);
    await save();

    const destination = safePath(form.get('kembali'), `/buku/${book.id}?ok=hapus`);
    redirect(res, destination);
    return;
  }

  if (method === 'GET' && pathname === '/akun') {
    const user = requireUser(res, session, '/akun');
    if (!user) return;
    const { ok, err } = messageFor(url);
    const events = db.events.filter((event) => event.userId === user.id).slice(0, 20);
    const now = Date.now();
    const stats = {
      books: db.books.filter((book) => book.ownerId === user.id).length,
      entries: db.entries.filter((entry) => entry.authorId === user.id).length,
      sessions: db.sessions.filter((item) => item.userId === user.id && Number(item.expiresAt) > now).length,
    };
    sendHtml(res, views.accountPage({ user, csrf: session.csrf, events, stats, ok, err }));
    return;
  }

  if (method === 'POST' && pathname === '/akun/sandi') {
    const user = requireUser(res, session, '/akun');
    if (!user) return;
    const form = await readForm(req, 20_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const current = String(form.get('current') || '');
    const password = String(form.get('password') || '');
    const password2 = String(form.get('password2') || '');

    const okCurrent = await authenticate(user.username, current);
    let error = '';
    if (!okCurrent) error = 'Sandi sekarang tidak cocok.';
    else if (password.length < 6) error = 'Sandi baru minimal 6 karakter.';
    else if (password.length > 200) error = 'Sandi baru terlalu panjang.';
    else if (password !== password2) error = 'Ulangi sandi baru dengan benar.';

    if (error) {
      const events = db.events.filter((event) => event.userId === user.id).slice(0, 20);
      const now = Date.now();
      const stats = {
        books: db.books.filter((book) => book.ownerId === user.id).length,
        entries: db.entries.filter((entry) => entry.authorId === user.id).length,
        sessions: db.sessions.filter((item) => item.userId === user.id && Number(item.expiresAt) > now).length,
      };
      sendHtml(
        res,
        views.accountPage({ user, csrf: session.csrf, events, stats, error }),
        400,
      );
      return;
    }

    await setPassword(user, password);
    db.sessions = db.sessions.filter(
      (item) => item.userId !== user.id || item.tokenHash === sha256(session.token),
    );
    logEvent('sandi_ubah', req, user);
    await save();
    redirect(res, '/akun?ok=sandi');
    return;
  }

  if (method === 'POST' && pathname === '/api/entri') {
    if (!session?.user) {
      failJson(res, 401, 'Sesi tidak ditemukan. Masuk kembali.');
      return;
    }
    if (!originValid(req)) {
      failJson(res, 403, 'Asal permintaan ditolak.');
      return;
    }
    if (!csrfValid(req, session, req.headers['x-csrf-token'])) {
      failJson(res, 403, 'Token keamanan tidak cocok.');
      return;
    }

    const body = await readJson(req);
    const book = findBook(String(body.bookId || ''));
    if (!book) {
      failJson(res, 404, 'Buku tidak ditemukan.');
      return;
    }
    if (!canWriteBook(session.user, book)) {
      failJson(res, 403, 'Kamu tidak dapat menulis di buku ini.');
      return;
    }

    const title = cleanText(body.title, 200);
    const content = String(body.content || '');
    const entryId = String(body.entryId || '');
    if (content.length > MAX_CONTENT) {
      failJson(res, 400, 'Catatan terlalu panjang (maksimal 500.000 karakter).');
      return;
    }
    if (!title && !content.trim() && !entryId) {
      failJson(res, 400, 'Catatan masih kosong.');
      return;
    }

    let entry = null;
    if (entryId) {
      entry = findEntry(entryId);
      if (!entry || entry.bookId !== book.id || !canEditEntry(session.user, entry)) {
        failJson(res, 403, 'Catatan ini tidak dapat diubah olehmu.');
        return;
      }
    }

    const now = new Date().toISOString();
    if (entry) {
      entry.title = title;
      entry.content = content;
      entry.updatedAt = now;
    } else {
      entry = {
        id: newId('e'),
        bookId: book.id,
        authorId: session.user.id,
        title,
        content,
        createdAt: now,
        updatedAt: now,
      };
      db.entries.push(entry);
    }
    book.updatedAt = now;
    await save();

    const time = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Jakarta',
    }).format(new Date());

    sendJson(res, { ok: true, id: entry.id, updatedAt: now, savedAt: `${time} WIB` });
    return;
  }

  if (method === 'GET' && pathname === '/admin') {
    if (!session?.user || session.user.role !== 'admin') {
      sendHtml(
        res,
        views.adminLoginPage({
          user: session?.user || null,
          csrf: session?.csrf || '',
          error: '',
          username: '',
          blocked: false,
        }),
      );
      return;
    }
    const { ok, err } = messageFor(url);
    sendHtml(
      res,
      views.adminDashboardPage({
        user: session.user,
        csrf: session.csrf,
        ...dashboardData(),
        ok,
        err,
      }),
    );
    return;
  }

  if (method === 'POST' && pathname === '/admin/masuk') {
    if (!originValid(req)) {
      fail(res, session, 403, 'ASAL PERMINTAAN DITOLAK', 'Permintaan masuk harus berasal dari situs ini.');
      return;
    }
    const form = await readForm(req);
    const username = cleanText(form.get('username'), 40);
    const password = String(form.get('password') || '');
    const ip = clientIp(req);

    if (loginBlocked(ip, 'admin')) {
      sendHtml(
        res,
        views.adminLoginPage({
          user: session?.user || null,
          csrf: session?.csrf || '',
          error: 'Terlalu banyak percobaan. Akses admin diblokir sementara.',
          username,
          blocked: true,
        }),
        429,
      );
      return;
    }

    const user = await authenticate(username, password);
    if (!user || user.role !== 'admin') {
      noteLoginFailure(ip, 'admin');
      logEvent('masuk_gagal', req, null, { username: username || '—' });
      await save();
      sendHtml(
        res,
        views.adminLoginPage({
          user: session?.user || null,
          csrf: session?.csrf || '',
          error: 'Kredensial administrator tidak cocok.',
          username,
        }),
        401,
      );
      return;
    }

    clearLoginFailures(ip, 'admin');
    noteLogin(user);
    logEvent('admin_masuk', req, user);
    await createSession(res, user, req);
    redirect(res, '/admin');
    return;
  }

  if (method === 'POST' && pathname === '/admin/keluar') {
    if (!session) {
      redirect(res, '/admin');
      return;
    }
    const form = await readForm(req, 10_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;
    logEvent('keluar', req, session.user);
    await destroySession(req, res);
    redirect(res, '/admin');
    return;
  }

  if (method === 'GET' && pathname === '/admin/pengguna') {
    if (!requireAdmin(res, session)) return;
    const q = cleanText(url.searchParams.get('q'), 40);
    sendHtml(
      res,
      views.adminUsersPage({
        user: session.user,
        csrf: session.csrf,
        rows: adminUsersData(q),
        q,
      }),
    );
    return;
  }

  const adminUserMatch = pathname.match(/^\/admin\/pengguna\/([\w-]+)$/);
  if (method === 'GET' && adminUserMatch) {
    if (!requireAdmin(res, session)) return;
    const target = userById(adminUserMatch[1]);
    if (!target) {
      fail(res, session, 404, 'AKUN TIDAK DITEMUKAN', 'Akun yang diminta tidak ada.');
      return;
    }
    const books = db.books
      .filter((book) => book.ownerId === target.id)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const entryCount = db.entries.filter((entry) => entry.authorId === target.id).length;
    const events = db.events.filter((event) => event.userId === target.id).slice(0, 50);
    const now = Date.now();
    const sessionCount = db.sessions.filter(
      (item) => item.userId === target.id && Number(item.expiresAt) > now,
    ).length;
    sendHtml(
      res,
      views.adminUserPage({
        user: session.user,
        csrf: session.csrf,
        target,
        books,
        entryCount,
        events,
        sessionCount,
      }),
    );
    return;
  }

  if (method === 'GET' && pathname === '/admin/log') {
    if (!requireAdmin(res, session)) return;
    const allowed = new Set(['semua', 'masuk', 'daftar', 'gagal', 'admin', 'keluar']);
    const requested = url.searchParams.get('jenis') || 'semua';
    const jenis = allowed.has(requested) ? requested : 'semua';
    const filters = {
      semua: () => true,
      masuk: (event) => event.type === 'masuk' || event.type === 'admin_masuk',
      daftar: (event) => event.type === 'daftar',
      gagal: (event) => event.type === 'masuk_gagal',
      admin: (event) => String(event.type).startsWith('admin_'),
      keluar: (event) => event.type === 'keluar',
    };
    const events = db.events.filter(filters[jenis]).slice(0, 300);
    sendHtml(
      res,
      views.adminLogPage({
        user: session.user,
        csrf: session.csrf,
        events,
        jenis,
        counts: logCounts(),
      }),
    );
    return;
  }

  if (method === 'GET' && pathname === '/admin/buku') {
    if (!requireAdmin(res, session)) return;
    const { ok, err } = messageFor(url);
    renderAdminBooks(res, session, { ok, err });
    return;
  }

  if (method === 'POST' && pathname === '/admin/buku') {
    if (!requireAdmin(res, session)) return;
    const form = await readForm(req, 20_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;

    const result = validateBookInput(form);
    let ownerId = cleanText(form.get('ownerId'), 80);
    if (ownerId && !userById(ownerId)) {
      result.error = 'Pemilik yang dipilih tidak ditemukan.';
    }
    if (!ownerId) ownerId = null;

    if (result.error) {
      renderAdminBooks(res, session, {
        error: result.error,
        values: { ...result.values, ownerId: ownerId || '' },
        status: 400,
      });
      return;
    }

    const now = new Date().toISOString();
    db.books.push({
      id: newId('b'),
      title: result.title,
      description: result.description,
      ownerId,
      visibility: result.visibility,
      createdBy: session.user.id,
      createdAt: now,
      updatedAt: now,
    });
    logEvent('admin_buku_tambah', req, session.user);
    await save();
    redirect(res, '/admin/buku?ok=buku');
    return;
  }

  const adminBookMatch = pathname.match(/^\/admin\/buku\/([\w-]+)$/);
  if (method === 'GET' && adminBookMatch) {
    if (!requireAdmin(res, session)) return;
    const book = findBook(adminBookMatch[1]);
    if (!book) {
      fail(res, session, 404, 'BUKU TIDAK DITEMUKAN', 'Buku yang diminta tidak ada.');
      return;
    }
    const entries = db.entries
      .filter((entry) => entry.bookId === book.id)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const users = [...db.users].sort((a, b) => a.username.localeCompare(b.username));
    const { ok, err } = messageFor(url);
    sendHtml(
      res,
      views.adminBookPage({
        user: session.user,
        csrf: session.csrf,
        book,
        entries,
        users,
        ok,
        err,
      }),
    );
    return;
  }

  const adminBookEditMatch = pathname.match(/^\/admin\/buku\/([\w-]+)\/ubah$/);
  if (method === 'POST' && adminBookEditMatch) {
    if (!requireAdmin(res, session)) return;
    const form = await readForm(req, 20_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;
    const book = findBook(adminBookEditMatch[1]);
    if (!book) {
      fail(res, session, 404, 'BUKU TIDAK DITEMUKAN', 'Buku yang diminta tidak ada.');
      return;
    }

    const result = validateBookInput(form);
    let ownerId = cleanText(form.get('ownerId'), 80);
    if (ownerId && !userById(ownerId)) {
      result.error = 'Pemilik yang dipilih tidak ditemukan.';
    }
    if (!ownerId) ownerId = null;

    if (result.error) {
      const entries = db.entries
        .filter((entry) => entry.bookId === book.id)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const users = [...db.users].sort((a, b) => a.username.localeCompare(b.username));
      sendHtml(
        res,
        views.adminBookPage({
          user: session.user,
          csrf: session.csrf,
          book,
          entries,
          users,
          error: result.error,
          values: { ...result.values, ownerId: ownerId || '', visibility: result.visibility },
        }),
        400,
      );
      return;
    }

    book.title = result.title;
    book.description = result.description;
    book.ownerId = ownerId;
    book.visibility = result.visibility;
    logEvent('admin_buku_ubah', req, session.user);
    await save();
    redirect(res, `/admin/buku/${book.id}?ok=ubah`);
    return;
  }

  const adminBookDeleteMatch = pathname.match(/^\/admin\/buku\/([\w-]+)\/hapus$/);
  if (method === 'POST' && adminBookDeleteMatch) {
    if (!requireAdmin(res, session)) return;
    const form = await readForm(req, 10_000);
    if (!verifyCsrf(req, res, session, form.get('_csrf'))) return;
    const book = findBook(adminBookDeleteMatch[1]);
    if (!book) {
      fail(res, session, 404, 'BUKU TIDAK DITEMUKAN', 'Buku yang diminta tidak ada.');
      return;
    }
    db.books = db.books.filter((item) => item.id !== book.id);
    db.entries = db.entries.filter((entry) => entry.bookId !== book.id);
    logEvent('admin_buku_hapus', req, session.user);
    await save();
    redirect(res, '/admin/buku?ok=hapus_buku');
    return;
  }

  fail(res, session, 404, 'ARSIP TIDAK DITEMUKAN', 'Halaman yang kamu cari tidak ada di arsip ini.');
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (error) {
    console.error('[arsip] kesalahan:', error);
    const status = Number(error.status) || 500;
    const session = getSession(req);
    if (req.url?.startsWith('/api/')) {
      failJson(res, status, status === 413 ? 'Isi permintaan terlalu besar.' : 'Terjadi kesalahan pada server.');
    } else if (status === 413) {
      fail(res, session, 413, 'TERLALU BESAR', 'Isi permintaan melebihi batas yang diizinkan.');
    } else {
      fail(res, session, status, 'SISTEM BERHENTI', 'Terjadi kesalahan internal. Coba lagi sebentar lagi.');
    }
  }
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log('');
  console.log('  ┌──────────────────────────────────────────────┐');
  console.log('  │  ARSIP PRIBADI 1984 — SISTEM AKTIF           │');
  console.log('  └──────────────────────────────────────────────┘');
  console.log(`  Situs   : http://${shown}:${PORT}`);
  console.log(`  Admin   : http://${shown}:${PORT}/admin`);
  console.log('  Kredensial awal admin: fabrian / fabrian');
  console.log('  Ubah sandi admin setelah masuk pertama kali.');
  console.log(`  Data    : ${DB_FILE}`);
  console.log('');
});

async function shutdown() {
  try {
    await save();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
