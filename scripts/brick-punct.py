# Square punctuation for Brick Sans (it ships letters and digits only).
# Run: python3 -m pip install fonttools brotli; python3 scripts/brick-punct.py fonts/brick-punct.woff2
import sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
S, SB = 130, 25          # stem, side bearing
def rects(rs):
    p = TTGlyphPen(None)
    for x0, y0, x1, y1 in rs:
        p.moveTo((x0, y0)); p.lineTo((x0, y1)); p.lineTo((x1, y1)); p.lineTo((x1, y0)); p.closePath()
    return p.glyph()
def tick(x): return (x, 470, x + S, 700)
G = {  # name: (codepoints, rects, advance)
 'period':        ([0x2E], [(SB, 0, SB+S, S)], S+2*SB),
 'comma':         ([0x2C], [(SB, 0, SB+S, S), (SB, -110, SB+S//2, 0)], S+2*SB),
 'colon':         ([0x3A], [(SB, 0, SB+S, S), (SB, 330, SB+S, 330+S)], S+2*SB),
 'quotesingle':   ([0x27, 0x2019, 0x2018], [tick(SB)], S+2*SB),
 'quotedbl':      ([0x22, 0x201C, 0x201D], [tick(SB), tick(SB+S+60)], 2*S+60+2*SB),
 'hyphen':        ([0x2D], [(SB, 260, SB+260, 260+S)], 260+2*SB),
 'plus':          ([0x2B], [(SB, 285, SB+400, 285+S), (SB+135, 135, SB+135+S, 565)], 400+2*SB),
 'exclam':        ([0x21], [(SB, 0, SB+S, S), (SB, 200, SB+S, 700)], S+2*SB),
}
order = ['.notdef'] + list(G)
fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap({cp: n for n, (cps, _, _) in G.items() for cp in cps})
glyphs = {'.notdef': rects([(50, 0, 450, 700)])}
glyphs.update({n: rects(rs) for n, (_, rs, _) in G.items()})
fb.setupGlyf(glyphs)
metrics = {'.notdef': (500, 50)}
metrics.update({n: (adv, glyphs[n].xMin if hasattr(glyphs[n], 'xMin') else SB) for n, (_, _, adv) in G.items()})
fb.setupHorizontalMetrics({n: (a, SB if n != '.notdef' else 50) for n, (a, _) in metrics.items()})
fb.setupHorizontalHeader(ascent=750, descent=-200)
fb.setupNameTable({'familyName': 'Brick Punct', 'styleName': 'Bold'})
fb.setupOS2(sTypoAscender=750, sTypoDescender=-200, usWinAscent=750, usWinDescent=200, usWeightClass=700)
fb.setupPost()
fb.font.flavor = 'woff2'
fb.save(sys.argv[1])
