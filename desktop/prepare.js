// Usage: node prepare.js [windows]
// Builds the web folder of the older-Windows app, or of the small Windows app, from the extension's pages plus the desktop-only ones, so the
// recorder, editor and Google Drive code exist once.
const fs = require('fs');
const path = require('path');

const from = path.join(__dirname, '..', 'extension');
const small = process.argv[2] === 'windows';
const root = small ? path.join(__dirname, '..', 'windows', 'build') : path.join(__dirname, 'app');
const web = path.join(root, 'web');
const DESKTOP = small ? ['home.html', 'home.js', 'shim.js', 'desktop.css'] : fs.readdirSync(path.join(__dirname, 'web'));
const SHARED = ['drive.js', 'save.js', 'shots.js', 'style.css', 'recorder.html', 'recorder.js', 'editor.html', 'editor.js',
  'frame-worker.js', 'disk-worker.js', 'webm-to-mp4.js', 'mp4-muxer.js', 'mp4-muxer.LICENSE'];

fs.rmSync(web, { recursive: true, force: true });
fs.mkdirSync(web, { recursive: true });
for (const file of SHARED) fs.copyFileSync(path.join(from, file), path.join(web, file));
fs.copyFileSync(path.join(from, 'icons', '128.png'), path.join(web, 'icon.png'));
for (const file of DESKTOP) fs.copyFileSync(path.join(__dirname, 'web', file), path.join(web, file));

// The shim stands in for the Chrome extension functions.
for (const page of ['recorder.html', 'editor.html']) {
  const file = path.join(web, page);
  const html = fs.readFileSync(file, 'utf8');
  const tag = '<script src="drive.js"></script>';
  if (!html.includes(tag)) throw new Error(`${page} no longer loads drive.js`);
  fs.writeFileSync(file, html.replace(tag, `<script src="shim.js"></script>\n${tag}`));
}

// The small app has no server to send a content policy, so the pages carry it.
if (small) {
  const own = path.join(__dirname, '..', 'windows', 'web');
  for (const file of fs.readdirSync(own)) fs.copyFileSync(path.join(own, file), path.join(web, file));
  const policy = "default-src 'self'; connect-src 'self' blob: https://www.googleapis.com https://oauth2.googleapis.com; "
    + "img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'";
  for (const page of fs.readdirSync(web).filter((f) => f.endsWith('.html'))) {
    const file = path.join(web, page);
    let html = fs.readFileSync(file, 'utf8').replace('<meta charset="utf-8">', `$&\n<meta http-equiv="Content-Security-Policy" content="${policy}">`);
    if (!html.includes('bridge.js')) html = html.replace('<script src=', '<script src="bridge.js"></script>\n$&');
    fs.writeFileSync(file, html);
  }
}

// Google sign-in details come from the environment, never from the repository.
fs.writeFileSync(path.join(root, 'google.json'), JSON.stringify({
  id: process.env.DESKTOP_CLIENT_ID || '', secret: process.env.DESKTOP_CLIENT_SECRET || ''
}));
