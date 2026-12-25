// Builds app/web from the extension's pages plus the desktop-only ones, so the
// recorder, editor and Google Drive code exist once.
const fs = require('fs');
const path = require('path');

const from = path.join(__dirname, '..', 'extension');
const web = path.join(__dirname, 'app', 'web');
const SHARED = ['drive.js', 'save.js', 'shots.js', 'style.css', 'recorder.html', 'recorder.js', 'editor.html', 'editor.js',
  'frame-worker.js', 'disk-worker.js', 'webm-to-mp4.js', 'mp4-muxer.js', 'mp4-muxer.LICENSE'];

fs.rmSync(web, { recursive: true, force: true });
fs.mkdirSync(web, { recursive: true });
for (const file of SHARED) fs.copyFileSync(path.join(from, file), path.join(web, file));
fs.copyFileSync(path.join(from, 'icons', '128.png'), path.join(web, 'icon.png'));
for (const file of fs.readdirSync(path.join(__dirname, 'web'))) fs.copyFileSync(path.join(__dirname, 'web', file), path.join(web, file));

// The shim stands in for the Chrome extension functions.
for (const page of ['recorder.html', 'editor.html']) {
  const file = path.join(web, page);
  const html = fs.readFileSync(file, 'utf8');
  const tag = '<script src="drive.js"></script>';
  if (!html.includes(tag)) throw new Error(`${page} no longer loads drive.js`);
  fs.writeFileSync(file, html.replace(tag, `<script src="shim.js"></script>\n${tag}`));
}

// Google sign-in details come from the environment, never from the repository.
fs.writeFileSync(path.join(__dirname, 'app', 'google.json'), JSON.stringify({
  id: process.env.DESKTOP_CLIENT_ID || '', secret: process.env.DESKTOP_CLIENT_SECRET || ''
}));
