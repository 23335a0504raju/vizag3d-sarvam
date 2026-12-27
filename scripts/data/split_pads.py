"""The large building pads on their own, for the map's opening view (run after build_pads.py):

  python -I scripts/data/split_pads.py public/data/buildings-pads.json public/data/buildings-pads-large.json

Seen from afar the terrain mesh is too coarse to show a house-sized pad: src/geo/sources/pads.ts applies only pads at
least LARGE (8) samples wide there, and every pad where samples are MAX_SPACING (6 m) or closer. So pads of 8 x 6 = 48 m
and up are all that view needs (47 here, for rounding); the full file loads when the camera comes close.
"""
import json
import math
import sys

MX = 111_320 * math.cos(math.radians(17.73))
MY = 110_650


def size(e):
    x = y = 0
    xs, ys = [], []
    for k in range((len(e) - 1) // 2):
        x += e[1 + 2 * k]
        y += e[2 + 2 * k]
        xs.append(x)
        ys.append(y)
    return min((max(xs) - min(xs)) / 1e5 * MX, (max(ys) - min(ys)) / 1e5 * MY)


pads = json.load(open(sys.argv[1], encoding='utf-8'))['pads']
large = [p for p in pads if size(p) >= 47]
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    json.dump({'pads': large}, f, separators=(',', ':'))
print(f'{len(large)} of {len(pads)} pads')
