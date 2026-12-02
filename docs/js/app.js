(function () {
  'use strict';

  const NAME_KEY = 'swatted.name';
  const PROMPT_KEY = 'swatted.namePrompted';
  const COLORS = [
    '#c6ff3d',
    '#65e6ff',
    '#ff8b5c',
    '#d49bff',
    '#ffd447',
    '#ff7bc5',
    '#7dffb2',
    '#a8b8ff',
  ];
  const RANDOM_NAMES = [
    'NightOwl',
    'GhostByte',
    'NeonViper',
    'PixelRogue',
    'EchoNine',
    'StaticKid',
    'LimeWire',
    'ZeroChill',
    'MangoMayhem',
    'SneakyPanda',
    'TurboToast',
    'GlitchMob',
  ];

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function colorForName(name) {
    let hash = 0;
    const text = String(name || 'guest');
    for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return COLORS[hash % COLORS.length];
  }

  function initialFor(name) {
    const text = String(name || '?').trim();
    return text ? text.slice(0, 1).toUpperCase() : '?';
  }

  // Server builds use root-absolute paths. The static GitHub Pages build
  // installs SwattedStatic.resolve so links work from nested folders.
  function url(path) {
    const resolver = window.SwattedStatic && window.SwattedStatic.resolve;
    return typeof resolver === 'function' ? resolver(path) : path;
  }

  function getName() {
    try {
      return localStorage.getItem(NAME_KEY) || '';
    } catch {
      return '';
    }
  }

  function setName(raw, options = {}) {
    const name = String(raw ?? '')
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 20);
    if (!name) return false;
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch {
      /* storage can be disabled */
    }
    updateUserUI();
    window.dispatchEvent(new CustomEvent('swatted:name', { detail: { name } }));
    if (!options.silent) toast(`You're in as ${name}`, 'success');
    return true;
  }

  function updateUserUI() {
    const name = getName();
    const chip = document.getElementById('userChip');
    if (!chip) return;
    const label = chip.querySelector('[data-user-name]');
    const avatar = chip.querySelector('[data-user-avatar]');
    if (label) label.textContent = name || 'Set name';
    if (avatar) {
      avatar.textContent = name ? initialFor(name) : '+';
      avatar.style.background = name ? colorForName(name) : 'rgba(255,255,255,.08)';
      avatar.style.color = name ? '#080a05' : 'var(--text)';
    }
    const menuName = document.querySelector('[data-menu-name]');
    if (menuName) menuName.textContent = name || 'Guest';
    const menuSub = document.querySelector('[data-menu-sub]');
    if (menuSub) menuSub.textContent = name ? 'Display name' : 'Choose a display name to chat';
    const setNameItem = document.querySelector('[data-action="set-name"]');
    if (setNameItem) setNameItem.textContent = name ? 'Change display name' : 'Set display name';
  }

  function toast(message, type = 'info') {
    let stack = document.getElementById('toastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'toastStack';
      stack.className = 'toast-stack';
      document.body.appendChild(stack);
    }
    const item = document.createElement('div');
    item.className = `toast toast-${type}`;
    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.textContent = type === 'success' ? '✓' : type === 'error' ? '!' : 'i';
    const text = document.createElement('span');
    text.textContent = message;
    item.append(icon, text);
    stack.appendChild(item);
    requestAnimationFrame(() => item.classList.add('is-visible'));
    setTimeout(() => {
      item.classList.remove('is-visible');
      setTimeout(() => item.remove(), 250);
    }, 3200);
  }

  function headerHTML(page) {
    const nav = [
      ['home', '/', 'Home'],
      ['games', '/games', 'Games'],
      ['chat', '/chat', 'Chat'],
    ];
    const links = nav
      .map(
        ([key, href, label]) =>
          `<a class="nav-link ${page === key ? 'is-active' : ''}" href="${url(href)}">${label}${
            key === 'chat' ? '<span class="live-dot"></span>' : ''
          }</a>`
      )
      .join('');
    return `
      <header class="site-header">
        <div class="header-inner">
          <a class="brand" href="${url('/')}" aria-label="Swatted home">
            <span class="brand-logo"><img src="${url('/assets/logo.png')}" alt=""></span>
            <span class="brand-text">
              <span class="brand-name">SWATTED</span>
              <span class="brand-sub">UNBLOCKED ARCADE</span>
            </span>
          </a>
          <nav class="main-nav" aria-label="Main navigation">${links}</nav>
          <div class="header-actions">
            <a class="online-chip" href="${url('/chat')}" title="Players chatting right now">
              <span class="live-dot"></span><span data-header-online>0</span><span class="online-label">online</span>
            </a>
            <div class="user-wrap">
              <button class="user-chip" id="userChip" type="button" aria-haspopup="menu" aria-expanded="false">
                <span class="avatar" data-user-avatar>+</span>
                <span class="user-name" data-user-name>Set name</span>
                <svg class="chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>
              </button>
              <div class="user-menu" id="userMenu" role="menu" hidden>
                <div class="user-menu-head">
                  <span class="user-menu-name" data-menu-name>Guest</span>
                  <span class="user-menu-sub" data-menu-sub>Choose a display name to chat</span>
                </div>
                <button type="button" class="user-menu-item" data-action="set-name" role="menuitem">Set display name</button>
                <a class="user-menu-item" href="${url('/chat')}" role="menuitem">Open the chat</a>
                <a class="user-menu-item" href="${url('/admin')}" role="menuitem">Admin panel</a>
              </div>
            </div>
            <button class="mobile-menu-btn" id="mobileMenuBtn" type="button" aria-label="Open menu" aria-expanded="false">
              <span></span><span></span>
            </button>
          </div>
        </div>
        <div class="mobile-nav" id="mobileNav" hidden>
          <a class="${page === 'home' ? 'is-active' : ''}" href="${url('/')}">Home</a>
          <a class="${page === 'games' ? 'is-active' : ''}" href="${url('/games')}">Games</a>
          <a class="${page === 'chat' ? 'is-active' : ''}" href="${url('/chat')}">Chat</a>
          <a href="${url('/admin')}">Admin</a>
        </div>
      </header>`;
  }

  function footerHTML() {
    return `
      <footer class="site-footer">
        <div class="container footer-grid">
          <div class="footer-brand">
            <a class="brand" href="${url('/')}">
              <span class="brand-logo brand-logo-sm"><img src="${url('/assets/logo.png')}" alt=""></span>
              <span class="brand-text"><span class="brand-name">SWATTED</span><span class="brand-sub">UNBLOCKED ARCADE</span></span>
            </a>
            <p>Browser games and live lobbies for the space between classes. No downloads. No accounts. Just a name.</p>
          </div>
          <div class="footer-col">
            <span class="footer-title">Play</span>
            <a href="${url('/games')}">All games</a>
            <a href="${url('/games?sort=trending')}">Trending</a>
            <a href="${url('/chat')}">Live lobbies</a>
          </div>
          <div class="footer-col">
            <span class="footer-title">Hang out</span>
            <a href="${url('/chat')}">Global chat</a>
            <a href="${url('/games')}">Find a lobby</a>
            <button type="button" class="link-button" data-action="set-name">Change display name</button>
          </div>
          <div class="footer-col">
            <span class="footer-title">Site</span>
            <a href="${url('/admin')}">Admin</a>
            <a href="${url('/api/games')}" target="_blank" rel="noreferrer">Game API</a>
            <span class="footer-muted">v1.0</span>
          </div>
        </div>
        <div class="container footer-bottom">
          <span>© ${new Date().getFullYear()} Swatted. Built for the bell-between.</span>
          <span class="footer-status"><span class="live-dot"></span> All systems playable</span>
        </div>
      </footer>`;
  }

  function nameModalHTML() {
    return `
      <div class="modal-backdrop name-modal" id="nameModal" hidden>
        <div class="modal-card name-card" role="dialog" aria-modal="true" aria-labelledby="nameTitle">
          <button class="modal-x" type="button" data-action="dismiss-name" aria-label="Close">×</button>
          <div class="name-card-glow"></div>
          <div class="name-logo"><img src="${url('/assets/logo.png')}" alt="Swatted"></div>
          <span class="eyebrow"><span class="live-dot"></span> Welcome to Swatted</span>
          <h2 id="nameTitle">What should we<br><em>call you?</em></h2>
          <p class="name-sub">No signup. Your display name is how everyone sees you in game lobbies and chat.</p>
          <form id="nameForm" autocomplete="off">
            <label class="field-label" for="displayNameInput">Display name</label>
            <div class="name-input-row">
              <div class="name-input-wrap">
                <span class="at">@</span>
                <input id="displayNameInput" name="displayName" maxlength="20" placeholder="NightOwl" autocomplete="off" spellcheck="false" required>
              </div>
              <button class="dice-btn" type="button" id="randomName" title="Surprise me" aria-label="Pick a random name">✦</button>
            </div>
            <div class="name-chips" id="nameChips">
              ${['GhostByte', 'NeonViper', 'PixelRogue', 'StaticKid']
                .map((name) => `<button type="button" class="name-chip" data-name="${name}">${name}</button>`)
                .join('')}
            </div>
            <button class="btn btn-primary btn-wide" type="submit">Enter Swatted <span>→</span></button>
          </form>
          <button class="text-button" type="button" data-action="dismiss-name">Just browsing for now</button>
          <p class="name-foot">You can change this anytime from the top-right menu.</p>
        </div>
      </div>`;
  }

  function openNameModal(options = {}) {
    const modal = document.getElementById('nameModal');
    if (!modal) return;
    modal.hidden = false;
    document.body.classList.add('modal-open');
    const input = document.getElementById('displayNameInput');
    if (input) {
      input.value = getName();
      setTimeout(() => {
        input.focus();
        input.select();
      }, 80);
    }
    if (options.firstVisit) {
      try {
        sessionStorage.setItem(PROMPT_KEY, '1');
      } catch {
        /* ignore */
      }
    }
  }

  function closeNameModal() {
    const modal = document.getElementById('nameModal');
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove('modal-open');
  }

  function mountShell() {
    const page = document.body.dataset.page || 'home';
    const headerMount = document.getElementById('site-header');
    if (headerMount) headerMount.outerHTML = headerHTML(page);
    const footerMount = document.getElementById('site-footer');
    if (footerMount) footerMount.outerHTML = footerHTML();
    if (!document.getElementById('nameModal')) {
      document.body.insertAdjacentHTML('beforeend', nameModalHTML());
    }
    updateUserUI();

    const chip = document.getElementById('userChip');
    const menu = document.getElementById('userMenu');
    chip?.addEventListener('click', (event) => {
      event.stopPropagation();
      const willOpen = menu.hidden;
      menu.hidden = !willOpen;
      chip.setAttribute('aria-expanded', String(willOpen));
    });
    document.addEventListener('click', (event) => {
      if (!menu || menu.hidden) return;
      if (!event.target.closest('.user-wrap')) {
        menu.hidden = true;
        chip?.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menu && !menu.hidden) {
        menu.hidden = true;
        chip?.setAttribute('aria-expanded', 'false');
      }
    });

    const mobileBtn = document.getElementById('mobileMenuBtn');
    const mobileNav = document.getElementById('mobileNav');
    mobileBtn?.addEventListener('click', () => {
      mobileNav.hidden = !mobileNav.hidden;
      mobileBtn.classList.toggle('is-open', !mobileNav.hidden);
      mobileBtn.setAttribute('aria-expanded', String(!mobileNav.hidden));
    });

    document.querySelectorAll('[data-action="set-name"]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        if (menu) menu.hidden = true;
        openNameModal();
      });
    });
    document.querySelectorAll('[data-action="dismiss-name"]').forEach((button) => {
      button.addEventListener('click', closeNameModal);
    });

    const nameForm = document.getElementById('nameForm');
    nameForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = document.getElementById('displayNameInput');
      if (!setName(input?.value)) {
        toast('Pick a display name first.', 'error');
        return;
      }
      closeNameModal();
    });
    document.getElementById('randomName')?.addEventListener('click', () => {
      const input = document.getElementById('displayNameInput');
      const pick = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
      if (input) {
        input.value = pick;
        input.focus();
      }
    });
    document.querySelectorAll('.name-chip').forEach((button) => {
      button.addEventListener('click', () => {
        const input = document.getElementById('displayNameInput');
        if (input) {
          input.value = button.dataset.name || '';
          input.focus();
        }
      });
    });

    document.getElementById('nameModal')?.addEventListener('click', (event) => {
      if (event.target.id === 'nameModal') closeNameModal();
    });

    if (!getName()) {
      let prompted = false;
      try {
        prompted = sessionStorage.getItem(PROMPT_KEY) === '1';
      } catch {
        /* ignore */
      }
      if (!prompted) setTimeout(() => openNameModal({ firstVisit: true }), 450);
    }

    refreshHeaderStats();
    setInterval(refreshHeaderStats, 30000);
  }

  async function refreshHeaderStats() {
    const el = document.querySelector('[data-header-online]');
    if (!el) return;
    try {
      const response = await fetch('/api/stats');
      if (!response.ok) return;
      const stats = await response.json();
      el.textContent = String(stats.online ?? 0);
    } catch {
      /* ignore */
    }
  }

  async function fetchJSON(url, options = {}) {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `Request failed (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function formatNumber(value) {
    const number = Number(value) || 0;
    if (number >= 1000000) return `${(number / 1000000).toFixed(1).replace(/\.0$/, '')}m`;
    if (number >= 1000) return `${(number / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(number);
  }

  function timeShort(ts) {
    const date = new Date(Number(ts) || Date.now());
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function coverMarkup(game) {
    const accent = /^#[0-9a-f]{6}$/i.test(game.accent || '') ? game.accent : '#c6ff3d';
    if (game.cover) {
      return `<div class="game-cover has-image" style="--accent:${accent}">
        <img src="${escapeHtml(game.cover)}" alt="" loading="lazy">
        <span class="cover-scan"></span>
      </div>`;
    }
    return `<div class="game-cover" style="--accent:${accent}">
      <span class="cover-grid"></span>
      <span class="cover-emoji">${escapeHtml(game.emoji || '🎮')}</span>
      <span class="cover-word">${escapeHtml((game.title || '').split(' ')[0] || 'PLAY')}</span>
      <span class="cover-scan"></span>
    </div>`;
  }

  function gameCard(game, options = {}) {
    const card = document.createElement('a');
    card.className = `game-card${options.compact ? ' game-card-compact' : ''}`;
    card.href = url(`/play/${encodeURIComponent(game.slug)}`);
    card.dataset.slug = game.slug;
    const online = Number(game.online) || 0;
    card.innerHTML = `
      <div class="game-cover-wrap">
        ${coverMarkup(game)}
        ${online ? `<span class="online-badge"><span class="live-dot"></span>${online} in lobby</span>` : ''}
        ${game.featured ? '<span class="featured-badge">Featured</span>' : ''}
        <span class="play-fab"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></span>
      </div>
      <div class="game-body">
        <div class="game-title-row">
          <h3>${escapeHtml(game.title)}</h3>
          <span class="game-plays">${formatNumber(game.plays)} plays</span>
        </div>
        <div class="game-meta">
          <span class="game-category">${escapeHtml(game.category || 'Other')}</span>
          ${(game.tags || []).slice(0, 2).map((tag) => `<span class="game-tag">${escapeHtml(tag)}</span>`).join('')}
        </div>
      </div>`;
    return card;
  }

  function renderGames(container, games, options = {}) {
    if (!container) return;
    container.innerHTML = '';
    if (!games.length) {
      container.innerHTML = `<div class="empty-state"><span class="empty-icon">🕹️</span><h3>No games here yet</h3><p>Try another search or category. Admins can add one from the admin panel.</p></div>`;
      return;
    }
    const fragment = document.createDocumentFragment();
    games.forEach((game) => fragment.appendChild(gameCard(game, options)));
    container.appendChild(fragment);
  }

  window.Swatted = {
    getName,
    setName,
    openNameModal,
    closeNameModal,
    toast,
    escapeHtml,
    colorForName,
    initialFor,
    fetchJSON,
    formatNumber,
    timeShort,
    gameCard,
    renderGames,
    refreshHeaderStats,
    url,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountShell);
  } else {
    mountShell();
  }
})();
