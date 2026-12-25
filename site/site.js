const $ = (id) => document.getElementById(id);
const REPO = 'Arifimran1/driveshot';
const show = (id, text) => { $(id).textContent = text; $(id).hidden = false; };
const count = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

// ---------- the recording frame ----------

let box = { x: 0.03, y: 0.05, w: 0.69, h: 0.9 };
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

function draw() {
  Object.assign($('frame').style, { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` });
  $('size').textContent = `${Math.round(box.w * 1920)} x ${Math.round(box.h * 1080)}`;
}
$('frame').onpointerdown = (e) => {
  const area = $('stage').getBoundingClientRect(), corner = e.target.dataset.c, old = { ...box };
  $('frame').setPointerCapture(e.pointerId);
  $('frame').onpointermove = (ev) => {
    const dx = (ev.clientX - e.clientX) / area.width, dy = (ev.clientY - e.clientY) / area.height;
    if (!corner) {
      box.x = clamp(old.x + dx, 0, 1 - old.w);
      box.y = clamp(old.y + dy, 0, 1 - old.h);
      return draw();
    }
    const right = old.x + old.w, bottom = old.y + old.h;
    if (corner.includes('w')) { box.x = clamp(old.x + dx, 0, right - 0.15); box.w = right - box.x; }
    else box.w = clamp(old.w + dx, 0.15, 1 - old.x);
    if (corner.includes('n')) { box.y = clamp(old.y + dy, 0, bottom - 0.2); box.h = bottom - box.y; }
    else box.h = clamp(old.h + dy, 0.2, 1 - old.y);
    draw();
  };
  $('frame').onpointerup = $('frame').onpointercancel = () => ($('frame').onpointermove = null);
};
$('frame').onkeydown = (e) => {
  const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
  if (!step) return;
  e.preventDefault();
  box.x = clamp(box.x + step[0], 0, 1 - box.w);
  box.y = clamp(box.y + step[1], 0, 1 - box.h);
  draw();
};
draw();

// ---------- downloads and visitors ----------

let downloads = null;

// GitHub counts every download itself, so the number cannot be made up.
async function loadDownloads() {
  const reply = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`);
  if (!reply.ok) return;
  const files = (await reply.json()).flatMap((release) => release.assets).filter((a) => /\.(exe|zip)$/.test(a.name) && !/Store/.test(a.name));
  downloads = files.reduce((sum, a) => sum + a.download_count, 0);
  if (downloads) show('counts', `${count(downloads, 'download', 'downloads')}`);
}
loadDownloads().catch(() => {});

async function loadVisitors() {
  let seen = false;
  try { seen = localStorage.getItem('seen') === '1'; } catch { /* storage is off */ }
  const reply = await fetch('/api/visitors', { method: seen ? 'GET' : 'POST' });
  if (!reply.ok) return;
  const { visitors } = await reply.json();
  try { localStorage.setItem('seen', '1'); } catch { /* storage is off */ }
  if (visitors) show('visitors', count(visitors, 'visitor', 'visitors'));
}
loadVisitors().catch(() => {});

document.querySelectorAll('[data-steps]').forEach((link) => {
  link.addEventListener('click', () => {
    $(link.dataset.steps).open = true;
    const total = downloads === null ? '' : ` Total downloads: ${(downloads + 1).toLocaleString('en')}.`;
    show('started', `Your download is starting.${total} The steps to install it are below.`);
  });
});

const agent = navigator.userAgent;
if (/Windows NT 10/.test(agent)) {
  $('main-download').textContent = 'Download for Windows';
  $('main-download').onclick = () => document.querySelector('[data-steps=windows]').click();
}

// ---------- feedback ----------

$('form').onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData($('form')));
  const button = $('form').querySelector('button');
  button.disabled = true;
  $('sent').textContent = 'Sending...';
  try {
    const reply = await fetch('/api/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, system: agent })
    });
    if (reply.status === 429) $('sent').textContent = 'You have sent several messages already. Try again in an hour.';
    else if (!reply.ok) throw new Error();
    else {
      $('form').reset();
      $('sent').textContent = 'Feedback sent. Thank you.';
    }
  } catch {
    const link = document.createElement('a');
    link.href = `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title: `${data.type}: `, body: `${data.message}\n\n${data.product}` })}`;
    link.textContent = 'Send it on GitHub instead';
    $('sent').replaceChildren('It could not be sent. Your text is still here. ', link);
  }
  button.disabled = false;
};
