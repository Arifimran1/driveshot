/* global desktop */
// Gives the shared extension pages the few Chrome functions they use.
const click = (id) => document.getElementById(id)?.click();
let barTimer;

window.chrome = Object.assign(window.chrome || {}, {
  runtime: { getManifest: () => ({ oauth2: { client_id: desktop.googleReady ? 'ready' : 'PASTE_' } }) },
  identity: {
    getAuthToken: ({ interactive }) => desktop.call('google-token', interactive).catch((e) => {
      throw new Error(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }),
    removeCachedAuthToken: ({ token }) => desktop.call('google-drop', token),
    clearAllCachedAuthTokens: () => desktop.call('google-forget')
  },
  action: {
    setBadgeBackgroundColor() {},
    setBadgeText({ text }) {
      desktop.call('badge', text);
      clearInterval(barTimer);
      if (text) barTimer = setInterval(sendBar, 250);
    }
  }
});

function sendBar() {
  const text = (id) => document.getElementById(id).textContent;
  desktop.call('bar-state', {
    time: text('time'), pause: text('pause'), mute: document.getElementById('mute').hidden ? '' : text('mute'),
    level: document.querySelector('#sound-level meter').value
  });
}
desktop.on('control', (name) => ['pause', 'mute', 'stop'].includes(name) && click(name));

// Electron reports a closed picker differently from Chrome, and a computer
// without speakers cannot share its sound.
const share = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getDisplayMedia = async (options) => {
  try {
    return await share(options);
  } catch (error) {
    if (error.name === 'NotReadableError' && options.audio && desktop.windowsPicker) {
      throw new Error('the computer sound is not available. Connect speakers or headphones, or untick "Call or computer sound".');
    }
    if (error.name === 'NotReadableError' && options.audio) {
      await desktop.call('reuse-source');
      return share({ ...options, audio: false });
    }
    if (['AbortError', 'NotAllowedError', 'NotSupportedError', 'InvalidStateError'].includes(error.name)) {
      throw new DOMException('Nothing was chosen.', 'NotAllowedError');
    }
    throw error;
  }
};

const tips = document.getElementById('tips');
if (tips) {
  tips.innerHTML = `<strong>To record everyone's voice in a call</strong>
    <p>${desktop.windowsPicker
    ? 'Choose <b>Entire screen</b> and turn on <b>Also share system audio</b>.'
    : 'Keep <b>Call or computer sound</b> on.'} It works with Zoom, Teams, Meet, WhatsApp and any other app, because DriveShot records the sound your computer plays. Close other apps that make sound.</p>
    Let people know you are recording.`;
  document.getElementById('no-sound').innerHTML = `<strong>Computer sound is not being recorded.</strong>
    Press "Change source" and turn on "${desktop.windowsPicker ? 'Also share system audio' : 'Share computer sound'}". If it stays off, check that speakers or headphones are connected.`;
}
