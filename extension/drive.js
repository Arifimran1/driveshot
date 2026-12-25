// Talks only to Google, with the signed-in user's own token.
// This file never stores the token. Chrome (or the Windows app) keeps it safe.
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';
const CHUNK = 16 * 1024 * 1024; // must be a multiple of 256 KB
const RETRIES = 6;

class SignInNeeded extends Error {
  constructor() { super('Google Drive is not connected.'); }
}
class Cancelled extends Error {}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function getToken(interactive = false) {
  if (chrome.runtime.getManifest().oauth2.client_id.startsWith('PASTE_')) {
    throw new Error('Google Drive is not set up in this copy of DriveShot yet. The README explains how.');
  }
  try {
    const asked = chrome.identity.getAuthToken({ interactive });
    const result = await (interactive ? asked : Promise.race([asked, wait(8000)]));
    const token = result?.token || result;
    if (token) return token;
  } catch (e) {
    if (interactive) throw new Error(`Google sign-in did not finish: ${e.message}`);
  }
  throw new SignInNeeded();
}

const errorFrom = (status, text) => {
  let message;
  try { message = JSON.parse(text).error.message; } catch { /* not JSON */ }
  return new Error(message || `Google Drive error ${status}`);
};

async function call(url, options = {}, retry = true) {
  const token = await getToken();
  const res = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    await chrome.identity.removeCachedAuthToken({ token });
    if (retry) return call(url, options, false);
    throw new SignInNeeded();
  }
  if (!res.ok) throw errorFrom(res.status, await res.text());
  return res;
}

const postJson = (url, body, headers = {}) => call(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=UTF-8', ...headers },
  body: JSON.stringify(body)
});

const getAccount = async () => (await (await call(`${API}/about?fields=user(emailAddress)`)).json()).user.emailAddress;

async function disconnect() {
  const token = await getToken().catch(() => null);
  if (token) {
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }) }).catch(() => {});
  }
  await chrome.identity.clearAllCachedAuthTokens();
}

// With the drive.file permission this lists only folders DriveShot created.
async function listFolders() {
  const q = encodeURIComponent(`mimeType='${FOLDER_TYPE}' and trashed=false`);
  return (await (await call(`${API}/files?q=${q}&pageSize=1000&orderBy=name&fields=files(id,name)`)).json()).files;
}
const createFolder = async (name) =>
  (await postJson(`${API}/files?fields=id,name`, { name, mimeType: FOLDER_TYPE })).json();

function putChunk(url, body, headers, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => resolve(xhr);
    xhr.onerror = () => reject(new Error('The internet connection was lost.'));
    xhr.onabort = () => reject(new Cancelled());
    signal.onabort = () => xhr.abort();
    xhr.send(body);
  });
}

// Sends the file in pieces. If the connection drops it asks Google how much
// arrived and carries on from there. `job` can be passed again to resume.
async function upload(job, onProgress, signal) {
  const { blob, name, folder } = job;
  const type = blob.type || 'application/octet-stream';
  if (!job.url) {
    const res = await postJson(UPLOAD, { name, parents: [folder] },
      { 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': blob.size });
    job.url = res.headers.get('Location');
    job.sent = 0;
  } else job.check = true;

  let failures = 0;
  while (true) {
    if (signal.aborted) throw new Cancelled();
    let xhr;
    try {
      const token = await getToken();
      const end = Math.min(job.sent + CHUNK, blob.size);
      const body = job.check ? null : blob.slice(job.sent, end);
      const range = job.check ? `bytes */${blob.size}` : `bytes ${job.sent}-${end - 1}/${blob.size}`;
      xhr = await putChunk(job.url, body, { Authorization: `Bearer ${token}`, 'Content-Range': range },
        (n) => !job.check && onProgress(Math.min(job.sent + n, blob.size), blob.size), signal);
      if (xhr.status === 401) await chrome.identity.removeCachedAuthToken({ token });
      if (xhr.status === 401 || xhr.status === 429 || xhr.status >= 500) throw new Error(`Google Drive error ${xhr.status}`);
    } catch (e) {
      if (e instanceof Cancelled || e instanceof SignInNeeded || ++failures > RETRIES) throw e;
      job.check = true;
      await wait(Math.min(1000 * 2 ** failures, 30000) * (globalThis.RETRY_SPEED || 1));
      continue;
    }
    if (xhr.status === 308) {
      const range = xhr.getResponseHeader('Range');
      const sent = range ? Number(range.split('-')[1]) + 1 : 0;
      if (sent > job.sent) failures = 0;
      job.sent = sent;
      job.check = false;
      onProgress(job.sent, blob.size);
    } else if (xhr.status === 200 || xhr.status === 201) {
      onProgress(blob.size, blob.size);
      return JSON.parse(xhr.responseText);
    } else {
      job.url = null; // this upload session is finished or invalid
      throw errorFrom(xhr.status, xhr.responseText);
    }
  }
}

const cancelUpload = (job) => job.url && call(job.url, { method: 'DELETE' }).catch(() => {});

const addPermission = async (file, body, notify) =>
  (await (await postJson(`${API}/files/${file.id}/permissions?fields=id${body.emailAddress ? `&sendNotificationEmail=${notify}` : ''}`,
    { role: 'reader', ...body })).json()).id;

// Applies the chosen audience, first undoing what an earlier choice added.
// Access that comes from the folder itself is never touched.
async function setAccess(file, { mode, emails = [], domain, notify = false }) {
  while (file.added?.length) {
    await call(`${API}/files/${file.id}/permissions/${file.added[0]}`, { method: 'DELETE' });
    file.added.shift();
  }
  file.added = [];
  if (mode === 'anyone') file.added.push(await addPermission(file, { type: 'anyone' }));
  if (mode === 'domain') file.added.push(await addPermission(file, { type: 'domain', domain }));
  if (mode === 'people') {
    const failed = [];
    for (const emailAddress of emails) {
      try {
        file.added.push(await addPermission(file, { type: 'user', emailAddress }, notify)
          .catch(() => addPermission(file, { type: 'group', emailAddress }, notify)));
      } catch (e) {
        failed.push(`${emailAddress} (${e.message})`);
      }
    }
    if (failed.length) throw new Error(`Could not add ${failed.join(', ')}`);
  }
}
