(function () {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const params = new URLSearchParams(window.location.search);
  const categories = ['All', 'Arcade', 'Action', 'Puzzle', 'Casual', 'Retro', 'Strategy', 'Multiplayer', 'Other'];

  const state = {
    games: [],
    q: (params.get('q') || '').trim(),
    category: categories.includes(params.get('category')) ? params.get('category') : 'All',
    sort: ['trending', 'online', 'newest', 'az'].includes(params.get('sort')) ? params.get('sort') : 'trending',
  };

  function syncURL() {
    const next = new URLSearchParams();
    if (state.q) next.set('q', state.q);
    if (state.category !== 'All') next.set('category', state.category);
    if (state.sort !== 'trending') next.set('sort', state.sort);
    const query = next.toString();
    history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }

  function syncControls() {
    document.querySelectorAll('#categoryFilters [data-category]').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.category === state.category);
    });
    const input = $('#gameSearch');
    if (input && input.value !== state.q) input.value = state.q;
    const sort = $('#gameSort');
    if (sort) sort.value = state.sort;
  }

  function filteredGames() {
    const q = state.q.toLowerCase();
    let list = state.games.filter((game) => {
      if (state.category !== 'All' && game.category !== state.category) return false;
      if (!q) return true;
      const haystack = [game.title, game.description, game.category, ...(game.tags || [])]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    list = [...list];
    if (state.sort === 'online') {
      list.sort((a, b) => (b.online || 0) - (a.online || 0) || (b.plays || 0) - (a.plays || 0));
    } else if (state.sort === 'newest') {
      list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    } else if (state.sort === 'az') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      list.sort((a, b) => {
        if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
        if ((b.online || 0) !== (a.online || 0)) return (b.online || 0) - (a.online || 0);
        return (b.plays || 0) - (a.plays || 0);
      });
    }
    return list;
  }

  function render() {
    const list = filteredGames();
    const grid = $('#gamesGrid');
    const hasFilters = Boolean(state.q) || state.category !== 'All' || state.sort !== 'trending';

    $('#resultLine').textContent = hasFilters
      ? `Showing ${list.length} of ${state.games.length} games`
      : `${state.games.length} games · sorted by ${state.sort === 'trending' ? 'what’s hot' : state.sort}`;
    $('#resetFilters').hidden = !hasFilters;
    const countEl = $('[data-game-count]');
    if (countEl) countEl.textContent = String(state.games.length);

    if (!list.length) {
      grid.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">🕹️</span>
          <h3>No games matched that</h3>
          <p>Try a different search or category. New games get added from the admin panel.</p>
          <button class="btn btn-ghost btn-sm" type="button" id="emptyReset" style="margin-top:14px;">Clear filters</button>
        </div>`;
      $('#emptyReset')?.addEventListener('click', resetFilters);
      return;
    }

    Swatted.renderGames(grid, list);
  }

  function resetFilters() {
    state.q = '';
    state.category = 'All';
    state.sort = 'trending';
    syncControls();
    syncURL();
    render();
  }

  async function init() {
    syncControls();
    try {
      const data = await Swatted.fetchJSON('/api/games');
      state.games = data.games || [];
      render();
    } catch (err) {
      $('#gamesGrid').innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>The library did not load</h3><p>${Swatted.escapeHtml(err.message)}</p></div>`;
      $('#resultLine').textContent = 'Connection issue';
    }

    $('#gameSearch')?.addEventListener('input', (event) => {
      state.q = event.target.value.trim();
      syncURL();
      render();
    });

    $('#gameSort')?.addEventListener('change', (event) => {
      state.sort = event.target.value;
      syncURL();
      render();
    });

    $('#categoryFilters')?.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-category]');
      if (!chip) return;
      state.category = chip.dataset.category;
      syncControls();
      syncURL();
      render();
    });

    $('#resetFilters')?.addEventListener('click', resetFilters);

    document.addEventListener('keydown', (event) => {
      const tag = document.activeElement?.tagName;
      if (event.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        event.preventDefault();
        $('#gameSearch')?.focus();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
