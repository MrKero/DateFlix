'use strict';
/* Medienverbindungen und Mikrofon.
   Film: vom Sender einzeln an jeden Zuschauer. Stimme: jeder mit jedem, eine Verbindung je Paar.
   Der Aufbau läuft über die geprüfte Datenverbindung im Raum, nicht über den Vermittlungsserver:
   So klappt er auch, wenn der Server gerade weg ist, und niemand kann sich dazwischenschalten. */

function sendTo(m, x) {
  try {
    if (S.host) { if (m.conn && m.conn.open) m.conn.send({ ...x, from: S.id }); }
    else if (S.conn && S.conn.open) S.conn.send({ ...x, to: m.id });
  } catch {}
}
function newLink(m, kind, offerer, sid) {
  const pc = new RTCPeerConnection(S.ice);
  const L = m[kind] = { m, kind, offerer, sid: sid || randomCode(8), pc, q: [], chain: Promise.resolve(), tries: 0, born: now(), state: 'neu' };
  pc.onicecandidate = e => { if (e.candidate) sig(L, { c: e.candidate.toJSON() }); };
  pc.onconnectionstatechange = () => {
    L.state = pc.connectionState; L.changed = now();
    if (L.state === 'connected') { L.tries = 0; if (kind === 'film' && offerer) tuneFilm(L); route(L); }
    if (L.state === 'failed') retryLink(L);
    paintLinks();
  };
  pc.ontrack = e => kind === 'voice' ? voiceTrack(m, e.track) : filmTrack(L, e);
  return L;
}
const sig = (L, x) => sendTo(L.m, { k: 'sig', kind: L.kind, sid: L.sid, n: L.n, ...x });
const alive = L => L && L.m[L.kind] === L;
function closeLink(m, kind) {
  const L = m[kind];
  if (!L) return;
  m[kind] = null; L.pc.onconnectionstatechange = null; L.pc.close();
  if (S.filmIn === L) S.filmIn = null;
}
async function offer(L, restart) {
  try {
    const o = await L.pc.createOffer(restart ? { iceRestart: true } : {});
    if (L.kind === 'film') o.sdp = hifi(o.sdp);
    await L.pc.setLocalDescription(o);
    sig(L, { sdp: { type: 'offer', sdp: o.sdp } });
  } catch (e) { console.warn('Angebot', e); }
}
function retryLink(L) {
  if (!alive(L) || L.wait) return;
  if (++L.tries > 5) {
    if (!L.told) { L.told = true; say((L.kind === 'voice' ? 'Keine Sprachverbindung' : 'Keine Filmverbindung') + ' zu ' + L.m.name + '. Vermutlich blockiert ein Netz die Direktverbindung. Versucht es über ein anderes WLAN oder mit einem eigenen TURN-Server.'); }
    return;
  }
  L.wait = setTimeout(() => { L.wait = 0; if (!alive(L) || L.pc.connectionState === 'connected') return; if (L.offerer) offer(L, true); else sig(L, { again: true }); }, 600 * L.tries);
}
// Hängt der Aufbau oder bricht er ab, neu versuchen
setInterval(() => {
  for (const m of S.members.values()) for (const L of [m.film, m.voice]) {
    if (!L) continue;
    const st = L.pc.connectionState;
    if (st !== 'connected' && now() - Math.max(L.changed || 0, L.born, L.last || 0) > (st === 'disconnected' ? 4000 : 9000)) { L.last = now(); retryLink(L); }
  }
}, 2000);
async function route(L) { // direkt oder über TURN?
  try {
    const r = await L.pc.getStats();
    r.forEach(x => { if (x.type === 'candidate-pair' && x.state === 'succeeded' && (x.nominated || x.selected)) { const c = r.get(x.localCandidateId), d = r.get(x.remoteCandidateId); L.relay = (c && c.candidateType === 'relay') || (d && d.candidateType === 'relay'); } });
  } catch {}
  paintLinks();
}

function onSig(x) {
  const m = S.members.get(x.from);
  if (!m || !['voice', 'film'].includes(x.kind) || typeof x.sid !== 'string') return;
  let L = m[x.kind];
  if (x.sdp && x.sdp.type === 'offer') {
    if (x.kind === 'voice' && !(m.id < S.id)) return;
    if (x.kind === 'film' && (S.lead || !S.src || S.src.kind !== 'file' || S.leader !== m.id || x.n !== S.src.n)) return;
    if (!L || L.sid !== x.sid) {
      closeLink(m, x.kind);
      L = newLink(m, x.kind, false, x.sid); L.n = x.n;
      if (x.kind === 'film') S.filmIn = L;
    }
  }
  if (!L || L.sid !== x.sid) return;
  L.chain = L.chain.then(async () => {
    if (!alive(L)) return;
    if (x.again) { if (L.offerer) await offer(L, true); return; }
    if (x.c) { if (L.pc.remoteDescription) await L.pc.addIceCandidate(x.c); else L.q.push(x.c); return; }
    if (!x.sdp) return;
    await L.pc.setRemoteDescription(x.sdp);
    for (const c of L.q.splice(0)) await L.pc.addIceCandidate(c).catch(() => {});
    if (x.sdp.type === 'offer') {
      if (L.kind === 'voice') { L.tx = L.pc.getTransceivers()[0]; L.tx.direction = 'sendrecv'; await L.tx.sender.replaceTrack(micTrack()); }
      const a = await L.pc.createAnswer();
      if (L.kind === 'film') a.sdp = filmAnswer(a.sdp);
      await L.pc.setLocalDescription(a);
      sig(L, { sdp: { type: 'answer', sdp: a.sdp } });
    }
  }).catch(e => console.warn('Verbindungsaufbau', L.kind, e));
}

/* Nach jeder Änderung im Raum: fehlende Verbindungen aufbauen */
function syncMedia() {
  for (const m of S.members.values()) {
    if (S.lead && S.src && S.src.kind === 'file' && capture.live() && !m.film) callFilm(m);
    if (!m.voice && S.id < m.id) { // die Stimm-Leitung steht immer, auch solange alle stumm sind
      const L = newLink(m, 'voice', true);
      L.tx = L.pc.addTransceiver('audio', { direction: 'sendrecv' });
      L.tx.sender.replaceTrack(micTrack()).then(() => offer(L));
    }
  }
}
function callFilm(m) {
  const L = newLink(m, 'film', true);
  L.n = S.src.n; L.track = capture.stream.getVideoTracks()[0];
  for (const t of capture.stream.getTracks()) L.pc.addTrack(t, capture.stream);
  try { // H.264 bevorzugen: das kann das iPhone in Hardware
    const caps = RTCRtpSender.getCapabilities('video').codecs;
    const sorted = [...caps.filter(c => /h264/i.test(c.mimeType)), ...caps.filter(c => !/h264/i.test(c.mimeType))];
    L.pc.getTransceivers().filter(t => t.sender.track && t.sender.track.kind === 'video').forEach(t => t.setCodecPreferences(sorted));
  } catch {}
  offer(L);
}
function filmTrack(L, e) {
  if (S.filmIn !== L) return;
  L.stream = L.stream || new MediaStream();
  L.stream.addTrack(e.track);
  if (film.srcObject !== L.stream) film.srcObject = L.stream;
  setVolume();
  start(film);
  if (!S.view.playing) stageMsg('Verbunden. Drückt Play, wenn alle bereit sind.', 0);
}

/* ---------- Ton-Ausgabe ----------
   Safari lässt Ton nur nach einem Tippen zu. Darum werden die Elemente schon beim Betreten freigeschaltet. */
const pool = Array.from({ length: 3 }, () => { const a = document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); document.body.append(a); return a; });
function primeAudio() { for (const el of [...pool, film]) { const p = el.play(); if (p) p.catch(() => {}); } }
function voiceTrack(m, track) {
  if (!m.audio) m.audio = pool.find(a => !a.user) || pool[0];
  m.audio.user = m.id;
  m.audio.srcObject = new MediaStream([track]);
  m.audio.volume = $('voiceVol').value / 100;
  start(m.audio);
}
function cleanup(m) {
  closeLink(m, 'film'); closeLink(m, 'voice');
  if (m.audio) { m.audio.srcObject = null; m.audio.user = ''; blocked.delete(m.audio); m.audio = null; }
}
const blocked = new Set();
function start(el) {
  const p = el.play();
  if (p) p.then(() => { blocked.delete(el); if (!blocked.size) $('unlock').hidden = true; }).catch(e => { if (e.name === 'NotAllowedError') { blocked.add(el); $('unlock').hidden = false; } });
}
document.addEventListener('pointerup', () => { capture.wake(); blocked.forEach(start); });
$('unlock').onclick = () => {
  $('unlock').hidden = true;
  if (S.lead && S.src && S.src.kind === 'file' && film.paused) act(true, film.currentTime);
};
// Safari hält Tonausgaben an, wenn das Mikrofon an- oder ausgeht
const resumeVoices = () => { for (const m of S.members.values()) if (m.audio && m.audio.srcObject) start(m.audio); };

/* ---------- Mikrofon ---------- */
const micTrack = () => S.mic ? S.mic.getAudioTracks()[0] || null : null;
const meter = { ctx: null, an: null, src: null, buf: new Float32Array(1024) };
function meterOn(stream) {
  try {
    meter.ctx = meter.ctx || new (window.AudioContext || window.webkitAudioContext)();
    meter.ctx.resume();
    if (!meter.an) { meter.an = meter.ctx.createAnalyser(); meter.an.fftSize = 1024; }
    if (meter.src) meter.src.disconnect();
    meter.src = stream ? meter.ctx.createMediaStreamSource(stream) : null;
    if (meter.src) meter.src.connect(meter.an);
  } catch {}
}
function micLevel() {
  if (!meter.src || !meter.an) return 0;
  meter.an.getFloatTimeDomainData(meter.buf);
  let s = 0; for (const v of meter.buf) s += v * v;
  return Math.min(1, Math.sqrt(s / meter.buf.length) * 6);
}
async function openMic() {
  const id = store.get('mic'), base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try { return await navigator.mediaDevices.getUserMedia({ audio: id ? { ...base, deviceId: { exact: id } } : base }); }
  catch (e) { if (id && e.name !== 'NotAllowedError') { store.set('mic', null); return navigator.mediaDevices.getUserMedia({ audio: base }); } throw e; }
}
function micError(e) {
  return e && e.name === 'NotAllowedError' ? 'Das Mikrofon ist gesperrt. Erlaube es in den Browser-Einstellungen für diese Seite.'
    : e && e.name === 'NotFoundError' ? 'Kein Mikrofon gefunden.'
    : e && e.name === 'NotReadableError' ? 'Ein anderes Programm benutzt gerade das Mikrofon.' : 'Das Mikrofon lässt sich nicht öffnen.';
}
let micBusy = false;
async function setMic(on) {
  if (micBusy) return;
  micBusy = true;
  try {
    if (S.mic) { S.mic.getTracks().forEach(t => { t.onended = null; t.stop(); }); S.mic = null; }
    if (on) {
      S.mic = await openMic();
      micTrack().onended = () => { setMic(false); say('Das Mikrofon wurde getrennt.'); };
      if (!store.get('kopfh')) { say('Tipp: Mit Kopfhörern hört ihr kein Echo vom Film.'); store.set('kopfh', 1); }
    }
  } catch (e) { S.mic = null; say(micError(e)); stageMsg(micError(e)); }
  micBusy = false;
  meterOn(S.mic);
  for (const m of S.members.values()) if (m.voice && m.voice.tx) m.voice.tx.sender.replaceTrack(micTrack()).catch(() => {});
  resumeVoices();
  paintMic();
  if (S.host) pushRoster(); else { send({ k: 'mic', on: !!S.mic }); paintSeats(); }
}
function paintMic() {
  $('btnMic').setAttribute('aria-pressed', !!S.mic);
  $('micText').textContent = S.mic ? 'Mikrofon ist an' : 'Mikrofon einschalten';
  $('btnMic').title = S.mic ? 'Mikrofon ausschalten' : 'Mikrofon einschalten';
  $('micIcon').setAttribute('href', S.mic ? '#i-mic' : '#i-micoff');
}
$('btnMic').onclick = () => setMic(!S.mic);

/* Wer spricht gerade? */
setInterval(() => {
  if (!inRoom()) return;
  const lv = micLevel(), me = document.querySelector('.chair[data-id="me"]');
  if (me) me.classList.toggle('talk', !!S.mic && lv > .06);
  if ($('settings').open) $('level').style.setProperty('--l', lv.toFixed(2));
  for (const m of S.members.values()) {
    let v = 0;
    try { const r = m.voice && m.voice.pc.getReceivers()[0], s = r && r.getSynchronizationSources && r.getSynchronizationSources()[0]; v = m.mic && s && s.audioLevel || 0; } catch {}
    m.level = v;
    const e = document.querySelector('.chair[data-id="' + CSS.escape(m.id) + '"]');
    if (e) e.classList.toggle('talk', v > .015);
  }
}, 200);
