// The drawing sheet: draw with a finger, pen or mouse, and add ready-made shapes, a start arrow and symbols.
// Every item is a list of points in millimetres around its own middle, plus place, size and angle.
(function (root) {
'use strict';
const TAU = Math.PI * 2, BLUE = '#1746d1', RED = '#e0301e', PEN = 4; // pen width in mm
const around = f => Array.from({ length: 97 }, (_, i) => f(i / 96 * TAU));
const rounded = (w, h, r) => { // rounded rectangle, w and h from the middle
  const out = [];
  [[w - r, h - r, 0], [r - w, h - r, 1], [r - w, r - h, 2], [w - r, r - h, 3]].forEach(([x, y, q]) => {
    for (let i = 0; i <= 8; i++) { const a = (q + i / 8) * TAU / 4; out.push([x + r * Math.cos(a), y + r * Math.sin(a)]); }
  });
  return [...out, out[0]];
};
// Circuit symbols, drawn next to the line. Each one is a few lines in mm; the frame is what you can grab.
const FRAME = [[-15, -10], [15, -10], [15, 10], [-15, 10], [-15, -10]];
const dot = (x, y) => around(a => [x + 1.3 * Math.cos(a), y + 1.3 * Math.sin(a)]);
const SYMBOLS = {
  bulb: [[[-15, 0], [-9, 0]], [[9, 0], [15, 0]], around(a => [9 * Math.cos(a), 9 * Math.sin(a)]), [[-6.4, -6.4], [6.4, 6.4]], [[-6.4, 6.4], [6.4, -6.4]]],
  resistor: [[[-15, 0], [-10, 0], [-8, -6], [-5, 6], [-2, -6], [2, 6], [5, -6], [8, 6], [10, 0], [15, 0]]],
  battery: [[[-15, 0], [-3, 0]], [[-3, -9], [-3, 9]], [[3, -4.5], [3, 4.5]], [[3, 0], [15, 0]]],
  switch: [[[-15, 0], [-8, 0]], dot(-8, 0), [[-8, 0], [7, -8]], dot(8, 0), [[8, 0], [15, 0]]]
};
const LETTERS = { bulb: 'b', resistor: 'r', battery: 'f', switch: 'w' }; // as robot.py knows them
const SHAPES = {
  circle: () => around(a => [72 * Math.cos(a), 72 * Math.sin(a)]),
  oval: () => around(a => [100 * Math.cos(a), 55 * Math.sin(a)]),
  square: () => rounded(68, 68, 16),
  eight: () => around(a => [95 * Math.sin(a), 50 * Math.sin(2 * a)]),
  bulb: () => FRAME, resistor: () => FRAME, battery: () => FRAME, switch: () => FRAME,
  arrow: () => [[18, 0], [4, -10], [4, -4], [-18, -4], [-18, 4], [4, 4], [4, 10], [18, 0]]
};

// A small picture of a shape or symbol for its button
function icon(kind) {
  const parts = SYMBOLS[kind] || [SHAPES[kind]()], all = parts.flat(), m = Math.max(...all.map(p => Math.max(Math.abs(p[0]) / 20, Math.abs(p[1]) / 14)));
  const path = parts.map(l => 'M' + l.map(p => p.map(v => (v / m).toFixed(1)).join(' ')).join('L')).join('');
  return `<svg viewBox="-22 -16 44 32" aria-hidden="true"><path d="${path}" fill="${kind === 'arrow' ? RED : 'none'}" stroke="${kind === 'arrow' ? 'none' : 'currentColor'}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
// Draws a symbol around 0, 0
function symbol(c, kind, size, color) {
  c.beginPath(); for (const l of SYMBOLS[kind]) l.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p[0] * size, p[1] * size));
  c.strokeStyle = color; c.lineWidth = 2 * size; c.lineJoin = c.lineCap = 'round'; c.stroke();
}

// canvas: where to draw. scale: pixels per mm. changed(): called after each finished change.
function Sheet(canvas, scale, changed) {
  const cx = canvas.getContext('2d');
  let items = [], old = [], picked = -1, tool = 'pen', live = null, grab = null, W = 297, H = 210;

  const place = (it, [x, y]) => { // from the item's own points to the sheet
    const c = Math.cos(it.a), s = Math.sin(it.a); x *= it.sx; y *= it.sy;
    return [it.x + x * c - y * s, it.y + x * s + y * c];
  };
  const inside = (it, [x, y]) => { // and back, without the size
    const c = Math.cos(it.a), s = Math.sin(it.a), dx = x - it.x, dy = y - it.y;
    return [dx * c + dy * s, dy * c - dx * s];
  };
  const half = it => [0, 1].map(k => Math.max(1, ...it.pts.map(p => Math.abs(p[k]))) * (k ? it.sy : it.sx));
  const fit = v => canvas.width / (canvas.clientWidth || 500) / scale * v; // screen pixels to mm
  const keep = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const at = e => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * H]; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const handles = it => {
    const [w, h] = half(it), m = fit(14), one = { ...it, sx: 1, sy: 1 }, r = fit(13);
    return { size: [w + m, h + m], turn: [0, -h - m - fit(20)] , get(name) { const p = place(one, this[name]); return [keep(p[0], r, W - r), keep(p[1], r, H - r)]; } };
  };
  const remember = () => { old.push(JSON.stringify(items)); if (old.length > 60) old.shift(); };
  const done = () => { paint(); changed(); };

  function trail(c, pts) { c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p[0] * scale, p[1] * scale)); }
  function lines(c, color) {
    c.lineWidth = PEN * scale; c.lineJoin = c.lineCap = 'round'; c.strokeStyle = color;
    for (const it of items) if (it.kind !== 'arrow' && !SYMBOLS[it.kind]) { trail(c, it.pts.map(p => place(it, p))); c.stroke(); }
    if (live) { trail(c, live.length > 1 ? live : [live[0], live[0]]); c.stroke(); }
  }
  function paint() {
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, canvas.width, canvas.height);
    lines(cx, '#20263c');
    for (const it of items) if (it.kind === 'arrow') { trail(cx, it.pts.map(p => place(it, p))); cx.fillStyle = RED; cx.fill(); }
      else if (SYMBOLS[it.kind]) { cx.save(); cx.translate(it.x * scale, it.y * scale); cx.rotate(it.a); symbol(cx, it.kind, it.sx * scale, BLUE); cx.restore(); }
    const it = items[picked];
    if (!it) return;
    const u = fit(1) * scale, h = handles(it), [w, k] = h.size, one = { ...it, sx: 1, sy: 1 };
    cx.strokeStyle = BLUE; cx.lineWidth = 1.5 * u; cx.setLineDash([6 * u, 5 * u]);
    trail(cx, [[w, k], [-w, k], [-w, -k], [w, -k], [w, k]].map(p => place(one, p))); cx.stroke(); cx.setLineDash([]);
    for (const [name, sign] of [['size', '⤡'], ['turn', '↻']]) {
      const p = h.get(name);
      cx.beginPath(); cx.arc(p[0] * scale, p[1] * scale, 13 * u, 0, TAU); cx.fillStyle = BLUE; cx.fill();
      cx.fillStyle = '#fff'; cx.font = `700 ${16 * u}px system-ui,sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(sign, p[0] * scale, p[1] * scale + u);
    }
  }
  function hit(p) { // the item under the finger, the newest first
    for (let i = items.length - 1; i >= 0; i--) {
      const q = items[i].pts.map(v => place(items[i], v)), near = fit(18);
      for (let j = 1; j < q.length; j++) {
        const [a, b] = [q[j - 1], q[j]], l = dist(a, b) ** 2, t = l ? keep(((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l, 0, 1) : 0;
        if (dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) < near) return i;
      }
    }
    return -1;
  }

  canvas.addEventListener('pointerdown', e => {
    if (grab || live || e.button > 0) return;
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    const p = at(e), it = items[picked];
    if (tool === 'pen') { live = [p]; return paint(); }
    if (it) for (const name of ['turn', 'size']) if (dist(handles(it).get(name), p) < fit(22)) { grab = { name, p, was: { ...it } }; return; }
    let i = hit(p);
    if (i < 0 && it) { const q = inside(it, p), [w, h] = half(it); if (Math.abs(q[0]) < w && Math.abs(q[1]) < h) i = picked; }
    picked = i;
    if (i >= 0) grab = { name: 'move', p, was: { ...items[i] } };
    paint(); changed(true);
  });
  canvas.addEventListener('pointermove', e => {
    const p = at(e);
    if (live) { const q = [keep(p[0], 3, W - 3), keep(p[1], 3, H - 3)]; if (dist(q, live[live.length - 1]) > 1) { live.push(q); paint(); } return; }
    if (!grab) return;
    const it = items[picked], was = grab.was;
    if (!grab.moved) { if (dist(p, grab.p) < fit(3)) return; remember(); grab.moved = true; }
    if (grab.name === 'move') { it.x = keep(was.x + p[0] - grab.p[0], 0, W); it.y = keep(was.y + p[1] - grab.p[1], 0, H); }
    else if (grab.name === 'turn') {
      it.a = was.a + Math.atan2(p[1] - was.y, p[0] - was.x) - Math.atan2(grab.p[1] - was.y, grab.p[0] - was.x);
      const q = Math.round(it.a / (TAU / 8)) * TAU / 8; if (Math.abs(q - it.a) < .07) it.a = q; // easy to get straight
    } else {
      const a = inside(was, grab.p), b = inside(was, p), full = half(was), most = Math.max(W, H);
      let k = [0, 1].map(j => keep(Math.abs(b[j]) / Math.max(8, Math.abs(a[j])), 10 / full[j], most / full[j]));
      if (it.kind === 'circle' || it.kind === 'arrow' || SYMBOLS[it.kind]) k = k.map(() => keep(dist(p, [was.x, was.y]) / dist(grab.p, [was.x, was.y]), 10 / Math.max(...full), most / Math.max(...full)));
      it.sx = was.sx * k[0]; it.sy = was.sy * k[1];
    }
    paint();
  });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => {
    if (live) {
      const l = live; live = null;
      if (l.length > 3) {
        const [xs, ys] = [0, 1].map(k => l.map(p => p[k])), x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
        const r = v => Math.round(v * 10) / 10;
        remember(); items.push({ kind: 'line', x, y, sx: 1, sy: 1, a: 0, pts: l.map(p => [r(p[0] - x), r(p[1] - y)]) });
        return done();
      }
      return paint();
    }
    const g = grab; grab = null;
    if (g && g.moved) done();
  });

  const api = {
    get tool() { return tool; },
    get picked() { return picked >= 0 ? items[picked].kind : ''; },
    get symbols() { return items.filter(i => SYMBOLS[i.kind]).map(i => ({ kind: i.kind, x: i.x, y: i.y })); },
    get empty() { return !items.length; },
    get canUndo() { return old.length > 0; },
    get arrow() { const a = items.find(i => i.kind === 'arrow'); return a ? { x: a.x, y: a.y, a: a.a } : null; },
    setTool(t) { tool = t; if (t === 'pen') picked = -1; canvas.style.cursor = t === 'pen' ? 'crosshair' : 'move'; paint(); },
    resize(w, h) { W = w; H = h; canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale); paint(); },
    add(kind, spot = {}) {
      const i = kind === 'arrow' ? items.findIndex(q => q.kind === 'arrow') : -1; // only one start arrow
      if (i >= 0) { picked = i; } else {
        const k = kind === 'arrow' || SYMBOLS[kind] ? 1 : Math.min(1, W / 260, H / 150);
        remember(); items.push({ kind, x: W / 2, y: H / 2, sx: k, sy: k, a: 0, pts: SHAPES[kind](), ...spot }); picked = items.length - 1;
      }
      tool = 'move'; canvas.style.cursor = 'move'; done();
    },
    remove() { if (picked < 0) return; remember(); items.splice(picked, 1); picked = -1; done(); },
    clear() { if (!items.length) return; remember(); items = []; picked = -1; done(); },
    undo() { if (!old.length) return; items = JSON.parse(old.pop()); picked = -1; done(); },
    // The lines alone, as a picture and as a black and white mask
    picture() {
      const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
      const x = c.getContext('2d', { willReadFrequently: true }); lines(x, '#20263c');
      const d = x.getImageData(0, 0, c.width, c.height).data, ink = new Uint8Array(c.width * c.height);
      for (let i = 0; i < ink.length; i++) ink[i] = d[i * 4 + 3] > 127 ? 1 : 0;
      x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      return { canvas: c, ink };
    },
    save: () => JSON.stringify(items),
    load(text) { try { const v = JSON.parse(text); if (Array.isArray(v) && v.every(i => Array.isArray(i.pts) && isFinite(i.x + i.y + i.sx + i.sy + i.a))) items = v; } catch {} paint(); },
    paint
  };
  return api;
}
root.Sheet = Object.assign(Sheet, { icon, symbol, LETTERS, lines: kind => SYMBOLS[kind] });
})(typeof window === 'undefined' ? globalThis : window);
