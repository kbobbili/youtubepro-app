"""Draws the dashboard's app icons from the Option A badge (dashboard-install.md §3.2).

The badge is the rail's 160-unit SVG: a coral circle with a soft diagonal gradient (#FFB27D top left, #FA6E4E at 55%, deepening
to #B8245E bottom right) holding the TV mark, scaled to 78% about (80, 81), in near-black (#17120F):
screen rect x28 y34 w104 h72 rx12, stand M60 128h40 M80 106v22, stroke 10, round caps and joins, and a filled play
triangle (70,54) (70,86) (96,70). Run from anywhere: python -I engine/src/music/icons/make-icons.py
"""
import os
from PIL import Image, ImageDraw

# Gradient stops along the top-left → bottom-right diagonal: soft for the first two thirds, deeper in the last third.
STOPS = ((0.0, (0xFF, 0xB2, 0x7D)), (0.55, (0xFA, 0x6E, 0x4E)), (1.0, (0xB8, 0x24, 0x5E)))
INK, BG = (0x17, 0x12, 0x0F, 255), (0x0E, 0x0F, 0x13, 255)
MARK = 0.78  # the mark's size inside the circle, as in the SVG
OUT = os.path.dirname(os.path.abspath(__file__))
SS = 8  # supersampling, then a Lanczos downscale
# The mark's ink, stroke included, spans x 23..137 and y 29..133 in tile units; its centre is (80, 81).
INK_W, INK_H, CX, CY = 114.0, 104.0, 80.0, 81.0


def gradient(S: int) -> Image.Image:
    """The diagonal STOPS gradient over an S×S square."""
    small = Image.new('RGB', (64, 64))
    for y in range(64):
        for x in range(64):
            t = (x + y) / 126
            (t0, c0), (t1, c1) = next((STOPS[i], STOPS[i + 1]) for i in range(len(STOPS) - 1) if t <= STOPS[i + 1][0])
            f = (t - t0) / (t1 - t0)
            small.putpixel((x, y), tuple(round(a + (b - a) * f) for a, b in zip(c0, c1)))
    return small.resize((S, S), Image.BILINEAR).convert('RGBA')


def draw(size: int, scale: float, shape: str, weight: float = 1.0) -> Image.Image:
    """Square icon of `size` px. `scale` is the mark's size relative to the 160-unit badge. `shape`: 'circle' (the badge,
    transparent outside), 'on-dark' (the badge on an opaque dark square, for iOS, which rounds the corners itself) or
    'full' (the gradient to the edges, for launchers that mask the icon to their own shape)."""
    S = size * SS
    img = Image.new('RGBA', (S, S), BG if shape == 'on-dark' else (0, 0, 0, 0))
    mask = Image.new('L', (S, S), 0)
    md = ImageDraw.Draw(mask)
    if shape == 'full':
        md.rectangle([0, 0, S, S], fill=255)
    else:
        inset = 0 if shape == 'circle' else S * 0.06
        md.ellipse([inset, inset, S - 1 - inset, S - 1 - inset], fill=255)
    img.paste(gradient(S), (0, 0), mask)
    d = ImageDraw.Draw(img)
    u = S / 160 * scale
    P = lambda x, y: (S / 2 + (x - CX) * u, S / 2 + (y - CY) * u)
    w = 10 * u * weight
    dot = lambda x, y, r=w / 2: d.ellipse([P(x, y)[0] - r, P(x, y)[1] - r, P(x, y)[0] + r, P(x, y)[1] + r], fill=INK)
    # Screen, stroke centred on the path.
    d.rounded_rectangle([P(23, 29), P(137, 111)], radius=17 * u, outline=INK, width=round(w))
    # Stand, round caps.
    d.line([P(60, 128), P(100, 128)], fill=INK, width=round(w)); dot(60, 128); dot(100, 128)
    d.line([P(80, 106), P(80, 128)], fill=INK, width=round(w))
    # Play: filled triangle, lightly rounded corners.
    tri = [(70, 54), (70, 86), (96, 70)]
    d.polygon([P(*p) for p in tri], fill=INK)
    for a, b in zip(tri, tri[1:] + tri[:1]):
        d.line([P(*a), P(*b)], fill=INK, width=round(6 * u))
        dot(*a, r=3 * u)
    return img.resize((size, size), Image.LANCZOS)


def save(name: str, size: int, scale: float, shape: str, weight: float = 1.0) -> None:
    img = draw(size, scale, shape, weight)
    if shape != 'circle':
        img = img.convert('RGB')  # opaque: iOS draws transparency as black
    img.save(os.path.join(OUT, name), optimize=True)


# Browser tab and the plain PWA icons: the round badge, transparent outside.
for name, size in (('icon-192.png', 192), ('icon-512.png', 512)):
    save(name, size, MARK, 'circle')
# The tab shows it at 16 px: a larger, heavier mark so the TV still reads there.
save('favicon-32.png', 32, 0.96, 'circle', weight=1.35)
# iOS crops to a rounded square: the badge sits on the dark ground so it still reads as a circle.
save('apple-touch-icon.png', 180, MARK * 0.88, 'on-dark')
# Maskable: the mark's whole ink box (its diagonal) fits a centred circle 80% of the width, with a little margin (76%).
diag = (INK_W ** 2 + INK_H ** 2) ** 0.5
save('icon-maskable-512.png', 512, 0.76 * 160 / diag, 'full')
