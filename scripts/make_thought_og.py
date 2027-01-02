#!/usr/bin/env python3
"""Regenerate per-thought OG images (1200x630) for vidm.ar.

Usage: python3 scripts/make_thought_og.py
Reads title/type from the frontmatter of each published thought in
src/content/thoughts/ and writes public/og/<id>.png. Placeholder and draft
entries are skipped. Needs Pillow; downloads Noto Sans once to
/home/lucas/temp/NotoSans-og.ttf (same font as scripts/make_og.py).
"""

import os
import re
import urllib.request

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, "src", "content", "thoughts")
OUTDIR = os.path.join(ROOT, "public", "og")
FONT = "/home/lucas/temp/NotoSans-og.ttf"
FONT_URL = (
    "https://raw.githubusercontent.com/google/fonts/main/ofl/notosans/"
    "NotoSans%5Bwdth%2Cwght%5D.ttf"
)

W, H = 1200, 630
BG, INK, MUTED, LINE = "#FFFFFF", "#111111", "#595959", "#E5E5E5"
LEFT, RIGHT = 96, 96
TEXT_W = W - LEFT - RIGHT

os.makedirs(os.path.dirname(FONT), exist_ok=True)
if not os.path.exists(FONT):
    urllib.request.urlretrieve(FONT_URL, FONT)

os.makedirs(OUTDIR, exist_ok=True)


def font(size, weight):
    f = ImageFont.truetype(FONT, size)
    try:
        f.set_variation_by_name(weight)
    except Exception:
        pass
    return f


def parse_frontmatter(raw):
    m = re.match(r"^---\n(.*?)\n---", raw, re.S)
    if not m:
        return {}
    data = {}
    for line in m.group(1).splitlines():
        mm = re.match(r'^([A-Za-z]+):\s*"?(.*?)"?\s*$', line)
        if mm:
            data[mm.group(1)] = mm.group(2)
    return data


def wrap(text, f, max_width):
    words = text.split()
    lines, cur = [], ""
    for word in words:
        trial = f"{cur} {word}".strip()
        if f.getlength(trial) <= max_width:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def fit(title, max_lines=3):
    for size in range(76, 39, -4):
        f = font(size, "SemiBold")
        lines = wrap(title, f, TEXT_W)
        if len(lines) <= max_lines:
            return f, lines, size
    f = font(40, "SemiBold")
    return f, wrap(title, f, TEXT_W), 40


def draw_mark(img, d):
    d.line([LEFT, 512, W - RIGHT, 512], fill=LINE, width=2)
    d.text((LEFT + 2, 540), "vidm.ar", font=font(30, "Medium"), fill=MUTED)
    box = 56
    x0, y0 = W - RIGHT - box, 528
    d.rounded_rectangle([x0, y0, x0 + box, y0 + box], radius=10, fill=INK)
    f = font(26, "Medium")
    bbox = d.textbbox((0, 0), "LV", font=f)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(
        (x0 + (box - tw) / 2 - bbox[0], y0 + (box - th) / 2 - bbox[1] - 1),
        "LV",
        font=f,
        fill=BG,
    )


def make(title, kind, out):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([LEFT, 96, LEFT + 64, 102], fill=INK)

    d.text((LEFT + 2, 140), kind.upper(), font=font(26, "Medium"), fill=MUTED)

    f, lines, size = fit(title)
    line_h = int(size * 1.16)
    y = 214
    for line in lines:
        d.text((LEFT, y), line, font=f, fill=INK)
        y += line_h

    draw_mark(img, d)
    img.save(out, optimize=True)
    return lines


def main():
    count = 0
    for name in sorted(os.listdir(CONTENT)):
        if not re.match(r".*\.(md|mdx)$", name):
            continue
        raw = open(os.path.join(CONTENT, name), encoding="utf-8").read()
        fm = parse_frontmatter(raw)
        if fm.get("draft") == "true" or fm.get("placeholder") == "true":
            continue
        if not fm.get("title") or fm["title"].startswith("["):
            continue
        slug = re.sub(r"\.(md|mdx)$", "", name)
        out = os.path.join(OUTDIR, f"{slug}.png")
        lines = make(fm["title"], fm.get("type", "thought"), out)
        print("saved", out, "|", len(lines), "lines")
        count += 1
    print(f"{count} images")


if __name__ == "__main__":
    main()
