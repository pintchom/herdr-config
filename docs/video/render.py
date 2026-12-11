#!/usr/bin/env python3
"""Cuts the setup walkthrough from the screenshots of the demo spaces (see docs/video/README.md).

    python3 docs/video/render.py /tmp/setup-video/shots docs/setup.mp4

The app floats as a card on a gradient stage. A camera eases between regions of the card, a
spotlight dims everything but the feature being shown, and captions, key caps and click
ripples are drawn on top. Frames stream into ffmpeg (H.264, 1080p30).
"""

import math
import subprocess
import sys
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

SHOTS, OUT = sys.argv[1], sys.argv[2]
W, H, FPS = 1920, 1080, 30
SW, SH = 3840, 2160                    # stage: the screenshot's own resolution, so zooms stay sharp
CONTENT = (0, 0, 3840, 2160)           # the whole window: the sidebar and PR panel are part of the setup
# Spots painted over with the color just below them: the Database sidebar lists a real connection.
MASKS = {"08-database": [(545, 722, 1078, 778)], "09-value": [(545, 722, 576, 778)]}
FADE = 0.45                            # crossfade between scenes, seconds

# Herdr's warm light theme, and a dark stage that makes it pop.
ACCENT = (232, 93, 58)
INK = (246, 239, 230)
DIM = (176, 166, 190)
LANES = [(232, 93, 58), (63, 160, 140), (124, 92, 186), (214, 150, 44), (72, 126, 214), (205, 74, 120)]


def font(size, weight="Regular", rounded=False):
    f = ImageFont.truetype(f"/System/Library/Fonts/{'SFNSRounded' if rounded else 'SFNS'}.ttf", size)
    f.set_variation_by_name(weight)
    return f


def ease(t):  # ease in-out cubic
    t = min(1.0, max(0.0, t))
    return 4 * t * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def ease_out_back(t):
    t = min(1.0, max(0.0, t))
    c1 = 1.70158
    return 1 + (c1 + 1) * (t - 1) ** 3 + c1 * (t - 1) ** 2


def window(t, start, end, fade=0.3):
    """0→1→0 opacity for something shown from start to end, fading in and out."""
    if t < start or t > end:
        return 0.0
    return ease(min((t - start) / fade, (end - t) / fade, 1.0))


def lerp(a, b, k):
    return a + (b - a) * k


# ---------- stage ----------

@lru_cache(None)
def background():
    """A dark violet gradient with a warm glow, at stage resolution."""
    small = Image.new("RGB", (SW // 8, SH // 8))
    px = small.load()
    for y in range(small.height):
        for x in range(small.width):
            u, v = x / small.width, y / small.height
            base = (lerp(18, 34, u), lerp(16, 20, v), lerp(36, 58, u * 0.6 + v * 0.4))
            glow = max(0.0, 1 - math.hypot(u - 0.78, v - 0.18) / 0.75) ** 2
            px[x, y] = tuple(int(c + g) for c, g in zip(base, (90 * glow, 36 * glow, 24 * glow)))
    return small.resize((SW, SH), Image.BICUBIC).filter(ImageFilter.GaussianBlur(24))


crop_w, crop_h = CONTENT[2] - CONTENT[0], CONTENT[3] - CONTENT[1]
SCALE = min((SW - 300) / crop_w, (SH - 300) / crop_h)
CARD_W, CARD_H = int(crop_w * SCALE), int(crop_h * SCALE)
OX, OY = (SW - CARD_W) // 2, (SH - CARD_H) // 2 + 20


def to_stage(x, y):
    return OX + (x - CONTENT[0]) * SCALE, OY + (y - CONTENT[1]) * SCALE


@lru_cache(None)
def stage(shot):
    """The screenshot as a rounded card with a soft shadow, on the background."""
    full = Image.open(f"{SHOTS}/{shot}.png").convert("RGB")
    draw = ImageDraw.Draw(full)
    for x0, y0, x1, y1 in MASKS.get(shot, []):
        draw.rectangle((x0, y0, x1, y1), fill=full.getpixel((x0 + 6, min(y1 + 40, full.height - 1))))
    card = full.crop(CONTENT).resize((CARD_W, CARD_H), Image.LANCZOS)
    mask = Image.new("L", (CARD_W, CARD_H), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, CARD_W - 1, CARD_H - 1), radius=36, fill=255)
    out = background().copy()
    shadow = Image.new("L", (SW, SH), 0)
    ImageDraw.Draw(shadow).rounded_rectangle((OX + 10, OY + 40, OX + CARD_W - 10, OY + CARD_H + 40), radius=48, fill=150)
    out.paste((0, 0, 0), (0, 0), shadow.filter(ImageFilter.GaussianBlur(60)))
    out.paste(card, (OX, OY), mask)
    return out


FULL = (SW / 2, SH / 2, 1.0)  # camera: stage-space center and zoom


def region(x0, y0, x1, y1, pad=1.08):
    """The camera that frames a screenshot-space rectangle."""
    (a, b), (c, d) = to_stage(x0, y0), to_stage(x1, y1)
    w, h = (c - a) * pad, (d - b) * pad
    zoom = min(SW / w, SH / h)
    return ((a + c) / 2, (b + d) / 2, max(1.0, zoom))


def cam_lerp(c0, c1, k):
    # Interpolate zoom in log space so pushes feel even.
    z = math.exp(lerp(math.log(c0[2]), math.log(c1[2]), k))
    return (lerp(c0[0], c1[0], k), lerp(c0[1], c1[1], k), z)


def shoot(shot, cam):
    cx, cy, z = cam
    w, h = SW / z, SH / z
    cx = min(max(cx, w / 2), SW - w / 2)
    cy = min(max(cy, h / 2), SH - h / 2)
    box = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
    return stage(shot).resize((W, H), Image.BILINEAR, box=box), (cx, cy, z)


def to_screen(cam, x, y):
    """Screenshot-space point → output pixels under this camera."""
    sx, sy = to_stage(x, y)
    cx, cy, z = cam
    return (sx - (cx - SW / z / 2)) * z * W / SW, (sy - (cy - SH / z / 2)) * z * H / SH


# ---------- overlays ----------

def spotlight(img, cam, rect, strength, color=ACCENT):
    if strength <= 0:
        return img
    x0, y0 = to_screen(cam, rect[0], rect[1])
    x1, y1 = to_screen(cam, rect[2], rect[3])
    q = 4
    mask = Image.new("L", (W // q, H // q), int(150 * strength))
    ImageDraw.Draw(mask).rounded_rectangle((x0 / q - 3, y0 / q - 3, x1 / q + 3, y1 / q + 3), radius=4, fill=0)
    mask = mask.filter(ImageFilter.GaussianBlur(5)).resize((W, H), Image.BILINEAR)
    img = Image.composite(Image.new("RGB", (W, H), (10, 8, 20)), img, mask)
    ring = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ring).rounded_rectangle((x0 - 10, y0 - 10, x1 + 10, y1 + 10), radius=14, outline=color + (int(230 * strength),), width=4)
    img.paste(ring, (0, 0), ring)
    return img


def caption(img, t, start, end, title, sub=""):
    a = window(t, start, end, 0.35)
    if a <= 0:
        return img
    slide = (1 - ease((t - start) / 0.35)) * 30
    f1, f2 = font(54, "Bold"), font(32, "Medium")
    w1 = f1.getlength(title)
    w2 = f2.getlength(sub) if sub else 0
    bw = int(max(w1, w2) + 84)
    bh = 150 if sub else 104
    x, y = 90, int(H - bh - 80 + slide)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((x, y, x + bw, y + bh), radius=26, fill=(16, 13, 30, int(225 * a)))
    d.rounded_rectangle((x, y, x + 8, y + bh), radius=4, fill=ACCENT + (int(255 * a),))
    d.text((x + 42, y + 22), title, font=f1, fill=INK + (int(255 * a),))
    if sub:
        d.text((x + 42, y + 92), sub, font=f2, fill=DIM + (int(255 * a),))
    img.paste(layer, (0, 0), layer)
    return img


def keycaps(img, t, start, end, keys, at=None):
    a = window(t, start, end, 0.25)
    if a <= 0:
        return img
    pop = ease_out_back((t - start) / 0.4)
    f = font(max(1, int(66 * pop)), "Semibold")
    size = int(120 * pop)
    gap = 20
    widths = [max(size, int(f.getlength(k) + 60 * pop)) for k in keys]
    total = sum(widths) + (len(keys) - 1) * gap
    x0, y0 = at if at else ((W - total) // 2, 100)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x = x0
    for k, w in zip(keys, widths):
        d.rounded_rectangle((x, y0 + 8, x + w, y0 + size + 8), radius=24, fill=(0, 0, 0, int(110 * a)))
        d.rounded_rectangle((x, y0, x + w, y0 + size), radius=24, fill=(250, 246, 240, int(250 * a)), outline=(210, 200, 190, int(255 * a)), width=3)
        tw = f.getlength(k)
        d.text((x + (w - tw) / 2, y0 + size * 0.17), k, font=f, fill=(40, 34, 50, int(255 * a)))
        x += w + gap
    img.paste(layer, (0, 0), layer)
    return img


def ripple(img, cam, t, at, x, y):
    u = (t - at) / 0.7
    if not 0 <= u <= 1:
        return img
    px, py = to_screen(cam, x, y)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for k, delay in ((1.0, 0), (0.6, 0.18)):
        v = (u - delay) / (1 - delay)
        if 0 <= v <= 1:
            r = 16 + 70 * ease(v)
            d.ellipse((px - r, py - r, px + r, py + r), outline=ACCENT + (int(255 * (1 - v) * k),), width=6)
    d.ellipse((px - 14, py - 14, px + 14, py + 14), fill=ACCENT + (int(200 * max(0, 1 - u * 1.6)),))
    img.paste(layer, (0, 0), layer)
    return img


def typed(img, t, start, end, text):
    """A terminal-style pill with the command typing itself out."""
    a = window(t, start, end, 0.25)
    if a <= 0:
        return img
    shown = text[: int(len(text) * min(1, (t - start) / (0.6 * (end - start))))]
    f = ImageFont.truetype("/System/Library/Fonts/SFNSMono.ttf", 38)
    w = f.getlength(text) + 110
    x, y = (W - w) / 2, 120
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((x, y, x + w, y + 96), radius=22, fill=(16, 13, 30, int(235 * a)))
    d.text((x + 40, y + 26), "$ " + shown + ("▍" if int(t * 3) % 2 == 0 else ""), font=f, fill=(120, 220, 160, int(255 * a)))
    img.paste(layer, (0, 0), layer)
    return img


# ---------- title and end cards ----------

def mini_graph(progress, scale=1.0, origin=(1180, 220)):
    """A little lane graph that draws itself from the top as progress goes 0 → 1."""
    layer = Image.new("RGBA", (W * 2, H * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    ox, oy, s = origin[0] * 2, origin[1] * 2, scale * 2
    lane = lambda i: ox + i * 110 * s
    row = lambda r: oy + r * 120 * s
    rows = 12
    # (lane, from row, to row) straight runs, and (from lane, to lane, row) curves
    runs = [(0, 0, 11), (1, 1, 4), (2, 3, 8), (1, 6, 10), (3, 5, 7)]
    curves = [(0, 1, 0.5), (1, 0, 4), (0, 2, 2.5), (2, 0, 8), (0, 1, 5.5), (1, 0, 10), (2, 3, 4.5), (3, 2, 7)]
    limit = row(rows * progress)
    for i, r0, r1 in runs:
        y0, y1 = row(r0), min(row(r1), limit)
        if y1 > y0:
            d.line((lane(i), y0, lane(i), y1), fill=LANES[i % len(LANES)] + (255,), width=int(14 * s))
    for a, b, r in curves:
        y0, y1 = row(r), row(r + 1)
        if limit <= y0:
            continue
        pts = []
        for k in range(25):
            u = k / 24
            y = y0 + (y1 - y0) * u
            if y > limit:
                break
            e = u * u * (3 - 2 * u)
            pts.append((lane(a) + (lane(b) - lane(a)) * e, y))
        if len(pts) > 1:
            d.line(pts, fill=LANES[max(a, b) % len(LANES)] + (255,), width=int(14 * s), joint="curve")
    nodes = [(0, 0), (1, 1), (0, 2), (1, 3), (2, 3.5), (0, 5), (3, 5.5), (2, 6.5), (1, 7), (0, 8.5), (1, 9.5), (0, 11)]
    for i, r in nodes:
        if row(r) <= limit:
            x, y, rad = lane(i), row(r), 26 * s
            d.ellipse((x - rad, y - rad, x + rad, y + rad), fill=LANES[i % len(LANES)] + (255,), outline=(24, 20, 40, 255), width=int(8 * s))
    return layer.resize((W, H), Image.LANCZOS)


CHEATS = [
    (["⌘", "⇧", "→"], "split, same kind"), (["⌘", "⇧", "H"], "collapse a pane"), (["⌃", "⌘", "T"], "tile tabs"),
    (["⌘", "I"], "new chat"), (["⌥", "Q"], "quick actions"), (["⌘", "⇧", "G"], "pull requests"),
    (["⌘", "⇧", "B"], "database"), (["⌘", "⌥", "G"], "git graph"),
]


def small_keys(d, x, y, keys, a):
    f = font(34, "Semibold")
    for k in keys:
        w = max(58, int(f.getlength(k) + 30))
        d.rounded_rectangle((x, y + 4, x + w, y + 62), radius=12, fill=(0, 0, 0, int(90 * a)))
        d.rounded_rectangle((x, y, x + w, y + 58), radius=12, fill=(250, 246, 240, int(245 * a)))
        d.text((x + (w - f.getlength(k)) / 2, y + 9), k, font=f, fill=(40, 34, 50, int(255 * a)))
        x += w + 10
    return x


def title_card(t, dur, end=False):
    img = background().resize((W, H), Image.BILINEAR)
    if not end:
        g = mini_graph(ease(t / (dur * 0.8)), 0.9, (1240, 190))
        img.paste(g, (0, 0), g)
    a = ease(t / 0.6)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    rise = (1 - ease(t / 0.8)) * 40
    b = ease((t - 0.35) / 0.6)
    if not end:
        d.text((150, 300 + rise), "My Herdr", font=font(200, "Heavy", rounded=True), fill=INK + (int(255 * a),))
        d.text((158, 560 + rise), "A tour of the setup.", font=font(70, "Semibold"), fill=DIM + (int(255 * b),))
        d.text((158, 650 + rise), "Spaces, panes, agents, PRs, a database and a git graph.", font=font(44, "Medium"), fill=DIM + (int(200 * b),))
    else:
        d.text((150, 110 + rise), "The keys", font=font(120, "Heavy", rounded=True), fill=INK + (int(255 * a),))
        for i, (keys, label) in enumerate(CHEATS):
            k = ease((t - 0.3 - i * 0.08) / 0.4)
            col, row = i % 2, i // 2
            x, y = 158 + col * 820, 320 + row * 150 + (1 - k) * 20
            nx = small_keys(d, x, y, keys, k)
            d.text((nx + 18, y + 6), label, font=font(44, "Medium"), fill=INK + (int(235 * k),))
        d.text((158, 950), "github.com/pintchom/herdr-config", font=ImageFont.truetype("/System/Library/Fonts/SFNSMono.ttf", 40), fill=ACCENT + (int(255 * b),))
    img.paste(layer, (0, 0), layer)
    return img


# ---------- scenes ----------
# Each scene: duration, and a function of local time → frame. Regions are screenshot pixels.

SIDEBAR = (0, 60, 560, 620)
WORK = (540, 60, 3280, 2150)
PR = (3280, 60, 3835, 1450)


def scene(shot, start_region, end_region, title, sub, keys=None, spot=None, spot_color=ACCENT, move=(0.9, 0.5)):
    """A shot with the camera easing from one region to another, optional key caps and spotlight."""
    def run(t, dur):
        k = ease((t - move[0]) / max(0.1, dur - move[0] - move[1]))
        cam = cam_lerp(start_region, end_region, k)
        img, cam = shoot(shot, cam)
        if spot:
            img = spotlight(img, cam, spot, window(t, dur * 0.55, dur, 0.35), spot_color)
        if keys:
            img = keycaps(img, t, 0.15, 1.5, keys)
        return caption(img, t, 0.8 if keys else 0.3, dur - 0.1, title, sub)
    return run


SCENES = [
    (3.4, lambda t, d: title_card(t, d)),
    (4.4, scene("01-window", FULL, region(*SIDEBAR), "Spaces in folders", "clients › acme, personal: every space with its own tabs", move=(0.6, 0.6),
                spot=(0, 140, 540, 420))),
    (4.4, scene("01-window", region(*SIDEBAR), region(540, 60, 3280, 1400), "A terminal and a pi chat", "side by side; ⌘⇧I opens a chat next to any pane", move=(0.3, 0.8))),
    (4.0, scene("02-split", FULL, region(*WORK), "Split the same kind", "a terminal next to a terminal, a chat next to a chat", keys=["⌘", "⇧", "↓"],
                spot=(545, 1090, 1890, 2140))),
    (4.0, scene("03-collapsed", region(*WORK), region(545, 1500, 2300, 2150), "Collapse a pane", "to a pull tab; the same key brings it back", keys=["⌘", "⇧", "H"],
                spot=(545, 2070, 1890, 2150))),
    (3.8, scene("04-tile-picker", FULL, region(1560, 640, 2260, 1530, pad=1.6), "Tile tabs together", "pick the tabs that join this one", keys=["⌃", "⌘", "T"])),
    (3.8, scene("05-tiled", region(1560, 640, 2260, 1530, pad=1.6), region(*WORK), "One tab, four panes", "server and tests joined api; ⌃⌘O pulls one back out", move=(0.2, 0.8))),
    (3.6, scene("06-new-chat", FULL, region(1600, 880, 2240, 1280, pad=1.9), "New chat", "pi, Claude Code, or a plain terminal", keys=["⌘", "I"])),
    (3.8, scene("07-quick-actions", FULL, region(1090, 450, 2750, 1700, pad=1.15), "Quick actions", "saved commands for this repo, a key away", keys=["⌥", "Q"])),
    (4.4, scene("01-window", FULL, region(*PR), "Pull requests", "a list per folder, with CI progress from gh", keys=["⌘", "⇧", "G"],
                spot=(3285, 940, 3830, 1420), spot_color=(63, 160, 140))),
    (4.4, scene("08-database", FULL, region(1080, 90, 3270, 1300), "A database editor", "CockroachDB tables, credentials from your MCP config", keys=["⌘", "⇧", "B"])),
    (3.6, scene("09-value", region(560, 200, 3260, 1960), region(560, 200, 2400, 1600), "Space opens any value", "JSON pretty-printed, numbers kept exact", move=(0.2, 0.6))),
    (4.4, scene("10-graph", FULL, region(1905, 90, 3260, 1500), "git lola, drawn", "with the agents working on each branch", keys=["⌘", "⌥", "G"],
                spot=(1960, 300, 2180, 350), spot_color=(63, 160, 140))),
    (3.6, scene("11-graph-details", region(1905, 90, 3260, 1500), region(1905, 1560, 3260, 2000), "Click a commit", "message, files and parents; Enter opens the diff", move=(0.2, 0.7))),
    (5.2, lambda t, d: title_card(t, d, end=True)),
]


def main():
    starts, at = [], 0.0
    for dur, _ in SCENES:
        starts.append(at)
        at += dur - FADE
    total = at + FADE
    frames = int(total * FPS)
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", OUT], stdin=subprocess.PIPE)
    for n in range(frames):
        tau = n / FPS
        live = [(i, tau - s) for i, s in enumerate(starts) if s <= tau < s + SCENES[i][0]]
        frame = None
        for i, local in live:
            dur, fn = SCENES[i]
            img = fn(local, dur)
            if frame is None:
                frame = img
            else:  # the next scene fades in over the end of this one
                frame = Image.blend(frame, img, ease(local / FADE))
        ff.stdin.write(frame.tobytes())
        if n % FPS == 0:
            print(f"\r{n / FPS:5.1f}s / {total:.1f}s", end="", flush=True)
    ff.stdin.close()
    ff.wait()
    print(f"\nwrote {OUT}: {total:.1f}s")


if __name__ == "__main__":
    main()
