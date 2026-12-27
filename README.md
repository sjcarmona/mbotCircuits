# mbotCircuits

Draw a circuit on paper, take a photo, and an mBot2 drives it on the floor.

- `docs/index.html`: the web page. Open it in a browser, or serve `docs/` with GitHub Pages.
- `docs/draw.js`: the sheet for drawing on the page.
- `docs/reader.js`: finds the paper and the line, and turns the line into robot moves.
- `robot.py`: runs on the robot, joins the Wi-Fi and waits for a path.

## Security

The robot listens on HTTP port 80 on the local network. There is no authentication in the request-handling code, so anyone on the same network can send it a path and make it drive. Only use the robot on a trusted, isolated network.

After the first upload, the Wi-Fi name and password are also stored as plain text on the robot, in a file called `wifi.txt`.

## Set up the robot once

1. Create a file called `wifi.txt` in this folder with two lines:

   ```
   name = your network name
   password = your password
   ```

2. Run `python3 make_upload.py`. It puts the Wi-Fi details into a copy of `robot.py`, saves that as `robot_upload.py` and, on a Mac, copies it.
3. Open [ide.mblock.cc](https://ide.mblock.cc), choose Upload mode, connect the robot and open the Python tab. Paste and upload.
4. The robot shows its address, such as 192.168.1.50.

The first upload needs `make_upload.py`. The robot then remembers the Wi-Fi, so later uploads can use `robot.py` as it is. If the robot shows "No Wi-Fi saved", use `make_upload.py` again.

Git ignores `wifi.txt` and `robot_upload.py`, so the password stays out of the repository.

## Drive a drawing

1. Draw one line on a sheet of paper with a thick, dark pen.
2. Open the page on a phone that is on the same Wi-Fi. Photograph the whole sheet on a darker table.
3. Set the scale (1:3 means 10 cm on paper is 30 cm on the floor), the start and the direction.
4. Type the robot's address and tap Send to robot.
5. Put the robot at the start, pointing along the arrow, and press B. Press A to stop.

To skip pressing B, set Start to As soon as it arrives. Put the robot at the start before you send: it counts down from 3, then drives.

No paper? Choose Draw here to draw on the page instead of using a photo, and add shapes and a start arrow. The arrow sets where the robot starts and which way it drives.

In Draw here you can also put symbols next to the line. They need the latest `robot.py` on the robot:

- Bulb: the light goes on for 30 cm of driving.
- Resistor: the robot drives at half speed for 30 cm.
- Battery: the robot drives faster for 30 cm.
- Switch: the robot stops and waits for a clap, a loud noise or button B.

Smoothness sets how far ahead the robot aims: higher makes wider curves but cuts corners more. It needs the latest `robot.py` on the robot.

With Obstacles set to Stop and wait, the robot stops when something is close in front of it and goes on when the way is clear. It only sees what is straight ahead.

With smooth driving, the robot checks its wheels before the first drive: 20 cm forward and back, then one full spin. It saves the result. Push the joystick down to check again. It also keeps the last path, so B still works after switching it off, even without Wi-Fi. It steers by measuring how far each wheel has turned.

The photo is processed in the browser and is not uploaded.

`docs/index.html` contains a copy of `robot.py` for its Copy button. Change both together.
