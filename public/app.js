(() => {
  const timeFormat = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Jakarta',
  });

  const clocks = document.querySelectorAll('[data-clock]');
  const tick = () => {
    const value = timeFormat.format(new Date()).replace(/\./g, ':');
    clocks.forEach((clock) => {
      clock.textContent = value;
    });
  };

  if (clocks.length) {
    tick();
    window.setInterval(tick, 1000);
  }

  const topbar = document.querySelector('[data-topbar]');
  const toggle = document.querySelector('[data-nav-toggle]');

  if (topbar && toggle) {
    const close = () => {
      topbar.classList.remove('nav-open');
      toggle.setAttribute('aria-expanded', 'false');
    };

    toggle.addEventListener('click', () => {
      const open = topbar.classList.toggle('nav-open');
      toggle.setAttribute('aria-expanded', String(open));
    });

    topbar.querySelectorAll('.nav a').forEach((link) => link.addEventListener('click', close));

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });

    document.addEventListener('click', (event) => {
      if (!topbar.contains(event.target)) close();
    });
  }

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const message = form.getAttribute('data-confirm');
    if (message && !window.confirm(message)) {
      event.preventDefault();
    }
  });
})();
