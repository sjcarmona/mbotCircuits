# mBot2 path receiver. Upload once, then send drawings from the web page.
# Button B = drive the path (or let the web page start it). Button A = stop. Joystick down = check the wheels again.
# The screen shows faces. Joystick up = text instead (such as the robot's address), up again = faces.
import cyberpi, mbot2, mbuild, time, math, gc, network, socket

WIFI_NAME = "your network name"
WIFI_PASSWORD = "your password"
SPEED = 30      # wheel speed in RPM for turns and the wheel check
NOSE = 9        # cm from the wheels to the distance sensor
CHANGE = 1.5    # a battery makes it this many times faster, a resistor this many times slower
MOST = 100      # the most symbols it accepts in one path
LOUD = 70       # a noise at least this loud (0 to 100) works like button B at a switch
LOOK = 5        # smooth driving aims this many cm ahead (more when fast)

path = []       # (degrees to turn, cm to drive)
laps = 1
smooth = False
pace = SPEED    # driving speed, chosen on the web page
look_cm = LOOK  # smoothness, chosen on the web page: how many cm to aim ahead
started = []    # automatic starts already done, so that reloading a web page does not repeat one
watch = False   # stop for obstacles, chosen on the web page
around = False  # drive around them instead of waiting, only with smooth driving
spot = [0.0, 0.0, 0.0]  # where the robot is in smooth driving: x, y in cm, and heading
seen = (0, 0)   # the wheel angles when spot was last worked out
actions = []    # (cm along the path, letter), from the symbols drawn next to the line
due = []        # the actions still to come in this drive
rate = SPEED    # the speed right now: pace, changed by the batteries and resistors so far
steps = 0       # batteries minus resistors so far
lights = False  # are the lights on?
wheels = None   # cm per degree of the left and right wheel, and cm between the wheels
WHEEL_FILE = "wheels.txt"  # all three files are kept on the robot
PATH_FILE = "path.txt"
WIFI_FILE = "wifi.txt"


# ---- The screen: a face, or text after pushing the joystick up ----

# Every face is a yellow circle of 16 by 16 dots with these eyes and mouth. k = black, w = white, r = red.
EYES = {
    "open": (".kk....kk.", ".kk....kk.", ".kk....kk."),
    "wide": ("kkkk..kkkk", "kwwk..kwwk", "kkkk..kkkk"),
    "half": ("kkkk..kkkk", ".kk....kk.", ".........."),
    "wink": (".kk.......", ".kk...kkkk", ".kk......."),
    "up": ("wkkw..wkkw", "wkkw..wkkw", "wwww..wwww"),
    "down": ("wwww..wwww", "wkkw..wkkw", "wkkw..wkkw"),
    "side": ("wwkk..wwkk", "wwkk..wwkk", "wwkk..wwkk"),
    "listen": (".kk...kk..", ".kk...kk..", ".kk...kk.."),
    "shut": ("..........", "kkkk..kkkk", ".........."),
    "glad": (".kk....kk.", "k..k..k..k", ".........."),
    "lost": ("k.k....k.k", ".k......k.", "k.k....k.k"),
}
MOUTHS = {
    "tongue": ("k........k", ".kkkkkkkk.", "....rrrr..", "....rrrr..", ".....rr..."),
    "smile": ("..........", "k........k", ".kk....kk.", "...kkkk..."),
    "round": ("....kk....", "...k..k...", "...k..k...", "....kk...."),
    "small": ("..........", "..kkkk....", "..........", ".........."),
    "flat": ("..........", "..kkkkkk..", "..........", ".........."),
    "laugh": ("kkkkkkkkkk", "krrrrrrrrk", ".krrrrrrk.", "..kkkkkk.."),
    "sad": ("..........", "...kkkk...", ".kk....kk.", "k........k"),
}
# This big ear goes on the right of the face when it listens. y = yellow, p = pink, o = brown.
EAR = (".ppp.", "ppppp", "ppoop", "pooop", "poppp", "pooop", "ppoop", "pppp.", ".pp..")
COLORS = {"y": 0xffd21f, "p": 0xff9a76, "o": 0x7a2e10, "k": 0x000000, "w": 0xffffff, "r": 0xff0000}
NOTHING = 0x111111  # the robot leaves dots of this color out
WAKING = (("shut", "flat"), ("half", "round"), ("half", "flat"), ("open", "smile"))
verbose = False     # True = text instead of faces
was_up = False      # was the joystick up when last checked?
scene = None        # eyes, mouth and text for what the robot is doing now
shown = None        # what is on the screen: (eyes, mouth), or a text
sprite = None       # the face, made when first needed
trouble = ""        # what went wrong in the last drive or wheel check


def dots(eyes, mouth):
    # The 256 dots of a face, row by row. With an ear, the face is smaller and further left.
    ear = eyes == "listen"
    left, middle, size = (1, 12, 160) if ear else (3, 15, 250)
    rows = {5 + i: row for i, row in enumerate(EYES[eyes])}
    rows.update({9 + i: row for i, row in enumerate(MOUTHS[mouth])})
    picture = []
    for y in range(16):
        for x in range(16):
            mark = rows[y][x - left] if y in rows and left <= x < left + 10 else "."
            if ear and x > 10 and 3 <= y < 12 and EAR[y - 3][x - 11] != ".":
                mark = EAR[y - 3][x - 11]
            if mark == "." and (2 * x - middle) ** 2 + (2 * y - 15) ** 2 < size:
                mark = "y"
            picture.append(COLORS.get(mark, NOTHING))
    return picture


def show(eyes, mouth, text):
    global scene
    scene = (eyes, mouth, text)
    draw()


def draw():
    global shown, sprite
    eyes, mouth, text = scene
    if not verbose:
        if shown == (eyes, mouth):
            return
        try:
            if not sprite:
                sprite = cyberpi.sprite()
            if not isinstance(shown, tuple):
                cyberpi.display.clear()
            sprite.draw_pixels(dots(eyes, mouth))
            sprite.set_size(600)
            sprite.move_to(64, 64)
            sprite.show()
            cyberpi.screen.render()
            shown = (eyes, mouth)
            return
        except Exception:
            pass  # it cannot draw, so it shows the text
    if shown == text:
        return
    if sprite:
        sprite.hide()
        cyberpi.screen.render()
    cyberpi.display.show_label(text, 16, "center", index=0)
    shown = text


def check_joystick():
    # Joystick up switches between faces and text
    global verbose, was_up
    up = cyberpi.controller.is_press("up")
    if up and not was_up:
        verbose = not verbose
        draw()
    was_up = up


def pause(seconds):
    for i in range(int(seconds * 10)):
        check_joystick()
        time.sleep(0.1)


def happy_face():
    show("open", "tongue", "Driving\nA = stop")


def ready():
    note = "\n" + trouble if trouble else ""
    if path:
        show("wink", "smile", address + (note or "\nPath ready\nSpeed " + str(pace)) + "\nPress B")
    else:
        show("up", "flat", address + (note or "\nNo path yet"))


def read_path(link):
    # The link looks like /path?m=0,25.2;89,38.5;90,0&l=2&s=1&v=30&k=8&o=1&a=20,b;55.5,w
    # m = moves, l = laps, s = 1 for smooth driving, v = speed, k = smoothness,
    # o = 1 to stop for obstacles, d = 1 to drive around them, a = symbols: cm along the path, and b, r, f or w (see do_actions)
    # It may also end in &go=1&n=123 to start by itself (see start_code)
    # Raises an error if anything is missing, unknown or out of range, so that a broken link never drives the robot
    parts = {}
    for item in link.split("?")[1].split("&"):
        name, value = item.split("=")
        parts[name] = value
    moves = []
    for move in parts["m"].split(";"):
        turn, cm = move.split(",")
        moves.append((whole(turn, -360, 360), number(cm, 0, 1000)))
    total = sum([cm for turn, cm in moves])
    if total < 1:
        raise ValueError("no distance")
    symbols = []
    if "a" in parts:
        for symbol in parts["a"].split(";"):
            cm, letter = symbol.split(",")
            if letter not in ("b", "r", "f", "w"):
                raise ValueError("symbol")
            symbols.append((number(cm, 0, total + 1), letter))  # 1 cm more, because the page rounds
    if len(symbols) > MOST:
        raise ValueError("too many symbols")
    return (moves, whole(parts["l"], 1, 10), whole(parts.get("s", "0"), 0, 1) == 1, whole(parts.get("v", SPEED), 10, 100),
            whole(parts.get("k", LOOK), 3, 20), whole(parts.get("o", "0"), 0, 1) == 1, symbols, whole(parts.get("d", "0"), 0, 1) == 1)


def number(text, low, high):
    value = float(text)
    if not low <= value <= high:  # this also refuses "nan", which is not a number but passes float()
        raise ValueError("out of range")
    return value


def whole(text, low, high):
    value = int(text)
    if not low <= value <= high:
        raise ValueError("out of range")
    return value


def start_code(link):
    # The number n, new for each tap on the page, or None if button B should start the path
    items = link.split("&")
    if "go=1" in items:
        for item in items:
            if item.startswith("n="):
                return item
    return None


def save_path(link):
    try:
        with open(PATH_FILE, "w") as f:
            f.write(link)
    except OSError:
        pass  # not saved, but it can still be driven now


def load_path():
    # The last path received, so that it survives switching off
    global path, laps, smooth, pace, look_cm, watch, actions, around
    try:
        with open(PATH_FILE) as f:
            link = f.read()
        path, laps, smooth, pace, look_cm, watch, actions, around = read_path(link)
        started.append(start_code(link))
    except (OSError, ValueError, KeyError, IndexError):
        pass  # nothing saved yet


# ---- Obstacles, seen by the distance sensor at the front ----

def look_ahead():
    # How many cm away something is, or None if nothing is close
    if watch:
        gap = mbuild.ultrasonic2.get(1)
        if gap < 10 + rate / 5:
            return gap
    return None


def on_path(points, at, end, x, y):
    # Is the place x, y close to the next 40 cm or so of the path?
    n = len(points) - 1
    for i in range(at, min(at + 40, end) + 1):
        p = points[i % n] if i < end else points[n]
        if (p[0] - x) ** 2 + (p[1] - y) ** 2 < 10 ** 2:
            return True
    return False


def wait_until_clear():
    # Blinks the eyes until the way is clear. Returns False if button A is pressed.
    mbot2.drive_speed(0, 0)
    before = eye_light()
    clear = blink_until_clear()
    set_eyes(before)
    return clear


def blink_until_clear():
    cyberpi.audio.play_tone(400, 0.2)
    clear = count = 0
    while clear < 10:  # clear for one second
        if count % 3 == 0:  # change about three times a second
            set_eyes(100 if count % 6 else 0)
            show("shut" if count % 6 else "wide", "round", "Obstacle\nA = stop")
        count = count + 1
        check_joystick()
        if cyberpi.controller.is_press("a"):
            return False
        clear = clear + 1 if mbuild.ultrasonic2.get(1) > 13 + rate / 5 else 0
        time.sleep(0.1)
    happy_face()
    return True


# ---- Driving around an obstacle: back 10 cm, turn 90 degrees, go past it and back to the line ----

class GiveUp(Exception):
    pass


def where_am_i():
    # Works out the new place from how far each wheel turned
    global seen
    left_cm, right_cm, width = wheels
    now = wheel_angles()
    dl = (now[0] - seen[0]) * left_cm
    dr = (now[1] - seen[1]) * right_cm
    seen = now
    turned = (dl - dr) / width
    spot[0] = spot[0] + math.cos(spot[2] + turned / 2) * (dl + dr) / 2
    spot[1] = spot[1] + math.sin(spot[2] + turned / 2) * (dl + dr) / 2
    spot[2] = spot[2] + turned


def face_to(direction):
    # Turns on the spot, the short way
    if cyberpi.controller.is_press("a"):
        raise GiveUp("Stopped")
    degrees = int(round((math.degrees(direction - spot[2]) + 180) % 360 - 180))
    if degrees:
        mbot2.turn(degrees, SPEED)
        time.sleep(0.3)
    where_am_i()


def roll(cm):
    # Drives straight, or back if cm is negative. Returns False if something is in the way.
    x, y, heading = spot
    way = 1 if cm > 0 else -1
    count = 0
    free = True
    while free:
        if cyberpi.controller.is_press("a"):
            mbot2.EM_stop("all")
            raise GiveUp("Stopped")
        where_am_i()
        to_go = abs(cm) - way * ((spot[0] - x) * math.cos(heading) + (spot[1] - y) * math.sin(heading))
        if to_go < 0.3:
            break
        count = count + 1
        if way > 0 and count % 4 == 0 and mbuild.ultrasonic2.get(1) < 10:
            free = False
        speed = way * max(10, min(SPEED, to_go * 5))
        fix = limit(math.degrees(spot[2] - heading) * 0.5, 5)  # keeps it straight
        mbot2.drive_speed(int(speed - fix), -int(speed + fix))
        time.sleep(0.01)
    mbot2.EM_stop("all")
    where_am_i()
    return free


def way_back(points, at, end, x, y):
    # The first place on the path that is well past the obstacle at x, y, or None if the path ends before that
    n = len(points) - 1
    nearest = best = None
    far = 0
    i = at
    while i < end and far < 150:
        p = points[i % n]
        q = points[(i + 1) % n] if i + 1 < end else points[n]
        d = math.sqrt((p[0] - x) ** 2 + (p[1] - y) ** 2)
        if far < 50 and (best is None or d < best):
            best = d
            nearest = i
        elif d > 30 and i > nearest:
            return i
        far = far + math.sqrt((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2)
        i = i + 1
    return None


def far_enough(ahead, thing, tx, ty):
    # How many cm to drive on, until the straight way from there to tx, ty stays 25 cm away from the obstacle
    for cm in range(0, 120, 5):
        x = spot[0] + math.cos(ahead) * cm
        y = spot[1] + math.sin(ahead) * cm
        size = (tx - x) ** 2 + (ty - y) ** 2
        part = ((thing[0] - x) * (tx - x) + (thing[1] - y) * (ty - y)) / size if size else 0
        part = max(0, min(1, part))
        if (x + (tx - x) * part - thing[0]) ** 2 + (y + (ty - y) * part - thing[1]) ** 2 > 25 ** 2:
            return cm
    return 120


def drive_around(points, at, end, gap):
    # Returns the place on the path where it goes on, or None if it has to wait here instead
    x, y, ahead = spot
    n = len(points) - 1
    far = gap + NOSE + 7  # to the middle of the obstacle, which is probably about 14 cm thick
    thing = (x + math.cos(ahead) * far, y + math.sin(ahead) * far)
    target = way_back(points, at, end, thing[0], thing[1])
    if target is None:
        return None
    mbot2.drive_speed(0, 0)
    show("wide", "round", "Obstacle\nA = stop")
    cyberpi.audio.play_tone(400, 0.2)
    before = eye_light()
    for i in range(3):
        set_eyes(0)
        time.sleep(0.15)
        set_eyes(100)
        time.sleep(0.15)
    set_eyes(before)
    show("side", "flat", "Going around\nA = stop")
    roll(-10)
    # 1. To the side where the line goes on, or to the other side if that one is not free
    tx, ty = points[target % n]
    side = 1 if (ty - y) * math.cos(ahead) - (tx - x) * math.sin(ahead) >= -1 else -1
    for turn in (side, -side):
        face_to(ahead + turn * math.pi / 2)
        if mbuild.ultrasonic2.get(1) > 40:
            break
    else:
        face_to(ahead)
        roll(10)
        return None
    # 2. Sideways until the way ahead is free
    for step in (25, 15, 15, 15):
        if not roll(step):
            raise GiveUp("No way\naround it")
        face_to(ahead)
        past = far_enough(ahead, thing, tx, ty)
        if mbuild.ultrasonic2.get(1) > past + 15:
            break
        face_to(ahead + turn * math.pi / 2)
    else:
        raise GiveUp("No way\naround it")
    # 3. Past the obstacle, and further if it is still between the robot and the line
    for more in range(4):
        if past and not roll(past):
            raise GiveUp("No way\naround it")
        far = math.sqrt((tx - spot[0]) ** 2 + (ty - spot[1]) ** 2)
        face_to(math.atan2(ty - spot[1], tx - spot[0]))
        if mbuild.ultrasonic2.get(1) > far:
            break
        face_to(ahead)
        past = 15
    else:
        raise GiveUp("No way\naround it")
    # 4. Back to the line
    if not roll(far):
        raise GiveUp("No way\naround it")
    q = points[(target + 1) % n] if target + 1 < end else points[n]
    face_to(math.atan2(q[1] - ty, q[0] - tx))
    happy_face()
    return target


# ---- Symbols: b = bulb, r = resistor, f = battery, w = switch ----

def start_actions():
    global due, rate, steps
    lap_cm = sum([cm for turn, cm in path])
    due = sorted([(cm + lap_cm * lap, letter) for lap in range(laps) for cm, letter in actions])
    rate = pace
    steps = 0
    if "b" in [letter for cm, letter in due]:
        set_lights(False)  # so that the first bulb switches them on


def do_actions(done):
    # done = cm driven so far. Returns False if button A is pressed.
    while due and done >= due[0][0]:
        letter = due.pop(0)[1]
        if letter == "b":    # bulb: all lights on, or off again
            set_lights(not lights)
        elif letter == "r":  # resistor: slower from here on
            change_speed(-1)
        elif letter == "f":  # battery: faster from here on
            change_speed(1)
        elif letter == "w" and not wait_for_go():  # switch: wait
            return False
    return True


def change_speed(step):
    # Counting steps means that a battery and a resistor cancel out exactly
    global rate, steps
    if (step > 0 and rate < 100) or (step < 0 and rate > 10):
        steps = steps + step
        rate = max(10, min(100, int(pace * CHANGE ** steps + 0.5)))


def set_lights(on):
    # The lights on top, and the blue ones around the distance sensor
    global lights
    lights = on
    if on:
        cyberpi.led.on(255, 180, 0)
    else:
        cyberpi.led.on(0, 0, 0)
    set_eyes(100 if on else 0)


def set_eyes(brightness):
    # The blue lights around the distance sensor, from 0 to 100
    try:
        mbuild.ultrasonic2.set_bri(brightness, "all")
    except Exception:
        pass  # everything else works without them


def eye_light():
    # How bright they are now
    try:
        return max(0, min(100, int(mbuild.ultrasonic2.get_bri(1))))
    except Exception:
        return 100 if lights or not actions else 0


def wait_for_go():
    # Goes on after button B, a clap or a loud noise. Returns False if button A is pressed.
    mbot2.drive_speed(0, 0)
    show("listen", "small", "Clap or B\n= go on\nA = stop")
    cyberpi.audio.play_tone(700, 0.2)
    time.sleep(0.5)  # so that it does not hear its own beep
    quiet = noise = cyberpi.get_loudness("maximum")  # 0 to 100
    while not cyberpi.controller.is_press("b") and noise < max(LOUD, min(quiet + 30, 90)):
        check_joystick()
        if cyberpi.controller.is_press("a"):
            return False
        noise = cyberpi.get_loudness("maximum")
        quiet = min(quiet, noise)
        time.sleep(0.05)
    happy_face()
    return True


# ---- Driving with stops: turn on the spot, then straight ----

def drive_with_stops():
    left_over = 0  # small error in degrees, made good in the next turn
    done = 0       # cm driven
    for lap in range(laps):
        for turn, cm in path:
            wanted = turn + left_over
            turn = int(round(wanted))
            left_over = wanted - turn
            if turn:
                mbot2.turn(turn, SPEED)
                time.sleep(0.2)
            if cm:
                before = wheel_angles()
                if not drive_straight(cm, done):
                    return "Stopped"
                done = done + cm
                time.sleep(0.2)
                after = wheel_angles()
                left = (after[0] - before[0]) * wheels[0]
                right = (after[1] - before[1]) * wheels[1]
                left_over = left_over - math.degrees((left - right) / wheels[2])
            if cyberpi.controller.is_press("a"):
                return "Stopped"
    return None


def drive_straight(cm, done):
    # done = cm driven before this part. Returns False if button A is pressed.
    first_left, first_right = wheel_angles()
    count = 0
    while not cyberpi.controller.is_press("a"):
        new_left, new_right = wheel_angles()
        left = (new_left - first_left) * wheels[0]
        right = (new_right - first_right) * wheels[1]
        to_go = cm - (left + right) / 2
        if not do_actions(done + cm - to_go):
            return False
        if to_go < 0.3:
            mbot2.EM_stop("all")
            return True
        count = count + 1
        if count % 4 == 0:
            gap = look_ahead()
            # Something well behind the end of this part is not in the way
            if gap is not None and gap < to_go + 5 and not wait_until_clear():
                return False
        speed = max(10, min(rate, to_go * 5))  # slower near the end
        fix = limit((left - right) * 5, 5)     # keeps it straight
        mbot2.drive_speed(int(speed - fix + 0.5), -int(speed + fix + 0.5))
        time.sleep(0.01)
    return False


# ---- Smooth driving: both wheels turn at different speeds ----

def wheel_angles():
    return mbot2.EM_get_angle(1), mbot2.EM_get_angle(2)


def measure(move, amount):
    # How far each wheel turned during one of the robot's own moves
    before = wheel_angles()
    move(amount, SPEED)
    time.sleep(0.4)
    after = wheel_angles()
    return after[0] - before[0], after[1] - before[1]


def check_wheels():
    # Drives 20 cm and back, then spins once, ending where it began.
    # This shows how many cm one degree of each wheel is worth.
    show("down", "flat", "Wheel check")
    go = measure(mbot2.straight, 20)
    back = measure(mbot2.straight, -20)
    turn1 = measure(mbot2.turn, 180)
    turn2 = measure(mbot2.turn, 180)
    try:
        left = 40 / (go[0] - back[0])
        right = 40 / (go[1] - back[1])
        width = ((turn1[0] + turn2[0]) * left - (turn1[1] + turn2[1]) * right) / (2 * math.pi)
    except ZeroDivisionError:
        return False
    if not use_wheels(left, right, width):
        return False
    try:
        with open(WHEEL_FILE, "w") as f:
            f.write(str(left) + " " + str(right) + " " + str(width))
    except OSError:
        pass  # not saved, so it checks again after the next switch-on
    return True


def use_wheels(left, right, width):
    # Believable for this robot: 14 to 28 cm per wheel turn, wheels 7 to 18 cm apart
    global wheels
    if 14 < abs(left) * 360 < 28 and 14 < abs(right) * 360 < 28 and 7 < width < 18:
        wheels = (left, right, width)
        return True
    return False


def load_wheels():
    try:
        with open(WHEEL_FILE) as f:
            left, right, width = [float(v) for v in f.read().split()]
        use_wheels(left, right, width)
    except (OSError, ValueError):
        pass  # nothing saved yet


def make_points():
    # The path as closely spaced points. The robot starts at 0, 0 facing along x.
    total = sum([cm for turn, cm in path])
    step = max(1, total / 600)
    points = [(0.0, 0.0)]
    corners = []  # sharp corners, where the robot turns on the spot
    sharp = 50 if look_cm < 8 else 100  # degrees
    x = y = heading = 0.0
    for turn, cm in path:
        heading = heading + math.radians(turn)
        if not cm:
            continue
        if abs(turn) > sharp:
            corners.append(len(points) - 1)
        n = max(1, int(cm / step + 0.5))
        for i in range(1, n + 1):
            points.append((x + math.cos(heading) * cm * i / n, y + math.sin(heading) * cm * i / n))
        x, y = points[-1]
    return points, corners, step


def limit(value, top):
    return max(-top, min(top, value))


def drive_smooth():
    global seen
    points, corners, step = make_points()
    width = wheels[2]
    n = len(points) - 1
    end = n * laps
    lap_cm = sum([cm for turn, cm in path])
    corners = [c + n * lap for lap in range(laps) for c in corners] + [end]
    spot[:] = [0.0, 0.0, 0.0]
    at = 0          # how far along the points the robot is
    corner = 0      # the next corner (or the end)
    count = 0
    seen = wheel_angles()

    while not cyberpi.controller.is_press("a"):
        # 1. Where am I?
        where_am_i()
        x, y, heading = spot

        # 2. Which point am I nearest to? Never look past the next corner.
        look = max(look_cm, rate / 7)
        ahead = max(2, int(look / step + 0.5))
        stop = corners[corner]
        best = None
        for i in range(at, min(at + 2 * ahead, stop) + 1):
            p = points[i % n] if i < end else points[n]
            d = (p[0] - x) ** 2 + (p[1] - y) ** 2
            if best is None or d < best:
                best = d
                at = i
        if best > 15 ** 2:
            return "Lost the path"
        if not do_actions(at * lap_cm / n):
            return "Stopped"

        # 3. Aim a little ahead, but go right up to a corner or the end.
        p = points[(stop - 1) % n]
        q = points[stop % n] if stop < end else points[n]
        size = math.sqrt((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2)
        ux = (q[0] - p[0]) / size
        uy = (q[1] - p[1]) / size
        left_to_go = (q[0] - x) * ux + (q[1] - y) * uy
        if stop - at <= 2 and left_to_go < 0.3:
            if stop == end:
                break
            corner = corner + 1
            continue
        if at + ahead < stop:
            tx, ty = points[(at + ahead) % n]
        else:
            past = (at + ahead - stop) * step
            tx = q[0] + ux * past
            ty = q[1] + uy * past
        forward = (tx - x) * math.cos(heading) + (ty - y) * math.sin(heading)
        side = (ty - y) * math.cos(heading) - (tx - x) * math.sin(heading)
        angle = math.atan2(side, forward)

        # 4. Set the two wheel speeds, slower just before a corner or the end.
        speed = rate
        if at + ahead >= stop:
            speed = max(10, min(rate, rate * left_to_go / look))
        if abs(angle) > 0.7:  # more than 40 degrees off: turn on the spot
            left = limit(angle * SPEED * 0.6, SPEED * 0.6)
            right = -left
        else:
            count = count + 1
            if count % 4 == 0:
                gap = look_ahead()
                if gap is not None:
                    far = gap + NOSE
                    if on_path(points, at, end, x + math.cos(heading) * far, y + math.sin(heading) * far):
                        try:
                            further = drive_around(points, at, end, gap) if around else None
                        except GiveUp as problem:
                            return problem.args[0]
                        if further is not None:
                            at = further
                            while corners[corner] < at:
                                corner = corner + 1
                            continue
                        if not wait_until_clear():
                            return "Stopped"
            bend = side * width / (forward ** 2 + side ** 2)
            left = speed * (1 + bend)
            right = speed * (1 - bend)
            fastest = max(abs(left), abs(right))
            if fastest > rate * 1.4:
                left = left * rate * 1.4 / fastest
                right = right * rate * 1.4 / fastest
        mbot2.drive_speed(int(left + 0.5), -int(right + 0.5))
        time.sleep(0.01)
    else:
        return "Stopped"

    mbot2.EM_stop("all")
    if path[-1][1] == 0 or laps > 1:  # a closed circuit: face the start direction
        time.sleep(0.3)
        where_am_i()
        off = math.degrees(spot[2]) % 360
        mbot2.turn(int(360.5 - off) if off > 180 else -int(off + 0.5), SPEED)
    return None


def drive_path():
    if not wheels:
        if not check_wheels():
            return "Wheel check\nfailed"
        happy_face()
    start_actions()
    if smooth:
        return drive_smooth()
    return drive_with_stops()


def count_down():
    # Returns False if button A is pressed
    for n in (3, 2, 1):
        show("wide", "laugh", "Starting in " + str(n) + "\nA = cancel")
        cyberpi.audio.play_tone(600, 0.1)
        for i in range(10):
            check_joystick()
            if cyberpi.controller.is_press("a"):
                return False
            time.sleep(0.1)
    return True


def run_path(wait=2):
    global trouble
    trouble = ""
    happy_face()
    pause(wait)  # time to take your hand away
    problem = drive_path()
    mbot2.EM_stop("all")
    if lights:
        set_lights(False)
    if not problem:
        show("glad", "laugh", "Done")
    elif problem == "Stopped":
        show("open", "flat", problem)
    else:
        trouble = problem  # joystick up shows it afterwards too
        show("lost", "sad", problem)
        pause(2)
    pause(2)


def check_again():
    global trouble
    if check_wheels():
        trouble = ""
        show("glad", "smile", "Wheels OK")
    else:
        trouble = "Wheel check\nfailed"
        show("lost", "sad", trouble)
    pause(2)


def answer(client, may_start):
    # Returns True if the robot should start by itself
    global path, laps, smooth, pace, look_cm, watch, actions, around, trouble
    start = False
    client.settimeout(2)
    request = b""
    while b"\r\n\r\n" not in request and len(request) < 8000:
        data = client.recv(1024)
        if not data:
            return False
        request = request + data
    if b"\r\n" in request:
        link = request.split(b" ")[1].decode()
    else:
        link = "/path?"  # too long to read completely, so it is refused below
    if link.startswith("/path?"):
        try:
            path, laps, smooth, pace, look_cm, watch, actions, around = read_path(link)
            save_path(link)
            trouble = ""
            text = "Path received!</h1><p>Put the robot at the start, pointing along the arrow, and press B."
            code = start_code(link)
            if code and code not in started:
                started.append(code)
                if may_start:
                    start = True
                    text = "Path received!</h1><p>The robot starts in 3 seconds. Button A stops it."
            cyberpi.audio.play_tone(900, 0.2)
            ready()
        except (ValueError, KeyError, IndexError):
            text = "Sorry, I could not read that path.</h1><p>Nothing has changed on the robot. Send it again from the drawing page."
    else:
        text = "mBot2 is ready.</h1><p>Send a path from the drawing page."
    page = "<!DOCTYPE html><meta name=viewport content='width=device-width'><body style='font-family:sans-serif;padding:20px'><h1>" + text
    client.sendall(("HTTP/1.0 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n" + page).encode())
    return start


def load_wifi():
    # Real Wi-Fi details in this program are saved. Without them, the saved ones are used.
    global WIFI_NAME, WIFI_PASSWORD
    if not WIFI_NAME.startswith("your "):
        details = WIFI_NAME + "\n" + WIFI_PASSWORD
        saved = ""
        try:
            with open(WIFI_FILE, "w") as f:
                f.write(details)
            with open(WIFI_FILE) as f:
                saved = f.read()
        except OSError:
            pass  # they still work from the program
        if saved == details:
            show("glad", "smile", "Wi-Fi saved")
        else:
            show("open", "sad", "Wi-Fi not saved")
        pause(2)
        return True
    try:
        with open(WIFI_FILE) as f:
            WIFI_NAME, WIFI_PASSWORD = f.read().strip("\r\n").split("\n")
        return True
    except (OSError, ValueError):
        return False  # nothing saved yet


def connect():
    # Joins the Wi-Fi and returns the robot's address.
    # Every 15 seconds it tries again, switching between two ways to connect.
    # The face wakes up. From the second try on, it also looks sad for a moment.
    gc.collect()
    wlan = network.WLAN(network.STA_IF)
    tries = 0
    show("shut", "flat", "Connecting")
    while True:
        tries = tries + 1
        note = "not found"  # is the network in range?
        try:
            if tries > 1:
                wlan.active(False)
                time.sleep(1)
            wlan.active(True)
            for found in wlan.scan():
                if found[0] == WIFI_NAME.encode():
                    note = "found"
        except Exception as error:
            note = str(error)
        try:
            if tries % 2:
                cyberpi.wifi.connect(WIFI_NAME, WIFI_PASSWORD)
            else:
                wlan.connect(WIFI_NAME, WIFI_PASSWORD)
        except Exception as error:
            note = str(error)
        for second in range(15):
            address = wlan.ifconfig()[0]
            if address != "0.0.0.0":
                return address
            eyes, mouth = WAKING[second % 4]
            if tries > 1 and second % 4 == 3:
                eyes, mouth = "open", "sad"
            show(eyes, mouth, "Try " + str(tries) + ": " + str(second) + "\n" + WIFI_NAME + "\nCode " + str(wlan.status()) + "\n" + note[:15] + ("\nB = last path" if path else ""))
            for i in range(10):
                if path and cyberpi.controller.is_press("b"):
                    run_path()  # the saved path needs no Wi-Fi
                check_joystick()
                time.sleep(0.1)


load_wheels()
load_path()
if not load_wifi():
    while True:
        show("open", "sad", "No Wi-Fi saved" + ("\nB = last path" if path else ""))
        while not (path and cyberpi.controller.is_press("b")):
            check_joystick()
            time.sleep(0.1)
        run_path()  # the saved path needs no Wi-Fi
address = connect()

server = socket.socket()
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind(("0.0.0.0", 80))
server.listen(2)
server.settimeout(0.1)
ready()
may_start = False  # a path that was sent while driving must not start by itself later

while True:
    start = False
    check_joystick()
    if path and cyberpi.controller.is_press("b"):
        run_path()
        may_start = False
        ready()
    if cyberpi.controller.is_press("down"):
        time.sleep(1)  # time to take your hand away
        check_again()
        may_start = False
        ready()
    try:
        client = server.accept()[0]
    except OSError:
        may_start = True  # nobody was waiting
        continue
    try:
        start = answer(client, may_start)
    except Exception:  # a broken request must not stop the robot
        pass
    client.close()
    if start:
        if count_down():
            run_path(0)
        may_start = False
        ready()
