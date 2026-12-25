// Starts the real app and records the real screen.
// Usage: node test/smoke.js [path to an electron or DriveShot program] [folder for results]
const { _electron } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const program = process.argv[2] || require('electron');
// Linux without desktop folders saves to the home folder.
const downloads = process.platform === 'win32' ? path.join(os.homedir(), 'Downloads') : os.homedir();
const out = path.resolve(process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'driveshot-')));
const packaged = !/electron(\.exe)?$/.test(program);
let failed = 0;
const errors = [];
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, detail); };

async function until(work, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) {
    try { const value = await work(); if (value) return value; } catch (e) { until.last = e; }
  }
  throw new Error(`Timed out: ${work} ${until.last?.message || ''}`);
}

(async () => {
  const began = Date.now();
  fs.mkdirSync(out, { recursive: true });
  const app = await _electron.launch({
    executablePath: program, args: [...(packaged ? [] : [path.join(__dirname, '..')]), '--no-sandbox', `--user-data-dir=${path.join(out, 'profile')}`]
  });

  app.on('window', (w) => w.on('pageerror', (e) => errors.push(`${w.url()}: ${e.message}`)));
  const page = (name) => until(() => app.windows().find((w) => w.url().includes(name)));

  const home = await page('home.html');
  await until(() => home.evaluate(() => version.textContent));
  console.log(await home.evaluate(() => navigator.userAgent), os.release());
  check('home opens', true, `busy shortcuts: ${await home.evaluate(async () => (await desktop.call('settings')).busy.join() || 'none')}`);
  await home.screenshot({ path: path.join(out, 'home.png') });

  // Record with a frame, through our own picker.
  await home.click('#record');
  const recorder = await page('recorder.html');
  // A test tone stands in for the microphone, which test computers do not have.
  await recorder.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext(), tone = context.createOscillator(), out = context.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      return out.stream;
    };
  });
  await recorder.click('#choose');
  const picker = await page('picker.html');
  await picker.waitForSelector('.tile.active');
  check('picker lists screens', true, `${await picker.locator('.tile').count()} choices, sound offered: ${await picker.isVisible('#sound-row')}`);
  await picker.screenshot({ path: path.join(out, 'picker.png') });
  await picker.click('#cancel').catch(() => {}); // the window closes itself
  await until(async () => (await recorder.textContent('#info')) === 'Nothing was chosen.');
  check('cancelled picker is handled', true);
  await recorder.click('#choose');
  await (await until(() => app.windows().find((w) => w.url().includes('picker.html') && w !== picker))).click('#share').catch(() => {});
  await until(() => recorder.evaluate(() => live.videoWidth > 0));
  await recorder.screenshot({ path: path.join(out, 'frame.png') });
  check('computer sound', true, await recorder.isVisible('#no-sound') ? 'not available on this computer, warning shown' : 'shared');
  await recorder.click('#start');
  await until(() => recorder.evaluate(() => !document.getElementById('live-bar').hidden));
  await new Promise((r) => setTimeout(r, 14000));
  const bar = app.windows().find((w) => w.url().includes('bar.html'));
  if (bar) {
    check('control bar shows the time', /00:1\d/.test(await bar.textContent('#time')), await bar.textContent('#time'));
    await bar.screenshot({ path: path.join(out, 'bar.png') });
    await bar.click('#stop').catch(() => {}); // the window closes itself
  } else {
    console.log('     no control bar on this system');
    await recorder.evaluate(() => stop());
  }
  await until(() => recorder.evaluate(() => !done.hidden && preview.readyState > 0));
  const video = await recorder.evaluate(() => ({ type: recorder.mimeType, name, size: blob.size, seconds: preview.duration, w: preview.videoWidth, h: preview.videoHeight }));
  check('video is a playable MP4', video.name.endsWith('.mp4') && video.seconds > 12 && video.w > 0, JSON.stringify(video));
  const loud = await recorder.evaluate(async () => {
    const context = new AudioContext(), source = context.createMediaElementSource(preview), meter = context.createAnalyser();
    source.connect(meter);
    await preview.play();
    await new Promise((r) => setTimeout(r, 1500));
    const data = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    preview.pause();
    return Math.max(...data);
  });
  check('video has sound', loud > 0.1, loud.toFixed(2));
  const jumped = await recorder.evaluate(() => new Promise((r) => { preview.onseeked = () => r(preview.currentTime); preview.currentTime = 9; setTimeout(() => r(-1), 5000); }));
  check('video can be skipped through', Math.abs(jumped - 9) < 1, String(jumped));
  await recorder.click('#local');
  const saved = path.join(downloads, video.name);
  await until(() => fs.existsSync(saved) && fs.statSync(saved).size === video.size);
  check('video saved to the computer', true);
  await recorder.click('#cloud');
  const status = await until(async () => /not set up/.test(await recorder.textContent('#status')) || await recorder.isVisible('#connect-card'));
  check('Google Drive step', status, await recorder.isVisible('#connect-card') ? 'asks to connect' : 'explains it is not set up');

  // Capture an area of the screen and write on it.
  await home.evaluate(() => { desktop.call('open', 'area'); });
  const overlay = await page('overlay.html');
  await until(() => overlay.evaluate(() => shot.naturalWidth > 0));
  await overlay.mouse.move(100, 100);
  await overlay.mouse.down();
  await overlay.mouse.move(400, 300, { steps: 4 });
  await overlay.screenshot({ path: path.join(out, 'overlay.png') });
  await overlay.mouse.up().catch(() => {}); // the window closes itself
  const editor = await page('editor.html');
  const size = await until(() => editor.evaluate(() => canvas.width && [canvas.width, canvas.height]));
  check('area capture opens the editor', size[0] >= 300 && Math.abs(size[0] / size[1] - 1.5) < 0.02, size.join(' x '));
  const picture = () => editor.evaluate(() => canvas.toDataURL());
  const before = await picture();
  await editor.click('[data-tool=text]');
  await editor.click('#canvas', { position: { x: 40, y: 60 } });
  await editor.keyboard.type('Hello');
  await editor.screenshot({ path: path.join(out, 'editor.png') });
  await editor.keyboard.press('Enter');
  const after = await picture();
  check('text can be added', after !== before && await editor.isHidden('#words'));
  await editor.click('#undo');
  check('undo', (await picture()) === before);
  await editor.click('#local');
  await until(() => fs.readdirSync(downloads).some((f) => f.startsWith('screenshot_') && fs.statSync(path.join(downloads, f)).mtimeMs > began));
  check('image saved to the computer', true);

  check('no errors in the pages', !errors.length, errors.join(' | '));
  app.process().kill();
  console.log(failed ? `${failed} failed` : 'All passed', out);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message, errors.join(' | ')); process.exit(1); });
