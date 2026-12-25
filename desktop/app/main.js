const {
  app, BrowserWindow, Menu, Tray, desktopCapturer, dialog, globalShortcut, ipcMain, protocol, screen, session, shell
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const google = require('./google');

const HOME = 'app://driveshot/';
const WEB = path.join(__dirname, 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const CSP = "default-src 'self'; connect-src 'self' blob: https://www.googleapis.com https://oauth2.googleapis.com; "
  + "img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'";
const build = Number(os.release().split('.')[2]) || 0;
const windows = process.platform === 'win32';
// Windows 10 version 2004 and later can hide our own windows from recordings.
const canHide = windows && build >= 19041;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);
app.setAppUserModelId('io.github.arifimran1.driveshot');
if (!app.requestSingleInstanceLock()) app.exit();

let home, recorder, bar, tray, picker, quitting = false, recording = false, overlays = [], lastSource;

// ---------- settings ----------

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const settings = { prtsc: true, altv: true, startup: false, told: false };
function saveSettings() { fs.writeFileSync(settingsFile(), JSON.stringify(settings)); }

// ---------- windows ----------

function createWindow(page, options = {}) {
  const { webPreferences, ...rest } = options;
  const win = new BrowserWindow({
    width: 1160, height: 820, minWidth: 420, backgroundColor: '#f5f6f8', autoHideMenuBar: true, icon: path.join(WEB, 'icon.png'),
    ...rest,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      additionalArguments: [google.ready && '--google-ready', windows && '--system-sound'].filter(Boolean),
      ...webPreferences
    }
  });
  win.removeMenu();
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['Close anyway', 'Go back'], defaultId: 1, cancelId: 1, title: 'DriveShot',
      message: 'This is not saved yet.', detail: 'Close it without saving?'
    });
    if (choice === 0) event.preventDefault(); else quitting = false;
  });
  win.loadURL(HOME + page);
  return win;
}

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/((drive|docs)\.google\.com|github\.com\/Arifimran1\/driveshot)\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => { if (!url.startsWith(HOME)) event.preventDefault(); });
});

function front(win) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function openHome() {
  if (home) return front(home);
  home = createWindow('home.html', { width: 460, height: 560, resizable: false, maximizable: false });
  home.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    home.hide();
    if (settings.told || !windows) return;
    settings.told = true;
    saveSettings();
    tray.displayBalloon({ title: 'DriveShot is still running', content: 'The shortcuts keep working. Right-click this icon to quit.' });
  });
  home.on('closed', () => (home = null));
}

function openRecorder() {
  if (recorder) return front(recorder);
  recorder = createWindow('recorder.html', { webPreferences: { backgroundThrottling: false } });
  if (canHide) recorder.setContentProtection(true);
  recorder.on('closed', () => {
    recorder = null;
    setRecording(false);
  });
}

// While recording, the window makes way for a small bar with the controls.
function setRecording(on) {
  if (on === recording) return;
  recording = on;
  tray?.setToolTip(on ? 'DriveShot is recording' : 'DriveShot');
  if (!on) {
    bar?.destroy();
    bar = null;
    if (recorder) front(recorder);
    return;
  }
  recorder.minimize();
  if (!canHide) return; // on older Windows the bar would show up in the video
  const area = screen.getPrimaryDisplay().workArea;
  const width = 470, height = 60;
  bar = createWindow('bar.html', {
    width, height, minWidth: 0, x: Math.round(area.x + (area.width - width) / 2), y: area.y + area.height - height - 12,
    frame: false, resizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, show: false
  });
  bar.setAlwaysOnTop(true, 'screen-saver');
  bar.setContentProtection(true);
  bar.once('ready-to-show', () => bar?.showInactive());
}

// ---------- capture an area ----------

async function captureArea(fromHome) {
  if (overlays.length) return;
  if (fromHome) {
    home.hide();
    await new Promise((r) => setTimeout(r, 300)); // let the window disappear first
  }
  overlays = [null]; // a second key press must not start another capture
  try {
    const shots = await Promise.all(screen.getAllDisplays().map(async (display) => {
      const thumbnailSize = {
        width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor)
      };
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
      const source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
      return { display, image: source.thumbnail.toDataURL() };
    }));
    overlays = shots.map(({ display, image }) => {
      const win = createWindow('overlay.html', {
        ...display.bounds, minWidth: 0, frame: false, resizable: false, movable: false, skipTaskbar: true, hasShadow: false,
        enableLargerThanScreen: true, show: false, backgroundColor: '#000000'
      });
      win.shot = image;
      win.setAlwaysOnTop(true, 'screen-saver');
      win.once('ready-to-show', () => { win.setBounds(display.bounds); win.show(); });
      return win;
    });
    overlays[0].once('show', () => overlays[0]?.focus());
  } catch (error) {
    overlays = [];
    dialog.showErrorBox('DriveShot', `Could not capture the screen: ${error.message}`);
  }
}

// ---------- choosing what to share ----------

function pickSource(audio) {
  return new Promise((resolve) => {
    picker?.destroy();
    let answer = null;
    picker = createWindow('picker.html', {
      width: 860, height: 640, parent: BrowserWindow.getFocusedWindow() || undefined, modal: true, minimizable: false, title: 'Choose what to share'
    });
    picker.wantsAudio = audio;
    picker.answer = (value) => { answer = value; picker.close(); };
    picker.on('closed', () => { picker = null; resolve(answer); });
  });
}

async function shareHandler(request, callback) {
  const answer = lastSource || await pickSource(request.audioRequested);
  const again = lastSource;
  lastSource = null;
  try {
    if (!answer) return callback(null);
    if (!again) shareHandler.last = answer;
    const sound = answer.sound && request.audioRequested && windows;
    callback({ video: { id: answer.id, name: answer.name }, ...(sound && { audio: 'loopback' }) });
  } catch { /* Electron throws here when nothing was chosen */ }
}

// ---------- messages from the pages ----------

const handlers = {
  'google-token': (_e, interactive) => google.getToken(interactive === true),
  'google-drop': (_e, token) => google.dropAccess(token),
  'google-forget': () => google.forget(),
  async sources(event) {
    const ours = BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId().split(':')[1]);
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 }, fetchWindowIcons: true
    });
    return {
      audio: !!BrowserWindow.fromWebContents(event.sender)?.wantsAudio && windows,
      list: sources.filter((s) => s.id.startsWith('screen') || !ours.includes(s.id.split(':')[1])).map((s) => ({
        id: s.id, name: s.name, image: s.thumbnail.toDataURL(), icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null
      }))
    };
  },
  pick: (_e, value) => picker?.answer(value && { id: String(value.id), name: String(value.name), sound: value.sound === true }),
  'reuse-source': () => { lastSource = shareHandler.last; },
  'overlay-image': (event) => BrowserWindow.fromWebContents(event.sender)?.shot,
  'overlay-done': (_e, taken) => {
    const old = overlays;
    overlays = [];
    old.forEach((w) => w?.destroy());
    if (taken) createWindow('editor.html');
  },
  badge: (event, text) => {
    if (recorder?.webContents === event.sender) setRecording(text === 'REC');
  },
  'bar-state': (_e, state) => bar?.webContents.send('bar-state', state),
  control: (_e, name) => recorder?.webContents.send('control', name),
  open: (_e, what) => {
    if (what === 'record') openRecorder();
    if (what === 'area') captureArea(true);
    if (what === 'window') createWindow('editor.html?mode=screen');
  },
  settings: (_e, change) => {
    if (change) {
      for (const key of ['prtsc', 'altv', 'startup']) if (typeof change[key] === 'boolean') settings[key] = change[key];
      saveSettings();
      if ('startup' in change && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.startup, args: ['--hidden'] });
    }
    return { ...settings, busy: change ? setShortcuts() : setShortcuts.busy, version: app.getVersion() };
  }
};

// ---------- start ----------

// Returns the shortcuts that another program already uses.
function setShortcuts() {
  globalShortcut.unregisterAll();
  const busy = [];
  if (settings.prtsc && !globalShortcut.register('PrintScreen', () => captureArea())) busy.push('prtsc');
  if (settings.altv && !globalShortcut.register('Alt+V', openRecorder)) busy.push('altv');
  return (setShortcuts.busy = busy);
}

function serve(url) {
  const { pathname } = new URL(url);
  const file = path.join(WEB, path.normalize(decodeURIComponent(pathname)));
  const type = TYPES[path.extname(file)];
  if (!type || !file.startsWith(WEB + path.sep) || !fs.existsSync(file)) return null;
  return { data: fs.readFileSync(file), type };
}

function setUpSession() {
  const ses = session.defaultSession;
  if (protocol.handle) {
    protocol.handle('app', (request) => {
      const found = serve(request.url);
      if (!found) return new Response('', { status: 404 });
      return new Response(found.data, { headers: { 'Content-Type': found.type, 'Content-Security-Policy': CSP } });
    });
  } else {
    protocol.registerBufferProtocol('app', (request, callback) => {
      const found = serve(request.url);
      if (!found) return callback({ error: -6 });
      callback({ data: found.data, mimeType: found.type, headers: { 'Content-Type': found.type, 'Content-Security-Policy': CSP } });
    });
  }
  const allowed = ['media', 'display-capture', 'clipboard-sanitized-write', 'clipboard-read'];
  ses.setPermissionRequestHandler((contents, permission, callback) => callback(contents.getURL().startsWith(HOME) && allowed.includes(permission)));
  ses.setPermissionCheckHandler((_contents, permission, origin) => origin.startsWith('app://driveshot') && allowed.includes(permission));
  ses.setDisplayMediaRequestHandler(shareHandler);

  // Google answers web pages only for known origins, so its replies are opened
  // to our own pages. Nothing else can be reached because of the CSP above.
  const urls = ['https://www.googleapis.com/*', 'https://oauth2.googleapis.com/*'];
  ses.webRequest.onBeforeSendHeaders({ urls }, ({ requestHeaders }, callback) => {
    delete requestHeaders.Origin;
    delete requestHeaders.Referer;
    callback({ requestHeaders });
  });
  ses.webRequest.onHeadersReceived({ urls }, ({ method, responseHeaders, statusLine }, callback) => {
    for (const key of Object.keys(responseHeaders)) if (/^access-control-/i.test(key)) delete responseHeaders[key];
    Object.assign(responseHeaders, {
      'Access-Control-Allow-Origin': ['app://driveshot'], 'Access-Control-Allow-Methods': ['GET, POST, PUT, DELETE'],
      'Access-Control-Allow-Headers': ['authorization, content-type, content-range, x-upload-content-type, x-upload-content-length'],
      'Access-Control-Expose-Headers': ['Location, Range']
    });
    callback({ responseHeaders, statusLine: method === 'OPTIONS' ? 'HTTP/1.1 200 OK' : statusLine });
  });

  ses.on('will-download', (_event, item) => {
    const { name, ext } = path.parse(item.getFilename());
    let target, n = 0;
    do target = path.join(app.getPath('downloads'), `${name}${n ? ` (${n})` : ''}${ext}`); while (n++, fs.existsSync(target));
    item.setSavePath(target);
    item.once('done', (_e, state) => {
      if (state === 'completed') shell.showItemInFolder(target);
      else dialog.showErrorBox('DriveShot', 'The file could not be saved. Check the free space on your disk.');
    });
  });
}

app.on('second-instance', openHome);
app.on('window-all-closed', () => {}); // the tray icon keeps the app alive
app.on('before-quit', () => (quitting = true));
app.on('will-quit', () => globalShortcut.unregisterAll());

app.whenReady().then(() => {
  try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch { /* first start */ }
  setUpSession();
  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle(name, (event, ...args) => {
      if (!event.senderFrame?.url.startsWith(HOME)) throw new Error('Not allowed');
      return handler(event, ...args);
    });
  }
  tray = new Tray(path.join(__dirname, 'tray.png'));
  tray.setToolTip('DriveShot');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Record video', click: openRecorder },
    { label: 'Capture an area', click: () => captureArea() },
    { label: 'Open DriveShot', click: openHome },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
  tray.on('click', () => (recording ? openRecorder() : openHome()));
  setShortcuts();
  if (!process.argv.includes('--hidden')) openHome();
});
