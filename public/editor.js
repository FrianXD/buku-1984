(() => {
  const form = document.getElementById('entry-form');
  if (!(form instanceof HTMLFormElement)) return;

  const area = form.querySelector('#entry-content');
  const title = form.querySelector('#entry-title');
  const hidden = form.querySelector('input[name="entryId"]');
  const status = document.getElementById('save-status');
  const counter = document.getElementById('word-count');
  if (!area || !title || !hidden || !status || !counter) return;

  const bookId = form.dataset.bookId || '';
  const csrf = form.dataset.csrf || '';
  let entryId = form.dataset.entryId || '';
  let startedWithEntry = Boolean(entryId);
  let timer = 0;
  let inFlight = null;
  let dirty = false;
  let submitting = false;

  const countWords = (text) => {
    const trimmed = text.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  };

  const updateCounter = () => {
    counter.textContent = `${countWords(area.value)} KATA · ${area.value.length} HURUF`;
  };

  const setStatus = (message, state) => {
    status.textContent = message;
    status.dataset.state = state;
  };

  const snapshot = () => JSON.stringify({ title: title.value, content: area.value });

  const schedule = () => {
    dirty = true;
    setStatus('BELUM TERSIMPAN', 'dirty');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      save();
    }, 1200);
  };

  async function save() {
    if (inFlight) {
      try {
        await inFlight;
      } catch {
        /* percobaan sebelumnya akan menangani statusnya sendiri */
      }
    }

    if (!entryId && !area.value.trim() && !title.value.trim()) {
      setStatus('DRAF BARU', 'idle');
      dirty = false;
      return false;
    }

    const before = snapshot();
    setStatus('MENYIMPAN…', 'saving');

    inFlight = (async () => {
      const response = await fetch('/api/entri', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
        },
        body: JSON.stringify({
          bookId,
          entryId: entryId || null,
          title: title.value,
          content: area.value,
        }),
      });

      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }

      if (!response.ok || !data.id) {
        throw new Error(data.error || 'Gagal menyimpan catatan.');
      }

      entryId = data.id;
      hidden.value = entryId;
      form.dataset.entryId = entryId;

      if (!startedWithEntry) {
        startedWithEntry = true;
        window.history.replaceState(null, '', `/entri/${encodeURIComponent(entryId)}/ubah`);
      }

      if (snapshot() === before) {
        dirty = false;
        setStatus(`TERSIMPAN ${data.savedAt || ''}`.trim(), 'saved');
      } else {
        dirty = true;
        setStatus('PERUBAHAN BARU — MENUNGGU SIMPAN', 'dirty');
        window.clearTimeout(timer);
        timer = window.setTimeout(save, 900);
      }

      return data;
    })();

    try {
      const result = await inFlight;
      inFlight = null;
      return result;
    } catch (error) {
      inFlight = null;
      dirty = true;
      setStatus(error.message ? `GAGAL: ${error.message.toUpperCase()}` : 'GAGAL MENYIMPAN — COBA LAGI', 'error');
      return null;
    }
  }

  area.addEventListener('input', () => {
    updateCounter();
    schedule();
  });

  title.addEventListener('input', schedule);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submitting = true;
    window.clearTimeout(timer);

    if (!area.value.trim() && !title.value.trim()) {
      setStatus('TULIS SESUATU DAHULU', 'error');
      submitting = false;
      return;
    }

    const result = await save();
    if (result && entryId) {
      window.location.href = `/entri/${encodeURIComponent(entryId)}`;
      return;
    }
    submitting = false;
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      save();
    }
  });

  window.addEventListener('beforeunload', (event) => {
    if (dirty && !submitting) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  updateCounter();
  if (entryId) {
    setStatus(status.textContent || 'TERSIMPAN', 'saved');
  } else {
    setStatus('DRAF BARU', 'idle');
  }
})();
