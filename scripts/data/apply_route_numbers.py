"""Write the number on the bus into the timetable's routes (public/data/buses/vizag-buses.json, field 2 of each route).

build_buses.py guesses a number from OpenStreetMap routes that run along the same path; that gave 15 of 221 routes, 9
of them wrong (A016 got 12D, it is 12V). build_live_routes.py already matches APSRTC's routes to the public numbers
from findmybus.live (ODbL) and the OpenStreetMap wiki table (CC BY-SA 2.0), by APSRTC code and route name. Every
timetable route is in that table under the same code and name, so this copies its number across (or '' where neither
source has one). Run it after build_buses.py and build_live_routes.py:

    .venv-data/Scripts/python -I scripts/data/apply_route_numbers.py

Only the number field changes; everything else in the file is written back as it was.
"""
import json
import re
import sys
from pathlib import Path

BUSES = Path(__file__).resolve().parents[2] / 'public' / 'data' / 'buses'


def key(code: str, name: str) -> str:
    return f"{code}|{re.sub(r'[^a-z0-9]', '', name.lower())}"


def main() -> int:
    live = json.loads((BUSES / 'vizag-live-routes.json').read_text(encoding='utf-8'))
    numbers = {key(r[0], r[1]): (r[3] if len(r) > 3 else '') or '' for r in live['routes'].values()}
    path = BUSES / 'vizag-buses.json'
    doc = json.loads(path.read_text(encoding='utf-8'))
    missing, changed = [], []
    for route in doc['routes']:
        name, _, old, code = route
        k = key(code, name)
        if k not in numbers:
            missing.append(f'{code} {name}')
            continue
        if numbers[k] != old:
            changed.append(f'{code}: {old or "-"} -> {numbers[k] or "-"}')
        route[2] = numbers[k]
    if missing:
        print('not in the live route table (left as they were):', missing)
    attribution = doc['attribution']
    if 'findmybus' not in attribution:
        doc['attribution'] = attribution.replace(
            'and route numbers: © OpenStreetMap contributors',
            '© OpenStreetMap contributors; route numbers: findmybus.live schedule data (ODbL) and the OpenStreetMap wiki (CC BY-SA 2.0)',
        )
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(doc, f, separators=(',', ':'), ensure_ascii=False)
    print(f'{len(doc["routes"])} routes, {sum(bool(r[2]) for r in doc["routes"])} with a number, {len(changed)} changed')
    for line in changed:
        print('  ', line)
    return 1 if missing else 0


if __name__ == '__main__':
    sys.exit(main())
