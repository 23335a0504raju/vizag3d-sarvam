"""Groups the flat list of tree cells in public/data/trees/tileset.json into a small hierarchy (same cells, same files).

CesiumJS goes over every child of a visible tile on every frame: 437 cells, though only those within 2-3 km ever show.
A group has the cells' own geometricError (24) and a box around them, so its screen error is never below a cell's: every
cell that would be drawn is still reached, and a far group is passed over in one step.

Run after build_trees.py:  python -I scripts/data/group_trees.py   (safe to run again)
"""
import json
from pathlib import Path

PATH = Path(__file__).resolve().parents[2] / 'public' / 'data' / 'trees' / 'tileset.json'
FAN = 6  # most children of one group


def region(nodes):
    rs = [n['boundingVolume']['region'] for n in nodes]
    return [f(r[i] for r in rs) for i, f in enumerate((min, min, max, max, min, max))]


def is_group(n):
    return 'content' not in n and all('children' in c for c in n['children'])


def cells(n):
    return [c for k in n['children'] for c in (cells(k) if is_group(k) else [k])]


def split(nodes):
    """Halves by the longer side until a part is small, so groups are compact."""
    if len(nodes) <= FAN:
        return {'boundingVolume': {'region': region(nodes)}, 'geometricError': 24, 'refine': 'ADD', 'children': nodes}
    w, s, e, n = region(nodes)[:4]
    axis = 0 if (e - w) > (n - s) else 1
    nodes = sorted(nodes, key=lambda c: c['boundingVolume']['region'][axis])
    parts = []
    halves = [nodes[: len(nodes) // 2], nodes[len(nodes) // 2 :]]
    for h in halves:
        if len(h) > FAN:
            h = sorted(h, key=lambda c: c['boundingVolume']['region'][1 - axis])
            parts += [h[: len(h) // 2], h[len(h) // 2 :]]
        else:
            parts.append(h)
    return {'boundingVolume': {'region': region(nodes)}, 'geometricError': 24, 'refine': 'ADD', 'children': [split(p) for p in parts]}


doc = json.loads(PATH.read_text(encoding='utf8'))
flat = cells(doc['root'])
uris = sorted(c['children'][0]['content']['uri'] for c in flat)
top = split(flat)
doc['root']['children'] = top['children']
after = sorted(c['children'][0]['content']['uri'] for c in cells(doc['root']))
assert after == uris and len(set(uris)) == len(uris)
PATH.write_text(json.dumps(doc, separators=(',', ':')), encoding='utf8')
print(len(flat), 'cells under', len(doc['root']['children']), 'top groups')
