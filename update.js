'use strict';
/* Einstellungen und Updates.
   sw.js hält die installierte Fassung fest. Neue Fassungen kommen nur, wenn hier eine installiert wird:
   automatisch beim Öffnen oder von Hand. Jede Datei wird vorher mit ihrer Prüfsumme verglichen. */
const dlg = $('settings');
document.querySelectorAll('.gear').forEach(b => b.onclick = () => { fillSettings(); dlg.showModal(); });
$('btnClose').onclick = () => dlg.close();
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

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
function paintLinks() {
  if (!dlg.open) return;
  const box = $('links'); box.replaceChildren();
  const row = (a, b, cls) => { const p = document.createElement('div'), x = document.createElement('span'), y = document.createElement('span'); p.className = 'row'; x.textContent = a; y.textContent = b; y.className = 'val ' + (cls || ''); p.append(x, y); box.append(p); };
  $('linkBox').hidden = !S.members.size;
  for (const m of S.members.values()) {
    const L = m.voice, ok = L && L.pc.connectionState === 'connected';
    row(m.name, !ok ? 'Sprachverbindung wird aufgebaut …' : (m.mic ? 'Mikrofon an' : 'Mikrofon aus') + (L.relay ? ', über Server' : ', direkt'), ok ? 'good' : 'bad');
  }
  $('levelNote').textContent = S.mic ? 'Sprich etwas: Der Balken muss ausschlagen.' : 'Schalte im Raum das Mikrofon ein, um es zu prüfen.';
}
function fillSettings() {
  $('setName').value = inRoom() ? S.name : $('name').value;
  $('srvGroup').hidden = inRoom();
  $('ver').textContent = VERSION;
  paintName(); fillMics(); paintLinks();
}

/* ---------- Updates ---------- */
const updMsg = t => { $('updMsg').textContent = t || ''; };
const autoOn = () => store.get('auto') !== 'aus';
$('auto').checked = autoOn();
$('auto').onchange = () => { store.set('auto', $('auto').checked ? 'an' : 'aus'); if ($('auto').checked) autoUpdate(); };
const canPin = 'serviceWorker' in navigator && 'caches' in window && window.crypto && crypto.subtle;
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
