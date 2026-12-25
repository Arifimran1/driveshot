// Cuts out the chosen frame and draws every picture at one fixed size. An MP4
// can break if the shared window is resized or the picture format changes.
// Runs in a worker so Chrome does not slow it down when the tab is hidden.
const even = (n) => Math.max(2, Math.floor(n / 2) * 2);

onmessage = async ({ data: { readable, writable, rect, maxWidth, maxHeight } }) => {
  const reader = readable.getReader();
  const writer = writable.getWriter();
  let canvas, ctx, stamp = -1, drawnAt = 0;

  const send = (timestamp) => {
    stamp = Math.max(stamp + 1000, timestamp); // time must always move forward
    drawnAt = performance.now();
    return writer.write(new VideoFrame(canvas, { timestamp: stamp }));
  };

  // A still screen sends no pictures. Repeating the last one keeps the video in
  // step with the sound and lets the recorder write to disk regularly.
  const idle = setInterval(() => {
    const quiet = performance.now() - drawnAt;
    if (canvas && quiet > 450) send(stamp + quiet * 1000).catch(() => {});
  }, 250);

  while (true) {
    const { value: frame, done } = await reader.read();
    if (done) break;
    const { displayWidth, displayHeight, timestamp } = frame;
    const x = rect.x * displayWidth, y = rect.y * displayHeight;
    const w = rect.w * displayWidth, h = rect.h * displayHeight;
    if (!canvas) {
      // Video encoders can refuse very small pictures, so those are enlarged.
      const fit = Math.min(maxWidth / w, maxHeight / h);
      const scale = Math.min(fit, Math.max(1, 240 / Math.min(w, h)));
      canvas = new OffscreenCanvas(even(Math.round(w * scale)), even(Math.round(h * scale)));
      ctx = canvas.getContext('2d', { alpha: false });
      ctx.imageSmoothingQuality = 'high';
    }
    const scale = Math.min(canvas.width / w, canvas.height / h);
    // A gap of a pixel or two is only rounding, so the picture fills it.
    const fill = (full, part) => (full - part < 3 ? full : part);
    const dw = fill(canvas.width, w * scale), dh = fill(canvas.height, h * scale);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(frame, x, y, w, h, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    frame.close();
    try { await send(timestamp); } catch { break; }
  }
  clearInterval(idle);
  writer.close().catch(() => {});
};
