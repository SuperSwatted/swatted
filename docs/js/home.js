(function () {
  'use strict';

  const $ = (selector) => document.querySelector(selector);

  function setStat(selector, value) {
    const el = $(selector);
    if (el) el.textContent = Swatted.formatNumber(value);
  }

  function renderLive(rooms) {
    const container = $('#liveLobbies');
    if (!container) return;
    const live = [...(rooms.games || [])]
      .filter((room) => room.online > 0)
      .sort((a, b) => b.online - a.online)
      .slice(0, 6);

    if (!live.length) {
      container.innerHTML = `
        <div class="rail-empty">
          Quiet in here right now.<br>
          <a href="${Swatted.url('/games')}" style="color:var(--lime)">Start a lobby →</a>
        </div>`;
      return;
    }

    container.innerHTML = '';
    live.forEach((room) => {
      const link = document.createElement('a');
      link.className = 'live-item';
      link.href = Swatted.url(`/play/${encodeURIComponent(room.slug)}`);
      link.innerHTML = `
        <span class="live-emoji">${Swatted.escapeHtml(room.emoji || '🎮')}</span>
        <span class="live-info">
          <span class="live-name">${Swatted.escapeHtml(room.title)}</span>
          <span class="live-sub">Game lobby</span>
        </span>
        <span class="live-count">${room.online} ●</span>`;
      container.appendChild(link);
    });
  }

  async function refreshRooms() {
    try {
      const rooms = await Swatted.fetchJSON('/api/rooms');
      renderLive(rooms);
    } catch {
      /* keep whatever is on screen */
    }
  }

  async function init() {
    try {
      const [data, stats] = await Promise.all([
        Swatted.fetchJSON('/api/games'),
        Swatted.fetchJSON('/api/stats').catch(() => ({ games: 0, online: 0, plays: 0 })),
      ]);
      const games = data.games || [];

      setStat('[data-stat-games]', stats.games ?? games.length);
      setStat('[data-stat-online]', stats.online ?? 0);
      setStat('[data-stat-plays]', stats.plays ?? 0);

      const trending = [...games]
        .sort((a, b) => {
          if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
          if ((b.online || 0) !== (a.online || 0)) return (b.online || 0) - (a.online || 0);
          return (b.plays || 0) - (a.plays || 0);
        })
        .slice(0, 4);

      Swatted.renderGames($('#trendingGrid'), trending);
      Swatted.renderGames($('#homeGamesGrid'), games.slice(0, 8), { compact: true });
    } catch (err) {
      Swatted.toast('Could not load the game library.', 'error');
      const trending = $('#trendingGrid');
      if (trending) {
        trending.innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>The arcade is offline</h3><p>${Swatted.escapeHtml(err.message)}</p></div>`;
      }
    }

    refreshRooms();
    setInterval(refreshRooms, 15000);

    document.addEventListener('keydown', (event) => {
      const tag = document.activeElement?.tagName;
      if (event.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        event.preventDefault();
        $('#heroSearch input')?.focus();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
