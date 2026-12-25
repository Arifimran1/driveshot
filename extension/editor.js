const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const say = (text) => { $('info').textContent = text; };
let tool = 'pen', history = [], start, before, points;

function load(source, width, height) {
  canvas.width = width;
  canvas.height = height;
  ctx.drawImage(source, 0, 0);
  markUnsaved();
  history = [];
}

async function loadShot() {
  const shot = await takeShot();
  if (!shot) return say('No image yet. Capture one from the DriveShot icon.');
  const img = new Image();
  img.onload = () => load(img, img.width, img.height);
  img.src = shot;
}

$('grab').onclick = async () => {
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((r) => setTimeout(r, 400)); // let the picker close
    load(video, video.videoWidth, video.videoHeight);
    say('');
    $('grab').hidden = true;
  } catch (e) {
    say(`Capture cancelled: ${e.message}`);
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
  }
};

if (new URLSearchParams(location.search).get('mode') === 'screen') $('grab').hidden = false;
else loadShot();

document.querySelectorAll('[data-tool]').forEach((b) => {
  b.onclick = () => {
    tool = b.dataset.tool;
    document.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('active', x === b));
  };
});

const position = (e) => {
  const r = canvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(canvas.width, (e.clientX - r.left) * canvas.width / r.width)),
    y: Math.max(0, Math.min(canvas.height, (e.clientY - r.top) * canvas.height / r.height))
  };
};

const snapshot = () => ctx.getImageData(0, 0, canvas.width, canvas.height);
const scale = () => Number($('size').value) * Math.max(1, canvas.width / 900);
const area = (a, b) => [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y)];

function remember(image) {
  history.push(image);
  markUnsaved();
  if (history.length > 20) history.shift();
}

function draw(end) {
  ctx.putImageData(before, 0, 0);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = $('color').value;
  ctx.lineWidth = 2 * scale();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (tool === 'pen') {
    ctx.moveTo(points[0].x, points[0].y);
    points.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.stroke();
  } else if (tool === 'arrow') {
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const head = 10 * scale();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    for (const side of [-0.5, 0.5]) {
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(end.x - head * Math.cos(angle + side), end.y - head * Math.sin(angle + side));
    }
    ctx.stroke();
  } else if (tool === 'rect') {
    ctx.strokeRect(...area(start, end));
  } else if (tool === 'mark') {
    ctx.globalAlpha = 0.35;
    ctx.fillRect(...area(start, end));
  } else if (tool === 'blur' || tool === 'crop') {
    // Preview frame; the real effect is applied on release.
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(...area(start, end));
  }
  ctx.restore();
}

// Solid mosaic blocks, so hidden text cannot be read back.
function pixelate(x, y, w, h) {
  const block = Math.round(12 * Math.max(1, canvas.width / 900));
  const data = ctx.getImageData(x, y, w, h);
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      const sum = [0, 0, 0];
      let count = 0;
      for (let j = by; j < Math.min(by + block, h); j++) {
        for (let i = bx; i < Math.min(bx + block, w); i++) {
          const k = (j * w + i) * 4;
          sum[0] += data.data[k]; sum[1] += data.data[k + 1]; sum[2] += data.data[k + 2];
          count++;
        }
      }
      ctx.fillStyle = `rgb(${sum.map((s) => Math.round(s / count)).join(',')})`;
      ctx.fillRect(x + bx, y + by, Math.min(block, w - bx), Math.min(block, h - by));
    }
  }
}

// A small text box opens where the user clicked. Enter adds the words.
let wordsAt;
function addWords() {
  const text = $('words').value.trim();
  $('words').hidden = true;
  $('words').value = '';
  if (!text) return;
  remember(snapshot());
  ctx.font = `bold ${12 * scale()}px system-ui, sans-serif`;
  ctx.fillStyle = $('color').value;
  ctx.fillText(text, wordsAt.x, wordsAt.y);
}
function askWords(p) {
  if (!$('words').hidden) addWords();
  wordsAt = p;
  const zoom = canvas.clientWidth / canvas.width;
  $('words').style.left = `${canvas.offsetLeft + p.x * zoom}px`;
  $('words').style.top = `${canvas.offsetTop + p.y * zoom - 30}px`;
  $('words').hidden = false;
  $('words').focus();
}
$('words').onkeydown = (e) => {
  if (e.key === 'Escape') $('words').value = '';
  if (e.key === 'Escape' || e.key === 'Enter') addWords();
};
$('words').onblur = () => $('words').hidden || addWords();

canvas.onpointerdown = (e) => {
  const p = position(e);
  if (tool === 'text') {
    e.preventDefault(); // keeps the focus in the text box
    return askWords(p);
  }
  start = p;
  points = [p];
  before = snapshot();
  canvas.setPointerCapture(e.pointerId);
};

canvas.onpointermove = (e) => {
  if (!start) return;
  const p = position(e);
  points.push(p);
  draw(p);
};

canvas.onpointerup = (e) => {
  if (!start) return;
  const end = position(e);
  points.push(end);
  draw(end);
  const [x, y, w, h] = area(start, end).map(Math.round);
  if (tool === 'blur' || tool === 'crop') {
    ctx.putImageData(before, 0, 0);
    if (w > 2 && h > 2) {
      remember(before);
      if (tool === 'blur') pixelate(x, y, w, h);
      else {
        const part = ctx.getImageData(x, y, w, h);
        canvas.width = w;
        canvas.height = h;
        ctx.putImageData(part, 0, 0);
      }
    }
  } else if (tool !== 'pen' && w < 3 && h < 3) {
    ctx.putImageData(before, 0, 0); // a stray click, not a shape
  } else remember(before);
  start = null;
};

canvas.onpointercancel = () => {
  if (start) ctx.putImageData(before, 0, 0);
  start = null;
};

$('undo').onclick = () => {
  const last = history.pop();
  if (!last) return;
  markUnsaved();
  canvas.width = last.width;
  canvas.height = last.height;
  ctx.putImageData(last, 0, 0);
};

async function getImage() {
  if (!canvas.width) throw new Error('Capture an image first.');
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return { blob, name: `screenshot_${stamp()}.png` };
}

setupSave(getImage);
