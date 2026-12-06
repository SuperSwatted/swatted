/*
 * Serverless live chat for the static GitHub Pages build (and any static host).
 *
 * Uses MQTT over WebSockets (wss://) so players in the same lobby can exchange
 * messages, typing indicators, presence lists, and recent history directly
 * from static HTML/JS without a Node.js backend.
 */
(function () {
  'use strict';

  var BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
  ];
  var NAMESPACE = 'swatted/superswatted/v1';
  var MAX_HISTORY = 40;
  var PRESENCE_TTL_MS = 70000;
  var HEARTBEAT_MS = 25000;
  var HISTORY_STORAGE_PREFIX = 'swatted.static.history.';
  var COLOR_RE = /^#[0-9a-f]{6}$/i;

  var mqttLoader = null;
  var liveCounts = (window.SwattedStaticRooms = window.SwattedStaticRooms || {});

  function $(root, selector) {
    return root.querySelector(selector);
  }

  function randomId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return (
      Date.now().toString(36) +
      '-' +
      Math.random().toString(36).slice(2, 10) +
      '-' +
      Math.random().toString(36).slice(2, 10)
    );
  }

  function sanitizeRoom(room) {
    var raw = String(room || 'global').trim();
    if (!raw || raw === 'global') return 'global';
    var cleaned = raw.replace(/[^a-zA-Z0-9:_-]/g, '');
    return cleaned || 'global';
  }

  function sanitizeName(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 20);
  }

  function sanitizeText(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 500);
  }

  function safeColor(color, name) {
    if (typeof color === 'string' && COLOR_RE.test(color)) return color;
    if (window.Swatted && typeof Swatted.colorForName === 'function') {
      return Swatted.colorForName(name || 'Guest');
    }
    return '#c6ff3d';
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = function () {
        if (window.mqtt && typeof window.mqtt.connect === 'function') resolve(window.mqtt);
        else reject(new Error('MQTT global not found after loading ' + src));
      };
      script.onerror = function () {
        reject(new Error('Failed to load ' + src));
      };
      document.head.appendChild(script);
    });
  }

  function ensureMqtt() {
    if (window.mqtt && typeof window.mqtt.connect === 'function') {
      return Promise.resolve(window.mqtt);
    }
    if (!mqttLoader) {
      var localUrl =
        window.Swatted && typeof Swatted.url === 'function'
          ? Swatted.url('/js/mqtt.min.js')
          : '/js/mqtt.min.js';
      mqttLoader = loadScript(localUrl).catch(function () {
        return loadScript('https://cdn.jsdelivr.net/npm/mqtt@5/dist/mqtt.min.js');
      });
    }
    return mqttLoader;
  }

  function readCachedHistory(room) {
    try {
      var raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_PREFIX + room) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (m) {
        return m && typeof m.id === 'string' && typeof m.text === 'string';
      });
    } catch (error) {
      return [];
    }
  }

  function writeCachedHistory(room, messages) {
    try {
      localStorage.setItem(
        HISTORY_STORAGE_PREFIX + room,
        JSON.stringify(messages.slice(-MAX_HISTORY))
      );
    } catch (error) {
      /* storage can be disabled or full */
    }
  }

  function roomTopic(room, suffix) {
    return NAMESPACE + '/room/' + room + '/' + suffix;
  }

  function create(container, options) {
    if (!container) throw new Error('Chat container is missing.');
    options = options || {};

    var clientId = 'swatted-' + randomId().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    var state = {
      room: sanitizeRoom(options.room || 'global'),
      meta: options.meta || { title: 'Global lobby', emoji: '🌐', sub: 'Everyone on Swatted' },
      connected: false,
      joined: false,
      destroyed: false,
      brokerIndex: 0,
      client: null,
      messages: [],
      seenIds: new Set(),
      msgTimes: [],
      peersByRoom: Object.create(null),
      typingTimer: null,
      lastTypingSent: 0,
      heartbeatTimer: null,
      connectWatchdog: null,
      lastAnnouncedRoom: null,
      historySynced: false,
      liveStartIndex: 0,
      postJoinAnchor: null,
    };

    container.innerHTML =
      '<div class="chat-app">' +
      '  <div class="chat-head">' +
      '    <span class="chat-head-icon" data-chat-emoji>🌐</span>' +
      '    <div class="chat-head-info">' +
      '      <span class="chat-title" data-chat-title>Global lobby</span>' +
      '      <span class="chat-sub"><span class="live-dot"></span><span data-chat-status>Connecting...</span></span>' +
      '    </div>' +
      '    <button class="chat-close" type="button" data-chat-close aria-label="Close chat" hidden>×</button>' +
      '  </div>' +
      '  <div class="chat-users-strip" data-chat-users>' +
      '    <span class="chat-sub">Connecting to lobby...</span>' +
      '  </div>' +
      '  <div class="chat-messages" data-chat-messages>' +
      '    <div class="chat-empty">' +
      '      <span class="chat-empty-icon">📡</span>' +
      '      <h4>Connecting to the lobby</h4>' +
      '      <p>One second while we connect to live chat.</p>' +
      '    </div>' +
      '  </div>' +
      '  <div class="chat-typing" data-chat-typing></div>' +
      '  <form class="chat-compose" data-chat-form>' +
      '    <div class="chat-input-wrap">' +
      '      <textarea class="chat-input" data-chat-input rows="1" maxlength="500" placeholder="Message the lobby..." aria-label="Chat message"></textarea>' +
      '      <button class="chat-send" type="submit" aria-label="Send message">' +
      '        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.4l17.4-8.4L3.4 3.6 3.3 10l12 2-12 2z"/></svg>' +
      '      </button>' +
      '    </div>' +
      '    <div class="chat-hint">' +
      '      <span>Enter to send · Shift+Enter for a new line</span>' +
      '      <span data-chat-name>Guest</span>' +
      '    </div>' +
      '  </form>' +
      '  <div class="chat-offline" data-chat-offline hidden>Chat is reconnecting...</div>' +
      '</div>';

    var els = {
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
      els.close.addEventListener('click', function () {
        if (options.onClose) options.onClose();
      });
    }

    function applyMeta(meta) {
      if (!meta) return;
      state.meta = meta;
      els.title.textContent = meta.title || 'Lobby';
      els.emoji.textContent = meta.emoji || '💬';
      els.input.placeholder = meta.placeholder || 'Message the lobby...';
      if (options.documentTitle !== false) {
        document.title = (meta.title || 'Lobby') + ' — Swatted';
      }
    }

    function currentName() {
      return window.Swatted ? sanitizeName(Swatted.getName()) : '';
    }

    function updateNameUI() {
      var name = currentName();
      els.name.textContent = name || 'No name yet';
      els.name.classList.toggle('name-warning', !name);
    }

    function activeUsersForRoom(room) {
      var map = state.peersByRoom[room];
      var now = Date.now();
      var list = [];
      if (map) {
        Object.keys(map).forEach(function (id) {
          var peer = map[id];
          if (!peer || now - peer.ts > PRESENCE_TTL_MS) {
            delete map[id];
            return;
          }
          list.push(peer);
        });
      }
      if (state.joined && room === state.room && currentName()) {
        var hasSelf = list.some(function (u) {
          return u.id === clientId;
        });
        if (!hasSelf) {
          var n = currentName();
          list.push({ id: clientId, name: n, color: safeColor(null, n), ts: now });
        }
      }
      list.sort(function (a, b) {
        return a.name.localeCompare(b.name);
      });
      return list;
    }

    function syncLiveCounts() {
      var now = Date.now();
      var total = 0;
      Object.keys(liveCounts).forEach(function (k) {
        delete liveCounts[k];
      });
      Object.keys(state.peersByRoom).forEach(function (room) {
        var users = activeUsersForRoom(room);
        liveCounts[room] = users.length;
        total += users.length;
      });
      if (state.joined && currentName() && !liveCounts[state.room]) {
        liveCounts[state.room] = Math.max(1, activeUsersForRoom(state.room).length);
        total = Math.max(total, liveCounts[state.room]);
      }
      var headerEl = document.querySelector('[data-header-online]');
      if (headerEl) headerEl.textContent = String(total);
      if (now && typeof options.onPresence === 'function') {
        options.onPresence(activeUsersForRoom(state.room));
      }
    }

    function statusText(count) {
      if (!currentName()) return 'Pick a name to join';
      if (!state.connected) return 'Connecting...';
      if (!state.joined) return 'Joining lobby...';
      return (count || 0) + ' online';
    }

    function renderUsers() {
      var users = activeUsersForRoom(state.room);
      var name = currentName();
      els.status.textContent = statusText(users.length);
      if (!users.length) {
        els.users.innerHTML = '<span class="chat-sub">No one else here yet</span>';
      } else {
        els.users.innerHTML = '';
        users.forEach(function (user) {
          var pill = document.createElement('span');
          pill.className = 'chat-user-pill' + (user.id === clientId ? ' is-you' : '');
          var avatar = document.createElement('span');
          avatar.className = 'avatar';
          avatar.textContent = window.Swatted ? Swatted.initialFor(user.name) : user.name.slice(0, 1).toUpperCase();
          avatar.style.background = safeColor(user.color, user.name);
          avatar.style.color = '#080a05';
          var label = document.createElement('span');
          label.textContent = user.id === clientId ? user.name + ' (you)' : user.name;
          pill.append(avatar, label);
          els.users.appendChild(pill);
        });
      }
      if (name) els.name.textContent = name;
      syncLiveCounts();
    }

    function scrollIfNearBottom() {
      var el = els.messages;
      return el.scrollHeight - el.scrollTop - el.clientHeight < 100;
    }

    function scrollToBottom() {
      els.messages.scrollTop = els.messages.scrollHeight;
    }

    function clearMessages() {
      els.messages.innerHTML = '';
      state.messages = [];
      state.seenIds = new Set();
      state.historySynced = false;
      state.liveStartIndex = 0;
      state.postJoinAnchor = null;
    }

    function renderEmpty() {
      var name = currentName();
      els.messages.innerHTML =
        '<div class="chat-empty">' +
        '  <span class="chat-empty-icon">' + (name ? '👋' : '🏷️') + '</span>' +
        '  <h4>' + (name ? 'You’re in the lobby' : 'Pick a display name') + '</h4>' +
        '  <p>' +
        (name
          ? 'Say hi. Everyone in this lobby sees your messages.'
          : 'Choose a name so other players know who they are talking to.') +
        '</p>' +
        (name
          ? ''
          : '<button class="btn btn-primary btn-sm" type="button" data-chat-pick-name style="margin-top:12px;">Choose a name</button>') +
        '</div>';
      var pickBtn = $(els.messages, '[data-chat-pick-name]');
      if (pickBtn) {
        pickBtn.addEventListener('click', function () {
          if (window.Swatted) Swatted.openNameModal();
        });
      }
    }

    function appendSystem(text) {
      var item = document.createElement('div');
      item.className = 'chat-system';
      item.textContent = text;
      if (!state.postJoinAnchor) state.postJoinAnchor = item;
      els.messages.appendChild(item);
      scrollToBottom();
    }

    function buildMessageEl(message) {
      var item = document.createElement('div');
      item.className = 'chat-msg';
      if (message.sender && message.sender === clientId) item.classList.add('is-self');

      var avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.textContent = window.Swatted
        ? Swatted.initialFor(message.name)
        : String(message.name || '?').slice(0, 1).toUpperCase();
      avatar.style.background = safeColor(message.color, message.name);
      avatar.style.color = '#080a05';

      var body = document.createElement('div');
      body.className = 'chat-msg-body';

      var top = document.createElement('div');
      top.className = 'chat-msg-top';
      var nameEl = document.createElement('span');
      nameEl.className = 'chat-msg-name';
      nameEl.textContent = message.name || 'Guest';
      nameEl.style.setProperty('--msg-color', safeColor(message.color, message.name));
      var timeEl = document.createElement('span');
      timeEl.className = 'chat-msg-time';
      timeEl.textContent = window.Swatted ? Swatted.timeShort(message.ts) : '';
      top.append(nameEl, timeEl);

      var textEl = document.createElement('p');
      textEl.className = 'chat-msg-text';
      textEl.textContent = message.text || '';

      body.append(top, textEl);
      item.append(avatar, body);
      return item;
    }

    function appendMessage(message, opts) {
      opts = opts || {};
      if (!message || typeof message.id !== 'string' || state.seenIds.has(message.id)) return false;
      var text = sanitizeText(message.text);
      if (!text) return false;
      var name = sanitizeName(message.name) || 'Guest';
      var normalized = {
        id: message.id,
        sender: typeof message.sender === 'string' ? message.sender : '',
        name: name,
        color: safeColor(message.color, name),
        text: text,
        ts: opts.useLocalTime ? Date.now() : Number(message.ts) || Date.now(),
      };

      var stick = scrollIfNearBottom();
      if (!state.messages.length) {
        var empty = $(els.messages, '.chat-empty');
        if (empty) empty.remove();
      }

      state.seenIds.add(normalized.id);
      if (state.seenIds.size > 300) {
        var first = state.seenIds.values().next().value;
        state.seenIds.delete(first);
      }

      var item = buildMessageEl(normalized);
      if (opts.fromHistory) {
        var insertAt = Math.min(state.liveStartIndex, state.messages.length);
        state.messages.splice(insertAt, 0, normalized);
        state.liveStartIndex += 1;
        if (state.postJoinAnchor && state.postJoinAnchor.parentNode === els.messages) {
          els.messages.insertBefore(item, state.postJoinAnchor);
        } else {
          els.messages.appendChild(item);
        }
      } else {
        state.messages.push(normalized);
        if (opts.isCached) state.liveStartIndex = state.messages.length;
        if (opts.isLive && !state.postJoinAnchor) state.postJoinAnchor = item;
        els.messages.appendChild(item);
      }

      if (state.messages.length > MAX_HISTORY) {
        var overflow = state.messages.length - MAX_HISTORY;
        state.messages = state.messages.slice(-MAX_HISTORY);
        state.liveStartIndex = Math.max(0, state.liveStartIndex - overflow);
      }
      if (!opts.skipSave) writeCachedHistory(state.room, state.messages);

      if (stick) scrollToBottom();
      return true;
    }

    function publish(topic, payload, pubOpts) {
      if (!state.client || !state.client.connected) return;
      var body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      state.client.publish(topic, body, pubOpts || { qos: 0, retain: false });
    }

    function publishPresence(room) {
      var name = currentName();
      if (!name || !state.client || !state.client.connected) return;
      var payload = {
        id: clientId,
        name: name,
        color: safeColor(null, name),
        ts: Date.now(),
      };
      state.peersByRoom[room] = state.peersByRoom[room] || Object.create(null);
      state.peersByRoom[room][clientId] = payload;
      publish(roomTopic(room, 'presence/' + clientId), payload, { qos: 0, retain: true });
    }

    function clearPresence(room, announce, done) {
      var settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        if (done) done();
      }
      if (!room) {
        finish();
        return;
      }
      if (state.peersByRoom[room]) {
        delete state.peersByRoom[room][clientId];
      }
      if (state.client && state.client.connected) {
        var name = currentName();
        if (announce && name && state.joined) {
          publish(roomTopic(room, 'system'), {
            id: randomId(),
            sender: clientId,
            text: name + ' left the lobby',
            ts: Date.now(),
          });
        }
        var timer = setTimeout(finish, 250);
        state.client.publish(
          roomTopic(room, 'presence/' + clientId),
          '',
          { qos: 0, retain: true },
          function () {
            clearTimeout(timer);
            finish();
          }
        );
      } else {
        finish();
      }
    }

    function loadInitialRoomHistory() {
      clearMessages();
      var cached = readCachedHistory(state.room);
      if (cached.length) {
        cached.forEach(function (msg) {
          appendMessage(msg, { skipSave: true, isCached: true });
        });
        setTimeout(scrollToBottom, 20);
      } else {
        renderEmpty();
      }
    }

    function joinCurrentRoom() {
      var name = currentName();
      updateNameUI();
      if (!name) {
        state.joined = false;
        renderUsers();
        if (!state.messages.length) renderEmpty();
        return;
      }
      if (!state.connected) {
        renderUsers();
        return;
      }
      var rejoining = state.lastAnnouncedRoom === state.room && state.joined;
      state.joined = true;
      state.lastAnnouncedRoom = state.room;
      publishPresence(state.room);
      if (!state.messages.length) renderEmpty();
      renderUsers();

      if (!rejoining) {
        publish(roomTopic(state.room, 'system'), {
          id: randomId(),
          sender: clientId,
          text: name + ' joined the lobby',
          ts: Date.now(),
        });
        publish(roomTopic(state.room, 'history-req'), {
          requester: clientId,
          ts: Date.now(),
        });
      }
      if (options.autoFocus !== false && document.activeElement !== els.input) {
        els.input.focus({ preventScroll: true });
      }
    }

    function handleIncoming(topic, rawPayload) {
      var parts = topic.slice(NAMESPACE.length + 1).split('/');
      if (parts[0] !== 'room' || parts.length < 3) return;
      var room = parts[1];
      var kind = parts[2];
      var textPayload = rawPayload ? rawPayload.toString() : '';

      if (kind === 'presence') {
        var peerId = parts[3];
        if (!peerId) return;
        state.peersByRoom[room] = state.peersByRoom[room] || Object.create(null);
        if (!textPayload) {
          delete state.peersByRoom[room][peerId];
          if (room === state.room) renderUsers();
          else syncLiveCounts();
          return;
        }
        try {
          var peer = JSON.parse(textPayload);
          if (!peer || typeof peer.name !== 'string') return;
          if (Date.now() - (Number(peer.ts) || 0) > PRESENCE_TTL_MS) {
            delete state.peersByRoom[room][peerId];
          } else {
            var pName = sanitizeName(peer.name) || 'Guest';
            state.peersByRoom[room][peerId] = {
              id: peerId,
              name: pName,
              color: safeColor(peer.color, pName),
              ts: Number(peer.ts) || Date.now(),
            };
          }
          if (room === state.room) renderUsers();
          else syncLiveCounts();
        } catch (error) {
          /* ignore malformed presence */
        }
        return;
      }

      if (room !== state.room || !textPayload) return;

      var data;
      try {
        data = JSON.parse(textPayload);
      } catch (error) {
        return;
      }
      if (!data || typeof data !== 'object') return;

      if (kind === 'msg') {
        appendMessage(data, { isLive: true, useLocalTime: true });
        return;
      }

      if (kind === 'system') {
        if (data.sender === clientId || !data.text) return;
        if (typeof data.id === 'string') {
          if (state.seenIds.has(data.id)) return;
          state.seenIds.add(data.id);
        }
        appendSystem(String(data.text).slice(0, 120));
        return;
      }

      if (kind === 'typing') {
        if (data.id === clientId || !data.name) return;
        els.typing.textContent = sanitizeName(data.name) + ' is typing...';
        clearTimeout(state.typingTimer);
        state.typingTimer = setTimeout(function () {
          els.typing.textContent = '';
        }, 2400);
        return;
      }

      if (kind === 'history-req') {
        if (!state.joined || !state.messages.length || data.requester === clientId) return;
        var targetRequester = data.requester;
        var replyRoom = state.room;
        setTimeout(function () {
          if (state.destroyed || !state.connected || state.room !== replyRoom) return;
          publish(roomTopic(replyRoom, 'history-res'), {
            target: targetRequester,
            messages: state.messages.slice(-30),
          });
        }, 120 + Math.floor(Math.random() * 450));
        return;
      }

      if (kind === 'history-res') {
        if (state.historySynced) return;
        if (data.target && data.target !== clientId) return;
        if (!Array.isArray(data.messages)) return;
        state.historySynced = true;
        var added = false;
        data.messages.forEach(function (msg) {
          if (appendMessage(msg, { fromHistory: true, skipSave: true })) added = true;
        });
        if (added) writeCachedHistory(state.room, state.messages);
      }
    }

    function stopTimers() {
      clearInterval(state.heartbeatTimer);
      clearTimeout(state.connectWatchdog);
      state.heartbeatTimer = null;
      state.connectWatchdog = null;
    }

    function connectBroker(mqttLib) {
      if (state.destroyed) return;
      stopTimers();

      if (state.client) {
        try {
          state.client.end(true);
        } catch (error) {
          /* ignore */
        }
        state.client = null;
      }

      var brokerUrl = BROKERS[state.brokerIndex % BROKERS.length];
      var activeRoom = state.room;
      state.connected = false;
      renderUsers();

      var client = mqttLib.connect(brokerUrl, {
        clientId: clientId,
        clean: true,
        connectTimeout: 8000,
        reconnectPeriod: 4000,
        keepalive: 30,
        will: {
          topic: roomTopic(activeRoom, 'presence/' + clientId),
          payload: '',
          qos: 0,
          retain: true,
        },
      });
      state.client = client;

      state.connectWatchdog = setTimeout(function () {
        if (state.destroyed || state.connected || state.client !== client) return;
        state.brokerIndex += 1;
        connectBroker(mqttLib);
      }, 9000);

      client.on('connect', function () {
        if (state.destroyed || state.client !== client) return;
        clearTimeout(state.connectWatchdog);
        state.connected = true;
        els.offline.hidden = true;

        client.subscribe(
          [roomTopic(activeRoom, '#'), NAMESPACE + '/room/+/presence/+'],
          { qos: 0 },
          function () {
            if (!state.destroyed && state.client === client) {
              joinCurrentRoom();
            }
          }
        );

        clearInterval(state.heartbeatTimer);
        state.heartbeatTimer = setInterval(function () {
          if (state.destroyed || !state.connected) return;
          if (state.joined && currentName()) publishPresence(state.room);
          renderUsers();
        }, HEARTBEAT_MS);
      });

      client.on('message', function (topic, payload) {
        if (state.destroyed || state.client !== client) return;
        handleIncoming(topic, payload);
      });

      client.on('reconnect', function () {
        if (state.destroyed || state.client !== client) return;
        state.connected = false;
        els.offline.hidden = false;
        els.offline.textContent = 'Chat is reconnecting...';
        renderUsers();
      });

      client.on('offline', function () {
        if (state.destroyed || state.client !== client) return;
        state.connected = false;
        els.offline.hidden = false;
        els.offline.textContent = 'Chat is reconnecting...';
        renderUsers();
      });

      client.on('error', function () {
        if (state.destroyed || state.client !== client) return;
        els.offline.hidden = false;
        els.offline.textContent = 'Chat is reconnecting...';
      });
    }

    function send() {
      var text = sanitizeText(els.input.value);
      if (!text) return;
      var name = currentName();
      if (!name) {
        if (window.Swatted) {
          Swatted.openNameModal();
          Swatted.toast('Pick a display name before chatting.', 'info');
        }
        return;
      }
      if (!state.connected || !state.joined) {
        if (window.Swatted) Swatted.toast('Still joining the lobby — try again in a second.', 'info');
        return;
      }

      var now = Date.now();
      state.msgTimes = state.msgTimes.filter(function (t) {
        return now - t < 5000;
      });
      if (state.msgTimes.length >= 6) {
        if (window.Swatted) Swatted.toast('Slow down a little.', 'error');
        return;
      }
      state.msgTimes.push(now);

      var message = {
        id: randomId(),
        sender: clientId,
        name: name,
        color: safeColor(null, name),
        text: text,
        ts: now,
      };
      appendMessage(message, { isLive: true });
      publish(roomTopic(state.room, 'msg'), message);
      els.input.value = '';
      els.input.style.height = 'auto';
      els.input.focus();
    }

    els.form.addEventListener('submit', function (event) {
      event.preventDefault();
      send();
    });

    els.input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        send();
      }
    });

    els.input.addEventListener('input', function () {
      els.input.style.height = 'auto';
      els.input.style.height = Math.min(els.input.scrollHeight, 88) + 'px';
      var now = Date.now();
      var name = currentName();
      if (state.connected && state.joined && name && now - state.lastTypingSent > 1200) {
        state.lastTypingSent = now;
        publish(roomTopic(state.room, 'typing'), { id: clientId, name: name, ts: now });
      }
    });

    function onNameChange() {
      updateNameUI();
      if (state.connected) joinCurrentRoom();
      else renderUsers();
    }

    function onUnload() {
      clearPresence(state.room, true);
    }

    window.addEventListener('swatted:name', onNameChange);
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);

    updateNameUI();
    applyMeta(state.meta);
    loadInitialRoomHistory();

    ensureMqtt()
      .then(function (mqttLib) {
        connectBroker(mqttLib);
      })
      .catch(function () {
        els.status.textContent = 'Chat unavailable';
        els.offline.hidden = false;
        els.offline.textContent = 'Could not load chat relay. Refresh the page.';
      });

    return {
      setRoom: function (nextRoom, nextMeta) {
        var cleanNext = sanitizeRoom(nextRoom || 'global');
        var changed = cleanNext !== state.room;
        applyMeta(nextMeta);
        updateNameUI();
        if (!changed) return;

        var prevRoom = state.room;
        state.room = cleanNext;
        state.joined = false;
        state.lastAnnouncedRoom = null;
        els.typing.textContent = '';
        loadInitialRoomHistory();

        clearPresence(prevRoom, true, function () {
          if (state.destroyed || state.room !== cleanNext) return;
          ensureMqtt()
            .then(function (mqttLib) {
              if (!state.destroyed && state.room === cleanNext) connectBroker(mqttLib);
            })
            .catch(function () {
              /* handled on initial load */
            });
        });
      },
      getRoom: function () {
        return state.room;
      },
      getSocket: function () {
        return state.client;
      },
      focus: function () {
        els.input.focus();
      },
      destroy: function () {
        state.destroyed = true;
        stopTimers();
        window.removeEventListener('swatted:name', onNameChange);
        window.removeEventListener('beforeunload', onUnload);
        window.removeEventListener('pagehide', onUnload);
        var activeClient = state.client;
        clearPresence(state.room, true, function () {
          if (activeClient) {
            try {
              activeClient.end(false);
            } catch (error) {
              /* ignore */
            }
          }
        });
        state.client = null;
      },
    };
  }

  window.SwattedChat = { create: create };
})();
