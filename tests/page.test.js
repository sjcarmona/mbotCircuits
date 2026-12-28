// Tests for the page. Run them with: node --test tests/page.test.js
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { R, Sheet, Examples, TestDrive, read, plan, makeLinks, KEEP } = require('./links.js');
const seen = Object.fromEntries(Object.keys(Examples).map(name => [name, read(Examples[name]())]));
const text = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const EXPECTED = {
  'Star track': { closed: true, symbols: [] },
  Snail: { closed: false, symbols: [] },
  'Electronic 1': { closed: true, symbols: ['arrow', 'battery', 'bulb', 'resistor', 'switch'] },
  'Electronic 2': { closed: true, symbols: ['arrow', 'battery', 'bulb', 'bulb', 'resistor', 'switch'] }
};
test('every example has an expected result', () => assert.deepEqual(Object.keys(Examples).sort(), Object.keys(EXPECTED).sort()));
for (const name in EXPECTED) test(`reads the example ${name}`, () => {
  const { sheet, symbols, traced } = seen[name];
  assert.ok(sheet.found, 'finds the paper');
  assert.ok(traced.ok, 'finds the line');
  assert.equal(traced.closed, EXPECTED[name].closed);
  assert.deepEqual(symbols.map(s => s.kind).sort(), EXPECTED[name].symbols);
  assert.equal(traced.skipped.length, 0, 'leaves nothing out');
});
test('the line lies where it was drawn', () => {
  const drawn = Examples['Star track']()[0];
  for (const p of seen['Star track'].traced.line) assert.ok(Math.min(...drawn.map(q => R.dist(p, q))) < 3, `${p} is too far away`);
});
test('blank paper gives no line', () => assert.equal(read([]).traced.ok, false));

// Follows the moves like the robot, from 0, 0 along x
function drive(moves) {
  let x = 0, y = 0, h = 0;
  for (const [turn, cm] of moves) { h += turn * Math.PI / 180; x += Math.cos(h) * cm; y += Math.sin(h) * cm; }
  return { x, y, h: h * 180 / Math.PI };
}
test('a closed circuit ends where it began, facing the same way', () => {
  for (const name of ['Star track', 'Electronic 1', 'Electronic 2']) {
    const { moves } = plan(seen[name]), end = drive([...moves.moves, [moves.last, 0]]);
    assert.ok(Math.hypot(end.x, end.y) < 3, `${name} ends ${Math.hypot(end.x, end.y)} cm away`);
    assert.equal(((Math.round(end.h) % 360) + 360) % 360, 0);
  }
});
test('there and back ends at the start', () => {
  const { moves } = plan(seen.Snail, true), end = drive(moves.moves);
  assert.ok(Math.hypot(end.x, end.y) < 3);
});
test('scale makes the path larger', () => {
  const l = seen.Snail.traced.line, a = R.makeMoves(l, { closed: false, scale: 3, tol: .45 }), b = R.makeMoves(l, { closed: false, scale: 6, tol: .9 });
  assert.ok(Math.abs(b.lengthCm / a.lengthCm - 2) < .06, `${b.lengthCm / a.lengthCm} times as long`);
});

test('makes links that the robot understands', () => {
  const r = { moves: [[0, 10], [90, 5.5]], last: -90 }, link = (address, tap, watch = 1, smooth = true) => R.robotLink(address, r, 3, true, smooth, 30, 8, watch, [{ cm: 4, letter: 'b' }], tap);
  assert.equal(link('192.168.1.50', 0), 'http://192.168.1.50/path?m=0,10;90,5.5;-90,0&l=3&s=1&v=30&k=8&o=1&a=4,b');
  assert.ok(link('robot', 0, 0).includes('&o=0&a=')); assert.ok(link('robot', 0, 2).includes('&o=1&d=1&a='));
  assert.ok(link('robot', 0, 2, false).includes('&o=1&a='), 'driving with stops cannot go around');
  assert.ok(link('http://192.168.1.50/', 7).endsWith('&a=4,b&go=1&n=7'));
  for (const bad of ['', 'my robot', '1.2.3.4?x', 'a&b']) assert.equal(link(bad, 0), null, bad);
});
test('the links for the robot tests are up to date', () => {
  assert.deepEqual(makeLinks(), JSON.parse(fs.readFileSync(KEEP, 'utf8')), 'If the change is wanted, run: node tests/links.js');
});

// The test drive on the screen: 100 cm straight ahead
const straight = { moves: [[0, 100]], last: 0, track: [[0, 0], [100, 0]], heading: 0 }, how = { pace: 30, smooth: true, sharp: 100 };
const until = (me, x) => { while (!me.done && !me.waiting && me.x < x) me.step(.02); return me; };
test('test drive: battery is faster, resistor slower, and together they cancel out', () => {
  const me = TestDrive.start(straight, [{ cm: 20, letter: 'f' }, { cm: 50, letter: 'r' }, { cm: 70, letter: 'r' }], how);
  assert.equal(until(me, 10).rate, 30); assert.equal(until(me, 30).rate, 45); assert.equal(until(me, 60).rate, 30); assert.equal(until(me, 80).rate, 20);
  const s = a => TestDrive.seconds(straight, a, how);
  assert.ok(s([{ cm: 20, letter: 'f' }]) < s([]) && s([]) < s([{ cm: 20, letter: 'r' }]));
});
test('test drive: speed stays between 10 and 100', () => {
  const many = letter => Array.from({ length: 12 }, (_, i) => ({ cm: i + 1, letter }));
  assert.equal(until(TestDrive.start(straight, many('f'), how), 50).rate, 100);
  assert.equal(until(TestDrive.start(straight, many('r'), how), 50).rate, 10);
});
test('test drive: bulbs switch the lights on and off, and they are off at the end', () => {
  const me = TestDrive.start(straight, [20, 50, 70].map(cm => ({ cm, letter: 'b' })), how);
  assert.equal(until(me, 10).lights, false); assert.equal(until(me, 30).lights, true); assert.equal(until(me, 60).lights, false); assert.equal(until(me, 80).lights, true);
  until(me, 1e9); assert.ok(me.done); assert.equal(me.lights, false);
});
test('test drive: a switch waits until it is told to go on', () => {
  const me = TestDrive.start(straight, [{ cm: 40, letter: 'w' }], how);
  for (let i = 0; i < 5000; i++) me.step(.1);
  assert.ok(me.waiting && !me.done); assert.ok(Math.abs(me.x - 40) < .01);
  me.go(); until(me, 1e9); assert.ok(me.done); assert.ok(Math.abs(me.x - 100) < .01);
});
test('test drive: every example reaches the end of its path', () => {
  for (const name in seen) {
    const { moves, actions } = plan(seen[name]), me = TestDrive.start(moves, actions, how); let waits = 0;
    for (let i = 0; i < 1e5 && !me.done; i++) { me.step(.05); if (me.waiting) { waits++; me.go(); } }
    const end = moves.track[moves.track.length - 1];
    assert.ok(me.done, name); assert.ok(R.dist([me.x, me.y], end) < .01, name);
    assert.equal(waits, actions.filter(a => a.letter === 'w').length);
  }
});

test('page and robot agree on the rules', () => {
  const robot = text('robot.py');
  assert.equal(+robot.match(/^CHANGE = ([\d.]+)/m)[1], TestDrive.CHANGE);
  assert.deepEqual(Object.values(Sheet.LETTERS).sort(), robot.match(/if letter not in \((.*)\)/)[1].match(/\w/g).sort());
});
test('the robot starts with button B unless the page is told otherwise', () => {
  assert.match(text('docs/index.html'), /<select id="begin"><option value="0" selected>When I press B<\/option>/);
});
