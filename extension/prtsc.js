// Reads nothing from the page. It only notices the PrtScn key.
if (!globalThis.driveShotKey) {
  globalThis.driveShotKey = true;
  window.addEventListener('keyup', (e) => {
    if (e.isTrusted && e.key === 'PrintScreen' && !e.altKey && !e.metaKey && chrome.runtime?.id) {
      chrome.runtime.sendMessage('capture').catch(() => {});
    }
  }, true);
}
