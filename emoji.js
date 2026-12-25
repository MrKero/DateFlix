'use strict';
/* Reaktionen: Schnellauswahl mit sechs Plätzen und ein Menü, aus dem man sie per Ziehen belegt */
const EMO = {
  Gesichter: '😂 🤣 😅 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤪 😎 🤩 🥳 😏 😒 🙄 😬 😴 🥱 😳 🥺 😢 😭 😤 😠 😡 🤬 🤯 😱 😨 😰 🤔 🤨 🤫 🤭 🫣 🫠 😐 😶 🤐 🤢 🤮 🥶 🥵 😵 🤠 🤓 🧐 😈 💀 👻 🤡 💩 👽 🤖',
  Gesten: '👏 👍 👎 👌 ✌️ 🤞 🤟 🤘 👋 🙌 🙏 💪 🫶 🤝 👀 🧠 🙈 🙉 🙊 🤷 🤦 💃 🕺 🫂',
  Herzen: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💕 💖 💘 💔 ❤️‍🔥 💋 🌹',
  Film: '🎬 🍿 🎥 📺 🎞️ 🎭 🎵 🎤 🏆 🔥 💥 ✨ ⭐ 💯 🎉 🎊 💣 🔪 🩸 🧟 🧛 🦸 🕵️ 👑 🚀 🛸 🚗 💸 🚨 ⏰',
  Essen: '🍕 🍔 🍟 🌮 🍫 🍩 🍪 🍦 🍓 🍉 🥤 🍷 🍺 🍹 ☕ 🍵 🥂 🧊',
  Tiere: '🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐸 🐵 🦁 🐷 🐔 🦄 🐝 🦋 🐢 🐙 🦈 🦖 🐍'
};
for (const k in EMO) EMO[k] = EMO[k].split(' ');
const EMOJIS = new Set(Object.values(EMO).flat()); // nur diese nimmt die App von anderen an
const QUICK0 = ['😂', '😍', '😱', '😭', '👏', '❤️'];
let quick = QUICK0.slice();
try { const q = JSON.parse(store.get('emo')); if (Array.isArray(q) && q.length === 6 && q.every(e => EMOJIS.has(e))) quick = q; } catch {}

const emo = $('emo');
let picked = -1; // angetippter Platz, der als Nächstes belegt wird
function saveQuick() { store.set('emo', JSON.stringify(quick)); paintQuick(); paintSlots(); ext.post({ type: 'emojis', list: quick }); }
function paintQuick() {
  const row = $('emojis'); row.replaceChildren();
  for (const e of quick) { const b = document.createElement('button'); b.textContent = e; b.onclick = () => react(e); row.append(b); }
  const m = document.createElement('button'), s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-emo'); s.append(u); m.append(s); m.id = 'btnEmo'; m.setAttribute('aria-label', 'Alle Emojis'); m.onclick = openEmo; row.append(m);
}
function paintSlots() {
  const box = $('emoSlots'); box.replaceChildren();
  quick.forEach((e, i) => {
    const b = document.createElement('button'); b.textContent = e; b.dataset.slot = i; b.dataset.e = e;
    b.setAttribute('aria-label', 'Platz ' + (i + 1) + ', ' + e); b.setAttribute('aria-pressed', picked === i); box.append(b);
  });
  $('emoHint').textContent = picked < 0 ? matchMedia('(pointer:coarse)').matches ? 'Emoji kurz halten und auf einen Platz ziehen.' : 'Zieh ein Emoji auf einen Platz.' : 'Tippe jetzt unten auf das neue Emoji.';
}
function openEmo() {
  picked = -1; paintSlots();
  if (!$('emoGrid').childElementCount) for (const [name, list] of Object.entries(EMO)) {
    const h = document.createElement('p'), g = document.createElement('div'); h.className = 'cap'; h.textContent = name; g.className = 'egrid';
    for (const e of list) { const b = document.createElement('button'); b.textContent = e; b.dataset.e = e; g.append(b); }
    $('emoGrid').append(h, g);
  }
  $('emoBody').scrollTop = 0; emo.showModal();
}
function place(e, i, from) {
  const old = quick[i], had = from == null ? quick.indexOf(e) : from;
  if (had >= 0 && had !== i) quick[had] = old; // schon in der Leiste: Plätze tauschen
  quick[i] = e; picked = -1; saveQuick();
  const b = $('emoSlots').children[i]; b.classList.add('pop');
  if (navigator.vibrate) navigator.vibrate(12);
}
function tapEmoji(b) {
  if (b.dataset.slot != null) { const i = +b.dataset.slot; picked = picked === i ? -1 : i; return paintSlots(); }
  if (picked >= 0) return place(b.dataset.e, picked);
  react(b.dataset.e); slideEmo();
}
$('emoReset').onclick = () => { quick = QUICK0.slice(); picked = -1; saveQuick(); };
$('emoClose').onclick = () => slideEmo();

/* Ziehen: Maus sofort, Finger nach kurzem Halten, damit man im Menü noch scrollen kann */
let d = null;
const spot = (x, y) => { let best = null, m = 46; for (const b of $('emoSlots').children) { const r = b.getBoundingClientRect(), q = Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2); if (q < m) { m = q; best = b; } } return best; };
function lift() {
  if (!d || d.on) return;
  d.on = true; d.ghost = document.createElement('span'); d.ghost.className = 'ghosty'; d.ghost.textContent = d.b.dataset.e; emo.append(d.ghost);
  d.b.classList.add('lifted'); emo.classList.add('dragging'); if (navigator.vibrate) navigator.vibrate(8);
  moveTo(d.x, d.y);
}
function moveTo(x, y) {
  d.x = x; d.y = y;
  const r = emo.getBoundingClientRect(); // das Blatt ist Bezugsrahmen, weil es verschoben sein kann
  d.ghost.style.left = x - r.left + 'px'; d.ghost.style.top = y - r.top - (d.touch ? 34 : 0) + 'px';
  const t = spot(x, y - (d.touch ? 20 : 0));
  if (t !== d.over) { if (d.over) d.over.classList.remove('over'); d.over = t; if (t) t.classList.add('over'); }
}
function drop(ok) {
  if (!d) return;
  clearTimeout(d.t); const x = d; d = null;
  if (!x.on) return ok && !x.moved ? tapEmoji(x.b) : undefined;
  x.ghost.remove(); x.b.classList.remove('lifted'); emo.classList.remove('dragging');
  if (x.over) x.over.classList.remove('over');
  if (ok && x.over) place(x.b.dataset.e, +x.over.dataset.slot, x.b.dataset.slot != null ? +x.b.dataset.slot : null);
}
const grab = (e, x, y, touch) => { const b = e.target.closest('button[data-e]'); if (!b) return false; d = { b, x, y, x0: x, y0: y, touch, on: false, moved: false }; if (touch) d.t = setTimeout(lift, b.dataset.slot != null ? 90 : 230); return true; };
const go = (x, y) => {
  if (!d) return false;
  if (d.on) { moveTo(x, y); return true; }
  const far = Math.hypot(x - d.x0, y - d.y0);
  if (far > (d.touch ? 9 : 5)) { d.moved = true; if (!d.touch || d.b.dataset.slot != null) { d.x = x; d.y = y; lift(); return true; } clearTimeout(d.t); }
  return false;
};
emo.addEventListener('touchstart', e => { if (e.touches.length > 1) return drop(false); const p = e.touches[0]; if (grab(e, p.clientX, p.clientY, true)) e.stopImmediatePropagation(); }, { passive: true });
emo.addEventListener('touchmove', e => { const p = e.touches[0]; if (d && (go(p.clientX, p.clientY) || d.b.dataset.slot != null)) e.preventDefault(); if (d) e.stopImmediatePropagation(); }, { passive: false });
emo.addEventListener('touchend', e => { if (!d) return; e.preventDefault(); e.stopImmediatePropagation(); drop(true); }, { passive: false });
emo.addEventListener('touchcancel', () => drop(false));
emo.addEventListener('mousedown', e => { if (e.button === 0 && grab(e, e.clientX, e.clientY, false)) e.preventDefault(); });
addEventListener('mousemove', e => { if (d && !d.touch) go(e.clientX, e.clientY); });
addEventListener('mouseup', () => { if (d && !d.touch) drop(true); });
emo.addEventListener('keydown', e => { const b = e.target.closest('button[data-e]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const i = b.dataset.slot; tapEmoji(b); if (i != null) $('emoSlots').children[i].focus(); } });
emo.addEventListener('contextmenu', e => e.preventDefault());

/* Senden und anzeigen */
let sentAt = [];
function react(e) {
  if (!EMOJIS.has(e)) return;
  sentAt = sentAt.filter(t => now() - t < 2000);
  if (sentAt.length >= 12) return;
  sentAt.push(now()); send({ k: 'emoji', e }); floaty(e);
}
function floaty(e) {
  if ($('floaties').childElementCount > 40) return;
  const s = document.createElement('span');
  s.textContent = e; s.style.left = 12 + Math.random() * 72 + '%';
  $('floaties').append(s); setTimeout(() => s.remove(), 3000);
  ext.post({ type: 'emoji', e });
}
paintQuick(); ext.post({ type: 'emojis', list: quick });
