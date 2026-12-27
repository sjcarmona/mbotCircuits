"""Tests for the robot program. Run them with: python3 -m unittest discover tests"""
import json
import math
import unittest
from pathlib import Path

from robot_sim import Robot

LINKS = json.loads((Path(__file__).parent / "links.json").read_text(encoding="utf-8"))
SQUARE = "/path?m=0,40;90,40;90,40;90,40;90,0&l=1&s=%d&v=30&k=8&o=1"
LINE = "/path?m=0,150&l=1&s=%d&v=30&k=8&o=1&a="


def ideal(moves):
    """The path as points, 1 cm apart or closer."""
    x = y = heading = 0.0
    points = [(x, y)]
    for turn, cm in moves:
        heading += math.radians(turn)
        n = max(1, math.ceil(cm))
        points += [(x + math.cos(heading) * cm * i / n, y + math.sin(heading) * cm * i / n) for i in range(1, n + 1)]
        x, y = points[-1]
    return points


class Links(unittest.TestCase):
    good = "/path?m=0,25.2;89,38.5;90,0&l=2&s=1&v=30&k=8&o=1&a=20,b;55.5,w"

    def test_reads_a_good_link(self):
        read = Robot().program["read_path"]
        self.assertEqual(read(self.good), ([(0, 25.2), (89, 38.5), (90, 0)], 2, True, 30, 8, True, [(20, "b"), (55.5, "w")]))
        self.assertEqual(read("/path?m=0,10&l=1"), ([(0, 10)], 1, False, 30, 5, False, []))  # from an older page

    def test_reads_all_links_from_the_page(self):
        read = Robot().program["read_path"]
        for name, link in LINKS.items():
            with self.subTest(name):
                read(link[link.index("/path"):])

    def test_refuses_bad_links(self):
        bad = {
            "not a number": "m=0,nan&l=1", "endless": "m=0,inf&l=1", "minus endless": "m=0,-inf&l=1",
            "backwards": "m=0,-5&l=1", "too far": "m=0,1000.5&l=1", "words": "m=0,far&l=1",
            "turns too much": "m=361,10&l=1", "turn is not whole": "m=1.5,10&l=1", "turn is nan": "m=nan,10&l=1",
            "goes nowhere": "m=0,0;90,0&l=1", "no moves": "m=&l=1", "moves missing": "l=1", "half a move": "m=0,10;5&l=1", "three parts": "m=0,10,5&l=1",
            "laps missing": "m=0,10", "no laps": "m=0,10&l=0", "too many laps": "m=0,10&l=11",
            "too slow": "m=0,10&l=1&v=9", "too fast": "m=0,10&l=1&v=101", "speed is nan": "m=0,10&l=1&v=nan",
            "smoothness": "m=0,10&l=1&k=0", "style": "m=0,10&l=1&s=2", "obstacles": "m=0,10&l=1&o=yes",
            "unknown symbol": "m=0,10&l=1&a=5,x", "no symbol": "m=0,10&l=1&a=5,", "two letters": "m=0,10&l=1&a=5,br", "symbol without place": "m=0,10&l=1&a=b",
            "symbol before the start": "m=0,10&l=1&a=-1,b", "symbol after the end": "m=0,10&l=1&a=11.5,b",
            "symbol at nan": "m=0,10&l=1&a=nan,b", "symbol at inf": "m=0,10&l=1&a=inf,b",
            "empty symbols": "m=0,10&l=1&a=", "too many symbols": "m=0,10&l=1&a=" + ";".join(["5,b"] * 101),
            "no value": "m=0,10&l=1&s", "nothing": "",
        }
        for name, link in bad.items():
            with self.subTest(name):
                robot = Robot()
                robot.send(self.good)
                before = {k: robot.program[k] for k in ("path", "laps", "smooth", "pace", "look_cm", "watch", "actions")}
                start, page = robot.send("/path?" + link + "&go=1&n=5")
                self.assertFalse(start)
                self.assertIn("could not read", page)
                self.assertEqual(before, {k: robot.program[k] for k in before})  # the old path is still there
                self.assertEqual(robot.files["path.txt"], self.good)

    def test_refuses_a_link_that_was_cut_off(self):
        robot = Robot()
        link = "/path?m=" + ";".join(["0,10"] * 1500) + "&l=1&a=" + ";".join(["5,b"] * 900)
        start, page = robot.send(link)
        self.assertIn("could not read", page)
        self.assertEqual(robot.program["path"], [])

    def test_keeps_the_last_path_when_switched_off(self):
        robot = Robot()
        robot.send(self.good)
        again = Robot()
        again.files = robot.files
        again.program["load_path"]()
        self.assertEqual(again.program["path"], robot.program["path"])
        again.files = {"path.txt": "/path?m=0,nan&l=1"}
        again.program["load_path"]()  # a broken file is ignored
        self.assertEqual(again.program["path"], robot.program["path"])


class Starting(unittest.TestCase):
    def test_waits_for_button_b(self):
        self.assertFalse(Robot().send(SQUARE % 1)[0])

    def test_starts_by_itself_once_for_each_tap(self):
        robot = Robot()
        self.assertTrue(robot.send(SQUARE % 1 + "&go=1&n=1")[0])
        self.assertFalse(robot.send(SQUARE % 1 + "&go=1&n=1")[0])  # the browser loaded the page again
        self.assertTrue(robot.send(SQUARE % 1 + "&go=1&n=2")[0])

    def test_does_not_start_after_waiting_in_line(self):
        self.assertFalse(Robot().send(SQUARE % 1 + "&go=1&n=1", may_start=False)[0])

    def test_button_a_cancels_the_countdown(self):
        self.assertTrue(Robot().program["count_down"]())
        self.assertFalse(Robot(press=lambda button, t: button == "a" and t > 1).program["count_down"]())


class Driving(unittest.TestCase):
    def test_follows_the_path_and_ends_in_the_right_place(self):
        links = {"square": SQUARE % 1, "square with stops": SQUARE % 0}
        links.update({name: link[link.index("/path"):] for name, link in LINKS.items()})
        for name, link in links.items():
            with self.subTest(name):
                robot = Robot(loud=lambda t: 90 if t % 3 > 2.8 else 10)  # claps, for the switches
                robot.send(link)
                self.assertIsNone(robot.drive())
                points = ideal(robot.program["path"])
                far = max(min(math.dist(p[1:3], q) for q in points) for p in robot.trace[::10])
                self.assertLess(far, 3)
                self.assertLess(math.dist((robot.x, robot.y), points[-1]), 2)

    def test_button_a_stops(self):
        for smooth in (0, 1):
            robot = Robot(press=lambda button, t: button == "a" and t > 8)
            robot.send(SQUARE % smooth)
            robot.drive()
            self.assertLess(robot.driven, 100)

    def test_waits_for_an_obstacle(self):
        # Something stands 60 cm ahead, and goes away after 20 seconds
        robot = Robot(gap=lambda r: max(4, 60 - r.x - 9) if r.t < 20 else 300)
        robot.send(LINE % 1 + "149,b")
        self.assertIsNone(robot.drive())
        self.assertTrue(any("Obstacle" in text for text in robot.screen))
        self.assertLess(max(p[1] for p in robot.trace if p[0] < 20), 51)
        self.assertGreater(robot.x, 145)


class Symbols(unittest.TestCase):
    def run_line(self, symbols, **world):
        """One drive with stops and one smooth drive along 150 cm."""
        robots = [Robot(**world), Robot(**world)]
        for smooth, robot in enumerate(robots):
            robot.send(LINE % smooth + symbols)
            self.assertIsNone(robot.drive())
        return robots

    def test_battery_and_resistor_change_the_speed_and_cancel_out(self):
        for robot in self.run_line("30,f;70,r;100,r"):
            normal = robot.speed_between(10, 28)
            self.assertAlmostEqual(robot.speed_between(40, 68) / normal, 1.5, delta=0.15)
            self.assertAlmostEqual(robot.speed_between(80, 98) / normal, 1, delta=0.1)
            self.assertAlmostEqual(robot.speed_between(110, 140) / normal, 1 / 1.5, delta=0.1)

    def test_bulbs_switch_the_lights_on_and_off(self):
        for robot in self.run_line("30,b;70,b;100,b"):
            self.assertEqual([robot.lights_at(cm) for cm in (20, 50, 85, 120)], [False, True, False, True])

    def test_a_switch_waits_for_a_clap_or_button_b(self):
        for world in ({"loud": lambda t: 90 if t > 25 else 10}, {"press": lambda button, t: button == "b" and t > 25}):
            for robot in self.run_line("60,w", **world):
                waited = [p for p in robot.trace if 15 < p[0] < 25]
                self.assertLess(max(p[3] for p in waited) - min(p[3] for p in waited), 1)
                self.assertAlmostEqual(waited[-1][3], 60, delta=4)


if __name__ == "__main__":
    unittest.main()
