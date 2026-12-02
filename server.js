'use strict';

const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const AdmZip = require('adm-zip');
const { Server } = require('socket.io');

function loadEnvFile() {
  try {
    const text = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[match[1]] === undefined) process.env[match[1]] = value;
    }
  } catch {
    /* .env is optional */
  }
}

loadEnvFile();

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const GAMES_DIR = path.join(DATA_DIR, 'games');
const COVERS_DIR = path.join(DATA_DIR, 'covers');
const UPLOAD_TMP = path.join(ROOT, 'uploads', 'tmp');
const GAMES_FILE = path.join(DATA_DIR, 'games.json');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'swatted-admin';
const ADMIN_SECRET =
  process.env.ADMIN_SECRET ||
  crypto.createHash('sha256').update(`swatted::${ADMIN_PASSWORD}`).digest('hex');
const ADMIN_COOKIE = 'swatted_admin';
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_CHAT_HISTORY = 80;
const CATEGORIES = ['Action', 'Arcade', 'Puzzle', 'Strategy', 'Multiplayer', 'Retro', 'Casual', 'Other'];

for (const dir of [DATA_DIR, GAMES_DIR, COVERS_DIR, UPLOAD_TMP, PUBLIC_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

let games = [];
let io;

function loadGames() {
  try {
    const parsed = JSON.parse(fs.readFileSync(GAMES_FILE, 'utf8'));
    games = Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[swatted] Could not read games.json:', err.message);
    games = [];
  }
}

function saveGames() {
  fs.writeFileSync(GAMES_FILE, JSON.stringify(games, null, 2));
}

function roomSize(room) {
  return io?.sockets.adapter.rooms.get(room)?.size || 0;
}

function publicGame(game) {
  return {
    ...game,
    online: roomSize(`game:${game.slug}`),
  };
}

function siteStats() {
  let online = 0;
  if (io) {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data?.room) online += 1;
    }
  }
  return {
    games: games.length,
    plays: games.reduce((sum, game) => sum + (Number(game.plays) || 0), 0),
    online,
    lobbies: games.filter((game) => roomSize(`game:${game.slug}`) > 0).length,
  };
}

loadGames();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

/* ------------------------------------------------------------------ */
/* Tiny signed-cookie admin session                                    */
/* ------------------------------------------------------------------ */

function hmac(value) {
  return crypto.createHmac('sha256', ADMIN_SECRET).update(value).digest('base64url');
}

function createAdminToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + ADMIN_SESSION_MS, scope: 'admin' })
  ).toString('base64url');
  return `${payload}.${hmac(payload)}`;
}

function verifyAdminToken(token) {
  if (typeof token !== 'string') return false;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = hmac(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.scope === 'admin' && Number(data.exp) > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(req) {
  const out = {};
  for (const chunk of (req.headers.cookie || '').split(';')) {
    const index = chunk.indexOf('=');
    if (index === -1) continue;
    const key = chunk.slice(0, index).trim();
    const value = chunk.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function isAdmin(req) {
  return verifyAdminToken(parseCookies(req)[ADMIN_COOKIE]);
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(401).json({ error: 'Admin login required.' });
  next();
}

const loginAttempts = new Map();
function loginRateLimited(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.started > 10 * 60 * 1000) {
    loginAttempts.set(ip, { count: 1, started: now });
    return false;
  }
  entry.count += 1;
  return entry.count > 10;
}

function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

/* ------------------------------------------------------------------ */
/* Upload helpers                                                      */
/* ------------------------------------------------------------------ */

const upload = multer({
  dest: UPLOAD_TMP,
  limits: { fileSize: 60 * 1024 * 1024, files: 3 },
  fileFilter(req, file, cb) {
    if (file.fieldname === 'cover' && !/^image\//.test(file.mimetype)) {
      return cb(new Error('Cover must be an image.'));
    }
    cb(null, true);
  },
});

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function removeFile(file) {
  if (!file?.path) return;
  try {
    fs.rmSync(file.path, { force: true });
  } catch {
    /* ignore */
  }
}

function cleanupUploads(files = {}) {
  for (const list of Object.values(files)) {
    for (const file of list || []) removeFile(file);
  }
}

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function parseTags(value) {
  const source = Array.isArray(value) ? value.join(',') : String(value ?? '');
  return source
    .split(',')
    .map((tag) => cleanText(tag, 18))
    .filter(Boolean)
    .slice(0, 6);
}

function cleanMeta(body, existing = {}) {
  const title = cleanText(body.title, 48) || existing.title;
  if (!title) throw badRequest('A game title is required.');
  const category = CATEGORIES.includes(body.category) ? body.category : existing.category || 'Other';
  const accent = /^#[0-9a-f]{6}$/i.test(body.accent || '') ? body.accent : existing.accent || '#c6ff3d';
  const emoji = cleanText(body.emoji, 8) || existing.emoji || '🎮';
  const description = cleanText(body.description, 240);
  return {
    title,
    description,
    category,
    tags: body.tags === undefined ? existing.tags || [] : parseTags(body.tags),
    accent,
    emoji,
    featured:
      body.featured === undefined
        ? Boolean(existing.featured)
        : body.featured === 'true' || body.featured === 'on' || body.featured === true,
  };
}

function slugify(title) {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return base || 'game';
}

function uniqueSlug(title) {
  const base = slugify(title);
  let slug = base;
  let n = 2;
  while (games.some((game) => game.slug === slug) || fs.existsSync(path.join(GAMES_DIR, slug))) {
    slug = `${base}-${n++}`;
  }
  return slug;
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function extractZipTo(zipFile, buildDir) {
  let zip;
  try {
    zip = new AdmZip(zipFile);
  } catch {
    throw badRequest('That file is not a valid ZIP archive.');
  }
  let entries;
  try {
    entries = zip.getEntries();
  } catch {
    throw badRequest('The ZIP archive could not be read. It may be corrupted.');
  }
  const files = [];
  let total = 0;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    let name = entry.entryName.replace(/\\/g, '/');
    if (!name || name.startsWith('__MACOSX/') || name === '.DS_Store') continue;
    name = path.posix.normalize(name);
    if (name.startsWith('../') || name.startsWith('/') || name.includes('\0') || /^[a-z]:/i.test(name)) {
      throw badRequest('The ZIP contains an unsafe file path.');
    }
    if (name.split('/').includes('..')) throw badRequest('The ZIP contains an unsafe file path.');
    if (entry.header.size > 20 * 1024 * 1024) throw badRequest('A file in the ZIP is larger than 20 MB.');
    total += entry.header.size;
    if (total > 120 * 1024 * 1024) throw badRequest('The ZIP expands to more than 120 MB.');
    let data;
    try {
      data = entry.getData();
    } catch {
      throw badRequest('The ZIP archive could not be read. It may be corrupted.');
    }
    files.push({ name, data });
    if (files.length > 600) throw badRequest('The ZIP contains more than 600 files.');
  }

  if (!files.length) throw badRequest('The ZIP is empty.');

  const rootIndex = files.some((file) => file.name === 'index.html' || file.name === 'index.htm');
  let prefix = '';
  if (!rootIndex) {
    const firstParts = new Set(files.map((file) => file.name.split('/')[0]));
    if (firstParts.size === 1) {
      const root = [...firstParts][0];
      if (files.some((file) => file.name === `${root}/index.html` || file.name === `${root}/index.htm`)) {
        prefix = `${root}/`;
      }
    }
  }

  for (const file of files) {
    let relative = file.name;
    if (prefix) {
      if (!relative.startsWith(prefix)) continue;
      relative = relative.slice(prefix.length);
    }
    if (!relative) continue;
    const target = path.resolve(buildDir, relative);
    if (target !== buildDir && !target.startsWith(buildDir + path.sep)) {
      throw badRequest('The ZIP contains an unsafe file path.');
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.data);
  }
}

function buildGameContent({ zipFile, html, targetDir }) {
  const buildDir = path.join(UPLOAD_TMP, `build-${crypto.randomBytes(8).toString('hex')}`);
  fs.mkdirSync(buildDir, { recursive: true });
  let backup = null;

  try {
    if (html && String(html).trim()) {
      if (String(html).length > 5 * 1024 * 1024) throw badRequest('The HTML file is larger than 5 MB.');
      fs.writeFileSync(path.join(buildDir, 'index.html'), String(html));
    } else if (zipFile) {
      extractZipTo(zipFile.path, buildDir);
    } else {
      throw badRequest('Upload a ZIP with index.html at the root, or paste a single-file game.');
    }

    if (!fs.existsSync(path.join(buildDir, 'index.html'))) {
      if (fs.existsSync(path.join(buildDir, 'index.htm'))) {
        fs.writeFileSync(
          path.join(buildDir, 'index.html'),
          '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=index.htm">'
        );
      } else {
        throw badRequest('The game is missing an index.html file.');
      }
    }

    if (fs.existsSync(targetDir)) {
      backup = `${targetDir}.backup-${Date.now()}`;
      fs.renameSync(targetDir, backup);
    }

    try {
      fs.renameSync(buildDir, targetDir);
      if (backup) fs.rmSync(backup, { recursive: true, force: true });
    } catch (err) {
      if (backup && !fs.existsSync(targetDir)) fs.renameSync(backup, targetDir);
      throw err;
    }
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function saveCover(file, slug, previousCover) {
  if (!file) return previousCover || null;
  if (file.size > 5 * 1024 * 1024) throw badRequest('The cover image must be smaller than 5 MB.');
  const extensions = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
  };
  const extension = extensions[file.mimetype];
  if (!extension) throw badRequest('Cover must be a PNG, JPG, WEBP, or GIF.');
  const filename = `${slug}-${Date.now()}${extension}`;
  fs.copyFileSync(file.path, path.join(COVERS_DIR, filename));
  if (previousCover?.startsWith('/covers/')) {
    try {
      fs.rmSync(path.join(COVERS_DIR, path.basename(previousCover)), { force: true });
    } catch {
      /* ignore */
    }
  }
  return `/covers/${filename}`;
}

/* ------------------------------------------------------------------ */
/* Subdomain shortcuts                                                 */
/* ------------------------------------------------------------------ */

app.use((req, res, next) => {
  const host = (req.hostname || '').toLowerCase();
  const parts = host.split('.');
  const sub = parts.length > 1 ? parts[0] : '';
  if (!['admin', 'chat', 'games', 'play'].includes(sub)) return next();

  if (sub === 'play' && req.path !== '/' && !req.path.startsWith('/play')) {
    return res.redirect(302, `/play${req.path}`);
  }

  if (req.path === '/' || req.path === '') {
    const target = { admin: '/admin', chat: '/chat', games: '/games' }[sub];
    if (target) return res.redirect(302, target);
  }
  next();
});

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

app.get('/api/games', (req, res) => {
  const list = [...games]
    .sort((a, b) => {
      if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    })
    .map(publicGame);
  res.json({ games: list });
});

app.get('/api/games/:slug', (req, res) => {
  const game = games.find((item) => item.slug === req.params.slug);
  if (!game) return res.status(404).json({ error: 'Game not found.' });
  res.json({ game: publicGame(game) });
});

app.post('/api/games/:slug/play', (req, res) => {
  const game = games.find((item) => item.slug === req.params.slug);
  if (!game) return res.status(404).json({ error: 'Game not found.' });
  game.plays = (Number(game.plays) || 0) + 1;
  saveGames();
  res.json({ plays: game.plays });
});

app.get('/api/stats', (req, res) => {
  res.json(siteStats());
});

app.get('/api/rooms', (req, res) => {
  res.json({
    global: roomSize('global'),
    games: games.map((game) => ({
      slug: game.slug,
      title: game.title,
      emoji: game.emoji,
      online: roomSize(`game:${game.slug}`),
    })),
  });
});

/* ------------------------------------------------------------------ */
/* Admin API                                                           */
/* ------------------------------------------------------------------ */

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (loginRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  }
  const supplied = Buffer.from(String(req.body?.password || ''));
  const expected = Buffer.from(ADMIN_PASSWORD);
  const valid =
    supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  if (!valid) return res.status(401).json({ error: 'Wrong password.' });
  clearLoginAttempts(ip);
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE}=${createAdminToken()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(
      ADMIN_SESSION_MS / 1000
    )}${secure ? '; Secure' : ''}`
  );
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
});

app.get('/api/admin/session', (req, res) => {
  res.json({ authenticated: isAdmin(req) });
});

app.get('/api/admin/games', requireAdmin, (req, res) => {
  res.json({
    games: [...games].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)).map(publicGame),
    stats: siteStats(),
  });
});

app.post(
  '/api/admin/games',
  requireAdmin,
  upload.fields([
    { name: 'zip', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const files = req.files || {};
    const zipFile = files.zip?.[0];
    const coverFile = files.cover?.[0];
    let game = null;
    let targetDir = null;
    try {
      const meta = cleanMeta(req.body);
      const slug = uniqueSlug(meta.title);
      targetDir = path.join(GAMES_DIR, slug);
      buildGameContent({ zipFile, html: req.body.html, targetDir });
      const cover = saveCover(coverFile, slug, null);
      game = {
        slug,
        ...meta,
        cover,
        plays: 0,
        createdAt: new Date().toISOString(),
      };
      games.unshift(game);
      saveGames();
      res.status(201).json({ game: publicGame(game) });
    } catch (err) {
      if (!game && targetDir) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
      throw err;
    } finally {
      cleanupUploads(files);
    }
  })
);

app.put(
  '/api/admin/games/:slug',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const game = games.find((item) => item.slug === req.params.slug);
    if (!game) return res.status(404).json({ error: 'Game not found.' });
    const meta = cleanMeta(req.body, game);
    Object.assign(game, meta);
    saveGames();
    res.json({ game: publicGame(game) });
  })
);

app.post(
  '/api/admin/games/:slug/files',
  requireAdmin,
  upload.fields([
    { name: 'zip', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const game = games.find((item) => item.slug === req.params.slug);
    if (!game) return res.status(404).json({ error: 'Game not found.' });
    const files = req.files || {};
    const zipFile = files.zip?.[0];
    const coverFile = files.cover?.[0];
    try {
      if (!zipFile && !String(req.body.html || '').trim() && !coverFile) {
        throw badRequest('Choose a ZIP or paste index.html to replace the game files.');
      }
      if (zipFile || String(req.body.html || '').trim()) {
        buildGameContent({ zipFile, html: req.body.html, targetDir: path.join(GAMES_DIR, game.slug) });
      }
      game.cover = saveCover(coverFile, game.slug, game.cover);
      saveGames();
      res.json({ game: publicGame(game) });
    } finally {
      cleanupUploads(files);
    }
  })
);

app.delete(
  '/api/admin/games/:slug',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const index = games.findIndex((item) => item.slug === req.params.slug);
    if (index === -1) return res.status(404).json({ error: 'Game not found.' });
    const [game] = games.splice(index, 1);
    fs.rmSync(path.join(GAMES_DIR, game.slug), { recursive: true, force: true });
    if (game.cover?.startsWith('/covers/')) {
      fs.rmSync(path.join(COVERS_DIR, path.basename(game.cover)), { force: true });
    }
    saveGames();
    const room = `game:${game.slug}`;
    io?.to(room).emit('chat:system', { text: 'This lobby was closed by an admin.', ts: Date.now() });
    io?.in(room).disconnectSockets(true);
    res.json({ ok: true });
  })
);

/* ------------------------------------------------------------------ */
/* Pages & static files                                                */
/* ------------------------------------------------------------------ */

app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get('/games', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'games.html')));
app.get('/chat', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'chat.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.get('/play/:slug', (req, res) => {
  const game = games.find((item) => item.slug === req.params.slug);
  if (!game) return res.redirect('/games');
  res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
});

app.use('/covers', express.static(COVERS_DIR, { maxAge: '7d', immutable: true }));
app.use(
  '/game-content',
  express.static(GAMES_DIR, {
    index: ['index.html'],
    extensions: ['html'],
    setHeaders(res) {
      res.setHeader('Cache-Control', 'no-cache');
    },
  })
);
app.use(express.static(PUBLIC_DIR, { index: false, extensions: ['html'] }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html')));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || (err instanceof multer.MulterError ? 400 : 500);
  if (status >= 500) console.error('[swatted]', err);
  const message =
    err instanceof multer.MulterError
      ? err.code === 'LIMIT_FILE_SIZE'
        ? 'That file is too large.'
        : err.message
      : err.message || 'Something went wrong.';
  if (req.path.startsWith('/api')) return res.status(status).json({ error: message });
  res.status(status).send(message);
});

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

const server = http.createServer(app);
io = new Server(server, { maxHttpBufferSize: 1e5 });

const chatHistory = new Map();
const NAME_COLORS = [
  '#c6ff3d',
  '#65e6ff',
  '#ff8b5c',
  '#d49bff',
  '#ffd447',
  '#ff7bc5',
  '#7dffb2',
  '#a8b8ff',
];

function sanitizeName(value) {
  const name = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
  return name || 'Guest';
}

function colorFor(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return NAME_COLORS[hash % NAME_COLORS.length];
}

function validRoom(room) {
  if (room === 'global') return true;
  if (!room.startsWith('game:')) return false;
  const slug = room.slice(5);
  return games.some((game) => game.slug === slug);
}

function presenceFor(room) {
  const members = io.sockets.adapter.rooms.get(room);
  if (!members) return [];
  const users = [];
  for (const id of members) {
    const socket = io.sockets.sockets.get(id);
    if (!socket?.data?.name) continue;
    users.push({ id, name: socket.data.name, color: socket.data.color });
  }
  return users.sort((a, b) => a.name.localeCompare(b.name));
}

function broadcastPresence(room) {
  if (!room) return;
  io.to(room).emit('chat:presence', { users: presenceFor(room) });
}

function announceLeave(socket, room, name) {
  if (!room || !name) return;
  socket.to(room).emit('chat:system', { text: `${name} left the lobby`, ts: Date.now() });
}

io.on('connection', (socket) => {
  socket.data.name = null;
  socket.data.color = null;
  socket.data.room = null;
  socket.data.msgTimes = [];
  socket.data.lastTyping = 0;

  socket.on('chat:join', (payload = {}) => {
    const room = String(payload.room || 'global');
    if (!validRoom(room)) {
      socket.emit('chat:error', { message: 'That lobby does not exist.' });
      return;
    }

    const name = sanitizeName(payload.name);
    const previousRoom = socket.data.room;
    const rejoining = previousRoom === room;

    if (previousRoom && previousRoom !== room) {
      announceLeave(socket, previousRoom, socket.data.name);
      socket.leave(previousRoom);
      broadcastPresence(previousRoom);
    }

    socket.data.room = room;
    socket.data.name = name;
    socket.data.color = colorFor(name);
    socket.join(room);

    socket.emit('chat:joined', {
      room,
      self: { id: socket.id, name, color: socket.data.color },
      messages: chatHistory.get(room) || [],
      users: presenceFor(room),
    });
    broadcastPresence(room);

    if (!rejoining) {
      socket.to(room).emit('chat:system', { text: `${name} joined the lobby`, ts: Date.now() });
    }
  });

  socket.on('chat:message', (payload = {}) => {
    const room = socket.data.room;
    if (!room) return;
    const text = String(payload.text ?? '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 500);
    if (!text) return;

    const now = Date.now();
    socket.data.msgTimes = socket.data.msgTimes.filter((time) => now - time < 5000);
    if (socket.data.msgTimes.length >= 6) {
      socket.emit('chat:error', { message: 'Slow down a little.' });
      return;
    }
    socket.data.msgTimes.push(now);

    const message = {
      id: crypto.randomUUID(),
      sender: socket.id,
      name: socket.data.name,
      color: socket.data.color,
      text,
      ts: now,
    };
    const history = chatHistory.get(room) || [];
    history.push(message);
    if (history.length > MAX_CHAT_HISTORY) history.shift();
    chatHistory.set(room, history);
    io.to(room).emit('chat:message', message);
  });

  socket.on('chat:typing', () => {
    const room = socket.data.room;
    if (!room) return;
    const now = Date.now();
    if (now - socket.data.lastTyping < 1200) return;
    socket.data.lastTyping = now;
    socket.to(room).emit('chat:typing', { id: socket.id, name: socket.data.name, ts: now });
  });

  socket.on('chat:leave', () => {
    const room = socket.data.room;
    if (!room) return;
    announceLeave(socket, room, socket.data.name);
    socket.leave(room);
    socket.data.room = null;
    broadcastPresence(room);
  });

  socket.on('disconnect', () => {
    const room = socket.data.room;
    if (!room) return;
    announceLeave(socket, room, socket.data.name);
    broadcastPresence(room);
    socket.data.room = null;
  });
});

server.listen(PORT, () => {
  console.log('');
  console.log('  ██  SWATTED is live');
  console.log(`  ▸ http://localhost:${PORT}`);
  console.log(`  ▸ admin http://localhost:${PORT}/admin`);
  console.log(`  ▸ password: ${process.env.ADMIN_PASSWORD ? '(set by ADMIN_PASSWORD)' : 'swatted-admin'}`);
  console.log('');
});
