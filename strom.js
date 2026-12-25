'use strict';
/* Spielt Filme jeder Größe ab, ohne sie zu kopieren: Es wird immer nur das nächste Stück gelesen,
   bei Bedarf umgewandelt und an den Player gegeben. Beim Spulen geht es an der neuen Stelle weiter. */
const MSE = window.MediaSource || window.ManagedMediaSource;
const mseOk = t => !!MSE && MSE.isTypeSupported(t);
const pauseMs = ms => new Promise(r => setTimeout(r, ms));

class Strom {
  constructor(mb, input, video, vstr, audio, soft) { Object.assign(this, { mb, input, video, vstr, audio, soft, gen: 0, queue: [], bytes: 0, secs: 0, over: false }); }
  async attach() {
    if (!MSE) return badFile();
    this.zero = await this.video.getFirstTimestamp();
    this.dur = (await this.input.getDurationFromMetadata().catch(() => null)) || await this.input.computeDuration();
    this.dur = Math.max(1, this.dur - this.zero);
    if (this.over) return;
    const ms = this.ms = new MSE();
    if (!window.MediaSource) film.disableRemotePlayback = true;
    film._url = URL.createObjectURL(ms); film.src = film._url;
    await new Promise(r => ms.addEventListener('sourceopen', r, { once: true }));
    if (this.over) return;
    ms.duration = this.dur;
    this.onSeek = () => { if (!this.has(film.currentTime)) this.go(film.currentTime); };
    this.onWait = () => { const t = film.currentTime; setTimeout(() => { if (!this.over && !film.seeking && film.currentTime === t && !film.paused && !this.has(t + .1) && this.sent > t + 5) this.go(t); }, 1500); };
    film.addEventListener('seeking', this.onSeek); film.addEventListener('waiting', this.onWait);
    this.timer = setInterval(() => this.pump(), 250);
    this.go(0);
  }
  has(t) { const b = film.buffered; for (let i = 0; i < b.length; i++) if (t >= b.start(i) - .15 && t < b.end(i) - .05) return true; return false; }
  ahead() { const b = film.buffered, t = film.currentTime; for (let i = 0; i < b.length; i++) if (t >= b.start(i) - .3 && t <= b.end(i)) return b.end(i) - t; return 0; }
  go(t) {
    const g = ++this.gen;
    this.queue = []; if (this.kill) this.kill();
    this.job = (this.job || Promise.resolve()).then(async () => {
      if (g !== this.gen) return;
      if (this.sb) {
        try { if (this.ms.readyState === 'open') this.sb.abort(); } catch {}
        this.sb.remove(0, Infinity); while (this.sb.updating) await pauseMs(10);
      }
      if (g === this.gen) this.run(t, g).catch(e => { if (g === this.gen && !this.over) this.fail(e); });
    }).catch(e => this.fail(e));
  }
  fail(e) {
    if (this.over) return;
    console.warn('Film', e);
    // Der Browser behauptet H.265 zu können, scheitert dann aber: in Software weiter
    if (!this.soft && /^h[ev][cv]1/.test(this.vstr)) return this.switchSoft();
    badFile();
  }
  switchSoft() { const t = film.currentTime, n = new Strom(this.mb, this.input, this.video, this.vstr, this.audio, true); this.stop(); film._strom = n; stageMsg('H.265 wird in Software gelesen …', 4000); n.attach().then(() => { if (t > 1) film.currentTime = t; }); }

  async run(t, g) {
    const mb = this.mb, live = () => g === this.gen && !this.over;
    const vs = new mb.EncodedPacketSink(this.video);
    const key = await vs.getKeyPacket(t + this.zero + .001) || await vs.getFirstKeyPacket();
    if (!live()) return;
    const base = key.timestamp; this.base = base - this.zero; this.sent = this.base;
    const sink = new WritableStream({ write: c => { if (live()) { const d = c.data.slice(); this.queue.push(d); this.bytes += d.length; this.pump(); } } });
    const out = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: .5 }), target: new mb.StreamTarget(sink) });
    let vit = this.soft ? this.softVideo(vs, key, base, live) : this.copyVideo(vs, key, base, live);
    let v = await vit.next(), vsrc = new mb.EncodedVideoPacketSource(v.done ? 'avc' : v.value.codec);
    out.addVideoTrack(vsrc);
    let ait = null, a = { done: true }, asrc = null;
    if (this.audio) {
      if (this.audio.copy) { asrc = new mb.EncodedAudioPacketSource(this.audio.codec); ait = this.copyAudio(base, live); }
      else { asrc = new mb.AudioSampleSource({ codec: this.audio.to, bitrate: 192000, transform: { numberOfChannels: 2, sampleRate: 48000 } }); ait = this.decodeAudio(base, live); }
      out.addAudioTrack(asrc);
      a = await ait.next();
    }
    this.kill = () => { this.kill = null; if (out.state !== 'finalized' && out.state !== 'finalizing') out.cancel().catch(() => {}); if (this.worker) { this.worker.terminate(); this.worker = null; } };
    if (!live()) { if (a.value && a.value.drop) a.value.drop(); return; }
    await out.start();
    this.type = null;
    out.getMimeType().then(m => { if (live()) { this.type = m; this.pump(); } }).catch(() => {});
    if (a.done && asrc) asrc.close();
    const bytes0 = this.bytes;
    while (live() && !(v.done && a.done)) {
      if (!v.done && (a.done || v.value.ts <= a.value.ts)) {
        const x = v.value; await vsrc.add(x.packet, x.meta); this.sent = x.ts + this.base;
        v = await vit.next(); if (v.done && live()) vsrc.close();
      } else {
        await a.value.add(asrc); if (v.done) this.sent = a.value.ts + this.base;
        a = await ait.next(); if (a.done && live()) asrc.close();
      }
      // Nur so weit vorauslesen, wie der Browser Platz hat
      const secs = this.sent - this.base, rate = secs > 1 ? (this.bytes - bytes0) / secs : 1e6, lim = Math.max(4, Math.min(25, 7e7 / rate));
      while (live() && this.sent - film.currentTime > lim) await pauseMs(200);
    }
    if (!live()) { if (a.value && a.value.drop) a.value.drop(); return; }
    await out.finalize();
    while (live() && (this.queue.length || this.sb.updating)) await pauseMs(50);
    if (live() && this.ms.readyState === 'open') this.ms.endOfStream();
  }
  async *copyVideo(vs, key, base, live) {
    const cfg = await this.video.getDecoderConfig(), codec = await this.video.getCodec();
    let first = true;
    for (let p = key; p && live(); p = await vs.getNextPacket(p)) {
      if (p.timestamp < base) continue; // Bilder, die noch zum vorigen Abschnitt gehören
      yield { ts: p.timestamp - base, codec, packet: p.clone({ timestamp: p.timestamp - base }), meta: first ? { decoderConfig: cfg } : undefined };
      first = false;
    }
  }
  async *softVideo(vs, key, base, live) {
    const cfg = await this.video.getDecoderConfig(), w = this.worker = new Worker('hevc-worker.js');
    const got = []; let flight = 0, wake = () => {}, done = false, err = null;
    w.onmessage = e => { const m = e.data; if (m.k === 'ack') flight--; else if (m.k === 'v') got.push(m); else if (m.k === 'done') done = true; else if (m.k === 'err') err = Error(m.t); wake(); };
    w.onerror = e => { err = Error(e.message || 'H.265'); wake(); };
    const wait = () => new Promise(r => { wake = r; setTimeout(r, 500); });
    const d = cfg.description;
    w.postMessage({ k: 'init', description: d ? new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)) : null });
    (async () => {
      for (let p = key; p && live(); p = await vs.getNextPacket(p)) {
        if (p.timestamp < base) continue;
        while (live() && (flight > 8 || got.length > 48)) await pauseMs(5);
        if (!live()) return;
        flight++; const data = p.data.slice(); w.postMessage({ k: 'p', ts: p.timestamp - base, data }, [data.buffer]);
      }
      if (live()) w.postMessage({ k: 'end' });
    })().catch(e => { err = e; wake(); });
    let held = null;
    while (live()) {
      if (err) throw err;
      if (!got.length) { if (done) break; await wait(); continue; }
      const m = got.shift();
      if (held) yield this.softPacket(held, m.ts - held.ts); // Dauer steht erst mit dem nächsten Bild fest
      held = m;
    }
    if (held && live()) yield this.softPacket(held, .04);
    w.terminate();
  }
  softPacket(m, dur) { return { ts: m.ts, codec: m.codec, packet: new this.mb.EncodedPacket(m.data, m.key ? 'key' : 'delta', m.ts, Math.max(.001, dur)), meta: m.config ? { decoderConfig: m.config } : undefined }; }
  async *copyAudio(base, live) {
    const s = new this.mb.EncodedPacketSink(this.audio.t), cfg = await this.audio.t.getDecoderConfig();
    let first = true;
    for (let p = await s.getPacket(base) || await s.getFirstPacket(); p && live(); p = await s.getNextPacket(p)) {
      if (p.timestamp < base) continue;
      const q = p.clone({ timestamp: p.timestamp - base }), meta = first ? { decoderConfig: cfg } : undefined; first = false;
      yield { ts: q.timestamp, add: src => src.add(q, meta) };
    }
  }
  async *decodeAudio(base, live) {
    for await (const x of new this.mb.AudioSampleSink(this.audio.t).samples(base)) {
      if (!live()) { x.close(); return; }
      if (x.timestamp < base - .0005) { x.close(); continue; }
      x.setTimestamp(Math.max(0, x.timestamp - base));
      yield { ts: x.timestamp, add: async src => { try { await src.add(x); } finally { x.close(); } }, drop: () => x.close() };
    }
  }
  pump() {
    if (this.over || !this.type || !this.ms || this.ms.readyState === 'closed') return;
    try {
      if (!this.sb) {
        if (!mseOk(this.type)) throw Error('Nicht unterstützt: ' + this.type);
        this.sb = this.ms.addSourceBuffer(this.type); this.sbType = this.type;
        this.sb.addEventListener('updateend', () => { this.nudge(); this.pump(); });
      }
      const sb = this.sb, t = film.currentTime;
      if (sb.updating || !this.queue.length) return;
      if (this.sbType !== this.type) { sb.changeType(this.type); this.sbType = this.type; }
      if (sb.timestampOffset !== this.base) sb.timestampOffset = this.base;
      const b = sb.buffered;
      if (b.length && t - b.start(0) > 20) return sb.remove(0, t - 8);
      try { sb.appendBuffer(this.queue[0]); this.queue.shift(); }
      catch (e) { if (e.name !== 'QuotaExceededError') throw e; if (b.length && t - b.start(0) > 3) sb.remove(0, t - 2); }
    } catch (e) { this.fail(e); }
  }
  nudge() { // Manche Filme beginnen nicht exakt bei 0
    const b = film.buffered, t = film.currentTime;
    if (b.length && t < b.start(0) && b.start(0) - t < 1) film.currentTime = b.start(0) + .001;
  }
  stop() {
    this.over = true; this.gen++; clearInterval(this.timer);
    film.removeEventListener('seeking', this.onSeek); film.removeEventListener('waiting', this.onWait);
    if (this.kill) this.kill(); if (this.worker) this.worker.terminate();
    this.queue = [];
  }
}
