importScripts('shots.js');

const EVERY_SITE = { origins: ['<all_urls>'] };
const PRTSC = { id: 'prtsc', js: ['prtsc.js'], matches: ['<all_urls>'], allFrames: true, runAt: 'document_start' };

async function capture(windowId) {
  try {
    await putShot(await chrome.tabs.captureVisibleTab(windowId, { format: 'png' }));
    await chrome.tabs.create({ url: 'editor.html' });
  } catch {
    // Chrome's own pages (settings, Web Store) cannot be captured as a tab.
    await chrome.tabs.create({ url: 'editor.html?mode=screen' });
  }
}

// Goes back to an open recorder instead of opening a second one.
async function openRecorder() {
  const url = chrome.runtime.getURL('recorder.html');
  const [open] = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
  if (!open) return chrome.tabs.create({ url });
  await chrome.tabs.update(open.tabId, { active: true });
  await chrome.windows.update(open.windowId, { focused: true });
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'capture') capture(tab?.windowId);
  if (command === 'record') openRecorder();
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message === 'capture') capture(sender.tab?.windowId);
  if (message === 'record') openRecorder();
});

// The PrtScn key is not allowed as a normal extension shortcut, so a tiny
// script listens for it on web pages, only after the user turns it on.
async function syncPrtsc() {
  const allowed = await chrome.permissions.contains(EVERY_SITE);
  const [active] = await chrome.scripting.getRegisteredContentScripts({ ids: ['prtsc'] });
  if (!allowed) {
    if (active) await chrome.scripting.unregisterContentScripts({ ids: ['prtsc'] });
    return;
  }
  if (active) return;
  await chrome.scripting.registerContentScripts([PRTSC]);
  for (const tab of await chrome.tabs.query({})) {
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: PRTSC.js }).catch(() => {});
  }
}
chrome.permissions.onAdded.addListener(syncPrtsc);
chrome.permissions.onRemoved.addListener(syncPrtsc);
chrome.runtime.onInstalled.addListener(syncPrtsc);
