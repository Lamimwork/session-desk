"""Draws the solid folder icons and writes media/icons.woff.

VS Code has only outlined folders. Run after changing a shape:
    pip install fonttools
    python scripts/make-icon-font.py
Coordinates are pixels in a 16x16 box, y pointing down.
"""
from math import hypot
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNIT = 100  # font units per pixel
SIZE = 16 * UNIT

# Each corner is (x, y, radius).
FOLDER = [[(1, 2.5, 1), (6.3, 2.5, .6), (8.1, 4.3, .6), (15, 4.3, 1), (15, 13.5, 1), (1, 13.5, 1)]]
FOLDER_OPEN = [
    [(1, 2.5, 1), (6.3, 2.5, .6), (8.1, 4.3, .6), (13.4, 4.3, 1), (13.4, 6.1, 0), (3.5, 6.1, .8), (1, 12.2, 0)],
    [(4.3, 7.2, .6), (15.8, 7.2, .8), (13.5, 13.5, .9), (1.7, 13.5, .6)],
]


def draw(contours):
    pen = TTGlyphPen(None)
    pt = lambda x, y: (round(x * UNIT), round(SIZE - y * UNIT))
    for corners in contours:
        steps = []
        for i, (x, y, r) in enumerate(corners):
            ends = []
            for nx, ny, _ in (corners[i - 1], corners[(i + 1) % len(corners)]):
                d = hypot(nx - x, ny - y)
                ends.append((x + (nx - x) * r / d, y + (ny - y) * r / d))
            steps.append((ends[0], (x, y), ends[1], r))
        pen.moveTo(pt(*steps[0][2]))
        for before, corner, after, r in steps[1:] + steps[:1]:
            pen.lineTo(pt(*before))
            if r:
                pen.qCurveTo(pt(*corner), pt(*after))
        pen.closePath()
    return pen.glyph()


names = [".notdef", "folder", "folder-open"]
fb = FontBuilder(SIZE, isTTF=True)
fb.setupGlyphOrder(names)
fb.setupCharacterMap({0xE001: "folder", 0xE002: "folder-open"})
fb.setupGlyf({".notdef": TTGlyphPen(None).glyph(), "folder": draw(FOLDER), "folder-open": draw(FOLDER_OPEN)})
fb.setupHorizontalMetrics({n: (SIZE, fb.font["glyf"][n].xMin if n != ".notdef" else 0) for n in names})
fb.setupHorizontalHeader(ascent=SIZE, descent=0)
fb.setupNameTable({"familyName": "session-desk-icons", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=SIZE, sTypoDescender=0, sTypoLineGap=0, usWinAscent=SIZE, usWinDescent=0)
fb.setupPost(keepGlyphNames=False)
fb.font.flavor = "woff"
out = Path(__file__).resolve().parent.parent / "media" / "icons.woff"
fb.save(out)
print(out, out.stat().st_size, "bytes")
