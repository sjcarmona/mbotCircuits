# mBot Circuits — Draw, discover and drive with mBot2

**You draw a road. Your robot drives it.**

With mBot Circuits, children can program a robot with drawings on paper. Draw a track, take a photo, and watch a Makeblock mBot2 drive the same shape on the floor, only bigger. Add electronic circuit symbols to tell it when to change speed, switch on its lights or stop and wait for a clap.

[**Try mBot Circuits**](https://sjcarmona.github.io/mbotCircuits/) · [Watch the video (2 minutes, with sound)](https://sjcarmona.github.io/mbotCircuits/drawing-to-robot-for-kids.mp4) · [Explore the educational wiki](https://github.com/sjcarmona/mbotCircuits/wiki)

## Play together — no robot needed

1. Open the [drawing page](https://sjcarmona.github.io/mbotCircuits/) on a phone, tablet or computer.
2. Choose an example: **Star track**, **Snail**, **Electronic 1** or **Electronic 2**. Or choose **Draw here** to make your own drawing.
3. Look at the blue robot path. Where will the robot start? Which way will it go?
4. Tap **Test drive on screen**. At a switch, tap **Clap** to make it go again.
5. Change the drawing and predict what will happen before trying it again.

Have paper? Draw a continuous line with a thick, dark pen and ask a grown-up to photograph it. You can make a race track, a snail, a figure eight or a circuit of your own.

## Write a program with circuit symbols

| Draw this | What the robot does |
| --- | --- |
| Start arrow | Starts here and drives in this direction |
| Battery | Goes faster |
| Resistor (a zigzag or a box) | Goes slower |
| Light bulb | Turns its lights on, or off again |
| Switch | Stops and waits for a clap, a loud noise or button B |

These symbols come from real circuit diagrams. On paper, draw the four electronic symbols in the line or next to it, about as big as a coin or larger. Leave a little space between symbols. Draw the start arrow next to the line without touching it. In **Draw here**, place the symbols beside the line.

**Try this together:** make a journey with a slow zone, a dark tunnel and a traffic light. What happens if you move the symbols to different places?

The drawing is a program for the robot, not a simulation of a real electrical circuit. In a real circuit, a resistor affects the current throughout a single loop; here it changes the robot's speed when the robot reaches it.

## Meet the robot

The robot cannot see your drawing. The web page turns it into a list of small steps, like a treasure map. The robot measures how far its wheels have turned and uses that information to steer.

It also has a distance sensor to detect some obstacles in front of it. Watch its face: it sticks out its tongue while driving, looks surprised at an obstacle, listens with a big ear at a switch, laughs when it finishes and looks sad if it cannot complete the route.

![The mBot2's expressions: ready, driving, listening, obstacle, finished and more](docs/faces.png)

See [what the faces mean](https://github.com/sjcarmona/mbotCircuits/wiki/Reading-the-robots-face).

## For parents: set up the robot once

You need a [Makeblock mBot2](https://www.makeblock.com/products/buy-mbot2?ref=eshqhuzy&utm_medium=null&utm_source=influencer) (referral link), a computer to upload its program, and a trusted, isolated Wi-Fi network. For paper drawings, you also need paper, a thick dark pen and a camera.

1. Open [robot.py](https://github.com/sjcarmona/mbotCircuits/blob/main/robot.py) on GitHub and copy its contents.
2. Open [ide.mblock.cc](https://ide.mblock.cc) on a computer, connect your mBot2, select **Upload** mode and open the Python tab.
3. Paste the code. At the top, replace the placeholders for `WIFI_NAME` and `WIFI_PASSWORD` with your network details. Upload the program to the robot.
4. The robot's face wakes up as it joins Wi-Fi. When it looks up or winks, it is connected. Push the joystick up to display the robot's address, for example `192.168.1.50`. Push up again to return to faces.

The robot remembers the Wi-Fi details, so later uploads can use the original `robot.py` without editing it. If it stays sad, push the joystick up to read the message. If it displays **No Wi-Fi saved**, supply the details again.

<details>
<summary>Alternative setup using Python on your computer</summary>

Create a local file called `wifi.txt` beside `robot.py`:

```
name = your network name
password = your password
```

Run `python3 make_upload.py`. It creates `robot_upload.py` with your network details and, on a Mac, copies the program to the clipboard. Paste that program into mBlock and upload. Both local files are ignored by Git; do not share them.

</details>

### Drive your drawing on the floor

1. Open the [page](https://sjcarmona.github.io/mbotCircuits/) on a device connected to the same Wi-Fi as the robot. Choose an example, draw on screen, or photograph the whole sheet on a darker table.
2. Set the paper size and scale. **1:3** means 10 cm on paper becomes 30 cm on the floor. Check the displayed floor dimensions and clear enough space.
3. Check the blue path and the start arrow. Tap to choose a start, or use **Reverse direction**. If the page has misunderstood a symbol, correct it under **Symbols found**.
4. Push the joystick up to see the robot's address, enter it and tap **Send to robot**. The robot beeps and winks when it receives the path.
5. Put the robot at the start facing along the arrow and press **B**. On its first drive, leave about 40 cm clear in front and space around the robot for the wheel check: 20 cm forward and back, then a full spin.

Supervise children, keep the floor clear and stay away from stairs. Press **A** to request a stop; some individual motor movements or the wheel check must finish before the program checks the button again. The robot remembers the last path even after being switched off. Pressing B can therefore start it again without Wi-Fi.

### More things to try

- **Speed:** Try a slower speed for a more accurate drive.
- **Start:** The default is **When I press B**. For automatic start, select **As soon as it arrives**, put the robot in place before sending, and allow the three-second countdown.
- **Advanced settings:** Compare Smooth and With stops driving, change Smoothness and Path detail, choose several laps for a circuit, or make an open line end with a turn and a drive back. Choose **Ignore** under Symbols in photos if your drawing has no electronic symbols; the start arrow can still be recognized.
- **Obstacles:** With **Stop and wait**, the robot stops for obstacles that it detects and continues when the way is clear. With **Drive around** and Smooth driving, it can attempt a detour and return to the path. Start with an object no wider than about 20 cm and roughly 50 cm of clear space beside the route. Keep space behind the robot too; it initially backs up. This is not collision protection, and the front sensor cannot see every obstacle.
- **Faces or text:** Push the joystick up while the robot is waiting to switch between its face and useful text, including its address or an error message. The robot starts with faces each time it is switched on.
- **Wheel check:** Push the joystick down while the robot is waiting to repeat the calibration.

Use the latest `robot.py` to access all the behaviours.

No Wi-Fi? Open **More info → No Wi-Fi? Upload this drawing as a program** on the page. This generates an mBlock Python program for just the current route, with stops at turns, without circuit-symbol behaviours, obstacle handling or smooth driving.

### Troubleshooting

- **Can't send a path?** Check that both devices are on the same Wi-Fi, push the joystick up to read the robot's address, and enter that address on the page.
- **The robot drifts away from the line?** Try a slower speed. If it still drifts, leave about 40 cm free in front and space all around, then push the joystick down while it is waiting to repeat the wheel check. Don't touch it until the check finishes. It does not check for obstacles during calibration.
- **Sad face with crossed eyes?** Push the joystick up to see what went wrong. If it says "Wheel check failed", check that the wheels turn freely and do not slip, then try again.
- **Wrong path or symbol?** Check the paper corners, use a thick pen, and correct symbols under **Symbols found**. For a route without electronic symbols, use **Ignore** in Advanced settings.

### Security and privacy

The photo is processed inside the browser and is not uploaded.

The robot listens on HTTP port 80 without authentication. Anyone able to reach it on the local network can send it a path. Use only a trusted, isolated network. The robot checks required fields and the ranges of recognized path values, but this is not access control. Wi-Fi credentials are stored as plain text on the robot in `wifi.txt`. Do not publish credentials or expose the robot's server to the internet.

## For educators

The project links hands-on drawing with computational thinking, mathematics, introductory electronics and robotics. Children can make predictions, observe the results and improve a program without typing code.

| Topic | Explore |
| --- | --- |
| Geometry and measurement | Angles, scale, route length, curves and accuracy |
| Computational thinking | Ordered instructions, symbol recognition, debugging and testing |
| Electronics | Circuit symbols, switches and the difference between a circuit and a program |
| Robotics | Wheel encoders, feedback, sensors and obstacle avoidance |
| Human–robot interaction | What facial expressions and lights communicate about the robot's state |

Try a lesson using the existing examples: begin with **Star track** to explore scale and steering, then **Electronic 1** or **Electronic 2** to predict the order of behaviour changes. Ask learners to change one thing, explain the prediction and compare it with what happens. The [classroom sequence and experiments](https://github.com/sjcarmona/mbotCircuits/wiki/Experiments) offer a starting point for educators.

The [educational wiki](https://github.com/sjcarmona/mbotCircuits/wiki) has illustrated explanations, activities and references to the source code. Start with [The big picture](https://github.com/sjcarmona/mbotCircuits/wiki/The-big-picture).

## Technical note: how it works

This project integrates browser-based computer vision, geometric route reconstruction, visual programming and encoder-based trajectory tracking on the Makeblock mBot2.

1. **Find the sheet.** Estimate the paper corners and rectify the photo with a homography. The corners can also be adjusted manually.
2. **Find the ink and symbols.** Local contrast separates ink from paper despite shadows. Point-cloud template matching and geometric checks recognize symbols and the start arrow. Recognized inline components are removed and their path gaps joined.
3. **Extract one route.** Keep the largest connected drawing, thin it to a centre line, and build a graph of segments. Short loose ends are removed. A greedy search favours straight continuation at junctions and closed circuits; branches outside the selected route are excluded.
4. **Plan the drive.** Smooth and scale the route, simplify it with Douglas–Peucker, and convert it into relative turns in degrees and distances in centimetres. Project each electronic symbol onto the route as a distance from the start.
5. **Send the program.** A local HTTP link carries the moves, symbol actions and driving settings. The robot validates the recognized values and saves the path.
6. **Track the route.** The robot estimates its position and heading from both wheel encoders. Smooth driving uses a pure-pursuit-style look-ahead controller to adjust left and right wheel speeds; With stops uses discrete turns and straight segments with wheel correction. The symbol actions are triggered as estimated progress reaches their locations. The front ultrasonic sensor can trigger a wait or a detour with rejoining.

The robot follows **one continuous route**, not an arbitrary sketch or electrical circuit topology. Crossings may be interpreted differently from what the child intended; separate drawings and unused branches are omitted. Recognition can make mistakes, so check the result before sending.

## Source code and tests

| File | Purpose |
| --- | --- |
| [docs/index.html](docs/index.html) | Browser interface, settings and orchestration |
| [docs/draw.js](docs/draw.js) | On-screen drawing |
| [docs/reader.js](docs/reader.js) | Image analysis, recognition and route planning |
| [docs/examples.js](docs/examples.js) | Example drawings |
| [docs/testdrive.js](docs/testdrive.js) | On-screen test drive |
| [docs/faces.png](docs/faces.png) | Guide to the robot's facial expressions |
| [robot.py](robot.py) | Robot receiver, control, sensing and behaviour |
| [tests/](tests/) | Browser-side logic and robot-program tests |

The tests require Node.js 20 or newer and Python 3.8 or newer, with no extra packages or robot:

```sh
node --test tests/page.test.js
python3 -m unittest discover tests
```

The JavaScript tests check example drawings, recognition, routes, generated links and test drives. The Python tests execute `robot.py` with simulated hardware to check path acceptance, driving, symbols, obstacles and stopping. If the generated example links intentionally change, regenerate `tests/links.json` with `node tests/links.js`. Test changes to robot control on the real mBot2 as well.

## License

[MIT](LICENSE). Copyright (c) 2026 Santiago Javier Carmona, Geneva.

The code was written by Claude Code (Opus 5.6).
