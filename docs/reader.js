// Turns a photo of a drawing into robot moves. No libraries, no page code.
// Order of work: findSheet -> flatten -> findInk -> traceLine -> makeMoves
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

// ---------- 5. Turn the line into "turn, then drive" moves ----------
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
function makeMoves(line, { closed, start = 0, reverse = false, scale = 3, tol = 1 }) {
  let l;
  if (closed) l = [...line.slice(start), ...line.slice(0, start), line[start]];
  else l = start > line.length / 2 ? line.slice().reverse() : line.slice();
  if (reverse) l.reverse();
  l = l.map(p => [p[0] * scale / 10, p[1] * scale / 10]);
  let way = simplify(l, tol);
  way = way.filter((p, i) => !i || i === way.length - 1 || (dist(p, way[i - 1]) >= 2 && dist(p, way[way.length - 1]) >= 2));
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
  const last = closed ? Math.round(norm(h0 - h)) : 0; // face the starting direction again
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

// Link that hands the path to the robot over the home Wi-Fi (read by robot.py)
function robotLink(address, r, laps, closed, smooth, speed, look, watch, actions, tap) {
  const host = address.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const moves = r.last ? [...r.moves, [r.last, 0]] : r.moves;
  return `http://${host}/path?m=${moves.map(m => m.join(',')).join(';')}&l=${closed ? laps : 1}&s=${smooth ? 1 : 0}&v=${speed}&k=${look}&o=${watch ? 1 : 0}${actions.length ? `&a=${actions.map(a => `${a.cm},${a.letter}`).join(';')}` : ''}${tap ? `&go=1&n=${tap}` : ''}`;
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

root.Reader = { PPM, homography, project, findSheet, isWide, flatten, findInk, traceLine, makeMoves, makeProgram, robotLink, easyStart, nearest, pretendPhoto, curve, length, dist };
})(typeof window === 'undefined' ? globalThis : window);
