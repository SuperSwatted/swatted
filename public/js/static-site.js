/*
 * Static (GitHub Pages) support.
 *
 * The normal site runs on the Express server, so it uses
 * root-absolute URLs and /api endpoints. A GitHub Pages project site lives at
 * /<repo>/ and has no server, so this file:
 *   - resolves root-absolute links against the current folder
 *   - answers the small read-only API from data/games.json
 *   - keeps a per-browser play counter in localStorage
 *
 * It is only loaded by the build-pages output; the Node build
 * never references it.
 */
(function () {
  'use strict';

  var meta = document.querySelector('meta[name="swatted-base"]');
  var base = meta && meta.content ? meta.content : './';
  var root = new URL(base, window.location.href);
  var catalogUrl = new URL('data/games.json', root).href;
  var nativeFetch = window.fetch.bind(window);

  function resolve(value) {
    if (typeof value !== 'string' || value.charAt(0) !== '/' || value.charAt(1) === '/') return value;
    var match = value.match(/^([^?#]*)([?#][\s\S]*)?$/);
    var path = match[1];
    var rest = match[2] || '';
    if (path === '/api/games') return base + 'data/games.json' + rest;
    if (path === '/') return base + rest;
    var isFile = /\.[a-z0-9]+$/i.test(path);
    var target = path.slice(1);
    if (!isFile && target.charAt(target.length - 1) !== '/') target += '/';
    return base + target + rest;
  }

  function readPlays() {
    try {
      var raw = JSON.parse(window.localStorage.getItem('swatted.static.plays') || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch (error) {
      return {};
    }
  }

  function bumpPlay(slug) {
    var plays = readPlays();
    plays[slug] = (Number(plays[slug]) || 0) + 1;
    try {
      window.localStorage.setItem('swatted.static.plays', JSON.stringify(plays));
    } catch (error) {
      /* storage can be disabled */
    }
  }

  var rawGames = null;
  var loading = null;

  function loadGames() {
    if (rawGames) return Promise.resolve(rawGames);
    if (!loading) {
      loading = nativeFetch(catalogUrl, { cache: 'no-store' })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .then(function (data) {
          rawGames = Array.isArray(data) ? data : data.games || [];
          return rawGames;
        })
        .catch(function (error) {
          console.error('Swatted static catalog failed to load', error);
          rawGames = [];
          return rawGames;
        });
    }
    return loading;
  }

  function liveCount(room) {
    var counts = window.SwattedStaticRooms;
    return counts && typeof counts[room] === 'number' ? counts[room] : 0;
  }

  function totalLive() {
    var counts = window.SwattedStaticRooms;
    if (!counts) return 0;
    return Object.keys(counts).reduce(function (sum, key) {
      return sum + (Number(counts[key]) || 0);
    }, 0);
  }

  function gamesWithPlays() {
    return loadGames().then(function (games) {
      var local = readPlays();
      return games.map(function (game) {
        var copy = {};
        Object.keys(game).forEach(function (key) {
          copy[key] = game[key];
        });
        copy.plays = (Number(game.plays) || 0) + (Number(local[game.slug]) || 0);
        copy.online = liveCount('game:' + game.slug);
        return copy;
      });
    });
  }

  function json(data, status) {
    return Promise.resolve(
      new Response(JSON.stringify(data), {
        status: status || 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    );
  }

  function apiResponse(url) {
    var path = url.pathname;
    return gamesWithPlays().then(function (games) {
      if (/\/api\/games\/?$/.test(path)) return json({ games: games });
      if (/\/api\/stats\/?$/.test(path)) {
        var plays = games.reduce(function (total, game) {
          return total + (Number(game.plays) || 0);
        }, 0);
        return json({ games: games.length, online: totalLive(), plays: plays });
      }
      if (/\/api\/rooms\/?$/.test(path)) {
        return json({
          global: liveCount('global'),
          games: games.map(function (game) {
            return {
              slug: game.slug,
              title: game.title,
              emoji: game.emoji,
              online: liveCount('game:' + game.slug),
            };
          }),
        });
      }

      var playMatch = path.match(/\/api\/games\/([^/]+)\/play\/?$/);
      if (playMatch) {
        bumpPlay(decodeURIComponent(playMatch[1]));
        return json({ ok: true });
      }

      var gameMatch = path.match(/\/api\/games\/([^/]+)\/?$/);
      if (gameMatch) {
        var slug = decodeURIComponent(gameMatch[1]);
        var found = games.find(function (game) {
          return game.slug === slug;
        });
        return found ? json({ game: found }) : json({ error: 'Game not found' }, 404);
      }

      if (/\/api\/admin\//.test(path)) {
        return json({ error: 'Admin is not available on the static GitHub Pages build.' }, 503);
      }
      return json({ error: 'Not found' }, 404);
    });
  }

  window.fetch = function (input, init) {
    var raw = typeof input === 'string' ? input : (input && input.url) || '';
    var url;
    try {
      url = new URL(raw, window.location.href);
    } catch (error) {
      return nativeFetch(input, init);
    }
    if (url.pathname.indexOf('/api/') !== -1) return apiResponse(url);
    return nativeFetch(input, init);
  };

  function scrubAdmin(element) {
    if (!element || element.tagName !== 'A') return;
    var href = element.getAttribute('href') || '';
    if (/(^|\/)admin\/?$/.test(href) && /admin/i.test(element.textContent || '')) {
      element.style.display = 'none';
    }
  }

  function rewriteAttribute(element, name) {
    if (!element.getAttribute) return;
    var value = element.getAttribute(name);
    if (!value) return;
    var next = resolve(value);
    if (next !== value) element.setAttribute(name, next);
    if (name === 'href') scrubAdmin(element);
  }

  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.hasAttribute('href')) rewriteAttribute(node, 'href');
    if (node.hasAttribute('src')) rewriteAttribute(node, 'src');
    if (node.hasAttribute('action')) rewriteAttribute(node, 'action');
    if (node.querySelectorAll) {
      node.querySelectorAll('[href], [src], [action]').forEach(function (element) {
        if (element.hasAttribute('href')) rewriteAttribute(element, 'href');
        if (element.hasAttribute('src')) rewriteAttribute(element, 'src');
        if (element.hasAttribute('action')) rewriteAttribute(element, 'action');
      });
    }
  }

  window.SwattedStatic = {
    resolve: resolve,
    root: root.href,
    isStatic: true,
  };

  scan(document.documentElement);

  new MutationObserver(function (records) {
    records.forEach(function (record) {
      if (record.type === 'attributes') {
        rewriteAttribute(record.target, record.attributeName);
        return;
      }
      record.addedNodes.forEach(scan);
    });
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['href', 'src', 'action'],
  });
})();
