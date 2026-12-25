// Lets the pages talk to the Windows program around them.
const host = window.chrome.webview;
const waiting = new Map(), listeners = {};
let calls = 0;

window.desktop = {
  googleReady: window.driveShotGoogle === true,
  windowsPicker: true, // Windows shows its own list of screens and windows
  call(name, ...args) {
    return new Promise((resolve, reject) => {
      waiting.set(++calls, { resolve, reject });
      host.postMessage({ id: calls, name, args });
    });
  },
  on(name, handler) { listeners[name] = handler; }
};

host.addEventListener('message', ({ data }) => {
  if (data.name) return listeners[data.name]?.(data.data);
  const call = waiting.get(data.id);
  waiting.delete(data.id);
  if (data.error) call.reject(new Error(data.error));
  else call.resolve(data.result);
});
