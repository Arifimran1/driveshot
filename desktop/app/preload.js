const { contextBridge, ipcRenderer } = require('electron');

const CALLS = ['google-token', 'google-drop', 'google-forget', 'sources', 'pick', 'overlay-image', 'overlay-done',
  'badge', 'bar-state', 'control', 'open', 'settings', 'reuse-source'];
const flag = (name) => process.argv.includes(`--${name}`);

contextBridge.exposeInMainWorld('desktop', {
  googleReady: flag('google-ready'),
  hasSystemSound: flag('system-sound'),
  call: (name, ...args) => {
    if (!CALLS.includes(name)) throw new Error('Unknown call');
    return ipcRenderer.invoke(name, ...args);
  },
  on: (name, handler) => {
    if (['control', 'bar-state'].includes(name)) ipcRenderer.on(name, (_event, data) => handler(data));
  }
});
