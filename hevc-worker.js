/* H.265 ohne Hardware-Unterstützung: in Software lesen und als H.264 (oder VP9) neu verpacken.
   Läuft in einem eigenen Thread, damit die App bedienbar bleibt. Decoder: hevc.js (MIT). */
let dec = null, enc = null, conf = null, nal = 4, stamps = [], lastKey = -1e9, size = null, out = 0;
const SC = [0, 0, 0, 1];
self.importScripts('hevc-decode.js');
const lib = import('./hevc-decoder.mjs');
let chain = Promise.resolve();
self.onmessage = e => { chain = chain.then(() => run(e.data)).catch(err => postMessage({ k: 'err', t: String(err && err.message || err) })); };

function join(list) { let n = 0; for (const x of list) n += x.length; const r = new Uint8Array(n); n = 0; for (const x of list) { r.set(x, n); n += x.length; } return r; }
function heads(d) { // VPS, SPS, PPS aus dem Dateikopf
  const r = []; nal = (d[21] & 3) + 1; let p = 23;
  for (let i = 0; i < d[22]; i++) { const n = d[p + 1] << 8 | d[p + 2]; p += 3; for (let k = 0; k < n; k++) { const l = d[p] << 8 | d[p + 1]; r.push(SC, d.subarray(p + 2, p + 2 + l)); p += 2 + l; } }
  return join(r);
}
function annexB(d) {
  const r = []; let p = 0;
  while (p + nal <= d.length) { let l = 0; for (let i = 0; i < nal; i++) l = l * 256 + d[p + i]; p += nal; if (l > d.length - p) break; r.push(SC, d.subarray(p, p + l)); p += l; }
  return join(r);
}
async function run(m) {
  if (m.k === 'init') {
    dec = await (await lib).HEVCDecoder.create();
    conf = m; if (m.description) dec.feed(heads(m.description)); else nal = 0;
    postMessage({ k: 'ready' });
  }
  if (m.k === 'p') {
    stamps.push(m.ts); stamps.sort((a, b) => a - b);
    dec.feed(nal ? annexB(m.data) : m.data);
    await emit(dec.drain());
    const s = dec.takeSuppressedPictures(); if (s.length) stamps.splice(0, s.length);
    postMessage({ k: 'ack' });
  }
  if (m.k === 'end') { await emit(dec.flush()); if (enc) await enc.flush(); postMessage({ k: 'done' }); }
}
function plane(src, w, h, sh, half) {
  if (!half) { const r = new Uint8Array(w * h); if (sh) for (let i = 0; i < r.length; i++) r[i] = src[i] >> sh; else r.set(src.subarray(0, r.length)); return r; }
  const W = w >> 1, H = h >> 1, r = new Uint8Array(W * H);
  for (let y = 0, o = 0; y < H; y++) for (let x = 0, a = y * 2 * w; x < W; x++, a += 2) r[o++] = (src[a] + src[a + 1] + src[a + w] + src[a + w + 1]) >> (sh + 2);
  return r;
}
async function emit(frames) {
  for (const f of frames) {
    const ts = stamps.shift(); if (ts === undefined) continue;
    const half = f.width > 2000, sh = f.bitDepth - 8;
    const w = (half ? f.width >> 1 : f.width) & ~1, h = (half ? f.height >> 1 : f.height) & ~1;
    if (f.width & 1 || f.chromaWidth * 2 !== f.width) throw Error('Farbformat');
    if (!enc) await open(w, h);
    const Y = plane(f.y, f.width, f.height, sh, half), U = plane(f.cb, f.chromaWidth, f.chromaHeight, sh, half), V = plane(f.cr, f.chromaWidth, f.chromaHeight, sh, half);
    const cw = half ? f.chromaWidth >> 1 : f.chromaWidth, W = half ? f.width >> 1 : f.width, HH = half ? f.height >> 1 : f.height;
    const vf = new VideoFrame(join([Y, U, V]), { format: 'I420', codedWidth: W, codedHeight: HH, visibleRect: { x: 0, y: 0, width: w, height: h }, timestamp: Math.round(ts * 1e6), layout: [{ offset: 0, stride: W }, { offset: Y.length, stride: cw }, { offset: Y.length + U.length, stride: cw }] });
    const key = ts - lastKey >= 2; if (key) lastKey = ts;
    enc.encode(vf, { keyFrame: key }); vf.close();
    while (enc.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 4));
  }
}
async function open(w, h) {
  const base = { width: w, height: h, bitrate: h > 800 ? 9e6 : 5e6, framerate: 30, latencyMode: 'realtime' };
  for (const c of [{ codec: 'avc1.640028', avc: { format: 'avc' } }, { codec: 'avc1.4d0028', avc: { format: 'avc' } }, { codec: 'avc1.42e028', avc: { format: 'avc' } }, { codec: 'vp09.00.40.08' }]) {
    const cfg = { ...base, ...c };
    if (!(await VideoEncoder.isConfigSupported(cfg).catch(() => ({}))).supported) continue;
    enc = new VideoEncoder({
      output: (ch, meta) => { const d = new Uint8Array(ch.byteLength); ch.copyTo(d); const dc = meta && meta.decoderConfig; postMessage({ k: 'v', ts: ch.timestamp / 1e6, key: ch.type === 'key', data: d, codec: c.codec.startsWith('avc') ? 'avc' : 'vp9', config: dc ? { ...dc, description: dc.description ? new Uint8Array(ArrayBuffer.isView(dc.description) ? dc.description.buffer.slice(dc.description.byteOffset, dc.description.byteOffset + dc.description.byteLength) : dc.description.slice(0)) : undefined } : null }, [d.buffer]); },
      error: e => postMessage({ k: 'err', t: e.message })
    });
    enc.configure(cfg); return;
  }
  throw Error('Kein Video-Encoder');
}
