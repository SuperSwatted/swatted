(function () {
  'use strict';

  const $ = (root, selector) => root.querySelector(selector);

  function create(container, options = {}) {
    if (!container) throw new Error('Chat container is missing.');
    const state = {
      room: options.room || 'global',
      meta: options.meta || { title: 'Global lobby', emoji: '🌐', sub: 'Everyone on Swatted' },
      joined: false,
      messages: [],
      typingTimer: null,
      lastTypingSent: 0,
      socket: null,
    };

    container.innerHTML = `
      <div class="chat-app">
        <div class="chat-head">
          <span class="chat-head-icon" data-chat-emoji>🌐</span>
          <div class="chat-head-info">
            <span class="chat-title" data-chat-title>Global lobby</span>
            <span class="chat-sub"><span class="live-dot"></span><span data-chat-status>Connecting...</span></span>
          </div>
          <button class="chat-close" type="button" data-chat-close aria-label="Close chat" hidden>×</button>
        </div>
        <div class="chat-users-strip" data-chat-users>
          <span class="chat-sub">Connecting to lobby...</span>
        </div>
        <div class="chat-messages" data-chat-messages>
          <div class="chat-empty">
            <span class="chat-empty-icon">📡</span>
            <h4>Connecting to the lobby</h4>
            <p>One second while we find everyone.</p>
          </div>
        </div>
        <div class="chat-typing" data-chat-typing></div>
        <form class="chat-compose" data-chat-form>
          <div class="chat-input-wrap">
            <textarea class="chat-input" data-chat-input rows="1" maxlength="500" placeholder="Message the lobby..." aria-label="Chat message"></textarea>
            <button class="chat-send" type="submit" aria-label="Send message">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.4l17.4-8.4L3.4 3.6 3.3 10l12 2-12 2z"/></svg>
            </button>
          </div>
          <div class="chat-hint">
            <span>Enter to send · Shift+Enter for a new line</span>
            <span data-chat-name>Guest</span>
          </div>
        </form>
        <div class="chat-offline" data-chat-offline hidden>Chat is reconnecting...</div>
      </div>`;

    const els = {
      title: $(container, '[data-chat-title]'),
      emoji: $(container, '[data-chat-emoji]'),
      status: $(container, '[data-chat-status]'),
      users: $(container, '[data-chat-users]'),
      messages: $(container, '[data-chat-messages]'),
      typing: $(container, '[data-chat-typing]'),
      form: $(container, '[data-chat-form]'),
      input: $(container, '[data-chat-input]'),
      name: $(container, '[data-chat-name]'),
      close: $(container, '[data-chat-close]'),
      offline: $(container, '[data-chat-offline]'),
    };

    if (options.showClose && els.close) {
      els.close.hidden = false;
      els.close.addEventListener('click', () => options.onClose?.());
    }

    function applyMeta(meta) {
      if (!meta) return;
      state.meta = meta;
      els.title.textContent = meta.title || 'Lobby';
      els.emoji.textContent = meta.emoji || '💬';
      els.input.placeholder = meta.placeholder || 'Message the lobby...';
      document.title = options.documentTitle === false ? document.title : `${meta.title || 'Lobby'} — Swatted`;
    }

    function currentName() {
      return Swatted.getName();
    }

    function updateNameUI() {
      const name = currentName();
      els.name.textContent = name || 'No name yet';
      els.name.classList.toggle('name-warning', !name);
    }

    function statusText(count) {
      if (!currentName()) return 'Pick a name to join';
      if (!state.joined) return 'Connecting...';
      return `${count || 0} online`;
    }

    function renderUsers(users = []) {
      const name = currentName();
      els.status.textContent = statusText(users.length);
      if (!users.length) {
        els.users.innerHTML = `<span class="chat-sub">No one else here yet</span>`;
        return;
      }
      els.users.innerHTML = '';
      users.forEach((user) => {
        const pill = document.createElement('span');
        pill.className = `chat-user-pill${user.id === state.socket?.id ? ' is-you' : ''}`;
        const avatar = document.createElement('span');
        avatar.className = 'avatar';
        avatar.textContent = Swatted.initialFor(user.name);
        avatar.style.background = user.color;
        avatar.style.color = '#080a05';
        const label = document.createElement('span');
        label.textContent = user.id === state.socket?.id ? `${user.name} (you)` : user.name;
        pill.append(avatar, label);
        els.users.appendChild(pill);
      });
      if (name) els.name.textContent = name;
    }

    function scrollIfNearBottom() {
      const el = els.messages;
      return el.scrollHeight - el.scrollTop - el.clientHeight < 100;
    }

    function scrollToBottom() {
      els.messages.scrollTop = els.messages.scrollHeight;
    }

    function clearMessages() {
      els.messages.innerHTML = '';
      state.messages = [];
    }

    function renderEmpty() {
      const name = currentName();
      els.messages.innerHTML = `
        <div class="chat-empty">
          <span class="chat-empty-icon">${name ? '👋' : '🏷️'}</span>
          <h4>${name ? 'You’re in the lobby' : 'Pick a display name'}</h4>
          <p>${name ? 'Say hi. Everyone in this lobby sees your messages.' : 'Choose a name so other players know who they are talking to.'}</p>
          ${name ? '' : '<button class="btn btn-primary btn-sm" type="button" data-chat-pick-name style="margin-top:12px;">Choose a name</button>'}
        </div>`;
      $(els.messages, '[data-chat-pick-name]')?.addEventListener('click', () => Swatted.openNameModal());
    }

    function appendSystem(text) {
      const item = document.createElement('div');
      item.className = 'chat-system';
      item.textContent = text;
      els.messages.appendChild(item);
      scrollToBottom();
    }

    function appendMessage(message) {
      const stick = scrollIfNearBottom();
      if (!state.messages.length) {
        const empty = $(els.messages, '.chat-empty');
        if (empty) empty.remove();
      }
      state.messages.push(message);

      const item = document.createElement('div');
      item.className = 'chat-msg';
      if (message.sender && message.sender === state.socket?.id) item.classList.add('is-self');

      const avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.textContent = Swatted.initialFor(message.name);
      avatar.style.background = message.color || '#c6ff3d';
      avatar.style.color = '#080a05';

      const body = document.createElement('div');
      body.className = 'chat-msg-body';

      const top = document.createElement('div');
      top.className = 'chat-msg-top';
      const name = document.createElement('span');
      name.className = 'chat-msg-name';
      name.textContent = message.name || 'Guest';
      name.style.setProperty('--msg-color', message.color || '#c6ff3d');
      const time = document.createElement('span');
      time.className = 'chat-msg-time';
      time.textContent = Swatted.timeShort(message.ts);
      top.append(name, time);

      const text = document.createElement('p');
      text.className = 'chat-msg-text';
      text.textContent = message.text || '';

      body.append(top, text);
      item.append(avatar, body);
      els.messages.appendChild(item);

      if (stick) scrollToBottom();
    }

    function join() {
      if (!state.socket || !state.socket.connected) return;
      const name = currentName();
      updateNameUI();
      if (!name) {
        state.joined = false;
        els.status.textContent = 'Pick a name to join';
        renderEmpty();
        return;
      }
      state.joined = false;
      els.status.textContent = 'Joining lobby...';
      state.socket.emit('chat:join', { room: state.room, name });
    }

    function connect() {
      if (typeof window.io !== 'function') {
        els.status.textContent = 'Chat unavailable';
        els.offline.hidden = false;
        els.offline.textContent = 'Chat could not load. Refresh the page.';
        return;
      }

      state.socket = window.io({ reconnection: true });

      state.socket.on('connect', () => {
        els.offline.hidden = true;
        join();
      });

      state.socket.on('connect_error', () => {
        els.offline.hidden = false;
        els.offline.textContent = 'Chat is reconnecting...';
        els.status.textContent = 'Offline';
      });

      state.socket.on('chat:joined', (payload) => {
        state.joined = true;
        clearMessages();
        const messages = payload.messages || [];
        if (!messages.length) renderEmpty();
        else messages.forEach(appendMessage);
        renderUsers(payload.users || []);
        els.status.textContent = `${payload.users?.length || 1} online`;
        setTimeout(scrollToBottom, 20);
        if (options.autoFocus !== false) els.input.focus({ preventScroll: true });
      });

      state.socket.on('chat:message', (message) => {
        appendMessage(message);
      });

      state.socket.on('chat:presence', (payload) => {
        const users = payload.users || [];
        renderUsers(users);
        options.onPresence?.(users);
      });

      state.socket.on('chat:system', (payload) => {
        if (payload?.text) appendSystem(payload.text);
      });

      state.socket.on('chat:typing', (payload) => {
        if (!payload?.name) return;
        els.typing.textContent = `${payload.name} is typing...`;
        clearTimeout(state.typingTimer);
        state.typingTimer = setTimeout(() => {
          els.typing.textContent = '';
        }, 2400);
      });

      state.socket.on('chat:error', (payload) => {
        if (payload?.message) Swatted.toast(payload.message, 'error');
      });
    }

    function send() {
      const text = els.input.value.trim();
      if (!text) return;
      if (!currentName()) {
        Swatted.openNameModal();
        Swatted.toast('Pick a display name before chatting.', 'info');
        return;
      }
      if (!state.joined) {
        Swatted.toast('Still joining the lobby — try again in a second.', 'info');
        return;
      }
      state.socket.emit('chat:message', { text });
      els.input.value = '';
      els.input.style.height = 'auto';
      els.input.focus();
    }

    els.form.addEventListener('submit', (event) => {
      event.preventDefault();
      send();
    });

    els.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        send();
      }
    });

    els.input.addEventListener('input', () => {
      els.input.style.height = 'auto';
      els.input.style.height = `${Math.min(els.input.scrollHeight, 88)}px`;
      const now = Date.now();
      if (state.joined && now - state.lastTypingSent > 1200) {
        state.lastTypingSent = now;
        state.socket.emit('chat:typing');
      }
    });

    window.addEventListener('swatted:name', () => {
      updateNameUI();
      if (state.socket?.connected) join();
    });

    window.addEventListener('beforeunload', () => {
      state.socket?.emit('chat:leave');
    });

    updateNameUI();
    applyMeta(state.meta);
    connect();

    const api = {
      setRoom(room, meta) {
        const changed = room !== state.room;
        state.room = room;
        applyMeta(meta);
        updateNameUI();
        if (!changed) return;
        state.joined = false;
        clearMessages();
        renderEmpty();
        els.typing.textContent = '';
        if (state.socket?.connected) join();
      },
      getRoom() {
        return state.room;
      },
      getSocket() {
        return state.socket;
      },
      focus() {
        els.input.focus();
      },
      destroy() {
        state.socket?.emit('chat:leave');
        state.socket?.disconnect();
      },
    };

    return api;
  }

  window.SwattedChat = { create };
})();
