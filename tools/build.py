#!/usr/bin/env python3
"""Packs packs/BP and packs/RP into dist/MineChallenger.mcaddon."""
import pathlib, zipfile
root = pathlib.Path(__file__).resolve().parent.parent
target = root / "dist/MineChallenger.mcaddon"
target.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
    for pack in ("BP", "RP"):
        for f in sorted((root / "packs" / pack).rglob("*")):
            if f.is_file():
                info = zipfile.ZipInfo(f"MineChallenger_{pack}/{f.relative_to(root / 'packs' / pack).as_posix()}", (2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(info, f.read_bytes())
print(target, target.stat().st_size)
