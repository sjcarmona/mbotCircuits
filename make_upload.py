# Puts the Wi-Fi details from wifi.txt into robot.py, ready to paste into mBlock.
# Run it with: python3 make_upload.py
import json, re, shutil, subprocess
from pathlib import Path

folder = Path(__file__).resolve().parent
wifi = {}
for line in (folder / "wifi.txt").read_text(encoding="utf-8").splitlines():
    if "=" in line:
        key, value = line.split("=", 1)
        wifi[key.strip()] = value.strip()

code = (folder / "robot.py").read_text(encoding="utf-8")
for variable, key in (("WIFI_NAME", "name"), ("WIFI_PASSWORD", "password")):
    if not wifi.get(key):
        raise SystemExit("wifi.txt has no " + key)
    new_line = variable + " = " + json.dumps(wifi[key])
    code, found = re.subn("^" + variable + " = .*$", lambda m: new_line, code, count=1, flags=re.M)
    if not found:
        raise SystemExit("robot.py has no " + variable + " line")

(folder / "robot_upload.py").write_text(code, encoding="utf-8")
print("Saved robot_upload.py")
if shutil.which("pbcopy"):
    subprocess.run(["pbcopy"], input=code, text=True, check=True)
    print("Copied. Paste it into the Python tab in mBlock.")
