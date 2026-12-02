(function () {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const CATEGORIES = ['Action', 'Arcade', 'Puzzle', 'Strategy', 'Multiplayer', 'Retro', 'Casual', 'Other'];
  const state = { games: [], stats: null };

  function escape(value) {
    return Swatted.escapeHtml(value);
  }

  function showLogin() {
    $('#adminLoading').hidden = true;
    $('#adminLogin').hidden = false;
    $('#adminDashboard').hidden = true;
    setTimeout(() => $('#adminPassword')?.focus(), 100);
  }

  function showDashboard() {
    $('#adminLoading').hidden = true;
    $('#adminLogin').hidden = true;
    $('#adminDashboard').hidden = false;
  }

  function showLoginError(message) {
    const el = $('#loginError');
    el.textContent = message;
    el.hidden = false;
  }

  async function api(url, options) {
    try {
      return await Swatted.fetchJSON(url, options);
    } catch (err) {
      if (err.status === 401) {
        showLogin();
        showLoginError('Session expired. Log in again.');
      }
      throw err;
    }
  }

  function renderStats(stats) {
    state.stats = stats;
    $('[data-admin-stat="games"]').textContent = Swatted.formatNumber(stats.games || 0);
    $('[data-admin-stat="plays"]').textContent = Swatted.formatNumber(stats.plays || 0);
    $('[data-admin-stat="online"]').textContent = Swatted.formatNumber(stats.online || 0);
    $('[data-admin-stat="lobbies"]').textContent = Swatted.formatNumber(stats.lobbies || 0);
  }

  function thumb(game) {
    const accent = /^#[0-9a-f]{6}$/i.test(game.accent || '') ? game.accent : '#c6ff3d';
    if (game.cover) {
      return `<span class="admin-thumb" style="--accent:${accent}"><img src="${escape(game.cover)}" alt=""></span>`;
    }
    return `<span class="admin-thumb" style="--accent:${accent}">${escape(game.emoji || '🎮')}</span>`;
  }

  function renderList() {
    const list = $('#adminList');
    $('#adminListMeta').textContent = `${state.games.length} games · ${state.stats?.online || 0} in chat`;
    if (!state.games.length) {
      list.innerHTML = `
        <div class="admin-empty">
          <span style="font-size:34px;">🕹️</span>
          <h3>No games yet</h3>
          <p>Upload a ZIP with an index.html, or paste a single-file game.</p>
          <button class="btn btn-primary btn-sm" type="button" id="emptyAddGame">+ Add your first game</button>
        </div>`;
      $('#emptyAddGame')?.addEventListener('click', () => openGameModal('add'));
      return;
    }

    list.innerHTML = `
      <div class="admin-list-head">
        <span>Game</span><span>Category</span><span>Plays</span><span>Online</span><span style="text-align:right;">Actions</span>
      </div>
      ${state.games
        .map(
          (game) => `
        <div class="admin-row" data-slug="${escape(game.slug)}">
          <div class="admin-game-cell">
            ${thumb(game)}
            <span class="admin-game-info">
              <span class="admin-game-title">${escape(game.title)}</span>
              <span class="admin-game-slug">/play/${escape(game.slug)}</span>
            </span>
          </div>
          <div class="admin-cell">${escape(game.category || 'Other')}</div>
          <div class="admin-cell">${Swatted.formatNumber(game.plays || 0)}</div>
          <div class="admin-cell">${game.online ? '<span class="live-dot"></span>' : ''}${game.online || 0}</div>
          <div class="admin-actions">
            <a class="btn btn-ghost" href="/play/${encodeURIComponent(game.slug)}" target="_blank" rel="noopener">Open</a>
            <button class="btn btn-ghost" type="button" data-action="edit" data-slug="${escape(game.slug)}">Edit</button>
            <button class="btn btn-danger" type="button" data-action="delete" data-slug="${escape(game.slug)}">Delete</button>
          </div>
        </div>`
        )
        .join('')}`;
  }

  async function loadDashboard() {
    const data = await api('/api/admin/games');
    state.games = data.games || [];
    renderStats(data.stats || {});
    renderList();
    showDashboard();
  }

  function syncModalLock() {
    const open = [...document.querySelectorAll('.modal-backdrop')].some((el) => !el.hidden);
    document.body.classList.toggle('modal-open', open);
  }

  function closeModal(id) {
    document.getElementById(id)?.remove();
    syncModalLock();
  }

  function categoryOptions(selected) {
    return CATEGORIES.map(
      (category) => `<option value="${category}"${category === selected ? ' selected' : ''}>${category}</option>`
    ).join('');
  }

  function openGameModal(mode, game = null) {
    closeModal('gameModal');
    const isEdit = mode === 'edit' && game;
    const accent = game?.accent || '#c6ff3d';
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'gameModal';
    modal.innerHTML = `
      <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="gameModalTitle">
        <button class="modal-x" type="button" data-close="gameModal" aria-label="Close">×</button>
        <div class="modal-head">
          <span class="eyebrow">${isEdit ? 'Edit entry' : 'New entry'}</span>
          <h2 id="gameModalTitle">${isEdit ? 'Edit game' : 'Add a game'}</h2>
          <p>${isEdit ? 'Update the details, or replace the game files entirely.' : 'Upload a ZIP with index.html at the root, or paste a single-file game.'}</p>
        </div>
        <form id="gameForm" novalidate>
          <div class="form-grid">
            <div class="field">
              <label class="field-label" for="gameTitle">Title</label>
              <input class="input" id="gameTitle" name="title" maxlength="48" placeholder="Neon Snake" value="${escape(game?.title || '')}" required>
            </div>
            <div class="field">
              <label class="field-label" for="gameCategory">Category</label>
              <select class="input" id="gameCategory" name="category">${categoryOptions(game?.category || 'Arcade')}</select>
            </div>
            <div class="field field-full">
              <label class="field-label" for="gameDescription">Description</label>
              <textarea class="textarea" id="gameDescription" name="description" maxlength="240" placeholder="One or two lines about the game.">${escape(game?.description || '')}</textarea>
            </div>
            <div class="field">
              <label class="field-label" for="gameEmoji">Card emoji</label>
              <input class="input" id="gameEmoji" name="emoji" maxlength="8" placeholder="🎮" value="${escape(game?.emoji || '🎮')}">
            </div>
            <div class="field">
              <label class="field-label" for="gameAccentText">Accent color</label>
              <div class="color-field">
                <input type="color" id="gameAccentPicker" value="${accent}" aria-label="Pick accent color">
                <input class="input" id="gameAccentText" name="accent" maxlength="7" value="${accent}">
              </div>
            </div>
            <div class="field field-full">
              <label class="field-label" for="gameTags">Tags <span style="text-transform:none;letter-spacing:0;">(comma separated, optional)</span></label>
              <input class="input" id="gameTags" name="tags" maxlength="140" placeholder="quick, 1-player, retro" value="${escape((game?.tags || []).join(', '))}">
            </div>
            <div class="field field-full">
              <label class="check-row">
                <input type="checkbox" name="featured" ${game?.featured ? 'checked' : ''}>
                <span>Feature this game on the homepage</span>
              </label>
            </div>
            <div class="field field-full">
              <label class="field-label" for="gameCover">Cover image (optional)</label>
              <label class="file-drop" id="coverDrop">
                <input type="file" id="gameCover" name="cover" accept="image/png,image/jpeg,image/webp,image/gif">
                <strong>Drop a cover here or click to choose</strong>
                <span>PNG, JPG, WEBP or GIF · up to 5 MB${isEdit && game?.cover ? ' · replacing the current cover' : ''}</span>
                <span class="file-name" data-file-name></span>
              </label>
            </div>
            <div class="field field-full">
              <label class="field-label">${isEdit ? 'Replace game files (optional)' : 'Game files'}</label>
              <div class="tabs upload-tabs" id="sourceTabs">
                <button class="tab is-active" type="button" data-tab="zip">Upload ZIP</button>
                <button class="tab" type="button" data-tab="html">Paste HTML</button>
              </div>
              <div class="tab-panel" data-panel="zip">
                <label class="file-drop" id="zipDrop">
                  <input type="file" id="gameZip" name="zip" accept=".zip,application/zip,application/x-zip-compressed">
                  <strong>Drop a ZIP here or click to choose</strong>
                  <span>index.html at the root · assets and folders are fine · up to 60 MB</span>
                  <span class="file-name" data-file-name></span>
                </label>
              </div>
              <div class="tab-panel" data-panel="html" hidden>
                <textarea class="textarea" id="gameHtml" name="html" spellcheck="false" placeholder="&lt;!doctype html&gt;&#10;&lt;html&gt;...&lt;/html&gt;" style="min-height:190px;font-family:var(--mono);font-size:10px;"></textarea>
                <p class="field-hint">A complete HTML document. Styles and scripts can live inside it.</p>
              </div>
              <div class="form-note">
                ZIP needs <b>index.html</b> at the root, or inside one top-level folder. ${isEdit ? 'Leave both inputs empty to keep the current files.' : 'One of these is required.'}
              </div>
            </div>
          </div>
          <div class="form-error" id="gameError" hidden></div>
          <div class="modal-actions">
            <button class="btn btn-ghost" type="button" data-close="gameModal">Cancel</button>
            <button class="btn btn-primary" type="submit" id="gameSubmit">${isEdit ? 'Save changes' : 'Add game'}</button>
          </div>
        </form>
      </div>`;
    document.getElementById('adminModals').appendChild(modal);
    syncModalLock();
    setTimeout(() => $('#gameTitle')?.focus(), 80);

    const form = $('#gameForm');
    const accentPicker = $('#gameAccentPicker');
    const accentText = $('#gameAccentText');
    accentPicker.addEventListener('input', () => {
      accentText.value = accentPicker.value;
    });
    accentText.addEventListener('input', () => {
      if (/^#[0-9a-f]{6}$/i.test(accentText.value)) accentPicker.value = accentText.value;
    });

    let activeTab = 'zip';
    $('#sourceTabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-tab]');
      if (!tab) return;
      activeTab = tab.dataset.tab;
      document.querySelectorAll('#sourceTabs .tab').forEach((el) => el.classList.toggle('is-active', el === tab));
      modal.querySelectorAll('[data-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== activeTab;
      });
    });

    modal.querySelectorAll('.file-drop').forEach((drop) => {
      const input = drop.querySelector('input[type="file"]');
      input.addEventListener('change', () => {
        const name = input.files?.[0]?.name || '';
        const label = drop.querySelector('[data-file-name]');
        if (label) label.textContent = name ? `Selected: ${name}` : '';
      });
      ['dragenter', 'dragover'].forEach((type) =>
        drop.addEventListener(type, (event) => {
          event.preventDefault();
          drop.classList.add('is-drag');
        })
      );
      ['dragleave', 'drop'].forEach((type) =>
        drop.addEventListener(type, (event) => {
          event.preventDefault();
          drop.classList.remove('is-drag');
        })
      );
    });

    modal.addEventListener('click', (event) => {
      if (event.target === modal || event.target.closest('[data-close="gameModal"]')) closeModal('gameModal');
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#gameError');
      errorEl.hidden = true;
      const submit = $('#gameSubmit');
      const title = $('#gameTitle').value.trim();
      const html = $('#gameHtml').value;
      const zipFile = $('#gameZip').files?.[0];
      const coverFile = $('#gameCover').files?.[0];

      if (!title) {
        errorEl.textContent = 'Give the game a title.';
        errorEl.hidden = false;
        return;
      }
      if (!isEdit && activeTab === 'zip' && !zipFile) {
        errorEl.textContent = 'Choose a ZIP, or switch to Paste HTML.';
        errorEl.hidden = false;
        return;
      }
      if (!isEdit && activeTab === 'html' && !html.trim()) {
        errorEl.textContent = 'Paste the game HTML first.';
        errorEl.hidden = false;
        return;
      }
      if (!/^#[0-9a-f]{6}$/i.test(accentText.value)) {
        errorEl.textContent = 'Accent color must look like #c6ff3d.';
        errorEl.hidden = false;
        return;
      }

      const meta = {
        title,
        description: $('#gameDescription').value,
        category: $('#gameCategory').value,
        emoji: $('#gameEmoji').value,
        accent: accentText.value,
        tags: $('#gameTags').value,
        featured: form.querySelector('[name="featured"]').checked,
      };

      submit.disabled = true;
      submit.textContent = isEdit ? 'Saving...' : 'Uploading...';

      try {
        if (isEdit) {
          await api(`/api/admin/games/${encodeURIComponent(game.slug)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(meta),
          });
          if ((activeTab === 'zip' && zipFile) || (activeTab === 'html' && html.trim()) || coverFile) {
            const files = new FormData();
            if (activeTab === 'zip' && zipFile) files.append('zip', zipFile);
            if (activeTab === 'html' && html.trim()) files.append('html', html);
            if (coverFile) files.append('cover', coverFile);
            await api(`/api/admin/games/${encodeURIComponent(game.slug)}/files`, {
              method: 'POST',
              body: files,
            });
          }
          Swatted.toast('Game updated.', 'success');
        } else {
          const files = new FormData();
          Object.entries(meta).forEach(([key, value]) => files.append(key, String(value)));
          if (activeTab === 'zip' && zipFile) files.append('zip', zipFile);
          if (activeTab === 'html' && html.trim()) files.append('html', html);
          if (coverFile) files.append('cover', coverFile);
          await api('/api/admin/games', { method: 'POST', body: files });
          Swatted.toast('Game added to the arcade.', 'success');
        }
        closeModal('gameModal');
        await loadDashboard();
      } catch (err) {
        errorEl.textContent = err.message || 'Could not save the game.';
        errorEl.hidden = false;
        submit.disabled = false;
        submit.textContent = isEdit ? 'Save changes' : 'Add game';
      }
    });
  }

  function openDeleteModal(game) {
    closeModal('deleteModal');
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'deleteModal';
    modal.innerHTML = `
      <div class="modal-card" style="width:min(430px,100%);" role="dialog" aria-modal="true" aria-labelledby="deleteTitle">
        <button class="modal-x" type="button" data-close="deleteModal" aria-label="Close">×</button>
        <div class="modal-head">
          <span class="eyebrow" style="color:var(--danger);">Destructive action</span>
          <h2 id="deleteTitle">Delete game?</h2>
          <p><strong style="color:var(--text)">${escape(game.title)}</strong> and its uploaded files will be removed. Anyone in its lobby will be disconnected. This cannot be undone.</p>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" type="button" data-close="deleteModal">Cancel</button>
          <button class="btn btn-danger" type="button" id="confirmDelete">Delete game</button>
        </div>
      </div>`;
    document.getElementById('adminModals').appendChild(modal);
    syncModalLock();
    modal.addEventListener('click', (event) => {
      if (event.target === modal || event.target.closest('[data-close="deleteModal"]')) closeModal('deleteModal');
    });
    $('#confirmDelete').addEventListener('click', async () => {
      const button = $('#confirmDelete');
      button.disabled = true;
      button.textContent = 'Deleting...';
      try {
        await api(`/api/admin/games/${encodeURIComponent(game.slug)}`, { method: 'DELETE' });
        closeModal('deleteModal');
        Swatted.toast('Game deleted.', 'success');
        await loadDashboard();
      } catch (err) {
        Swatted.toast(err.message, 'error');
        button.disabled = false;
        button.textContent = 'Delete game';
      }
    });
  }

  async function init() {
    $('#loginForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('#loginBtn');
      const error = $('#loginError');
      error.hidden = true;
      button.disabled = true;
      button.textContent = 'Checking...';
      try {
        await Swatted.fetchJSON('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: $('#adminPassword').value }),
        });
        $('#adminPassword').value = '';
        await loadDashboard();
        Swatted.toast('Welcome back.', 'success');
      } catch (err) {
        showLoginError(err.message || 'Could not log in.');
      } finally {
        button.disabled = false;
        button.textContent = 'Log in →';
      }
    });

    $('#logoutBtn').addEventListener('click', async () => {
      try {
        await Swatted.fetchJSON('/api/admin/logout', { method: 'POST' });
      } catch {
        /* ignore */
      }
      showLogin();
      Swatted.toast('Logged out.', 'info');
    });

    $('#addGameBtn').addEventListener('click', () => openGameModal('add'));

    $('#adminList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const game = state.games.find((item) => item.slug === button.dataset.slug);
      if (!game) return;
      if (button.dataset.action === 'edit') openGameModal('edit', game);
      if (button.dataset.action === 'delete') openDeleteModal(game);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const modals = [...document.querySelectorAll('.modal-backdrop')];
      if (modals.length) {
        modals[modals.length - 1].remove();
        syncModalLock();
      }
    });

    try {
      const session = await Swatted.fetchJSON('/api/admin/session');
      if (session.authenticated) {
        await loadDashboard();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
      showLoginError('Could not reach the server.');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
