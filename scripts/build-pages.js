'use strict';

/*
 * Builds a static copy of Swatted for GitHub Pages in docs/.
 *
 * GitHub Pages cannot run Express or Pages Functions, so this build:
 *   - copies the frontend, assets, game wrappers and covers
 *   - turns every page into a folder with an index.html
 *   - creates one /play/<slug>/ page per game
 *   - bakes the catalogue into data/games.json
 *   - swaps the API and chat for static shims (public/js/static-*.js)
 *
 * Served from https://<user>.github.io/<repo>/ or a custom domain, because
 * every link is relative to the current page.
 *
 * Usage: npm run build:pages
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'docs');

function readGames() {
  const raw = JSON.parse(fs.readFileSync(path.join(DATA, 'games.json'), 'utf8'));
  return Array.isArray(raw) ? raw : raw.games || [];
}

function baseFor(pageDir) {
  const depth = pageDir ? pageDir.split('/').filter(Boolean).length : 0;
  return depth ? '../'.repeat(depth) : './';
}

function toRelative(base, value) {
  if (!value.startsWith('/') || value.startsWith('//')) return value;
  const match = value.match(/^([^?#]*)([?#][\s\S]*)?$/);
  const pathname = match[1];
  const rest = match[2] || '';
  if (pathname === '/api/games') return base + 'data/games.json' + rest;
  if (pathname === '/') return base + rest;
  const isFile = /\.[a-z0-9]+$/i.test(pathname);
  let target = pathname.slice(1);
  if (!isFile && !target.endsWith('/')) target += '/';
  return base + target + rest;
}

function transform(html, pageDir) {
  const base = baseFor(pageDir);

  // No Socket.IO on Pages; the static chat stub replaces the real widget.
  html = html.replace(/[ \t]*<script src="\/socket\.io\/socket\.io\.js" defer><\/script>\s*\n?/g, '');
  html = html.replace(
    /<script src="\/js\/chat\.js" defer><\/script>/g,
    '<script src="/js/static-chat.js" defer></script>'
  );

  // Must run before app.js so Swatted.url() and the fetch shim are ready.
  html = html.replace(
    '<meta charset="utf-8">',
    `<meta charset="utf-8">\n  <meta name="swatted-base" content="${base}">\n  <script src="/js/static-site.js" defer></script>`
  );

  return html.replace(/\b(href|src|action|content)="(\/[^"]*)"/g, (whole, attr, value) => {
    return `${attr}="${toRelative(base, value)}"`;
  });
}

function writePage(sourceFile, outFile, pageDir) {
  const html = fs.readFileSync(path.join(PUBLIC, sourceFile), 'utf8');
  const target = path.join(OUT, outFile);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, transform(html, pageDir));
}

function writeAdminPage() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Admin — Swatted</title>
  <meta name="robots" content="noindex,nofollow">
  <meta name="theme-color" content="#060706">
  <link rel="icon" href="/assets/logo.png" type="image/png">
  <link rel="stylesheet" href="/css/styles.css">
  <script src="/js/app.js" defer></script>
</head>
<body data-page="admin">
  <div id="site-header"></div>
  <main class="container admin-page">
    <section class="admin-login">
      <div class="login-card">
        <div class="login-logo"><img src="/assets/logo.png" alt="Swatted"></div>
        <span class="eyebrow">Static build</span>
        <h1>Admin is <em style="color:var(--lime);font-style:normal;">offline.</em></h1>
        <p>GitHub Pages cannot run the admin API. Add or edit games on the Node server, then rebuild this static site.</p>
        <a class="btn btn-primary btn-wide" href="/games">Back to games <span>→</span></a>
      </div>
    </section>
  </main>
  <div id="site-footer"></div>
</body>
</html>
`;
  const target = path.join(OUT, 'admin', 'index.html');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, transform(html, 'admin'));
}

function write404() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>404 — Swatted</title>
  <meta name="theme-color" content="#060706">
  <style>
    html,body{margin:0;height:100%;background:#060706;color:#f3f7ff;font:16px/1.6 system-ui,sans-serif}
    main{min-height:100%;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box}
    .code{font:700 12px/1 ui-monospace,monospace;letter-spacing:.24em;text-transform:uppercase;color:#c6ff3d}
    h1{margin:10px 0 6px;font-size:clamp(64px,16vw,140px);line-height:.9;letter-spacing:-.04em}
    p{max-width:460px;margin:0 auto 22px;color:#b6bfad}
    a{display:inline-block;padding:12px 22px;border-radius:999px;background:#c6ff3d;color:#080a05;font-weight:700;text-decoration:none}
    a:hover{filter:brightness(1.08)}
  </style>
</head>
<body>
  <main>
    <div>
      <span class="code">Error // 404</span>
      <h1>LOST.</h1>
      <p>This page bounced. The game may have moved, or the URL is wrong.</p>
      <a id="home" href="/">Back to Swatted</a>
    </div>
  </main>
  <script>
    // 404.html is served at the bad URL, so work out the site root rather than
    // trusting relative links. A project site lives at /<repo>/.
    (function () {
      var link = document.getElementById('home');
      var first = location.pathname.split('/').filter(Boolean)[0] || '';
      var candidates = [];
      if (first) candidates.push('/' + first + '/');
      candidates.push('/');
      (async function () {
        for (var i = 0; i < candidates.length; i += 1) {
          try {
            var response = await fetch(candidates[i], { cache: 'no-store' });
            if (!response.ok) continue;
            var html = await response.text();
            // Only accept the arcade home page, not any page that happens to exist.
            if (html.indexOf('data-page="home"') !== -1) {
              link.href = candidates[i];
              return;
            }
          } catch (error) {
            /* try the next root */
          }
        }
      })();
    })();
  </script>
</body>
</html>
`;
  fs.writeFileSync(path.join(OUT, '404.html'), html);
}

function copyStatic() {
  for (const name of ['css', 'js', 'assets']) {
    fs.cpSync(path.join(PUBLIC, name), path.join(OUT, name), { recursive: true });
  }

  fs.cpSync(path.join(DATA, 'games'), path.join(OUT, 'game-content'), { recursive: true });

  const covers = path.join(DATA, 'covers');
  if (fs.existsSync(covers)) {
    for (const entry of fs.readdirSync(covers, { withFileTypes: true })) {
      if (entry.name === '.gitkeep') continue;
      const from = path.join(covers, entry.name);
      const to = path.join(OUT, 'covers', entry.name);
      if (entry.isDirectory()) {
        fs.cpSync(from, to, { recursive: true });
      } else {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
      }
    }
  }
}

function main() {
  const games = readGames();

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  copyStatic();

  writePage('index.html', 'index.html', '');
  writePage('games.html', path.join('games', 'index.html'), 'games');
  writePage('chat.html', path.join('chat', 'index.html'), 'chat');

  for (const game of games) {
    writePage('play.html', path.join('play', game.slug, 'index.html'), `play/${game.slug}`);
  }

  writeAdminPage();
  write404();

  fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'data', 'games.json'), JSON.stringify(games, null, 2) + '\n');

  // GitHub Pages runs Jekyll by default; this keeps every file as-is.
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

  // Netlify Drop headers when deploying docs/ directly without netlify.toml.
  fs.writeFileSync(path.join(OUT, '_headers'), '/data/games.json\n  Cache-Control: no-cache\n');

  let files = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else files += 1;
    }
  };
  walk(OUT);

  console.log(`Built docs/ with ${files} files and ${games.length} playable pages.`);
  console.log('GitHub Pages: Settings -> Pages -> Deploy from a branch -> main / docs.');
}

main();
