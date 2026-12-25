/* global desktop */
const $ = (id) => document.getElementById(id);
let chosen;

const answer = (value) => desktop.call('pick', value);
const share = () => chosen && answer({ id: chosen.id, name: chosen.name, sound: !$('sound-row').hidden && $('sound').checked });

function tile(source, label) {
  const button = document.createElement('button');
  button.className = 'tile';
  const image = document.createElement('img');
  image.src = source.image;
  image.alt = '';
  const name = document.createElement('span');
  if (source.icon) {
    const icon = document.createElement('img');
    icon.src = source.icon;
    icon.className = 'icon';
    icon.alt = '';
    name.append(icon);
  }
  name.append(label);
  button.append(image, name);
  button.onclick = () => {
    chosen = source;
    document.querySelectorAll('.tile').forEach((t) => t.classList.toggle('active', t === button));
    $('share').disabled = false;
  };
  button.ondblclick = share;
  return button;
}

desktop.call('sources').then(({ audio, list }) => {
  $('sound-row').hidden = !audio;
  const screens = list.filter((s) => s.id.startsWith('screen'));
  screens.forEach((s, i) => $('screens').append(tile(s, screens.length > 1 ? `Screen ${i + 1}` : 'Entire screen')));
  list.filter((s) => !s.id.startsWith('screen')).forEach((s) => $('windows').append(tile(s, s.name)));
  $('screens').firstChild?.click();
});
$('share').onclick = share;
$('cancel').onclick = () => answer(null);
document.onkeydown = (e) => e.key === 'Escape' && answer(null);
