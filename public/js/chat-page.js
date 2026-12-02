(function () {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const params = new URLSearchParams(window.location.search);
  let rooms = { global: 0, games: [] };
  let activeRoom = params.get('room') || 'global';
  let chat = null;

  function metaFor(room) {
    if (room === 'global') {
      return {
        title: 'Global lobby',
        emoji: '🌐',
        sub: 'Everyone on Swatted',
        placeholder: 'Say something to everyone...',
      };
    }
    const slug = room.replace(/^game:/, '');
    const game = rooms.games.find((item) => item.slug === slug);
    if (!game) {
      return { title: 'Game lobby', emoji: '🎮', sub: 'Game lobby', placeholder: 'Message the lobby...' };
    }
    return {
      title: `${game.title} lobby`,
      emoji: game.emoji || '🎮',
      sub: 'Game lobby',
      placeholder: `Message the ${game.title} lobby...`,
    };
  }

  function setURL(room) {
    const next = new URLSearchParams(window.location.search);
    if (room === 'global') next.delete('room');
    else next.set('room', room);
    const query = next.toString();
    history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }

  function updateCount(room, count) {
    const el = document.querySelector(`[data-room-count="${room.replace(/"/g, '')}"]`);
    if (el) {
      el.textContent = String(count);
      el.classList.toggle('has-people', count > 0);
    }
    if (room === activeRoom) {
      const label = document.querySelector('[data-active-online]');
      if (label) label.textContent = String(count);
    }
  }

  function renderRooms() {
    const list = $('#roomList');
    if (!list) return;
    const games = [...(rooms.games || [])].sort((a, b) => {
      if ((b.online || 0) !== (a.online || 0)) return (b.online || 0) - (a.online || 0);
      return a.title.localeCompare(b.title);
    });

    list.innerHTML = '';
    const entries = [
      { room: 'global', emoji: '🌐', title: 'Global lobby', sub: 'Everyone on Swatted', count: rooms.global || 0 },
      ...games.map((game) => ({
        room: `game:${game.slug}`,
        emoji: game.emoji || '🎮',
        title: game.title,
        sub: 'Game lobby',
        count: game.online || 0,
      })),
    ];

    entries.forEach((entry) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `room-item${entry.room === activeRoom ? ' is-active' : ''}`;
      button.dataset.room = entry.room;
      button.innerHTML = `
        <span class="room-emoji">${Swatted.escapeHtml(entry.emoji)}</span>
        <span class="room-info">
          <span class="room-name">${Swatted.escapeHtml(entry.title)}</span>
          <span class="room-sub">${Swatted.escapeHtml(entry.sub)}</span>
        </span>
        <span class="room-count${entry.count ? ' has-people' : ''}" data-room-count="${Swatted.escapeHtml(entry.room)}">
          ${entry.count ? '<span class="live-dot"></span>' : ''}${entry.count}
        </span>`;
      list.appendChild(button);
    });
  }

  function selectRoom(room, options = {}) {
    if (room !== 'global' && !rooms.games.some((game) => `game:${game.slug}` === room)) room = 'global';
    activeRoom = room;
    document.querySelectorAll('.room-item').forEach((item) => {
      item.classList.toggle('is-active', item.dataset.room === room);
    });
    chat?.setRoom(room, metaFor(room));
    if (!options.silent) setURL(room);
    const activeEntry =
      room === 'global'
        ? { count: rooms.global || 0 }
        : rooms.games.find((game) => `game:${game.slug}` === room) || { count: 0 };
    const activeLabel = document.querySelector('[data-active-online]');
    if (activeLabel) activeLabel.textContent = String(activeEntry.count || 0);
  }

  async function refreshRooms() {
    try {
      rooms = await Swatted.fetchJSON('/api/rooms');
      if (activeRoom !== 'global' && !rooms.games.some((game) => `game:${game.slug}` === activeRoom)) {
        activeRoom = 'global';
      }
      renderRooms();
      selectRoom(activeRoom, { silent: true });
    } catch {
      const list = $('#roomList');
      if (list && !list.children.length) {
        list.innerHTML = `<div class="rail-empty">Could not load lobbies. Refresh the page.</div>`;
      }
    }
  }

  function init() {
    chat = SwattedChat.create($('#chatMount'), {
      room: activeRoom,
      meta: metaFor(activeRoom),
      showClose: false,
      onPresence(users) {
        updateCount(activeRoom, users.length);
      },
    });

    $('#roomList')?.addEventListener('click', (event) => {
      const item = event.target.closest('.room-item');
      if (!item) return;
      selectRoom(item.dataset.room);
    });

    refreshRooms();
    setInterval(refreshRooms, 15000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
