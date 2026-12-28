#!/usr/bin/env python3
"""One release: bump the version (+0.0.1, or +0.1 with --minor), regenerate, test, pack."""
import pathlib, subprocess, sys
root = pathlib.Path(__file__).resolve().parent.parent
f = root / "VERSION"
before = f.read_text()
major, minor, patch = map(int, before.split("."))
f.write_text(f"{major}.{minor + 1}.0\n" if "--minor" in sys.argv else f"{major}.{minor}.{patch + 1}\n")
try:
    for cmd in ([sys.executable, "tools/generate.py"], ["node", "--test", "tests/run.mjs"], [sys.executable, "tools/build.py"]):
        subprocess.run(cmd, cwd=root, check=True)
except subprocess.CalledProcessError:
    f.write_text(before)
    sys.exit("release failed, version unchanged")
print("released", f.read_text().strip())
