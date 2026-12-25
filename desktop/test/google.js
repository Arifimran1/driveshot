// Google sign-in, upload and sharing against the stand-in in google-main.js.
const { _electron } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'driveshot-google-'));
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, detail); };

async function start() {
  const app = await _electron.launch({
    executablePath: process.argv[2] || require('electron'), args: [path.join(__dirname, 'google-main.js'), '--no-sandbox', `--user-data-dir=${out}`]
  });
  const home = await app.firstWindow();
  await home.waitForTimeout(1000);
  const [editor] = await Promise.all([app.waitForEvent('window'), home.evaluate(() => { desktop.call('open', 'window'); })]);
  await editor.waitForSelector('#cloud');
  await editor.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; load(c, 300, 200); });
  return { app, editor };
}
// On Windows the started process can be a wrapper, so the app is asked to end
// itself. Only one copy may run at a time, so the next start has to wait.
async function stop() {
  fs.writeFileSync(path.join(out, 'end-test'), '');
  await new Promise((r) => setTimeout(r, 4000));
}
const text = (page, id, pattern) => page.waitForFunction(([i, p]) => new RegExp(p).test(document.getElementById(i).textContent), [id, pattern], { timeout: 10000 });

(async () => {
  let { app, editor } = await start();
  await editor.click('#cloud');
  await editor.waitForSelector('#connect-card:not([hidden])');
  check('asks before the first cloud save', true);
  await editor.click('#connect');
  await text(editor, 'status', 'Connected').catch(async (e) => { console.log(await editor.textContent('#status')); throw e; });
  check('signs in through the browser', true, await editor.textContent('#email'));
  await editor.click('#cloud');
  await editor.waitForSelector('#share-card:not([hidden])', { timeout: 10000 }).catch(async (e) => { console.log(await editor.textContent('#status')); throw e; });
  check('uploads', true, await editor.textContent('#status'));
  await editor.click('#get-link');
  await text(editor, 'share-status', 'can view it');
  check('shareable link', (await editor.inputValue('#link')).endsWith('/F/view'), await editor.textContent('#share-status'));
  const file = path.join(out, 'google.bin');
  const stored = fs.existsSync(file) ? fs.readFileSync(file) : null;
  check('sign-in is never stored as plain text', !stored || !stored.includes('REFRESH'), stored ? 'encrypted file' : 'kept in memory only, no encryption on this system');
  await stop();

  if (stored) {
    ({ app, editor } = await start());
    await text(editor, 'email', 'me@gmail.com');
    check('still signed in after a restart', true);
    await editor.click('#disconnect');
    await text(editor, 'status', 'disconnected');
    check('disconnect removes the sign-in', !fs.existsSync(file));
    await stop();
  }
  console.log(failed ? `${failed} failed` : 'All passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
