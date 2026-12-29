'use strict';
/* Zwei Live-Quellen:
   - Bildschirm: ein Tab, Fenster oder Bildschirm wird wie eine eigene Datei an jeden Gast übertragen.
   - Stream-Link (.m3u8): Jeder lädt den Stream selbst beim Anbieter, abgeglichen wird nur die Stelle.
   Kopiergeschützte Streams werden erkannt und abgelehnt, DRM ist hier bewusst nicht eingebaut. */

/* ---------- Bildschirm teilen ---------- */
const isPhone = isIOS || /Android/.test(navigator.userAgent);
const canShare = !isPhone && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
async function pickScreen() {
  if (isPhone) return chooseMsg('Vom Handy aus erlaubt das leider kein Browser. Spiegle dein Handy auf einen PC oder Mac und teile dort das Fenster.');
  if (!canShare) return chooseMsg('Dieser Browser kann den Bildschirm nicht teilen. Nimm Chrome oder Edge.');
  let st;
  try {
    st = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 60 }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      // restrictOwnAudio: eure Stimmen aus DateFlix nicht wieder mitsenden
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true },
      systemAudio: 'include', windowAudio: 'window', selfBrowserSurface: 'exclude', surfaceSwitching: 'include'
    });
  } catch (e) {
    if (e.name !== 'NotAllowedError') chooseMsg('Das Teilen hat nicht geklappt. Lade die Seite neu und versuch es noch einmal.');
    else if (/system/i.test(e.message)) chooseMsg('Dein Mac oder PC verbietet dem Browser die Bildschirmaufnahme. Erlaube sie in den Systemeinstellungen beim Datenschutz.');
    return;
  }
  if (!inRoom()) return st.getTracks().forEach(t => t.stop());
  leadSrc({ kind: 'screen' }, st);
}
function openScreen(st) {
  const v = st.getVideoTracks()[0], a = st.getAudioTracks()[0], how = (v.getSettings().displaySurface) || '';
  try { v.contentHint = 'motion'; } catch {}
  capture.stream = st;
  film.muted = true; film.srcObject = st; film.play().catch(() => {}); // eigene Vorschau stumm, der Ton läuft ja schon
  stage.classList.toggle('mirror', how === 'monitor');                 // sonst filmt sich der Bildschirm selbst
  v.onended = () => { if (S.lead && S.src && S.src.kind === 'screen' && capture.stream === st) noSrc(); };
  syncMedia();
  const own = a && 'restrictOwnAudio' in navigator.mediaDevices.getSupportedConstraints();
  if (!a) stageMsg('Du teilst ohne Ton. Mit Ton geht es am besten über einen Tab in Chrome oder Edge, mit dem Schalter für Tab-Audio.', 12000);
  else if (how !== 'browser' && !own) stageMsg('Hören die anderen sich selbst als Echo? Dann teile lieber einen einzelnen Tab.', 10000);
  else if (how === 'monitor') stageMsg('Du teilst deinen ganzen Bildschirm. Die anderen sehen auch Benachrichtigungen.', 10000);
}
film.addEventListener('resize', () => { if (S.lead && S.src && S.src.kind === 'screen') tuneFilm(); });
$('btnStop').onclick = () => { if (S.lead && S.src && S.src.kind === 'screen') noSrc(); };

/* ---------- Stream-Link ---------- */
function streamUrl(u) {
  let x;
  try { x = new URL(String(u).trim()); } catch { return { err: 'Das ist kein vollständiger Link.' }; }
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && x.hostname === location.hostname;
  if (x.protocol === 'http:' && !local) return { err: 'Der Link beginnt mit http://. Browser erlauben hier nur https://. Teile stattdessen den Bildschirm.' };
  if (x.protocol !== 'https:' && !local) return { err: 'Der Link muss mit https:// beginnen.' };
  if (x.username || x.password || x.href.length > 2000) return { err: 'Dieser Link lässt sich nicht verwenden.' };
  if (!/\.m3u8/i.test(x.href)) return { err: /\.m3u(\W|$)/i.test(x.href) ? 'Das ist eine Senderliste. Gebraucht wird der Link eines einzelnen Senders, er enthält .m3u8.' : 'Der Link muss .m3u8 enthalten.' };
  return { url: x.href, host: x.hostname };
}
const EPOCH = 1.7e9; // Uhrzeit im Stream, handlich verkleinert
const kanal = {
  h: null, ready: false, started: false, slow: .9, native: false, leadMode: '', okay: new Set(), fixes: 0, isLive: false, asking: false,
  close() {
    if (this.h) { this.h.destroy(); this.h = null; }
    this.ready = this.started = this.isLive = this.on = this.asking = false; this.leadMode = ''; this.fixes = 0; film.playbackRate = 1;
  },
  lib() {
    return this.api = this.api || new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = 'hls.min.js?v=' + VERSION;
      s.onload = ok; s.onerror = () => { this.api = null; no(); }; document.head.append(s);
    });
  },
  /* Fremde Adressen öffnet das Gerät erst nach einem Tippen: Der Betreiber sieht dabei die IP-Adresse */
  open(src) {
    const u = streamUrl(src.url);
    if (u.err) return this.fail(u.err);
    if (S.lead || this.okay.has(u.host)) { this.okay.add(u.host); return this.load(u.url, src.n); }
    const b = $('streamBox'), el = (t, x) => { const e = document.createElement(t); e.textContent = x; b.append(e); return e; };
    b.hidden = false; b.replaceChildren(); this.asking = true;
    el('h2', nameOf(S.leader) + ' möchte einen Stream zeigen');
    el('p', 'Er kommt von ' + u.host + '. Dein Gerät lädt ihn direkt dort, der Anbieter sieht deine IP-Adresse.');
    const go = el('button', 'Stream öffnen'); go.className = 'primary';
    go.onclick = () => { this.okay.add(u.host); b.hidden = true; this.asking = false; showChooser(false); this.load(u.url, src.n); };
  },
  async load(url, n) {
    const same = () => S.src && S.src.kind === 'hls' && S.src.n === n;
    film.muted = false; setVolume(); this.on = true;
    stageMsg('Stream wird geladen …', 0);
    this.native = isIOS || /^((?!chrome|chromium|android|edg|firefox).)*safari/i.test(navigator.userAgent);
    if (this.native) { film.src = url; return; }
    try { await this.lib(); } catch { return same() && this.fail('Der Player konnte nicht geladen werden.'); }
    if (!same()) return;
    if (!Hls.isSupported()) return this.fail('Dieser Browser kann den Stream nicht abspielen.');
    const h = this.h = new Hls({ lowLatencyMode: false, backBufferLength: 90, capLevelToPlayerSize: isPhone, emeEnabled: false });
    h.on(Hls.Events.LEVEL_LOADED, (_, d) => {
      this.isLive = d.details.live;
      if (d.details.fragments.some(f => f.levelkeys && Object.keys(f.levelkeys).some(k => k !== 'identity'))) this.fail(DRM);
    });
    h.on(Hls.Events.ERROR, (_, d) => {
      if (h !== this.h) return;
      if (d.type === Hls.ErrorTypes.KEY_SYSTEM_ERROR) return this.fail(DRM);
      if (!d.fatal) return;
      if (this.ready && this.fixes++ < 8) {
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR) return h.recoverMediaError();
        stageMsg('Der Stream stockt. Ich versuche es weiter …', 0);
        return setTimeout(() => { if (h === this.h) h.startLoad(); }, 3000);
      }
      const c = d.response && d.response.code;
      this.fail(c === 403 || c === 401 ? 'Der Anbieter verweigert den Zugriff auf diesen Stream.' : c === 404 ? 'Unter diesem Link gibt es keinen Stream mehr.'
        : d.type === Hls.ErrorTypes.NETWORK_ERROR ? 'Der Stream lädt nicht. Entweder ist er offline, oder der Anbieter erlaubt das Abspielen auf fremden Seiten nicht.' : 'Dieses Format kann der Browser nicht abspielen.');
    });
    h.loadSource(url); h.attachMedia(film);
  },
  fail(t) {
    const mine = S.lead; this.close();
    if (mine) { noSrc(); chooseMsg(t); } else { film.removeAttribute('src'); stageMsg('Bei dir klappt es nicht: ' + t, 0); }
  },
  /* Uhrzeit, die der Sender mitschickt: nur damit lassen sich zwei Live-Bilder genau vergleichen */
  clock() {
    if (this.native) { const s = film.getStartDate ? +film.getStartDate() : NaN; return s > 0 ? s / 1000 + film.currentTime - EPOCH : null; }
    const h = this.h, lv = h && h.levels[h.currentLevel >= 0 ? h.currentLevel : Math.max(0, h.loadLevel)], d = lv && lv.details;
    if (!d) return null;
    let f = null; for (const x of d.fragments) if (x.programDateTime && (!f || x.start <= film.currentTime)) f = x;
    return f ? f.programDateTime / 1000 + film.currentTime - f.start - EPOCH : null;
  },
  live() { return this.native ? film.duration === Infinity : this.isLive; },
  mode() { return !this.live() ? 'vod' : this.clock() != null ? 'uhr' : 'lose'; },
  // Ohne Uhrzeit im Stream (oder wenn sie nur einer lesen kann) werden nur Play und Pause abgeglichen
  lose() { const m = this.mode(); return m === 'lose' || !S.lead && this.leadMode !== m; },
  time() { return !this.ready ? 0 : this.lose() ? expected() : this.mode() === 'uhr' ? this.clock() : film.currentTime; },
  duration() { return this.ready && !this.live() ? film.duration || 0 : 0; },
  playing() { return this.ready && !film.paused && !film.ended; },
  buffering() { return this.playing() && film.readyState < 3; },
  rate(r) { film.playbackRate = r; },
  volume() {},
  edge() { const s = film.seekable; return this.h && this.h.liveSyncPosition || (s.length ? Math.max(s.start(0), s.end(s.length - 1) - 12) : 0); },
  apply(playing, t) {
    if (!this.ready) return;
    const s = film.seekable;
    if (!this.lose()) {
      const off = t - this.time();
      if (Math.abs(off) > (this.live() ? 1.5 : .7)) film.currentTime = s.length ? clamp(film.currentTime + off, s.start(0), Math.max(s.start(0), s.end(s.length - 1) - (this.live() ? 3 : .2))) : film.currentTime + off;
    } else if (playing && !this.started && this.live()) film.currentTime = this.edge();
    if (playing) { this.started = true; start(film); } else film.pause();
  },
  /* Beim ersten Play ganz nach vorn ins Live-Bild springen */
  first(t) { return !this.started && this.live() && !this.lose() ? t + this.edge() - film.currentTime : t; }
};
const DRM = 'Dieser Sender ist kopiergeschützt und lässt sich hier nicht abspielen.';
const isHls = () => S.src && S.src.kind === 'hls' && kanal.on;
film.addEventListener('loadedmetadata', () => {
  if (!isHls() || kanal.ready) return;
  kanal.ready = true;
  stageMsg(S.lead ? 'Bereit. Drückt Play, wenn alle da sind.' : '', 6000);
  if (!S.lead && S.known) applyWant();
  paint();
});
film.addEventListener('playing', () => { if (isHls()) { if (!stageMsg.text.startsWith('Warte')) stageMsg(''); kanal.fixes = 0; } });
for (const ev of ['play', 'pause']) film.addEventListener(ev, () => { if (isHls() && kanal.ready && !film.ended) playerEvent(ev === 'play', kanal.time()); });
film.addEventListener('error', () => { if (isHls() && kanal.native && film.getAttribute('src')) kanal.fail('Der Stream lädt nicht. Er ist offline, gesperrt oder kopiergeschützt.'); });
$('liveForm').onsubmit = e => {
  e.preventDefault();
  const u = streamUrl($('liveUrl').value);
  if (u.err) return chooseMsg(u.err);
  $('liveUrl').value = '';
  leadSrc({ kind: 'hls', url: u.url, title: 'Stream von ' + u.host });
};
