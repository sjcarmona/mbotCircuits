# mbotCircuits Kids: Drawing to Robot Path for Makeblock mBot2 

## What is this? (to read with kids)

**You draw a road. The robot drives it.**

[Watch the video](https://sjcarmona.github.io/mbotCircuits/drawing-to-robot-for-kids.mp4) (under 2 minutes, with sound).

**What you need:** a [Makeblock mBot2](https://www.makeblock.com/products/buy-mbot2?ref=eshqhuzy&utm_medium=null&utm_source=influencer) robot (referral link), paper, a thick, dark pen and a phone.

1. **Draw.** Take a thick, dark pen and draw one long line on paper. It can be a race track, a snail or anything you like.
2. **Take a photo.** A grown-up photographs the drawing with a phone.
3. **Watch it drive.** The robot drives the same shape on the floor, only bigger.

**How does the robot know where to go?** It can't see your drawing. The phone looks at the photo, finds your line and turns it into a list of small steps, like a treasure map: "go forward a bit, turn a little, go forward again". It sends the list to the robot. The robot follows the steps and measures how far its wheels have turned, so it knows how far it has gone.

**You can add magic signs to your line:**

| Draw this | What the robot does |
| --- | --- |
| Battery | Goes faster |
| Resistor (a zigzag) | Goes slower |
| Light bulb | Turns its lights on, or off again |
| Switch | Stops and waits until you clap |

These are real signs that people use to draw electric circuits.

**Try this together:** before the robot starts, point to where you think it will finish. Were you right?

*Grown-ups: everything you need to set it up is below. You can [try the page](https://sjcarmona.github.io/mbotCircuits/) without a robot.*

**Want to know more?** The [wiki](https://github.com/sjcarmona/mbotCircuits/wiki) explains every step, from the photo to the wheels. Start with [The big picture](https://github.com/sjcarmona/mbotCircuits/wiki/The-big-picture), or try the [experiments](https://github.com/sjcarmona/mbotCircuits/wiki/Experiments).

A software contribution integrating paper detection, image-based path extraction, geometric reconstruction and encoder-based trajectory tracking for the Makeblock mBot2 platform.

Draw one continuous line or circuit on paper, take a photo, and an mBot2 drives it on the floor.

- `docs/index.html`: the web page. Open it in a browser, or serve `docs/` with GitHub Pages.
- `docs/draw.js`: the sheet for drawing on the page.
- `docs/reader.js`: finds the paper and the line, and turns the line into robot moves.
- `docs/examples.js`: the example drawings.
- `docs/testdrive.js`: the test drive on the screen.
- `docs/faces.png`: the faces the robot shows.
- `robot.py`: runs on the robot, joins the Wi-Fi and waits for a path.
- `tests/`: checks for the page and the robot program, see [Tests](#tests).

## Security

The robot listens on HTTP port 80 on the local network. There is no authentication in the request-handling code, so anyone on the same network can send it a path and make it drive. Only use the robot on a trusted, isolated network. The robot refuses a path with missing, unknown or out-of-range values and keeps the one it had, but this doesn't replace a password.

After the first upload, the Wi-Fi name and password are also stored as plain text on the robot, in a file called `wifi.txt`.

## Set up the robot once

1. Create a file called `wifi.txt` in this folder with two lines:

   ```
   name = your network name
   password = your password
   ```

2. Run `python3 make_upload.py`. It puts the Wi-Fi details into a copy of `robot.py`, saves that as `robot_upload.py` and, on a Mac, copies it.
3. Open [ide.mblock.cc](https://ide.mblock.cc), choose Upload mode, connect the robot and open the Python tab. Paste and upload.
4. The robot's face wakes up while it joins the Wi-Fi. When the eyes look up, or it winks because it still has a path, it's connected. Push the joystick up to see its address, such as 192.168.1.50. Push it up again to get the face back.

The first upload needs `make_upload.py`. The robot then remembers the Wi-Fi, so later uploads can use `robot.py` as it is. If the robot looks sad and never wakes up, push the joystick up. If it says "No Wi-Fi saved", use `make_upload.py` again.

Git ignores `wifi.txt` and `robot_upload.py`, so the password stays out of the repository.

## Drive a drawing

1. Draw one line on a sheet of paper with a thick, dark pen.
2. Open the page on a phone that is on the same Wi-Fi. Photograph the whole sheet on a darker table.
3. Set the scale (1:3 means 10 cm on paper is 30 cm on the floor), the start and the direction.
4. Type the robot's address (joystick up shows it) and tap Send to robot. The robot winks when it has the path.
5. Put the robot at the start, pointing along the arrow, and press B. Press A to stop.

To skip pressing B, set Start to As soon as it arrives. Put the robot at the start before you send: it counts down from 3, then drives.

Test drive on screen shows the drive before you send it, with the lights, the speed changes and the switches. At a switch, tap Clap to go on.

The settings below are under Advanced settings on the page, which also shows how many of them you have changed.

On an open line, the robot stops at the end. Set End of the line to Turn and drive back to make it return to the start. If your drawing has no symbols, set Symbols in photos to Ignore, so that nothing is mistaken for one.

No paper? Choose Draw here to draw on the page instead of using a photo, and add shapes and a start arrow. The arrow sets where the robot starts and which way it drives.

You can also use symbols. On paper, draw them in the line or next to it. In Draw here, put them next to the line. They need the latest `robot.py` on the robot:

- Bulb: all lights go on. The next bulb switches them off.
- Resistor: the robot drives slower from here on.
- Battery: the robot drives faster from here on. A battery and a resistor cancel each other out.
- Switch: the robot stops and waits for a clap, a loud noise or button B.

Smoothness sets how far ahead the robot aims: higher makes wider curves but cuts corners more. It needs the latest `robot.py` on the robot.

With Obstacles set to Stop and wait, the robot stops when something is close in front of it, blinks the lights around its eyes, and goes on when the way is clear. It only sees what is straight ahead.

With Obstacles set to Drive around, it backs up 10 cm, turns 90 degrees, drives around the obstacle and goes back to the line. It takes the side where the line goes on, or the other side if that one is blocked. This needs Smooth driving, about 50 cm of free space beside the line and an obstacle up to about 20 cm wide. If the line ends at the obstacle, it waits. If it finds no way around, it stops. It can miss things that stand right after a corner.

The robot's screen shows a face that tells you what it is doing, see [Faces and text](#faces-and-text). Button A always stops a drive.

Before the very first drive, the robot does a short [wheel check](#troubleshooting): leave about 40 cm free in front of it.

The robot keeps the last path, so B still works after switching it off, even without Wi-Fi.

The photo is processed in the browser and is not uploaded.

## Faces and text

The screen shows only faces by default:

![The robot's faces: waking up, ready, driving, obstacle, switch, done, problem and more](docs/faces.png)

| Face | What it means | What you can do |
| --- | --- | --- |
| Waking up, yawning | It is joining the Wi-Fi | Wait a moment |
| Sad | It has no Wi-Fi yet, or no Wi-Fi details are saved | Push the joystick up to read more, or press B to drive the last path |
| Eyes looking up | Connected, but it has no drawing yet | Send one from the page |
| Winking | It has a path and is ready | Put it at the start and press B |
| Big laugh, wide eyes | It counts down 3, 2, 1 | Take your hands away, or press A to cancel |
| Tongue out | It is driving | Enjoy, or press A to stop |
| Surprised, blinking | Something is in the way | Clear the way, or press A to stop |
| Looking to the side | It is driving around an obstacle | Leave it some space |
| Big ear | It is listening at a switch | Clap or press B to go on, or press A to stop |
| Laughing, eyes closed | It finished the drive | Send another drawing |
| Serious | You stopped it with A | Press B to start again from the start |
| Eyes looking down | It is checking its wheels | Don't touch it |
| Smiling, eyes closed | The wheels are OK | Nothing |
| Sad, crossed eyes | Something went wrong | Push the joystick up to read what |

To see text instead (verbose mode), push the joystick up. Push it up again to go back to the faces. The text shows:

- the robot's address, which you need to type on the page
- which button to press
- details while it joins the Wi-Fi, including the network name
- what went wrong, after a sad face with crossed eyes

You can switch whenever the robot is waiting, also at a switch or an obstacle, but not while it is moving. If nothing happens, hold the joystick up a little longer. The robot starts with faces each time you switch it on.

## How it finds the path

1. **Find the sheet.** The page looks for the paper in the photo and flattens it, as if seen from straight above. Drag the corners if it gets them wrong.
2. **Find the ink.** Anything clearly darker than the paper around it counts as ink, so shadows matter less. Symbols and the start arrow are recognized by comparing them with examples, then taken out, and the line is closed where they were.
3. **Keep one drawing.** Only the largest connected drawing is used. Anything that doesn't touch it is ignored.
4. **Thin the line.** The line is reduced to its middle and cut into pieces wherever lines meet or cross. Loose ends shorter than 12 mm are dropped.
5. **Choose one route.** Starting from each piece, in both directions, the page walks along the line. Where lines meet, it takes the straightest way on, and it uses each piece only once. The longest of these routes wins, but a closed circuit counts 1.6 times its length, so circuits are preferred. If the two ends of an open route are less than 20 mm apart, they are usually joined.
6. **Make the moves.** The route is smoothed, scaled up, and turned into turns and distances for the robot.

It doesn't try every possible combination, so the result is a good main route, not always the longest one. Branches that aren't part of it are shown in red and not driven.

With Draw here, steps 1 and 2 aren't needed.

The [wiki](https://github.com/sjcarmona/mbotCircuits/wiki) explains each step in detail, with pictures, including [how the robot steers along the path](https://github.com/sjcarmona/mbotCircuits/wiki/Steering-along-the-path).

## Troubleshooting

**The robot drifts off the line.** Set Speed to a slower value first. If it still drifts, repeat the wheel check:

1. Put the robot on the floor where you will drive, with about 40 cm free in front. It doesn't look for obstacles during the check.
2. When the robot is connected and waiting, push the joystick down and take your hand away.
3. The robot drives 20 cm forward, 20 cm back, and turns once all the way around. Wait until it smiles.

**What is the wheel check for?** Mostly for accurate turns. The robot works out its direction by comparing how far its two wheels have turned, and for that it needs the distance between them. In practice this depends a little on how the tires grip your floor, and a small error adds up at every bend. The robot saves the result, so it checks by itself only once. It uses its own built-in moves as the ruler, so it can't tell if its 20 cm are really 20 cm.

**The robot looks sad with crossed eyes.** Something went wrong. Push the joystick up to read what. If it says "Wheel check failed", make sure the wheels turn freely and don't slip, then try again.

## What it can't do

This project follows **one continuous line**. It is not a general drawing-to-robot system, and it doesn't understand arbitrary sketches:

- Side branches and separate drawings are left out. The robot can't lift off and continue somewhere else.
- Crossings work when the line goes straight on, as in a figure eight. At other junctions it may choose a different way than you meant.
- In a photo it knows only the start arrow and the four symbols above, and it can get them wrong. Correct them under Symbols found, below the path.

Check the blue path on the page before you send it.

## Tests

The tests need no robot and no extra packages, only [Node.js](https://nodejs.org) 20 or newer and Python 3.8 or newer. Run them in this folder:

```
node --test tests/page.test.js
python3 -m unittest discover tests
```

- `tests/page.test.js` reads the example drawings like photos and checks the line, the symbols, the moves, the link for the robot and the test drive.
- `tests/test_robot.py` runs `robot.py` on a pretend robot (`tests/robot_sim.py`). It sends good and broken paths, drives the examples and checks the symbols, obstacles and stop button.
- `tests/links.json` holds the links that the page makes for the examples, so that the robot tests can drive them. After a wanted change in the page, update it with `node tests/links.js`.

The pretend robot is simpler than the real one, so try changes to `robot.py` on the floor too.

## License

[MIT](LICENSE). Copyright (c) 2026 Santiago Javier Carmona, Geneva.

The code was written by Claude Code (Opus 5.6).
