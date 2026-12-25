// Google sign-in for a desktop app: the user's own browser opens Google's page,
// and the answer comes back to a temporary address on this computer (PKCE).
const { app, net, safeStorage, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const { id, secret } = require('./google.json');
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const TIMEOUT = 5 * 60 * 1000;
const file = () => path.join(app.getPath('userData'), 'google.bin');
const random = () => crypto.randomBytes(32).toString('base64url');

let access = null;    // { token, until }, only ever kept in memory
let refresh;          // the long-lived key, encrypted by Windows on disk
let cancelSignIn = () => {};
let renewing = null;

function readRefresh() {
  if (refresh === undefined) {
    try { refresh = safeStorage.decryptString(fs.readFileSync(file())); } catch { refresh = null; }
  }
  return refresh;
}

function saveRefresh(value) {
  refresh = value;
  if (!value) return fs.rmSync(file(), { force: true });
  // Without encryption the key stays in memory and the user signs in again next time.
  if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(file(), safeStorage.encryptString(value));
}

function askToken(fields) {
  return new Promise((resolve, reject) => {
    const request = net.request({ method: 'POST', url: 'https://oauth2.googleapis.com/token' });
    request.setHeader('Content-Type', 'application/x-www-form-urlencoded');
    request.on('response', (response) => {
      let text = '';
      response.on('data', (d) => (text += d));
      response.on('end', () => {
        let body = {};
        try { body = JSON.parse(text); } catch { /* handled below */ }
        if (response.statusCode === 200 && body.access_token) return resolve(body);
        const error = new Error(body.error_description || body.error || `Google error ${response.statusCode}`);
        error.code = body.error;
        reject(error);
      });
    });
    request.on('error', () => reject(new Error('No internet connection.')));
    request.end(new URLSearchParams({ client_id: id, client_secret: secret, ...fields }).toString());
  });
}

function keep(body) {
  access = { token: body.access_token, until: Date.now() + (body.expires_in - 120) * 1000 };
  if (body.refresh_token) saveRefresh(body.refresh_token);
  return access.token;
}

const page = (text) => `<!doctype html><meta charset="utf-8"><title>DriveShot</title>
<body style="font:18px system-ui;text-align:center;margin-top:20vh"><p>${text}</p>`;

async function signIn() {
  cancelSignIn();
  const state = random(), verifier = random();
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const server = http.createServer();
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const redirect = `http://127.0.0.1:${server.address().port}`;
    const answer = new Promise((resolve, reject) => {
      cancelSignIn = () => reject(new Error('A new sign-in was started.'));
      setTimeout(() => reject(new Error('Nobody signed in within 5 minutes.')), TIMEOUT).unref();
      server.on('request', (request, response) => {
        const got = new URL(request.url, redirect).searchParams;
        // Anything without our own secret state did not come from this sign-in.
        if (got.get('state') !== state) return response.writeHead(404).end();
        const ok = got.has('code');
        response.writeHead(200, { 'Content-Type': 'text/html', Connection: 'close' })
          .end(page(ok ? 'Google Drive is connected. You can close this tab and go back to DriveShot.' : 'Access was not allowed. You can close this tab.'));
        if (ok) resolve(got.get('code')); else reject(new Error('Access was not allowed.'));
      });
    });
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, state,
      code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent select_account'
    });
    answer.catch(() => {}); // reported by the await below, even if the browser fails first
    await shell.openExternal(url.href);
    const code = await answer;
    return keep(await askToken({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect }));
  } finally {
    server.close();
  }
}

async function getToken(interactive) {
  if (access && Date.now() < access.until) return access.token;
  if (readRefresh()) {
    try {
      renewing ||= askToken({ grant_type: 'refresh_token', refresh_token: refresh }).finally(() => (renewing = null));
      return keep(await renewing);
    } catch (e) {
      if (e.code !== 'invalid_grant') throw e; // offline: keep the sign-in and try later
      saveRefresh(null);
    }
  }
  if (!interactive) throw new Error('Not signed in.');
  return signIn();
}

module.exports = {
  ready: !!id,
  getToken,
  dropAccess(token) { if (access?.token === token) access = null; },
  forget() { access = null; saveRefresh(null); }
};
