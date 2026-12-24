"""
EKON Dot: the 5x7 dot-matrix face of the in-game readouts. Drawn from scratch, no third-party glyphs.

    python3 scripts/build_dot_font.py        # needs fonttools and brotli

One dot is 96/1000 em, so 20.8px and 31.25px land on whole pixels (2 and 3). Lowercase shows as capitals.
"""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

DOT = 96
OUT = Path(__file__).resolve().parent.parent / 'public/assets/fonts/ekon-dot.woff2'

GLYPHS = {
    '0': '01110 10001 10011 10101 11001 10001 01110', '1': '00100 01100 00100 00100 00100 00100 01110',
    '2': '01110 10001 00001 00110 01000 10000 11111', '3': '11110 00001 00001 01110 00001 00001 11110',
    '4': '00010 00110 01010 10010 11111 00010 00010', '5': '11111 10000 11110 00001 00001 10001 01110',
    '6': '00110 01000 10000 11110 10001 10001 01110', '7': '11111 00001 00010 00100 00100 01000 01000',
    '8': '01110 10001 10001 01110 10001 10001 01110', '9': '01110 10001 10001 01111 00001 00010 01100',
    'A': '01110 10001 10001 11111 10001 10001 10001', 'B': '11110 10001 10001 11110 10001 10001 11110',
    'C': '01110 10001 10000 10000 10000 10001 01110', 'D': '11110 10001 10001 10001 10001 10001 11110',
    'E': '11111 10000 10000 11110 10000 10000 11111', 'F': '11111 10000 10000 11110 10000 10000 10000',
    'G': '01110 10001 10000 10111 10001 10001 01110', 'H': '10001 10001 10001 11111 10001 10001 10001',
    'I': '111 010 010 010 010 010 111', 'J': '00111 00010 00010 00010 00010 10010 01100',
    'K': '10001 10010 10100 11000 10100 10010 10001', 'L': '10000 10000 10000 10000 10000 10000 11111',
    'M': '10001 11011 10101 10101 10001 10001 10001', 'N': '10001 11001 10101 10011 10001 10001 10001',
    'O': '01110 10001 10001 10001 10001 10001 01110', 'P': '11110 10001 10001 11110 10000 10000 10000',
    'Q': '01110 10001 10001 10001 10101 10010 01101', 'R': '11110 10001 10001 11110 10100 10010 10001',
    'S': '01111 10000 10000 01110 00001 00001 11110', 'T': '11111 00100 00100 00100 00100 00100 00100',
    'U': '10001 10001 10001 10001 10001 10001 01110', 'V': '10001 10001 10001 10001 01010 01010 00100',
    'W': '10001 10001 10001 10101 10101 11011 10001', 'X': '10001 01010 00100 00100 00100 01010 10001',
    'Y': '10001 01010 00100 00100 00100 00100 00100', 'Z': '11111 00001 00010 00100 01000 10000 11111',
    'π': '00000 00000 11111 01010 01010 01010 10010', '+': '00000 00100 00100 11111 00100 00100 00000',
    '-': '0000 0000 0000 1111 0000 0000 0000', '–': '00000 00000 00000 11111 00000 00000 00000',
    '=': '0000 0000 1111 0000 1111 0000 0000', '/': '00001 00001 00010 00100 01000 10000 10000',
    '%': '11001 11001 00010 00100 01000 10011 10011', '.': '0 0 0 0 0 0 1', ',': '00 00 00 00 00 01 10',
    ':': '0 0 1 0 0 1 0', '·': '0 0 0 1 0 0 0', '!': '1 1 1 1 1 0 1', '?': '01110 10001 00001 00110 00100 00000 00100',
    '(': '01 10 10 10 10 10 01', ')': '10 01 01 01 01 01 10', "'": '1 1 0 0 0 0 0', '’': '1 1 0 0 0 0 0',
    '&': '01100 10010 10100 01000 10101 10010 01101', '#': '01010 01010 11111 01010 11111 01010 01010',
    '<': '0001 0010 0100 1000 0100 0010 0001', '>': '1000 0100 0010 0001 0010 0100 1000',
    '≤': '0001 0010 0100 0010 0001 0000 1111', '≥': '1000 0100 0010 0100 1000 0000 1111',
    '×': '00000 10001 01010 00100 01010 10001 00000', '$': '00100 01111 10100 01110 00101 11110 00100',
}
GLYPHS['−'] = GLYPHS['–']


def draw(rows):
    pen = TTGlyphPen(None)
    for r, row in enumerate(rows):
        y, c = (6 - r) * DOT, 0
        while c < len(row):
            if row[c] == '1':
                end = c
                while end < len(row) and row[end] == '1':
                    end += 1
                # Merge horizontal runs; one unit of overlap keeps rows from showing seams
                x0, x1 = c * DOT, end * DOT
                pen.moveTo((x0, y - 1)), pen.lineTo((x0, y + DOT)), pen.lineTo((x1, y + DOT)), pen.lineTo((x1, y - 1)), pen.closePath()
                c = end
            else:
                c += 1
    return pen.glyph()


def main():
    order, cmap, shapes, metrics = ['.notdef', 'space'], {32: 'space', 160: 'space'}, {}, {}
    shapes['.notdef'] = shapes['space'] = TTGlyphPen(None).glyph()
    metrics['.notdef'] = metrics['space'] = (DOT * 4, 0)
    for char, art in GLYPHS.items():
        rows = art.split()
        assert len(rows) == 7 and len({len(r) for r in rows}) == 1, char
        name = f'uni{ord(char):04X}'
        order.append(name)
        shapes[name], metrics[name] = draw(rows), ((len(rows[0]) + 1) * DOT, 0)
        for form in {char, char.lower()}:
            cmap[ord(form)] = name
    font = FontBuilder(1000, isTTF=True)
    font.setupGlyphOrder(order)
    font.setupCharacterMap(cmap)
    font.setupGlyf(shapes)
    font.setupHorizontalMetrics(metrics)
    font.setupHorizontalHeader(ascent=820, descent=-180)
    font.setupNameTable({'familyName': 'EKON Dot', 'styleName': 'Regular'})
    font.setupOS2(sTypoAscender=820, sTypoDescender=-180, usWinAscent=820, usWinDescent=180, sCapHeight=672)
    font.setupPost()
    font.font.flavor = 'woff2'
    OUT.parent.mkdir(parents=True, exist_ok=True)
    font.save(OUT)
    print(OUT, OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
