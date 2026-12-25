/* global desktop */
const $ = (id) => document.getElementById(id);

for (const id of ['record', 'area', 'window']) $(id).onclick = () => desktop.call('open', id);

function render(settings) {
  for (const id of ['prtsc', 'altv', 'startup']) $(id).checked = settings[id];
  for (const id of ['prtsc', 'altv']) $(`${id}-busy`).hidden = !settings.busy.includes(id);
  $('snipping').hidden = !settings.snipping;
  $('version').textContent = settings.version;
}
for (const id of ['prtsc', 'altv', 'startup']) {
  $(id).onchange = async () => render(await desktop.call('settings', { [id]: $(id).checked }));
}
$('take').onclick = async () => render(await desktop.call('settings', { takePrtsc: true }));
desktop.call('settings').then(render);
