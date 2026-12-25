const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
const say = (text) => { $('info').textContent = text; };

const QUALITY = {
  small: { width: 1280, height: 720, fps: 15, video: 800_000, audio: 96_000 },
  balanced: { width: 1920, height: 1080, fps: 24, video: 1_500_000, audio: 160_000 },
  best: { width: 1920, height: 1080, fps: 30, video: 3_500_000, audio: 192_000 }
};
// H.264 with AAC plays everywhere. Some systems can only offer the later ones.
const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.640028,opus',
  'video/webm;codecs=h264,opus', 'video/mp4', 'video/webm'];

let screen, mic, audio, nodes = {}, recorder, frames, disk, blob, name;
let rect = { x: 0, y: 0, w: 1, h: 1 };
let elapsed = 0, since = 0, size = 0, ticker, problem = '';

for (const id of ['quality', 'want-sound', 'want-mic']) {
  const field = $(id), key = field.type === 'checkbox' ? 'checked' : 'value';
  const saved = localStorage.getItem(id);
  if (saved !== null) field[key] = key === 'checked' ? saved === 'true' : saved;
  field.onchange = () => localStorage.setItem(id, field[key]);
}

function view(section) {
  ['setup', 'ready', 'done'].forEach((id) => show(id, id === section));
  ['live-bar', 'meters'].forEach((id) => show(id, section === 'live'));
}

function release() {
  [screen, mic].forEach((s) => s?.getTracks().forEach((t) => t.stop()));
  screen = mic = null;
  audio?.close();
  audio = null;
  nodes = {};
  clearInterval(ticker);
  $('live').srcObject = null;
  document.title = 'DriveShot Recorder';
  chrome.action.setBadgeText({ text: '' });
}

// ---------- 1. Choose the source ----------

async function choose() {
  say('');
  let picked;
  try {
    picked = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { max: QUALITY[$('quality').value].fps } },
      // By default Chrome filters this sound for echo and noise and makes it mono.
      audio: $('want-sound').checked && {
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        channelCount: { ideal: 2 }, sampleRate: 48000, suppressLocalAudioPlayback: false
      },
      systemAudio: 'include', windowAudio: 'system', surfaceSwitching: 'include',
      selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'include'
    });
  } catch (e) {
    return say(e.name === 'NotAllowedError' ? 'Nothing was chosen.' : `Could not start: ${e.message}`);
  }
  screen?.getTracks().forEach((t) => t.stop());
  screen = picked;
  const track = screen.getVideoTracks()[0];
  track.onended = () => (recorder?.state && recorder.state !== 'inactive' ? stop() : cancel('Screen sharing was stopped.'));
  rect = { x: 0, y: 0, w: 1, h: 1 };
  $('live').srcObject = new MediaStream([track]);
  $('live').play().catch(() => {});
  show('no-sound', $('want-sound').checked && !screen.getAudioTracks().length);
  view('ready');
  drawCrop();
}

function cancel(message = '') {
  release();
  view(blob ? 'done' : 'setup');
  say(message);
}

$('choose').onclick = $('change').onclick = choose;
$('back').onclick = () => cancel();

// ---------- 2. Set the frame ----------

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

function drawCrop() {
  const style = $('crop').style;
  style.left = `${rect.x * 100}%`;
  style.top = `${rect.y * 100}%`;
  style.width = `${rect.w * 100}%`;
  style.height = `${rect.h * 100}%`;
  const { videoWidth: w, videoHeight: h } = $('live');
  $('frame-size').textContent = w ? `${Math.round(rect.w * w)} x ${Math.round(rect.h * h)}` : '';
}
$('live').onresize = $('live').onloadedmetadata = drawCrop;
$('full').onclick = () => { rect = { x: 0, y: 0, w: 1, h: 1 }; drawCrop(); };

$('picture').onpointerdown = (e) => {
  const box = $('picture').getBoundingClientRect();
  const point = (ev) => ({ x: clamp((ev.clientX - box.left) / box.width, 0, 1), y: clamp((ev.clientY - box.top) / box.height, 0, 1) });
  const from = point(e), old = { ...rect }, corner = e.target.dataset.c;
  const moving = !corner && e.target === $('crop') && rect.w * rect.h < 0.98;
  // The corner opposite the one being dragged stays where it is.
  const anchor = corner
    ? { x: corner.includes('w') ? old.x + old.w : old.x, y: corner.includes('n') ? old.y + old.h : old.y }
    : from;
  $('picture').setPointerCapture(e.pointerId);
  $('picture').onpointermove = (ev) => {
    const to = point(ev);
    if (moving) {
      rect.x = clamp(old.x + to.x - from.x, 0, 1 - old.w);
      rect.y = clamp(old.y + to.y - from.y, 0, 1 - old.h);
    } else {
      rect = { x: Math.min(anchor.x, to.x), y: Math.min(anchor.y, to.y), w: Math.abs(to.x - anchor.x), h: Math.abs(to.y - anchor.y) };
    }
    drawCrop();
  };
  $('picture').onpointerup = $('picture').onpointercancel = () => {
    $('picture').onpointermove = null;
    if (rect.w < 0.05 || rect.h < 0.05) rect = old; // too small to be meant
    drawCrop();
  };
};

// ---------- 3. Record ----------

function addSound(stream, key, out) {
  const source = audio.createMediaStreamSource(stream);
  const gain = audio.createGain();
  const meter = audio.createAnalyser();
  source.connect(gain).connect(out);
  gain.connect(meter);
  nodes[key] = { gain, meter };
  show(`${key}-level`);
}

function mixSound() {
  ['sound-level', 'mic-level', 'mute'].forEach((id) => show(id, false));
  const shared = screen.getAudioTracks().length;
  if (!shared && !mic) return [];
  audio = new AudioContext({ sampleRate: 48000 });
  const out = audio.createMediaStreamDestination();
  out.channelCount = 2;
  // A limiter stops the sound breaking up when everyone talks at once.
  const limiter = audio.createDynamicsCompressor();
  Object.entries({ threshold: -6, knee: 0, ratio: 20, attack: 0.003, release: 0.2 })
    .forEach(([k, v]) => (limiter[k].value = v));
  const level = audio.createGain();
  level.gain.value = 0.67; // undoes the boost the limiter adds
  limiter.connect(level).connect(out);
  if (shared) addSound(new MediaStream(screen.getAudioTracks()), 'sound', limiter);
  if (mic) {
    addSound(mic, 'mic', limiter);
    $('mute').textContent = 'Mute my mic';
    show('mute');
  }
  return out.stream.getAudioTracks();
}

// Marks a video as in use, so another recorder tab does not offer or clear it.
let unlock = () => {};
function claim(file) {
  unlock();
  navigator.locks.request(file, () => new Promise((r) => (unlock = r)));
}

function openDisk(file, convert) {
  claim(file);
  return new Promise((resolve, reject) => {
    disk = new Worker('disk-worker.js');
    disk.onmessage = ({ data }) => {
      if (data === 'open') resolve();
      if (data === 'closed') finish();
      if (data.error) {
        problem = `Could not keep saving the video. ${data.error}`;
        reject(new Error(problem));
        stop();
      }
    };
    disk.postMessage({ open: file, convert });
  });
}

const seconds = () => (elapsed + (since ? Date.now() - since : 0)) / 1000;
function clock() {
  const s = Math.floor(seconds());
  const two = (n) => String(n).padStart(2, '0');
  return (s >= 3600 ? `${Math.floor(s / 3600)}:` : '') + `${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

function tick() {
  $('time').textContent = clock();
  $('size').textContent = size ? megabytes(size) : '';
  document.title = `${since ? 'REC' : 'Paused'} ${clock()}`;
  for (const [key, { meter }] of Object.entries(nodes)) {
    const data = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    const loud = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
    $(`${key}-level`).querySelector('meter').value = Math.min(1, loud * 4);
  }
}

$('start').onclick = async () => {
  if (unsaved && !confirm('Your last video is not saved yet. Record a new one and lose it?')) return;
  const quality = QUALITY[$('quality').value];
  $('start').disabled = true;
  say('');
  try {
    if ($('want-mic').checked) {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      }).catch(() => null);
      if (!mic) say('Microphone not allowed or not found. Recording without it.');
    }
    const source = screen?.getVideoTracks()[0];
    if (source?.readyState !== 'live') throw new Error('Screen sharing was stopped.');
    // Ask for just enough detail, so a small frame still comes out sharp.
    const { width, height } = source.getSettings();
    await source.applyConstraints({
      width: { max: Math.min(width, Math.round(quality.width / rect.w)) },
      height: { max: Math.min(height, Math.round(quality.height / rect.h)) },
      frameRate: { max: quality.fps }
    }).catch(() => {});

    if (name) await forget(name);
    unsaved = false;
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const convert = mimeType.includes('webm;codecs=h264'); // rewrapped as MP4 on the way to disk
    name = `recording_${stamp()}.${convert || mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
    blob = null;
    size = elapsed = 0;
    problem = '';
    await openDisk(name, convert);

    const processor = new MediaStreamTrackProcessor({ track: source, maxBufferSize: 3 });
    const output = new MediaStreamTrackGenerator({ kind: 'video' });
    frames = new Worker('frame-worker.js');
    frames.postMessage({
      readable: processor.readable, writable: output.writable, rect, maxWidth: quality.width, maxHeight: quality.height
    }, [processor.readable, output.writable]);

    recorder = new MediaRecorder(new MediaStream([output, ...mixSound()]), {
      mimeType, videoBitsPerSecond: quality.video, audioBitsPerSecond: quality.audio,
      videoKeyFrameIntervalDuration: 5000 // MP4 data reaches the disk at each keyframe
    });
    let queue = Promise.resolve();
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return;
      size += data.size;
      queue = queue.then(async () => {
        const chunk = await data.arrayBuffer();
        disk.postMessage({ chunk }, [chunk]);
      });
    };
    recorder.onerror = (e) => { problem = `The recording stopped early: ${e.error?.message || 'unknown error'}`; };
    recorder.onstop = () => queue.then(() => disk.postMessage({ close: true }));
    recorder.start(1000);
    since = Date.now();
    markUnsaved();
    ticker = setInterval(tick, 200);
    chrome.action.setBadgeBackgroundColor({ color: '#d93025' });
    chrome.action.setBadgeText({ text: 'REC' });
    $('pause').textContent = 'Pause';
    view('live');
  } catch (e) {
    frames?.terminate();
    disk?.terminate();
    cancel(`Could not start: ${e.message}`);
  }
  $('start').disabled = false;
};

function stop() {
  if (!recorder || recorder.state === 'inactive') return;
  if (since) elapsed += Date.now() - since;
  since = 0;
  recorder.stop();
}

async function finish() {
  frames.terminate();
  disk.terminate();
  release();
  await openResult(name);
  say(problem);
}

async function openResult(file) {
  if (file !== name) claim(file);
  const root = await navigator.storage.getDirectory();
  const raw = await (await root.getFileHandle(file)).getFile();
  blob = raw.slice(0, raw.size, file.endsWith('mp4') ? 'video/mp4' : 'video/webm');
  name = file;
  URL.revokeObjectURL($('preview').src);
  $('preview').src = URL.createObjectURL(blob);
  panel.reset();
  view('done');
}

$('stop').onclick = stop;
$('pause').onclick = () => {
  if (recorder.state === 'paused') {
    recorder.resume();
    since = Date.now();
  } else {
    recorder.pause();
    elapsed += Date.now() - since;
    since = 0;
  }
  $('pause').textContent = since ? 'Pause' : 'Resume';
};
$('mute').onclick = () => {
  const on = nodes.mic.gain.gain.value === 0;
  nodes.mic.gain.gain.value = on ? 1 : 0;
  $('mute').textContent = on ? 'Mute my mic' : 'Unmute my mic';
};
$('again').onclick = () => { $('preview').pause(); say(''); view('setup'); };

// ---------- 4. Save, and recover after a crash ----------

const forget = async (file) => {
  localStorage.removeItem(`saved:${file}`);
  await (await navigator.storage.getDirectory()).removeEntry(file).catch(() => {});
};
const panel = setupSave(async () => ({ blob, name }), () => localStorage.setItem(`saved:${name}`, Date.now()));

// A recording that was never saved is offered again. Saved ones are cleared
// after an hour, which leaves time for a large download to finish.
async function recover() {
  const { held } = await navigator.locks.query();
  const busy = new Set(held.map((lock) => lock.name));
  const root = await navigator.storage.getDirectory();
  for await (const [file, handle] of root.entries()) {
    if (busy.has(file) || !file.startsWith('recording_')) continue;
    const saved = Number(localStorage.getItem(`saved:${file}`));
    const { size: bytes } = await handle.getFile();
    if ((saved && Date.now() - saved > 3600000) || !bytes) { await forget(file); continue; }
    if (saved) continue;
    const row = document.createElement('div');
    row.className = 'card row';
    const text = document.createElement('span');
    text.textContent = `Unsaved video found: ${file} (${megabytes(bytes)})`;
    const open = document.createElement('button');
    open.textContent = 'Open it';
    open.onclick = async () => { row.remove(); await openResult(file); markUnsaved(); };
    const remove = document.createElement('button');
    remove.textContent = 'Delete';
    remove.onclick = async () => { row.remove(); await forget(file); };
    row.append(text, open, remove);
    $('recovered').append(row);
  }
}
recover();
