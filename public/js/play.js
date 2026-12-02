(function () {
  'use strict';

  const $ = (selector) => document.querySelector(selector);

  function getSlug() {
    const parts = window.location.pathname.split('/').filter(Boolean);
    return decodeURIComponent(parts[parts.length - 1] || '');
  }

  function openMobileChat() {
    document.body.classList.add('chat-open');
  }

  function closeMobileChat() {
    document.body.classList.remove('chat-open');
  }

  async function init() {
    const slug = getSlug();
    if (!slug) {
      window.location.replace(Swatted.url('/games'));
      return;
    }

    let game;
    try {
      const data = await Swatted.fetchJSON(`/api/games/${encodeURIComponent(slug)}`);
      game = data.game;
    } catch {
      window.location.replace(Swatted.url('/games'));
      return;
    }

    document.title = `${game.title} — Swatted`;
    $('[data-stage-emoji]').textContent = game.emoji || '🎮';
    $('[data-stage-title]').textContent = game.title;
    $('[data-stage-sub]').textContent = `${game.category || 'Game'} lobby`;
    const openTab = $('#openTab');
    openTab.href = Swatted.url(`/game-content/${encodeURIComponent(game.slug)}/`);
    openTab.title = `Open ${game.title} in a new tab`;

    const frame = $('#gameFrame');
    const loading = $('#stageLoading');
    frame.src = Swatted.url(`/game-content/${encodeURIComponent(game.slug)}/`);
    frame.addEventListener('load', () => {
      setTimeout(() => loading?.classList.add('is-hidden'), 250);
    });
    setTimeout(() => loading?.classList.add('is-hidden'), 12000);

    Swatted.fetchJSON(`/api/games/${encodeURIComponent(game.slug)}/play`, { method: 'POST' }).catch(() => {});

    SwattedChat.create($('#chatMount'), {
      room: `game:${game.slug}`,
      meta: {
        title: `${game.title} lobby`,
        emoji: game.emoji || '🎮',
        sub: `${game.category || 'Game'} · game lobby`,
        placeholder: `Message the ${game.title} lobby...`,
      },
      showClose: true,
      autoFocus: false,
      onClose: closeMobileChat,
      onPresence(users) {
        const count = users.length;
        const sub = $('[data-stage-sub]');
        if (sub) sub.textContent = `${count} in lobby`;
        const fab = $('#fabCount');
        if (fab) fab.textContent = String(count);
      },
    });

    $('#chatFab')?.addEventListener('click', openMobileChat);
    $('#chatScrim')?.addEventListener('click', closeMobileChat);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && document.body.classList.contains('chat-open')) {
        closeMobileChat();
      }
    });

    $('#fullscreenBtn')?.addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) {
          await $('.game-stage').requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        Swatted.toast('Fullscreen was blocked by the browser.', 'error');
      }
    });

    document.addEventListener('fullscreenchange', () => {
      const btn = $('#fullscreenBtn');
      if (!btn) return;
      btn.title = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
      btn.setAttribute('aria-label', btn.title);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
