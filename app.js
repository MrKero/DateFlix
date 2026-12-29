'use strict';
/* DateFlix: bis zu vier Geräte schauen zusammen einen Film.
   Verbindung direkt von Gerät zu Gerät (WebRTC). Ein PeerJS-Server (öffentlich oder eigener) vermittelt nur den Aufbau.
   Der Gastgeber verteilt Nachrichten im Raum. */

const $ = id => document.getElementById(id);
const VERSION = '1.11.0';
const PROTO = 7; // Sprache zwischen den Geräten: muss bei allen gleich sein
const PREFIX = 'dateflix-kerem-';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const QUAL = {
  low: { h: 480, rate: 1200000 },
  mid: { h: 720, rate: 3500000 },
  high: { h: 1080, rate: 8000000 }
};
/* Nur diese Dienste dürfen als Titel-Link vom Gegenüber geöffnet werden */
const SERVICES = /(^|\.)(netflix\.com|disneyplus\.com|primevideo\.com|amazon\.(de|com)|max\.com|hbomax\.com|wowtv\.de|paramountplus\.com|tv\.apple\.com|joyn\.de|rtl\.de|ardmediathek\.de|zdf\.de|arte\.tv|crunchyroll\.com)$/;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const DEVICE = /iPhone/.test(navigator.userAgent) ? 'iPhone' : isIOS ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Windows/.test(navigator.userAgent) ? 'Windows-PC' : /Mac/.test(navigator.userAgent) ? 'Mac' : '';
if (isIOS) document.documentElement.classList.add('ios');

const film = $('film'), stage = $('stage');
const store = {
  get(k, s = localStorage) { try { return s.getItem('zw-' + k); } catch { return null; } },
  set(k, v, s = localStorage) { try { v == null ? s.removeItem('zw-' + k) : s.setItem('zw-' + k, v); } catch {} }
};
const now = () => performance.now();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const S = {
  host: false, code: '', name: '', pw: '', key: null, needPw: false, cap: 2, gate: true,
  me: store.get('me', sessionStorage) || randomCode(16),
  peer: null, id: '', ice: {},
  conn: null,              // nur bei Gästen: Verbindung zum Raum
  members: new Map(),      // alle anderen im Raum, Schlüssel ist die Peer-ID
  lastSeen: 0, rtt: 80, ready: false, mic: null,
  server: null,            // Server aus dem Einladungslink
  src: null,               // {kind:'file'|'yt'|'stream', n, ...}
  lead: false, leader: null, // wer gibt den Film vor
  want: { playing: false, t: 0, at: 0 },
  localAct: -1e9, lastFix: -1e9,
  view: { playing: false, t: 0, dur: 0, at: 0 }, // Anzeige beim Zuschauen einer übertragenen Datei
  filmIn: null, leaving: false
};
store.set('me', S.me, sessionStorage);

function randomCode(n) {
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ABC[b % ABC.length]).join('');
}

/* ---------- Eigener Server ---------- */
function parseServer(o) {
  if (!o || typeof o !== 'object') return null;
  const r = {};
  if (o.url) {
    let u; try { u = new URL(/^https?:\/\//.test(o.url) ? o.url : 'https://' + o.url); } catch { throw Error('Die Serveradresse ist ungültig.'); }
    if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) throw Error('Die Serveradresse muss mit https:// beginnen.');
    r.url = u.origin + u.pathname.replace(/\/*$/, '/');
  }
  if (o.turn) {
    const t = String(o.turn).trim().replace(/^turns?:/, '');
    if (!/^[\w.-]+(:\d{2,5})?$/.test(t)) throw Error('Die TURN-Adresse sieht so aus: film.beispiel.de:3478');
    r.turn = t; r.user = String(o.user || ''); r.pass = String(o.pass || ''); r.relay = !!o.relay;
  }
  return r.url || r.turn ? r : null;
}
function savedServer() { try { return parseServer(JSON.parse(store.get('srv'))); } catch { return null; } }
const activeServer = () => S.server || savedServer();
function iceOf(srv) {
  return [{ urls: 'stun:' + srv.turn }, { urls: ['turn:' + srv.turn + '?transport=udp', 'turn:' + srv.turn + '?transport=tcp'], username: srv.user, credential: srv.pass }];
}
async function peerOptions() {
  const srv = activeServer(), o = {};
  const config = srv && srv.turn ? { iceServers: iceOf(srv), iceTransportPolicy: srv.relay ? 'relay' : 'all' } : { ...peerjs.util.defaultConfig };
  S.ice = config;
  o.config = config;
  if (srv && srv.url) {
    const u = new URL(srv.url);
    o.host = u.hostname; o.secure = u.protocol === 'https:'; o.port = +u.port || (o.secure ? 443 : 80); o.path = u.pathname;
  }
  return o;
}
const b64 = { enc: s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), dec: s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))) };

const srvField = { url: $('srvUrl'), turn: $('srvTurn'), user: $('srvUser'), pass: $('srvPass') };
function readServerForm() { const o = { relay: $('srvRelay').checked }; for (const k in srvField) o[k] = srvField[k].value.trim(); return parseServer(o); }
function fillServerForm() {
  const s = savedServer() || {};
  for (const k in srvField) srvField[k].value = s[k] || '';
  $('srvRelay').checked = !!s.relay;
  $('srvState').textContent = s.url || s.turn ? 'aktiv' : '';
  $('srvGroup').open = !!(s.url || s.turn);
  $('btnSrvOff').hidden = !(s.url || s.turn);
}
const srvMsg = t => { $('srvMsg').textContent = t || ''; };
$('btnSrvSave').onclick = async () => {
  let s; try { s = readServerForm(); } catch (e) { return srvMsg(e.message); }
  if (!s) return srvMsg('Trag eine Vermittlung oder eine TURN-Adresse ein.');
  $('btnSrvSave').disabled = true; srvMsg('Prüfe …');
  const out = [];
  let ok = true;
  if (s.url) {
    try { const r = await fetch(s.url, { signal: AbortSignal.timeout(8000) }); const j = await r.json(); if (!/peer/i.test(j.name || '')) throw 0; out.push('Vermittlung erreichbar.'); }
    catch { ok = false; out.push('Die Vermittlung antwortet nicht.'); }
  }
  if (s.turn) { const t = await testTurn(s); ok = ok && t; out.push(t ? 'TURN funktioniert.' : 'TURN antwortet nicht. Prüf Adresse, Zugangsdaten und Ports.'); }
  if (ok) { store.set('srv', JSON.stringify(s)); fillServerForm(); out.push('Gespeichert.'); } else out.push('Nicht gespeichert.');
  srvMsg(out.join(' ')); $('btnSrvSave').disabled = false;
};
$('btnSrvOff').onclick = () => { store.set('srv', null); fillServerForm(); srvMsg('Es wird wieder der kostenlose PeerJS-Dienst benutzt.'); };
function testTurn(s) {
  return new Promise(done => {
    const pc = new RTCPeerConnection({ iceServers: iceOf(s), iceTransportPolicy: 'relay' });
    const end = v => { clearTimeout(t); pc.close(); done(v); };
    const t = setTimeout(() => end(false), 9000);
    pc.onicecandidate = e => { if (e.candidate && e.candidate.type === 'relay') end(true); };
    pc.createDataChannel('x'); pc.createOffer().then(o => pc.setLocalDescription(o));
  });
}
fillServerForm();

/* ---------- Start ---------- */
$('name').value = store.get('name') || '';
const cleanCode = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
// Steuerzeichen, Schreibrichtungs-Tricks und gestapelte Akzente entfernen
const tidy = s => String(s || '').replace(/[\p{Cc}\p{Cs}\u061C\u200B\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/gu, ' ').replace(/(\p{M}{2})\p{M}+/gu, '$1');
const cleanN = s => tidy(s).replace(/\s+/g, ' ').trim().slice(0, 20);
const startMsg = t => { $('startMsg').textContent = t || ''; };

const chosenCap = () => clamp(+document.querySelector('[name=cap]:checked').value, 2, 4);
document.querySelectorAll('[name=cap]').forEach(r => r.onchange = () => drawSofa(chosenCap()));
drawSofa(2);

const flash = store.get('flash', sessionStorage);
if (flash) { startMsg(flash); store.set('flash', null, sessionStorage); }

// Einladungslink: #ABC234, mit Passwort #ABC234-pw, mit eigenem Server zusätzlich &s=…
const [hashHead, hashSrv] = location.hash.slice(1).split('&s=');
const hashCode = cleanCode(hashHead.split('-')[0]);
let hostInfo = null; try { hostInfo = JSON.parse(store.get('host', sessionStorage)); } catch {}
if (hashCode.length === 6) {
  document.body.classList.add('invited');
  $('code').value = hashCode;
  $('codeLabel').hidden = false; $('codeLabel').textContent = hostInfo && hostInfo.code === hashCode ? 'Dein Raum ist noch offen.' : 'Du bist eingeladen. Gib deinen Namen ein und tritt bei.';
  if (hostInfo && hostInfo.code === hashCode) $('btnJoin').textContent = 'Zurück in deinen Raum';
  S.needPw = /-pw$/.test(hashHead);
  if (S.needPw && !(hostInfo && hostInfo.code === hashCode)) $('pwJoinBox').hidden = false;
  if (hashSrv) try {
    S.server = parseServer(JSON.parse(b64.dec(hashSrv)));
    const s = S.server;
    if (s) { $('viaServer').hidden = false; $('viaServer').textContent = 'Dieser Raum läuft über den Server ' + (s.url ? new URL(s.url).host : s.turn) + '.'; }
  } catch { startMsg('Der Einladungslink ist beschädigt. Lass ihn dir noch einmal schicken.'); }
}
$('btnOwn').onclick = () => { location.href = location.pathname; };
/* Zwei klare Wege: erstellen oder beitreten. Sichtbar ist nur, was dafür nötig ist. */
const joining = () => document.body.classList.contains('invited') || document.querySelector('[name=tab]:checked').value === 'join';
function showTab(v) {
  document.querySelector('[name=tab][value=' + v + ']').checked = true;
  document.body.classList.toggle('join', joining());
}
document.querySelectorAll('[name=tab]').forEach(x => x.onchange = () => { store.set('tab', x.value); showTab(x.value); startMsg(''); });
showTab(hashCode.length === 6 || store.get('tab') === 'join' ? 'join' : 'host');
const create = () => begin({ host: true, code: randomCode(6), cap: chosenCap(), pw: $('pwHost').value, gate: $('gate').checked });
$('btnCreate').onclick = create;
$('startForm').onsubmit = e => {
  e.preventDefault();
  if (!joining()) return create();
  if (!cleanN($('name').value)) { $('name').focus(); return startMsg('Gib zuerst deinen Namen ein.'); }
  const c = cleanCode($('code').value);
  if (c.length !== 6) { $('code').focus(); return startMsg('Der Raumcode hat 6 Zeichen.'); }
  if (hostInfo && hostInfo.code === c) return begin({ host: true, ...hostInfo });
  if (!$('pwJoinBox').hidden && !$('pwJoin').value) { $('pwJoin').focus(); return startMsg('Dieser Raum hat ein Passwort.'); }
  begin({ host: false, code: c, pw: $('pwJoinBox').hidden ? '' : $('pwJoin').value });
};
/* Einfügen versteht den reinen Code und auch den ganzen Einladungslink */
function takeCode(text) {
  text = String(text || '').trim();
  const link = text.match(/#([A-Za-z0-9]{6})(-pw)?(&s=[\w-]+)?/);
  if (link && (link[2] || link[3])) { // Passwort oder eigener Server: wie ein geöffneter Link behandeln
    const n = cleanN($('name').value); if (n) store.set('name', n);
    location.hash = link[0]; location.reload(); return true;
  }
  const c = link ? cleanCode(link[1]) : /^[A-Za-z0-9 \-]{6,9}$/.test(text) && text.replace(/[^A-Za-z0-9]/g, '').length === 6 ? cleanCode(text) : (text.match(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{6}\b/) || [''])[0];
  if (!c) return false;
  $('code').value = c; startMsg(cleanN($('name').value) ? '' : 'Code eingefügt. Jetzt fehlt nur noch dein Name.');
  return true;
}
if (!(navigator.clipboard && navigator.clipboard.readText)) $('btnPaste').hidden = true;
$('btnPaste').onclick = async () => {
  let t; try { t = await navigator.clipboard.readText(); } catch { return startMsg('Einfügen wurde nicht erlaubt. Halte das Feld gedrückt und wähle „Einfügen“.'); }
  if (!takeCode(t)) startMsg('In der Zwischenablage ist kein Raumcode.');
};
$('code').addEventListener('paste', e => { const t = e.clipboardData && e.clipboardData.getData('text'); if (t && takeCode(t)) e.preventDefault(); });
const lockStart = on => { $('btnCreate').disabled = $('btnJoin').disabled = on; };

let run = 0; // zählt Startversuche, damit alte Antworten ins Leere laufen
async function begin(o) {
  if (!window.RTCPeerConnection) return startMsg('Dieser Browser kann keine Direktverbindung aufbauen.');
  if (o.pw && !(window.crypto && crypto.subtle)) return startMsg('Für ein Passwort muss die Seite über https laufen.');
  const name = cleanN($('name').value);
  if (!name) { $('name').focus(); return startMsg('Gib zuerst deinen Namen ein.'); }
  primeAudio();
  if (document.activeElement) document.activeElement.blur();
  const my = ++run;
  if (S.peer) { S.peer.destroy(); S.peer = null; }
  S.name = name; store.set('name', name);
  S.host = o.host; S.code = o.code; S.pw = o.pw || ''; S.cap = clamp(+o.cap || 2, 2, 4); S.leaving = false;
  S.gate = o.gate !== false; S.locked = !!o.locked; S.only = !!o.only; S.waiting = null;
  approved.clear(); for (const x of o.approved || []) approved.add(x);
  lockStart(true); startMsg('Verbinde …');
  S.key = S.pw ? await deriveKey(S.pw, S.code) : null;
  if (my === run) openPeer(0, my);
}

async function openPeer(tries, my = run) {
  const opt = await peerOptions();
  if (my !== run) return;
  const p = S.peer = S.host ? new Peer(PREFIX + S.code, opt) : new Peer(opt);
  let opened = false;
  p.on('open', id => {
    opened = true; S.id = id;
    if (S.host) enterRoom(); else { dialing = -1e9; dial(); }
  });
  p.on('connection', c => S.host ? incoming(c) : c.close());
  p.on('disconnected', () => {
    if (!S.leaving && S.peer === p) setTimeout(() => { if (!p.destroyed && p.disconnected) p.reconnect(); }, 1500);
  });
  p.on('error', err => {
    if (S.peer !== p || S.leaving) return;
    if (err.type === 'unavailable-id') {
      // Nach dem Neuladen gibt der Server den Code erst nach kurzer Zeit wieder frei
      p.destroy();
      if (tries < 12) { startMsg('Raum wird wieder geöffnet …'); setTimeout(() => { if (my === run) openPeer(tries + 1, my); }, 2500); }
      else fail('Der Raumcode ist noch belegt. Mach bitte einen neuen Raum auf.');
    } else if (err.type === 'peer-unavailable') {
      const t = 'Der Raum ist gerade nicht offen. Ich versuche es weiter.';
      if (inRoom() && !S.conn) stageMsg(t, 0); else if (!inRoom()) { startMsg(t); lockStart(false); }
    } else if (!opened) {
      fail(activeServer() && activeServer().url ? 'Der eigene Server ist nicht erreichbar.' : 'Keine Verbindung zum Vermittlungsserver. Prüf dein Internet und versuch es noch einmal.');
    }
  });
  function fail(t) { startMsg(t); p.destroy(); S.peer = null; lockStart(false); }
}
const inRoom = () => document.body.dataset.view === 'room';
const connected = () => S.host ? S.members.size > 0 : !!S.conn;
const nameOf = id => id === S.id ? S.name : (S.members.get(id) || {}).name || 'Gast';

function linkHash() {
  const srv = activeServer();
  return '#' + S.code + (S.pw ? '-pw' : '') + (srv ? '&s=' + b64.enc(JSON.stringify(srv)) : '');
}
function saveHost() { if (S.host) store.set('host', JSON.stringify({ code: S.code, cap: S.cap, pw: S.pw, gate: S.gate, locked: S.locked, only: S.only, approved: [...approved].slice(-20) }), sessionStorage); }
function enterRoom() {
  if (inRoom()) return;
  document.body.dataset.view = 'room';
  $('start').hidden = true; $('room').hidden = false;
  startMsg('');
  history.replaceState(null, '', linkHash());
  saveHost();
  $('bigcode').textContent = S.code;
  $('pwNote').hidden = !S.pw;
  paintSeats();
  showChooser(true);
}
/* Zurück zur Startseite, mit Begründung */
function toStart(msg, path) {
  S.leaving = true;
  store.set('flash', msg, sessionStorage);
  if (S.peer) S.peer.destroy();
  if (path) location.replace(path); else location.reload();
}
$('btnLeave').onclick = () => {
  if (connected() && !confirm(S.host ? 'Raum schließen? Er endet dann für alle.' : 'Raum wirklich verlassen?')) return;
  S.leaving = true;
  send({ k: 'bye' });
  store.set('host', null, sessionStorage);
  setTimeout(() => { S.peer && S.peer.destroy(); location.href = location.pathname; }, 150);
};

/* ---------- Passwort ----------
   Das Passwort verlässt das Gerät nie. Beide Seiten beweisen nur, dass sie es kennen. Der Beweis
   enthält die Fingerabdrücke der verschlüsselten Verbindung: Ein Vermittler, der sich dazwischen-
   schaltet, hätte andere Fingerabdrücke und fiele auf. */
const enc = s => new TextEncoder().encode(s);
async function deriveKey(pw, code) {
  const base = await crypto.subtle.importKey('raw', enc(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: enc('zweisitzer|' + code), iterations: 300000 }, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
}
async function proof(role, a, b, fpGuest, fpHost) {
  const sig = await crypto.subtle.sign('HMAC', S.key, enc([role, S.code, a, b, fpGuest, fpHost].join('|')));
  return Array.from(new Uint8Array(sig), x => x.toString(16).padStart(2, '0')).join('');
}
const fpOf = d => ((d && d.sdp.match(/a=fingerprint:(\S+ [\w:]+)/i)) || [])[1]?.toUpperCase() || '';
const fps = c => ({ mine: fpOf(c.peerConnection && c.peerConnection.localDescription), theirs: fpOf(c.peerConnection && c.peerConnection.remoteDescription) });
const isNonce = n => typeof n === 'string' && /^[A-Z0-9]{16,40}$/.test(n);

/* ---------- Raum (Gastgeber): Gäste hereinlassen ---------- */
let fails = 0, blockedUntil = -1e9;
const banned = new Set(), approved = new Set(), knocks = new Map();
/* Klopfen: Der Gast hat Code und Passwort, aber erst der Gastgeber lässt ihn herein */
function knock(c, d, me, pwOk) {
  return new Promise(done => {
    if (knocks.has(me)) knocks.get(me)(null);
    if (knocks.size >= 4) return done(false);
    const name = cleanN(d.name), dev = String(d.dev || '').slice(0, 20);
    const el = document.createElement('div'), t = document.createElement('p'), b = document.createElement('b'), i = document.createElement('span');
    b.textContent = name + ' möchte rein';
    i.textContent = [dev, pwOk ? 'Passwort richtig' : 'ohne Passwort'].filter(Boolean).join(', ');
    t.append(b, i);
    const btn = (text, cls, v) => { const x = document.createElement('button'); x.textContent = text; x.className = cls; x.onclick = () => end(v); return x; };
    el.append(t, btn('Ablehnen', 'ghost', false), btn('Hereinlassen', 'primary', true));
    $('knocks').append(el);
    if ($('knocks').showPopover) { try { $('knocks').hidePopover(); } catch {} $('knocks').showPopover(); }
    const end = v => { if (!knocks.has(me) || knocks.get(me) !== end) return; knocks.delete(me); el.remove(); if (!knocks.size && $('knocks').hidePopover) try { $('knocks').hidePopover(); } catch {} title(); done(v); };
    knocks.set(me, end); title();
    c.on('close', () => end(null));
    ext.post({ type: 'chat', who: 'DateFlix', t: name + ' möchte rein. Entscheide im Raum-Tab.' });
  });
}
const title = () => { document.title = (knocks.size ? '(' + knocks.size + ') Gast wartet: ' : '') + 'DateFlix'; };
function incoming(c) {
  const n = randomCode(24);
  let busy = false;
  const deny = why => { try { c.send({ k: 'deny', why }); } catch {} setTimeout(() => c.close(), 600); };
  const t = setTimeout(() => { if (!c.member && !c.knocking) c.close(); }, 20000);
  c.on('open', () => now() < blockedUntil ? deny('busy') : c.send({ k: 'ask', pw: !!S.pw, n, v: VERSION, proto: PROTO }));
  c.on('close', () => { clearTimeout(t); if (c.member) removeMember(c.member, 'lost'); });
  c.on('error', () => c.close());
  c.on('data', async d => {
    if (!d || typeof d !== 'object') return;
    if (c.member) return fromGuest(c.member, d);
    if (d.k !== 'auth' || busy) return;
    busy = true;
    if (d.proto !== PROTO) return deny('old');
    if (!cleanN(d.name)) return deny('name');
    const { mine, theirs } = fps(c);
    let mac = '';
    if (S.pw) {
      if (now() < blockedUntil) return deny('busy');
      if (!isNonce(d.n) || d.mac !== await proof('gast', n, d.n, theirs, mine)) {
        if (++fails >= 8) { fails = 0; blockedUntil = now() + 60000; say('Zu viele falsche Passwörter. Der Raum ist für eine Minute gesperrt.'); }
        return setTimeout(() => deny('pw'), 1200);
      }
      mac = await proof('raum', n, d.n, theirs, mine);
    }
    const me = String(d.me).slice(0, 20);
    if (banned.has(me)) return deny('kick');
    if (S.locked && !approved.has(me)) return deny('locked');
    if (S.gate && !approved.has(me)) {
      if (S.members.size >= S.cap - 1) return deny('full');
      c.knocking = true;
      c.send({ k: 'wait', name: S.name });
      const v = await knock(c, d, me, !!S.pw);
      if (v === null) return c.close();
      if (!v) return deny('no');
    }
    if (S.locked && !approved.has(me)) return deny('locked');
    const all = [...S.members.values()];
    const old = all.find(x => x.me === me); // dieselbe Person kommt zurück, sonst wird niemand verdrängt
    if (old) { try { old.conn.send({ k: 'replaced' }); } catch {} removeMember(old, 'swap'); }
    if (S.members.size >= S.cap - 1) return deny('full');
    if (!c.open) return;
    approved.add(me); saveHost();
    const m = c.member = newMember({ id: c.peer, name: freeName(cleanN(d.name)) });
    Object.assign(m, { conn: c, me, lastSeen: now(), rtt: 80 });
    c.send({ k: 'welcome', mac, cap: S.cap, src: S.src, leader: S.lead ? S.id : S.members.has(S.leader) ? S.leader : null, list: rosterList(), only: !!S.only });
    S.members.set(m.id, m);
    pushRoster();
    joined(m);
  });
}
const newMember = o => ({ ready: false, mic: false, film: null, voice: null, audio: null, ...o });
function rosterList() {
  return [{ id: S.id, name: S.name, ready: S.ready, mic: !!S.mic }, ...[...S.members.values()].map(m => ({ id: m.id, name: m.name, ready: m.ready, mic: m.mic }))];
}
function pushRoster(left, how) { send({ k: 'roster', list: rosterList(), left, how, only: !!S.only }); paintSeats(); checkReady(); }
function removeMember(m, how) {
  if (S.members.get(m.id) !== m) return;
  S.members.delete(m.id);
  if (m.conn) { m.conn.member = null; const c = m.conn; setTimeout(() => c.close(), 300); }
  pushRoster(m.id, how);
  gone(m, how);
}
const RELAY = ['chat', 'emoji', 'src', 'cmd', 'sync', 'beat', 'pos', 'note', 'typing'];
/* Niemand kann sich als jemand anderes ausgeben: gleiche Namen bekommen eine Nummer */
function freeName(n, self) {
  const used = [S.name, ...[...S.members.values()].filter(m => m !== self).map(m => m.name)].map(x => x.toLowerCase());
  if (!n || !used.includes(n.toLowerCase())) return n;
  for (let i = 2; ; i++) { const x = n.slice(0, 17) + ' ' + i; if (!used.includes(x.toLowerCase())) return x; }
}
/* So oft darf ein Gast etwas tun: [Anzahl, Sekunden]. Was darüber liegt, verpufft. */
const RATE = { chat: [6, 5], emoji: [14, 2], src: [3, 10], cmd: [10, 4], sync: [10, 4], ready: [6, 5], mic: [6, 5], vol: [30, 3], typing: [8, 5] };
function tooMuch(g, k) {
  const r = RATE[k]; if (!r) return false;
  const l = (g.rate = g.rate || {})[k] = (g.rate[k] || []).filter(t => now() - t < r[1] * 1000);
  if (l.length >= r[0]) return true;
  l.push(now()); return false;
}
/* Bild und Ton kommen über WebRTC vom Vorführenden: Datei oder geteilter Bildschirm */
const sent = () => !!S.src && (S.src.kind === 'file' || S.src.kind === 'screen');
const mayControl = () => S.host || !S.only || S.lead;
function setOnly(on) { S.only = on; saveHost(); if (on && S.src && !S.lead && !sent()) takeLead(); pushRoster(); paintOnly(); say(on ? 'Nur du steuerst jetzt den Film' : 'Alle dürfen den Film steuern'); }
function paintOnly() { document.body.classList.toggle('watch', !mayControl()); $('chooseT').textContent = mayControl() ? 'Was schaut ihr?' : 'Der Admin wählt den Film aus'; }

function fromGuest(g, m) {
  g.lastSeen = now();
  // Flutschutz: niemand braucht mehr als ein paar Nachrichten pro Sekunde
  if (now() - (g.floodAt || -1e9) > 2000) { g.floodAt = now(); g.flood = 0; }
  if (++g.flood > 250) { banned.add(g.me); approved.delete(g.me); return removeMember(g, 'kick'); }
  if (m.k !== 'sig' && JSON.stringify(m).length > 8000) return;
  if (tooMuch(g, m.k)) return;
  switch (m.k) {
    case 'ping': g.conn.send({ k: 'pong', s: m.s }); return;
    case 'pong': g.rtt = g.rtt * .7 + clamp(now() - m.s, 0, 2000) * .3; return;
    case 'bye': return removeMember(g, 'bye');
    case 'ready': g.ready = !!m.on; return pushRoster();
    case 'mic': micHint(g, !!m.on); g.mic = !!m.on; return pushRoster();
    case 'name': { // höchstens alle 30 s, eine Sekunde Spielraum fürs Netz
      const n = freeName(cleanN(m.name), g);
      if (!n || n === g.name || now() - (g.nameAt || -1e9) < 29000) return;
      g.nameAt = now(); say(g.name + ' heißt jetzt ' + n); g.name = n; return pushRoster();
    }
    case 'vol':
    case 'sig': {
      if (m.to === S.id) return m.k === 'vol' ? onVol({ ...m, from: g.id }) : onSig({ ...m, from: g.id });
      const o = S.members.get(m.to);
      if (o && o.conn.open) o.conn.send({ ...m, from: g.id });
      return;
    }
  }
  if (!RELAY.includes(m.k)) return;
  if (S.only && ['cmd', 'sync', 'src'].includes(m.k)) {
    if (g.id !== S.leader) return;
    if (m.k === 'src' && m.src && m.src.kind !== 'none' && !(S.src && m.src.n === S.src.n)) return;
  }
  if (['beat', 'note'].includes(m.k) && g.id !== S.leader) return;
  const x = { ...m, from: g.id, lag: g.rtt / 2 };
  for (const o of S.members.values()) if (o !== g && o.conn.open) o.conn.send(x);
  onMsg(x);
}
const hostId = () => S.host ? S.id : S.conn ? S.conn.peer : '';
function kick(m) {
  if (!S.host || !m.conn) return; // nur der Admin
  if (!confirm(m.name + ' aus dem Raum entfernen?')) return;
  banned.add(m.me); approved.delete(m.me); saveHost();
  if (!S.gate) { S.gate = true; say('Neue Gäste müssen jetzt erst anklopfen.'); } // sonst käme er mit dem Link sofort zurück
  saveHost();
  m.conn.send({ k: 'kick' });
  removeMember(m, 'kick');
}

/* ---------- Gast: Raum betreten ---------- */
let dialing = -1e9;
function dial() {
  if (S.leaving || S.host || S.conn || S.waiting || !S.code || now() - dialing < 9000) return;
  if (!S.peer) return;
  if (S.peer.destroyed) { dialing = now(); return openPeer(0); }
  if (S.peer.disconnected || !S.peer.open) return;
  dialing = now();
  const c = S.peer.connect(PREFIX + S.code, { reliable: true, serialization: 'json' });
  let myN = '', hostN = '';
  const shut = () => { if (S.waiting === c) { S.waiting = null; dialing = now() - 6000; if (!inRoom()) startMsg('Verbindung unterbrochen. Ich versuche es noch einmal …'); } lostHost(c); };
  c.on('close', shut);
  c.on('error', shut);
  c.on('data', async d => {
    if (!d || typeof d !== 'object') return;
    if (S.conn === c) return fromHost(d);
    if (d.k === 'ask') {
      if (d.proto !== PROTO) { c.close(); return stopDial('Ihr habt verschiedene Versionen von DateFlix. Ladet die App beide neu oder sucht in den Einstellungen nach Updates.'); }
      if (d.pw && !S.pw) return askPassword('Dieser Raum hat ein Passwort.');
      if (!d.pw && (S.needPw || S.pw)) { c.close(); return stopDial('Dieser Raum fragt nicht nach dem Passwort. Zur Sicherheit habe ich abgebrochen. Lass dir den Link noch einmal schicken.'); }
      hostN = d.n; myN = randomCode(24);
      const { mine, theirs } = fps(c);
      c.send({ k: 'auth', n: myN, mac: S.pw ? await proof('gast', hostN, myN, mine, theirs) : '', name: S.name, dev: DEVICE, me: S.me, proto: PROTO });
    }
    if (d.k === 'wait') {
      S.waiting = c;
      const t = 'Angeklopft. ' + String(d.name || 'Der Gastgeber').slice(0, 20) + ' muss dich noch hereinlassen.';
      if (inRoom()) stageMsg(t, 0); else { startMsg(t); lockStart(false); }
    }
    if (d.k === 'deny') {
      S.waiting = null;
      c.close();
      if (d.why === 'pw') return askPassword('Das Passwort stimmt nicht.');
      stopDial({ full: 'In diesem Raum sind schon alle Plätze besetzt.', kick: 'Du wurdest aus diesem Raum entfernt.', old: 'Ihr habt verschiedene Versionen von DateFlix. Lade die App neu.', name: 'Ohne Namen kommst du nicht in den Raum.', locked: 'Der Raum ist abgeschlossen. Der Gastgeber muss ihn erst wieder öffnen.', no: 'Der Gastgeber hat dich nicht hereingelassen.', busy: 'Der Raum ist nach zu vielen falschen Passwörtern kurz gesperrt. Versuch es in einer Minute noch einmal.' }[d.why] || 'Der Raum hat abgelehnt.');
    }
    if (d.k === 'welcome') {
      if (S.pw) { const { mine, theirs } = fps(c); if (d.mac !== await proof('raum', hostN, myN, mine, theirs)) { c.close(); return stopDial('Der Raum kennt das Passwort nicht. Die Verbindung könnte manipuliert sein.'); } }
      welcome(c, d);
    }
  });
}
function stopDial(t) {
  if (inRoom()) return toStart(t);
  run++; if (S.peer) S.peer.destroy(); S.peer = null; S.code = '';
  startMsg(t); lockStart(false);
}
function askPassword(t) { stopDial(t); $('pwJoinBox').hidden = false; $('pwJoin').value = ''; $('pwJoin').focus(); }
function welcome(c, d) {
  S.waiting = null; lockStart(true);
  S.conn = c; S.lastSeen = now(); S.cap = clamp(+d.cap || 2, 2, 4);
  enterRoom(); stageMsg('');
  S.only = !!d.only;
  applyRoster(d.list, true);
  say(S.members.size > 1 ? 'Im Raum: ' + [...S.members.values()].map(m => m.name).join(', ') : nameOf(c.peer) + ' ist da');
  if (S.ready) send({ k: 'ready', on: true });
  if (S.mic) send({ k: 'mic', on: true });
  if (d.src && d.leader && d.leader !== S.id) followSrc(d.src, d.leader);
  else if (S.lead && S.src) { send({ k: 'src', src: S.src }); beat(); }   // ich war weg und gebe weiter vor
  else if (!d.src && S.src && !sent()) takeLead();          // Gastgeber hat neu geladen
  else if (d.src) followSrc(d.src, d.leader);
  else if (S.src) noSrc();
  syncMedia();
  showChooser(!S.src);
}
function lostHost(c) {
  if (S.conn !== c) return;
  S.conn = null; dialing = now() - 7000;
  for (const m of S.members.values()) cleanup(m);
  S.members.clear(); for (const id of [...writers.keys()]) setTyping(id, false);
  paintSeats();
  if (S.leaving) return;
  // Rausgeflogen: auch hier anhalten, damit beide an derselben Stelle bleiben
  if (S.src && nowPlaying()) {
    if (S.lead) act(false, curTime());
    else if (sent()) S.view = { ...S.view, t: viewTime(), playing: false, at: now() };
    else { S.want = { playing: false, t: curTime(), at: now() }; adapter().apply(false, S.want.t); }
  }
  brake(null); S.hold = null;
  say('Verbindung zum Raum unterbrochen');
  stageMsg('Verbindung unterbrochen. Ich verbinde neu …', 0);
}
function fromHost(m) {
  S.lastSeen = now();
  switch (m.k) {
    case 'ping': S.conn.send({ k: 'pong', s: m.s }); return;
    case 'pong': S.rtt = S.rtt * .7 + clamp(now() - m.s, 0, 2000) * .3; return;
    case 'roster': if (S.only !== !!m.only) { S.only = !!m.only; say(S.only ? 'Nur der Admin steuert jetzt den Film' : 'Alle dürfen den Film steuern'); } return applyRoster(m.list, false, m.left, m.how);
    case 'vol': return onVol({ ...m, from: m.from || S.conn.peer });
    case 'sig': return onSig({ ...m, from: m.from || S.conn.peer });
    case 'kick': return toStart('Du wurdest aus dem Raum entfernt.', location.pathname);
    case 'replaced': return toStart('Du bist in einem anderen Fenster in diesem Raum.');
    case 'bye': return toStart(nameOf(S.conn.peer) + ' hat den Raum geschlossen.', location.pathname);
  }
  m.lag = (+m.lag || 0) + S.rtt / 2;
  m.from = m.from || S.conn.peer;
  onMsg(m);
}
function applyRoster(list, first, left, how) {
  if (!Array.isArray(list)) return;
  const seen = new Set();
  for (const e of list.slice(0, 4)) {
    if (e.id === S.id || typeof e.id !== 'string') continue;
    seen.add(e.id);
    let m = S.members.get(e.id);
    const fresh = !m;
    if (fresh) S.members.set(e.id, m = newMember({ id: e.id }));
    const name = cleanN(e.name) || 'Gast';
    if (!fresh && name !== m.name) say(m.name + ' heißt jetzt ' + name);
    Object.assign(m, { name });
    micHint(m, !!e.mic);
    Object.assign(m, { ready: !!e.ready, mic: !!e.mic });
    if (fresh && !first) joined(m);
  }
  for (const m of [...S.members.values()]) if (!seen.has(m.id)) { S.members.delete(m.id); gone(m, m.id === left ? how : 'lost'); }
  paintSeats(); checkReady();
}

/* ---------- Für alle: kommen, gehen, Nachrichten ---------- */
function send(m) {
  if (S.host) { const x = { ...m, from: S.id }; for (const g of S.members.values()) if (g.conn.open) try { g.conn.send(x); } catch {} }
  else if (S.conn && S.conn.open) try { S.conn.send(m); } catch {}
}
function joined(m) {
  say(m.name + ' ist da');
  if (S.lead) beat();
  syncMedia();
  showChooser(!S.src || !$('panel').hidden);
}
function micHint(m, on) { if (on && !m.mic && !S.mic && now() - (m.hintAt || -1e9) > 60000 && (m.hintAt = now())) say(m.name + ' spricht mit. Schalte dein Mikrofon ein, um zu antworten.'); }
function gone(m, how) {
  setTyping(m.id, false);
  cleanup(m);
  if (how !== 'swap') say(m.name + ({ bye: ' ist gegangen', kick: ' wurde entfernt' }[how] || ' hat die Verbindung verloren'));
  const was = nowPlaying();
  if (S.leader === m.id && S.src) {
    if (!sent()) { if (S.host) { S.known = true; takeLead(); } }
    else if (how === 'bye' || how === 'kick') noSrc();
    else { S.view = { ...S.view, t: viewTime(), playing: false, at: now() }; stageMsg(m.name + ' überträgt den Film und ist gerade weg. Warte …', 0); }
  }
  if (how === 'lost' && was && S.lead && S.src.kind !== 'screen') { // anhalten, damit niemand etwas verpasst
    act(false, curTime());
    const t = 'Angehalten, weil ' + m.name + ' rausgeflogen ist.';
    stageMsg(t, 0); send({ k: 'note', t });
  }
  showChooser(!S.src || !$('panel').hidden);
}
function takeLead() { S.lead = true; S.leader = S.id; send({ k: 'src', src: S.src }); beat(); }

function paintSeats() {
  const row = $('seats'); row.replaceChildren();
  const icon = on => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', on === 'off' ? '#i-spkoff' : on ? '#i-mic' : '#i-micoff'); s.append(u); return s; };
  const chair = (o, m) => {
    const e = document.createElement(m ? 'button' : 'span'), n = document.createElement('span');
    e.className = 'chair on' + (o.mic ? ' mic' : '') + (m && m.muted ? ' muted' : ''); e.dataset.id = m ? m.id : 'me';
    n.textContent = (o.ready ? '✓ ' : '') + o.name;
    e.append(icon(m && m.muted ? 'off' : o.mic), n);
    e.setAttribute('aria-label', o.name + ', Mikrofon ' + (o.mic ? 'an' : 'aus') + (o.ready ? ', bereit' : '') + (m && m.muted ? ', von dir stummgeschaltet' : ''));
    if ((m ? m.id : S.id) === hostId()) { const c = document.createElement('i'); c.className = 'crown'; c.textContent = '★'; c.title = 'Admin'; e.append(c); }
    if (m) { e.title = 'Stummschalten und mehr'; e.onclick = () => openMenu(m, e); }
    row.append(e);
  };
  chair({ name: S.name, ready: S.ready, mic: !!S.mic });
  for (const m of S.members.values()) chair(m, m);
  for (let i = S.members.size + 1; i < S.cap; i++) { const e = document.createElement('span'), w = !S.host && !S.conn; e.className = 'chair' + (w ? ' wait' : ''); e.textContent = w ? 'Suche …' : S.locked ? 'zu' : 'frei'; row.append(e); }
  document.body.dataset.cap = S.cap;
}
/* Bereit-Haken: nur eine Anzeige, Play geht immer */
let allReady = false;
function checkReady() {
  const all = connected() && S.ready && [...S.members.values()].every(m => m.ready);
  if (all && !allReady) { say('Alle sind bereit'); if (S.src && !nowPlaying()) stageMsg('Alle sind bereit. Film ab!'); }
  allReady = all;
}
function setReady(on) {
  S.ready = on;
  $('btnReady').setAttribute('aria-pressed', on);
  $('btnReady').textContent = on ? '✓ Bereit' : 'Bereit?';
  if (S.host) pushRoster(); else { send({ k: 'ready', on }); paintSeats(); checkReady(); }
}
$('btnReady').onclick = () => setReady(!S.ready);

setInterval(() => {
  if (S.host) {
    for (const g of [...S.members.values()]) { if (now() - g.lastSeen > 9000) removeMember(g, 'lost'); else if (g.conn.open) g.conn.send({ k: 'ping', s: now() }); }
  } else if (S.conn) {
    send({ k: 'ping', s: now() });
    if (now() - S.lastSeen > 9000) { const c = S.conn; lostHost(c); c.close(); }
  } else dial();
  if (S.lead && inRoom()) beat();
  else if (S.src && connected()) sendPos();
}, 2000);

function onMsg(m) {
  switch (m.k) {
    case 'typing': setTyping(m.from, !!m.on); break;
    case 'chat': setTyping(m.from, false); chat(tidy(m.t).slice(0, 500), false, nameOf(m.from), m.from); break;
    case 'emoji': if (EMOJIS.has(m.e)) floaty(m.e); break;
    case 'src': followSrc(m.src, m.from); break;
    case 'cmd': if (S.lead && S.src && S.src.kind === 'file') act(!!m.playing, +m.t || 0); break;
    case 'sync': onSync(m); break;
    case 'note': if (m.from === S.leader) stageMsg(String(m.t || '').slice(0, 120), m.t ? 0 : 1); break;
    case 'pos': {
      const g = S.members.get(m.from);
      if (!S.lead || !g) break;
      const moving = m.playing && !m.buf;
      g.pos = { t: (+m.t || 0) + (moving ? m.lag / 1000 : 0), moving, buf: !!m.buf, fresh: !!m.fresh, at: now() };
      g.bufAt = m.buf ? g.bufAt || now() : 0;
      break;
    }
    case 'beat': if (!S.lead && m.from === S.leader) onBeat(m); break;
  }
}

/* ---------- Filmquelle wählen ---------- */
function showChooser(on) {
  paintOnly();
  $('panel').hidden = !on;
  stage.classList.toggle('pick', on);
  $('invite').hidden = S.members.size >= S.cap - 1 || !S.host && !S.conn;
  $('btnReady').hidden = on || !S.src;
  $('choose').hidden = false;
  $('bar').hidden = on || !S.src || kanal.asking || S.src.kind === 'stream' && !ext.player && S.lead;
  stage.classList.toggle('clock', !!S.src && clockView());
  $('btnChange').hidden = on || !S.src;
  $('btnFilm').hidden = !on || !S.src;
  if (on) stage.classList.remove('idle');
}
const chooseMsg = (t, calm) => { $('chooseMsg').textContent = t || ''; $('chooseMsg').classList.toggle('calm', !!calm); };
document.querySelectorAll('[data-src]').forEach(b => b.onclick = () => {
  chooseMsg('');
  $('ytForm').hidden = b.dataset.src !== 'yt'; $('liveForm').hidden = b.dataset.src !== 'hls';
  if (b.dataset.src === 'screen') pickScreen();
  if (b.dataset.src === 'hls') { chooseMsg('Alle im Raum bekommen diesen Link. Stehen Zugangsdaten darin, gib ihn nicht weiter.', true); $('liveUrl').focus(); }
  if (b.dataset.src === 'file') $('fileIn').click();
  if (b.dataset.src === 'yt') $('ytUrl').focus();
  if (b.dataset.src === 'stream') {
    if (isIOS) return leadSrc({ kind: 'uhr' });
    leadSrc({ kind: 'stream' });
  }
  if (b.dataset.src === 'uhr') leadSrc({ kind: 'uhr' });
});
$('btnFilm').onclick = () => showChooser(false);
$('btnChange').onclick = () => { showChooser(true); stage.scrollIntoView({ block: 'nearest' }); };

function ytId(u) {
  const m = String(u).trim().match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/) || String(u).trim().match(/^([\w-]{11})$/);
  return m && m[1];
}
$('ytForm').onsubmit = e => {
  e.preventDefault();
  const id = ytId($('ytUrl').value);
  if (!id) return chooseMsg('Das sieht nicht nach einem YouTube-Link aus.');
  $('ytUrl').value = '';
  leadSrc({ kind: 'yt', id });
};
if (isIOS) $('fileIn').removeAttribute('accept'); // sonst graut das iPhone MKV-Dateien aus
$('fileIn').onchange = async () => {
  const f = $('fileIn').files[0];
  $('fileIn').value = '';
  if (!f) return;
  chooseMsg('Datei wird geprüft …', true);
  try {
    const p = await prepareFile(f);
    chooseMsg('');
    if (p) leadSrc({ kind: 'file', title: f.name.replace(/\.\w+$/, '') }, p);
  } catch (e) { if (prep.open) prep.close(); chooseMsg(e.message); }
};

function resetPlayers() {
  brake(null); S.hold = null; for (const m of S.members.values()) { m.pos = null; m.bufAt = 0; }
  for (const m of S.members.values()) closeLink(m, 'film');
  S.filmIn = null;
  capture.stop();
  if (film._strom) { film._strom.stop(); film._strom = null; }
  kanal.close(); stage.classList.remove('mirror'); film.muted = false;
  film.pause(); film.srcObject = null; film.removeAttribute('src'); film.load();
  if (film._url) { URL.revokeObjectURL(film._url); film._url = null; }
  if (yt.player) { yt.player.destroy(); yt.player = null; }
  yt.ready = false; $('ytbox').innerHTML = '';
  $('streamBox').hidden = true;
  $('unlock').hidden = true;
  $('rate').textContent = '';
  stageMsg('');
}

function leadSrc(src, file) {
  resetPlayers();
  src.n = randomCode(6);
  S.lead = true; S.leader = S.id; S.src = src;
  S.want = { playing: false, t: 0, at: now() };
  send({ k: 'src', src });
  if (src.kind === 'file') openFile(file);
  if (src.kind === 'screen') openScreen(file);
  if (src.kind === 'hls') kanal.open(src);
  if (src.kind === 'yt') yt.open(src.id);
  if (src.kind === 'stream' || src.kind === 'uhr') openStream();
  
  setReady(false);
  showChooser(false);
  if (src.title) say('Es läuft: ' + src.title);
}

function noSrc(quiet) {
  resetPlayers();
  const mine = S.lead;
  S.src = null; S.lead = false; S.leader = null;
  
  if ((mine || S.host) && !quiet) send({ k: 'src', src: { kind: 'none' } });
  showChooser(true);
}
function followSrc(src, from) {
  if (!src || typeof src !== 'object') return;
  if (!['file', 'yt', 'stream', 'uhr', 'screen', 'hls'].includes(src.kind)) { if (S.src && (from === S.leader || !S.members.has(S.leader)) && !S.lead) noSrc(true); return; }
  const again = !S.lead && S.src && S.src.n === src.n;
  if (again && src.kind !== 'file' && src.kind !== 'screen') { S.src = src; S.leader = from; if (src.kind === 'stream') openStream(); return; }
  resetPlayers();
  S.lead = false; S.leader = from; S.src = src; S.known = false; // Stand des anderen noch unbekannt
  S.want = { playing: false, t: 0, at: now() };
  S.view = { playing: src.kind === 'screen', t: 0, dur: 0, at: now() };
  
  if (sent()) stageMsg('Warte auf das Bild …', 0);
  if (src.kind === 'hls') kanal.open(src);
  if (src.kind === 'yt' && /^[\w-]{11}$/.test(src.id)) yt.open(src.id);
  if (src.kind === 'stream' || src.kind === 'uhr') openStream();
  if (!again) setReady(false);
  showChooser(false);
  if (src.kind === 'screen' && !again) say(nameOf(from) + ' teilt den Bildschirm');
  if (src.title && !again) say(nameOf(from) + ' zeigt: ' + String(src.title).slice(0, 120));
}

/* ---------- Gemeinsame Steuerung ---------- */
function adapter() {
  if (!S.src) return null;
  return S.src.kind === 'yt' ? yt : S.src.kind === 'stream' ? ext : S.src.kind === 'uhr' ? uhr : S.src.kind === 'hls' ? kanal : null;
}
const expected = () => S.want.playing ? S.want.t + (now() - S.want.at) / 1000 : S.want.t;
const viewTime = () => S.view.playing ? Math.min(S.view.t + (now() - S.view.at) / 1000, S.view.dur || 1e9) : S.view.t;

function curTime() {
  if (!S.src) return 0;
  if (sent()) return S.lead ? film.currentTime : viewTime();
  return adapter().time();
}
function duration() {
  if (!S.src) return 0;
  if (S.src.kind === 'screen') return 0;
  if (S.src.kind === 'file') return S.lead ? film.duration : S.view.dur;
  return adapter().duration();
}
function nowPlaying() {
  if (!S.src) return false;
  if (S.src.kind === 'screen') return S.lead ? capture.live() : S.view.playing;
  if (S.src.kind === 'file') return S.lead ? !film.paused : S.view.playing;
  return S.want.playing;
}

/* Eigene Aktion: abspielen/anhalten ab Stelle t */
function act(playing, t, auto) {
  if (!S.src || S.src.kind === 'screen') return; // Live: nichts anzuhalten
  if (!auto && !mayControl()) return stageMsg('Nur der Admin steuert den Film.');
  if (!auto && S.hold) { S.hold = null; send({ k: 'note', t: '' }); }
  if (playing && S.lead && /^(Angehalten|Warte)/.test(stageMsg.text)) { stageMsg(''); send({ k: 'note', t: '' }); }
  if (!playing) brake(null);
  const d = duration();
  if (playing && S.src.kind === 'hls') t = kanal.first(t);
  t = clamp(t || 0, 0, isFinite(d) && d > 0 ? Math.max(0, d - .2) : 1e9);
  S.localAct = now();
  if (S.src.kind === 'file') {
    if (!S.lead) { send({ k: 'cmd', playing, t }); S.view = { ...S.view, playing, t, at: now() }; return paint(); }
    if (Math.abs(film.currentTime - t) > .3) film.currentTime = t;
    if (playing) { capture.wake(); film.play().catch(() => { $('unlock').hidden = false; }); } else film.pause();
    beat(playing, t);
    return paint();
  }
  // Ohne Fernsteuerung drückt jeder selbst auf Play: Die Uhr läuft erst nach einem Countdown los
  const go = S.src.kind === 'uhr' && playing ? t : undefined;
  if (go !== undefined) t -= COUNT;
  S.want = { playing, t, at: now() };
  adapter().apply(playing, t, go);
  send({ k: 'sync', playing, t, go });
  paint();
}
/* Der Player selbst hat etwas getan, z. B. Klick direkt ins Netflix-Fenster */
function playerEvent(playing, t) {
  if (!S.src || sent()) return;
  if (!mayControl()) { if (S.known && (playing !== S.want.playing || Math.abs(t - expected()) > 2.5) && now() - (S.applied || -1e9) > 1200) applyWant(); return; }
  const samePos = Math.abs(t - expected()) < 2.5;
  if (playing === S.want.playing && samePos) return;
  // Direkt nach einem Befehl springt der Player noch
  if (now() - Math.max(S.localAct, S.applied || -1e9) < 1200 && playing === S.want.playing) return;
  S.localAct = now(); S.hold = null;
  S.want = { playing, t, at: now() };
  send({ k: 'sync', playing, t });
  paint();
}
function applyWant() {
  S.applied = now(); S.lastFix = now();
  adapter().apply(S.want.playing, expected());
  paint();
}
function onSync(m) {
  if (!adapter()) return;
  S.known = true; S.hold = null;
  if (!m.playing) brake(null);
  else if (S.lead && /^(Angehalten|Warte)/.test(stageMsg.text)) { stageMsg(''); send({ k: 'note', t: '' }); }
  S.want = { playing: !!m.playing, t: (+m.t || 0) + (m.playing ? (+m.lag || 0) / 1000 : 0), at: now() };
  if (S.src.kind === 'uhr') { S.applied = now(); uhr.apply(S.want.playing, S.want.t, typeof m.go === 'number' ? m.go : undefined); return paint(); }
  applyWant();
}
/* Taktgeber: wer den Film vorgibt, meldet alle 2 s den Stand */
function beat(playing = nowPlaying(), t = curTime()) {
  if (!S.src) return;
  const b = { k: 'beat', playing, t, dur: isFinite(duration()) ? duration() : 0 };
  if (!sent()) {
    if (!adapter().ready) return;
    S.want = { playing, t, at: now() };
    if (S.src.kind === 'stream') b.url = ext.url;
    if (S.src.kind === 'hls') b.mode = kanal.mode();
    b.floor = playing ? floorTime() : null;
    brake(b.floor);
  }
  send(b);
}
function onBeat(m) {
  if (!S.src) return;
  S.known = true;
  const t = (+m.t || 0) + (m.playing ? (+m.lag || 0) / 1000 : 0);
  if (S.src.kind === 'hls') kanal.leadMode = String(m.mode || '');
  if (sent()) {
    if (now() - S.localAct > 600 || !!m.playing === S.view.playing) S.view = { playing: !!m.playing, t, dur: +m.dur || 0, at: now() };
    return paint();
  }
  if (S.src.kind === 'stream' && m.url !== S.src.url) { S.src.url = safeUrl(m.url); openStream(); }
  if (now() - S.localAct < 1500) return;
  const a = adapter(), change = S.want.playing !== !!m.playing;
  S.want = { playing: !!m.playing, t, at: now() }; S.beatDur = +m.dur || 0;
  if (!a.ready) return;
  const off = a.time() - t;
  brake(m.playing && typeof m.floor === 'number' ? m.floor + (+m.lag || 0) / 1000 : null);
  if (change || a.playing() !== S.want.playing && now() - S.lastFix > 4000 || (off > 5 || off < -8) && now() - S.lastFix > 6000) applyWant();
}

/* ---------- Aufeinander warten ----------
   Jeder meldet alle 2 s seine Stelle. Wer den Film vorgibt, bestimmt daraus den Langsamsten:
   - kleiner Abstand: alle, die voraus sind, laufen etwas langsamer, bis es wieder passt
   - großer Abstand oder Ladepause: kurz für alle anhalten, dann von selbst weiter */
const LAG = { on: .8, off: .3, hold: 5 };
let frames = 0, framesAt = 0, slowed = false;
function frozen() { // Zuschauer einer übertragenen Datei: kommt noch Bild an?
  const n = film.getVideoPlaybackQuality ? film.getVideoPlaybackQuality().totalVideoFrames : film.webkitDecodedFrameCount || 0;
  if (n !== frames || !S.view.playing || document.hidden || !S.filmIn || film.paused) { frames = n; framesAt = now(); }
  return now() - framesAt > 2500;
}
setInterval(() => { if (S.src && S.src.kind === 'file' && !S.lead) frozen(); }, 500);
function sendPos() {
  if (S.src.kind === 'screen') return; // ein stehendes Bild ist hier normal
  if (S.src.kind === 'file') return send({ k: 'pos', t: 0, playing: S.view.playing, buf: frozen() });
  const a = adapter();
  if (a.ready && S.src.kind !== 'uhr') send({ k: 'pos', t: a.time(), playing: a.playing(), buf: a.buffering(), fresh: !a.started || now() - (S.applied || -1e9) < 4000 });
}
const posNow = g => g.pos.t + (g.pos.moving ? (now() - g.pos.at) / 1000 : 0);
const reporting = () => [...S.members.values()].filter(g => g.pos && now() - g.pos.at < 6000 && !g.pos.fresh);
function floorTime() {
  const mine = curTime(), all = [mine, ...reporting().map(posNow)], lo = Math.min(...all);
  return Math.max(...all) - lo > LAG.off ? lo : null;
}
function brake(floor) {
  const a = adapter();
  if (!a || !a.ready) { slowed = false; return; }
  const ahead = floor == null ? 0 : a.time() - floor;
  const want = slowed ? ahead > LAG.off : ahead > LAG.on;
  if (want === slowed) return;
  slowed = want; a.rate(want ? a.slow : 1);
  if (want) stageMsg('Läuft kurz langsamer, damit alle aufholen.', 3000);
}
setInterval(() => {
  if (!S.lead || !S.src || S.src.kind === 'screen') return;
  const file = S.src.kind === 'file', a = adapter();
  if (S.hold) {
    const el = now() - S.hold.at, g = S.members.get(S.hold.id), self = S.hold.id === S.id;
    if (!g && !self) { S.hold = null; return; } // gegangen: angehalten lassen
    const ok = self ? !a.buffering() : g.pos && g.pos.at > S.hold.at + 1000 && !g.pos.buf;
    if (el > 20000 || el > (file ? 4000 : 2500) && ok) { S.hold = null; S.lastHold = now(); act(true, curTime(), true); }
    return;
  }
  if (!nowPlaying() || !connected() || now() - (S.lastHold || -1e9) < 20000 || now() - Math.max(S.localAct, S.applied || -1e9) < 4000) return;
  const mine = curTime();
  let late = reporting().find(g => g.bufAt && now() - g.bufAt > 2000 || !file && mine - posNow(g) > LAG.hold);
  if (!late && a && a.ready && a.started) { S.bufAt = a.buffering() ? S.bufAt || now() : 0; if (S.bufAt && now() - S.bufAt > 3000) late = { id: S.id, name: S.name }; }
  if (!late) return;
  const to = file ? mine : Math.min(mine, ...reporting().map(posNow));
  S.hold = { id: late.id, at: now() }; S.bufAt = 0; late.bufAt = 0;
  act(false, to, true);
  const t = 'Warte auf ' + late.name + ' …';
  stageMsg(t, 0); send({ k: 'note', t });
}, 1000);

/* ---------- Datei: abspielen und übertragen ---------- */
function openFile(file) {
  film.muted = false; setVolume();
  if (file instanceof Strom) { film._strom = file; file.attach().catch(e => file.fail(e)); return; }
  film._url = URL.createObjectURL(file);
  film.src = film._url;
  film.muted = false;
  setVolume();
}
film.addEventListener('loadeddata', () => {
  if (!S.lead || !S.src || S.src.kind !== 'file') return;
  if (!film.videoWidth) return badFile();
  capture.start();
  syncMedia();
  paint();
});
film.addEventListener('error', () => { if (S.lead && S.src && S.src.kind === 'file' && film.getAttribute('src')) { if (film._strom) film._strom.fail(film.error); else badFile(); } });
function badFile() {
  noSrc();
  chooseMsg('Dieses Videoformat kann der Browser nicht abspielen. Wandle den Film mit HandBrake in MP4 um (H.264 mit AAC-Ton).');
}
for (const ev of ['play', 'pause', 'seeked']) film.addEventListener(ev, () => { if (S.lead && S.src && S.src.kind === 'file') { beat(); paint(); } });
film.addEventListener('playing', () => {
  if (!S.lead || !S.src || S.src.kind !== 'file') return;
  // Chrome beendet die Spuren am Filmende und legt neue an: dann neu übertragen
  if (!capture.live()) capture.start();
  const track = capture.stream.getVideoTracks()[0];
  for (const m of S.members.values()) if (m.film && m.film.track !== track) closeLink(m, 'film');
  syncMedia();
  // Ton-Prüfung (Chrome/Edge): AC3 und DTS werden oft stumm abgespielt
  if ('webkitAudioDecodedByteCount' in film) setTimeout(() => {
    if (!film.paused && film.currentTime > 2 && film.webkitAudioDecodedByteCount === 0) stageMsg('Kein Ton erkannt. Falls der Film Ton hat, ist er wohl AC3 oder DTS: lade ihn als MKV oder wandle ihn mit HandBrake um.', 12000);
  }, 4000);
});

/* Rahmen passt sich dem Film an, damit keine schwarzen Balken entstehen */
function setShape() {
  const own = S.src && (sent() || S.src.kind === 'hls') && film.videoWidth;
  stage.style.setProperty('--ar', own ? clamp(film.videoWidth / film.videoHeight, .5, 3).toFixed(4) : '1.7778');
}
for (const ev of ['loadedmetadata', 'resize', 'emptied']) film.addEventListener(ev, setShape);
let filled = false;
$('btnFill').onclick = () => { filled = !filled; stage.classList.toggle('fill', filled); $('btnFill').setAttribute('aria-pressed', filled); };

const capture = {
  stream: null, ctx: null, node: null, gain: null, out: null, canvas: null, raf: 0,
  // Safari kann <video> nicht direkt übertragen: Bild über Canvas, Ton über WebAudio
  native: typeof film.captureStream === 'function',
  live() { return !!this.stream && this.stream.getVideoTracks().some(t => t.readyState === 'live'); },
  start() {
    if (this.live()) return;
    if (this.native) { this.stream = film.captureStream(); }
    else {
      const c = this.canvas = this.canvas || document.createElement('canvas');
      const f = Math.min(1, 1280 / film.videoWidth);
      c.width = Math.round(film.videoWidth * f / 2) * 2; c.height = Math.round(film.videoHeight * f / 2) * 2;
      const g = c.getContext('2d', { alpha: false });
      const st = c.captureStream(30);
      const draw = () => {
        if (!this.stream) return;
        g.drawImage(film, 0, 0, c.width, c.height);
        film.requestVideoFrameCallback ? film.requestVideoFrameCallback(draw) : (this.raf = requestAnimationFrame(draw));
      };
      this.stream = st;
      try {
        if (!this.ctx) {
          this.ctx = new (window.AudioContext || window.webkitAudioContext)();
          this.node = this.ctx.createMediaElementSource(film);
          this.gain = this.ctx.createGain();
          this.out = this.ctx.createMediaStreamDestination();
          this.node.connect(this.gain).connect(this.ctx.destination);
          this.node.connect(this.out);
          setVolume();
        }
        st.addTrack(this.out.stream.getAudioTracks()[0].clone());
      } catch (e) { console.warn('Ton', e); }
      draw();
    }
    this.stream.getVideoTracks().forEach(t => { try { t.contentHint = 'motion'; } catch {} });
  },
  wake() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); },
  stop() { if (this.stream) this.stream.getTracks().forEach(t => t.stop()); this.stream = null; cancelAnimationFrame(this.raf); }
};

/* Filmton in Stereo und mit ordentlicher Datenrate statt Telefonqualität */
function hifi(sdp) {
  const pt = (sdp.match(/a=rtpmap:(\d+) opus\/48000/i) || [])[1];
  if (!pt) return sdp;
  const add = 'stereo=1;sprop-stereo=1;maxaveragebitrate=192000;usedtx=0';
  const re = new RegExp('(a=fmtp:' + pt + ' [^\\r\\n]*)', 'g');
  return re.test(sdp) ? sdp.replace(re, '$1;' + add) : sdp.replace(new RegExp('(a=rtpmap:' + pt + ' [^\\r\\n]*)', 'g'), '$1\r\na=fmtp:' + pt + ' ' + add);
}

/* Bild gleich scharf starten statt mit 300 kbit/s hochzutasten (Chrome/Edge) */
const filmAnswer = sdp => hifi(sdp).replace(/(a=fmtp:\d+ (?:[^\r\n]*(?:profile-level-id|profile-id|level-idx)=)[^\r\n]*)/g, '$1;x-google-start-bitrate=2500');

async function tuneFilm(call) {
  if (!call) { for (const m of S.members.values()) if (m.film) tuneFilm(m.film); return; }
  const pc = call.pc;
  if (!pc) return;
  const q = QUAL[$('qual').value];
  for (const s of pc.getSenders()) {
    if (!s.track || s.track.kind !== 'video') continue;
    const p = s.getParameters();
    if (!p.encodings || !p.encodings.length) continue;
    const h = (!capture.native && capture.canvas ? capture.canvas.height : film.videoHeight) || q.h;
    p.encodings[0].maxBitrate = q.rate;
    p.encodings[0].scaleResolutionDownBy = Math.max(1, h / q.h);
    p.degradationPreference = 'maintain-resolution'; // 'balanced' hängt minutenlang bei 180p fest
    try { await s.setParameters(p); } catch (e) { console.warn('Qualität', e); }
  }
}
$('qual').value = store.get('qual') || 'mid';
if (!$('qual').value) $('qual').value = 'mid';
$('qual').onchange = () => { store.set('qual', $('qual').value); lastBytes = 0; tuneFilm(); };

let lastBytes = 0, slow = 0;
setInterval(async () => {
  const pcs = S.lead ? [...S.members.values()].map(m => m.film && m.film.pc).filter(pc => pc && pc.connectionState === 'connected') : [];
  if (!pcs.length) { $('rate').textContent = ''; lastBytes = 0; return; }
  let bytes = 0, h = 0, weak = false;
  for (const pc of pcs) (await pc.getStats()).forEach(r => { if (r.type === 'outbound-rtp') { bytes += r.bytesSent || 0; if (r.kind === 'video') { h = r.frameHeight || h; weak = weak || r.framesPerSecond < 14 && r.qualityLimitationReason !== 'none'; } } });
  const mbit = lastBytes && bytes > lastBytes ? (bytes - lastBytes) * 8 / 3e6 : 0; lastBytes = bytes;
  slow = weak && !film.paused ? slow + 1 : 0;
  if (slow === 4 && $('qual').value !== 'low') stageMsg('Dein Upload ist knapp, das Bild ruckelt bei den anderen. Stell in den Einstellungen die Qualität niedriger.', 10000);
  $('rate').textContent = mbit > .02 && !film.paused ? 'Sendet ' + mbit.toFixed(1).replace('.', ',') + ' Mbit/s' + (h ? ', ' + h + 'p' : '') + (pcs.length > 1 ? ' an ' + pcs.length : '') : '';
}, 3000);

/* ---------- YouTube ---------- */
const yt = {
  player: null, ready: false, api: null, started: false, slow: .75, // YouTube kennt nur feste Stufen
  buffering() { return this.ready && this.player.getPlayerState() === 3; },
  rate(r) { if (this.ready) this.player.setPlaybackRate(r); },
  load() {
    return this.api = this.api || new Promise((ok, no) => {
      window.onYouTubeIframeAPIReady = ok;
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { this.api = null; no(); };
      document.head.append(s);
    });
  },
  async open(id) {
    try { await this.load(); } catch { return stageMsg('YouTube lässt sich nicht laden. Blockiert ein Werbeblocker?', 0); }
    if (!S.src || S.src.id !== id) return;
    if (this.player) this.player.destroy();
    $('ytbox').innerHTML = '<div id="ytp"></div>';
    this.ready = this.started = false;
    this.player = new YT.Player('ytp', {
      host: 'https://www.youtube-nocookie.com', videoId: id, width: '100%', height: '100%',
      playerVars: { controls: 0, playsinline: 1, rel: 0, disablekb: 1, fs: 0, origin: location.origin },
      events: {
        onReady: () => {
          this.ready = true; setVolume();
          if (!S.lead && S.known) applyWant();
          paint();
        },
        onStateChange: e => {
          const P = YT.PlayerState;
          if (e.data === P.PLAYING) { if (S.src.kind === 'yt' && stageMsg.id === 'yt') stageMsg(''); playerEvent(true, S.want.playing ? expected() : this.time()); if (S.want.playing && Math.abs(this.time() - expected()) > (this.started ? 8 : 1.5)) applyWant(); this.started = true; }
          if (e.data === P.PAUSED || e.data === P.ENDED) playerEvent(false, this.time());
        },
        onError: e => stageMsg(e.data === 101 || e.data === 150 ? 'Dieses Video darf nur direkt auf YouTube laufen. Nehmt bitte ein anderes.' : 'YouTube kann das Video nicht abspielen.', 0)
      }
    });
  },
  time() { return this.ready ? this.player.getCurrentTime() || 0 : 0; },
  duration() { return this.ready ? this.player.getDuration() || 0 : 0; },
  playing() { const s = this.ready && this.player.getPlayerState(); return s === 1 || s === 3; },
  apply(playing, t) {
    if (!this.ready) return;
    const st = this.player.getPlayerState();
    if (st === 5 || st === -1) {
      // Noch nie gestartet: seekTo würde sonst von selbst losspielen
      if (!playing) return;
      if (t > 1) this.player.seekTo(t, true);
    } else if (Math.abs(this.time() - t) > .7) this.player.seekTo(t, true);
    if (playing) {
      this.player.playVideo();
      setTimeout(() => { if (S.want.playing && this.ready && !this.playing()) { stageMsg('Tipp einmal auf das Video, damit es startet.', 0); stageMsg.id = 'yt'; } }, 2500);
    } else this.player.pauseVideo();
  },
  volume(v) { if (this.ready) this.player.setVolume(v); }
};

/* ---------- Streamingdienste über die Erweiterung ---------- */
const ext = {
  installed: false, started: true, slow: .9, player: null, at: 0, url: '', title: '', ready: false,
  post(m) { window.postMessage({ zw: 'page', ...m }, location.origin); },
  time() { const p = this.player; return !p && !S.lead ? expected() : p ? p.playing ? p.t + (p.buf ? 0 : (now() - this.at) / 1000 * p.rate) : p.t : 0; },
  duration() { return this.player ? this.player.dur : S.lead ? 0 : S.beatDur || 0; },
  playing() { return !!this.player && this.player.playing; },
  buffering() { return !!this.player && this.player.buf; },
  rate(r) { this.post({ type: 'rate', r }); },
  apply(playing, t) { this.post({ type: 'apply', playing, t }); },
  volume() {}
};
window.addEventListener('message', e => {
  if (e.source !== window || !e.data || e.data.zw !== 'ext') return;
  const m = e.data;
  if (m.type === 'hello') { ext.post({ type: 'emojis', list: quick }); const first = !ext.installed; ext.installed = true; if (first && S.src && S.src.kind === 'stream') openStream(); }
  if (m.type === 'chat') sendChat(m.t);
  if (m.type === 'emoji') react(m.e);
  if (m.type === 'gone') { ext.player = null; ext.ready = false; if (S.src && S.src.kind === 'stream') openStream(); }
  if (m.type === 'status' && S.src && S.src.kind === 'stream') {
    const isNew = !ext.player || ext.url !== safeUrl(m.url);
    ext.player = { playing: !!m.playing, t: +m.t || 0, dur: +m.dur || 0, buf: !!m.buf, rate: +m.rate || 1 };
    ext.at = now(); ext.url = safeUrl(m.url); ext.title = String(m.title || '').slice(0, 120); ext.ready = true;
    if (isNew) {
      openStream(); showChooser(!$('panel').hidden);
      if (S.lead) { S.want = { playing: ext.player.playing, t: ext.player.t, at: now() }; beat(); } else if (S.known) applyWant();
    } else if (m.event) playerEvent(ext.player.playing, ext.player.t);
    paint();
  }
});
ext.post({ type: 'hello' });

function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && SERVICES.test(x.hostname) ? x.origin + x.pathname : ''; } catch { return ''; }
}
/* ---------- Gemeinsame Uhr ----------
   Für alles, was sich nicht fernsteuern lässt: Netflix-App auf Handy oder Fernseher, Blu-ray, Kino.
   Die Uhr zeigt allen dieselbe Stelle, ein Countdown sorgt für den gemeinsamen Start. */
const COUNT = 4;
const uhr = {
  ready: true, started: true, slow: 1, p: false, t: 0, at: 0, go: null,
  raw() { return this.p ? this.t + (now() - this.at) / 1000 : this.t; },
  time() { return this.raw(); }, duration() { return 0; }, playing() { return this.p; }, buffering() { return false; }, rate() {}, volume() {},
  apply(playing, t, go) { this.p = playing; this.t = t; this.at = now(); this.go = go === undefined ? null : go; tick(); }
};
const clockView = () => S.src.kind === 'uhr' || S.src.kind === 'stream' && !S.lead && !ext.player && (isIOS || !ext.installed);
let counted = '';
function tick() {
  if (!S.src || !clockView() || !$('clockT')) return;
  const own = S.src.kind === 'uhr', t = own ? uhr.raw() : expected(), run = nowPlaying(), left = own && run && uhr.go != null ? uhr.go - t : 0;
  if (left > 0) {
    const n = Math.ceil(left);
    $('clockT').textContent = n > 3 ? 'Gleich' : n; $('clockS').textContent = 'Play bei ' + fmt(uhr.go);
    if (counted !== n && n <= 3) { counted = n; if (navigator.vibrate) navigator.vibrate(60); }
  } else if (own && run && uhr.go != null && left > -1.2) { $('clockT').textContent = 'Play!'; $('clockS').textContent = 'Jetzt alle auf Play drücken'; counted = ''; }
  else { $('clockT').textContent = fmt(t); $('clockS').textContent = run ? (own ? 'So weit sollte euer Film sein' : nameOf(S.leader) + ' ist gerade hier') : own && !t ? 'Öffnet den Film und haltet ihn am Anfang an. Dann hier Play drücken.' : 'Pause: haltet den Film hier an'; }
  $('streamBox').classList.toggle('count', left > -1.2 && own && run && uhr.go != null);
}
setInterval(tick, 100);

function openStream() {
  const b = $('streamBox');
  b.hidden = false; b.replaceChildren();
  const add = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; b.append(e); return e; };
  if (clockView()) {
    add('strong').id = 'clockT'; add('p').id = 'clockS';
    if (S.src.kind === 'uhr') {
      const f = add('form', '', 'jump'), i = document.createElement('input'), x = document.createElement('button');
      i.placeholder = 'Stelle, z. B. 34:10'; i.setAttribute('aria-label', 'Zu einer Stelle springen'); i.inputMode = 'numeric'; x.textContent = 'Springen';
      f.append(i, x);
      f.onsubmit = e => { e.preventDefault(); const p = i.value.trim().split(/[:.,]/).map(Number); if (!i.value.trim() || p.some(n => !(n >= 0)) || p.length > 3) return stageMsg('Schreib die Stelle so: 34:10 oder 1:12:30'); i.value = ''; i.blur(); act(nowPlaying(), p.reduce((a, n) => a * 60 + n, 0)); };
    } else add('p', isIOS ? 'Öffne denselben Titel auf dem Fernseher oder einem anderen Gerät und stell ihn auf diese Zeit.' : 'Mit der Erweiterung läuft dein Film von selbst mit. Du findest sie, wenn du „Netflix und Co.“ selbst auswählst.', 'dimw');
    return tick();
  }
  if (!ext.installed) {
    add('h2', 'Einmal die Erweiterung einrichten');
    const ol = add('ol');
    for (const t of ['Datei laden und entpacken', 'In Chrome chrome://extensions öffnen (in Edge edge://extensions)', 'Entwicklermodus einschalten, dann „Entpackte Erweiterung laden“ und den Ordner wählen', 'Diese Seite neu laden']) { const li = document.createElement('li'); li.textContent = t; ol.append(li); }
    const a = add('a', 'Erweiterung laden', 'primary'); a.href = 'dateflix-erweiterung.zip'; a.download = '';
    add('p', 'Das braucht jeder von euch, und jeder braucht ein eigenes Abo.');
    return;
  }
  const other = S.src.url;
  if (!ext.player) {
    add('h2', 'Öffnet alle denselben Titel');
    add('p', 'Startet ihn in einem anderen Tab. Sobald der Film dort läuft, werden Play, Pause und Spulen verbunden. Lass diesen Tab offen.');
  } else {
    add('h2', ext.title || 'Film verbunden');
    add('p', 'Verbunden. Schaut im Film-Tab weiter, Chat und Reaktionen erscheinen auch dort.');
  }
  if (other && other !== ext.url) {
    const a = add('a', 'Titel von ' + nameOf(S.leader) + ' öffnen', 'primary'); a.href = other; a.target = '_blank'; a.rel = 'noopener';
  }
}

/* ---------- Bedienleiste ---------- */
const fmt = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x; };
let dragging = false;
const fill = el => el.style.setProperty('--p', (el.value - el.min) / (el.max - el.min) * 100 + '%');
document.addEventListener('input', e => { if (e.target.type === 'range') fill(e.target); });
const liveNow = () => S.src.kind === 'screen' || S.src.kind === 'hls' && kanal.ready && kanal.live();
function paint() {
  if (!S.src) return;
  const t = curTime(), d = duration() || 0, p = nowPlaying();
  $('btnPlay').querySelector('use').setAttribute('href', p ? '#i-pause' : '#i-play');
  $('btnReady').hidden = p || !$('panel').hidden || kanal.asking;
  $('btnPlay').setAttribute('aria-label', p ? 'Anhalten' : 'Abspielen');
  if (!dragging) { $('seek').value = d ? t / d * 1000 : 0; fill($('seek')); $('time').textContent = liveNow() ? 'Live' : d ? fmt(t) + ' / ' + fmt(d) : fmt(t); }
  $('btnPlay').hidden = S.src.kind === 'screen';
  $('btnBack').hidden = $('btnFwd').hidden = S.src.kind === 'screen' || S.src.kind === 'hls' && kanal.ready && kanal.lose();
  $('btnStop').hidden = !(S.src.kind === 'screen' && S.lead);
  $('seek').hidden = !d;
  if (p && S.src.kind === 'file' && !S.lead && stageMsg.text && stageMsg.text.startsWith('Verbunden.')) stageMsg('');
}
setInterval(paint, 500);
/* Kopfhörer-Tasten, Tastatur und Sperrbildschirm steuern den gemeinsamen Film */
if ('mediaSession' in navigator) {
  const on = (k, f) => { try { navigator.mediaSession.setActionHandler(k, d => { if (S.src) f(d || {}); }); } catch {} };
  on('play', () => act(true, curTime())); on('pause', () => act(false, curTime()));
  on('seekbackward', d => act(nowPlaying(), curTime() - (d.seekOffset || 10))); on('seekforward', d => act(nowPlaying(), curTime() + (d.seekOffset || 10)));
  on('previoustrack', () => act(nowPlaying(), curTime() - 10)); on('nexttrack', () => act(nowPlaying(), curTime() + 10));
  on('seekto', d => act(nowPlaying(), d.seekTime));
  let shown = '';
  setInterval(() => {
    const t = S.src ? S.src.title || 'Gemeinsamer Film' : '';
    try {
      if (t !== shown) { shown = t; navigator.mediaSession.metadata = t ? new MediaMetadata({ title: String(t).slice(0, 120), artist: 'DateFlix', artwork: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] }) : null; }
      navigator.mediaSession.playbackState = !S.src ? 'none' : nowPlaying() ? 'playing' : 'paused';
      const d = duration(); if (S.src && isFinite(d) && d > 0) navigator.mediaSession.setPositionState({ duration: d, position: clamp(curTime(), 0, d), playbackRate: 1 });
    } catch {}
  }, 1000);
}
$('btnPlay').onclick = () => act(!nowPlaying(), curTime());
$('btnBack').onclick = () => act(nowPlaying(), curTime() - 10);
$('btnFwd').onclick = () => act(nowPlaying(), curTime() + 10);
$('seek').oninput = () => { dragging = true; $('time').textContent = fmt($('seek').value / 1000 * duration()) + ' / ' + fmt(duration()); };
$('seek').onchange = () => { dragging = false; act(nowPlaying(), $('seek').value / 1000 * duration()); };
function setVolume() {
  const v = +$('vol').value;
  if (capture.gain) capture.gain.gain.value = v / 100; // im Canvas-Weg darf film.volume nicht mitübertragen werden
  if (!(S.lead && !capture.native && S.src && S.src.kind === 'file')) film.volume = v / 100; else film.volume = 1;
  yt.volume(v);
}
$('vol').oninput = setVolume;

function cinema(on) {
  document.body.classList.toggle('cinema', on);
  $('btnCinema').setAttribute('aria-label', on ? 'Kinomodus beenden' : 'Kinomodus');
  const root = document.documentElement;
  if (on && root.requestFullscreen && !isIOS) root.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen();
  poke();
}
$('btnCinema').onclick = () => cinema(!document.body.classList.contains('cinema'));
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) cinema(false); });
let idleT;
function poke() {
  stage.classList.remove('idle'); document.body.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (S.src && !['stream', 'uhr'].includes(S.src.kind) && nowPlaying() && $('panel').hidden && !dragging) { stage.classList.add('idle'); document.body.classList.add('idle'); }
  }, 3200);
}
['pointermove', 'pointerdown', 'keydown'].forEach(e => document.addEventListener(e, poke, { passive: true }));
setInterval(() => { if (!nowPlaying()) poke(); }, 3000);
film.addEventListener('click', () => { if (!matchMedia('(pointer:coarse)').matches && S.src) act(!nowPlaying(), curTime()); });
document.addEventListener('keydown', e => {
  if (document.body.dataset.view !== 'room' || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|BUTTON|A/.test(e.target.tagName)) return;
  if (e.key === ' ') { e.preventDefault(); $('btnPlay').click(); }
  if (e.key === 'ArrowLeft') $('btnBack').click();
  if (e.key === 'ArrowRight') $('btnFwd').click();
  if (e.key === 'f') $('btnCinema').click();
  if (e.key === 'Escape' && document.body.classList.contains('cinema')) cinema(false);
});

/* ---------- Chat und Reaktionen ---------- */
/* Jede Person bekommt eine eigene Farbe, solange der Raum offen ist */
const tones = new Map();
function toneOf(id) { if (!tones.has(id)) tones.set(id, tones.size % 6 + 1); return 'tone' + tones.get(id); }
function sender(who, id) { const b = document.createElement('b'); b.className = 'who ' + toneOf(id); b.textContent = who; return b; }
let lastFrom = '';
function line(text, cls, who, id) {
  const log = $('log'), p = document.createElement('p');
  // Wie im Gruppenchat: Name nur über der ersten Nachricht hintereinander
  if (who && lastFrom !== id) p.append(sender(who, id));
  else if (who) p.classList.add('next');
  lastFrom = who ? id : '';
  p.append(text); if (cls) p.classList.add(cls);
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.append(p);
  if (stick || cls === 'me') log.scrollTop = log.scrollHeight;
}
// Ändert sich die Größe, bleibt der Chat bei der neuesten Nachricht
let atEnd = true, hh = 0;
$('log').addEventListener('scroll', () => { const l = $('log'); if (l.clientHeight === hh) atEnd = l.scrollHeight - l.scrollTop - l.clientHeight < 60; });
if (window.ResizeObserver) { new ResizeObserver(() => { const l = $('log'); if (l.clientHeight !== hh) { hh = l.clientHeight; if (atEnd) l.scrollTop = l.scrollHeight; } }).observe($('log')); }
function toast(text, who, id) {
  const d = document.createElement('div'); if (who) d.append(sender(who, id)); d.append(text);
  $('toasts').append(d);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => d.remove(), 6000);
}
const say = t => { line(t, 'sys'); toast(t); };
function chat(t, mine, who = S.name, id = S.id) {
  line(t, mine ? 'me' : '', !mine && S.cap > 2 ? who : '', id);
  toast(t, who, id);
  ext.post({ type: 'chat', who, t });
}
/* „… schreibt“: wird beim Tippen gemeldet und verschwindet von selbst, wenn nichts mehr kommt */
const writers = new Map();
let typedAt = -1e9;
function setTyping(id, on) {
  clearTimeout(writers.get(id));
  if (on && S.members.has(id)) writers.set(id, setTimeout(() => setTyping(id, false), 6000)); else writers.delete(id);
  const names = [...writers.keys()].filter(x => S.members.has(x)).map(nameOf), l = $('log'), end = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
  $('typing').hidden = !names.length;
  if (names.length) $('typingT').textContent = names.length === 1 ? names[0] + ' schreibt' : names.length === 2 ? names.join(' und ') + ' schreiben' : names.length + ' Personen schreiben';
  l.classList.toggle('room4typing', !!names.length); if (end) l.scrollTop = l.scrollHeight;
}
function iType(on) {
  if (on ? now() - typedAt < 2500 : typedAt < 0) return;
  typedAt = on ? now() : -1e9; send({ k: 'typing', on });
}
$('chatIn').addEventListener('input', () => iType(!!$('chatIn').value.trim()));
$('chatIn').addEventListener('blur', () => iType(false));
function sendChat(t) {
  t = String(t || '').trim().slice(0, 500);
  if (!t) return;
  if (!connected()) return say('Noch niemand da. Verschick erst die Einladung.');
  typedAt = -1e9; send({ k: 'chat', t }); chat(t, true);
}
// Senden darf die Tastatur nicht schließen
{ const b = $('chatForm').querySelector('button'); b.addEventListener('mousedown', e => e.preventDefault()); b.addEventListener('touchend', e => { e.preventDefault(); $('chatForm').requestSubmit(); }); }
$('chatForm').onsubmit = e => { e.preventDefault(); sendChat($('chatIn').value); $('chatIn').value = ''; };
let msgT;
function stageMsg(t, ms = 5000) {
  stageMsg.text = t || ''; stageMsg.id = '';
  clearTimeout(msgT);
  $('stageMsg').hidden = !t; $('stageMsg').textContent = t || '';
  if (t && ms) msgT = setTimeout(() => stageMsg(''), ms);
}

/* ---------- Einladen, Bildschirm wach halten ---------- */
async function invite() {
  const url = location.origin + location.pathname + linkHash();
  if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title: 'DateFlix', text: 'Film schauen? Komm in meinen Raum:', url }); } catch {} return; }
  try { await navigator.clipboard.writeText(url); say(S.pw ? 'Link kopiert. Das Passwort steht nicht drin, sag es getrennt.' : 'Link kopiert. Schick ihn weiter.'); ticked($('btnShare'), '#i-share'); }
  catch { prompt('Diesen Link verschicken:', url); }
}
$('btnInvite').onclick = $('btnShare').onclick = invite;
/* Kurzer Haken statt Symbol, wenn etwas kopiert wurde */
function ticked(b, icon) { const u = b.querySelector('use'); u.setAttribute('href', '#i-check'); b.classList.add('done'); clearTimeout(b.t); b.t = setTimeout(() => { u.setAttribute('href', icon); b.classList.remove('done'); }, 1800); }
$('btnCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(S.code); ticked($('btnCopy'), '#i-copy'); say(S.pw ? 'Code kopiert. Das Passwort sag bitte getrennt.' : 'Code kopiert.'); }
  catch { prompt('Raumcode:', S.code); }
};

let lock = null;
setInterval(async () => {
  const need = document.visibilityState === 'visible' && nowPlaying() && S.src.kind !== 'stream';
  if (need && !lock && navigator.wakeLock) { try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch {} }
  if (!need && lock) { lock.release(); lock = null; }
}, 3000);
window.addEventListener('beforeunload', e => { if (connected() && S.src && !S.leaving) e.preventDefault(); });
window.addEventListener('pagehide', () => { if (S.peer) S.peer.destroy(); });
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
