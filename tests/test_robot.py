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
        self.assertEqual(read(self.good), ([(0, 25.2), (89, 38.5), (90, 0)], 2, True, 30, 8, True, [(20, "b"), (55.5, "w")], False))
        self.assertEqual(read("/path?m=0,10&l=1"), ([(0, 10)], 1, False, 30, 5, False, [], False))  # from an older page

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
            "smoothness": "m=0,10&l=1&k=0", "style": "m=0,10&l=1&s=2", "obstacles": "m=0,10&l=1&o=yes", "around": "m=0,10&l=1&d=2",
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
                before = {k: robot.program[k] for k in ("path", "laps", "smooth", "pace", "look_cm", "watch", "actions", "around")}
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
        self.assertLess(max(p[1] for p in robot.trace if p[0] < 20), 51)
        self.assertGreater(robot.x, 145)

    def test_blinks_its_eyes_at_an_obstacle(self):
        for smooth in (0, 1):
            for symbols, after in (("", 40), ("&a=20,b", 100), ("&a=20,b;30,b", 0)):  # no bulb, lights on, lights off again
                for stop in (False, True):  # the obstacle goes away, or someone presses A
                    with self.subTest(smooth=smooth, symbols=symbols, stop=stop):
                        robot = Robot(gap=lambda r: max(4, 60 - r.x - 9) if r.t < 20 else 300, press=lambda button, t: stop and button == "a" and t > 15)
                        robot.send((LINE % smooth).replace("&a=", symbols))
                        robot.drive()
                        times = [t for t, brightness in robot.blinks if 10 < t < 15]
                        values = [brightness for t, brightness in robot.blinks if 10 < t < 15]
                        self.assertGreater(len(values), 9)
                        self.assertTrue(all(a != b for a, b in zip(values, values[1:])))
                        self.assertTrue(all(0.25 < b - a < 0.5 for a, b in zip(times, times[1:])))
                        self.assertEqual(robot.eyes, after)

    def test_does_not_blink_without_an_obstacle(self):
        robot = Robot()
        robot.send(SQUARE % 1)
        robot.drive()
        self.assertEqual(robot.blinks, [])

    def test_drives_on_when_the_eyes_do_not_answer(self):
        robot = Robot(gap=lambda r: max(4, 60 - r.x - 9) if r.t < 20 else 300)

        def broken(*anything):
            raise OSError("no answer")
        sensor = robot.program["mbuild"].ultrasonic2
        sensor.set_bri = sensor.get_bri = broken
        robot.send((LINE % 1).replace("&a=", ""))
        self.assertIsNone(robot.drive())
        self.assertGreater(robot.x, 145)


class GoingAround(unittest.TestCase):
    CIRCLE = "/path?m=0,20" + ";30,20" * 11 + ";30,0&l=%d&s=1&v=30&k=8&o=1&d=1"

    def check(self, link, things, end, **world):
        robot = Robot(things=things, **world)
        robot.send(link)
        problem = robot.drive()
        self.assertIsNone(problem)
        self.assertGreater(robot.closest, 0, "bumped into it")
        self.assertLess(math.dist((robot.x, robot.y), end), 4)
        return robot

    def test_drives_around_something_on_a_straight_line(self):
        for pace in (30, 80):
            for radius in (2, 5, 10):
                for across in (-4, 0, 4):
                    with self.subTest(pace=pace, radius=radius, across=across):
                        self.check("/path?m=0,250&l=1&s=1&v=%d&k=8&o=1&d=1" % pace, [(100, across, radius)], (250, 0))

    def test_backs_up_10_cm_and_turns_90_degrees(self):
        robot = Robot(things=[(100, 0, 5)])
        robot.send("/path?m=0,250&l=1&s=1&v=30&k=8&o=1&d=1")
        robot.program["check_wheels"]()
        turns = []
        turn = robot.program["mbot2"].turn
        robot.program["mbot2"].turn = lambda degrees, rpm: (turns.append((robot.x, degrees)), turn(degrees, rpm))
        robot.drive()
        x, degrees = turns[0]
        self.assertAlmostEqual(abs(degrees), 90, delta=2)
        self.assertAlmostEqual(max(p[1] for p in robot.trace if p[1] < x + 20 and abs(p[2]) < 1) - x, 10, delta=1.5)

    def test_goes_back_to_a_curved_line(self):
        for laps in (1, 2):
            points = ideal([(0, 20)] + [(30, 20)] * 11)
            for part in (0.3, 0.5, 0.7):
                x, y = points[int(len(points) * part)]
                with self.subTest(laps=laps, part=part):
                    self.check(self.CIRCLE % laps, [(x, y, 5)], (0, 0))

    def test_takes_the_other_side_when_one_is_blocked(self):
        for wall in (-45, 45):
            with self.subTest(wall=wall):
                robot = self.check("/path?m=0,250&l=1&s=1&v=30&k=8&o=1&d=1", [(100, 0, 5)] + [(x, wall, 6) for x in range(40, 180, 10)], (250, 0))
                self.assertGreater(-wall * sum(p[2] for p in robot.trace), 0)

    def test_waits_when_the_line_ends_at_the_obstacle(self):
        robot = Robot(gap=lambda r: max(4, 100 - r.x - 9) if r.t < 30 else 300)
        robot.send("/path?m=0,110&l=1&s=1&v=30&k=8&o=1&d=1")
        self.assertIsNone(robot.drive())
        self.assertLess(max(abs(p[2]) for p in robot.trace), 2)

    def test_gives_up_at_a_wall(self):
        robot = Robot(things=[(100, y, 6) for y in range(-200, 201, 10)])
        robot.send("/path?m=0,250&l=1&s=1&v=30&k=8&o=1&d=1")
        self.assertIn("No way", robot.drive())
        self.assertGreater(robot.closest, 0)

    def test_button_a_stops_on_the_way_around(self):
        for moment in range(10, 24, 2):
            robot = Robot(things=[(100, 0, 5)], press=lambda button, t: button == "a" and t > moment)
            robot.send("/path?m=0,250&l=1&s=1&v=30&k=8&o=1&d=1")
            self.assertEqual(robot.drive(), "Stopped")
            self.assertLess(robot.t, moment + 3)

    def test_symbols_on_the_missed_part_still_work(self):
        robot = Robot(things=[(100, 0, 5)])
        robot.send("/path?m=0,250&l=1&s=1&v=30&k=8&o=1&d=1&a=100,b")
        self.assertIsNone(robot.drive())
        self.assertTrue(robot.trace[-20][4])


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


class Faces(unittest.TestCase):
    def play(self, link, **world):
        """Presses B with a path loaded and returns the robot, with only what the screen showed from then on."""
        robot = Robot(**world)
        self.assertIn("received", robot.send(link)[1])
        robot.program["use_wheels"](20.42 / 360, -20.42 / 360, 11.6)
        robot.screen.clear()
        robot.program["run_path"]()
        return robot

    def test_happy_while_driving_and_laughing_at_the_end(self):
        for smooth in (0, 1):
            robot = self.play(SQUARE % smooth)
            self.assertEqual(robot.screen, [robot.face("open", "tongue"), robot.face("glad", "laugh")])
            robot.program["ready"]()
            self.assertEqual(robot.screen[-1], robot.face("wink", "smile"))

    def test_surprised_and_blinking_at_an_obstacle(self):
        robot = self.play((LINE % 1).replace("&a=", ""), gap=lambda r: max(4, 60 - r.x - 9) if r.t < 20 else 300)
        first = robot.screen.index(robot.face("wide", "round"))
        self.assertEqual(robot.screen[first:first + 4], [robot.face("wide", "round"), robot.face("shut", "round")] * 2)
        self.assertEqual(robot.screen[-2:], [robot.face("open", "tongue"), robot.face("glad", "laugh")])

    def test_waits_quietly_at_a_switch(self):
        robot = self.play(LINE % 1 + "60,w", loud=lambda t: 90 if t > 25 else 10)
        self.assertEqual(robot.screen, [robot.face("open", "tongue"), robot.face("listen", "small"), robot.face("open", "tongue"), robot.face("glad", "laugh")])

    def test_does_not_laugh_when_it_is_stopped(self):
        for smooth in (0, 1):
            robot = self.play(SQUARE % smooth, press=lambda button, t: button == "a" and t > 8)
            self.assertEqual(robot.screen[-1], robot.face("open", "flat"))

    def test_wakes_up_while_connecting(self):
        robot = Robot()
        self.assertEqual(robot.program["connect"](), "192.168.1.50")
        self.assertEqual(robot.screen[:4], [robot.face("shut", "flat"), robot.face("half", "round"), robot.face("half", "flat"), robot.face("open", "smile")])
        slow = Robot()
        slow.joins = 30
        slow.program["connect"]()
        self.assertIn(slow.face("open", "sad"), slow.screen)

    def test_shows_no_text_by_default(self):
        robot = Robot()
        robot.program["address"] = robot.program["connect"]()
        robot.program["ready"]()
        robot.send(SQUARE % 1)
        robot.program["count_down"]()
        robot.program["run_path"]()
        robot.program["check_again"]()
        self.assertFalse([shown for shown in robot.screen if isinstance(shown, str)])

    def test_every_state_has_a_good_picture(self):
        robot = Robot()
        for eyes in robot.program["EYES"]:
            for mouth in robot.program["MOUTHS"]:
                self.assertEqual(len(robot.face(eyes, mouth)), 256)
        for rows in list(robot.program["EYES"].values()) + list(robot.program["MOUTHS"].values()):
            self.assertEqual({len(row) for row in rows}, {10})

    def test_shows_text_when_it_cannot_draw(self):
        robot = Robot()
        robot.program["cyberpi"].sprite = None
        robot.send(SQUARE % 1)
        robot.program["use_wheels"](20.42 / 360, -20.42 / 360, 11.6)
        robot.program["run_path"]()
        self.assertEqual(robot.screen[-2:], ["Driving\nA = stop", "Done"])


class Text(unittest.TestCase):
    """The joystick switches between faces and text."""

    def test_joystick_up_shows_the_address_and_up_again_the_face(self):
        robot = Robot(press=lambda button, t: button == "up" and (1 < t < 2 or 3 < t < 4))
        robot.program["ready"]()
        robot.program["pause"](2.5)
        self.assertEqual(robot.screen, [robot.face("up", "flat"), "192.168.1.50\nNo path yet"])
        robot.program["pause"](2)
        self.assertEqual(robot.screen[-1], robot.face("up", "flat"))

    def test_text_stays_on_for_the_whole_drive(self):
        robot = Robot()
        robot.send(LINE % 1 + "60,w")
        robot.loud = lambda t: 90 if t > 30 else 10
        robot.program["use_wheels"](20.42 / 360, -20.42 / 360, 11.6)
        robot.program["verbose"] = True
        robot.screen.clear()
        robot.program["run_path"]()
        self.assertEqual(robot.screen, ["Driving\nA = stop", "Clap or B\n= go on\nA = stop", "Driving\nA = stop", "Done"])

    def test_works_while_waiting_at_an_obstacle_and_a_switch(self):
        for link, world, words in (((LINE % 1).replace("&a=", ""), {"gap": lambda r: max(4, 60 - r.x - 9) if r.t < 25 else 300}, "Obstacle"), (LINE % 1 + "60,w", {"loud": lambda t: 90 if t > 25 else 10}, "Clap or B")):
            robot = Robot(press=lambda button, t: button == "up" and 20 < t < 21, **world)
            robot.send(link)
            robot.program["use_wheels"](20.42 / 360, -20.42 / 360, 11.6)
            robot.program["run_path"]()
            texts = [shown for shown in robot.screen if isinstance(shown, str)]
            self.assertTrue(texts[0].startswith(words), texts)

    def test_shows_what_went_wrong_afterwards(self):
        robot = Robot()
        robot.send(SQUARE % 1)
        robot.program["drive_path"] = lambda: "Lost the path"
        robot.program["run_path"]()
        self.assertEqual(robot.screen[-1], robot.face("lost", "sad"))
        robot.program["verbose"] = True
        robot.program["ready"]()
        self.assertEqual(robot.screen[-1], "192.168.1.50\nLost the path\nPress B")
        robot.send(SQUARE % 1)  # a new path is a new start
        self.assertIn("Path ready", robot.screen[-1])

    def test_shows_the_wifi_details_while_connecting(self):
        robot = Robot()
        robot.program["verbose"] = True
        robot.program["connect"]()
        self.assertIn("your network name", robot.screen[-1])
        self.assertNotIn(robot.program["WIFI_PASSWORD"], "".join(robot.screen))


if __name__ == "__main__":
    unittest.main()
