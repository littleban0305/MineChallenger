#!/usr/bin/env python3
"""Generates every model, texture, animation, HUD and data file of the add-on.

Shapes are measured from images/01_R01_01.png and the HUD references of the spec.
Hand-written files (scripts, player.json) are not touched.
"""
import json, math, pathlib, re, shutil
from PIL import Image, ImageDraw, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent
BP, RP = ROOT / "packs/BP", ROOT / "packs/RP"
VERSION_TEXT = (ROOT / "VERSION").read_text().strip()      # changed only by tools/release.py
VERSION = [int(n) for n in VERSION_TEXT.split(".")]
ENGINE = [1, 26, 70]


def out(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- palette
# Colours sampled from the side-view reference image.
PALETTE = {"orange": "#C8681F", "orange_dark": "#B05117", "orange_side": "#B45921",
           "black": "#0B0907", "band": "#191714", "screw": "#2D2928", "barrel": "#15120E",
           # fists and bomb, sampled from images/00_global_01.png
           "skin": "#F0B37F"}
PALETTE2 = {"glove": "#2F2E34", "green": "#1E4929", "gold": "#997513", "navy": "#283048"}
SWATCH = {**{n: (i * 8, 0) for i, n in enumerate(PALETTE)}, **{n: (i * 8, 8) for i, n in enumerate(PALETTE2)}}


def gun_texture():
    # 128x128 image; model UVs stay in 64 units, so every unit is 2x2 pixels.
    im = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for n, (x, y) in SWATCH.items():
        d.rectangle([x * 2, y * 2, x * 2 + 15, y * 2 + 15], fill={**PALETTE, **PALETTE2}[n])
    # Black sleeve with soft highlights (image 00_global_03).
    for py in range(32, 128):
        for px in range(0, 64):
            x, y = px / 2, py / 2
            s = math.sin(x * .55 + math.sin(y * .22) * 2.2) * math.sin(y * .16 + x * .12)
            k = max(0, s) ** 3
            im.putpixel((px, py), (int(12 + 40 * k), int(14 + 46 * k), int(15 + 48 * k), 255))
    p = RP / "textures/entity/mch/rifle.png"
    p.parent.mkdir(parents=True, exist_ok=True)
    im.save(p)


# ---------------------------------------------------------------- rifle
# (u0,u1, v0,v1, half-width, colour, extra) in reference-image pixels:
# u = distance along the gun from the muzzle side, v = downwards.
W = 42
RIFLE = [
    # receiver and handguard
    (351, 617, 47, 151, W, "orange"), (617, 949, 47, 140, W, "orange"),
    (617, 785, 138, 232, W - 5, "orange_dark"), (785, 948, 138, 205, W - 5, "orange_dark"),
    (351, 949, 40, 48, 22, "black"), (360, 585, 150, 166, 24, "black"),
    # rear band, stock adapter, connector, stock and butt pad
    (949, 986, 40, 205, W + 5, "black"),
    (1098, 1142, 118, 162, 20, "black"),
    (1128, 1236, 88, 205, W - 8, "orange"), (1160, 1236, 200, 294, W - 8, "orange"),
    (1236, 1268, 80, 298, W - 6, "black"),
    # gas block, barrel, muzzle device
    (255, 352, 70, 108, 20, "black"), (242, 352, 104, 148, 20, "barrel"),
    (60, 250, 108, 136, 14, "barrel"), (-20, 74, 98, 146, 24, "black"),
    # charging handle rib
    (640, 875, 58, 73, W + 2, "black"), (622, 652, 50, 80, W + 9, "black"),
    # side vents, long slot, hex plate, screws
    (390, 556, 96, 134, W + 2, "black"), (372, 573, 104, 126, W + 2, "black"),
    (385, 468, 61, 77, W + 2, "black"), (492, 575, 61, 77, W + 2, "black"),
    (597, 832, 94, 122, W + 2, "black"),
    (746, 791, 155, 201, W - 2, "black"), (737, 800, 165, 190, W - 2, "black"),
    (628, 650, 137, 159, W - 2, "screw"), (887, 909, 156, 178, W - 2, "screw"),
]
GRIP_U, GRIP_V = 885, 260          # model origin: where the right hand holds


def box(u0, u1, v0, v1, w, color, s):
    """Image-space box -> geometry cube with muzzle towards +Z, up +Y."""
    x, y = SWATCH[color]
    face = lambda c: {"uv": [SWATCH[c][0] + 2, SWATCH[c][1] + 2], "uv_size": [4, 4]}
    side = "orange_side" if color == "orange" else color
    return {"origin": [-w * s, (GRIP_V - v1) * s, (GRIP_U - u1) * s],
            "size": [2 * w * s, (v1 - v0) * s, (u1 - u0) * s],
            "uv": {f: face(color if f in ("up", "east", "west") else side)
                   for f in ("north", "south", "east", "west", "up", "down")}}


def rotated(cube, pivot, rot):
    return {**cube, "pivot": pivot, "rotation": rot}


def ring(u, v, r, thick, depth, s):
    """Octagonal ring sight, facing along the barrel."""
    cubes, cy, cz = [], (GRIP_V - v) * s, (GRIP_U - u) * s
    half = r * math.tan(math.pi / 8) * 1.04
    for i in range(8):
        c = box(u - depth, u + depth, v - r, v - r + thick, half, "black", s)
        cubes.append(rotated(c, [0, cy, cz], [0, 0, i * 45]))
    return cubes


def r3(o):
    if isinstance(o, float): return round(o, 4)
    if isinstance(o, list): return [r3(x) for x in o]
    if isinstance(o, dict): return {k: r3(v) for k, v in o.items()}
    return o


SIGHT_V = 0     # both ring centres share this height, so they line up when aiming


def rifle_cubes(s):
    c = [box(*p, s) for p in RIFLE]
    # grip, raked backwards
    g = box(836, 940, 200, 360, W - 14, "orange_dark", s)
    c.append(rotated(g, [0, (GRIP_V - 205) * s, (GRIP_U - 885) * s], [-9, 0, 0]))
    # stock adapter, sloping down towards the back
    a = box(975, 1108, 54, 176, W - 3, "orange", s)
    c.append(rotated(a, [0, (GRIP_V - 54) * s, (GRIP_U - 975) * s], [9, 0, 0]))
    # sights
    c += [box(306, 346, 22, 72, 9, "black", s), box(900, 942, 22, 48, 26, "black", s)]
    c += ring(323, SIGHT_V, 22, 8, 6, s) + ring(918, SIGHT_V, 30, 10, 8, s)
    return c


def magazine_cubes(s):
    c = []
    for i, (u0, u1, v0, v1) in enumerate([(652, 776, 225, 290), (634, 760, 283, 340), (606, 746, 332, 384)]):
        m = box(u0, u1, v0, v1, W - 18 if i < 2 else W - 14, "black", s)
        c.append(rotated(m, [0, (GRIP_V - v0) * s, (GRIP_U - (u0 + u1) / 2) * s], [8 + 5 * i, 0, 0]))
    return c


FP, TP = 1 / 36, 1 / 52
EYE = 27.44                         # the camera, in model pixels; measured from both ring sights in the owner's screenshot
GUN_POS = [5.6, -9.2, 16.0]         # right, up, forward from the eye (model pixels)
GUN_ROT = [7, -5]                  # muzzle up, muzzle towards the centre


def move(cubes, d):
    for c in cubes:
        c["origin"] = [a + b for a, b in zip(c["origin"], d)]
        if "pivot" in c: c["pivot"] = [a + b for a, b in zip(c["pivot"], d)]
    return cubes


def arm(shoulder, hand, thick):
    """Sleeve from below the view to the gun."""
    d = [h - s for h, s in zip(hand, shoulder)]
    L = math.sqrt(sum(x * x for x in d))
    pitch = math.degrees(math.asin(d[1] / L))
    yaw = math.degrees(math.atan2(d[0], d[2]))
    cubes = []
    for a, b, t in ((0, 1, thick),):
        uv = {"uv": [0, 16], "uv_size": [32, 48]}
        cubes.append({"origin": [shoulder[0] - t / 2, shoulder[1] - t / 2, shoulder[2] + a * L],
                      "size": [t, t, (b - a) * L], "pivot": shoulder, "rotation": [pitch, yaw, 0],
                      "uv": {f: uv for f in ("north", "south", "east", "west", "up", "down")}})
    return cubes


HAND = [1.7, 2.2, 10.5]            # supporting hand, relative to the grip
MAG = [0, -1.3, 5.2]               # middle of the magazine, relative to the grip
HELD = [0, 2.4, 1.2]               # the spare magazine stands on top of the hand


def support(side, sx, grip):
    hand = [grip[0] + sx * HAND[0], grip[1] + HAND[1], grip[2] + HAND[2]]
    spare = move(magazine_cubes(FP), [hand[i] - MAG[i] + HELD[i] for i in range(3)])
    return [{"name": f"fp_sup_{side}", "parent": "fp_gun", "pivot": hand, "cubes": arm([grip[0] + sx * 14.1, EYE - 20, 3], hand, 4.4)},
            {"name": f"fp_new_{side}", "parent": f"fp_sup_{side}", "pivot": hand, "cubes": spare}]


def rifle_geometry():
    grip = [GUN_POS[0], EYE + GUN_POS[1], GUN_POS[2]]
    gun = move(rifle_cubes(FP), grip)
    mag = move(magazine_cubes(FP), grip)
    behind = lambda c: GRIP_U - (c["origin"][2] + c["size"][2] / 2 - grip[2]) / FP > 990
    stock, gun = [c for c in gun if behind(c)], [c for c in gun if not behind(c)]
    # Skeleton names match the player's, so the pose of the holder is inherited.
    bones = [
        {"name": "root", "pivot": [0, 0, 0]},
        {"name": "waist", "parent": "root", "pivot": [0, 12, 0]},
        {"name": "body", "parent": "waist", "pivot": [0, 24, 0]},
        {"name": "rightArm", "parent": "body", "pivot": [-5, 22, 0]},
        {"name": "rightItem", "parent": "rightArm", "pivot": [-6, 15, 1]},
        {"name": "fp_view", "parent": "body", "pivot": [0, 24, 0]},
        {"name": "fp_rig", "parent": "fp_view", "pivot": grip},
        {"name": "fp_gun", "parent": "fp_rig", "pivot": grip, "cubes": gun},
        {"name": "fp_stock", "parent": "fp_gun", "pivot": [grip[0], grip[1] + (GRIP_V - 60) * FP, grip[2] + (GRIP_U - 980) * FP], "cubes": stock},
        {"name": "fp_mag", "parent": "fp_gun", "pivot": grip, "cubes": mag},
        # Trigger arm at the grip, supporting arm at the handguard; mirrored for the left-handed view.
        {"name": "fp_arms_right", "parent": "fp_gun", "pivot": grip, "cubes": arm([.6, EYE - 22, 3], [grip[0] - .4, grip[1] - 1.2, grip[2] + .4], 2.8)},
        {"name": "fp_arms_left", "parent": "fp_gun", "pivot": grip, "cubes": arm([2 * grip[0] - .6, EYE - 22, 3], [grip[0] + .4, grip[1] - 1.2, grip[2] + .4], 2.8)},
        *(bone for side, sx in (("right", -1), ("left", 1)) for bone in support(side, sx, grip)),
        {"name": "tp_gun", "parent": "rightItem", "pivot": [-6, 13, 0], "rotation": [-90, -180, 0],
         "cubes": move(rifle_cubes(TP) + magazine_cubes(TP), [-6, 13, 0])},
    ]
    out(RP / "models/entity/mch/rifle.geo.json", r3({
        "format_version": "1.16.0",
        "minecraft:geometry": [{
            "description": {"identifier": "geometry.mch.rifle", "texture_width": 64, "texture_height": 64,
                            "visible_bounds_width": 6, "visible_bounds_height": 6, "visible_bounds_offset": [0, 1, 0]},
            "bones": bones}]}))


def glide(rows, at):
    """Smooth pass through key values without stopping at each one and without overshooting: a monotone cubic
    curve (idea: glide() in the owner's reference models.py). rows are (time, value, value, ...)."""
    n = next((n for n in range(1, len(rows)) if at <= rows[n][0] + 1e-9), len(rows) - 1)
    slope = lambda i, k: (rows[i + 1][k] - rows[i][k]) / (rows[i + 1][0] - rows[i][0])
    def speed(i, k):
        if i in (0, len(rows) - 1): return 0
        a, b = slope(i - 1, k), slope(i, k)
        return 0 if a * b <= 0 else 2 * a * b / (a + b)
    h = rows[n][0] - rows[n - 1][0]; u = min(1, max(0, (at - rows[n - 1][0]) / h))
    return [rows[n - 1][k] * (2*u**3 - 3*u*u + 1) + speed(n - 1, k) * h * (u**3 - 2*u*u + u)
            + rows[n][k] * (3*u*u - 2*u**3) + speed(n, k) * h * (u**3 - u*u) for k in range(1, len(rows[0]))]


def quat(e):
    x, y, z = (math.radians(v) / 2 for v in e)
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    return [cx*cy*cz + sx*sy*sz, sx*cy*cz - cx*sy*sz, cx*sy*cz + sx*cy*sz, cx*cy*sz - sx*sy*cz]


def quats(rows):
    """Turning keys as quaternions, so that a combined turn is one turn and not three separate ones."""
    made = []
    for at, *e in rows:
        q = quat(e)
        if made and sum(i * j for i, j in zip(q, made[-1][1:])) < 0: q = [-i for i in q]
        made.append((at, *q))
    return made


def degrees(q):
    n = math.sqrt(sum(i * i for i in q)); w, x, y, z = (i / n for i in q)
    return [math.degrees(math.atan2(2 * (w*x + y*z), 1 - 2 * (x*x + y*y))), math.degrees(math.asin(max(-1, min(1, 2 * (w*y - z*x))))),
            math.degrees(math.atan2(2 * (w*z + x*y), 1 - 2 * (y*y + z*z)))]


def turned(e, p):
    """Point p after turning by e (degrees), in the same order as the game: x, then y, then z."""
    x, y, z = p
    for (i, j), v in zip((("y", "z"), ("z", "x"), ("x", "y")), e):
        s, c, d = math.sin(math.radians(v)), math.cos(math.radians(v)), {"x": x, "y": y, "z": z}
        d[i], d[j] = d[i] * c - d[j] * s, d[i] * s + d[j] * c
        x, y, z = d["x"], d["y"], d["z"]
    return x, y, z


def steady(pos, rot, points, blur=.03, tol=.02):
    """Key frames whose in-between frames stay on the intended path (idea: steady() in the owner's reference models.py).

    The game interpolates x, y and z separately, so a big combined turn wobbles, most of all far from the pivot.
    The true path is computed 120 times a second with whole poses, corners rounded off over `blur` seconds. Then
    frames are dropped only while every watched point stays within `tol` pixels of that path. Position and
    rotation always share one list of times. Returns (time, position, rotation) rows."""
    end = max(rows[-1][0] for rows in (pos, rot)); count = round(end * 120)
    spin = quats(rot)
    def soft(rows, at):
        w = min(blur, at, end - at)
        if w < 1e-6: return glide(rows, at)
        parts = [(4 - abs(k), glide(rows, at + w * k / 4)) for k in range(-3, 4)]
        return [sum(n * p[i] for n, p in parts) / 16 for i in range(len(rows[0]) - 1)]
    path = [(end * k / count, soft(pos, end * k / count), degrees(soft(spin, end * k / count))) for k in range(count + 1)]
    where = lambda p, e: [[q + m for q, m in zip(turned(e, point), p)] for point in points]
    true = [where(p, e) for _, p, e in path]
    def ok(a, b):
        for i in range(a + 1, b):
            u = (i - a) / (b - a); mid = lambda n: [x + (y - x) * u for x, y in zip(path[a][n], path[b][n])]
            if any(math.dist(p, q) > tol for p, q in zip(where(mid(1), mid(2)), true[i])): return False
        return True
    keep, a = [0], 0
    while a < count:
        b = a + 1
        while b < count and ok(a, b + 1): b += 1
        keep.append(b); a = b
    return [path[i] for i in keep]


# Key poses (seconds, x, y, z), right-handed view. Turning: x = muzzle up, y = muzzle right, z = roll.
SEAT = (MAG[0] + HAND[0], MAG[1] - HAND[1] - HELD[1], MAG[2] - HAND[2] - HELD[2])   # hand puts the magazine into the well
NEAR = (SEAT[0] - 2.4, SEAT[1] - 3.2, SEAT[2])
ZERO = (0, 0, 0)
DRAW = {"rig_position": [(0, 2, -13, -3), (.17, .7, -3.4, -.8), (.31, -.15, .75, .3), (.43, .03, -.18, 0), (.55, 0, 0, 0)],
        "rig_rotation": [(0, -42, 18, -30), (.17, -9, 7, -13), (.31, 4.5, -2, 4), (.43, -.9, .4, -.8), (.55, 0, 0, 0)]}
# Tip the rifle up and over, let the old magazine fall, bring a new one, lay the rifle flat, push it home, settle.
RELOAD = {
    "gun_position": [(0, *ZERO), (.12, -.5, .5, .7), (.3, -1.5, 2, 2.6), (.55, -1.5, 2.9, 2.6), (.78, -1.9, 2.5, 3), (.97, -2.9, 1.7, 3.6), (1.06, -2.95, 2.25, 3.5),
                     (1.17, -2.8, 1.6, 3.5), (1.38, -.5, -.5, .5), (1.5, .03, .1, 0), (1.6, *ZERO)],
    "gun_rotation": [(0, *ZERO), (.12, 3, -4, 9), (.3, 13, -14, 30), (.55, 18, -20, 41), (.78, 11, -27, 38), (.97, 1, -38, 28), (1.06, 4.5, -37, 24),
                     (1.17, 1, -36, 26), (1.38, -2.2, -3, 1), (1.5, .6, .4, -.8), (1.6, *ZERO)],
    "hand_position": [(0, *ZERO), (.14, -2.6, -4, -3.4), (.34, -5, -12.5, -8), (.52, -5, -11.5, -8), (.8, NEAR[0] - .6, NEAR[1] - .8, NEAR[2]), (.96, SEAT[0] - .2, SEAT[1] - 1.1, SEAT[2]),
                      (1.06, *SEAT), (1.16, *SEAT), (1.42, -.7, -1.1, -.9), (1.6, *ZERO)],
    "hand_rotation": [(0, *ZERO), (.34, 14, 10, 0), (.8, 3, 6, 0), (1.0, *ZERO), (1.6, *ZERO)],
    "old_position": [(0, *ZERO), (.17, *ZERO), (.43, -1.2, -11, -1), (.75, *ZERO), (1.6, *ZERO)],
    "new_rotation": [(0, *ZERO), (.34, 22, -22, 26), (.8, 6, -3, 7), (.98, *ZERO), (1.6, *ZERO)]}
RELOAD_SWAP, INSPECT_SWAP = (.42, 1.1), (.55, 2.72)             # between these seconds the hand holds the magazine
INSPECT = {
    "gun_position": [(0, *ZERO), (.35, -1.4, 1.6, 2.8), (.7, -1.2, 1.7, 3), (1.6, -1, 2, 3.1), (2.4, -1.1, 1.8, 3), (2.62, -1.45, 2, 3), (2.8, -1.3, 1.5, 3), (3.15, -1.2, .6, 3),
                     (3.55, -2.6, -.5, 5), (4.1, -2.7, -.2, 5.1), (4.5, -2.5, -.5, 4.9), (4.85, -.1, -.3, .2), (5, *ZERO)],
    "gun_rotation": [(0, *ZERO), (.35, 12, -19, 31), (.7, 12.5, -20.5, 33), (1.6, 10.5, -23, 35), (2.4, 11.5, -21, 33), (2.62, 14, -20, 30), (2.8, 11, -20, 31), (3.15, 9, -10, -8),
                     (3.55, 16, -4, -60), (4.1, 18.5, -1.5, -68), (4.5, 16.5, -3, -63), (4.85, -1.2, .4, 3), (5, *ZERO)],
    "hand_position": [(0, *ZERO), (.35, *SEAT), (.58, *SEAT), (.8, *NEAR), (1.15, -4.4, -4.6, -7), (1.7, -4.5, -4.1, -7), (2.15, -4.3, -4.5, -7), (2.42, *NEAR), (2.62, *SEAT), (2.86, *SEAT),
                      (3.3, -3, -6, -5), (4.5, -3, -6, -5), (5, *ZERO)],
    "hand_rotation": [(0, *ZERO), (.8, *ZERO), (1.15, 6, 14, 0), (2.15, 6, 14, 0), (2.45, *ZERO), (5, *ZERO)],
    "new_rotation": [(0, *ZERO), (.8, *ZERO), (1.2, -10, 40, -18), (1.7, -10, -50, 14), (2.15, -4, 10, 0), (2.45, *ZERO), (5, *ZERO)]}


def hand_work():
    """Reload, inspection and draw of the rifle, timed from the owner's screen recording. Recoil is a spring, see rifle_client."""
    bones_of = {"rig": ["fp_rig"], "gun": ["fp_gun"], "hand": ["fp_sup_right", "fp_sup_left"],
                "old": ["fp_mag"], "new": ["fp_new_right", "fp_new_left"]}
    watch = {"rig": [(0, 5, 22), (0, 3, -12)], "gun": [(0, 5, 22), (0, 3, -12)]}      # muzzle and butt
    def anim(plan, clock):
        bones, length = {}, 0
        cell = lambda v, flip: 0 if abs(v) < .0005 else f"{v:.3f} * v.s" if flip else round(v, 3)
        for part in dict.fromkeys(name.split("_")[0] for name in plan):
            pos, rot = (plan.get(f"{part}_{c}") for c in ("position", "rotation"))
            made = {}
            still = [(0, 0, 0, 0), ((pos or rot)[-1][0], 0, 0, 0)]
            rows = steady(pos or still, rot or still, watch.get(part, [(0, 0, 5), (3, 3, 0)]))
            length = max(length, rows[-1][0])
            if pos: made["position"] = {f"{at:.4f}": [cell(v, m) for v, m in zip(p, (True, False, False))] for at, p, _ in rows}
            if rot: made["rotation"] = {f"{at:.4f}": [cell(v, m) for v, m in zip(e, (False, True, True))] for at, _, e in rows}
            for b in bones_of[part]: bones[b] = made
        return {"loop": "hold_on_last_frame", "animation_length": length, "anim_time_update": clock, "bones": bones}
    return {"animation.mch.rifle.draw": anim(DRAW, "v.draw_t"),
            "animation.mch.rifle.reload": anim(RELOAD, "v.reload_t"),
            "animation.mch.rifle.inspect": anim(INSPECT, "v.inspect_t")}


def damp(var, target, seconds):
    """Molang for a critically damped spring: var follows target and never changes speed abruptly, at any frame rate."""
    return (f"v.q_o = {2 / seconds:.3f}; v.q_x = v.q_o * v.dt; v.q_e = 1.0 / (1.0 + v.q_x + 0.48 * v.q_x * v.q_x + 0.235 * v.q_x * v.q_x * v.q_x); "
            f"v.q_g = {target}; v.q_c = {var} - v.q_g; v.q_m = ({var}_v + v.q_o * v.q_c) * v.dt; "
            f"{var}_v = ({var}_v - v.q_o * v.q_m) * v.q_e; {var} = v.q_g + (v.q_c + v.q_m) * v.q_e;")


KICK = ("v.hit = v.shot >= 0.0 && v.shot != {0} ? 1.0 : 0.0; v.kick_v = v.kick_v + v.hit * 109.0; "
        "v.side = v.hit > 0.5 ? math.random(-1.0, 1.0) : v.side; v.shot = {0};")          # one push of size 1 per bullet


def player_client():
    """The vanilla player with rifle poses added, so that everyone (the owner in third person too) sees them."""
    d = json.loads((ROOT / "tools/vanilla/player.entity.json").read_text(encoding="utf-8"))
    desc = d["minecraft:client_entity"]["description"]
    P = lambda n: f"q.property('mch:{n}')"
    names = ("aim", "slide", "reload", "inspect")
    own = lambda text: re.sub(r"\bv\.(?!mch_)", "v.mch_", text)
    desc["scripts"]["initialize"] += [f"v.mch_{n} = 0.0; v.mch_{n}_v = 0.0;" for n in (*names, "kick")] + ["v.mch_t = 0.0;", "v.mch_shot = -1.0;", "v.mch_side = 0.0;"]
    desc["scripts"]["pre_animation"] += [
        "v.mch_dt = math.min(q.delta_time, 0.05);",
        *(own(damp(f"v.{n}", P(p), .09)) for n, p in zip(names, ("aiming", "sliding", "reloading", "inspecting"))),
        own(KICK.format(P("shot"))), own(damp("v.kick", "0.0", .05)),
        f"v.mch_t = {P('reloading')} ? v.mch_t + q.delta_time : 0.0;"]
    away = "!v.is_first_person && !v.map_face_icon && q.is_alive"
    desc["animations"].update({"mch_hold": "animation.mch.player.hold", "mch_slide": "animation.mch.player.slide"})
    desc["scripts"]["animate"] += [{"mch_slide": f"{away} && {P('sliding')}"}, {"mch_hold": f"{away} && {P('armed')}"}]
    out(RP / "entity/player.entity.json", d)
    look = "math.clamp(q.target_x_rotation, -60.0, 60.0) - q.is_sneaking * (1.0 - v.mch_slide) * 28.0 + v.mch_slide * 40.0"
    turned = "math.clamp(q.target_y_rotation, -50.0, 50.0)"
    out(RP / "animations/mch_player.animation.json", {"format_version": "1.10.0", "animations": {
        # Hip: elbows low, rifle across the chest. Aiming: both arms up, rifle at eye height.
        "animation.mch.player.hold": {"loop": True, "override_previous_animation": True, "bones": {
            "rightarm": {
                "rotation": [f"-72.0 - v.mch_aim * 20.0 + {look} - v.mch_reload * 14.0 - v.mch_inspect * 12.0 - v.mch_kick * 5.0",
                             f"{turned} - 14.0 + v.mch_aim * 6.0 - (v.mch_reload + v.mch_inspect) * 16.0", 0],
                "position": [0, 0, "v.mch_kick * 0.6"]},
            "leftarm": {
                "rotation": [f"-76.0 - v.mch_aim * 14.0 + {look} + v.mch_reload * (24.0 + math.sin(v.mch_t * 450.0) * 26.0) - v.mch_inspect * 14.0",
                             f"{turned} + 40.0 - v.mch_aim * 4.0 - v.mch_reload * 10.0", 0],
                "position": [0, 0, "v.mch_kick * 0.6"]}}},
        # Feet first, leaning back, one leg stretched out.
        "animation.mch.player.slide": {"loop": True, "override_previous_animation": True, "bones": {
            "root": {"position": [0, 1.5, 4], "rotation": [-58, 0, 0]},
            "body": {"rotation": [0, 0, 0]},
            "head": {"rotation": [f"40.0 + q.target_x_rotation * 0.5", "q.target_y_rotation", 0]},
            "leftarm": {"rotation": [20, 0, -38]}, "rightarm": {"rotation": [-24, 0, 12]},
            "rightleg": {"rotation": [-30, 6, 0]}, "leftleg": {"rotation": [-6, -6, 0]}}}}})


def rifle_client():
    P = lambda n: f"c.owning_entity->q.property('mch:{n}')"   # proven in the game (v0.1.5)
    # Aiming puts the ring sights exactly on the screen centre: x 0, sight height = eye height.
    sight = (GRIP_V - SIGHT_V) * FP
    ads = [-GUN_POS[0], -GUN_POS[1] - sight, (1337 - GRIP_U) * FP - GUN_POS[2]]   # eye just behind the butt
    out(RP / "animations/mch_rifle.animation.json", r3({
        "format_version": "1.10.0",
        "animations": {
            "animation.mch.rifle.first_person": {"loop": True, "bones": {
                "fp_rig": {
                    "position": [
                        f"math.lerp(v.hand ? {-2 * GUN_POS[0]} : 0.0, {ads[0]}, v.aim) + v.px * (1.0 - v.aim) + (v.bob_x - v.arc * 0.5) * v.s",
                        f"v.aim * {ads[1]} + v.py * (1.0 - v.aim) - v.slide * 1.2 + v.bob_y - v.arc * 0.7 + v.kick * 0.1 * v.k",
                        f"v.aim * {ads[2]} + v.pz * (1.0 - v.aim) - (v.kick * 1.15 + v.climb * 0.3) * v.k"],
                    "rotation": [f"{GUN_ROT[0]} * (1.0 - v.aim) + (v.kick * 2.4 + v.climb * 0.9) * v.k + v.bob_y * 1.2",
                                 f"(v.hand ? {-GUN_ROT[1]} : {GUN_ROT[1]}) * (1.0 - v.aim) + v.twist * 0.5 * v.k",
                                 "(v.slide * 24.0 - v.arc * 6.0 + v.bob_x * 2.0) * v.s + v.twist * 1.1 * v.k"]},
                "fp_mag": {"scale": ["1.0 - v.held"] * 3},
                "fp_stock": {"rotation": ["v.aim * -7.7", 0, 0]},
                "fp_arms_right": {"scale": ["v.hand ? 0.0 : 1.0"] * 3},
                "fp_arms_left": {"scale": ["v.hand ? 1.0 : 0.0"] * 3},
                "fp_sup_right": {"scale": ["v.hand ? 0.0 : 1.0"] * 3},
                "fp_sup_left": {"scale": ["v.hand ? 1.0 : 0.0"] * 3},
                **{f"fp_new_{s}": {"scale": ["v.held"] * 3} for s in ("right", "left")},
                "tp_gun": {"scale": [0, 0, 0]}}},
            **hand_work(),
            "animation.mch.rifle.third_person": {"loop": True, "bones": {"fp_view": {"scale": [0, 0, 0]}}}}}))
    out(RP / "attachables/mch_rifle.entity.json", {
        "format_version": "1.10.0",
        "minecraft:attachable": {"description": {
            "identifier": "mch:assault_rifle",
            "materials": {"default": "entity_alphatest", "enchanted": "entity_alphatest_glint"},
            "textures": {"default": "textures/entity/mch/rifle", "enchanted": "textures/misc/enchanted_item_glint"},
            "geometry": {"default": "geometry.mch.rifle"},
            "animations": {"first_person": "animation.mch.rifle.first_person",
                           "third_person": "animation.mch.rifle.third_person",
                           "reload": "animation.mch.rifle.reload", "inspect": "animation.mch.rifle.inspect",
                           "draw": "animation.mch.rifle.draw"},
            "scripts": {
                "initialize": [*(f"v.{n} = 0.0; v.{n}_v = 0.0;" for n in ("aim", "slide", "kick", "climb", "twist", "move", "px", "py", "pz")),
                               *(f"v.{n} = 0.0;" for n in ("arc", "bob_x", "bob_y", "side", "held", "draw_t", "wait", "hand", "dt",
                                                          "reload_t", "reload_on", "reload_w", "inspect_t", "inspect_on", "inspect_w")),
                               "v.shot = -1.0;", "v.k = 1.0;", "v.s = 1.0;"],
                "pre_animation": [
                    "v.dt = math.min(q.delta_time, 0.05);",
                    f"v.hand = {P('left_hand')};", "v.s = v.hand ? -1.0 : 1.0;",
                    *(damp(f"v.p{x}", P(f"pos_{x}"), .1) for x in "xyz"),
                    damp("v.aim", P("aiming"), .075), damp("v.slide", P("sliding"), .1),
                    "v.arc = math.sin(math.clamp(v.aim, 0.0, 1.0) * 180.0);",          # the rifle swings through a small arc on its way to the eye
                    "v.k = 1.0 - v.aim * 0.65;",
                    KICK.format(P("shot")), damp("v.kick", "0.0", .05),                # recoil: every bullet pushes the same spring, so bursts flow
                    damp("v.climb", P("firing"), .14), damp("v.twist", f"{P('firing')} ? v.side : 0.0", .06),
                    damp("v.move", "math.clamp(c.owning_entity->q.modified_move_speed, 0.0, 1.0) * (1.0 - v.slide)", .12),
                    "v.bob_x = (math.cos(c.owning_entity->q.modified_distance_moved * 38.17) * v.move * 0.28 + math.sin(q.life_time * 50.0) * 0.05) * (1.0 - v.aim * 0.93);",
                    "v.bob_y = (math.sin(c.owning_entity->q.modified_distance_moved * 76.34) * v.move * 0.16 + math.sin(q.life_time * 100.0) * 0.07) * (1.0 - v.aim * 0.93);",
                    # work animations fade out when they are interrupted instead of snapping back
                    *(line for n, p in (("reload", "reloading"), ("inspect", "inspecting")) for line in (
                        f"v.{n}_t = {P(p)} && !v.{n}_on ? 0.0 : v.{n}_t + v.dt;", f"v.{n}_on = {P(p)};",
                        f"v.{n}_w = v.{n}_on ? 1.0 : math.max(0.0, v.{n}_w - v.dt * 6.0);")),
                    f"v.held = (v.reload_on && v.reload_t > {RELOAD_SWAP[0]} && v.reload_t < {RELOAD_SWAP[1]}) || (v.inspect_on && !v.reload_on && v.inspect_t > {INSPECT_SWAP[0]} && v.inspect_t < {INSPECT_SWAP[1]}) ? 1.0 : 0.0;",
                    f"v.wait = {P('armed')} ? 0.0 : v.wait + q.delta_time;",            # out of sight until the draw starts, but never for long
                    f"v.draw_t = {P('armed')} || v.wait > 0.4 ? v.draw_t + q.delta_time : 0.0;"],
                "animate": [{"first_person": "c.is_first_person"}, {"third_person": "!c.is_first_person"},
                            {"draw": "c.is_first_person && v.draw_t < 0.55"},
                            {"reload": "c.is_first_person ? v.reload_w : 0.0"},
                            {"inspect": "c.is_first_person ? v.inspect_w * (1.0 - v.reload_w) : 0.0"}]},
            "render_controllers": ["controller.render.item_default"]}}})


# ---------------------------------------------------------------- fists and bomb
def solid(origin, size, color, **more):
    x, y = SWATCH[color]
    return {"origin": origin, "size": size, **more,
            "uv": {f: {"uv": [x + 2, y + 2], "uv_size": [4, 4]} for f in ("north", "south", "east", "west", "up", "down")}}


def bomb_cubes(x, y, z, r):
    """Round green body, gold collar and navy lever, as in the fourth slot of image 1."""
    c = []
    for turn in (0, 45):
        rot = {"pivot": [x, y, z], "rotation": [0, turn, 0]}
        for w, h in ((.98, .5), (.86, 1.1), (.62, 1.6), (.38, 1.9)):
            c.append(solid([x - w * r * .92, y - h * r / 2, z - w * r * .92], [w * r * 1.84, h * r, w * r * 1.84], "green", **rot))
        c.append(solid([x - r * .36, y + r * .93, z - r * .36], [r * .72, r * .2, r * .72], "gold", **rot))
    c.append(solid([x - r * .24, y + r * 1.1, z - r * .24], [r * .48, r * .6, r * .48], "navy"))
    c.append(solid([x - r * .2, y + r * 1.62, z - r * .3], [r * .4, r * .2, r * 1.2], "navy"))
    c.append(solid([x - r * .2, y + r * .2, z + r * .85], [r * .4, r * 1.6, r * .18], "navy", pivot=[x, y + r * 1.6, z + r * .9], rotation=[-14, 0, 0]))
    return c


def glove(x, y, z, s, side):
    """Dark glove with bare finger strip, as in the third slot of image 1."""
    return [solid([x - s / 2, y - s / 2, z - s / 2], [s, s, s], "glove"),
            solid([x - s * .46, y - s * .52, z + s * .1], [s * .92, s * .5, s * .46], "skin"),
            solid([x - s * .5 * side - s * .1, y - s * .2, z - s * .2], [s * .2, s * .34, s * .6], "skin")]


SKELETON = [{"name": "root", "pivot": [0, 0, 0]}, {"name": "waist", "parent": "root", "pivot": [0, 12, 0]},
            {"name": "body", "parent": "waist", "pivot": [0, 24, 0]}, {"name": "rightArm", "parent": "body", "pivot": [-5, 22, 0]},
            {"name": "rightItem", "parent": "rightArm", "pivot": [-6, 15, 1]}, {"name": "leftArm", "parent": "body", "pivot": [5, 22, 0]}]


def hand_items():
    fist = lambda sx: arm([sx * 11, EYE - 14, 5], [sx * 6.5, EYE - 7.2, 14], 3.6) + glove(sx * 6.3, EYE - 6.6, 15.5, 4.2, sx)
    models = {
        "fists": [
            {"name": "fp_right", "parent": "body", "pivot": [0, 24, 0], "cubes": fist(1) + fist(-1)},
            {"name": "tp_right", "parent": "rightArm", "pivot": [-6, 12, 0], "cubes": [solid([-8.3, 11.6, -2.3], [4.6, 4.8, 4.6], "glove")]},
            {"name": "tp_left", "parent": "leftArm", "pivot": [6, 12, 0], "cubes": [solid([3.7, 11.6, -2.3], [4.6, 4.8, 4.6], "glove")]}],
        "bomb": [
            {"name": "fp_right", "parent": "body", "pivot": [0, 24, 0],
             "cubes": arm([12, EYE - 15, 5], [7.3, EYE - 8, 14], 3.6) + bomb_cubes(6.8, EYE - 5.6, 15.5, 2.7)},
            {"name": "tp_right", "parent": "rightItem", "pivot": [-6, 12, 0], "cubes": bomb_cubes(-6, 11, 0, 2.2)}]}
    for name, bones in models.items():
        out(RP / f"models/entity/mch/{name}.geo.json", r3({"format_version": "1.16.0", "minecraft:geometry": [{
            "description": {"identifier": f"geometry.mch.{name}", "texture_width": 64, "texture_height": 64,
                            "visible_bounds_width": 6, "visible_bounds_height": 6, "visible_bounds_offset": [0, 1, 0]},
            "bones": SKELETON + bones}]}))
        out(RP / f"attachables/mch_{name}.entity.json", {"format_version": "1.10.0", "minecraft:attachable": {"description": {
            "identifier": f"mch:{name}", "materials": {"default": "entity_alphatest", "enchanted": "entity_alphatest_glint"},
            "textures": {"default": "textures/entity/mch/rifle", "enchanted": "textures/misc/enchanted_item_glint"},
            "geometry": {"default": f"geometry.mch.{name}"},
            "animations": {"first_person": "animation.mch.hand.first_person", "third_person": "animation.mch.hand.third_person"},
            "scripts": {"animate": [{"first_person": "c.is_first_person"}, {"third_person": "!c.is_first_person"}]},
            "render_controllers": ["controller.render.item_default"]}}})
    out(RP / "animations/mch_hand.animation.json", {"format_version": "1.10.0", "animations": {
        "animation.mch.hand.first_person": {"loop": True, "bones": {"tp_right": {"scale": 0}, "tp_left": {"scale": 0}}},
        "animation.mch.hand.third_person": {"loop": True, "bones": {"fp_right": {"scale": 0}}}}})
    # the thrown bomb
    out(RP / "models/entity/mch/thrown_bomb.geo.json", r3({"format_version": "1.16.0", "minecraft:geometry": [{
        "description": {"identifier": "geometry.mch.thrown_bomb", "texture_width": 64, "texture_height": 64,
                        "visible_bounds_width": 2, "visible_bounds_height": 2, "visible_bounds_offset": [0, .5, 0]},
        "bones": [{"name": "bomb", "pivot": [0, 3, 0], "cubes": bomb_cubes(0, 3, 0, 3)}]}]}))
    out(RP / "entity/mch_bomb.entity.json", {"format_version": "1.26.70", "minecraft:client_entity": {"description": {
        "identifier": "mch:bomb", "materials": {"default": "entity_alphatest"},
        "textures": {"default": "textures/entity/mch/rifle"}, "geometry": {"default": "geometry.mch.thrown_bomb"},
        "render_controllers": ["controller.render.default"]}}})
    out(BP / "entities/bomb.json", {"format_version": "1.26.70", "minecraft:entity": {
        "description": {"identifier": "mch:bomb", "is_summonable": True, "is_spawnable": False},
        "components": {"minecraft:type_family": {"family": ["mch_bomb", "inanimate"]}, "minecraft:health": {"value": 1, "max": 1},
            "minecraft:collision_box": {"width": .3, "height": .3}, "minecraft:physics": {}}}})


# ---------------------------------------------------------------- blocks / dummy
def blocks():
    # Grey room with darker lines and crosses, like the background of images 1 and 3.
    im = Image.new("RGB", (64, 64), "#888A99")
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 63, 1], fill="#7D808F"); d.rectangle([0, 0, 1, 63], fill="#7D808F")
    for a, b in ((0, 9), (54, 63)):
        d.rectangle([a, 0, b, 3], fill="#6E707E"); d.rectangle([0, a, 3, b], fill="#6E707E")
    p = RP / "textures/blocks/mch/tile.png"; p.parent.mkdir(parents=True, exist_ok=True); im.save(p)
    out(RP / "textures/terrain_texture.json", {"resource_pack_name": "mch", "texture_name": "atlas.terrain",
        "texture_data": {"mch_tile": {"textures": "textures/blocks/mch/tile"}, "mch_clear": {"textures": "textures/blocks/mch/clear"}}})
    base = {"minecraft:light_emission": 15, "minecraft:destructible_by_explosion": False,
            "minecraft:destructible_by_mining": {"base_time_to_destroy": 1.5},
            "minecraft:material_instances": {"*": {"texture": "mch_tile", "render_method": "opaque"}}}
    out(BP / "blocks/tile.json", {"format_version": "1.26.70", "minecraft:block": {
        "description": {"identifier": "mch:tile", "menu_category": {"category": "construction"}},
        "components": {**base, "minecraft:geometry": "minecraft:geometry.full_block"}}})
    # Collision: 16 one-pixel steps, which players walk over like a smooth ramp, rising towards +Z.
    steps = [{"min": [0, 0, i], "max": [16, i + 1, 16]} for i in range(16)]
    out(BP / "blocks/slope.json", {"format_version": "1.26.70", "minecraft:block": {
        "description": {"identifier": "mch:slope", "menu_category": {"category": "construction"},
            "traits": {"minecraft:placement_direction": {"enabled_states": ["minecraft:cardinal_direction"], "y_rotation_offset": 0}}},
        "components": {**base, "minecraft:light_dampening": 0,
            "minecraft:geometry": "geometry.mch.slope", "minecraft:collision_box": steps},
        "permutations": [{"condition": f"q.block_state('minecraft:cardinal_direction') == '{n}'",
                          "components": {"minecraft:transformation": {"rotation": [0, r, 0]}}}
                         for n, r in (("south", 0), ("east", 90), ("north", 180), ("west", -90))]}})
    # Invisible, walk-through block used to notice how long the attack button is held.
    Image.new("RGBA", (16, 16), (0, 0, 0, 0)).save(RP / "textures/blocks/mch/clear.png")
    out(BP / "blocks/trigger.json", {"format_version": "1.26.70", "minecraft:block": {
        "description": {"identifier": "mch:trigger", "menu_category": {"category": "none"}},
        "components": {"minecraft:light_dampening": 0, "minecraft:collision_box": False, "minecraft:selection_box": True,
                       "minecraft:destructible_by_explosion": False, "minecraft:destructible_by_mining": {"base_time_to_destroy": 100000.0},
                       "minecraft:geometry": "geometry.mch.trigger",
                       "minecraft:destruction_particles": {"texture": "mch_clear", "particle_count": 0},
                       "minecraft:material_instances": {"*": {"texture": "mch_clear", "render_method": "alpha_test", "ambient_occlusion": 0.0}}}}})
    out(RP / "models/blocks/mch_trigger.geo.json", {"format_version": "1.16.0", "minecraft:geometry": [{
        "description": {"identifier": "geometry.mch.trigger", "texture_width": 16, "texture_height": 16},
        "bones": [{"name": "dot", "pivot": [0, 0, 0], "cubes": [{"origin": [-8, 0, -8], "size": [.1, .1, .1], "uv": [0, 0]}]}]}]})
    uv = lambda w, h: {"uv": [0, 0], "uv_size": [w, h]}
    out(RP / "models/blocks/mch_slope.geo.json", {"format_version": "1.16.0", "minecraft:geometry": [{
        "description": {"identifier": "geometry.mch.slope", "texture_width": 16, "texture_height": 16,
                        "visible_bounds_width": 2, "visible_bounds_height": 2, "visible_bounds_offset": [0, .5, 0]},
        "bones": [{"name": "slope", "pivot": [0, 0, 0], "cubes": [
            # one flat plate tilted 45 degrees is the visible surface ...
            {"origin": [-8, 8 - .75, -8 * 2 ** .5], "size": [16, .75, 16 * 2 ** .5], "pivot": [0, 8, 0], "rotation": [45, 0, 0],
             "uv": {f: uv(16, 16) if f in ("up", "down") else uv(16, .75) for f in ("north", "south", "east", "west", "up", "down")}},
            # ... and the body below it only fills the sides
            *({"origin": [-8, 0, i - 8], "size": [16, max(i, .1), 1],
               "uv": {"north": uv(16, i), "south": {"uv": [0, 16 - i], "uv_size": [16, i]}, "east": {"uv": [i, 16 - i], "uv_size": [1, i]},
                      "west": {"uv": [i, 16 - i], "uv_size": [1, i]}, "down": uv(16, 1)}} for i in range(1, 16))]}]}]})


def dummy():
    im = Image.new("RGBA", (64, 64), "#7D808F"); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 31, 15], fill="#C8681F")
    im.save(RP / "textures/entity/mch/dummy.png")
    out(BP / "entities/dummy.json", {"format_version": "1.26.70", "minecraft:entity": {
        "description": {"identifier": "mch:dummy", "is_summonable": True, "is_spawnable": False},
        "components": {"minecraft:type_family": {"family": ["mch_dummy", "inanimate"]},
            "minecraft:health": {"value": 20, "max": 20}, "minecraft:collision_box": {"width": .6, "height": 1.8},
            "minecraft:physics": {},   # no pushable_by_* component: it stays in place
            "minecraft:knockback_resistance": {"value": 1.0}, "minecraft:persistent": {},
            "minecraft:nameable": {"always_show": True, "allow_name_tag_renaming": False}}}})
    out(RP / "entity/mch_dummy.entity.json", {"format_version": "1.26.70", "minecraft:client_entity": {"description": {
        "identifier": "mch:dummy", "materials": {"default": "entity_alphatest"},
        "textures": {"default": "textures/entity/mch/dummy"}, "geometry": {"default": "geometry.humanoid"},
        "render_controllers": ["controller.render.default"]}}})


# ---------------------------------------------------------------- items
def items():
    names = ("assault_rifle", "fists", "bomb")
    for name in names:
        out(BP / f"items/{name}.json", {"format_version": "1.26.70", "minecraft:item": {
            "description": {"identifier": f"mch:{name}", "menu_category": {"category": "equipment"}},
            "components": {
                "minecraft:icon": f"mch_{name}", "minecraft:display_name": {"value": f"item.mch:{name}"},
                "minecraft:max_stack_size": 1, "minecraft:hand_equipped": True, "minecraft:can_destroy_in_creative": False,
                # No shooter / use_modifiers: while an item is "in use" the game ignores the attack button.
                "minecraft:should_despawn": False}}})
    out(RP / "textures/item_texture.json", {"resource_pack_name": "mch", "texture_name": "atlas.items",
        "texture_data": {f"mch_{n}": {"textures": f"textures/items/mch/{n}"} for n in names}})


# ---------------------------------------------------------------- HUD art
UI = RP / "textures/ui/mch"
GREEN, RED, FRAME = (0x64, 0xFF, 0x32), (0xB0, 0x10, 0x10), (0x13, 0x13, 0x16)
MAX_HP = 150


def hp_color(t):
    """Smooth green -> red, through yellow so that the middle does not turn muddy."""
    mid = (0xF0, 0xC8, 0x20)
    a, b, k = (RED, mid, t * 2) if t < .5 else (mid, GREEN, t * 2 - 1)
    return tuple(round(x + (y - x) * k) for x, y in zip(a, b))


def pill(size, frame, fill, t, ss=4):
    w, h = size[0] * ss, size[1] * ss; f = frame * ss
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, w - 1, h - 1], h // 2, fill=(*FRAME, 255))
    inner = Image.new("L", (w, h), 0)
    ImageDraw.Draw(inner).rounded_rectangle([f, f, w - 1 - f, h - 1 - f], (h - 2 * f) // 2, fill=255)
    cut = Image.new("L", (w, h), 0)
    if t > 0: ImageDraw.Draw(cut).rectangle([0, 0, f + (w - 2 * f) * t, h], fill=255)
    mask = Image.composite(inner, Image.new("L", (w, h), 0), cut)
    im.paste(Image.new("RGBA", (w, h), (*fill, 255)), (0, 0), mask)
    return im.resize(size, Image.LANCZOS)


def heart(size, color):
    s = size * 4; im = Image.new("RGBA", (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse([0, s * .08, s * .54, s * .6], fill=color); d.ellipse([s * .46, s * .08, s, s * .6], fill=color)
    d.polygon([(s * .05, s * .46), (s * .95, s * .46), (s * .5, s * .97)], fill=color)
    return im.resize((size, size), Image.LANCZOS)


def gradient(size, top, bottom, radius, ss=4):
    w, h = size[0] * ss, size[1] * ss
    g = Image.new("RGBA", (1, h))
    for y in range(h):
        g.putpixel((0, y), tuple(round(a + (b - a) * y / (h - 1)) for a, b in zip(top, bottom)))
    m = Image.new("L", (w, h), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], radius * ss, fill=255)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); im.paste(g.resize((w, h)), (0, 0), m)
    return im.resize(size, Image.LANCZOS)


PX = 4                                       # texture pixels per interface unit


def rounded_trapezoid(d, x0, x1, y0, y1, inset, r, fill):
    """inset > 0: narrower at the bottom; < 0: narrower at the top."""
    t, b = max(0, -inset), max(0, inset)
    pts = [(x0 + t + r, y0 + r), (x1 - t - r, y0 + r), (x1 - b - r, y1 - r), (x0 + b + r, y1 - r)]
    d.polygon(pts, fill=fill); d.line(pts + pts[:2], fill=fill, width=2 * r, joint="curve")
    for x, y in pts: d.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def icon_image(name):
    ic = Image.open(ROOT / f"tools/art/icon_{name}.png").convert("RGBA")
    if name == "rifle": ic = ic.rotate(-30, Image.BICUBIC, expand=True)      # muzzle to the upper left
    return ic.crop(ic.getbbox())


def glyph(name, height, color=(255, 255, 255)):
    """White lettering from tools/art (Rubik and Noto Sans TC, both open fonts) with a soft shadow for bright backgrounds."""
    m = Image.open(ROOT / f"tools/art/{name}.png").convert("L"); w = round(m.width * height / m.height)
    m = m.resize((w, height), Image.LANCZOS); off = max(1, height // 22)
    im, dark = Image.new("RGBA", m.size, (*color, 0)), Image.new("L", m.size, 0)
    dark.paste(m, (off, off)); shade = Image.new("RGBA", m.size, (10, 10, 14, 0)); shade.putalpha(dark.filter(ImageFilter.GaussianBlur(off * .7)).point(lambda v: v * 7 // 10))
    im.putalpha(m); return Image.alpha_composite(shade, im)


# Four slots like images/00_global_01.png: the chosen one is large and dark, the others small and grey. In interface units.
HOTBAR, SLOT_BIG, SLOT_SMALL, SLOT_GAP = (168, 58), (62, 42), (32, 30), 3


def slot_boxes(selected):
    x, boxes = HOTBAR[0], []
    for i in reversed(range(4)):
        w, h = SLOT_BIG if i == selected else SLOT_SMALL
        boxes.insert(0, (x - w, HOTBAR[1] - h, x, HOTBAR[1])); x -= w + SLOT_GAP
    return boxes


def hotbar(selected):
    ss = 2 * PX; W_, H_ = HOTBAR[0] * ss, HOTBAR[1] * ss
    im = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    for i, box in enumerate(slot_boxes(selected)):
        x0, y0, x1, y1 = (round(v * ss) for v in box); mask = Image.new("L", (W_, H_), 0)
        rounded_trapezoid(ImageDraw.Draw(mask), x0, x1, y0, y1, 3 * ss if i % 2 == 0 else -3 * ss, 2 * ss, 255)
        layer = Image.new("RGBA", (W_, H_), (0x60, 0x62, 0x6E, 0))
        if i == selected:
            g = Image.new("L", (1, H_), 0); layer = Image.new("RGBA", (W_, H_), (0x0C, 0x0C, 0x10, 0))
            for y in range(H_): g.putpixel((0, y), int(70 + 175 * min(1, max(0, (y - y0) / (y1 - y0)))))
            layer.putalpha(Image.composite(g.resize((W_, H_)), Image.new("L", (W_, H_), 0), mask))
        else: layer.putalpha(mask.point(lambda v: v * 175 // 255))
        im.alpha_composite(layer)
    for slot, name, big, small, lift in ((0, "rifle", 64, 30, 9), (2, "fists", 38, 24, 0), (3, "bomb", 25, 16, 0)):
        x0, y0, x1, y1 = slot_boxes(selected)[slot]; on = selected == slot
        ic = icon_image(name); w = (big if on else small) * ss; ic = ic.resize((w, round(ic.height * w / ic.width)), Image.LANCZOS)
        im.alpha_composite(ic, (max(0, round((x0 + x1) / 2 * ss - ic.width / 2 - (2 * ss if on and slot == 0 else 0))), max(0, round(((y0 + y1) / 2 - (lift if on else (3 if slot == 0 else 0))) * ss - ic.height / 2))))
    if selected == 0:                                                        # three bullets beside the ammo count
        x0, y0, x1, y1 = slot_boxes(0)[0]; d = ImageDraw.Draw(im)
        for k in range(3):
            x = (x1 - 13.5 + k * 2.7) * ss
            d.ellipse([x, (y1 - 9.6) * ss, x + 1.9 * ss, (y1 - 6) * ss], fill="white"); d.rectangle([x, (y1 - 8) * ss, x + 1.9 * ss, (y1 - 3.6) * ss], fill="white")
    return im.resize((HOTBAR[0] * PX, HOTBAR[1] * PX), Image.LANCZOS)


AVATARS = [("#5B3A21", "#D9A066", "#3F7FD1"), ("#E0B040", "#F0C8A0", "#3FA34D"),
           ("#20242C", "#B97A4E", "#B0381E"), ("#8A3B1E", "#F2D3B3", "#7A4FB0")]


def avatar(hair, skin, eye):
    im = Image.new("RGBA", (8, 8), skin); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 7, 1], fill=hair); d.point([(0, 2), (7, 2), (0, 3), (7, 3)], fill=hair)
    d.point([(1, 4), (6, 4)], fill="white"); d.point([(2, 4), (5, 4)], fill=eye)
    d.line([(3, 6), (4, 6)], fill=hair)
    return im.resize((64, 64), Image.NEAREST)


def hud_art():
    shutil.rmtree(UI, ignore_errors=True); UI.mkdir(parents=True)   # generated files only
    for hp in range(MAX_HP + 1):
        t = hp / MAX_HP; c = hp_color(t)
        bar = pill((148 * PX, 17 * PX), 9, c, t)
        bar.alpha_composite(heart(26, (*(round(x * .55) for x in c), 255) if t > .97 else (255, 255, 255, 150)), (133 * PX, 5 * PX + 1))
        bar.save(UI / f"hp_x{hp:03}.png", optimize=True)
        pill((30 * PX, 5 * PX), 3, c, t).save(UI / f"mini_x{hp:03}.png", optimize=True)
    gradient((78 * PX, 30 * PX), (0xFF, 0xD8, 0x00, 255), (0x5C, 0x55, 0x35, 255), 5 * PX).save(UI / "card.png", optimize=True)
    timer = gradient((62 * PX, 30 * PX), (0x7B, 0x75, 0x7A, 255), (0x37, 0x37, 0x39, 255), 5 * PX)
    ss = 4; g = Image.new("RGBA", (18 * ss, 32 * ss), (0, 0, 0, 0)); d = ImageDraw.Draw(g)
    s = lambda *p: [(x * ss, y * ss) for x, y in p]
    d.rectangle([0, 0, 18 * ss, 4 * ss], fill="white"); d.rectangle([0, 28 * ss, 18 * ss, 32 * ss], fill="white")
    d.line(s((3, 4), (3, 10), (8, 16), (3, 22), (3, 28)), fill="white", width=int(2.5 * ss), joint="curve")
    d.line(s((15, 4), (15, 10), (10, 16), (15, 22), (15, 28)), fill="white", width=int(2.5 * ss), joint="curve")
    d.polygon(s((5, 9), (13, 9), (9, 15)), fill="white"); d.polygon(s((4, 28), (14, 28), (9, 21)), fill="white")
    timer.alpha_composite(g.resize((8 * PX, 14 * PX), Image.LANCZOS), (9 * PX, 8 * PX))
    timer.alpha_composite(glyph("digit_colon", 13 * PX), (round(29.6 * PX), round(8.2 * PX))); timer.save(UI / "timer.png", optimize=True)
    for i in range(4): hotbar(i).save(UI / f"hotbar_{'abcd'[i]}.png", optimize=True)
    for i, a in enumerate(AVATARS): avatar(*a).save(UI / f"avatar_{'abcd'[i]}.png", optimize=True)
    for key, color in (("w", (255, 255, 255)), ("r", (0xFF, 0x4A, 0x3C))):       # digits as pictures; "_" is an empty place
        for n in range(10): glyph(f"digit_{n}", 64, color).save(UI / f"n{key}{n}.png", optimize=True)
        Image.new("RGBA", (4, 4), (0, 0, 0, 0)).save(UI / f"n{key}_.png")
    for i, name in enumerate(("rifle", None, "fists", "bomb")):
        plate = Image.new("RGBA", (72 * PX, 16 * PX), (0, 0, 0, 0))
        if name: g = glyph(f"name_{name}", 16 * PX); plate.alpha_composite(g, (plate.width - g.width, 0))
        plate.save(UI / f"name_{'abcd'[i]}.png", optimize=True)
    for item, name in (("assault_rifle", "rifle"), ("fists", "fists"), ("bomb", "bomb")):
        ic = icon_image(name); n = max(ic.size)
        sq = Image.new("RGBA", (n, n), (0, 0, 0, 0)); sq.alpha_composite(ic, ((n - ic.width) // 2, (n - ic.height) // 2))
        p = RP / f"textures/items/mch/{item}.png"; p.parent.mkdir(parents=True, exist_ok=True)
        sq.resize((128, 128), Image.LANCZOS).save(p)
        if name != "rifle": continue
        for pack in (BP, RP):
            bg = gradient((256, 256), (0x88, 0x8A, 0x99, 255), (0x37, 0x37, 0x39, 255), 0)
            bg.alpha_composite(sq.resize((232, 232), Image.LANCZOS), (12, 12)); bg.save(pack / "pack_icon.png", optimize=True)


# ---------------------------------------------------------------- HUD layout (JSON UI)
# The script sends one fixed-width title (encodeHud in scripts/logic.js, same order; widths in bytes, a section sign is 2).
# Structure and rules follow the owner's working reference pack: everything lives in hud_screen.json, # picture names contain a letter, one slice per value. Digits are pictures, two characters each: colour, then digit.
PREFIX, LIVE = "mch:", "mch:on:"
FIELDS = [("barA", 4), ("barB", 4), ("hpA", 6), ("smallA", 6), ("smallB", 6), ("scA", 2), ("scB", 2), ("min", 2), ("sec", 4),
          ("sel", 1), ("mag", 4), ("res", 6), ("avA", 1), ("avB", 1)]
TITLE = "#hud_title_text_string"


def field(name, skip=0, width=None):
    at = len(LIVE)
    for n, w in FIELDS:
        if n == name: at += skip; w = width or w; return f"(('%.{at + w}s' * {TITLE}) - ('%.{at}s' * {TITLE}))"
        at += w
    raise KeyError(name)


def bind(expr, target):
    return [{"binding_name": TITLE, "binding_type": "global"},
            {"binding_type": "view", "source_property_name": expr, "target_property_name": target}]


def hud_layout():
    at = lambda a, off, size, layer: {"anchor_from": a, "anchor_to": a, "offset": off, "size": size, "layer": layer}
    T = "textures/ui/mch/"
    image = lambda tex, where: {"type": "image", **where, "texture": T + tex}
    # "#texture_file_system" lets a texture whose name is put together at run time be found in this pack
    dynamic = lambda tex, where, dyn, part=(0, None): {"type": "image", **where, "texture": "#texture", "property_bag": {"#texture_file_system": "InUserPackage"},
                                       "bindings": bind(f"('{T}{tex}' + {field(dyn, *part)})", "#texture")}
    def number(dyn, where, height):
        """Digits side by side. Empty places come first (right aligned) or last (left aligned), as the script sends them."""
        w = round(height * 66 / 84 * .86, 2); count = dict(FIELDS)[dyn] // 2
        return {"type": "stack_panel", "orientation": "horizontal", **at(where[0], where[1], [round(w * count, 2), height], 4), "controls": [
            {f"d{i}": {"type": "panel", "size": [w, height], "controls": [
                {"n": dynamic("n", at("center", [0, 0], [round(height * 66 / 84, 2), height], 4), dyn, (i * 2, 2))}]}} for i in range(count)]}
    def card(side):
        """Avatar, health bar and health on the outer side, score next to the clock; the right card mirrors the left one."""
        mine = side == "A"; end, k = ("left_middle", 1) if mine else ("right_middle", -1)
        return {"type": "panel", "size": [78, 30], "controls": [
            {"bg": image("card", at("center", [0, 0], ["100%", "100%"], 1))},
            {"avatar": dynamic("avatar_", at(end, [5 * k, 0], [20, 20], 2), "av" + side)},
            {"bar": dynamic("mini_", at(end, [28 * k, -6], [30, 5], 2), "bar" + side)},
            {"hp": number("small" + side, (end, [28 * k, 4]), 9)},
            {"score": number("sc" + side, ("right_middle" if mine else "left_middle", [-5 * k, 0]), 17)}]}
    top = HOTBAR[1] - SLOT_BIG[1]
    # Our data travels in a title; keep that title from being drawn, and leave everyone else's titles alone.
    free = {"binding_type": "view", "source_property_name": f"((#text - '{PREFIX}') = #text)", "target_property_name": "#visible"}
    out(RP / "ui/hud_screen.json", {
        "mch_hud": {"type": "panel", "size": ["100%", "100%"], "layer": 8, "bindings": bind(f"(not (({TITLE} - '{LIVE}') = {TITLE}))", "#visible"), "controls": [
            {"health": {"type": "panel", **at("bottom_left", [10, -10], [148, 17], 1), "controls": [
                {"bar": dynamic("hp_", at("center", [0, 0], ["100%", "100%"], 1), "barA")},
                {"num": number("hpA", ("right_middle", [-17, 0]), 11)}]}},
            {"hotbar": {"type": "panel", **at("bottom_right", [-10, -10], list(HOTBAR), 1), "controls": [
                {"bg": dynamic("hotbar_", at("center", [0, 0], ["100%", "100%"], 1), "sel")},
                {"name": dynamic("name_", at("top_right", [0, top - 19], [72, 16], 3), "sel")},
                {"ammo": {"type": "panel", "size": ["100%", "100%"], "bindings": bind(f"({field('sel')} = 'a')", "#visible"), "controls": [
                    {"mag": number("mag", ("bottom_left", [slot_boxes(0)[0][0] + 10, -2]), 14)},
                    {"res": number("res", ("bottom_left", [slot_boxes(0)[0][0] + 30, -2.6]), 9)}]}}]}},
            {"score": {"type": "stack_panel", "orientation": "horizontal", **at("top_middle", [0, 6], ["100%c", 30], 1), "controls": [
                {"me": card("A")}, {"gap1": {"type": "panel", "size": [5, 1]}},
                {"timer": {"type": "panel", "size": [62, 30], "controls": [
                    {"bg": image("timer", at("center", [0, 0], ["100%", "100%"], 1))},
                    {"min": number("min", ("left_middle", [21.6, 0]), 13)},
                    {"sec": number("sec", ("left_middle", [36, 0]), 13)}]}},
                {"gap2": {"type": "panel", "size": [5, 1]}}, {"enemy": card("B")}]}}]},
        "root_panel": {"modifications": [{"array_name": "controls", "operation": "insert_front", "value": [{"mch_hud@hud.mch_hud": {}}]}]},
        "hud_title_text/title_frame/title": {"modifications": [{"array_name": "bindings", "operation": "insert_back", "value": [free]}]},
        "hud_title_text/title_frame/title_background": {"bindings": [
            {"binding_name": TITLE, "binding_name_override": "#text", "binding_type": "global"}, free]}})


# ---------------------------------------------------------------- manifests, texts, player
def meta():
    ids = {"bp": "6b0f6a52-3c55-4a9d-9a43-1f1f3f8f7a01", "bpd": "0c7f2f0e-51b1-4f5e-8b8f-3a2a5b6c7d02",
           "bps": "b7f0c6de-8c0b-4d0f-9a1c-6e5d4c3b2a03", "rp": "f2a9d9b4-7e64-4c1b-8f6a-9b8a7c6d5e04",
           "rpr": "3d4c5b6a-1f2e-4d3c-9b0a-8f7e6d5c4b05"}
    head = lambda u: {"name": "pack.name", "description": "pack.description", "uuid": u, "version": VERSION, "min_engine_version": ENGINE}
    m = {"authors": ["littleban0305"], "generated_with": {"minechallenger": [VERSION_TEXT]}}
    out(BP / "manifest.json", {"format_version": 2, "header": head(ids["bp"]), "metadata": {**m, "product_type": "addon"},
        "modules": [{"type": "data", "uuid": ids["bpd"], "version": VERSION},
                    {"type": "script", "language": "javascript", "entry": "scripts/main.js", "uuid": ids["bps"], "version": VERSION}],
        "dependencies": [{"uuid": ids["rp"], "version": VERSION},
                         {"module_name": "@minecraft/server", "version": "2.12.0"},
                         {"module_name": "@minecraft/server-ui", "version": "2.4.0"}]})
    out(RP / "manifest.json", {"format_version": 2, "header": head(ids["rp"]), "metadata": {**m, "product_type": "addon"},
        "modules": [{"type": "resources", "uuid": ids["rpr"], "version": VERSION}],
        "dependencies": [{"uuid": ids["bp"], "version": VERSION}]})
    texts = {"pack.name": f"我的挑戰者 MineChallenger v{VERSION_TEXT}", "pack.description": "第一人稱 1v1 對戰：突擊步槍、滑鏟與斜坡跳"}
    game = {"item.mch:assault_rifle": "突擊步槍", "hud.mch.assault_rifle": "突擊步槍", "item.mch:fists": "拳頭", "hud.mch.fists": "拳頭", "item.mch:bomb": "炸彈", "hud.mch.bomb": "炸彈",
            "entity.mch:bomb.name": "炸彈",
            "tile.mch:tile.name": "場地方塊", "tile.mch:slope.name": "斜坡", "entity.mch:dummy.name": "練習靶"}
    (BP / "scripts/version.js").write_text(f'// 由 tools/generate.py 產生\nexport const VERSION = "{VERSION_TEXT}";\n', encoding="utf-8")
    for pack, t in ((BP, texts), (RP, {**texts, **game})):
        for lang in ("en_US", "zh_TW", "zh_CN"):
            p = pack / f"texts/{lang}.lang"; p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("".join(f"{k}={v}\n" for k, v in t.items()), encoding="utf-8")
        out(pack / "texts/languages.json", ["en_US", "zh_TW", "zh_CN"])


if __name__ == "__main__":
    gun_texture(); rifle_geometry(); rifle_client(); player_client(); hand_items(); blocks(); items(); hud_layout(); meta(); dummy(); hud_art()
    print("generated")
