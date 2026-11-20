#!/usr/bin/env python3
"""Builds the default social share image, 1200 x 630, from existing brand assets.

Run from the Web folder:   python3 Scripts/make-og-image.py
Output:                    public/og-default.png

Inputs: public/images/logo3d.png (logo), brand green #08401B, cream #F5F1E6, gold #FFBF00.
Font: Fraunces (the site display font) is loaded from Google Fonts at build time and has no file
in this repo, so the script uses Georgia (the site's own display-font fallback) from macOS.
"""
from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
GREEN, CREAM, GOLD = (8, 64, 27), (245, 241, 230), (255, 191, 0)
FONT_DIR = "/System/Library/Fonts/Supplemental/"

img = Image.new("RGB", (W, H), GREEN)
draw = ImageDraw.Draw(img)

# Logo tile with rounded corners, vertically centred on the left.
tile = 380
logo = Image.open("public/images/logo3d.png").convert("RGB").resize((tile, tile), Image.LANCZOS)
mask = Image.new("L", (tile, tile), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, tile, tile), radius=56, fill=255)
x0, y0 = 90, (H - tile) // 2
img.paste(logo, (x0, y0), mask)

# Text block.
tx = x0 + tile + 70
title_font = ImageFont.truetype(FONT_DIR + "Georgia Bold.ttf", 92)
tag_font = ImageFont.truetype(FONT_DIR + "Georgia Italic.ttf", 44)
draw.text((tx, 190), "Golf", font=title_font, fill=CREAM)
draw.text((tx, 290), "Playbook", font=title_font, fill=CREAM)
draw.rectangle((tx, 410, tx + 90, 416), fill=GOLD)
draw.text((tx, 436), "Aim for your miss,", font=tag_font, fill=GOLD)
draw.text((tx, 494), "not a miracle.", font=tag_font, fill=GOLD)

img.save("public/og-default.png", optimize=True)
print("wrote public/og-default.png", img.size)
