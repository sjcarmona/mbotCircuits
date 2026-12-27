"""A pretend mBot2, so that robot.py can be tested on a computer.

It stands in for the cyberpi, mbot2, mbuild and network modules. The wheels react with a delay, the
wheel sensors give whole degrees and every call takes time, as on the real robot. Its clock runs
as fast as the computer allows.
"""
import math
import sys
import types
from pathlib import Path

ROBOT = Path(__file__).resolve().parent.parent / "robot.py"
CIRCUMFERENCE = 20.42  # cm
WIDTH = 11.6           # cm between the wheels
CALL = 0.008           # seconds for one call to the robot


class Robot:
    """loud(t), press(button, t) and gap(robot) say what the robot hears, feels and sees at time t."""

    def __init__(self, loud=None, press=None, gap=None):
        self.loud = loud or (lambda t: 10)
        self.press = press or (lambda button, t: False)
        self.gap = gap or (lambda robot: 300)
        self.t = self.x = self.y = self.heading = self.driven = 0.0
        self.angle, self.speed, self.wanted = [0.0, 0.0], [0.0, 0.0], [0, 0]
        self.trace = []    # (time, x, y, cm driven, lights on)
        self.screen = []
        self.lights = False
        self.program = self._load()

    # ---- the world ----

    def wait(self, seconds):
        steps = max(1, round(seconds / 0.004))
        dt = seconds / steps
        for _ in range(steps):
            for i in (0, 1):
                self.speed[i] += (self.wanted[i] - self.speed[i]) * min(1, dt / 0.12)
                self.angle[i] += self.speed[i] * 6 * dt
            self._roll(self.speed[0] / 60 * CIRCUMFERENCE * dt, -self.speed[1] / 60 * CIRCUMFERENCE * dt)
            self.t += dt
        self.trace.append((self.t, self.x, self.y, self.driven, self.lights))

    def _roll(self, left, right):
        turn = (left - right) / WIDTH
        self.x += math.cos(self.heading + turn / 2) * (left + right) / 2
        self.y += math.sin(self.heading + turn / 2) * (left + right) / 2
        self.heading += turn
        self.driven += abs(left + right) / 2

    def _move(self, left, right):  # the robot's own exact moves
        self.angle[0] += left / CIRCUMFERENCE * 360
        self.angle[1] -= right / CIRCUMFERENCE * 360
        self._roll(left, right)
        self.speed, self.wanted = [0.0, 0.0], [0, 0]

    def _turn(self, degrees, rpm):
        assert type(degrees) is int, "mbot2.turn needs whole degrees"
        arc = math.radians(degrees) * WIDTH / 2
        self._move(arc, -arc)

    def _drive(self, left, right):
        assert abs(left) <= 200 and abs(right) <= 200, "too fast for the motors"
        self.wait(CALL)
        self.wanted = [left, right]

    def _stop(self, port):
        self.wanted = [0, 0]
        self.wait(0.5)

    def _read(self, value):
        self.wait(CALL)
        return value()

    def _light(self, r, g, b):
        self.lights = r + g + b > 0

    # ---- the program ----

    def _load(self):
        names = types.SimpleNamespace
        modules = {name: types.ModuleType(name) for name in ("cyberpi", "mbot2", "mbuild", "network", "time")}
        c, m = modules["cyberpi"], modules["mbot2"]
        c.get_loudness = lambda mode: self._read(lambda: self.loud(self.t))
        c.led = names(on=self._light)
        c.audio = names(play_tone=lambda tone, seconds: self.wait(seconds))
        c.display = names(show_label=lambda text, *more, **others: self.screen.append(text))
        c.controller = names(is_press=lambda button: self._read(lambda: self.press(button, self.t)))
        m.straight = lambda cm, rpm: self._move(cm, cm)
        m.turn = self._turn
        m.EM_get_angle = lambda port: self._read(lambda: int(self.angle[port - 1]))
        m.drive_speed = self._drive
        m.EM_stop = self._stop
        modules["mbuild"].ultrasonic2 = names(get=lambda index: self._read(lambda: self.gap(self)), set_bri=lambda value, which: None)
        modules["time"].sleep = self.wait
        source = ROBOT.read_text(encoding="utf-8")
        start = source.index("\nload_wheels()\nload_path()\n")  # the part below starts the Wi-Fi and never ends
        program = {"open": self._open, "address": "192.168.1.50"}
        self.files = {}
        kept = {name: sys.modules.get(name) for name in modules}
        sys.modules.update(modules)
        try:
            exec(compile(source[:start], str(ROBOT), "exec"), program)
        finally:
            for name, module in kept.items():
                if module is None:
                    del sys.modules[name]
                else:
                    sys.modules[name] = module
        return program

    def _open(self, name, mode="r"):  # files stay in the pretend robot
        robot = self

        class File:
            def __enter__(self):
                return self

            def __exit__(self, *error):
                pass

            def read(self):
                return robot.files[name]

            def write(self, text):
                robot.files[name] = text

        if mode == "r" and name not in self.files:
            raise OSError(name)
        return File()

    # ---- for the tests ----

    def receive(self, request, may_start=True):
        """Hands a web request to the robot. Returns (starts by itself, what the browser gets)."""
        sent = []
        data = [request[i:i + 1024] for i in range(0, len(request), 1024)]
        client = types.SimpleNamespace(settimeout=lambda s: None, recv=lambda n: data.pop(0) if data else b"", sendall=sent.append)
        start = self.program["answer"](client, may_start)
        return start, b"".join(sent).decode()

    def send(self, link, may_start=True):
        return self.receive(("GET " + link + " HTTP/1.1\r\nHost: robot\r\n\r\n").encode(), may_start)

    def drive(self):
        """Presses B: checks the wheels, then drives the path. Returns None, or what went wrong."""
        if not self.program["wheels"]:
            assert self.program["check_wheels"]()
        self.x = self.y = self.heading = self.driven = 0.0
        self.trace.clear()
        problem = self.program["drive_path"]()
        self._stop("all")
        return problem

    def speed_between(self, a, b):
        """Average cm per second from a to b cm of driving."""
        first = next(p for p in self.trace if p[3] >= a)
        last = next(p for p in self.trace if p[3] >= b)
        return (last[3] - first[3]) / (last[0] - first[0])

    def lights_at(self, cm):
        return next(p for p in self.trace if p[3] >= cm)[4]
