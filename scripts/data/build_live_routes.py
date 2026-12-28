"""
Names, stops and paths for any bus the live feed can report inside the map (all APSRTC service types, not only
the city routes build_buses.py keeps).

    python -I build_live_routes.py <apsrtc-gtfs.zip> public/data/buses/vizag-live-routes.json

Input: reclaim.city's GTFS (ODbL 1.0), https://github.com/reclaimchennai/apsrtc/raw/main/data/apsrtc-gtfs.zip
Output:
  routes: {route id: [APSRTC code, name, service description, public number or ""]}
Public numbers come from vizag-route-numbers.json (OpenStreetMap wiki, CC BY-SA 2.0), matched on city routes.
  trips:  {trip id: index into paths}
  paths:  [[[dx, dy, ...] 1e-5 degrees from the previous point, [[point index, stop name, stop_sequence], ...]], ...]
Paths and stops are cut to the study area. The paths are the feed's own, not snapped to roads.
"""
import collections
import csv
import io
import json
import math
import re
import sys
import zipfile
from pathlib import Path

BOX = (83.15, 17.60, 83.45, 17.93)
MX = 111_320 * math.cos(math.radians(17.73))
MY = 110_650


def inside(p, pad=0.005):
    return BOX[0] - pad <= p[0] <= BOX[2] + pad and BOX[1] - pad <= p[1] <= BOX[3] + pad


def tidy(name):
    name = re.sub(r'\s*\bVsp\b\.?', '', name)
    for short in ('Rtc', 'Gwk', 'Nad', 'Hb', 'Vuda', 'Mvp', 'Bhpv', 'Sez', 'Nstl', 'Gvmc', 'Ntpc', 'Asr'):
        name = re.sub(rf'\b{short}\b', short.upper(), name)
    return re.sub(r'\s+', ' ', name).strip(' -')


def simplify(points, tolerance=6.0):
    """Douglas-Peucker in metres."""
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a][0] * MX, points[a][1] * MY
        dx, dy = points[b][0] * MX - ax, points[b][1] * MY - ay
        length = dx * dx + dy * dy
        far, at = tolerance, None
        for i in range(a + 1, b):
            px, py = points[i][0] * MX - ax, points[i][1] * MY - ay
            t = max(0.0, min(1.0, (px * dx + py * dy) / length)) if length else 0.0
            d = math.hypot(px - t * dx, py - t * dy)
            if d > far:
                far, at = d, i
        if at is not None:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(points, keep) if k]


def key(place):
    """One spelling for a place: "R.K.Beach" = "RK Beach", "Old Head Post Office" = "Old Post Office"."""
    k = re.sub(r'[^a-z0-9]', '', place.lower().replace('head post', 'post'))
    k = re.sub(r'(citybusstop|busstop|busstation)$', '', k)
    return k.replace('th', 't').replace('palli', 'palle')


def public_number(name, stop_names, table):
    """The number on the bus, where the wiki table has a route with the same two ends. Routes sharing both ends
    are told apart by their via places; if that does not settle it, none is given."""
    ends = {key(e) for e in name.split(' – ')}
    if len(ends) != 2:
        return ''
    stops = ' '.join(key(s) for s in stop_names)
    found = []
    for number, a, b, via in table:
        if {key(a), key(b)} != ends:
            continue
        places = [key(v) for v in via.split(',') if v.strip()]
        found.append((sum(v in stops for v in places) / len(places) if places else 0.0, len(places), number))
    if not found:
        return ''
    found.sort(reverse=True)
    share, places, number = found[0]
    if places and share < 0.6:
        return ''
    if len(found) > 1 and found[1][0] >= share:
        return ''
    return number


def main(feed, out):
    z = zipfile.ZipFile(feed)

    def rows(name):
        return csv.DictReader(io.TextIOWrapper(z.open(name), 'utf-8-sig'))

    stops = {r['stop_id']: ((float(r['stop_lon']), float(r['stop_lat'])), tidy(r['stop_name'])) for r in rows('stops.txt')}
    local = {s for s, (p, _) in stops.items() if inside(p, 0)}
    calls = collections.defaultdict(list)
    for r in rows('stop_times.txt'):
        calls[r['trip_id']].append((int(r['stop_sequence']), r['stop_id']))
    calls = {t: sorted(c) for t, c in calls.items() if any(s in local for _, s in c)}

    trips = {r['trip_id']: r for r in rows('trips.txt') if r['trip_id'] in calls}
    shape_ids = {r['shape_id'] for r in trips.values()}
    shapes = collections.defaultdict(list)
    for r in rows('shapes.txt'):
        if r['shape_id'] in shape_ids:
            shapes[r['shape_id']].append((int(r['shape_pt_sequence']), (float(r['shape_pt_lon']), float(r['shape_pt_lat']))))
    route_ids = {r['route_id'] for r in trips.values()}
    routes = {
        r['route_id']: [r['route_short_name'], tidy(r['route_long_name']), ' · '.join(r['route_desc'].split(' · ')[:2])]
        for r in rows('routes.txt')
        if r['route_id'] in route_ids
    }

    paths, seen, trip_path = [], {}, {}
    for trip_id, trip in trips.items():
        key = (trip['shape_id'], tuple(calls[trip_id]))
        if key not in seen:
            line = [p for _, p in sorted(shapes.get(trip['shape_id'], [])) if inside(p)]
            if len(line) < 2:
                continue
            line = simplify(line)
            flat, last = [], (0, 0)
            for lon, lat in line:
                q = (round(lon * 1e5), round(lat * 1e5))
                flat += [q[0] - last[0], q[1] - last[1]]
                last = q
            marks, at = [], 0
            for seq, s in calls[trip_id]:
                (lon, lat), name = stops[s]
                if not inside((lon, lat), 0):
                    continue
                at = min(range(at, len(line)), key=lambda i: math.hypot((line[i][0] - lon) * MX, (line[i][1] - lat) * MY))
                marks.append([at, name, seq])
            seen[key] = len(paths)
            paths.append([flat, marks])
        trip_path[trip_id] = seen[key]

    table = json.loads(Path(__file__).with_name('vizag-route-numbers.json').read_text(encoding='utf-8'))['routes']
    fmb = json.loads(Path(__file__).with_name('vizag-route-numbers-findmybus.json').read_text(encoding='utf-8'))['routes']
    route_stops = collections.defaultdict(set)
    for trip_id, i in trip_path.items():
        route_stops[trips[trip_id]['route_id']].update(m[1] for m in paths[i][1])
    for route_id, r in routes.items():
        r.append(fmb.get(route_id) or (public_number(r[1], route_stops[route_id], table) if r[2].startswith('City') else ''))
    named = sorted({(r[3], r[0], r[1]) for r in routes.values() if r[3]})
    print(f'{len(named)} routes with a public number:', named)

    with open(out, 'w', encoding='utf-8') as f:
        json.dump({
            'attribution': 'Bus routes and stops: reclaim.city, github.com/reclaimchennai/apsrtc, from the APSRTC Live Track app; public route numbers: findmybus.live schedule data (ODbL) and the OpenStreetMap wiki (CC BY-SA 2.0)',
            'licence': 'ODbL-1.0, https://opendatacommons.org/licenses/odbl/1-0/',
            'routes': routes,
            'trips': trip_path,
            'paths': paths,
        }, f, separators=(',', ':'), ensure_ascii=False)
    print(f'{len(routes)} routes, {len(trip_path)} trips, {len(paths)} paths')


if __name__ == '__main__':
    main(*sys.argv[1:3])
