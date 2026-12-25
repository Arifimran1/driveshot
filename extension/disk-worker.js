// Writes the recording to disk piece by piece, so long videos do not fill
// memory and survive a crash.
let handle, converter, at = 0;
onmessage = async ({ data }) => {
  try {
    if (data.open) {
      const root = await navigator.storage.getDirectory();
      const file = await root.getFileHandle(data.open, { create: true });
      handle = await file.createSyncAccessHandle();
      if (data.convert) {
        importScripts('mp4-muxer.js', 'webm-to-mp4.js');
        converter = webmToMp4((bytes, position) => handle.write(bytes, { at: position }));
      }
      postMessage('open');
    } else if (data.chunk) {
      if (converter) converter.add(data.chunk);
      else at += handle.write(data.chunk, { at });
      handle.flush();
    } else if (data.close) {
      converter?.end();
      handle.close();
      postMessage('closed');
    }
  } catch (e) {
    postMessage({ error: e.name === 'QuotaExceededError' ? 'The disk is full.' : e.message });
  }
};
