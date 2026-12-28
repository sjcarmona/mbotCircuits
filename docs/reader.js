// Turns a photo of a drawing into robot moves. No libraries, no page code.
// Order of work: findSheet -> flatten -> findInk -> traceLine -> findSymbols -> makeMoves
(function (root) {
'use strict';
const PPM = 3; // pixels per millimetre in the flattened sheet
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------- Geometry ----------
// 3x3 matrix that maps the four points `from` onto the four points `to`.
function homography(from, to) {
  const m = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k];
    }
  }
  return [...m.map((r, i) => r[8] / r[i]), 1];
}
function project(h, x, y) {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

// ---------- Connected areas in a 0/1 mask ----------
function components(mask, w, h, eight) {
  const label = new Int32Array(w * h), list = [], stack = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    const id = list.length + 1, c = { id, area: 0, x0: w, y0: h, x1: 0, y1: 0, edge: false };
    label[s] = id; stack.push(s);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      c.area++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (!x || !y || x === w - 1 || y === h - 1) c.edge = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!eight && dx && dy)) continue;
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const q = Y * w + X;
        if (mask[q] && !label[q]) { label[q] = id; stack.push(q); }
      }
    }
    list.push(c);
  }
  return { label, list };
}

// ---------- 1. Find the four corners of the paper ----------
function findSheet(img) {
  const step = Math.max(1, Math.max(img.width, img.height) / 320);
  const w = Math.floor(img.width / step), h = Math.floor(img.height / step);
  const v = new Uint8Array(w * h), hist = new Float64Array(256);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (Math.floor(y * step) * img.width + Math.floor(x * step)) * 4, d = img.data;
    hist[v[y * w + x] = Math.min(d[p], d[p + 1], d[p + 2])]++;
  }
  // Otsu: the brightness that best separates paper from table
  let sum = 0, sb = 0, nb = 0, best = -1, thr = 128;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let i = 0; i < 256; i++) {
    nb += hist[i]; sb += i * hist[i];
    const nf = v.length - nb;
    if (!nb || !nf) continue;
    const s = nb * nf * (sb / nb - (sum - sb) / nf) ** 2;
    if (s > best) { best = s; thr = i; }
  }
  const { label, list } = components(v.map(a => a > thr ? 1 : 0), w, h, false);
  const inset = [[.06, .06], [.94, .06], [.94, .94], [.06, .94]].map(([a, b]) => [a * img.width, b * img.height]);
  if (!list.length) return { corners: inset, found: false };
  const big = list.reduce((a, b) => b.area > a.area ? b : a);
  const pts = [];
  for (let y = big.y0; y <= big.y1; y++) {
    let a = -1, b = -1;
    for (let x = big.x0; x <= big.x1; x++) if (label[y * w + x] === big.id) { if (a < 0) a = x; b = x; }
    if (a >= 0) pts.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = ps => {
    const o = [];
    for (const p of ps) { while (o.length > 1 && cross(o[o.length - 2], o[o.length - 1], p) <= 0) o.pop(); o.push(p); }
    o.pop(); return o;
  };
  const hull = [...half(pts), ...half(pts.reverse())], n = hull.length;
  const area = ps => Math.abs(ps.reduce((s, p, i) => { const q = ps[(i + 1) % ps.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  let quad = null, qa = 0;
  for (let i = 0; i < n; i++) for (let k = i + 2; k < n; k++) {
    let a = 0, b = 0, j = -1, l = -1;
    for (let t = i + 1; t < k; t++) { const c = Math.abs(cross(hull[i], hull[k], hull[t])); if (c > a) { a = c; j = t; } }
    for (let t = k + 1; t < i + n; t++) { const c = Math.abs(cross(hull[i], hull[k], hull[t % n])); if (c > b) { b = c; l = t % n; } }
    if (j >= 0 && l >= 0 && a + b > qa) { qa = a + b; quad = [hull[i], hull[j], hull[k], hull[l]]; }
  }
  if (!quad || qa / 2 < .12 * w * h || area(quad) < .9 * area(hull)) return { corners: inset, found: false };
  let first = 0;
  quad.forEach((p, i) => { if (p[0] + p[1] < quad[first][0] + quad[first][1]) first = i; });
  quad = [0, 1, 2, 3].map(i => quad[(first + i) % 4].map(c => c * step));
  if (cross(quad[0], quad[1], quad[2]) < 0) quad = [quad[0], quad[3], quad[2], quad[1]];
  // If the paper fills the whole frame, nothing was really separated
  return { corners: quad, found: area(quad) < .985 * img.width * img.height };
}
// Is the photographed sheet wider than it is tall?
const isWide = c => dist(c[0], c[1]) + dist(c[3], c[2]) > dist(c[1], c[2]) + dist(c[0], c[3]);

// ---------- 2. Remove the camera tilt ----------
function flatten(img, corners, wmm, hmm) {
  const W = Math.round(wmm * PPM), H = Math.round(hmm * PPM);
  const m = homography([[0, 0], [W, 0], [W, H], [0, H]], corners), out = new Uint8ClampedArray(W * H * 4), d = img.data;
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    const [u, v] = project(m, x + .5, y + .5);
    const fx = Math.min(Math.max(u - .5, 0), img.width - 1.001), fy = Math.min(Math.max(v - .5, 0), img.height - 1.001);
    const X = fx | 0, Y = fy | 0, a = fx - X, b = fy - Y, p = (Y * img.width + X) * 4, q = p + img.width * 4;
    for (let c = 0; c < 3; c++)
      out[o + c] = (d[p + c] * (1 - a) + d[p + 4 + c] * a) * (1 - b) + (d[q + c] * (1 - a) + d[q + 4 + c] * a) * b;
    out[o + 3] = 255;
  }
  return { data: out, width: W, height: H };
}

// ---------- 3. Separate ink from paper ----------
// Largest (sign=1) or smallest (sign=-1) value within r pixels, as a square window
function windowMax(src, w, h, r, sign) {
  const pass = (a, n, stride, lines, lstride) => {
    const o = new a.constructor(a.length), q = new Int32Array(n);
    for (let l = 0; l < lines; l++) {
      const b = l * lstride; let s = 0, e = 0;
      for (let i = 0; i < n + r; i++) {
        if (i < n) { while (e > s && sign * a[b + q[e - 1] * stride] <= sign * a[b + i * stride]) e--; q[e++] = i; }
        const c = i - r;
        if (c >= 0) { while (q[s] < c - r) s++; o[b + c * stride] = a[b + q[s] * stride]; }
      }
    }
    return o;
  };
  return pass(pass(src, w, 1, h, w), h, w, w, 1);
}
const close = (a, w, h, r) => windowMax(windowMax(a, w, h, r, 1), w, h, r, -1);

// contrast: how much darker than the paper around it ink must be (0..1)
function findInk(flat, contrast) {
  const { width: w, height: h, data: d } = flat, v = new Uint8Array(w * h), s = new Uint8Array(w * h);
  for (let i = 0; i < v.length; i++) v[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); // coloured pens are dark in one channel
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let t = 0;
    for (let j = -w; j <= w; j += w) for (let i = -1; i <= 1; i++) t += v[y * w + x + j + i];
    s[y * w + x] = t / 9;
  }
  const paper = close(s, w, h, 7 * PPM); // the sheet with the lines painted out, shadows kept
  const m = new Uint8Array(w * h), edge = 4 * PPM;
  for (let y = edge; y < h - edge; y++) for (let x = edge; x < w - edge; x++) {
    const i = y * w + x;
    m[i] = s[i] < paper[i] * (1 - contrast) ? 1 : 0;
  }
  return m;
}

// ---------- 4. Follow the middle of the line ----------
function thin(m, w, h) { // Zhang-Suen
  const a = m.slice();
  let live = [];
  for (let i = 0; i < a.length; i++) if (a[i]) live.push(i);
  for (let changed = true; changed;) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      const kill = [];
      for (const i of live) {
        const p = [a[i - w], a[i - w + 1], a[i + 1], a[i + w + 1], a[i + w], a[i + w - 1], a[i - 1], a[i - w - 1]];
        let n = 0, t = 0;
        for (let k = 0; k < 8; k++) { n += p[k]; if (!p[k] && p[(k + 1) % 8]) t++; }
        if (n < 2 || n > 6 || t !== 1) continue;
        if (step ? (p[0] && p[6] && (p[2] || p[4])) : (p[2] && p[4] && (p[0] || p[6]))) continue;
        kill.push(i);
      }
      if (kill.length) { changed = true; for (const i of kill) a[i] = 0; live = live.filter(i => a[i]); }
    }
  }
  return a;
}

function traceLine(ink, w, h) {
  const fail = why => ({ ok: false, why });
  let m = close(ink, w, h, 4);
  for (let x = 0; x < w; x++) m[x] = m[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) m[y * w] = m[y * w + w - 1] = 0;
  const parts = components(m, w, h, true);
  const size = c => Math.hypot(c.x1 - c.x0, c.y1 - c.y0);
  const main = parts.list.reduce((a, b) => !a || size(b) > size(a) ? b : a, null);
  if (!main || size(main) < 30 * PPM) return fail('no-line');
  const others = parts.list.filter(c => c !== main && size(c) > 15 * PPM).length;
  for (let i = 0; i < m.length; i++) m[i] = parts.label[i] === main.id ? 1 : 0;
  // Fill pinholes, so that patchy ink does not look like tiny loops
  const holes = components(m.map(a => a ? 0 : 1), w, h, false);
  const small = new Set(holes.list.filter(c => !c.edge && c.area < 40 * PPM * PPM).map(c => c.id));
  let area = 0;
  for (let i = 0; i < m.length; i++) { if (small.has(holes.label[i])) m[i] = 1; area += m[i]; }

  const sk = thin(m, w, h), ring = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1];
  let len = 0;
  for (const p of sk) len += p;
  const lineW = area / len; // average pen width in pixels
  if (lineW > 12 * PPM) return fail('blob');

  // Cut the line apart around every junction
  const node = new Uint8Array(w * h), R = Math.round(lineW * .6 + 2);
  for (let i = 0; i < sk.length; i++) if (sk[i]) {
    let t = 0;
    for (let k = 0; k < 8; k++) if (!sk[i + ring[k]] && sk[i + ring[(k + 1) % 8]]) t++;
    if (t >= 3) {
      const x = i % w, y = (i / w) | 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const X = x + dx, Y = y + dy;
        if (dx * dx + dy * dy <= R * R && X >= 0 && Y >= 0 && X < w && Y < h) node[Y * w + X] = 1;
      }
    }
  }
  const nodes = components(node, w, h, true);
  const rest = sk.map((a, i) => a && !node[i] ? 1 : 0);
  const pieces = components(rest, w, h, true), byId = pieces.list.map(() => []);
  for (let i = 0; i < rest.length; i++) if (rest[i]) byId[pieces.label[i] - 1].push(i);
  const nodeNear = i => { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const l = nodes.label[i + dy * w + dx]; if (l) return l; } return 0; };
  const order = px => { // put the pixels of one piece in walking order
    const left = new Set(px), near = i => ring.filter(d => left.has(i + d)).map(d => i + d);
    // side neighbours first, so that stair steps are not skipped
    const next = i => [-w, 1, w, -1, ...ring].map(d => i + d).find(j => left.has(j));
    const start = px.find(i => near(i).length <= 1) ?? px[0], out = [];
    for (let i = start; i !== undefined; i = next(i)) { left.delete(i); out.push(i); }
    return out;
  };
  let chains = byId.filter(p => p.length > 2).map(p => {
    const o = order(p), pts = o.map(i => [i % w, (i / w) | 0]);
    const ends = [nodeNear(o[0]), nodeNear(o[o.length - 1])];
    const ringed = !ends[0] && !ends[1] && o.length > 20 && dist(pts[0], pts[pts.length - 1]) < 4;
    return { pts, ends, ringed, len: pts.length };
  });
  // Drop short whiskers
  chains = chains.filter(c => !((!c.ends[0]) !== (!c.ends[1]) && c.len < 12 * PPM));
  if (!chains.length) return fail('no-line');

  // Walk through the pieces, going as straight as possible at junctions
  const pts = (c, back) => back ? c.pts.slice().reverse() : c.pts;
  const dir = (a, b) => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  let best = null;
  const offer = (route, closed) => {
    const l = route.reduce((s, r) => s + r[0].len, 0), score = l * (closed ? 1.6 : 1);
    if (!best || score > best.score) best = { score, closed, route: route.slice() };
  };
  const free = chains.some(c => !c.ringed && (!c.ends[0] || !c.ends[1]));
  for (const c of chains) for (const back of [false, true]) {
    if (c.ringed) { offer([[c, back]], true); continue; }
    const from = c.ends[back ? 1 : 0];
    if (free && from && chains.length > 40) continue;
    const used = new Set([c]), route = [[c, back]];
    for (let cur = c, b = back; ;) {
      const at = cur.ends[b ? 0 : 1];
      if (from && at === from) offer(route, true);
      if (!at) break;
      const p = pts(cur, b), e = p.length - 1, d = dir(p[Math.max(0, e - 12)], p[e]);
      let pick = null, score = -9;
      for (const n of chains) if (!used.has(n)) for (const nb of [false, true]) if (n.ends[nb ? 1 : 0] === at) {
        const q = pts(n, nb), f = dir(q[0], q[Math.min(12, q.length - 1)]), s = d[0] * f[0] + d[1] * f[1];
        if (s > score) { score = s; pick = [n, nb]; }
      }
      if (!pick) break;
      used.add(pick[0]); route.push(pick); [cur, b] = pick;
    }
    offer(route, false);
  }
  const inRoute = new Set(best.route.map(r => r[0]));
  const skipped = chains.filter(c => !inRoute.has(c) && c.len > 12 * PPM);
  const mm = p => [(p[0] + .5) / PPM, (p[1] + .5) / PPM];
  let line = best.route.flatMap(([c, b]) => pts(c, b)).map(mm), closed = best.closed, gap = 0;
  if (!closed) {
    const g = dist(line[0], line[line.length - 1]);
    if (g < 20 && length(line) > 5 * g) { closed = true; gap = g; }
  }
  line = smooth(resample(line, closed, 1), closed, 1.5);
  return { ok: true, line, closed, gap, others, skipped: skipped.map(c => c.pts.map(mm)), penMm: lineW / PPM };
}
const length = l => l.reduce((s, p, i) => i ? s + dist(p, l[i - 1]) : 0, 0);
function resample(line, closed, step) {
  const l = closed ? [...line, line[0]] : line, total = length(l), n = Math.max(2, Math.round(total / step)), out = [];
  for (let k = 0, i = 1, run = 0; k <= n - (closed ? 1 : 0); k++) {
    const want = total * k / n;
    while (i < l.length - 1 && run + dist(l[i - 1], l[i]) < want) { run += dist(l[i - 1], l[i]); i++; }
    const d = dist(l[i - 1], l[i]) || 1, t = Math.min(1, (want - run) / d);
    out.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t]);
  }
  return out;
}
function smooth(l, closed, sigma) {
  const r = Math.ceil(sigma * 3), n = l.length;
  return l.map((_, i) => {
    let x = 0, y = 0, s = 0;
    const k = closed ? r : Math.min(r, i, n - 1 - i); // keep open ends in place
    for (let j = -k; j <= k; j++) {
      const g = Math.exp(-(j * j) / (2 * sigma * sigma)), p = l[(i + j + n * 9) % n];
      x += p[0] * g; y += p[1] * g; s += g;
    }
    return [x / s, y / s];
  });
}

// ---------- 5. Recognize the start arrow and the symbols next to the line ----------
// Each symbol is compared with a few examples of every kind, in all directions. The idea comes
// from the $P recognizer of the University of Washington: a drawing is just a cloud of points,
// so it does not matter in which order, or in how many strokes, it was drawn.
const CLOUD = 72, ROUGH = 24;
const EXAMPLES = (() => {
  const ring = (x, y, r) => Array.from({ length: 41 }, (_, i) => [x + r * Math.cos(i * Math.PI / 20), y + r * Math.sin(i * Math.PI / 20)]);
  const leads = (a, b) => b > a ? [[[-b, 0], [-a, 0]], [[a, 0], [b, 0]]] : [];
  const zigzag = (n, high) => [Array.from({ length: n + 2 }, (_, i) => [-10 + 20 * i / (n + 1), !i || i > n ? 0 : i % 2 ? -high : high])];
  const list = [], add = (kind, ...lines) => list.push({ kind, lines });
  for (const l of [0, 5, 11]) {
    add('bulb', ...leads(9, 9 + l), ring(0, 0, 9), [[-6.4, -6.4], [6.4, 6.4]], [[-6.4, 6.4], [6.4, -6.4]]);
    for (const [n, high] of [[3, 6], [4, 5], [5, 7], [6, 4], [6, 7], [8, 5]]) add('resistor', ...leads(10, 10 + l), ...zigzag(n, high));
    add('resistor', ...leads(10, 10 + l), [[-10, -4], [10, -4], [10, 4], [-10, 4], [-10, -4]]);
    for (const [gap, long, short] of [[2.5, 9, 4.5], [4, 8, 4], [2, 7, 4.5]])
      add('battery', ...leads(gap, gap + l * 1.2), [[-gap, -long], [-gap, long]], [[gap, -short], [gap, short]]);
    for (const [x, y] of [[7, -8], [8, -5], [4, -10]]) {
      if (l) add('switch', ...leads(8, 8 + l), [[-8, 0], [x, y]]);
      add('switch', ...leads(9, 9 + l), ring(-8, 0, 1.3), ring(8, 0, 1.3), [[-8, 0], [x, y]]);
    }
  }
  for (const head of [5, 8, 11]) for (const wide of [.7, 1]) add('arrow', [[-15, 0], [15, 0]], [[15 - head, -head * wide], [15, 0], [15 - head, head * wide]]);
  for (const [head, wide, body] of [[14, 10, 4], [12, 8, 3], [16, 12, 6]])
    add('arrow', [[18, 0], [18 - head, -wide], [18 - head, -body], [-18, -body], [-18, body], [18 - head, body], [18 - head, wide], [18, 0]]);
  add('arrow', [[-15, 0], [6, 0]], [[6, -7], [15, 0], [6, 7], [6, -7]]);
  // Every example in 24 directions, 15 degrees apart. A switch can also be mirrored.
  return list.flatMap(({ kind, lines }) => {
    const c = cloud(lines.flatMap(l => resample(l, false, .25)), CLOUD);
    return (kind === 'switch' ? [c, c.map((v, i) => i % 2 ? -v : v)] : [c]).map(q => ({ kind, cloud: q, rough: Array.from({ length: 24 }, (_, i) => turned(q.slice(0, 2 * ROUGH), i * Math.PI / 12)) }));
  });
})();
// Evenly spread points around 0, 0, all brought to the same size
function cloud(pts, n) {
  // Take the point farthest from all points taken so far, again and again
  const far = new Float64Array(pts.length).fill(Infinity), out = [];
  for (let k = 0, at = 0; k < n; k++) {
    const p = pts[at]; out.push(p);
    let best = -1;
    for (let i = 0; i < pts.length; i++) {
      const d = (pts[i][0] - p[0]) ** 2 + (pts[i][1] - p[1]) ** 2;
      if (d < far[i]) far[i] = d;
      if (far[i] > best) { best = far[i]; at = i; }
    }
  }
  const x = out.reduce((s, p) => s + p[0], 0) / n, y = out.reduce((s, p) => s + p[1], 0) / n;
  const size = Math.sqrt(out.reduce((s, p) => s + (p[0] - x) ** 2 + (p[1] - y) ** 2, 0) / n) || 1;
  return Float64Array.from(out.flatMap(p => [(p[0] - x) / size, (p[1] - y) / size]));
}
// Clouds are kept as one flat list, x0, y0, x1, y1, ..., because that is much quicker
function turned(q, a) {
  const c = Math.cos(a), s = Math.sin(a), o = new Float64Array(q.length);
  for (let i = 0; i < q.length; i += 2) { o[i] = q[i] * c - q[i + 1] * s; o[i + 1] = q[i] * s + q[i + 1] * c; }
  return o;
}
// How badly two clouds fit: 0 is perfect. Stops early when it is surely worse than `limit`.
const NEAR = new Float64Array(CLOUD);
function misfit(p, t, limit) {
  const n = p.length, most = limit * n / 2;
  let one = 0, two = 0;
  NEAR.fill(Infinity);
  for (let i = 0; i < n; i += 2) {
    const x = p[i], y = p[i + 1]; let m = Infinity;
    for (let j = 0; j < n; j += 2) {
      const dx = x - t[j], dy = y - t[j + 1], d = dx * dx + dy * dy;
      if (d < m) m = d;
      if (d < NEAR[j >> 1]) NEAR[j >> 1] = d;
    }
    one += Math.sqrt(m);
    if (one > most) return Infinity;
  }
  for (let j = 0; j < n / 2; j++) two += Math.sqrt(NEAR[j]);
  return Math.max(one, two) / n * 2;
}
// What a kind must look like besides its outline: separate parts, closed areas and loose line ends
const RULES = {
  bulb: s => s.holes >= 3,                                    // a circle with a cross inside
  battery: s => s.parts >= 2 && !s.holes,                     // two plates that do not touch
  switch: s => s.parts >= 2 && s.holes <= 2,                  // an open contact
  resistor: s => s.parts <= 2 && (s.holes && s.holes <= 2 && s.even || s.holes <= 4 && s.ends <= 3 && s.wavy), // one zigzag, or a box
  arrow: s => s.parts <= 2 && s.holes <= 1 && !s.even && (s.holes || s.filled || s.ends >= 3) // a line needs a head
};
const GOOD_FIT = .16, CLEAR = .012; // above GOOD_FIT, or this close to another kind: not recognized
// Length of a thinned line in pixels
function lineLength(pts) {
  const has = new Set(pts.map(p => p[1] * 9999 + p[0])), at = (x, y) => has.has(y * 9999 + x);
  let l = 0;
  for (const [x, y] of pts) {
    l += at(x + 1, y) + at(x, y + 1);
    if (at(x + 1, y + 1) && !at(x + 1, y) && !at(x, y + 1)) l += Math.SQRT2;
    if (at(x - 1, y + 1) && !at(x - 1, y) && !at(x, y + 1)) l += Math.SQRT2;
  }
  return l;
}
// inLine: how wide the window is, for a symbol in the line
function recognize(pts, facts, inLine) {
  const p = cloud(pts, CLOUD), best = {}, tries = {};
  facts.even = misfit(p, turned(p, Math.PI), 9) < .1; // looks the same upside down
  // In a window, a plain line is as long as the window is wide, also around a corner
  facts.wavy = lineLength(pts) > 1.25 * (inLine || Math.hypot(...[0, 1].map(k => { let a = Infinity, b = -Infinity; for (const q of pts) { a = Math.min(a, q[k]); b = Math.max(b, q[k]); } return b - a; })));
  const kinds = Object.keys(RULES).filter(k => RULES[k](facts) && (facts.rim !== 1 || k === 'bulb') && (!inLine || k !== 'arrow'));
  if (!kinds.length) return { kind: '', fit: 1, best, facts };
  // First a rough comparison with few points, then a precise one for the most promising
  const rough = p.slice(0, 2 * ROUGH);
  for (const e of EXAMPLES) if (kinds.includes(e.kind)) {
    const l = tries[e.kind] ||= [];
    e.rough.forEach((t, i) => { const f = misfit(rough, t, l.length < 5 ? 9 : l[4].f); if (f < 9 && (l.length < 5 || f < l[4].f)) { l.push({ f, e, i }); l.sort((x, y) => x.f - y.f); l.length = Math.min(l.length, 5); } });
  }
  for (const kind in tries) {
    const b = best[kind] = { kind, fit: Infinity };
    const attempt = (e, a) => { const f = misfit(p, turned(e.cloud, a), b.fit); if (f < b.fit) Object.assign(b, { fit: f, a, e }); };
    for (const { e, i } of tries[kind]) attempt(e, i * Math.PI / 12);
    for (const d of [Math.PI / 24, Math.PI / 48]) { const m = b.a; attempt(b.e, m - d); attempt(b.e, m + d); }
  }
  const [first, second] = Object.values(best).sort((x, y) => x.fit - y.fit);
  return { kind: first.fit < GOOD_FIT && (!second || second.fit - first.fit > CLEAR) ? first.kind : '', a: first.a, fit: first.fit, best, facts };
}
// The loose ends of a thinned line, without the short spurs that a thick pen leaves at sharp corners
function looseEnds(sk, w, pen) {
  const ring = [-w, 1 - w, 1, w + 1, w, w - 1, -1, -w - 1], fork = i => ring.filter((d, k) => !sk[i + d] && sk[i + ring[(k + 1) % 8]]).length, out = [];
  for (let i = 0; i < sk.length; i++) if (sk[i] && fork(i) === 1) {
    const seen = new Set([i]); let at = i;
    while (at !== undefined && fork(at) < 3 && seen.size < 1.3 * pen + 2) { at = [-w, 1, w, -1, ...ring].map(d => at + d).find(j => sk[j] && !seen.has(j)); seen.add(at); }
    if (at === undefined || fork(at) < 3) out.push(i);
  }
  return out;
}
// ink: everything that is not the line. Returns kind ('' = not recognized), middle, direction and frame, in mm.
function symbolsBeside(ink, w, h, minPen) {
  const m = close(ink, w, h, 1), { label, list } = components(m, w, h, true);
  const edge = list.map(() => []); // outline pixels, enough to measure distances
  for (let i = 0; i < m.length; i++) if (m[i] && !(m[i - 1] && m[i + 1] && m[i - w] && m[i + w])) edge[label[i] - 1].push([i % w, (i / w) | 0]);
  const parts = list.filter(c => c.area > 1.5 * PPM * PPM && Math.hypot(c.x1 - c.x0, c.y1 - c.y0) > 1.5 * PPM);
  const frame = g => ({ x0: Math.min(...g.map(c => c.x0)), y0: Math.min(...g.map(c => c.y0)), x1: Math.max(...g.map(c => c.x1)), y1: Math.max(...g.map(c => c.y1)) });
  const size = g => { const f = frame(g); return Math.hypot(f.x1 - f.x0, f.y1 - f.y0) / PPM; };
  const apart = (a, b, max) => { // smallest distance in mm, or Infinity when surely above max
    if (Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1) > max * PPM) return Infinity;
    let d = Infinity;
    for (const p of edge[a.id - 1]) for (const q of edge[b.id - 1]) d = Math.min(d, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2);
    return Math.sqrt(d) / PPM;
  };
  const group = (cs, max) => { // put parts together that are at most max mm apart
    const left = new Set(cs), out = [];
    for (const c of cs) if (left.delete(c)) {
      const g = [c];
      for (let i = 0; i < g.length; i++) for (const o of [...left]) if (apart(g[i], o, max) <= max) { left.delete(o); g.push(o); }
      out.push(g);
    }
    return out;
  };
  const look = g => {
    const f = frame(g), W = f.x1 - f.x0 + 5, H = f.y1 - f.y0 + 5, ids = new Set(g.map(c => c.id)), a = new Uint8Array(W * H);
    let area = 0;
    for (let y = f.y0; y <= f.y1; y++) for (let x = f.x0; x <= f.x1; x++) if (ids.has(label[y * w + x])) { a[(y - f.y0 + 2) * W + x - f.x0 + 2] = 1; area++; }
    const sk = thin(a, W, H); let pts = [];
    for (let i = 0; i < sk.length; i++) if (sk[i]) pts.push([i % W + f.x0 - 2, ((i / W) | 0) + f.y0 - 2]);
    const ends = looseEnds(sk, W, area / pts.length).length;
    const holes = components(a.map(v => v ? 0 : 1), W, H, false).list.filter(c => !c.edge && c.area > 1.5 * PPM * PPM).length;
    // A shape that is coloured in has no line to follow, so take its outline
    if (area / pts.length < minPen) return null; // a smudge, or something showing through the paper
    const filled = area / pts.length > .16 * size(g) * PPM;
    if (filled) pts = g.flatMap(c => edge[c.id - 1]);
    return pts.length < 12 ? null : { ...recognize(pts, { holes, ends, filled, parts: g.length }), ids: g.map(c => c.id), x: (f.x0 + f.x1 + 1) / 2 / PPM, y: (f.y0 + f.y1 + 1) / 2 / PPM, w: (f.x1 - f.x0 + 1) / PPM, h: (f.y1 - f.y0 + 1) / PPM };
  };
  const read = (cs, steps) => group(cs, steps[0]).flatMap(g => {
    const fits = size(g) >= 9 && size(g) <= 70, all = fits ? look(g) : null;
    if ((all && all.kind) || g.length < 2 || steps.length < 2) return all ? [all] : [];
    // Not recognized as a whole: perhaps these are two symbols close together
    const some = read(g, steps.slice(1));
    return some.some(s => s.kind) || !all ? some : [all];
  });
  const found = read(parts, [9, 6, 3.5]);
  for (const s of found) { const ids = new Set(s.ids); s.wipe = i => ids.has(label[i]); s.r = Math.hypot(s.w, s.h) / 2; }
  return found;
}

// Symbols that are drawn in the line itself, as in a real circuit diagram.
// Look through a round window at every place with more ink than a plain line has, and at every gap.
function symbolsInLine(ink, w, h) {
  const m = close(ink, w, h, 1), sk = thin(m, w, h), px = [];
  let area = 0;
  for (let i = 0; i < m.length; i++) { area += m[i]; if (sk[i]) px.push([i % w, (i / w) | 0]); }
  if (!px.length) return [];
  const pen = area / px.length, ends = looseEnds(sk, w, 2 * pen).map(i => [i % w, (i / w) | 0]); // the strokes of a zigzag run together at its points
  const holes = components(m.map(v => v ? 0 : 1), w, h, false).list.filter(c => !c.edge && c.area > 1.5 * PPM * PPM && c.area < 500 * PPM * PPM).map(c => [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2]);
  const within = (ps, c, r) => ps.filter(p => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 < r * r);
  const middle = ps => [0, 1].map(k => ps.reduce((s, p) => s + p[k], 0) / ps.length);
  const pieces = (c, r) => { // separate pieces of ink in the window
    const W = Math.ceil(2 * r) + 3, a = new Uint8Array(W * W), x0 = Math.round(c[0] - r) - 1, y0 = Math.round(c[1] - r) - 1;
    for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) {
      const X = x + x0, Y = y + y0;
      if (X >= 0 && Y >= 0 && X < w && Y < h && m[Y * w + X] && (X - c[0]) ** 2 + (Y - c[1]) ** 2 < r * r) a[y * W + x] = 1;
    }
    return components(a, W, W, true).list.filter(q => q.area > 2 * pen * pen).length;
  };
  const gaps = [];
  for (const a of ends) { // from a loose end to other ink nearby
    const to = [];
    for (const b of px) { const d = dist(a, b); if (d > 3 * PPM && d < 30 * PPM && !to.some(t => dist(t, b) < 5 * PPM)) to.push(b); }
    gaps.push(...to.map(b => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]));
  }
  const found = [], done = new Set();
  for (const r of [7, 9, 11.5, 14.5, 18, 22].map(v => v * PPM)) {
    const spots = [...px.filter((_, i) => i % 7 === 0).filter(c => within(px, c, r).length > 1.4 * 2 * r).map(c => [c, 4]), ...gaps.flatMap(c => [[c, 0], [c, 2]])];
    for (let [c, moves] of spots) {
      for (let k = 0; k < moves; k++) { const ps = within(px, c, r); if (ps.length < 12) break; c = middle(ps); }
      const key = [r, ...c.map(v => Math.round(v / (6 + r / 8)))].join();
      if (done.has(key)) continue; done.add(key);
      const ps = within(px, c, r);
      if (ps.length < .9 * 2 * r) continue;
      const rim = []; // where lines cross the edge of the window
      for (const q of ps) if (dist(q, c) > r - 2 && !rim.some(o => dist(o, q) < pen + 2)) rim.push(q);
      // One line comes in and one goes out, or the symbol is on its own. Otherwise these are just lines close together, as in a spiral.
      if (rim.length > 2) continue;
      const facts = { rim: rim.length, holes: within(holes, c, r).length, parts: pieces(c, r), filled: false,
        ends: within(ends, c, r).length + rim.length };
      const s = recognize(ps, facts, 2 * r);
      if (s.kind) found.push({ ...s, x: c[0] / PPM, y: c[1] / PPM, r: r / PPM, w: 2 * r / PPM, h: 2 * r / PPM, extra: ps.length - 2 * r });
    }
  }
  const out = [];
  for (const s of found.sort((a, b) => a.fit - b.fit)) {
    if (out.some(o => dist([o.x, o.y], [s.x, s.y]) < Math.max(o.r, s.r, (o.r + s.r) * .8))) continue;
    // The best window can hold only a part of the symbol: also look at the others that fit nearly as well
    const more = found.filter(o => o.kind === s.kind && o.fit < s.fit + .04 && dist([o.x, o.y], [s.x, s.y]) < o.r * .6);
    const b = { ...more.reduce((a, b) => (s.kind === 'switch' ? b.r > a.r : b.extra > a.extra) ? b : a, s) };
    // Then make it just as large that only plain line comes in and goes out. The arm of a switch is plain line too.
    if (s.kind !== 'switch') {
      const far = px.map(p => dist(p, [b.x * PPM, b.y * PPM]) / PPM), plain = r => far.filter(d => d > r && d <= r + 2.5).length < 2.6 * 2.5 * PPM;
      while (b.r > 6 && plain(b.r - 2.5)) b.r--;
      for (let i = 0; i < 12 && !plain(b.r); i++) b.r++;
    }
    b.r++; b.w = b.h = 2 * b.r; out.push(b);
  }
  return out;
}

// Finds everything, and gives back the ink without the symbols, with the line closed where they were.
// fixed: corrections by the user, [{x, y, kind}], where kind 'none' means: this is part of the line.
// plain: look only for the start arrow, and leave everything else as it is
function findSymbols(ink, w, h, fixed = [], plain = false) {
  let left = ink.slice();
  const rest = () => { // all but the largest drawing, and how thick its pen was
    const m = close(left, w, h, 4), { label, list } = components(m, w, h, true), size = c => Math.hypot(c.x1 - c.x0, c.y1 - c.y0);
    const main = list.reduce((a, b) => !a || size(b) > size(a) ? b : a, null), only = m.map((a, i) => main && label[i] === main.id ? 1 : 0);
    let area = 0, len = 0;
    for (const v of only) area += v;
    for (const v of thin(only, w, h)) len += v;
    return { others: left.map((a, i) => a && !only[i] ? 1 : 0), only, pen: area / (len || 1) };
  };
  const right = s => { const f = fixed.find(f => dist([f.x, f.y], [s.x, s.y]) < 6); return f ? { ...s, kind: f.kind } : s; };
  const wipe = s => { for (let i = 0; i < left.length; i++) if (left[i] && s.wipe(i)) left[i] = 0; };
  const out = [], first = rest();
  const alone = (s, mm) => { // is the line at least this far away?
    const x0 = (s.x - s.w / 2 - mm) * PPM, x1 = (s.x + s.w / 2 + mm) * PPM, y0 = (s.y - s.h / 2 - mm) * PPM, y1 = (s.y + s.h / 2 + mm) * PPM;
    for (let y = Math.max(0, y0 | 0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(w, x1); x++) if (first.only[y * w + x]) return false;
    return true;
  };
  for (const s of symbolsBeside(first.others, w, h, first.pen * .5)) {
    if (plain && s.kind !== 'arrow') continue;
    // A symbol close to the line may be a part of the circuit, and any other shape even more so
    if (s.kind !== 'arrow' && !alone(s, s.kind ? 9 : 15)) continue;
    if (s.kind || Math.max(s.w, s.h) > 16) out.push(right(s));
    wipe(s);
  }
  const pen = first.pen, inLine = plain ? [] : symbolsInLine(left, w, h).map(right);
  for (const s of inLine) if (s.kind !== 'none') wipe({ wipe: i => ((i % w) - s.x * PPM) ** 2 + (((i / w) | 0) - s.y * PPM) ** 2 < (s.r * PPM) ** 2 });
  // The tip of a switch or battery plate can stick out of the window: remove such crumbs
  const crumbs = components(left, w, h, true), tiny = new Set(crumbs.list.filter(c => Math.hypot(c.x1 - c.x0, c.y1 - c.y0) < 10 * PPM && inLine.some(s => s.kind !== 'none' && dist([(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2], [s.x * PPM, s.y * PPM]) < (s.r + 8) * PPM)).map(c => c.id));
  wipe({ wipe: i => tiny.has(crumbs.label[i]) });
  const sk = thin(close(left, w, h, 1), w, h), ends = new Set(looseEnds(sk, w, pen).map(i => [i % w, (i / w) | 0]));
  for (const s of inLine) {
    out.push(s);
    if (s.kind === 'none') continue;
    // Join the two ends of the line on both sides of the symbol
    const c = [s.x * PPM, s.y * PPM], r = s.r * PPM, near = [...ends].filter(e => dist(e, c) < r + 12 * PPM), cut = near.filter(e => dist(e, c) < r + pen);
    let best = null;
    for (const a of near) for (const b of near) if (a !== b) {
      const both = cut.includes(a) && cut.includes(b), A = dist(a, c), B = dist(b, c), turn = ((a[0] - c[0]) * (b[0] - c[0]) + (a[1] - c[1]) * (b[1] - c[1])) / (A * B || 1);
      if (!both && turn > -.17) continue;
      const score = turn + (A + B - 2 * r) / (10 * PPM);
      if (!best || score < best.score) best = { score, a, b };
    }
    if (!best) continue;
    ends.delete(best.a); ends.delete(best.b);
    for (const [x, y] of resample([best.a, best.b], false, 1)) for (let j = -pen / 2; j <= pen / 2; j++) for (let i = -pen / 2; i <= pen / 2; i++) if (i * i + j * j <= pen * pen / 4) left[Math.round(y + j) * w + Math.round(x + i)] = 1;
  }
  // What is left beside the line now: symbols close to it, and shapes that are not recognized
  if (!plain) for (const s of symbolsBeside(rest().others, w, h, pen * .5)) if (s.kind || Math.max(s.w, s.h) > 16) {
    if (inLine.some(o => o.kind !== 'none' && dist([o.x, o.y], [s.x, s.y]) < o.r + s.r)) continue; // a rest of that symbol
    out.push(right(s)); if (s.kind) wipe(s);
  }
  return { ink: left, symbols: out.sort((a, b) => a.y - b.y || a.x - b.x).map(({ kind, x, y, w, h, a }) => ({ kind, x, y, w, h, a })) };
}

// ---------- 6. Turn the line into "turn, then drive" moves ----------
function simplify(l, tol) { // Douglas-Peucker
  if (l.length < 3) return l;
  const a = l[0], b = l[l.length - 1], d = dist(a, b);
  let far = 0, at = 0;
  for (let i = 1; i < l.length - 1; i++) {
    const p = l[i];
    let t = d ? ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (d * d) : 0;
    t = Math.min(1, Math.max(0, t));
    const e = dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    if (e > far) { far = e; at = i; }
  }
  if (far <= tol) return [a, b];
  return [...simplify(l.slice(0, at + 1), tol).slice(0, -1), ...simplify(l.slice(at), tol)];
}
// Best default start on a circuit: the middle of its longest straight part
function easyStart(line) {
  const n = line.length, corners = simplify([...line, line[0]], 2.5);
  let best = 0, a = 0;
  for (let i = 1; i < corners.length; i++) { const d = dist(corners[i], corners[i - 1]); if (d > best) { best = d; a = i; } }
  const mid = [(corners[a][0] + corners[a - 1][0]) / 2, (corners[a][1] + corners[a - 1][1]) / 2];
  return nearest(line, mid);
}
const nearest = (line, p) => line.reduce((b, q, i) => dist(q, p) < dist(line[b], p) ? i : b, 0);

// scale 3 means 1 cm on paper is 3 cm on the floor. tol: allowed error on the floor in cm.
// Returned positions are floor centimetres, x to the right and y down, as on the paper.
// back: at the end of an open line, turn around and drive back to the start
function makeMoves(line, { closed, start = 0, reverse = false, scale = 3, tol = 1, back = false }) {
  let l;
  if (closed) l = [...line.slice(start), ...line.slice(0, start), line[start]];
  else l = start > line.length / 2 ? line.slice().reverse() : line.slice();
  if (reverse) l.reverse();
  l = l.map(p => [p[0] * scale / 10, p[1] * scale / 10]);
  let way = simplify(l, tol);
  way = way.filter((p, i) => !i || i === way.length - 1 || (dist(p, way[i - 1]) >= 2 && dist(p, way[way.length - 1]) >= 2));
  if (back) way = [...way, ...way.slice(0, -1).reverse()];
  const deg = 180 / Math.PI, norm = a => ((a % 360) + 540) % 360 - 180;
  const h0 = Math.atan2(way[1][1] - way[0][1], way[1][0] - way[0][0]) * deg;
  let [x, y] = way[0], h = h0;
  const moves = [], track = [[x, y]];
  // Aim from where the robot will really be, so whole-degree rounding does not add up
  for (const [tx, ty] of way.slice(1)) {
    const turn = moves.length ? Math.round(norm(Math.atan2(ty - y, tx - x) * deg - h)) : 0;
    h += turn;
    const c = Math.cos(h / deg), s = Math.sin(h / deg), cm = Math.round(((tx - x) * c + (ty - y) * s) * 10) / 10;
    if (cm < .1) { h -= turn; continue; }
    x += c * cm; y += s * cm;
    moves.push([turn, cm]); track.push([x, y]);
  }
  const last = closed || back ? Math.round(norm(h0 - h)) : 0; // face the starting direction again
  const xs = l.map(p => p[0]), ys = l.map(p => p[1]);
  return {
    moves, last, track, heading: h0, target: l,
    lengthCm: moves.reduce((s, m) => s + m[1], 0),
    widthCm: Math.max(...xs) - Math.min(...xs), heightCm: Math.max(...ys) - Math.min(...ys)
  };
}

function makeProgram(r, { scale, laps, closed, speed = 30 }) {
  const rows = [];
  for (let i = 0; i < r.moves.length; i += 4) rows.push('    ' + r.moves.slice(i, i + 4).map(m => `(${m[0]}, ${m[1]}),`).join(' '));
  return `# Drawing path for mBot2, scale 1:${scale}
# Button B = start. Hold button A = stop after the current move.
import cyberpi, mbot2, time

SPEED = ${speed}  # for straight parts, in RPM
LAPS = ${closed ? laps : 1}

# (degrees to turn, then cm to drive). Minus means turn left.
PATH = [
${rows.join('\n')}
]
LAST_TURN = ${r.last}  # face the starting direction again


def message(text):
    cyberpi.display.show_label(text, 16, "center", index=0)


def drive_path():
    for lap in range(LAPS):
        for turn, cm in PATH + [(LAST_TURN, 0)]:
            if turn:
                mbot2.turn(turn, 30)
                time.sleep(0.2)
            if cm:
                mbot2.straight(cm, SPEED)
                time.sleep(0.2)
            if cyberpi.controller.is_press("a"):
                return


message("Press B")
while True:
    if cyberpi.controller.is_press("b"):
        message("Driving")
        time.sleep(2)  # time to take your hand away
        drive_path()
        message("Press B")
    time.sleep(0.05)
`;
}

// The place on a path (its first n points) that is nearest to p, and how many cm along the path that is
function along(track, p, n = track.length) {
  let best = null, run = 0;
  for (let i = 1; i < n; i++) {
    const [a, b] = [track[i - 1], track[i]], d = dist(a, b), t = d ? Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (d * d))) : 0;
    const at = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], far = dist(p, at);
    if (!best || far < best.far) best = { far, at, cm: Math.round((run + d * t) * 10) / 10 };
    run += d;
  }
  return best;
}

// Link that hands the path to the robot over the home Wi-Fi (read by robot.py)
// watch: 0 = ignore obstacles, 1 = stop and wait, 2 = drive around them (older robot programs then stop and wait)
function robotLink(address, r, laps, closed, smooth, speed, look, watch, actions, tap) {
  const host = address.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const moves = r.last ? [...r.moves, [r.last, 0]] : r.moves;
  return `http://${host}/path?m=${moves.map(m => m.join(',')).join(';')}&l=${closed ? laps : 1}&s=${smooth ? 1 : 0}&v=${speed}&k=${look}&o=${watch ? 1 : 0}${watch === 2 && smooth ? '&d=1' : ''}${actions.length ? `&a=${actions.map(a => `${a.cm},${a.letter}`).join(';')}` : ''}${tap ? `&go=1&n=${tap}` : ''}`;
}

// ---------- A pretend photo, for the example and for tests ----------
function pretendPhoto(lines, o = {}) {
  const { w = 1200, h = 900, corners = [[190, 120], [1010, 90], [1120, 800], [90, 770]], wmm = 297, hmm = 210,
    ink = [32, 38, 60], pen = 4, table = [150, 104, 66], shadow = true, noise = 6 } = o;
  const m = homography(corners, [[0, 0], [wmm, 0], [wmm, hmm], [0, hmm]]), data = new Uint8ClampedArray(w * h * 4);
  // Draw the lines on a fine grid first, which is much quicker than measuring every pixel
  const G = 4, gw = wmm * G, gh = hmm * G, g = new Uint8Array(gw * gh), r = pen / 2 * G;
  for (const l of lines) for (const [x, y] of resample(l, false, .4)) {
    const cx = x * G, cy = y * G;
    for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(gh - 1, cy + r); j++) for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(gw - 1, cx + r); i++)
      if ((i - cx) ** 2 + (j - cy) ** 2 <= r * r) g[j * gw + i] = 1;
  }
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - .5;
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += 4) {
    const [u, v] = project(m, x + .5, y + .5), on = u >= 0 && v >= 0 && u < wmm && v < hmm;
    let c = table, k = 1;
    if (on) c = g[((v * G) | 0) * gw + ((u * G) | 0)] ? ink : [244, 242, 236];
    else k = .92 + .08 * Math.sin(y / 9 + Math.sin(x / 90) * 2);
    if (shadow) k *= (1 - .22 * x / w) * (x + y * .7 > w * 1.05 ? .68 : 1);
    const nz = rnd() * noise * 2;
    for (let i = 0; i < 3; i++) data[p + i] = c[i] * k + nz;
    data[p + 3] = 255;
  }
  return { data, width: w, height: h };
}
// Smooth closed or open curve through a few points
function curve(ps, closed) {
  const n = ps.length, out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const g = k => closed ? ps[(k + n) % n] : ps[Math.min(n - 1, Math.max(0, k))], [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
    for (let t = 0; t < 1; t += .05) out.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
  }
  out.push(closed ? out[0] : ps[n - 1]);
  return out;
}

root.Reader = { PPM, homography, project, findSheet, isWide, flatten, findInk, traceLine, findSymbols, makeMoves, makeProgram, along, robotLink, easyStart, nearest, pretendPhoto, curve, length, dist };
})(typeof window === 'undefined' ? globalThis : window);
