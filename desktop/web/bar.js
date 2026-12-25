/* global desktop */
const $ = (id) => document.getElementById(id);

for (const id of ['pause', 'mute', 'stop']) $(id).onclick = () => desktop.call('control', id);
desktop.on('bar-state', ({ time, pause, mute, level }) => {
  $('time').textContent = time;
  $('pause').textContent = pause;
  $('mute').hidden = !mute;
  $('mute').textContent = mute.replace(' my mic', '');
  $('level').value = level;
  document.body.classList.toggle('paused', pause === 'Resume');
});
