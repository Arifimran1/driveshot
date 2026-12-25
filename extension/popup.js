const $ = (id) => document.getElementById(id);
const EVERY_SITE = { origins: ['<all_urls>'] };

$('record').onclick = async () => {
  await chrome.runtime.sendMessage('record').catch(() => {});
  window.close();
};
$('screen').onclick = () => chrome.tabs.create({ url: 'editor.html?mode=screen' });
$('tab').onclick = async () => {
  try {
    await putShot(await chrome.tabs.captureVisibleTab({ format: 'png' }));
    chrome.tabs.create({ url: 'editor.html' });
  } catch {
    // Chrome's own pages (settings, Web Store) cannot be captured.
    $('msg').textContent = 'Could not capture this tab. Try "Capture screen or window".';
  }
};

chrome.commands.getAll().then((all) => all.forEach((c) => {
  const label = $(`key-${c.name}`);
  if (label) label.textContent = c.shortcut;
}));
chrome.permissions.contains(EVERY_SITE).then((on) => ($('prtsc').checked = on));
$('prtsc').onchange = async () => {
  if ($('prtsc').checked) $('prtsc').checked = await chrome.permissions.request(EVERY_SITE);
  else await chrome.permissions.remove(EVERY_SITE);
};
