'use strict';
/* Sofa auf der Startseite: Sitze rücken zusammen, und im Satz darüber kickt das neue Zahlwort das alte weg. */
const ZAHL = { 2: 'zwei', 3: 'drei', 4: 'vier' };
const drawSofa = (() => {
  const svg = document.getElementById('sofa'), lead = document.getElementById('lead');
  const less = matchMedia('(prefers-reduced-motion: reduce)');
  let n = 0, cur = null, raf = 0, last = 0, runs = [];

  /* ---------- Sofa ---------- */
  const el = (t, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); return e; };
  const backs = [0, 1, 2, 3].map(() => el('rect', { class: 'back' }));
  for (const [x, y, width, height, rx, c] of [[18, 66, 44, 92, 20, 'arm'], [298, 66, 44, 92, 20, 'arm'], [50, 134, 260, 24, 6, 'base']]) el('rect', { x, y, width, height, rx, class: c });
  const cush = [0, 1, 2, 3].map(i => el('rect', { class: i ? 'seat' : 'seat seat-me' }));
  el('path', { class: 'legs', d: 'M62 158l-6 22M298 158l6 22' });
  const spring = (k, c) => ({ v: 0, t: 0, s: 0, k, c });
  const seats = backs.map(() => ({ x: spring(170, 17), w: spring(170, 17), h: spring(240, 12) }));
  const all = seats.flatMap(s => [s.x, s.w, s.h]);
  const box = (e, x, y, w, h, rx) => { w = Math.max(0, w); e.setAttribute('x', x.toFixed(2)); e.setAttribute('y', y.toFixed(2)); e.setAttribute('width', w.toFixed(2)); e.setAttribute('height', h.toFixed(2)); e.setAttribute('rx', Math.min(rx, w / 2).toFixed(2)); };
  function paint() {
    seats.forEach((s, i) => {
      const on = s.w.v > 1.5 ? 1 : 0, gap = Math.min(2, Math.max(0, s.w.v / 6)), k = 240 / 256;
      backs[i].setAttribute('opacity', on); cush[i].setAttribute('opacity', on);
      box(backs[i], 52 + s.x.v + gap, 18 - s.h.v * .25, s.w.v - 2 * gap, 100 + s.h.v * .25, 16);
      box(cush[i], 61 + s.x.v * k, 96 - s.h.v, s.w.v * k - 2, 42 + s.h.v, 12);
    });
  }
  function frame(t) {
    const d = Math.min(.04, last ? (t - last) / 1000 : .016) / 4; last = t;
    let busy = false;
    for (const q of all) {
      for (let j = 0; j < 4; j++) { q.s += ((q.t - q.v) * q.k - q.s * q.c) * d; q.v += q.s * d; }
      if (Math.abs(q.t - q.v) > .05 || Math.abs(q.s) > .5) busy = true; else { q.v = q.t; q.s = 0; }
    }
    paint();
    raf = busy ? requestAnimationFrame(frame) : 0;
  }
  function layout(still) {
    const w = 256 / n;
    seats.forEach((s, i) => {
      const was = s.w.t > 0;
      if (i < n) { if (!was && !still && !raf) { s.x.v = 256; s.w.v = 0; } s.x.t = i * w; s.w.t = w; if (!still) s.h.s -= was ? 60 : 120; }
      else { s.x.t = 256; s.w.t = 0; }
    });
    if (still) { for (const q of all) { q.v = q.t; q.s = 0; } paint(); }
    else if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  }

  /* ---------- Satz ---------- */
  const span = (id, text) => { const e = document.createElement('span'); if (id) e.id = id; e.textContent = text; return e; };
  const read = span('leadSay', ''), row = span('leadRow', ''), left = span('', 'Ein Film,'), slot = span('leadSlot', ''), right = span('', 'Orte, ein Sofa.');
  row.setAttribute('aria-hidden', 'true'); row.append(left, '\u00a0', slot, '\u00a0', right); lead.replaceChildren(read, row);
  const play = (e, k) => { const a = e.animate(k, { duration: 900 }); runs.push(a); return a; };
  function word(up, still) {
    const old = cur, neu = cur = span('', ZAHL[n]);
    for (const a of runs) a.cancel(); runs = [];
    for (const c of [...slot.children]) if (c !== old) c.remove();
    read.textContent = 'Ein Film, ' + ZAHL[n] + ' Orte, ein Sofa.';
    if (still || !old || !neu.animate) return slot.replaceChildren(neu);
    const w0 = old.offsetWidth;
    old.className = 'out'; slot.append(neu);
    const w1 = neu.offsetWidth, s = up ? 1 : -1, hit = .24; // mehr Personen: von rechts, weniger: von links
    play(slot, [{ width: w0 + 'px' }, { width: w0 + 'px', offset: hit, easing: 'cubic-bezier(.3,1.5,.5,1)' }, { width: w1 + 'px', offset: .6 }, { width: w1 + 'px' }]);
    play(neu, [
      { transform: `translate(${s * 70}px,0) skewX(${-s * 16}deg)`, opacity: 0, easing: 'cubic-bezier(.6,0,1,.7)' },
      { opacity: 1, offset: .1 },
      { transform: `translate(${s * 16}px,0) skewX(${-s * 18}deg)`, offset: hit, easing: 'ease-out' },
      { transform: `translate(${-s * 5}px,0) skewX(${s * 9}deg)`, offset: .4, easing: 'ease-in-out' },
      { transform: `translate(${s * 2}px,0) skewX(${-s * 4}deg)`, offset: .56, easing: 'ease-in-out' },
      { transform: 'none', offset: .72 }, { transform: 'none', opacity: 1 }]);
    play(old, [
      { transform: 'none', opacity: 1 }, { transform: 'none', offset: hit - .02 },
      { transform: `translate(${-s * 4}px,0) scale(.82,1.1)`, offset: hit + .03, easing: 'cubic-bezier(.2,.7,.5,1)' },
      { transform: `translate(${-s * 62}px,-34px) rotate(${-s * 170}deg)`, opacity: 1, offset: .56, easing: 'cubic-bezier(.5,0,.8,.5)' },
      { transform: `translate(${-s * 118}px,64px) rotate(${-s * 400}deg) scale(.8)`, opacity: 0 }]).onfinish = () => old.remove();
    play(up ? left : right, [
      { transform: 'none' }, { transform: 'none', offset: hit },
      { transform: `translate(${-s * 5}px,0) rotate(${-s * 1.5}deg)`, offset: .33 },
      { transform: `translate(${s * 2}px,0)`, offset: .48 }, { transform: 'none', offset: .62 }, { transform: 'none' }]);
  }

  return k => {
    if (k === n) return;
    const still = !n || less.matches, up = k > n;
    n = k; layout(still); word(up, still);
  };
})();
