// The save and share panel used by the recorder and the image editor.
let unsaved = false;  // work that is neither uploaded nor downloaded
let edited = false;   // changed since the current upload began
const markUnsaved = () => { unsaved = edited = true; };
window.addEventListener('beforeunload', (e) => { if (unsaved) e.preventDefault(); });

const stamp = () => new Date().toLocaleString('sv').replace(' ', '_').replaceAll(':', '-');
const megabytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`);

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 600000);
}

const SAVE_HTML = `
  <div class="row">
    <button class="primary" id="cloud">Save to Google Drive</button>
    <button id="local">Save to this computer</button>
    <span id="folder-row" class="row" hidden>
      <label>Folder <select id="folder"></select></label>
      <button id="new-folder">New folder</button>
    </span>
  </div>
  <form id="folder-form" class="row" hidden>
    <input id="folder-name" placeholder="Folder name" maxlength="100" required>
    <button class="primary">Create</button>
    <button type="button" id="folder-cancel">Cancel</button>
  </form>
  <div id="connect-card" class="card" hidden>
    <strong>Connect your Google Drive</strong>
    <p>Google will ask for your permission. DriveShot can only see files and folders it creates, not the rest of your Drive.</p>
    <div class="row"><button class="primary" id="connect">Connect Google Drive</button><button id="connect-cancel">Not now</button></div>
  </div>
  <div id="progress-row" class="row" hidden>
    <progress id="progress" max="1" value="0"></progress>
    <span id="progress-text"></span>
    <button id="cancel">Cancel</button>
  </div>
  <div id="status" role="status"></div>
  <div id="share-card" class="card" hidden>
    <div class="row">
      <label>Who can open it?
        <select id="access">
          <option value="anyone">Anyone with the link</option>
          <option value="people">Specific people or Google Groups</option>
          <option value="domain" hidden></option>
          <option value="folder">Only people who can open the folder</option>
        </select>
      </label>
      <button class="primary" id="get-link">Get shareable link</button>
    </div>
    <div id="people" hidden>
      <input id="emails" placeholder="name@gmail.com, team@googlegroups.com">
      <label class="check"><input type="checkbox" id="notify"> Also send them an email from Google</label>
    </div>
    <div id="link-row" class="row" hidden>
      <input id="link" readonly>
      <button id="copy">Copy link</button>
      <a id="open" target="_blank" rel="noopener">Open in Drive</a>
    </div>
    <div id="share-status" role="status"></div>
  </div>
  <div id="account" class="hint" hidden><span id="email"></span> <button class="plain" id="disconnect">Disconnect</button></div>`;

// getFile returns { blob, name }. onSaved runs once the work is safe.
function setupSave(getFile, onSaved = () => {}) {
  document.getElementById('save-panel').innerHTML = SAVE_HTML;
  const $ = (id) => document.getElementById(id);
  const show = (id, on = true) => { $(id).hidden = !on; };
  const say = (text) => { $('status').textContent = text; };
  let connected = false, job, file, controller, account;

  async function loadDrive() {
    const [email, folders] = await Promise.all([getAccount(), listFolders()]);
    account = email;
    const options = folders.map((f) => new Option(f.name, f.id));
    if (!folders.length) options.push(new Option('DriveShot', ''));
    $('folder').replaceChildren(...options);
    const last = localStorage.getItem(`folder:${email}`);
    if (folders.some((f) => f.id === last)) $('folder').value = last;
    const domain = email.split('@')[1];
    const company = $('access').querySelector('[value=domain]');
    company.hidden = company.disabled = /^(gmail|googlemail)\.com$/.test(domain);
    company.textContent = `Everyone at ${domain} with the link`;
    company.dataset.domain = domain;
    $('email').textContent = `Google Drive: ${email}`;
    connected = true;
    show('folder-row');
    show('account');
    show('connect-card', false);
  }

  function signedOut() {
    connected = false;
    ['folder-row', 'account', 'folder-form'].forEach((id) => show(id, false));
  }

  // Shows the connect card when needed; other errors become a message.
  function report(e, prefix = '') {
    if (e instanceof SignInNeeded) {
      signedOut();
      show('connect-card');
      say('');
    } else say(prefix + e.message);
  }

  async function chosenFolder() {
    if (!$('folder').value) {
      const made = await createFolder($('folder').selectedOptions[0].textContent);
      $('folder').selectedOptions[0].value = made.id;
    }
    localStorage.setItem(`folder:${account}`, $('folder').value);
    return $('folder').value;
  }

  async function save() {
    const wasUnsaved = unsaved;
    $('cloud').disabled = true;
    show('share-card', false);
    try {
      if (!connected) {
        say('Checking Google Drive...');
        await loadDrive();
      }
      const { blob, name } = await getFile();
      const folder = await chosenFolder();
      // Reuse the job after a failure, so a long upload resumes where it stopped.
      if (!job || job.blob !== blob || job.folder !== folder) job = { blob, name, folder };
      unsaved = true;
      edited = false;
      say('');
      show('progress-row');
      controller = new AbortController();
      const began = Date.now();
      const from = job.sent || 0;
      const update = (sent, total) => {
        const left = sent > from ? (Date.now() - began) / (sent - from) * (total - sent) / 1000 : 0;
        $('progress').value = sent / total;
        $('progress-text').textContent = `${Math.floor(sent / total * 100)}% of ${megabytes(total)}`
          + (left > 90 ? `, about ${Math.round(left / 60)} min left` : left > 5 ? `, about ${Math.round(left)} sec left` : '');
      };
      update(from, blob.size);
      file = await upload(job, update, controller.signal);
      job = null;
      unsaved = edited;
      onSaved();
      say(`Uploaded to "${$('folder').selectedOptions[0].textContent}" in your Google Drive.`);
      $('share-status').textContent = '';
      show('link-row', false);
      show('share-card');
    } catch (e) {
      unsaved = wasUnsaved || edited;
      if (e instanceof Cancelled) {
        cancelUpload(job);
        job = null;
        say('Upload cancelled. Nothing was saved to Drive.');
      } else {
        report(e, 'Upload failed: ');
        if (job?.sent) $('status').textContent += ' Press "Save to Google Drive" to continue where it stopped.';
      }
    }
    show('progress-row', false);
    $('cloud').disabled = false;
  }

  $('cloud').onclick = save;
  $('cancel').onclick = () => controller.abort();
  $('local').onclick = async () => {
    try {
      const { blob, name } = await getFile();
      download(blob, name);
      unsaved = false;
      onSaved();
      say(`Saved to your Downloads folder as ${name}`);
    } catch (e) {
      say(e.message);
    }
  };

  $('connect').onclick = async () => {
    $('connect').disabled = true;
    try {
      await getToken(true);
      await loadDrive();
      say('Connected. Choose a folder, then press "Save to Google Drive".');
    } catch (e) {
      say(e.message);
    }
    $('connect').disabled = false;
  };
  $('connect-cancel').onclick = () => show('connect-card', false);
  $('disconnect').onclick = async () => {
    await disconnect();
    signedOut();
    show('share-card', false);
    say('Google Drive disconnected. Your files there are not affected.');
  };

  $('new-folder').onclick = () => { show('folder-form'); $('folder-name').focus(); };
  $('folder-cancel').onclick = () => show('folder-form', false);
  $('folder').onchange = () => $('folder').value && localStorage.setItem(`folder:${account}`, $('folder').value);
  $('folder-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('folder-name').value.trim();
    if (!name) return;
    try {
      const made = await createFolder(name);
      $('folder').add(new Option(made.name || name, made.id, true, true));
      localStorage.setItem(`folder:${account}`, made.id);
      $('folder-name').value = '';
      show('folder-form', false);
      say(`Folder "${name}" created.`);
    } catch (err) {
      report(err, 'Could not create the folder: ');
    }
  };

  $('access').onchange = () => { show('people', $('access').value === 'people'); show('link-row', false); $('share-status').textContent = ''; };
  const copy = async () => {
    await navigator.clipboard.writeText($('link').value);
    $('copy').textContent = 'Copied';
    setTimeout(() => ($('copy').textContent = 'Copy link'), 1500);
  };
  $('copy').onclick = copy;
  $('get-link').onclick = async () => {
    const mode = $('access').value;
    const emails = $('emails').value.split(/[\s,;]+/).filter(Boolean);
    const tell = (text) => { $('share-status').textContent = text; };
    if (mode === 'people' && (!emails.length || emails.some((m) => !/^[^@]+@[^@]+\.[^@]+$/.test(m)))) {
      return tell('Enter one or more email addresses, separated by commas.');
    }
    $('get-link').disabled = true;
    tell('Setting access...');
    try {
      const domain = $('access').querySelector('[value=domain]').dataset.domain;
      await setAccess(file, { mode, emails, domain, notify: $('notify').checked });
      $('link').value = $('open').href = file.webViewLink;
      show('link-row');
      const who = {
        anyone: 'Anyone with the link can view it.',
        people: 'Only the people and groups you added can view it.',
        domain: `Everyone at ${domain} with the link can view it.`,
        folder: 'Only you and people who can open the folder can view it.'
      }[mode];
      try { await copy(); tell(`Link copied. ${who}`); } catch { tell(`${who} Press "Copy link".`); }
    } catch (e) {
      if (e instanceof SignInNeeded) report(e);
      tell(`Access was not fully set: ${e.message}`);
    }
    $('get-link').disabled = false;
  };

  // Returning users see their folders at once. No prompt appears here.
  loadDrive().catch(signedOut);
  return {
    reset() {
      job = null;
      ['share-card', 'connect-card', 'progress-row'].forEach((id) => show(id, false));
      say('');
    }
  };
}
