#!/usr/bin/env python3
"""Packs packs/BP and packs/RP into dist/MineChallenger_v<version>.mcaddon."""
import pathlib, zipfile
root = pathlib.Path(__file__).resolve().parent.parent
target = root / f"dist/MineChallenger_v{(root / 'VERSION').read_text().strip()}.mcaddon"
target.parent.mkdir(exist_ok=True)
for old in target.parent.glob("MineChallenger*.mcaddon"): old.unlink()   # keep only the current release
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
    for pack in ("BP", "RP"):
        for f in sorted((root / "packs" / pack).rglob("*")):
            if f.is_file():
                info = zipfile.ZipInfo(f"MineChallenger_{pack}/{f.relative_to(root / 'packs' / pack).as_posix()}", (2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(info, f.read_bytes())
print(target, target.stat().st_size)
