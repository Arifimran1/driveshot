// Older Chrome versions can record H.264 only inside WebM. This rewraps it as
// MP4 while recording, without encoding again. Needs mp4-muxer.js.
const NAMES = {
  0x1A45DFA3: 'skip', 0x18538067: 'open', 0x1F43B675: 'open', 0xA0: 'open', 0x1654AE6B: 'tracks',
  0xE7: 'clusterTime', 0xA3: 'block', 0xA1: 'block'
};

const number = (b) => b.reduce((n, v) => n * 256 + v, 0);

// Reads an element header at `at`. Returns null when more bytes are needed.
function header(b, at) {
  const length = (v) => Math.clz32(v) - 23;
  if (at >= b.length) return null;
  const idLength = length(b[at]);
  if (at + idLength >= b.length) return null;
  const sizeLength = length(b[at + idLength]);
  const from = at + idLength + sizeLength;
  if (from > b.length) return null;
  const sizeBytes = b.slice(at + idLength, from);
  sizeBytes[0] &= 0xFF >> sizeLength;
  const unknown = sizeBytes[0] === 0xFF >> sizeLength && sizeBytes.slice(1).every((v) => v === 0xFF);
  return { id: number(b.slice(at, at + idLength)), from, size: unknown ? Infinity : number(sizeBytes) };
}

function children(b) {
  const found = [];
  for (let at = 0, h; at < b.length && (h = header(b, at)); at = h.from + h.size) {
    found.push([h.id, b.subarray(h.from, h.from + h.size)]);
  }
  return found;
}
const child = (list, id) => list.find((c) => c[0] === id)?.[1];

// Splits a frame at its start codes (00 00 01).
function units(b) {
  const starts = [];
  for (let i = 0; i + 2 < b.length; i++) if (!b[i] && !b[i + 1] && b[i + 2] === 1) { starts.push(i + 3); i += 2; }
  return starts.map((s, i) => {
    let end = i + 1 < starts.length ? starts[i + 1] - 3 : b.length;
    while (end > s && !b[end - 1]) end--;
    return b.subarray(s, end);
  });
}

function decoderInfo(sps, pps) {
  return new Uint8Array([1, sps[1], sps[2], sps[3], 0xFF, 0xE1, sps.length >> 8, sps.length & 255, ...sps,
    1, pps.length >> 8, pps.length & 255, ...pps]);
}

// write(bytes, position) receives the finished MP4 data.
function webmToMp4(write) {
  let rest = new Uint8Array(0), muxer, clusterTime = 0, described = false;
  const tracks = {}, last = {};

  function readTracks(b) {
    const options = {};
    for (const [id, data] of children(b)) {
      if (id !== 0xAE) continue;
      const entry = children(data);
      const video = child(entry, 0xE0), audio = child(entry, 0xE1);
      tracks[number(child(entry, 0xD7))] = video ? 'video' : 'audio';
      if (video) {
        const v = children(video);
        options.video = { codec: 'avc', width: number(child(v, 0xB0)), height: number(child(v, 0xBA)) };
      } else if (audio) {
        const a = children(audio), rate = child(a, 0xB5);
        const view = rate && new DataView(rate.buffer, rate.byteOffset, rate.length);
        options.audio = {
          codec: 'opus', numberOfChannels: number(child(a, 0x9F) || [1]),
          sampleRate: view ? (rate.length === 8 ? view.getFloat64(0) : view.getFloat32(0)) : 48000
        };
      }
    }
    muxer = new Mp4Muxer.Muxer({
      ...options, fastStart: 'fragmented', firstTimestampBehavior: 'cross-track-offset',
      target: new Mp4Muxer.StreamTarget({ onData: write })
    });
  }

  function readBlock(b) {
    const track = tracks[b[0] & 0x7F];
    const time = clusterTime + new DataView(b.buffer, b.byteOffset).getInt16(1);
    const stamp = Math.max(time * 1000, (last[track] ?? -1) + 1);
    const frame = b.subarray(4);
    if (track === 'audio') {
      last.audio = stamp;
      return muxer.addAudioChunkRaw(frame.slice(), 'key', stamp, 20000);
    }
    const parts = units(frame);
    const kind = (n) => parts.find((p) => (p[0] & 31) === n);
    const key = !!kind(5);
    if (!described && !(key && kind(7) && kind(8))) return;
    const meta = described ? undefined : {
      decoderConfig: { codec: 'avc1.640028', description: decoderInfo(kind(7), kind(8)), colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } }
    };
    described = true;
    // Decoder settings (7, 8) stay in the stream, because encoders change them.
    const keep = parts.filter((p) => (p[0] & 31) !== 9);
    const out = new Uint8Array(keep.reduce((n, p) => n + 4 + p.length, 0));
    let at = 0;
    for (const p of keep) {
      new DataView(out.buffer).setUint32(at, p.length);
      out.set(p, at + 4);
      at += 4 + p.length;
    }
    last.video = stamp;
    muxer.addVideoChunkRaw(out, key ? 'key' : 'delta', stamp, 40000, meta);
  }

  return {
    add(chunk) {
      const b = new Uint8Array(rest.length + chunk.byteLength);
      b.set(rest);
      b.set(new Uint8Array(chunk), rest.length);
      let at = 0, h;
      while ((h = header(b, at))) {
        const name = NAMES[h.id];
        if (name === 'open') { at = h.from; continue; }
        if (h.from + h.size > b.length) break;
        const data = b.subarray(h.from, h.from + h.size);
        if (name === 'tracks') readTracks(data);
        if (name === 'clusterTime') clusterTime = number(data);
        if (name === 'block') readBlock(data);
        at = h.from + h.size;
      }
      rest = b.slice(at);
    },
    end() { muxer?.finalize(); }
  };
}
