"""Draws the dashboard's app icons from the brand mark (dashboard-install.md §3.2).

The mark is the rail's 24-unit SVG: a TV (rounded rectangle, stand) with a filled play triangle, stroke 2, round caps
and joins, #FF7A59 on #0E0F13. Run from anywhere: python -I engine/src/music/icons/make-icons.py
"""
import os
from PIL import Image, ImageDraw

BG, FG = (0x0E, 0x0F, 0x13, 255), (0xFF, 0x7A, 0x59, 255)
OUT = os.path.dirname(os.path.abspath(__file__))
SS = 8  # supersampling, then a Lanczos downscale
# The mark's ink, stroke included, spans x 1..23 and y 3..22 in SVG units.
INK_X0, INK_Y0, INK_W, INK_H = 1.0, 3.0, 22.0, 19.0


def draw_mark(size: int, unit: float) -> Image.Image:
    """Square image of `size` px with the mark centred, `unit` px per SVG unit."""
    S = size * SS
    u = unit * SS
    img = Image.new('RGBA', (S, S), BG)
    d = ImageDraw.Draw(img)
    ox = (S - INK_W * u) / 2 - INK_X0 * u
    oy = (S - INK_H * u) / 2 - INK_Y0 * u
    P = lambda x, y: (ox + x * u, oy + y * u)
    w = 2 * u
    dot = lambda x, y: d.ellipse([P(x, y)[0] - w / 2, P(x, y)[1] - w / 2, P(x, y)[0] + w / 2, P(x, y)[1] + w / 2], fill=FG)
    # Screen: rect x2 y4 w20 h14 rx2.5, stroke centred on the path.
    d.rounded_rectangle([P(1, 3), P(23, 19)], radius=3.5 * u, outline=FG, width=round(w))
    # Stand: M8 21h8, M12 18v3, round caps.
    d.line([P(8, 21), P(16, 21)], fill=FG, width=round(w)); dot(8, 21); dot(16, 21)
    d.line([P(12, 18), P(12, 21)], fill=FG, width=round(w)); dot(12, 21)
    # Play: filled triangle with a round-joined stroke.
    tri = [(10, 8.5), (10, 13.5), (14.5, 11)]
    d.polygon([P(*p) for p in tri], fill=FG)
    for a, b in zip(tri, tri[1:] + tri[:1]):
        d.line([P(*a), P(*b)], fill=FG, width=round(w))
        dot(*a)
    return img.resize((size, size), Image.LANCZOS)


def save(name: str, size: int, unit: float) -> None:
    img = draw_mark(size, unit).convert('RGB')  # opaque: iOS draws transparency as black
    img.save(os.path.join(OUT, name), optimize=True)


# Plain icons: the mark's width is 68% of the icon.
for name, size in (('icon-192.png', 192), ('icon-512.png', 512), ('apple-touch-icon.png', 180), ('favicon-32.png', 32)):
    save(name, size, 0.68 * size / INK_W)
# Maskable: the whole ink box (its diagonal) fits a centred circle 80% of the width, with a little margin (76%).
diag = (INK_W ** 2 + INK_H ** 2) ** 0.5
save('icon-maskable-512.png', 512, 0.76 * 512 / diag)
