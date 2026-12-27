// The example drawings: lists of lines, in millimetres on an A4 sheet. Also used by the tests.
(function (root) {
'use strict';
const R = root.Reader, Sheet = root.Sheet;
// A symbol sits in the line, at a part (0 to 1) of the way along it.
function circuit(line, symbols, arrow) {
  const at = d => { let i = 1; while (i < line.length - 1 && d > R.dist(line[i - 1], line[i])) d -= R.dist(line[i - 1], line[i++]); const [a, b] = [line[i - 1], line[i]], l = R.dist(a, b); return { x: a[0] + (b[0] - a[0]) * d / l, y: a[1] + (b[1] - a[1]) * d / l, a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };
  const put = (parts, { x, y, a }, size) => parts.map(l => l.map(([p, q]) => [x + size * (p * Math.cos(a) - q * Math.sin(a)), y + size * (p * Math.sin(a) + q * Math.cos(a))]));
  const total = R.length(line), out = []; let from = 0;
  for (const [kind, part] of [...symbols, ['', 1]]) { // the line up to each symbol, then the symbol
    const to = kind ? total * part - 17.5 : total, piece = [];
    for (let d = from; d < to; d++) piece.push(at(d));
    out.push([...piece, at(to)].map(p => [p.x, p.y]));
    if (kind) out.push(...put(Sheet.lines(kind), at(total * part), 1.17));
    from = to + 35;
  }
  return [...out, ...put([[[-17, 0], [17, 0]], [[7, -7], [17, 0], [7, 7]]], arrow, 1)];
}
const turns = Array.from({ length: 111 }, (_, i) => { const a = i / 110 * 5.5 * Math.PI, r = 6 + 54 * i / 110; return [118 - r * Math.sin(a), 88 + r * Math.cos(a)]; });
root.Examples = {
  'Star track': () => [R.curve(Array.from({ length: 60 }, (_, i) => { const a = i / 60 * 2 * Math.PI, r = 66 + 16 * Math.cos(6 * a); return [148 + 1.15 * r * Math.cos(a), 105 + r * Math.sin(a)]; }), true)],
  Snail: () => [[...turns, ...R.curve([turns[110], [185, 118], [205, 140], [226, 118], [232, 80], [250, 62], [266, 78], [262, 104], [250, 140], [228, 168], [180, 174], [60, 174]])]],
  'Electronic 1': () => circuit([[45, 45], [250, 43], [251, 160], [44, 162], [45, 45]], [['resistor', .14], ['bulb', .41], ['switch', .66], ['battery', .9]], { x: 95, y: 184, a: 0 }),
  'Electronic 2': () => circuit([[40, 35], [130, 35], [130, 100], [175, 100], [175, 35], [262, 35], [262, 165], [40, 165], [40, 35]], [['battery', .054], ['bulb', .369], ['resistor', .5], ['switch', .711], ['bulb', .922]], { x: 85, y: 187, a: Math.PI })
};
})(typeof window === 'undefined' ? globalThis : window);
