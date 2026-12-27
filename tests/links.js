// Reads the example drawings the way the page does and makes the links that would go to the robot.
// tests/links.json keeps them, so that the robot tests can drive them without a browser.
// After a wanted change in the page, update that file with: node tests/links.js
'use strict';
const fs = require('fs'), path = require('path'), docs = path.join(__dirname, '..', 'docs');
for (const f of ['reader.js', 'draw.js', 'examples.js', 'testdrive.js']) require(path.join(docs, f));
const { Reader: R, Sheet, Examples, TestDrive } = globalThis;
const SCALE = 3, KEEP = path.join(__dirname, 'links.json');

function read(lines) { // from a pretend photo to the line and its symbols
  const photo = R.pretendPhoto(lines, { pen: 3 }), sheet = R.findSheet(photo), flat = R.flatten(photo, sheet.corners, 297, 210);
  const found = R.findSymbols(R.findInk(flat, .22), flat.width, flat.height);
  return { sheet, symbols: found.symbols, traced: R.traceLine(found.ink, flat.width, flat.height) };
}
function plan({ symbols, traced }, back = false) { // the moves, and where on them each symbol works
  const start = traced.closed ? R.easyStart(traced.line) : 0;
  const moves = R.makeMoves(traced.line, { closed: traced.closed, start, scale: SCALE, tol: .45, back });
  const actions = symbols.filter(s => Sheet.LETTERS[s.kind]).map(s => ({ cm: R.along(moves.track, [s.x * SCALE / 10, s.y * SCALE / 10]).cm, letter: Sheet.LETTERS[s.kind] })).sort((a, b) => a.cm - b.cm);
  return { moves, actions };
}
function makeLinks() {
  const out = {};
  for (const name in Examples) {
    const seen = read(Examples[name]()), { moves, actions } = plan(seen);
    out[name] = R.robotLink('192.168.1.50', moves, 1, seen.traced.closed, true, 30, 8, true, actions, 0);
  }
  return out;
}
module.exports = { R, Sheet, Examples, TestDrive, read, plan, makeLinks, KEEP };
if (require.main === module) { fs.writeFileSync(KEEP, JSON.stringify(makeLinks(), null, 1) + '\n'); console.log('Updated tests/links.json'); }
