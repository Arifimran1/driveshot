/* global desktop */
const $ = (id) => document.getElementById(id);
let start;

desktop.call('overlay-image').then((image) => ($('shot').src = image));
document.onkeydown = (e) => e.key === 'Escape' && desktop.call('overlay-done', false);
document.oncontextmenu = () => desktop.call('overlay-done', false);

const area = (e) => ({
  x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY), w: Math.abs(e.clientX - start.x), h: Math.abs(e.clientY - start.y)
});
const zoom = () => $('shot').naturalWidth / innerWidth;

document.onpointerdown = (e) => {
  if (e.button || !$('shot').naturalWidth) return;
  start = { x: e.clientX, y: e.clientY };
  document.body.setPointerCapture(e.pointerId);
  $('help').hidden = true;
};
document.onpointermove = (e) => {
  if (!start) return;
  const { x, y, w, h } = area(e);
  $('box').hidden = false;
  $('shade').hidden = true;
  Object.assign($('box').style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  $('label').textContent = `${Math.round(w * zoom())} x ${Math.round(h * zoom())}`;
};
document.onpointerup = async (e) => {
  if (!start) return;
  let { x, y, w, h } = area(e);
  start = null;
  if (w < 5 || h < 5) [x, y, w, h] = [0, 0, innerWidth, innerHeight];
  const scale = zoom();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage($('shot'), Math.round(-x * scale), Math.round(-y * scale));
  await putShot(canvas.toDataURL('image/png'));
  desktop.call('overlay-done', true);
};
