import { db } from './db.js';
import {
  canEditEntry,
  canManageBook,
  canReadBook,
  canWriteBook,
  userById,
  visibleBooks,
} from './access.js';

const TZ = 'Asia/Jakarta';

const fmtLong = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: TZ,
});
const fmtShort = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: TZ,
});
const fmtTimeOnly = new Intl.DateTimeFormat('id-ID', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TZ,
});
const fmtDateTime = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TZ,
});
const fmtDay = new Intl.DateTimeFormat('id-ID', { day: '2-digit', timeZone: TZ });
const fmtMonthYear = new Intl.DateTimeFormat('id-ID', {
  month: 'short',
  year: 'numeric',
  timeZone: TZ,
});

const EVENT_LABELS = {
  masuk: 'MASUK',
  masuk_gagal: 'AKSES GAGAL',
  daftar: 'DAFTAR',
  keluar: 'KELUAR',
  admin_masuk: 'ADMIN MASUK',
  admin_buku_tambah: 'BUKU DIBUAT',
  admin_buku_ubah: 'BUKU DIUBAH',
  admin_buku_hapus: 'BUKU DIHAPUS',
  admin_entri_hapus: 'CATATAN DIHAPUS',
  sandi_ubah: 'SANDI DIUBAH',
};

export function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function safeDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateLong(value) {
  const date = safeDate(value);
  return date ? fmtLong.format(date) : '—';
}

function dateShort(value) {
  const date = safeDate(value);
  return date ? fmtShort.format(date) : '—';
}

function timeOnly(value) {
  const date = safeDate(value);
  return date ? fmtTimeOnly.format(date) : '—';
}

function dateTime(value) {
  const date = safeDate(value);
  return date ? fmtDateTime.format(date) : '—';
}

function wordCount(text = '') {
  const trimmed = String(text).trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function excerpt(text = '', limit = 160) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  if (!flat) return 'Belum ada isi.';
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

function csrfField(csrf) {
  return `<input type="hidden" name="_csrf" value="${esc(csrf || '')}">`;
}

function stamp(text, extra = '') {
  return `<span class="stamp ${extra}" aria-hidden="true">${esc(text)}</span>`;
}

function emblem(extra = '') {
  return `<svg class="emblem ${extra}" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <rect x="1.5" y="1.5" width="37" height="37" fill="none" stroke="currentColor" stroke-width="1.4"/>
    <path d="M6 20c4.2-6.4 9-9.5 14-9.5S30 13.6 34 20c-4 6.4-8.7 9.5-14 9.5S10.2 26.4 6 20Z" fill="none" stroke="currentColor" stroke-width="1.4"/>
    <circle cx="20" cy="20" r="5" fill="none" stroke="currentColor" stroke-width="1.4"/>
    <circle cx="20" cy="20" r="1.8" fill="currentColor"/>
  </svg>`;
}

function ownerName(book) {
  if (!book.ownerId) return 'TANPA PEMILIK';
  const owner = userById(book.ownerId);
  return owner ? owner.username.toUpperCase() : 'TIDAK DIKENAL';
}

function bookNo(book) {
  const raw = String(book.id).replace(/^b_/, '');
  return raw.slice(0, 8).toUpperCase();
}

function entryNo(entry) {
  const raw = String(entry.id).replace(/^e_/, '');
  return raw.slice(0, 8).toUpperCase();
}

function visibilityBadge(book) {
  return book.visibility === 'public'
    ? '<span class="badge">PUBLIK</span>'
    : '<span class="badge badge-dim">PRIBADI</span>';
}

function roleBadge(user) {
  return user.role === 'admin'
    ? '<span class="badge badge-solid">ADMIN</span>'
    : '<span class="badge">PENGGUNA</span>';
}

function eventLabel(type) {
  return EVENT_LABELS[type] || String(type).replace(/_/g, ' ').toUpperCase();
}

function eventBadge(type) {
  let variant = '';
  if (type === 'masuk' || type === 'admin_masuk') variant = 'badge-solid';
  else if (type === 'masuk_gagal') variant = 'badge-dashed';
  else if (type.startsWith('admin_')) variant = 'badge-outline';
  return `<span class="badge ${variant}">${esc(eventLabel(type))}</span>`;
}

function deviceLabel(ua) {
  if (!ua) return '—';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl\//i.test(ua)
              ? 'Terminal'
              : 'Peramban';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(ua)
        ? 'iOS'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Lainnya';
  return `${browser} / ${os}`;
}

function avatar(name, extra = '') {
  const letter = String(name || '?').trim().charAt(0).toUpperCase() || '?';
  return `<span class="avatar ${extra}" aria-hidden="true">${esc(letter)}</span>`;
}

function notice(ok, err) {
  if (ok) {
    return `<div class="notice" role="status"><span class="notice-mark">OK</span><span>${esc(ok)}</span></div>`;
  }
  if (err) {
    return `<div class="notice notice-err" role="alert"><span class="notice-mark">!</span><span>${esc(err)}</span></div>`;
  }
  return '';
}

function emptyState(title, copy, href = '', cta = '') {
  return `<div class="empty">
    <span class="empty-mark" aria-hidden="true">∅</span>
    <h3>${esc(title)}</h3>
    <p>${esc(copy)}</p>
    ${href ? `<a class="btn btn-ghost" href="${href}">${esc(cta)}</a>` : ''}
  </div>`;
}

function navLinks(user, csrf, active) {
  if (!user) {
    return `<a class="${active === 'arsip' ? 'is-active' : ''}" href="/#arsip">ARSIP</a>
      <a href="/#prinsip">PRINSIP</a>
      <a href="/masuk">MASUK</a>
      <a class="nav-cta" href="/daftar">DAFTAR</a>`;
  }

  return `${user.role === 'admin' ? `<a class="${active === 'admin' ? 'is-active' : ''}" href="/admin">KONTROL</a>` : ''}
    <a class="${active === 'perpustakaan' ? 'is-active' : ''}" href="/perpustakaan">PERPUSTAKAAN</a>
    <a class="${active === 'tulis' ? 'is-active' : ''}" href="/buku/baru">TULIS</a>
    <a class="${active === 'akun' ? 'is-active' : ''}" href="/akun">AKUN</a>
    <form class="nav-logout" method="post" action="/keluar">
      ${csrfField(csrf)}
      <button type="submit">KELUAR</button>
    </form>`;
}

function header(user, csrf, active) {
  return `<header class="topbar" data-topbar>
    <a class="brand" href="/" aria-label="Arsip Pribadi 1984 — beranda">
      ${emblem('brand-emblem')}
      <span class="brand-copy"><strong>ARSIP</strong><span>PRIBADI // 1984</span></span>
    </a>
    <button class="nav-toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="nav-utama">MENU</button>
    <nav class="nav" id="nav-utama" aria-label="Navigasi utama">${navLinks(user, csrf, active)}</nav>
    <div class="topbar-meta">
      <span class="rec"><i aria-hidden="true"></i> SISTEM AKTIF</span>
      <span class="topbar-clock" data-clock>--:--:--</span>
    </div>
  </header>`;
}

function footer() {
  return `<footer class="site-footer">
    <div class="footer-grid">
      <div class="footer-brand">
        ${emblem('footer-emblem')}
        <div><strong>ARSIP PRIBADI</strong><span>SEBUAH BUKU YANG TIDAK BISA DIDIKTE.</span></div>
      </div>
      <p class="footer-quote">“Kebebasan adalah kebebasan untuk mengatakan bahwa dua tambah dua sama dengan empat.”<span>— GEORGE ORWELL, 1984</span></p>
      <nav class="footer-nav" aria-label="Navigasi footer">
        <a href="/#prinsip">PRINSIP</a>
        <a href="/masuk">MASUK</a>
        <a href="/daftar">DAFTAR</a>
        <a href="/admin">ADMIN</a>
      </nav>
    </div>
    <div class="footer-word" aria-hidden="true">1984</div>
    <div class="footer-base">
      <span>ARSIP PRIBADI © 1984—2026</span>
      <span>DATA MILIKMU. BUKAN MILIK ALGORITMA.</span>
      <span><span data-clock>--:--:--</span> WIB</span>
    </div>
  </footer>`;
}

function layout({
  user = null,
  csrf = '',
  active = '',
  title = 'Arsip Pribadi 1984',
  description = 'Buku pribadi bertema 1984. Tulis kapan saja, hanya untuk dirimu.',
  body = '',
  bodyClass = '',
  showFooter = true,
  scripts = '',
}) {
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#000000">
  <meta name="color-scheme" content="dark">
  <meta name="robots" content="noindex, nofollow">
  <meta name="description" content="${esc(description)}">
  <title>${esc(title)} — ARSIP 1984</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/style.css">
</head>
<body class="page ${esc(bodyClass)}">
  <a class="skip" href="#utama">LEWATI KE ISI</a>
  <div class="crt" aria-hidden="true"></div>
  ${header(user, csrf, active)}
  <main id="utama" class="main">${body}</main>
  ${showFooter ? footer() : ''}
  <script src="/app.js" defer></script>
  ${scripts}
</body>
</html>`;
}

function authShell({
  user,
  csrf,
  title,
  pageTitle,
  lede,
  formNo = '1984-A',
  body,
  aside = '',
  bodyClass = 'auth-page',
  stampLabel = 'RAHASIA',
}) {
  return layout({
    user,
    csrf,
    active: '',
    title,
    bodyClass,
    showFooter: false,
    body: `<section class="auth-shell">
      <div class="auth-intro">
        <p class="kicker"><span class="tag">FORMULIR ${esc(formNo)}</span> <span>AKSES TERKENDALI</span></p>
        <h1 class="page-display">${pageTitle}</h1>
        <p class="lede">${lede}</p>
        ${aside}
      </div>
      <div class="auth-doc">
        <div class="doc-top"><span>FORMULIR ${esc(formNo)}</span><span>ARSIP / 1984</span></div>
        ${body}
        <div class="doc-foot"><span>ARSIP PRIBADI</span><span>DOKUMEN RAHASIA</span></div>
        ${stamp(stampLabel, 'stamp-lg')}
      </div>
    </section>`,
  });
}

function standardRules() {
  return `<div class="rules">
    <span class="rules-title">PERINGATAN</span>
    <ol>
      <li>Setiap percobaan masuk dicatat oleh sistem.</li>
      <li>Sandi disimpan sebagai hash scrypt, bukan teks biasa.</li>
      <li>Arsip pribadi tidak dapat dibaca pengguna lain.</li>
    </ol>
  </div>`;
}

export function landing({ user, csrf }) {
  const primary = user
    ? `<a class="btn btn-solid" href="/perpustakaan">BUKA PERPUSTAKAAN <span aria-hidden="true">→</span></a>
       <a class="btn btn-ghost" href="/buku/baru">TULIS HALAMAN BARU</a>`
    : `<a class="btn btn-solid" href="/daftar">BUAT ARSIP <span aria-hidden="true">→</span></a>
       <a class="btn btn-ghost" href="/masuk">MASUK KE ARSIP</a>`;

  return layout({
    user,
    csrf,
    active: 'arsip',
    title: 'Buku Pribadi Era 1984',
    description:
      'Buku pribadi bertema 1984. Tulis kapan saja, simpan otomatis, dan kelola arsip dari ruang kontrol admin.',
    bodyClass: 'landing',
    body: `<section class="hero" id="arsip" aria-labelledby="judul-hero">
      <div class="hero-ghost" aria-hidden="true">1984</div>
      <div class="hero-main">
        <p class="kicker"><span class="tag">DOKUMEN 1984/PRB</span> <span>RAHASIA // HANYA UNTUK PEMILIK</span></p>
        <h1 class="display" id="judul-hero">BUKU<br><span class="outline">PRIBADI</span></h1>
        <p class="lede">Ruang gelap untuk kata-kata yang tidak boleh hilang. Tulis kapan pun — tanpa penonton, tanpa algoritma, tanpa sensor.</p>
        <div class="actions">${primary}</div>
        <dl class="hero-specs">
          <div><dt>AKSES</dt><dd>PRIBADI</dd></div>
          <div><dt>SIMPAN</dt><dd>OTOMATIS</dd></div>
          <div><dt>WAKTU</dt><dd>KAPAN SAJA</dd></div>
          <div><dt>BIAYA</dt><dd>Rp0</dd></div>
        </dl>
      </div>
      <aside class="telescreen" aria-label="Pratinjau terminal arsip">
        <div class="screen-head"><span>TELESKRIN // 01</span><span class="rec"><i aria-hidden="true"></i> REC</span></div>
        <div class="screen-body">
          <p class="dim">&gt; MEMBUKA ARSIP PRIBADI...</p>
          <p>&gt; PENGGUNA: <span class="invert">${user ? esc(user.username.toUpperCase()) : 'TIDAK DIKENAL'}</span></p>
          <p>&gt; AKSES: <span class="invert">${user ? 'DIBERIKAN' : 'TERBATAS'}</span></p>
          <p class="dim">&gt; MENUNGGU KATA PERTAMA <span class="cursor" aria-hidden="true">_</span></p>
        </div>
        <div class="screen-log">
          <span>LOG ${dateShort(new Date()).toUpperCase()}</span>
          <span>STATUS: ${user ? 'SESI AKTIF' : 'MENUNGGU'}</span>
        </div>
        ${stamp('RAHASIA', 'stamp-lg')}
      </aside>
    </section>

    <div class="ticker" aria-hidden="true">
      <div class="ticker-track">
        <span>KATA ADALAH KEKUATAN</span><span>•</span>
        <span>YANG TERTULIS TIDAK BISA DIHAPUS</span><span>•</span>
        <span>TIDAK ADA PENONTON DI SINI</span><span>•</span>
        <span>SETIAP HARI ADALAH ARSIP</span><span>•</span>
        <span>KATA ADALAH KEKUATAN</span><span>•</span>
        <span>YANG TERTULIS TIDAK BISA DIHAPUS</span><span>•</span>
        <span>TIDAK ADA PENONTON DI SINI</span><span>•</span>
        <span>SETIAP HARI ADALAH ARSIP</span><span>•</span>
      </div>
    </div>

    <section class="section" id="prinsip" aria-labelledby="judul-prinsip">
      <div class="section-head">
        <span class="section-no">01</span>
        <h2 id="judul-prinsip">PROTOKOL ARSIP</h2>
        <span class="section-rule" aria-hidden="true"></span>
        <span class="section-note">TANPA IZIN. TANPA PENONTON.</span>
      </div>
      <div class="dossier-grid">
        <article class="dossier">
          <span class="file">BERKAS 01 / EDITOR</span>
          <h3>MESIN TIK DI RUANG GELAP</h3>
          <p>Editor tanpa gangguan, autosave, dan mode fokus. Tidak ada notifikasi yang memotong kalimatmu di tengah jalan.</p>
          <span class="dossier-no" aria-hidden="true">01</span>
        </article>
        <article class="dossier">
          <span class="file">BERKAS 02 / KUNCI</span>
          <h3>SATU KUNCI, SATU PINTU</h3>
          <p>Akun pribadi dengan sandi ter-hash. Buku pribadi hanya terbuka untukmu — kecuali kamu sendiri yang membukanya.</p>
          <span class="dossier-no" aria-hidden="true">02</span>
        </article>
        <article class="dossier">
          <span class="file">BERKAS 03 / KONTROL</span>
          <h3>JEJAK DI RUANG KONTROL</h3>
          <p>Administrator dapat melihat siapa yang mendaftar, kapan masuk, dan dari perangkat apa. Semua tercatat.</p>
          <span class="dossier-no" aria-hidden="true">03</span>
        </article>
      </div>
    </section>

    <section class="section" aria-labelledby="judul-cara">
      <div class="section-head">
        <span class="section-no">02</span>
        <h2 id="judul-cara">CARA KERJA</h2>
        <span class="section-rule" aria-hidden="true"></span>
        <span class="section-note">EMPAT LANGKAH</span>
      </div>
      <div class="protocol">
        <div class="protocol-row">
          <span class="protocol-no">01</span>
          <h3>DAFTAR</h3>
          <p>Buat identitas. Satu nama, satu sandi, satu arsip yang menunggu.</p>
          <span class="protocol-mark" aria-hidden="true">+</span>
        </div>
        <div class="protocol-row">
          <span class="protocol-no">02</span>
          <h3>MASUK</h3>
          <p>Buka perpustakaan pribadimu. Sesi tersimpan selama 30 hari.</p>
          <span class="protocol-mark" aria-hidden="true">→</span>
        </div>
        <div class="protocol-row">
          <span class="protocol-no">03</span>
          <h3>TULIS</h3>
          <p>Pilih buku, buka lembar baru, biarkan kata-kata mengalir.</p>
          <span class="protocol-mark" aria-hidden="true">≡</span>
        </div>
        <div class="protocol-row">
          <span class="protocol-no">04</span>
          <h3>SIMPAN</h3>
          <p>Autosave bekerja saat kamu berhenti. Tutup halaman tanpa kehilangan.</p>
          <span class="protocol-mark" aria-hidden="true">✓</span>
        </div>
      </div>
    </section>

    <section class="quote-band" aria-label="Kutipan">
      <p class="quote-text">“Kebebasan adalah kebebasan untuk mengatakan bahwa dua tambah dua sama dengan empat.”</p>
      <p class="quote-source">— GEORGE ORWELL, <em>1984</em></p>
      <div class="quote-rule" aria-hidden="true"></div>
      <p class="quote-sub">DI SINI, KAMU TIDAK PERLU MEMBISU.</p>
    </section>

    <section class="cta-band" aria-labelledby="judul-cta">
      <div>
        <p class="kicker">ARSIP MENUNGGU</p>
        <h2 id="judul-cta">HARI INI AKAN JADI MASA LALU.<br>TULIS SEKARANG.</h2>
      </div>
      <div class="actions">${primary}</div>
      <span class="cta-ghost" aria-hidden="true">1984</span>
    </section>`,
  });
}

export function loginPage({ user, csrf, error = '', username = '', next = '/perpustakaan', blocked = false }) {
  return authShell({
    user,
    csrf,
    title: 'Masuk ke Arsip',
    pageTitle: 'MASUK<br><span class="outline">KE ARSIP</span>',
    lede: 'Kunci yang benar membuka ruang yang gelap. Masukkan identitasmu.',
    formNo: '1984-A',
    aside: standardRules(),
    body: `<h2 class="doc-title">OTORISASI PEMILIK</h2>
      <p class="doc-sub">${blocked ? 'AKSES DIBLOKIR SEMENTARA. COBA LAGI NANTI.' : 'Masukkan nama pengguna dan sandi arsipmu.'}</p>
      ${notice('', error)}
      <form class="form" method="post" action="/masuk">
        <input type="hidden" name="next" value="${esc(next)}">
        <div class="field">
          <label for="username">NAMA PENGGUNA</label>
          <input id="username" name="username" value="${esc(username)}" required autofocus autocomplete="username" maxlength="24" spellcheck="false" placeholder="fabrian">
        </div>
        <div class="field">
          <label for="password">SANDI</label>
          <input id="password" type="password" name="password" required autocomplete="current-password" maxlength="200" placeholder="••••••••">
        </div>
        <button class="btn btn-solid btn-block" type="submit">BUKA ARSIP <span aria-hidden="true">→</span></button>
      </form>
      <p class="form-alt">BELUM PUNYA KUNCI? <a href="/daftar">BUAT IDENTITAS →</a></p>`,
  });
}

export function registerPage({ user, csrf, error = '', username = '', blocked = false }) {
  return authShell({
    user,
    csrf,
    title: 'Buat Identitas',
    pageTitle: 'BUAT<br><span class="outline">IDENTITAS</span>',
    lede: 'Satu akun, satu perpustakaan. Kata-kata pertama menunggu di balik pintu ini.',
    formNo: '1984-B',
    aside: `<div class="rules">
      <span class="rules-title">KETENTUAN</span>
      <ol>
        <li>Nama pengguna 3–24 karakter: huruf, angka, titik, garis bawah.</li>
        <li>Sandi minimal 6 karakter. Jangan gunakan sandi yang mudah ditebak.</li>
        <li>Buku pribadi otomatis dibuat untukmu setelah mendaftar.</li>
        <li>Semua pendaftaran tercatat di ruang kontrol admin.</li>
      </ol>
    </div>`,
    body: `<h2 class="doc-title">FORMULIR PENDAFTARAN</h2>
      <p class="doc-sub">${blocked ? 'TERLALU BANYAK PERCOBAAN. COBA LAGI NANTI.' : 'Isi dengan nama yang ingin kamu pakai di arsip.'}</p>
      ${notice('', error)}
      <form class="form" method="post" action="/daftar">
        <div class="field">
          <label for="username">NAMA PENGGUNA</label>
          <input id="username" name="username" value="${esc(username)}" required autofocus autocomplete="username" maxlength="24" spellcheck="false" placeholder="contoh: rima">
          <small>3–24 karakter. Huruf besar/kecil tidak membedakan saat masuk.</small>
        </div>
        <div class="field">
          <label for="password">SANDI</label>
          <input id="password" type="password" name="password" required autocomplete="new-password" minlength="6" maxlength="200" placeholder="minimal 6 karakter">
        </div>
        <div class="field">
          <label for="password2">ULANGI SANDI</label>
          <input id="password2" type="password" name="password2" required autocomplete="new-password" minlength="6" maxlength="200" placeholder="ulangi sandi">
        </div>
        <button class="btn btn-solid btn-block" type="submit">BUAT ARSIP <span aria-hidden="true">→</span></button>
      </form>
      <p class="form-alt">SUDAH PUNYA KUNCI? <a href="/masuk">MASUK →</a></p>`,
  });
}

function bookCard(book, user) {
  const count = db.entries.filter((entry) => entry.bookId === book.id).length;
  const mine = book.ownerId === user.id;
  return `<a class="book-card" href="/buku/${book.id}">
    <div class="book-card-top"><span class="file">BERKAS ${bookNo(book)}</span>${visibilityBadge(book)}</div>
    <h3>${esc(book.title)}</h3>
    <p>${esc(book.description) || 'Tanpa keterangan.'}</p>
    <div class="book-card-meta"><span>${count} LEMBAR</span><span>${dateShort(book.updatedAt).toUpperCase()}</span></div>
    <div class="book-card-foot"><span>${mine ? 'MILIKMU' : `MILIK ${esc(ownerName(book))}`}</span><span class="arrow">BUKA <span aria-hidden="true">→</span></span></div>
  </a>`;
}

export function libraryPage({ user, csrf, ok = '', err = '' }) {
  const books = visibleBooks(user).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const allowed = new Set(books.map((book) => book.id));
  const recent = db.entries
    .filter((entry) => allowed.has(entry.bookId))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 6);
  const ownBooks = books.filter((book) => book.ownerId === user.id).length;
  const myEntries = db.entries.filter((entry) => entry.authorId === user.id).length;

  const cards = books.length
    ? books.map((book) => bookCard(book, user)).join('')
    : emptyState('BELUM ADA BUKU.', 'Mulai dengan membuka berkas pertama. Buku pribadimu menunggu.', '/buku/baru', '+ BUKU BARU');

  const recentList = recent.length
    ? `<ul class="feed">${recent
        .map((entry) => {
          const book = db.books.find((item) => item.id === entry.bookId);
          return `<li>
            <span class="feed-mark" aria-hidden="true">›</span>
            <div>
              <a href="/entri/${entry.id}">${esc(entry.title) || 'TANPA JUDUL'}</a>
              <span>${esc(book?.title || '—')} · ${dateShort(entry.updatedAt).toUpperCase()}</span>
            </div>
          </li>`;
        })
        .join('')}</ul>`
    : `<p class="dim-note">Belum ada catatan yang bergerak. Mulai dari halaman kosong.</p>`;

  return layout({
    user,
    csrf,
    active: 'perpustakaan',
    title: 'Perpustakaan Pribadi',
    bodyClass: 'library-page',
    body: `<header class="page-head">
      <div>
        <p class="kicker">ARSIP // SESI ${esc(user.username.toUpperCase())}</p>
        <h1 class="page-title">PERPUSTAKAAN</h1>
        <p class="page-sub">${dateLong(new Date())} — ${books.length} buku dalam jangkauanmu.</p>
      </div>
      <div class="page-actions"><a class="btn btn-solid" href="/buku/baru">+ BUKU BARU</a></div>
    </header>
    ${notice(ok, err)}
    <div class="library-layout">
      <section aria-labelledby="judul-daftar-buku">
        <div class="rail-title"><h2 id="judul-daftar-buku">DAFTAR BUKU</h2><span>${String(books.length).padStart(2, '0')}</span></div>
        <div class="book-grid">${cards}</div>
      </section>
      <aside class="rail">
        <div class="panel">
          <div class="panel-head"><h2>AKTIVITAS TERAKHIR</h2><span class="rec"><i aria-hidden="true"></i> LIVE</span></div>
          ${recentList}
        </div>
        <div class="panel">
          <div class="panel-head"><h2>STATUS SESI</h2><span class="badge badge-solid">AKTIF</span></div>
          <dl class="stat-list">
            <div><dt>PENGGUNA</dt><dd>${esc(user.username)}</dd></div>
            <div><dt>SEJAK</dt><dd>${dateShort(user.createdAt).toUpperCase()}</dd></div>
            <div><dt>BUKU MILIKMU</dt><dd>${ownBooks}</dd></div>
            <div><dt>CATATANMU</dt><dd>${myEntries}</dd></div>
          </dl>
          <a class="text-link" href="/akun">LIHAT AKUN <span aria-hidden="true">→</span></a>
        </div>
      </aside>
    </div>`,
  });
}

export function bookPage({ user, csrf, book, ok = '', err = '' }) {
  const entries = db.entries
    .filter((entry) => entry.bookId === book.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const writable = canWriteBook(user, book);
  const manageable = canManageBook(user, book);
  const author = (entry) => userById(entry.authorId)?.username || '—';

  const rows = entries.length
    ? entries
        .map((entry) => {
          const created = safeDate(entry.createdAt);
          const editable = canEditEntry(user, entry);
          return `<div class="entry-row">
            <div class="entry-date"><strong>${created ? fmtDay.format(created) : '—'}</strong><span>${created ? fmtMonthYear.format(created).toUpperCase() : '—'}</span></div>
            <div class="entry-main">
              <h3><a href="/entri/${entry.id}">${esc(entry.title) || 'TANPA JUDUL'}</a></h3>
              <p>${esc(excerpt(entry.content))}</p>
              <span class="entry-by">OLEH ${esc(author(entry).toUpperCase())} · ${wordCount(entry.content)} KATA</span>
            </div>
            <div class="entry-actions">
              <a class="mini-link" href="/entri/${entry.id}">BACA <span aria-hidden="true">→</span></a>
              ${editable ? `<a class="mini-link" href="/entri/${entry.id}/ubah">UBAH</a>` : ''}
            </div>
          </div>`;
        })
        .join('')
    : `<div class="entry-empty">
        <span class="empty-mark" aria-hidden="true">∅</span>
        <p>BELUM ADA CATATAN DI BUKU INI.</p>
        ${writable ? `<a class="btn btn-ghost" href="/buku/${book.id}/tulis">+ TULIS LEMBAR PERTAMA</a>` : '<span class="dim-note">Hanya pemilik yang dapat menulis di sini.</span>'}
      </div>`;

  return layout({
    user,
    csrf,
    active: 'perpustakaan',
    title: book.title,
    bodyClass: 'book-page',
    body: `<nav class="crumbs" aria-label="Remah roti">
      <a href="/perpustakaan">PERPUSTAKAAN</a><span aria-hidden="true">/</span><span>BERKAS ${bookNo(book)}</span>
    </nav>
    <header class="book-head">
      <div class="book-head-main">
        <p class="kicker"><span class="tag">BERKAS ${bookNo(book)}</span> ${visibilityBadge(book)}</p>
        <h1 class="page-title">${esc(book.title)}</h1>
        <p class="page-sub">${esc(book.description) || 'Tanpa keterangan.'}</p>
        <div class="meta-row">
          <span>PEMILIK: ${esc(ownerName(book))}</span>
          <span>${entries.length} LEMBAR</span>
          <span>DIPERBARUI ${dateShort(book.updatedAt).toUpperCase()}</span>
        </div>
      </div>
      <div class="page-actions">
        ${writable ? `<a class="btn btn-solid" href="/buku/${book.id}/tulis">+ LEMBAR BARU</a>` : ''}
        ${manageable ? `<a class="btn btn-ghost" href="/buku/${book.id}/ubah">PENGATURAN</a>` : ''}
      </div>
    </header>
    ${notice(ok, err)}
    ${!writable && book.visibility === 'public' ? '<p class="dim-note reading-note">BUKU PUBLIK — HANYA BISA DIBACA. Hanya pemilik yang dapat menulis.</p>' : ''}
    <section class="entry-list" aria-label="Daftar catatan">${rows}</section>`,
  });
}

export function writePage({ user, csrf, book, entry = null }) {
  const now = new Date().toISOString();
  const created = entry?.createdAt || now;
  return layout({
    user,
    csrf,
    active: 'tulis',
    title: entry ? `Ubah: ${entry.title || 'Tanpa Judul'}` : `Tulis di ${book.title}`,
    bodyClass: 'write-page',
    showFooter: false,
    scripts: '<script src="/editor.js" defer></script>',
    body: `<section class="write-shell" aria-labelledby="judul-tulis">
      <div class="write-top">
        <a class="back-link" href="/buku/${book.id}"><span aria-hidden="true">←</span> ${esc(book.title)}</a>
        <div class="write-status" id="save-status" data-state="idle">${entry ? `TERSIMPAN ${timeOnly(entry.updatedAt)}` : 'DRAF BARU'}</div>
      </div>
      <p class="write-date" id="judul-tulis">${dateLong(created).toUpperCase()} — ${timeOnly(created)} WIB</p>
      <form id="entry-form" class="write-form" method="post" action="/buku/${book.id}/tulis"
        data-book-id="${book.id}" data-entry-id="${entry?.id || ''}" data-csrf="${esc(csrf)}">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <input type="hidden" name="entryId" value="${esc(entry?.id || '')}">
        <label class="sr-only" for="entry-title">Judul catatan</label>
        <input class="write-title" id="entry-title" name="title" maxlength="200" placeholder="JUDUL CATATAN (OPSIONAL)" value="${esc(entry?.title || '')}" autocomplete="off">
        <label class="sr-only" for="entry-content">Isi catatan</label>
        <textarea class="write-area" id="entry-content" name="content" placeholder="Mulai menulis. Tidak ada yang membaca di sini..." spellcheck="true">${esc(entry?.content || '')}</textarea>
        <div class="write-bar">
          <div class="write-info">
            <span id="word-count">0 KATA</span>
            <span class="write-hint">AUTOSAVE · CTRL/⌘ + S</span>
          </div>
          <div class="write-actions">
            <a class="btn btn-ghost" href="/buku/${book.id}">BATAL</a>
            <button class="btn btn-solid" type="submit">SIMPAN &amp; TUTUP <span aria-hidden="true">→</span></button>
          </div>
        </div>
      </form>
    </section>`,
  });
}

export function entryPage({ user, csrf, book, entry, ok = '', err = '' }) {
  const editable = canEditEntry(user, entry);
  const manageable = canManageBook(user, book);
  const author = userById(entry.authorId)?.username || '—';
  const chars = String(entry.content || '').length;

  return layout({
    user,
    csrf,
    active: 'perpustakaan',
    title: entry.title || 'Lembar Tanpa Judul',
    bodyClass: 'entry-page',
    body: `<nav class="crumbs" aria-label="Remah roti">
      <a href="/perpustakaan">PERPUSTAKAAN</a><span aria-hidden="true">/</span>
      <a href="/buku/${book.id}">${esc(book.title)}</a><span aria-hidden="true">/</span>
      <span>LEMBAR ${entryNo(entry)}</span>
    </nav>
    ${notice(ok, err)}
    <article class="sheet">
      <div class="sheet-top"><span>LEMBAR ${entryNo(entry)}</span><span>${dateLong(entry.createdAt).toUpperCase()}</span></div>
      <h1 class="entry-title">${esc(entry.title) || 'TANPA JUDUL'}</h1>
      <p class="entry-meta">DALAM <a href="/buku/${book.id}">${esc(book.title)}</a> · OLEH ${esc(author.toUpperCase())} · ${timeOnly(entry.createdAt)} WIB</p>
      <div class="entry-body">${entry.content ? esc(entry.content) : '<span class="dim-note">CATATAN INI KOSONG.</span>'}</div>
      <div class="sheet-bottom"><span>${wordCount(entry.content)} KATA · ${chars} HURUF</span>${stamp('ARSIP 1984', 'stamp-sm')}</div>
    </article>
    <div class="sheet-actions">
      <a class="btn btn-ghost" href="/buku/${book.id}"><span aria-hidden="true">←</span> KEMBALI</a>
      ${editable ? `<a class="btn btn-solid" href="/entri/${entry.id}/ubah">UBAH LEMBAR</a>` : ''}
      ${manageable || editable
        ? `<form method="post" action="/entri/${entry.id}/hapus" data-confirm="Hapus catatan ini? Tindakan ini tidak bisa dibatalkan.">
            ${csrfField(csrf)}
            <input type="hidden" name="kembali" value="/buku/${book.id}">
            <button class="btn btn-danger" type="submit">HAPUS</button>
          </form>`
        : ''}
    </div>`,
  });
}

function visibilityFields(current = 'private') {
  return `<fieldset class="field">
    <legend>SIAPA YANG BISA MEMBACA?</legend>
    <label class="radio">
      <input type="radio" name="visibility" value="private" ${current !== 'public' ? 'checked' : ''}>
      <span><strong>PRIBADI</strong><em>Hanya kamu (dan administrator).</em></span>
    </label>
    <label class="radio">
      <input type="radio" name="visibility" value="public" ${current === 'public' ? 'checked' : ''}>
      <span><strong>PUBLIK</strong><em>Semua pengguna terdaftar bisa membaca, hanya kamu yang bisa menulis.</em></span>
    </label>
  </fieldset>`;
}

export function newBookPage({ user, csrf, error = '', values = {} }) {
  const title = values.title || '';
  const description = values.description || '';
  const visibility = values.visibility || 'private';

  return layout({
    user,
    csrf,
    active: 'tulis',
    title: 'Buku Baru',
    bodyClass: 'form-page',
    body: `<header class="page-head">
      <div>
        <p class="kicker">PERPUSTAKAAN // BERKAS BARU</p>
        <h1 class="page-title">BUKA BERKAS</h1>
        <p class="page-sub">Buku baru, halaman kosong, tanpa pengawas.</p>
      </div>
      <div class="page-actions"><a class="btn btn-ghost" href="/perpustakaan"><span aria-hidden="true">←</span> KEMBALI</a></div>
    </header>
    ${notice('', error)}
    <div class="form-layout">
      <form class="panel form-panel" method="post" action="/buku/baru">
        ${csrfField(csrf)}
        <div class="field">
          <label for="book-title">JUDUL BUKU</label>
          <input id="book-title" name="title" value="${esc(title)}" required autofocus maxlength="120" placeholder="contoh: CATATAN DARI RUANG GELAP">
        </div>
        <div class="field">
          <label for="book-desc">KETERANGAN <span class="optional">OPSIONAL</span></label>
          <textarea id="book-desc" name="description" rows="4" maxlength="1000" placeholder="Untuk apa buku ini?">${esc(description)}</textarea>
        </div>
        ${visibilityFields(visibility)}
        <button class="btn btn-solid btn-block" type="submit">BUAT BUKU <span aria-hidden="true">→</span></button>
      </form>
      <aside class="rail">
        <div class="panel">
          <div class="panel-head"><h2>CATATAN</h2><span>01</span></div>
          <p class="panel-copy">Setiap buku bisa berisi lembar tanpa batas. Kamu bisa membuat beberapa buku untuk topik berbeda: harian, ide, surat, atau hal-hal yang belum berani diucapkan.</p>
          <p class="panel-copy">Buku pribadi hanya bisa dibaca olehmu dan administrator.</p>
        </div>
        <div class="panel">
          <div class="panel-head"><h2>STATUS</h2><span class="rec"><i aria-hidden="true"></i> AMAN</span></div>
          <dl class="stat-list">
            <div><dt>PENGGUNA</dt><dd>${esc(user.username)}</dd></div>
            <div><dt>BUKU MILIKMU</dt><dd>${db.books.filter((book) => book.ownerId === user.id).length}</dd></div>
            <div><dt>SIMPAN</dt><dd>OTOMATIS</dd></div>
          </dl>
        </div>
      </aside>
    </div>`,
  });
}

export function bookSettingsPage({ user, csrf, book, error = '', values = {} }) {
  const title = values.title ?? book.title;
  const description = values.description ?? book.description;
  const visibility = values.visibility ?? book.visibility;
  const count = db.entries.filter((entry) => entry.bookId === book.id).length;

  return layout({
    user,
    csrf,
    active: 'perpustakaan',
    title: `Pengaturan: ${book.title}`,
    bodyClass: 'form-page',
    body: `<nav class="crumbs" aria-label="Remah roti">
      <a href="/perpustakaan">PERPUSTAKAAN</a><span aria-hidden="true">/</span>
      <a href="/buku/${book.id}">${esc(book.title)}</a><span aria-hidden="true">/</span><span>PENGATURAN</span>
    </nav>
    <header class="page-head compact">
      <div>
        <p class="kicker">BERKAS ${bookNo(book)} // PENGATURAN</p>
        <h1 class="page-title">ATUR BUKU</h1>
        <p class="page-sub">Ubah nama, keterangan, atau siapa yang boleh membaca.</p>
      </div>
      <div class="page-actions"><a class="btn btn-ghost" href="/buku/${book.id}"><span aria-hidden="true">←</span> KEMBALI</a></div>
    </header>
    ${notice('', error)}
    <div class="form-layout">
      <form class="panel form-panel" method="post" action="/buku/${book.id}/ubah">
        ${csrfField(csrf)}
        <div class="field">
          <label for="book-title">JUDUL BUKU</label>
          <input id="book-title" name="title" value="${esc(title)}" required maxlength="120">
        </div>
        <div class="field">
          <label for="book-desc">KETERANGAN</label>
          <textarea id="book-desc" name="description" rows="4" maxlength="1000">${esc(description)}</textarea>
        </div>
        ${visibilityFields(visibility)}
        <button class="btn btn-solid btn-block" type="submit">SIMPAN PERUBAHAN <span aria-hidden="true">→</span></button>
      </form>
      <aside class="rail">
        <div class="panel">
          <div class="panel-head"><h2>BERKAS</h2><span>${bookNo(book)}</span></div>
          <dl class="stat-list">
            <div><dt>PEMILIK</dt><dd>${esc(ownerName(book))}</dd></div>
            <div><dt>DIBUAT</dt><dd>${dateShort(book.createdAt).toUpperCase()}</dd></div>
            <div><dt>LEMBAR</dt><dd>${count}</dd></div>
          </dl>
        </div>
        <div class="panel danger-panel">
          <div class="panel-head"><h2>HAPUS BUKU</h2><span class="badge badge-dashed">PERMANEN</span></div>
          <p class="panel-copy">Menghapus buku akan menghapus <strong>${count} lembar</strong> di dalamnya. Tindakan ini tidak bisa dibatalkan.</p>
          <form method="post" action="/buku/${book.id}/hapus" data-confirm="Hapus buku &quot;${esc(book.title)}&quot; beserta ${count} catatan di dalamnya? Tindakan ini permanen.">
            ${csrfField(csrf)}
            <button class="btn btn-danger btn-block" type="submit">HAPUS BUKU INI</button>
          </form>
        </div>
      </aside>
    </div>`,
  });
}

export function accountPage({ user, csrf, events = [], stats = {}, error = '', ok = '' }) {
  const rows = events.length
    ? events
        .map(
          (event) => `<tr>
            <td>${dateTime(event.at).toUpperCase()}</td>
            <td>${eventBadge(event.type)}</td>
            <td>${esc(deviceLabel(event.ua))}</td>
            <td class="mono-dim">${esc(event.ip)}</td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="4" class="table-empty">BELUM ADA RIWAYAT MASUK.</td></tr>`;

  return layout({
    user,
    csrf,
    active: 'akun',
    title: 'Akun',
    bodyClass: 'account-page',
    body: `<header class="page-head">
      <div>
        <p class="kicker">IDENTITAS // ${esc(user.username.toUpperCase())}</p>
        <h1 class="page-title">AKUN</h1>
        <p class="page-sub">Kunci, jejak, dan status arsipmu.</p>
      </div>
      <div class="page-actions"><a class="btn btn-ghost" href="/perpustakaan"><span aria-hidden="true">←</span> PERPUSTAKAAN</a></div>
    </header>
    ${notice(ok, error)}
    <div class="account-grid">
      <section class="panel profile-panel" aria-labelledby="judul-profil">
        <div class="profile-top">
          ${avatar(user.username, 'avatar-lg')}
          <div>
            <h2 id="judul-profil">${esc(user.username)}</h2>
            ${roleBadge(user)}
          </div>
        </div>
        <dl class="stat-list">
          <div><dt>BERGABUNG</dt><dd>${dateLong(user.createdAt).toUpperCase()}</dd></div>
          <div><dt>MASUK TERAKHIR</dt><dd>${user.lastLoginAt ? dateTime(user.lastLoginAt).toUpperCase() : '—'}</dd></div>
          <div><dt>JUMLAH MASUK</dt><dd>${Number(user.loginCount || 0)}</dd></div>
          <div><dt>BUKU</dt><dd>${Number(stats.books || 0)}</dd></div>
          <div><dt>CATATAN</dt><dd>${Number(stats.entries || 0)}</dd></div>
          <div><dt>SESI AKTIF</dt><dd>${Number(stats.sessions || 0)}</dd></div>
        </dl>
      </section>
      <section class="panel" aria-labelledby="judul-sandi">
        <div class="panel-head"><h2 id="judul-sandi">UBAH SANDI</h2><span>WAJIB DIINGAT</span></div>
        <form class="form" method="post" action="/akun/sandi">
          ${csrfField(csrf)}
          <div class="field">
            <label for="current-password">SANDI SEKARANG</label>
            <input id="current-password" type="password" name="current" required autocomplete="current-password" maxlength="200">
          </div>
          <div class="field">
            <label for="new-password">SANDI BARU</label>
            <input id="new-password" type="password" name="password" required autocomplete="new-password" minlength="6" maxlength="200">
            <small>Minimal 6 karakter. Sesi lain akan dikeluarkan setelah sandi berubah.</small>
          </div>
          <div class="field">
            <label for="confirm-password">ULANGI SANDI BARU</label>
            <input id="confirm-password" type="password" name="password2" required autocomplete="new-password" minlength="6" maxlength="200">
          </div>
          <button class="btn btn-solid btn-block" type="submit">PERBARUI SANDI <span aria-hidden="true">→</span></button>
        </form>
      </section>
    </div>
    <section class="panel">
      <div class="panel-head"><h2>RIWAYAT MASUK</h2><span>TERAKHIR ${events.length}</span></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>WAKTU</th><th>JENIS</th><th>PERANGKAT</th><th>ALAMAT</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
    <div class="account-foot">
      <p class="dim-note">SESI INI BERAKHIR DALAM 30 HARI. KELUAR UNTUK MENUTUP SEKARANG.</p>
      <form method="post" action="/keluar">${csrfField(csrf)}<button class="btn btn-danger" type="submit">KELUAR DARI ARSIP</button></form>
    </div>`,
  });
}

export function adminLoginPage({ user, csrf, error = '', username = '', blocked = false }) {
  const activeNote =
    user && user.role !== 'admin'
      ? `<p class="form-note">SESI AKTIF: <strong>${esc(user.username)}</strong> (bukan administrator). Masuk sebagai admin akan menggantikan sesi ini.</p>`
      : '';

  return authShell({
    user,
    csrf,
    title: 'Akses Administrator',
    pageTitle: 'AKSES<br><span class="outline">TERBATAS</span>',
    lede: 'Ruang kontrol hanya untuk administrator. Setiap percobaan akses dicatat, termasuk yang gagal.',
    formNo: '1984-X',
    bodyClass: 'auth-page admin-auth',
    stampLabel: 'TERBATAS',
    aside: `<div class="rules">
      <span class="rules-title">PROTOKOL ADMIN</span>
      <ol>
        <li>Gerbang ini terpisah dari akun pengguna biasa.</li>
        <li>Hanya akun berperan administrator yang dapat masuk.</li>
        <li>Semua percobaan masuk—berhasil atau gagal—tercatat.</li>
      </ol>
    </div>
    <p class="form-alt">BUKAN ADMIN? <a href="/">KEMBALI KE ARSIP →</a></p>`,
    body: `<h2 class="doc-title">OTORISASI ADMINISTRATOR</h2>
      <p class="doc-sub">${blocked ? 'AKSES DIBLOKIR SEMENTARA. COBA LAGI NANTI.' : 'Masukkan kredensial administrator.'}</p>
      ${activeNote}
      ${notice('', error)}
      <form class="form" method="post" action="/admin/masuk">
        <div class="field">
          <label for="admin-username">NAMA ADMIN</label>
          <input id="admin-username" name="username" value="${esc(username)}" required autofocus autocomplete="username" maxlength="24" spellcheck="false" placeholder="fabrian">
        </div>
        <div class="field">
          <label for="admin-password">SANDI ADMIN</label>
          <input id="admin-password" type="password" name="password" required autocomplete="current-password" maxlength="200" placeholder="••••••••">
        </div>
        <button class="btn btn-solid btn-block" type="submit">MASUK KE RUANG KONTROL <span aria-hidden="true">→</span></button>
      </form>`,
  });
}

function adminLayout({ user, csrf, active = '', title, body }) {
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#000000">
  <meta name="color-scheme" content="dark">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(title)} — RUANG KONTROL 1984</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/style.css">
</head>
<body class="page admin-page">
  <div class="crt" aria-hidden="true"></div>
  <header class="admin-top">
    <a class="brand" href="/admin" aria-label="Ruang kontrol">
      ${emblem('brand-emblem')}
      <span class="brand-copy"><strong>RUANG KONTROL</strong><span>ARSIP // 1984</span></span>
    </a>
    <div class="admin-top-right">
      <span class="rec"><i aria-hidden="true"></i> ADMIN</span>
      <span class="topbar-clock" data-clock>--:--:--</span>
      <form class="inline-form" method="post" action="/admin/keluar">
        ${csrfField(csrf)}
        <button class="link-btn" type="submit">KELUAR</button>
      </form>
    </div>
  </header>
  <div class="admin-shell">
    <aside class="admin-side" aria-label="Navigasi admin">
      <div class="admin-id">
        ${avatar(user.username)}
        <div><strong>${esc(user.username)}</strong><span>ADMINISTRATOR</span></div>
      </div>
      <nav class="admin-nav">
        <a class="${active === 'ikhtisar' ? 'is-active' : ''}" href="/admin"><span>01</span> IKHTISAR</a>
        <a class="${active === 'pengguna' ? 'is-active' : ''}" href="/admin/pengguna"><span>02</span> PENGGUNA</a>
        <a class="${active === 'log' ? 'is-active' : ''}" href="/admin/log"><span>03</span> LOG MASUK</a>
        <a class="${active === 'buku' ? 'is-active' : ''}" href="/admin/buku"><span>04</span> BUKU</a>
        <a href="/" target="_blank" rel="noopener"><span>↗</span> LIHAT SITUS</a>
      </nav>
      <div class="admin-side-foot"><span class="rec"><i aria-hidden="true"></i> SISTEM AKTIF</span><span>DATA TERSIMPAN LOKAL</span><span>V1.0 / 1984</span></div>
    </aside>
    <main id="utama" class="admin-main">${body}</main>
  </div>
  <script src="/app.js" defer></script>
</body>
</html>`;
}

function adminHead(kicker, title, sub, actions = '') {
  return `<header class="admin-head">
    <div>
      <p class="kicker">${kicker}</p>
      <h1 class="admin-title">${title}</h1>
      <p class="admin-sub">${sub}</p>
    </div>
    <div class="admin-head-actions">${actions}</div>
  </header>`;
}

export function adminDashboardPage({ user, csrf, stats, events, users, books, activity, ok = '', err = '' }) {
  const eventRows = events.length
    ? events
        .map(
          (event) => `<tr>
            <td>${dateTime(event.at).toUpperCase()}</td>
            <td>${eventBadge(event.type)}</td>
            <td>${esc(event.username)}</td>
            <td class="mono-dim">${esc(event.ip)}</td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="4" class="table-empty">BELUM ADA AKTIVITAS.</td></tr>`;

  const userFeed = users.length
    ? `<ul class="feed">${users
        .map(
          (item) => `<li>
            ${avatar(item.username)}
            <div><a href="/admin/pengguna/${item.id}">${esc(item.username)}</a><span>TERDAFTAR ${dateShort(item.createdAt).toUpperCase()}</span></div>
            <span class="feed-arrow" aria-hidden="true">→</span>
          </li>`,
        )
        .join('')}</ul>`
    : '<p class="dim-note">Belum ada pengguna.</p>';

  const bookFeed = books.length
    ? `<ul class="feed">${books
        .map(
          (book) => `<li>
            <span class="feed-mark" aria-hidden="true">▤</span>
            <div><a href="/admin/buku/${book.id}">${esc(book.title)}</a><span>${esc(ownerName(book))} · ${db.entries.filter((entry) => entry.bookId === book.id).length} LEMBAR</span></div>
            <span class="feed-arrow" aria-hidden="true">→</span>
          </li>`,
        )
        .join('')}</ul>`
    : '<p class="dim-note">Belum ada buku.</p>';

  const chart = activity
    .map(
      (day) => `<div class="chart-col" title="${day.count} masuk">
        <span class="chart-bar bar-l${day.level}"></span>
        <span class="chart-label">${day.label}</span>
      </div>`,
    )
    .join('');

  return adminLayout({
    user,
    csrf,
    active: 'ikhtisar',
    title: 'Ikhtisar',
    body: `${adminHead(
      `RUANG KONTROL // ${dateLong(new Date()).toUpperCase()}`,
      'IKHTISAR',
      `Selamat datang kembali, ${esc(user.username)}. Semua akses tercatat di sini.`,
      `<a class="btn btn-ghost" href="/" target="_blank" rel="noopener">LIHAT SITUS <span aria-hidden="true">↗</span></a>
       <a class="btn btn-solid" href="/admin/buku">+ BUKU BARU</a>`,
    )}
    ${notice(ok, err)}
    <div class="stat-grid">
      <article class="stat-card"><span>PENGGUNA</span><strong>${Number(stats.users).toString().padStart(2, '0')}</strong><em>${Number(stats.admins)} ADMINISTRATOR</em></article>
      <article class="stat-card"><span>BUKU</span><strong>${Number(stats.books).toString().padStart(2, '0')}</strong><em>${Number(stats.entries)} CATATAN</em></article>
      <article class="stat-card"><span>LOG MASUK</span><strong>${Number(stats.logins).toString().padStart(2, '0')}</strong><em>SEJAK ARSIP DIBUKA</em></article>
      <article class="stat-card"><span>AKSES GAGAL</span><strong>${Number(stats.failed).toString().padStart(2, '0')}</strong><em>PERCOBAAN DITOLAK</em></article>
      <article class="stat-card"><span>SESI AKTIF</span><strong>${Number(stats.sessions).toString().padStart(2, '0')}</strong><em>PERANGKAT TERHUBUNG</em></article>
    </div>
    <div class="admin-grid">
      <section class="panel" aria-labelledby="judul-log-terakhir">
        <div class="panel-head"><h2 id="judul-log-terakhir">LOG MASUK TERAKHIR</h2><a class="text-link" href="/admin/log">SEMUA <span aria-hidden="true">→</span></a></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>WAKTU</th><th>JENIS</th><th>PENGGUNA</th><th>ALAMAT</th></tr></thead>
            <tbody>${eventRows}</tbody>
          </table>
        </div>
      </section>
      <section class="panel" aria-labelledby="judul-grafik">
        <div class="panel-head"><h2 id="judul-grafik">AKTIVITAS 14 HARI</h2><span>MASUK / HARI</span></div>
        <div class="chart" role="img" aria-label="Grafik jumlah masuk selama 14 hari terakhir">${chart}</div>
        <p class="chart-note">Tinggi batang menunjukkan jumlah masuk. Data dihitung dari log.</p>
      </section>
      <section class="panel" aria-labelledby="judul-pengguna-baru">
        <div class="panel-head"><h2 id="judul-pengguna-baru">PENGGUNA BARU</h2><a class="text-link" href="/admin/pengguna">SEMUA <span aria-hidden="true">→</span></a></div>
        ${userFeed}
      </section>
      <section class="panel" aria-labelledby="judul-buku-terbaru">
        <div class="panel-head"><h2 id="judul-buku-terbaru">BUKU TERBARU</h2><a class="text-link" href="/admin/buku">SEMUA <span aria-hidden="true">→</span></a></div>
        ${bookFeed}
      </section>
    </div>
    <p class="admin-foot-note">ARSIP PRIBADI 1984 // ${esc(user.username.toUpperCase())} // SEMUA TINDAKAN DICATAT.</p>`,
  });
}

export function adminUsersPage({ user, csrf, rows, q = '' }) {
  const body = rows.length
    ? rows
        .map(
          (row) => `<tr>
            <td><div class="user-cell">${avatar(row.user.username)}<span>${esc(row.user.username)}</span></div></td>
            <td>${roleBadge(row.user)}</td>
            <td>${dateShort(row.user.createdAt).toUpperCase()}</td>
            <td>${row.user.lastLoginAt ? dateTime(row.user.lastLoginAt).toUpperCase() : 'BELUM PERNAH'}</td>
            <td class="mono-num">${Number(row.user.loginCount || 0)}</td>
            <td class="mono-num">${Number(row.bookCount || 0)}</td>
            <td class="mono-num">${Number(row.entryCount || 0)}</td>
            <td><a class="mini-link" href="/admin/pengguna/${row.user.id}">LIHAT <span aria-hidden="true">→</span></a></td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="8" class="table-empty">TIDAK ADA PENGGUNA YANG COCOK.</td></tr>`;

  return adminLayout({
    user,
    csrf,
    active: 'pengguna',
    title: 'Pengguna',
    body: `${adminHead(
      'RUANG KONTROL // DAFTAR AKUN',
      'PENGGUNA',
      'Semua identitas yang pernah dibuat, beserta jejak masuk terakhir.',
      `<a class="btn btn-ghost" href="/admin/log">LOG MASUK <span aria-hidden="true">→</span></a>`,
    )}
    <form class="filter-bar" method="get" action="/admin/pengguna">
      <label class="sr-only" for="q">Cari pengguna</label>
      <input id="q" name="q" value="${esc(q)}" placeholder="CARI NAMA PENGGUNA..." autocomplete="off" maxlength="40">
      <button class="btn btn-ghost" type="submit">CARI</button>
      ${q ? `<a class="text-link" href="/admin/pengguna">RESET</a>` : ''}
      <span class="filter-count">${rows.length} AKUN</span>
    </form>
    <section class="panel">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>PENGGUNA</th><th>PERAN</th><th>TERDAFTAR</th><th>TERAKHIR MASUK</th><th>MASUK</th><th>BUKU</th><th>CATATAN</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>
    <p class="admin-foot-note">LOG MASUK MENYIMPAN ALAMAT IP DAN PERANGKAT. HORMATI PRIVASI PENGGUNA.</p>`,
  });
}

export function adminUserPage({ user, csrf, target, books, entryCount, events, sessionCount }) {
  const bookRows = books.length
    ? books
        .map(
          (book) => `<tr>
            <td class="mono-dim">${bookNo(book)}</td>
            <td><a href="/admin/buku/${book.id}">${esc(book.title)}</a></td>
            <td>${visibilityBadge(book)}</td>
            <td class="mono-num">${db.entries.filter((entry) => entry.bookId === book.id).length}</td>
            <td>${dateShort(book.updatedAt).toUpperCase()}</td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="5" class="table-empty">PENGGUNA INI BELUM PUNYA BUKU.</td></tr>`;

  const eventRows = events.length
    ? events
        .map(
          (event) => `<tr>
            <td>${dateTime(event.at).toUpperCase()}</td>
            <td>${eventBadge(event.type)}</td>
            <td>${esc(deviceLabel(event.ua))}</td>
            <td class="mono-dim">${esc(event.ip)}</td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="4" class="table-empty">BELUM ADA AKTIVITAS.</td></tr>`;

  return adminLayout({
    user,
    csrf,
    active: 'pengguna',
    title: target.username,
    body: `<nav class="crumbs"><a href="/admin/pengguna">PENGGUNA</a><span aria-hidden="true">/</span><span>${esc(target.username.toUpperCase())}</span></nav>
    ${adminHead(
      `AKUN // ${target.id.slice(-8).toUpperCase()}`,
      esc(target.username.toUpperCase()),
      `Terdaftar ${dateLong(target.createdAt)}. ${target.role === 'admin' ? 'Akun administrator.' : 'Akun pengguna biasa.'} Terakhir masuk: ${target.lastLoginAt ? dateTime(target.lastLoginAt) : '—'}.`,
      `<a class="btn btn-ghost" href="/admin/pengguna"><span aria-hidden="true">←</span> DAFTAR</a>`,
    )}
    <div class="stat-grid stat-grid-sm">
      <article class="stat-card"><span>MASUK</span><strong>${Number(target.loginCount || 0)}</strong><em>SEJAK TERDAFTAR</em></article>
      <article class="stat-card"><span>BUKU</span><strong>${books.length}</strong><em>DIMILIKI</em></article>
      <article class="stat-card"><span>CATATAN</span><strong>${Number(entryCount)}</strong><em>DITULIS</em></article>
      <article class="stat-card"><span>SESI AKTIF</span><strong>${Number(sessionCount)}</strong><em>PERANGKAT</em></article>
    </div>
    <section class="panel">
      <div class="panel-head"><h2>BUKU MILIK</h2><span>${books.length}</span></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>BERKAS</th><th>JUDUL</th><th>AKSES</th><th>LEMBAR</th><th>DIPERBARUI</th></tr></thead>
          <tbody>${bookRows}</tbody>
        </table>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>RIWAYAT AKTIVITAS</h2><span>${events.length}</span></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>WAKTU</th><th>JENIS</th><th>PERANGKAT</th><th>ALAMAT</th></tr></thead>
          <tbody>${eventRows}</tbody>
        </table>
      </div>
    </section>`,
  });
}

export function adminLogPage({ user, csrf, events, jenis = 'semua', counts = {} }) {
  const filters = [
    ['semua', 'SEMUA'],
    ['masuk', 'MASUK'],
    ['daftar', 'DAFTAR'],
    ['gagal', 'GAGAL'],
    ['admin', 'ADMIN'],
    ['keluar', 'KELUAR'],
  ];

  const chips = filters
    .map(
      ([key, label]) => `<a class="chip ${jenis === key ? 'is-active' : ''}" href="/admin/log${key === 'semua' ? '' : `?jenis=${key}`}">${label} <span>${Number(counts[key] || 0)}</span></a>`,
    )
    .join('');

  const rows = events.length
    ? events
        .map(
          (event) => `<tr>
            <td>${dateTime(event.at).toUpperCase()}</td>
            <td>${eventBadge(event.type)}</td>
            <td>${esc(event.username)}</td>
            <td class="mono-dim">${esc(event.ip)}</td>
            <td title="${esc(event.ua)}">${esc(deviceLabel(event.ua))}</td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="5" class="table-empty">TIDAK ADA CATATAN UNTUK FILTER INI.</td></tr>`;

  return adminLayout({
    user,
    csrf,
    active: 'log',
    title: 'Log Masuk',
    body: `${adminHead(
      'RUANG KONTROL // JEJAK AKSES',
      'LOG MASUK',
      'Daftar siapa yang masuk, kapan, dan dari mana. Maksimal 300 kejadian terakhir ditampilkan.',
      `<a class="btn btn-ghost" href="/admin/pengguna">PENGGUNA <span aria-hidden="true">→</span></a>`,
    )}
    <div class="chip-bar">${chips}</div>
    <section class="panel">
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>WAKTU</th><th>JENIS</th><th>PENGGUNA</th><th>ALAMAT IP</th><th>PERANGKAT</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
    <p class="admin-foot-note">WAKTU DITAMPILKAN DALAM ZONA ASIA/JAKARTA (WIB).</p>`,
  });
}

export function adminBooksPage({ user, csrf, books, users, error = '', values = {}, ok = '' }) {
  const title = values.title || '';
  const description = values.description || '';
  const ownerId = values.ownerId || '';
  const visibility = values.visibility || 'private';

  const ownerOptions = users
    .map(
      (item) => `<option value="${item.id}" ${ownerId === item.id ? 'selected' : ''}>${esc(item.username)}${item.role === 'admin' ? ' (ADMIN)' : ''}</option>`,
    )
    .join('');

  const rows = books.length
    ? books
        .map(
          (book) => `<tr>
            <td class="mono-dim">${bookNo(book)}</td>
            <td><a href="/admin/buku/${book.id}">${esc(book.title)}</a><span class="cell-sub">${esc(excerpt(book.description, 70))}</span></td>
            <td>${esc(ownerName(book))}</td>
            <td>${visibilityBadge(book)}</td>
            <td class="mono-num">${db.entries.filter((entry) => entry.bookId === book.id).length}</td>
            <td>${dateShort(book.updatedAt).toUpperCase()}</td>
            <td><a class="mini-link" href="/admin/buku/${book.id}">KELOLA <span aria-hidden="true">→</span></a></td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="7" class="table-empty">BELUM ADA BUKU.</td></tr>`;

  return adminLayout({
    user,
    csrf,
    active: 'buku',
    title: 'Buku',
    body: `${adminHead(
      'RUANG KONTROL // PERPUSTAKAAN',
      'BUKU',
      'Tambahkan buku untuk pengguna, atur aksesnya, atau buka lembar baru.',
      `<a class="btn btn-ghost" href="#form-buku">+ BUKU BARU</a>`,
    )}
    ${notice(ok, error)}
    <div class="admin-books-layout">
      <section class="panel" id="form-buku">
        <div class="panel-head"><h2>TAMBAH BUKU</h2><span>BARU</span></div>
        <form class="form" method="post" action="/admin/buku">
          ${csrfField(csrf)}
          <div class="field">
            <label for="admin-book-title">JUDUL BUKU</label>
            <input id="admin-book-title" name="title" value="${esc(title)}" required maxlength="120" placeholder="contoh: ARSIP NAMA PENERIMA">
          </div>
          <div class="field">
            <label for="admin-book-desc">KETERANGAN</label>
            <textarea id="admin-book-desc" name="description" rows="3" maxlength="1000" placeholder="Keterangan singkat buku...">${esc(description)}</textarea>
          </div>
          <div class="field">
            <label for="admin-book-owner">PEMILIK</label>
            <select id="admin-book-owner" name="ownerId">
              <option value="" ${ownerId === '' ? 'selected' : ''}>— TANPA PEMILIK (ADMIN) —</option>
              ${ownerOptions}
            </select>
            <small>Pemilik dapat menulis dan mengatur buku ini.</small>
          </div>
          <div class="field">
            <label for="admin-book-visibility">AKSES BACA</label>
            <select id="admin-book-visibility" name="visibility">
              <option value="private" ${visibility !== 'public' ? 'selected' : ''}>PRIBADI — hanya pemilik &amp; admin</option>
              <option value="public" ${visibility === 'public' ? 'selected' : ''}>PUBLIK — semua pengguna terdaftar</option>
            </select>
          </div>
          <button class="btn btn-solid btn-block" type="submit">SIMPAN BUKU <span aria-hidden="true">→</span></button>
        </form>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>SEMUA BUKU</h2><span>${books.length}</span></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>BERKAS</th><th>JUDUL</th><th>PEMILIK</th><th>AKSES</th><th>LEMBAR</th><th>DIPERBARUI</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>
    </div>`,
  });
}

export function adminBookPage({ user, csrf, book, entries, users, ok = '', error = '', values = {} }) {
  const title = values.title ?? book.title;
  const description = values.description ?? book.description;
  const ownerId = values.ownerId ?? book.ownerId ?? '';
  const visibility = values.visibility ?? book.visibility;

  const ownerOptions = users
    .map(
      (item) => `<option value="${item.id}" ${ownerId === item.id ? 'selected' : ''}>${esc(item.username)}${item.role === 'admin' ? ' (ADMIN)' : ''}</option>`,
    )
    .join('');

  const rows = entries.length
    ? entries
        .map(
          (entry) => `<tr>
            <td>${dateShort(entry.createdAt).toUpperCase()}</td>
            <td><a href="/entri/${entry.id}">${esc(entry.title) || 'TANPA JUDUL'}</a><span class="cell-sub">${esc(excerpt(entry.content, 80))}</span></td>
            <td>${esc(userById(entry.authorId)?.username || '—')}</td>
            <td class="mono-num">${wordCount(entry.content)}</td>
            <td>
              <div class="row-actions">
                <a class="mini-link" href="/entri/${entry.id}/ubah">UBAH</a>
                <form method="post" action="/entri/${entry.id}/hapus" data-confirm="Hapus catatan &quot;${esc(entry.title || 'Tanpa Judul')}&quot;?">
                  ${csrfField(csrf)}
                  <input type="hidden" name="kembali" value="/admin/buku/${book.id}">
                  <button class="mini-link danger" type="submit">HAPUS</button>
                </form>
              </div>
            </td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="5" class="table-empty">BELUM ADA CATATAN.</td></tr>`;

  return adminLayout({
    user,
    csrf,
    active: 'buku',
    title: book.title,
    body: `<nav class="crumbs"><a href="/admin/buku">BUKU</a><span aria-hidden="true">/</span><span>${bookNo(book)}</span></nav>
    ${adminHead(
      `BERKAS ${bookNo(book)} // KELOLA`,
      esc(book.title.toUpperCase()),
      `Pemilik: ${esc(ownerName(book))}. ${entries.length} lembar.`,
      `<a class="btn btn-ghost" href="/buku/${book.id}" target="_blank" rel="noopener">LIHAT BUKU <span aria-hidden="true">↗</span></a>
       <a class="btn btn-solid" href="/buku/${book.id}/tulis">+ LEMBAR BARU</a>`,
    )}
    ${notice(ok, error)}
    <div class="admin-grid">
      <section class="panel">
        <div class="panel-head"><h2>PENGATURAN BUKU</h2><span>EDIT</span></div>
        <form class="form" method="post" action="/admin/buku/${book.id}/ubah">
          ${csrfField(csrf)}
          <div class="field">
            <label for="edit-book-title">JUDUL BUKU</label>
            <input id="edit-book-title" name="title" value="${esc(title)}" required maxlength="120">
          </div>
          <div class="field">
            <label for="edit-book-desc">KETERANGAN</label>
            <textarea id="edit-book-desc" name="description" rows="3" maxlength="1000">${esc(description)}</textarea>
          </div>
          <div class="field">
            <label for="edit-book-owner">PEMILIK</label>
            <select id="edit-book-owner" name="ownerId">
              <option value="" ${ownerId === '' ? 'selected' : ''}>— TANPA PEMILIK (ADMIN) —</option>
              ${ownerOptions}
            </select>
          </div>
          <div class="field">
            <label for="edit-book-visibility">AKSES BACA</label>
            <select id="edit-book-visibility" name="visibility">
              <option value="private" ${visibility !== 'public' ? 'selected' : ''}>PRIBADI — hanya pemilik &amp; admin</option>
              <option value="public" ${visibility === 'public' ? 'selected' : ''}>PUBLIK — semua pengguna terdaftar</option>
            </select>
          </div>
          <button class="btn btn-solid btn-block" type="submit">SIMPAN PERUBAHAN <span aria-hidden="true">→</span></button>
        </form>
      </section>
      <aside class="rail">
        <div class="panel">
          <div class="panel-head"><h2>STATISTIK</h2><span>BERKAS</span></div>
          <dl class="stat-list">
            <div><dt>PEMILIK</dt><dd>${esc(ownerName(book))}</dd></div>
            <div><dt>DIBUAT</dt><dd>${dateShort(book.createdAt).toUpperCase()}</dd></div>
            <div><dt>DIPERBARUI</dt><dd>${dateShort(book.updatedAt).toUpperCase()}</dd></div>
            <div><dt>LEMBAR</dt><dd>${entries.length}</dd></div>
            <div><dt>AKSES</dt><dd>${book.visibility === 'public' ? 'PUBLIK' : 'PRIBADI'}</dd></div>
          </dl>
        </div>
        <div class="panel danger-panel">
          <div class="panel-head"><h2>HAPUS BUKU</h2><span class="badge badge-dashed">PERMANEN</span></div>
          <p class="panel-copy">Menghapus buku akan menghapus ${entries.length} lembar sekaligus. Tidak ada pemulihan.</p>
          <form method="post" action="/admin/buku/${book.id}/hapus" data-confirm="Hapus buku &quot;${esc(book.title)}&quot; beserta ${entries.length} catatan? Tindakan ini permanen.">
            ${csrfField(csrf)}
            <button class="btn btn-danger btn-block" type="submit">HAPUS BUKU INI</button>
          </form>
        </div>
      </aside>
    </div>
    <section class="panel">
      <div class="panel-head"><h2>CATATAN DALAM BUKU</h2><span>${entries.length}</span></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>TANGGAL</th><th>JUDUL</th><th>PENULIS</th><th>KATA</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`,
  });
}

export function errorPage({ user, csrf, status = 404, heading = 'ARSIP TIDAK DITEMUKAN', message = 'Halaman yang kamu cari tidak ada di arsip ini.' }) {
  return layout({
    user,
    csrf,
    active: '',
    title: `${status} — ${heading}`,
    bodyClass: 'error-page',
    showFooter: false,
    body: `<section class="error-shell">
      <p class="kicker"><span class="tag">KESALAHAN ${Number(status)}</span> <span>AKSES DIHENTIKAN</span></p>
      <h1 class="display display-sm">${esc(heading)}</h1>
      <p class="lede">${esc(message)}</p>
      <div class="actions">
        <a class="btn btn-solid" href="/">KEMBALI KE BERANDA <span aria-hidden="true">→</span></a>
        ${user ? '<a class="btn btn-ghost" href="/perpustakaan">PERPUSTAKAAN</a>' : ''}
      </div>
      <span class="error-ghost" aria-hidden="true">${Number(status)}</span>
    </section>`,
  });
}
