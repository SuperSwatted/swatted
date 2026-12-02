/*
 * Chat stand-in for the static GitHub Pages build. There is no server to relay
 * messages, so the chat surfaces explain that and stay read-only instead of
 * spinning on a dead Socket.IO connection.
 */
(function () {
  'use strict';

  function escape(value) {
    if (window.Swatted && Swatted.escapeHtml) return Swatted.escapeHtml(value);
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function create(container, options) {
    options = options || {};
    var meta = options.meta || { title: 'Lobby', emoji: '💬' };
    var room = options.room || 'global';
    var titleEl;
    var emojiEl;

    container.innerHTML =
      '<div class="chat-app">' +
      '  <div class="chat-head">' +
      '    <span class="chat-head-icon" data-static-chat-emoji>' + escape(meta.emoji || '💬') + '</span>' +
      '    <div class="chat-head-info">' +
      '      <span class="chat-title" data-static-chat-title>' + escape(meta.title || 'Lobby') + '</span>' +
      '      <span class="chat-sub">Static build · no live relay</span>' +
      '    </div>' +
      (options.showClose
        ? '    <button class="chat-close" type="button" data-static-chat-close aria-label="Close chat">×</button>'
        : '') +
      '  </div>' +
      '  <div class="chat-messages">' +
      '    <div class="chat-empty">' +
      '      <span class="chat-empty-icon">📡</span>' +
      '      <h4>Live chat is offline</h4>' +
      '      <p>This is the static GitHub Pages build, so there is no server to relay messages. Run the Node server or the Cloudflare deployment for live lobbies.</p>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    titleEl = container.querySelector('[data-static-chat-title]');
    emojiEl = container.querySelector('[data-static-chat-emoji]');
    container.querySelector('[data-static-chat-close]')?.addEventListener('click', function () {
      options.onClose?.();
    });

    options.onPresence?.([]);

    return {
      setRoom: function (nextRoom, nextMeta) {
        room = nextRoom || 'global';
        if (nextMeta) {
          if (titleEl) titleEl.textContent = nextMeta.title || 'Lobby';
          if (emojiEl) emojiEl.textContent = nextMeta.emoji || '💬';
        }
        options.onPresence?.([]);
      },
      getRoom: function () {
        return room;
      },
      getSocket: function () {
        return null;
      },
      focus: function () {},
      destroy: function () {},
    };
  }

  window.SwattedChat = { create: create };
})();
