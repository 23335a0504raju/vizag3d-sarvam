"""One-off extraction of OpenStreetMap data (buildings, roads, land use, coastline, trees, bus routes) for Vizag via Overpass.

This is a build step run by hand, not something the app does at runtime (the
app never calls public OSM servers). It is polite: one request at a time, a
pause between requests, small cells, and results cached per cell so an
interrupted run resumes instead of starting over. Cells that time out are split
into four and retried.

Usage: [OSM_BBOX=south,west,north,east] python fetch_osm.py buildings|roads|landuse|coast|trees|landmarks|bus|busstops|statues|attractions|station <out.json> <cache_dir>
Licence of the output: © OpenStreetMap contributors, ODbL 1.0.
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

ENDPOINTS = [
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
]
S, W, N, E = 17.60, 83.15, 17.86, 83.45
# The coastline is fetched over a wider area so the sea polygon has no seam inside the study area.
COAST_BBOX = (17.40, 82.95, 18.00, 83.65)
# Same box the place search is limited to (src/services/providers/openrouteservice.ts AREA).
PLACES_BBOX = (17.50, 83.00, 18.00, 83.60)
HIGHWAYS = ('motorway|trunk|primary|secondary|tertiary|unclassified|residential|motorway_link|trunk_link|primary_link|'
            'secondary_link|tertiary_link|living_street|service|pedestrian|track|footway|path|cycleway|steps')

# INS Kursura hull, Tu-142 aircraft, MV Maa wreck, Victory at Sea memorial, Dolphin's Nose lighthouse, Simhachalam temple.
LANDMARK_WAYS = (1261364053, 1125088653, 1310786741, 224491094, 1551778083, 397989468)
# Shiva-Parvati statue at Kailasagiri.
LANDMARK_NODES = (11699172294,)


def query(kind, bb):
    if kind == 'buildings':
        return f'[out:json][timeout:90];(way["building"]({bb});relation["building"]["type"="multipolygon"]({bb}););out tags geom;'
    if kind == 'landmarks':
        # The objects modelled in 3D at the landmarks (see build_landmarks.py), plus the industrial belt's cranes,
        # tanks, chimneys and goods conveyors: the port, the refinery, Gangavaram port and the steel plant (until
        # 2026-12-18 only the port, 17.670-17.720 N, 83.250-83.310 E).
        ways = ','.join(str(i) for i in LANDMARK_WAYS)
        nodes = ','.join(str(i) for i in LANDMARK_NODES)
        belt = '17.600,83.150,17.730,83.330'
        return (f'[out:json][timeout:90];(way(id:{ways});node(id:{nodes});'
                f'nwr["man_made"~"^(crane|storage_tank|silo|chimney|goods_conveyor)$"]({belt}););out tags geom;')
    if kind == 'trees':
        return f'[out:json][timeout:90];(node["natural"="tree"]({bb});way["natural"="tree_row"]({bb}););out tags geom;'
    if kind == 'attractions':
        # Ropeways, miniature railways, glass bridges and hillside letter signs (modelled by build_attractions.py).
        return (f'[out:json][timeout:90];(way["aerialway"]({bb});node["aerialway"]({bb});way["railway"="miniature"]({bb});'
                f'way["bridge"]["surface"="glass"]({bb});nwr["tourism"="artwork"]["artwork_type"="sculpture"]({bb});'
                f'node["tourism"="attraction"]({bb}););out tags geom;')
    if kind == 'station':
        # The railway station's platforms, tracks and buildings (build_station.py); run with OSM_BBOX=17.715,83.282,17.728,83.297.
        return (f'[out:json][timeout:90];(nwr["railway"~"^(platform|station|rail)$"]({bb});nwr["public_transport"~"^(platform|station)$"]({bb});'
                f'nwr["building"~"^(train_station|transportation)$"]({bb}););out tags geom;')
    if kind == 'places':
        # Named places people search for (build_places.py): settlements, colleges, hospitals, stations, temples, malls, parks...
        sel = [
            '["place"~"^(city|town|village|suburb|neighbourhood|quarter|locality|hamlet|island|isolated_dwelling)$"]',
            '["amenity"~"^(college|university|school|hospital|bus_station|marketplace|cinema|theatre|place_of_worship|police|fire_station|courthouse|townhall|library|ferry_terminal|planetarium)$"]',
            '["tourism"~"^(attraction|museum|viewpoint|zoo|gallery|theme_park|aquarium|resort|hotel)$"]',
            '["leisure"~"^(park|stadium|sports_centre|golf_course|garden|nature_reserve|water_park|marina)$"]',
            '["railway"~"^(station|halt)$"]',
            '["aeroway"~"^(aerodrome|terminal)$"]',
            '["shop"="mall"]',
            # Everyday places (added 2026-12-26): food, money, fuel, health, post, and the common shops.
            '["amenity"~"^(restaurant|cafe|fast_food|food_court|ice_cream|bank|atm|fuel|pharmacy|clinic|doctors|dentist|post_office|bureau_de_change|cinema)$"]',
            '["shop"~"^(supermarket|convenience|department_store|bakery|confectionery|sweets|clothes|shoes|jewelry|electronics|mobile_phone|computer|books|optician|chemist|furniture|hardware|variety_store|general|beauty|car|motorcycle)$"]',
            '["tourism"~"^(guest_house|hostel)$"]',
            '["natural"~"^(beach|peak|bay|cape|hill)$"]',
            '["historic"~"^(monument|memorial|fort|temple|archaeological_site)$"]',
            '["man_made"~"^(lighthouse|pier)$"]',
        ]
        parts = ''.join(f'nwr{t}["name"]({bb});' for t in sel)
        return f'[out:json][timeout:120];({parts});out tags center;'
    if kind == 'statues':
        return f'[out:json][timeout:90];node["tourism"="artwork"]["artwork_type"="statue"]({bb});out tags center;'
    if kind == 'bus':
        # Mapped bus routes, only used to cross-check the timetable feed (see build_buses.py).
        return f'[out:json][timeout:120];relation["route"="bus"]({bb});out geom;'
    if kind == 'busstops':
        # Named bus stops: the stop members of mapped routes, and every bus stop or platform node (build_osm_bus.py).
        return (f'[out:json][timeout:120];(relation["route"="bus"]({bb});node(r);node["highway"="bus_stop"]({bb});'
                f'node["public_transport"="platform"]["bus"="yes"]({bb}););out tags center;')
    if kind == 'coast':
        return f'[out:json][timeout:90];way["natural"="coastline"]({bb});out tags geom;'
    if kind == 'landuse':
        sel = [
            '["landuse"]',
            '["natural"~"^(wood|scrub|grassland|heath|water|wetland|beach|sand|bare_rock|scree|mud)$"]',
            '["leisure"~"^(park|garden|pitch|golf_course|nature_reserve|stadium|playground|recreation_ground|track)$"]',
            '["amenity"~"^(school|college|university|hospital|grave_yard|parking)$"]',
            '["waterway"="riverbank"]',
            '["aeroway"~"^(aerodrome|apron)$"]',
            '["man_made"~"^(pier|breakwater|groyne)$"]',
        ]
        parts = ''.join(f'way{t}({bb});relation{t}["type"="multipolygon"]({bb});' for t in sel)
        return f'[out:json][timeout:120];({parts});out tags geom;'
    return f'[out:json][timeout:90];way["highway"~"^({HIGHWAYS})$"]({bb});out tags geom;'


def fetch(kind, s, w, n, e, cache, depth=0):
    bb = f'{s:.5f},{w:.5f},{n:.5f},{e:.5f}'
    path = os.path.join(cache, f'{kind}_{bb.replace(",", "_")}.json')
    if os.path.exists(path):
        return json.load(open(path, encoding='utf-8'))
    for attempt in range(4):
        ep = ENDPOINTS[attempt % len(ENDPOINTS)]
        try:
            req = urllib.request.Request(ep, data=urllib.parse.urlencode({'data': query(kind, bb)}).encode(),
                                         headers={'User-Agent': 'vizag-3d-data-build/1.0 (one-off extract)'})
            d = json.load(urllib.request.urlopen(req, timeout=150))
            json.dump(d, open(path, 'w', encoding='utf-8'))
            print(kind, bb, len(d['elements']), flush=True)
            time.sleep(1.5)
            return d
        except Exception as ex:
            print('retry', bb, ep.split('/')[2], ex, flush=True)
            time.sleep(4 * (attempt + 1))
    if depth >= 3:
        sys.exit('failed ' + bb)
    ms, mw = (s + n) / 2, (w + e) / 2
    parts = [fetch(kind, *c, cache, depth + 1) for c in [(s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)]]
    merged = {'osm3s': parts[0].get('osm3s', {}), 'elements': [el for p in parts for el in p['elements']]}
    json.dump(merged, open(path, 'w', encoding='utf-8'))
    return merged


def main(kind, out, cache):
    os.makedirs(cache, exist_ok=True)
    nx, ny = {'buildings': (6, 5), 'roads': (8, 7), 'landuse': (4, 4), 'coast': (2, 2), 'trees': (2, 2), 'landmarks': (1, 1), 'bus': (1, 1), 'busstops': (1, 1), 'statues': (1, 1), 'attractions': (1, 1), 'station': (1, 1), 'places': (3, 3)}[kind]
    s0, w0, n0, e0 = COAST_BBOX if kind == 'coast' else PLACES_BBOX if kind == 'places' else (S, W, N, E)
    strip = os.environ.get('OSM_BBOX')  # "south,west,north,east": fetch only this box (e.g. a strip added to the study area)
    if strip:
        s1, w1, n1, e1 = (float(v) for v in strip.split(','))
        nx, ny = max(1, round(nx * (e1 - w1) / (e0 - w0))), max(1, round(ny * (n1 - s1) / (n0 - s0)))
        s0, w0, n0, e0 = s1, w1, n1, e1
    elems, base = {}, None
    for i in range(nx):
        for j in range(ny):
            d = fetch(kind, s0 + (n0 - s0) * j / ny, w0 + (e0 - w0) * i / nx, s0 + (n0 - s0) * (j + 1) / ny, w0 + (e0 - w0) * (i + 1) / nx, cache)
            base = d.get('osm3s', {}).get('timestamp_osm_base', base)
            for el in d['elements']:
                elems[(el['type'], el['id'])] = el
    json.dump({'timestamp_osm_base': base, 'elements': list(elems.values())}, open(out, 'w', encoding='utf-8'))
    print('done', len(elems), base)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
