// Runs the app with a stand-in for Google, used by test/google.js.
const electron = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const state = { files: {}, perms: [], folders: [], tokens: 0, revoked: 0, verifier: null, challenge: null };
const json = (status, body, headers = {}) => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

function answer(method, address, headers, body) {
  const url = new URL(address);
  const text = body.toString();
  if (url.pathname === '/token') {
    const form = new URLSearchParams(text);
    if (form.get('grant_type') === 'authorization_code') {
      const hash = crypto.createHash('sha256').update(form.get('code_verifier')).digest('base64url');
      if (form.get('code') !== 'CODE' || hash !== state.challenge) return json(400, { error: 'invalid_grant', error_description: 'Bad code' });
      return json(200, { access_token: `A${++state.tokens}`, expires_in: 3600, refresh_token: 'REFRESH' });
    }
    if (form.get('refresh_token') !== 'REFRESH' || state.revoked) return json(400, { error: 'invalid_grant' });
    return json(200, { access_token: `A${++state.tokens}`, expires_in: 3600 });
  }
  if (url.pathname === '/revoke') { state.revoked++; return json(200, {}); }
  if (method === 'OPTIONS') return json(403, {}); // Google refuses unknown page addresses
  if (headers.origin || headers.Origin) return json(403, { error: { message: 'Origin not allowed' } });
  if ((headers.authorization || headers.Authorization) !== `Bearer A${state.tokens}`) return json(401, { error: { message: 'Bad token' } });
  if (url.pathname.endsWith('/about')) return json(200, { user: { emailAddress: 'me@gmail.com' } });
  if (url.searchParams.has('session')) {
    const range = headers['content-range'] || headers['Content-Range'];
    const total = Number(range.split('/')[1]);
    state.files.F = Buffer.concat([state.files.F || Buffer.alloc(0), body]);
    if (state.files.F.length < total) return json(308, {}, { Range: `bytes=0-${state.files.F.length - 1}` });
    return json(200, { id: 'F', webViewLink: 'https://drive.google.com/file/d/F/view' });
  }
  if (url.pathname.startsWith('/upload/')) { state.files = {}; return json(200, {}, { Location: `${address}&session=1` }); }
  if (url.pathname.includes('/permissions')) { state.perms.push(JSON.parse(text)); return json(200, { id: 'P' }); }
  if (method === 'GET') return json(200, { files: state.folders });
  const folder = { id: `D${state.folders.length}`, name: JSON.parse(text).name };
  state.folders.push(folder);
  return json(200, folder);
}

electron.shell.openExternal = async (href) => {
  const url = new URL(href);
  if (url.hostname !== 'accounts.google.com') return;
  state.challenge = url.searchParams.get('code_challenge');
  const redirect = url.searchParams.get('redirect_uri');
  const get = (query) => new Promise((r) => http.get(`${redirect}/?${query}`, (res) => { res.resume(); r(res.statusCode); }));
  state.forged = await get('code=EVIL&state=wrong');
  await get(`code=CODE&state=${url.searchParams.get('state')}`);
};
electron.shell.showItemInFolder = () => {};

electron.app.whenReady().then(() => {
  const { protocol, app } = electron;
  const end = path.join(app.getPath('userData'), 'end-test');
  setInterval(() => {
    if (!fs.existsSync(end)) return;
    fs.rmSync(end);
    app.exit();
  }, 300);
  if (protocol.handle) {
    protocol.handle('https', async (request) => {
      const { status, headers, body } = answer(request.method, request.url, Object.fromEntries(request.headers), Buffer.from(await request.arrayBuffer()));
      return new Response(body, { status, headers });
    });
  } else {
    protocol.interceptBufferProtocol('https', async (request, callback) => {
      const parts = [];
      for (const part of request.uploadData || []) {
        parts.push(part.blobUUID ? await electron.session.defaultSession.getBlobData(part.blobUUID) : part.bytes || Buffer.alloc(0));
      }
      const { status, headers, body } = answer(request.method, request.url, request.headers, Buffer.concat(parts));
      callback({ statusCode: status, headers, mimeType: 'application/json', data: Buffer.from(body) });
    });
  }
});
require('../app/main.js');
