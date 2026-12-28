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


class Sprite:
    """Only what the robot's own programs also use."""

    def __init__(self, robot):
        self.content, self.visible = "", True
        robot.sprites.append(self)

    def draw_pixels(self, dots):
        assert len(dots) == 256 and all(type(dot) is int and 0 <= dot <= 0xffffff for dot in dots)
        self.content = dots

    def set_size(self, percent):
        pass

    def move_to(self, x, y):
        assert 0 <= x < 128 and 0 <= y < 128

    def show(self):
        self.visible = True

    def hide(self):
        self.visible = False


class Robot:
    """loud(t), press(button, t) and gap(robot) say what the robot hears, feels and sees at time t.

    things are round obstacles that stand on the floor: (x, y, radius) in cm. closest is how near the
    robot's body came to one of them. Below 0 it bumped into it.
    """

    def __init__(self, loud=None, press=None, gap=None, things=()):
        self.loud = loud or (lambda t: 10)
        self.press = press or (lambda button, t: False)
        self.gap = gap or Robot._see
        self.things, self.closest = things, 999.0
        self.t = self.x = self.y = self.heading = self.driven = 0.0
        self.angle, self.speed, self.wanted = [0.0, 0.0], [0.0, 0.0], [0, 0]
        self.trace = []    # (time, x, y, cm driven, lights on)
        self.screen = []   # every text and face, in order. A face is a tuple of its 256 dots.
        self.sprites = []
        self.joins = 6.0   # when the Wi-Fi works
        self.lights = False
        self.eyes = 40     # brightness of the lights around the distance sensor
        self.blinks = []   # (time, brightness)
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
        for x, y, radius in self.things:
            along = (x - self.x) * math.cos(self.heading) + (y - self.y) * math.sin(self.heading)
            across = (y - self.y) * math.cos(self.heading) - (x - self.x) * math.sin(self.heading)
            away = math.hypot(max(-9 - along, 0, along - 9), max(abs(across) - 8, 0))  # the body is 18 by 16 cm
            self.closest = min(self.closest, away - radius)

    def _see(self):  # the sensor looks ahead, 15 degrees to each side
        gaps = [300]
        for degrees in range(-15, 16, 3):
            a = self.heading + math.radians(degrees)
            x, y = self.x + 9 * math.cos(self.heading), self.y + 9 * math.sin(self.heading)
            for tx, ty, radius in self.things:
                along = (tx - x) * math.cos(a) + (ty - y) * math.sin(a)
                across = (ty - y) * math.cos(a) - (tx - x) * math.sin(a)
                if along > 0 and abs(across) < radius:
                    gaps.append(max(3, along - math.sqrt(radius ** 2 - across ** 2)))
        return min(gaps)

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

    def _eyes(self, brightness, which):
        assert 0 <= brightness <= 100 and which == "all"
        self.wait(CALL)
        self.eyes = brightness
        self.blinks.append((self.t, brightness))

    def _label(self, text, *more, **others):
        assert not any(sprite.visible for sprite in self.sprites), "a face is in the way of the text"
        self.screen.append(text)

    def _render(self):
        self.wait(0.03)
        self.screen += [tuple(sprite.content) for sprite in self.sprites if sprite.visible]

    # ---- the program ----

    def _load(self):
        names = types.SimpleNamespace
        modules = {name: types.ModuleType(name) for name in ("cyberpi", "mbot2", "mbuild", "network", "time")}
        c, m = modules["cyberpi"], modules["mbot2"]
        c.get_loudness = lambda mode: self._read(lambda: self.loud(self.t))
        c.led = names(on=self._light)
        c.audio = names(play_tone=lambda tone, seconds: self.wait(seconds))
        c.display = names(show_label=self._label, clear=lambda: None)
        c.sprite = lambda: Sprite(self)
        c.screen = names(render=self._render)
        c.controller = names(is_press=lambda button: self._read(lambda: self.press(button, self.t)))
        m.straight = lambda cm, rpm: self._move(cm, cm)
        m.turn = self._turn
        m.EM_get_angle = lambda port: self._read(lambda: int(self.angle[port - 1]))
        m.drive_speed = self._drive
        m.EM_stop = self._stop
        modules["mbuild"].ultrasonic2 = names(get=lambda index: self._read(lambda: self.gap(self)), set_bri=self._eyes, get_bri=lambda which: self._read(lambda: self.eyes))
        modules["time"].sleep = self.wait
        c.wifi = names(connect=lambda name, password: None)
        modules["network"].STA_IF = 0
        modules["network"].WLAN = lambda which: names(active=lambda on: None, scan=lambda: self.wait(1) or [], status=lambda: 1, connect=lambda name, password: None,
                                                      ifconfig=lambda: ("192.168.1.50" if self.t >= self.joins else "0.0.0.0",))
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
        self.closest = 999.0
        problem = self.program["drive_path"]()
        self._stop("all")
        return problem

    def face(self, eyes, mouth):
        """What the screen list holds for this face."""
        return tuple(self.program["dots"](eyes, mouth))

    def speed_between(self, a, b):
        """Average cm per second from a to b cm of driving."""
        first = next(p for p in self.trace if p[3] >= a)
        last = next(p for p in self.trace if p[3] >= b)
        return (last[3] - first[3]) / (last[0] - first[0])

    def lights_at(self, cm):
        return next(p for p in self.trace if p[3] >= cm)[4]
