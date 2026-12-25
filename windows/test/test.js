// Runs the installed app on Windows with real keys, a real browser and real sound.
// Usage: node test.js <folder of the installed app> <folder for results>
const { chromium } = require('playwright-core');
const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const [folder, results] = process.argv.slice(2).map((p) => path.resolve(p));
const downloads = path.join(os.homedir(), 'Downloads');
const PORT = 9333;
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, detail); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(work, ms = 20000) {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await wait(200)) {
    try { const value = await work(); if (value) return value; } catch (e) { last = e; }
  }
  throw new Error(`Timed out: ${work} ${last?.message || ''}`);
}
const input = (env, ...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'input.ps1'), ...args.map(String)],
  { env: { ...process.env, ...env } }).toString().trim();
function picture(name) {
  try {
    const data = input({ SHOT: path.join(results, `${name}.png`) }, 'shot');
    for (const part of data.match(/.{1,3000}/g)) console.log(`PICTURE ${name} ${part}`);
  } catch (e) { console.log(`     no picture: ${e.stderr || e.message}`); }
}

// A tone for the "other people in the call".
function tone() {
  const rate = 48000, data = Buffer.alloc(rate * 2 * 2);
  for (let i = 0; i < rate * 2; i++) data.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 500 / rate) * 12000), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  const file = path.join(results, 'tone.wav');
  fs.writeFileSync(file, Buffer.concat([head, data]));
  return spawn('powershell', ['-NoProfile', '-Command', `$p = New-Object Media.SoundPlayer '${file}'; $p.PlayLooping(); Start-Sleep 600`], { stdio: 'ignore' });
}

// A stand-in for Google's sign-in page and token service.
const google = { challenge: '', tokens: 0, revoked: false, forged: 0 };
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://x');
  if (url.pathname === '/auth') {
    google.challenge = url.searchParams.get('code_challenge');
    const back = url.searchParams.get('redirect_uri');
    http.get(`${back}/?code=EVIL&state=wrong`, (r) => { r.resume(); google.forged = r.statusCode; });
    response.writeHead(302, { Location: `${back}/?code=CODE&state=${url.searchParams.get('state')}` }).end();
  } else if (url.pathname === '/token') {
    let body = '';
    request.on('data', (d) => (body += d)).on('end', () => {
      const form = new URLSearchParams(body);
      const hash = crypto.createHash('sha256').update(form.get('code_verifier') || '').digest('base64url');
      const ok = form.get('grant_type') === 'refresh_token' ? form.get('refresh_token') === 'REFRESH' && !google.revoked : form.get('code') === 'CODE' && hash === google.challenge;
      response.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(ok ? { access_token: `A${++google.tokens}`, expires_in: 3600, refresh_token: 'REFRESH' } : { error: 'invalid_grant' }));
    });
  } else response.writeHead(404).end();
});

const errors = [];
async function start(choose = ' --auto-select-desktop-capture-source=Entire') {
  const app = spawn(path.join(folder, 'DriveShot.exe'), { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}${choose}` } });
  app.on('exit', (code) => console.log('     app ended', code));
  const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`), 40000);
  // The test tool takes over downloads. The app must handle them itself.
  await (await browser.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'default' });
  const context = browser.contexts()[0];
  const watch = (p) => p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message}`));
  context.pages().forEach(watch);
  context.on('page', watch);
  return { app, browser, context, page: (name) => until(() => context.pages().find((p) => p.url().includes(name) && !p.isClosed())) };
}

const listen = (page) => page.evaluate(async () => {
  const buffer = await new AudioContext().decodeAudioData(await blob.arrayBuffer()).catch(() => null);
  if (!buffer) return { loud: 0 };
  const data = buffer.getChannelData(0), from = Math.floor(data.length / 3), part = data.slice(from, from + buffer.sampleRate);
  let crossings = 0;
  for (let i = 1; i < part.length; i++) if (part[i - 1] < 0 && part[i] >= 0) crossings++;
  return { loud: Math.max(...part.slice(0, 20000)), hertz: crossings, channels: buffer.numberOfChannels };
});

(async () => {
  fs.mkdirSync(results, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  fs.writeFileSync(path.join(folder, 'google.json'), JSON.stringify({ id: 'test', secret: 'test', signInUrl: `${base}/auth`, tokenUrl: `${base}/token` }));
  const began = Date.now();
  let { app, browser, context, page } = await start();

  const home = await page('home.html');
  await until(() => home.evaluate(() => version.textContent));
  console.log(await home.evaluate(() => navigator.userAgent), os.release());
  check('home opens', true, `version ${await home.textContent('#version')}, busy shortcuts: ${await home.evaluate(async () => (await desktop.call('settings')).busy.join() || 'none')}`);
  picture('home');

  // The real Google, with a wrong token: its answers must be readable.
  const real = await home.evaluate(async () => {
    const ask = async (url, options) => { try { return (await fetch(url, options)).status; } catch (e) { return e.message; } };
    const headers = { Authorization: 'Bearer wrong', 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': '5' };
    return [
      await ask('https://www.googleapis.com/drive/v3/about?fields=user', { headers: { Authorization: 'Bearer wrong' } }),
      await ask('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', { method: 'POST', headers, body: '{}' }),
      await ask('https://example.com/')
    ];
  });
  check('real Google answers and other sites are blocked', real[0] === 401 && real[1] === 401 && typeof real[2] === 'string', JSON.stringify(real));

  // Record with Alt+V.
  input({}, 'altv');
  const recorder = await page('recorder.html');
  check('Alt+V opens the recorder', true);
  await recorder.waitForSelector('#choose');
  await recorder.uncheck('#want-mic');
  await recorder.click('#choose');
  const ready = () => recorder.evaluate(() => live.videoWidth > 0);
  await until(ready);
  picture('frame');
  await recorder.click('#start');
  await until(() => recorder.evaluate(() => !document.getElementById('live-bar').hidden));
  await wait(3000);
  picture('recording');
  await wait(10000);
  let bar = '';
  try { bar = input({ BUTTON: 'Pause' }, 'press'); } catch (e) { bar = `${e.stdout}`; }
  check('control bar pauses', await until(() => recorder.evaluate(() => document.getElementById('pause').textContent === 'Resume'), 5000).catch(() => false), bar);
  await wait(1500);
  input({ BUTTON: 'Resume' }, 'press');
  await wait(1500);
  input({ BUTTON: 'Stop' }, 'press');
  await until(() => recorder.evaluate(() => !done.hidden && preview.readyState > 0));
  const video = await recorder.evaluate(() => ({ type: recorder.mimeType, name, size: blob.size, seconds: preview.duration, w: preview.videoWidth, h: preview.videoHeight }));
  check('video is a playable MP4', video.name.endsWith('.mp4') && video.seconds > 13 && video.w > 0, JSON.stringify(video));
  // One picture out of the video itself.
  const frame = await recorder.evaluate(async () => {
    await new Promise((r) => { preview.onseeked = r; preview.currentTime = 6; });
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = Math.round(800 * preview.videoHeight / preview.videoWidth);
    c.getContext('2d').drawImage(preview, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  });
  for (const part of frame.match(/.{1,3000}/g)) console.log(`PICTURE video ${part}`);
  await recorder.click('#local');
  const saved = path.join(downloads, video.name);
  await wait(1500);
  console.log('     status:', await recorder.textContent('#status'), '| newest downloads:', fs.readdirSync(downloads).slice(-4).join(', '));
  await until(() => fs.existsSync(saved) && fs.statSync(saved).size === video.size);
  check('video saved to Downloads', true);

  // Capture an area with PrtScn and the mouse.
  if (await home.isVisible('#take')) {
    await home.click('#take');
    await until(() => home.isHidden('#take'));
    check('takes PrtScn from Snipping Tool', true);
    await wait(1000);
  }
  input({}, 'prtsc');
  await wait(1500);
  picture('area');
  input({}, 'drag', 100, 120, 400, 320);
  const editor = await page('editor.html');
  const size = await until(() => editor.evaluate(() => canvas.width && [canvas.width, canvas.height]));
  check('PrtScn and drag open the editor', Math.abs(size[0] - 300) < 3 && Math.abs(size[1] - 200) < 3, size.join(' x '));
  await editor.click('[data-tool=text]');
  await editor.click('#canvas', { position: { x: 30, y: 60 } });
  await editor.keyboard.type('Hello');
  await editor.keyboard.press('Enter');
  await editor.click('#local');
  await until(() => fs.readdirSync(downloads).some((f) => f.startsWith('screenshot_') && fs.statSync(path.join(downloads, f)).mtimeMs > began));
  check('image saved to Downloads', true);

  // Google sign-in in the computer's own browser, then upload and share.
  const drive = { files: Buffer.alloc(0), perms: [], folders: [] };
  const answers = async (route) => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const json = (status, body, headers = {}) => route.fulfill({ status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    if (url.pathname === '/revoke') { google.revoked = true; return json(200, {}); }
    if (request.headers().authorization !== `Bearer A${google.tokens}`) return json(401, { error: { message: 'Bad token' } });
    if (url.pathname.endsWith('/about')) return json(200, { user: { emailAddress: 'me@gmail.com' } });
    if (url.searchParams.has('session')) { drive.files = request.postDataBuffer(); return json(200, { id: 'F', webViewLink: 'https://drive.google.com/file/d/F/view' }); }
    if (url.pathname.startsWith('/upload/')) return json(200, {}, { Location: `${request.url()}&session=1` });
    if (url.pathname.includes('/permissions')) { drive.perms.push(request.postDataJSON()); return json(200, { id: 'P' }); }
    if (method === 'GET') return json(200, { files: drive.folders });
    drive.folders.push({ id: 'D1', name: request.postDataJSON().name });
    return json(200, drive.folders[0]);
  };
  await context.route(/googleapis\.com/, answers);
  await editor.click('#cloud');
  await editor.waitForSelector('#connect-card:not([hidden])');
  await editor.click('#connect');
  await until(async () => /Connected/.test(await editor.textContent('#status')), 60000).catch(async (e) => { picture('sign-in'); throw new Error(`${await editor.textContent('#status')} ${e.message}`); });
  check('signs in through the real browser', google.forged === 404, await editor.textContent('#email'));
  await editor.click('#cloud');
  await editor.waitForSelector('#share-card:not([hidden])');
  check('uploads', drive.files.length > 100, await editor.textContent('#status'));
  await editor.click('#get-link');
  await until(async () => /can view it/.test(await editor.textContent('#share-status')));
  check('shareable link', drive.perms[0].type === 'anyone', await editor.textContent('#share-status'));
  picture('share');
  const data = path.join(process.env.LOCALAPPDATA, 'DriveShot');
  check('sign-in is encrypted on disk', !fs.readFileSync(path.join(data, 'google.bin')).includes('REFRESH'));

  await browser.close().catch(() => {});
  app.kill();
  await wait(4000);
  ({ app, browser, context, page } = await start(''));
  await context.route(/googleapis\.com/, answers);
  await (await page('home.html')).evaluate(() => { desktop.call('open', 'record'); });
  const again = await page('recorder.html');
  await until(async () => /me@gmail/.test(await again.evaluate(() => document.getElementById('email').textContent)));
  check('still signed in after a restart', true);
  await again.evaluate(() => document.getElementById('disconnect').click());
  await until(() => google.revoked && !fs.existsSync(path.join(data, 'google.bin')));
  check('disconnect removes the sign-in', true);

  // The real list of screens, used with the mouse, with computer sound.
  const voices = tone();
  await again.evaluate(() => document.getElementById('want-mic').checked && document.getElementById('want-mic').click());
  await again.click('#choose');
  await wait(5000);
  console.log(input({ ITEM: '' }, 'chooser'));
  picture('chooser');
  const pick = (ITEM, KIND) => { try { return input({ ITEM, KIND }, 'chooser'); } catch (e) { return `not found: ${ITEM} ${e.stderr}`; } };
  for (const item of ['^Entire screen$', '^Share with system audio$', '^Share( with Audio)?$']) {
    let said = '';
    for (let n = 0; n < 4 && !said.includes('clicked'); n++) {
      said = pick(item, 'Button').split('\n').pop();
      await wait(1000);
    }
    console.log('CHOOSER', said);
    if (!said.includes('clicked')) console.log(input({ ITEM: '' }, 'chooser'), await again.textContent('#info'));
  }
  await until(() => again.evaluate(() => live.videoWidth > 0), 8000);
  check('real chooser shares the screen', true);
  check('real chooser shares the computer sound', !(await again.isVisible('#no-sound')));
  await again.click('#start');
  await wait(7000);
  input({ BUTTON: 'Stop' }, 'press');
  await until(() => again.evaluate(() => !done.hidden && preview.readyState > 0));
  voices.kill();
  const heard = await listen(again);
  check('computer sound is in the video', heard.loud > 0.05 && Math.abs(heard.hertz - 500) < 10, JSON.stringify(heard));

  check('no errors in the pages', !errors.length, errors.join(' | '));
  app.kill();
  console.log(failed ? `${failed} failed` : 'All passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message, errors.join(' | ')); console.log(input({}, 'programs')); picture('failed'); process.exit(1); });
