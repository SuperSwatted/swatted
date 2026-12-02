'use strict';

/*
 * Builds a self-contained deployment folder with the server dependencies
 * bundled into one file. This keeps the upload well under 1,000 files and
 * means the host does not need to run `npm install`.
 *
 * Usage: npm run build:standalone
 */

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const AdmZip = require('adm-zip');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ZIP_FILE = path.join(ROOT, 'swatted-deploy.zip');

function countFiles(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) total += countFiles(path.join(dir, entry.name));
    else total += 1;
  }
  return total;
}

function copyDir(source, target) {
  fs.cpSync(source, target, { recursive: true });
}

function packageDirs(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('@')) {
      packageDirs(full, found);
      continue;
    }
    if (!fs.existsSync(path.join(full, 'package.json'))) continue;
    found.push(full);
    const nested = path.join(full, 'node_modules');
    if (fs.existsSync(nested)) packageDirs(nested, found);
  }
  return found;
}

function findLicense(dir) {
  const names = fs
    .readdirSync(dir)
    .filter((name) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name));
  if (!names.length) return null;
  const file = path.join(dir, names.sort((a, b) => a.length - b.length)[0]);
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return null;
  }
}

function writeLicenses() {
  const packages = packageDirs(path.join(ROOT, 'node_modules'))
    .map((dir) => {
      try {
        const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
        return { name: pkg.name, version: pkg.version, license: pkg.license || 'see text', text: findLicense(dir) };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const lines = [
    'THIRD-PARTY LICENSES',
    '',
    'This deployment bundles third-party code. The packages and their license',
    'texts are listed below.',
    '',
  ];
  for (const pkg of packages) {
    lines.push(`--- ${pkg.name}@${pkg.version} (${pkg.license}) ---`);
    if (pkg.text) lines.push(pkg.text);
    else lines.push('License text not included in the package.');
    lines.push('');
  }
  fs.writeFileSync(path.join(DIST, 'THIRD_PARTY_LICENSES.txt'), lines.join('\n'));
}

function rewriteSocketClient() {
  const client = path.join(ROOT, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js');
  fs.copyFileSync(client, path.join(DIST, 'public', 'js', 'socket.io.min.js'));

  for (const name of fs.readdirSync(path.join(DIST, 'public'))) {
    if (!name.endsWith('.html')) continue;
    const file = path.join(DIST, 'public', name);
    const html = fs.readFileSync(file, 'utf8').replaceAll('/socket.io/socket.io.js', '/js/socket.io.min.js');
    fs.writeFileSync(file, html);
  }
}

function writeManifest() {
  fs.writeFileSync(
    path.join(DIST, 'package.json'),
    JSON.stringify(
      {
        name: 'swatted-standalone',
        version: '1.0.0',
        private: true,
        description: 'Swatted standalone deployment bundle',
        main: 'server.js',
        scripts: { start: 'node server.js' },
        engines: { node: '>=18' },
      },
      null,
      2
    ) + '\n'
  );

  fs.copyFileSync(path.join(ROOT, '.env.example'), path.join(DIST, '.env.example'));

  fs.writeFileSync(
    path.join(DIST, 'DEPLOY.md'),
    `# Swatted standalone bundle

This folder is self-contained: the server dependencies are bundled into
\`server.js\`, so the host does **not** need to run \`npm install\`.

## Run

\`\`\`bash
node server.js
\`\`\`

or, if the host reads \`package.json\`:

\`\`\`bash
npm start
\`\`\`

## Environment

Set these in the host's environment settings (or a local \`.env\`):

\`\`\`env
PORT=3000
ADMIN_PASSWORD=change-this
ADMIN_SECRET=a-long-random-string
\`\`\`

## Keep

\`data/\` is the only state: game metadata, uploaded games, and covers. Put it
on a persistent volume if the host wipes the filesystem on redeploy.

## Notes

- Requires Node.js 18 or newer.
- WebSockets must be allowed by the host/reverse proxy.
- Only upload game files you trust; they run on the same origin.
`
  );
}

async function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.rmSync(ZIP_FILE, { force: true });
  fs.mkdirSync(DIST, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(ROOT, 'server.js')],
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    minify: true,
    legalComments: 'eof',
    outfile: path.join(DIST, 'server.js'),
    logLevel: 'warning',
  });

  copyDir(path.join(ROOT, 'public'), path.join(DIST, 'public'));
  copyDir(path.join(ROOT, 'data'), path.join(DIST, 'data'));
  fs.mkdirSync(path.join(DIST, 'uploads', 'tmp'), { recursive: true });
  fs.writeFileSync(path.join(DIST, 'uploads', 'tmp', '.gitkeep'), '');

  rewriteSocketClient();
  writeManifest();
  writeLicenses();

  const zip = new AdmZip();
  zip.addLocalFolder(DIST);
  zip.writeZip(ZIP_FILE);

  const files = countFiles(DIST);
  const size = (fs.statSync(ZIP_FILE).size / 1024 / 1024).toFixed(2);
  console.log(`Built ${path.relative(ROOT, DIST)} with ${files} files`);
  console.log(`Created ${path.basename(ZIP_FILE)} (${size} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
