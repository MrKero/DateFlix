'use strict';
/* Einstellungen und Updates.
   sw.js hält die installierte Fassung fest. Neue Fassungen kommen nur, wenn hier eine installiert wird:
   automatisch beim Öffnen oder von Hand. Jede Datei wird vorher mit ihrer Prüfsumme verglichen. */
const dlg = $('settings');
document.querySelectorAll('.gear').forEach(b => b.onclick = () => { fillSettings(); dlg.showModal(); });
$('btnClose').onclick = () => slideOut();
dlg.addEventListener('click', e => { if (e.target === dlg) slideOut(); });

/* Nach unten wegziehen, wie bei iOS. Gilt für jedes Blatt. */
function sheet(box, body) {
  let drag = null;
  const out = () => {
    if (!box.open || box.classList.contains('out')) return;
    box.classList.add('out'); box.style.transition = 'transform .24s ease-in'; box.style.transform = 'translateY(105vh)';
    setTimeout(() => { box.close(); box.classList.remove('out'); box.style.transition = box.style.transform = ''; }, 230);
  };
  box.addEventListener('touchstart', e => {
    const p = e.touches[0];
    drag = e.touches.length === 1 ? { need: e.target.closest('input[type=range]') ? 18 : 6, x: p.clientX, y: p.clientY, at: performance.now(), top: !body.contains(e.target) || body.scrollTop <= 0, inBody: body.contains(e.target), on: false, d: 0 } : null;
  }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!drag) { if (!body.contains(e.target)) e.preventDefault(); return; }
    const p = e.touches[0], dy = p.clientY - drag.y, dx = Math.abs(p.clientX - drag.x);
    if (!drag.on && drag.top && dy > drag.need && dy > dx * 1.5) { drag.on = true; drag.y = p.clientY; box.style.transition = 'none'; }
    if (drag.on) { e.preventDefault(); drag.d = Math.max(0, p.clientY - drag.y); box.style.transform = 'translateY(' + drag.d + 'px)'; }
  }, { passive: false });
  const letGo = () => {
    if (drag && drag.on) { const v = drag.d / Math.max(1, performance.now() - drag.at); if (drag.d > 130 || drag.d > 30 && v > .5) out(); else { box.style.transition = 'transform .28s cubic-bezier(.2,1,.4,1)'; box.style.transform = ''; } }
    drag = null;
  };
  box.addEventListener('touchend', letGo); box.addEventListener('touchcancel', letGo);
  return out;
}
const body = dlg.querySelector('.sheetbody');
const slideOut = sheet(dlg, body), slideEmo = sheet($('emo'), $('emoBody'));
$('emo').addEventListener('click', e => { if (e.target === $('emo')) slideEmo(); });

/* ---------- Feste Seite: kein Zoom, kein Verschieben ----------
   Gescrollt wird nur in Listen (Chat, Einstellungen, Emojis). */
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', e => {
  if (e.touches.length > 1) return e.preventDefault();
  if (e.target.type === 'range') return;
  for (let n = e.target; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;
  e.preventDefault();
}, { passive: false });
/* ---------- Tastatur am Handy ----------
   Safari schiebt sonst die ganze Seite hoch. Hier bleibt sie stehen: Im Chat wird nur der Verlauf kürzer,
   bei anderen Feldern rückt die Seite höchstens so weit hoch, wie nötig ist. */
const vv = window.visualViewport, rootStyle = document.documentElement.style;
const touchy = matchMedia('(pointer:coarse)').matches;
const typing = () => { const e = document.activeElement; return e && (e.tagName === 'INPUT' && !/checkbox|radio|range|file/.test(e.type)) ? e : null; };
let kbInfo = '', kbLast = '';
let baseH = 0, baseW = 0, guess = 0, openedAt = -1e9;
// Je nach Feld ist die Tastatur unterschiedlich hoch (Vorschlagsleiste), darum pro Feld merken
const kbKey = el => 'kb' + (innerWidth > baseH ? 'q' : 'h') + (el ? '-' + el.id : '');
function fit() {
  if (!vv) return;
  // innerHeight schrumpft auf manchen iPhones mit, darum zählt die größte bekannte Höhe
  if (Math.abs(innerWidth - baseW) > 2) { baseW = innerWidth; baseH = 0; guess = 0; }
  // Kleiner werden darf sie nur ein wenig (Safari-Leisten). Ein großer Unterschied ist die noch schließende Tastatur.
  const tall = Math.max(innerHeight, vv.height);
  if (!typing() && baseH - tall < 130) baseH = tall;
  baseH = Math.max(baseH, innerHeight, vv.height);
  const el = typing(), real = vv.scale < 1.05 ? baseH - vv.height : 0;
  const opening = now() - openedAt < 450;
  if (el && real > 140 && !opening) { store.set(kbKey(el), Math.round(real)); store.set(kbKey(), Math.round(real)); guess = 0; }
  // Meldet der Browser die Tastatur gar nicht, bleibt es am Handy bei der Schätzung. Sonst läge das Feld wieder dahinter.
  // Während sie aufgeht, zählen Zwischenwerte nicht: sonst zuckt das Feld.
  const kb = el ? real > 140 && !(opening && guess) ? real : guess : 0, chatting = kb > 0 && el === $('chatIn');
  document.body.classList.toggle('kb', kb > 0);
  document.body.classList.toggle('kbchat', chatting);
  const seen = baseH - kb;
  if (kb) { rootStyle.setProperty('--seen', seen + 'px'); rootStyle.setProperty('--kb', kb + 'px'); } else { rootStyle.removeProperty('--seen'); rootStyle.removeProperty('--kb'); }
  if (chatting) rootStyle.setProperty('--app', seen + 'px'); else rootStyle.removeProperty('--app');
  // Übrige Felder: nur so weit anheben, dass die Zeile über der Tastatur steht
  let up = 0;
  if (kb && !chatting && !el.closest('dialog')) { const r = (el.closest('.row,form') || el).getBoundingClientRect(), page = el.closest('main'), y = page ? new DOMMatrix(getComputedStyle(page).transform).m42 : 0; up = Math.max(0, r.bottom - y + 14 - seen); }
  rootStyle.setProperty('--up', -up + 'px');
  // Schiebt Safari trotzdem, wieder zurück an den Anfang
  if ((kb || !el) && (scrollY || vv.offsetTop > 1)) scrollTo(0, 0);
  kbInfo = [baseH, innerHeight, Math.round(vv.height), Math.round(vv.offsetTop), Math.round(real), guess].join(' / ');
  if (el) kbLast = kbInfo;
  rootStyle.setProperty('--off', (kb && vv.offsetTop > 1 ? vv.offsetTop : 0) + 'px');
  if (el && el.closest('.sheetbody')) { const b = el.closest('.sheetbody'), r = el.getBoundingClientRect(), q = b.getBoundingClientRect(); if (r.bottom > q.bottom - 12) b.scrollTop += r.bottom - q.bottom + 24; }
}
if (vv) {
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
  addEventListener('orientationchange', () => setTimeout(fit, 300));
  /* Beim Antippen erst Platz machen, dann das Feld selbst aktivieren. So sieht Safari es schon an der
     richtigen Stelle und verschiebt die Seite nicht. */
  if (touchy && isIOS) {
    let tap = null;
    document.addEventListener('touchstart', e => { const p = e.touches[0]; tap = e.touches.length === 1 ? { x: p.clientX, y: p.clientY, at: now() } : null; }, { passive: true, capture: true });
    document.addEventListener('touchend', e => {
      const el = e.target, p = e.changedTouches[0];
      if (!tap || el.tagName !== 'INPUT' || /checkbox|radio|range|file/.test(el.type) || el === document.activeElement || el.disabled) return;
      if (now() - tap.at > 350 || Math.hypot(p.clientX - tap.x, p.clientY - tap.y) > 8) return;
      e.preventDefault();
      el.style.opacity = '0';
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(el.value.length, el.value.length); } catch {}
    }, { passive: false });
  }
  document.addEventListener('focusin', e => {
    const el = typing(); if (!el) return fit();
    if (touchy && isIOS) {
      // Unsichtbare Felder holt Safari nicht selbst ins Bild: genau das würde den Sprung auslösen
      el.style.opacity = '0'; setTimeout(() => { el.style.opacity = ''; }, 90);
      // Platz schon machen, bevor die Tastatur da ist
const open = baseH - vv.height;
      openedAt = now(); setTimeout(fit, 470);
      guess = +store.get(kbKey(el)) || (open > 140 ? open : +store.get(kbKey())) || Math.round(baseH * .4);
      if (!/iPhone/.test(navigator.userAgent)) { clearTimeout(fit.t); fit.t = setTimeout(() => { guess = 0; fit(); }, 1200); }
    }
    fit();
  });
  document.addEventListener('focusout', () => setTimeout(() => { if (!typing()) guess = 0; fit(); }, 30));
  // Antippen des Films oder Verlaufs schließt die Tastatur
  for (const x of ['stage', 'log']) $(x).addEventListener('click', e => { if (document.activeElement === $('chatIn') && !e.target.closest('input')) $('chatIn').blur(); });
  fit();
}

/* Raum abschließen (nur Admin) */
$('only').onchange = () => setOnly($('only').checked);
$('lock').onchange = () => { S.locked = $('lock').checked; saveHost(); paintSeats(); };

/* ---------- Name ---------- */
const NAME_WAIT = 30000;
let nameAt = +store.get('nameAt', sessionStorage) || 0;
const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 20);
function paintName() {
  const left = inRoom() ? Math.ceil((nameAt + NAME_WAIT - Date.now()) / 1000) : 0;
  const n = cleanName($('setName').value);
  $('btnName').disabled = left > 0 || !n || n === (inRoom() ? S.name : cleanName($('name').value));
  $('btnName').textContent = left > 0 ? 'in ' + left + ' s' : 'Ändern';
}
$('setName').oninput = paintName;
setInterval(() => { if (dlg.open) { paintName(); paintLinks(); } }, 500);
$('nameForm').onsubmit = e => {
  e.preventDefault(); paintName();
  if ($('btnName').disabled) return;
  const n = cleanName($('setName').value), old = S.name;
  store.set('name', n); $('name').value = n;
  if (inRoom()) {
    nameAt = Date.now(); store.set('nameAt', nameAt, sessionStorage);
    S.name = n; say(old + ' heißt jetzt ' + n);
    if (S.host) pushRoster(); else { send({ k: 'name', name: n }); paintSeats(); }
  }
  paintName();
};

/* ---------- Mikrofon-Auswahl und Verbindungen ---------- */
async function fillMics() {
  const sel = $('micSel'); let list = [];
  try { list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId); } catch {}
  sel.replaceChildren(new Option('Standard', ''));
  for (const d of list) if (!['default', 'communications'].includes(d.deviceId)) sel.append(new Option(d.label || 'Mikrofon ' + sel.length, d.deviceId));
  sel.value = store.get('mic') || ''; if (sel.selectedIndex < 0) sel.value = '';
}
$('micSel').onchange = async () => { store.set('mic', $('micSel').value || null); if (S.mic) { await setMic(true); fillMics(); } };
const people = new Map();
function paintLinks() {
  if (!dlg.open) return;
  $('linkBox').hidden = !S.members.size;
  for (const [id, p] of people) if (!S.members.has(id)) { p.el.remove(); people.delete(id); }
  for (const m of S.members.values()) {
    let p = people.get(m.id);
    if (!p) {
      const el = document.createElement('div'), top = document.createElement('div'), n = document.createElement('b'), st = document.createElement('span'), r = document.createElement('input'), v = document.createElement('span');
      el.className = 'row person'; top.className = 'ptop'; st.className = 'val';
      Object.assign(r, { type: 'range', min: 0, max: 200, value: m.vol == null ? 100 : m.vol }); v.className = 'pct';
      r.oninput = () => { const x = S.members.get(m.id), val = Math.abs(r.value - 100) < 6 ? 100 : +r.value; if (x) setVol(x, val); v.textContent = val + ' %'; };
      top.append(n, st);
      const low = document.createElement('div'); low.className = 'plow'; low.append(r, v);
      const q = document.createElement('button'); q.type = 'button'; q.className = 'mini'; q.onclick = () => { const x = S.members.get(m.id); if (x) setMuted(x, !x.muted); }; low.append(q);
      if (S.host) { const k = document.createElement('button'); k.type = 'button'; k.className = 'mini danger'; k.textContent = 'Entfernen'; k.onclick = () => { const x = S.members.get(m.id); if (x) kick(x); }; low.append(k); }
      el.append(top, low); $('links').append(el);
      people.set(m.id, p = { el, n, st, r, v, q }); v.textContent = r.value + ' %'; fill(r);
    }
    const L = m.voice, ok = L && L.pc.connectionState === 'connected';
    p.n.textContent = m.name + (m.id === hostId() ? ' (Admin)' : ''); p.r.setAttribute('aria-label', 'Lautstärke von ' + m.name);
    p.st.textContent = !ok ? 'Verbindung wird aufgebaut …' : (m.mic ? 'Mikrofon an' : 'Mikrofon aus') + (L.relay ? ', über Server' : ', direkt');
    p.q.textContent = m.muted ? 'Anhören' : 'Stumm'; p.q.setAttribute('aria-pressed', !!m.muted);
    p.st.className = 'val ' + (ok ? 'good' : 'bad');
  }
  $('levelNote').textContent = S.mic ? 'Sprich etwas: Der Balken muss ausschlagen.' : 'Schalte im Raum das Mikrofon ein, um es zu prüfen.';
}
function openPeople() { fillSettings(); if (!dlg.open) dlg.showModal(); paintLinks(); $('linkBox').scrollIntoView({ block: 'start' }); }
$('gain').value = store.get('gain') || 100;
const paintGain = () => { fill($('gain')); $('gainPct').textContent = $('gain').value + ' %'; };
$('gain').oninput = () => { if (Math.abs($('gain').value - 100) < 6) $('gain').value = 100; store.set('gain', $('gain').value); paintGain(); for (const m of S.members.values()) applyMic(m); };
paintGain();
$('kh').checked = store.get('kh') === 'an';
$('kh').onchange = () => { store.set('kh', $('kh').checked ? 'an' : 'aus'); if (S.mic) setMic(true); };
function fillSettings() {
  $('setName').value = inRoom() ? S.name : $('name').value;
  $('srvGroup').hidden = inRoom();
  $('roomGroup').hidden = !(inRoom() && S.host); $('lock').checked = !!S.locked; $('only').checked = !!S.only;
  $('ver').textContent = VERSION;
  paintName(); fillMics(); paintLinks();
}

/* ---------- Updates ---------- */
const updMsg = t => { $('updMsg').textContent = t || ''; };
const autoOn = () => store.get('auto') !== 'aus';
$('auto').checked = autoOn();
$('auto').onchange = () => { store.set('auto', $('auto').checked ? 'an' : 'aus'); if ($('auto').checked) autoUpdate(); };
const canPin = 'serviceWorker' in navigator && 'caches' in window && window.crypto && crypto.subtle;
// Fünfmal auf „Version“ tippen: Messwerte zur Tastatur, falls dort noch etwas nicht stimmt
{ let c = 0, t = 0; $('verRow').onclick = () => { clearTimeout(t); t = setTimeout(() => { c = 0; }, 1500); if (++c >= 5) { c = 0; updMsg('Tastatur: ' + (kbLast || kbInfo) + (matchMedia('(display-mode: standalone)').matches ? ', Homescreen' : ', Browser')); } }; }
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function latest() {
  const r = await fetch('version.json?upd=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw Error();
  const v = await r.json();
  if (!/^\d+\.\d+(\.\d+)?$/.test(v.version) || !v.files) throw Error();
  return v;
}
const pinned = async () => { const r = await (await caches.open('df-meta')).match('active'); return r ? r.text() : ''; };
async function install(v) {
  const cname = 'df-' + v.version, c = await caches.open(cname);
  try {
    await Promise.all(Object.entries(v.files).map(async ([f, sum]) => {
      const r = await fetch(f + '?upd=' + v.version + '-' + Date.now(), { cache: 'no-store' });
      const buf = r.ok ? await r.arrayBuffer() : new ArrayBuffer(0);
      const hex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), x => x.toString(16).padStart(2, '0')).join('');
      if (hex !== sum) throw Error(f);
      await c.put(new URL(f, location.href.split('#')[0]).href, new Response(buf, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } }));
    }));
  } catch (e) { if (cname !== 'df-' + await pinned()) await caches.delete(cname); throw e; }
  await (await caches.open('df-meta')).put('active', new Response(cname));
  for (const k of await caches.keys()) if (k.startsWith('df-') && k !== cname && k !== 'df-meta') await caches.delete(k);
}
let touched = false;
addEventListener('keydown', () => { touched = true; }, { once: true });
async function autoUpdate() {
  if (!canPin) return;
  try {
    await navigator.serviceWorker.register('sw.js');
    const v = await latest(), has = await pinned();
    if (v.version === VERSION) { if (has !== 'df-' + VERSION) await install(v); return; } // laufende Fassung festhalten
    if (!autoOn() || !newer(v.version, VERSION) || store.get('upd', sessionStorage) === v.version) return;
    await install(v);
    store.set('upd', v.version, sessionStorage);
    if (!inRoom() && !run && !touched) { store.set('flash', 'Aktualisiert auf Version ' + v.version + '.', sessionStorage); location.reload(); }
  } catch {}
}
let found = null;
$('btnUpd').onclick = async () => {
  if (found) {
    if (inRoom() && !confirm('Die App lädt dabei neu und du verlässt kurz den Raum. Jetzt aktualisieren?')) return;
    $('btnUpd').disabled = true; updMsg('Lade Version ' + found.version + ' …');
    try { if (canPin) await install(found); store.set('upd', found.version, sessionStorage); S.leaving = true; location.reload(); }
    catch (e) { $('btnUpd').disabled = false; updMsg('Das Update ist noch nicht vollständig (' + (e.message || 'Netzfehler') + '). Versuch es in ein paar Minuten noch einmal.'); }
    return;
  }
  $('btnUpd').disabled = true; updMsg('Suche …');
  try {
    const v = await latest();
    if (newer(v.version, VERSION)) { found = v; $('btnUpd').textContent = 'Jetzt installieren'; updMsg('Version ' + v.version + ' ist da.' + (v.neu ? ' ' + v.neu : '')); }
    else updMsg('Du hast die neueste Version.');
  } catch { updMsg('Ich kann gerade nicht nach Updates suchen. Prüf dein Internet.'); }
  $('btnUpd').disabled = false;
};
autoUpdate();
