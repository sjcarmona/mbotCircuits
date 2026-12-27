// The test drive on the screen: where the robot is, how fast it drives, whether its lights are on and when it waits.
// It follows the same rules for the symbols as robot.py (see do_actions and change_speed there).
(function (root) {
'use strict';
const CHANGE = 1.5;               // as in robot.py
const CM_PER_TURN = 20.4;         // one turn of a wheel moves the robot this far
const SPIN = 100, BLEND = 400;    // degrees per second when turning on the spot, and for the small bends of smooth driving

// r: the result of makeMoves. actions: [{ cm, letter }] in driving order. smooth and sharp as in drive_smooth.
function start(r, actions, { pace, smooth, sharp }) {
  const due = actions.slice(), moves = r.last ? [...r.moves, [r.last, 0]] : r.moves;
  let i = 0, turned = 0, along = 0, driven = 0, before = 0, steps = 0; // before: cm driven in the moves that are finished
  const me = { x: r.track[0][0], y: r.track[0][1], heading: r.heading, rate: pace, lights: false, waiting: false, done: false, step, go };

  function act(letter) {
    if (letter === 'b') me.lights = !me.lights;
    else if (letter === 'w') me.waiting = true;
    else {
      const s = letter === 'f' ? 1 : -1;
      if (s > 0 ? me.rate < 100 : me.rate > 10) { steps += s; me.rate = Math.max(10, Math.min(100, Math.floor(pace * CHANGE ** steps + .5))); }
    }
  }
  function go() { me.waiting = false; }
  // Moves on by some seconds. It stops early at a switch, until go() is called.
  function step(seconds) {
    while (!me.done && !me.waiting) {
      if (due.length && driven >= due[0].cm - 1e-6) { act(due.shift().letter); continue; }
      if (i === moves.length) { // symbols right at the end still work
        if (due.length) act(due.shift().letter); else { me.done = true; me.lights = false; }
        continue;
      }
      if (seconds <= 0) return;
      const [turn, cm] = moves[i];
      if (Math.abs(turn) > turned) {
        const speed = smooth && cm && Math.abs(turn) <= sharp ? BLEND : SPIN, d = Math.min(Math.abs(turn) - turned, seconds * speed);
        turned += d; seconds -= d / speed; me.heading += Math.sign(turn) * d;
        if (Math.abs(turn) - turned < 1e-9) turned = Math.abs(turn);
      } else if (cm - along > 1e-9) {
        const speed = me.rate / 60 * CM_PER_TURN, d = Math.min(cm - along, seconds * speed, due.length ? Math.max(1e-6, due[0].cm - driven) : Infinity);
        along += d; seconds -= d / speed; driven = before + along;
        const [a, b] = [r.track[i], r.track[i + 1]], k = along / cm;
        me.x = a[0] + (b[0] - a[0]) * k; me.y = a[1] + (b[1] - a[1]) * k;
      } else { before += cm; driven = before; i++; turned = along = 0; }
    }
  }
  return me;
}
// How long the whole drive takes, without the waiting at switches
function seconds(r, actions, o) {
  const me = start(r, actions, o); let t = 0;
  while (!me.done && t < 3600) { me.step(.05); me.go(); t += .05; }
  return t;
}
root.TestDrive = { start, seconds, CHANGE };
})(typeof window === 'undefined' ? globalThis : window);
