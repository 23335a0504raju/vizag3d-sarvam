"""Builds the place index the search box suggests from as you type (public/data/places/vizag-places.json).

Usage: python -I build_places.py <osm/places.json> <out.json>

Input: `fetch_osm.py places` (named settlements, colleges, hospitals, stations, temples, malls, parks...
inside the geocoder's box, 83.0-83.6 E, 17.5-18.0 N). Licence of the output: (c) OpenStreetMap contributors, ODbL 1.0.

What it does, all from the extract (nothing invented):
- one entry per named feature, at the node, or the centre of the way / relation;
- the name is OSM's `name` (first value when it holds several separated by ';'); a name with mostly non-Latin
  letters falls back to `name:en`, and is dropped when there is none;
- `short_name` / `alt_name` / `name:en` ride along as search aliases (the app also matches the initials of a long
  name: NSRIT for "Nadimpalli Satyanarayana Raju Institute of Technology");
- the same name and kind within 250 m is one entry (a mapped way and its label node);
- the nearest mapped village, town or suburb (place=*) is stored with each non-settlement entry, as context for the
  result list ("near Sontyam"); it is a straight-line nearest, not an administrative boundary.
"""
import json
import math
import re
import sys

# (kind label, rank: lower sorts first when matches are equal)
KINDS = {
    'city': ('City', 0), 'town': ('Town', 0), 'suburb': ('Suburb', 1), 'quarter': ('Neighbourhood', 1),
    'neighbourhood': ('Neighbourhood', 1), 'village': ('Village', 1), 'locality': ('Locality', 2), 'hamlet': ('Hamlet', 3),
    'island': ('Island', 3), 'isolated_dwelling': ('Locality', 4),
    'university': ('University', 2), 'college': ('College', 2), 'hospital': ('Hospital', 2), 'school': ('School', 4),
    'bus_station': ('Bus station', 2), 'railway': ('Railway station', 2), 'aerodrome': ('Airport', 2), 'terminal': ('Terminal', 3),
    'marketplace': ('Market', 3), 'cinema': ('Cinema', 3), 'theatre': ('Theatre', 3), 'mall': ('Mall', 3),
    'temple': ('Place of worship', 3), 'worship': ('Place of worship', 4),
    'police': ('Police station', 4), 'fire_station': ('Fire station', 4), 'courthouse': ('Court', 4), 'townhall': ('Town hall', 4),
    'library': ('Library', 4), 'ferry_terminal': ('Ferry terminal', 3), 'planetarium': ('Planetarium', 3),
    'attraction': ('Attraction', 2), 'museum': ('Museum', 2), 'viewpoint': ('Viewpoint', 3), 'zoo': ('Zoo', 2),
    'gallery': ('Gallery', 4), 'theme_park': ('Theme park', 2), 'aquarium': ('Aquarium', 3), 'resort': ('Resort', 4), 'hotel': ('Hotel', 5),
    'park': ('Park', 3), 'stadium': ('Stadium', 3), 'sports_centre': ('Sports centre', 4), 'golf_course': ('Golf course', 3),
    'garden': ('Garden', 4), 'nature_reserve': ('Nature reserve', 3), 'water_park': ('Water park', 3), 'marina': ('Marina', 4),
    'beach': ('Beach', 2), 'peak': ('Hill', 3), 'hill': ('Hill', 3), 'bay': ('Bay', 3), 'cape': ('Cape', 3),
    'monument': ('Monument', 3), 'memorial': ('Memorial', 4), 'fort': ('Fort', 3), 'archaeological_site': ('Historic site', 3),
    'lighthouse': ('Lighthouse', 3), 'pier': ('Pier', 4),
    # Everyday places (2026-12-26): ranked after the places above, so a hospital or a college still comes first.
    'restaurant': ('Restaurant', 5), 'cafe': ('Cafe', 5), 'fast_food': ('Fast food', 6), 'food_court': ('Food court', 5),
    'ice_cream': ('Ice cream', 6), 'bakery': ('Bakery', 6), 'sweets': ('Sweet shop', 6),
    'bank': ('Bank', 5), 'atm': ('ATM', 6), 'bureau_de_change': ('Money exchange', 6), 'fuel': ('Petrol pump', 5),
    'pharmacy': ('Pharmacy', 5), 'clinic': ('Clinic', 5), 'doctors': ('Clinic', 5), 'dentist': ('Dentist', 6),
    'post_office': ('Post office', 5), 'supermarket': ('Supermarket', 5), 'department_store': ('Department store', 5),
    'convenience': ('Shop', 6), 'general': ('Shop', 6), 'variety_store': ('Shop', 6), 'hardware': ('Shop', 6),
    'clothes': ('Clothes shop', 6), 'shoes': ('Shoe shop', 6), 'jewelry': ('Jewellery', 6),
    'electronics': ('Electronics', 6), 'mobile_phone': ('Mobile shop', 6), 'computer': ('Electronics', 6),
    'books': ('Book shop', 6), 'optician': ('Optician', 6), 'furniture': ('Furniture', 6), 'beauty': ('Beauty salon', 6),
    'car': ('Car showroom', 6), 'motorcycle': ('Bike showroom', 6), 'guest_house': ('Guest house', 6), 'hostel': ('Hostel', 6),
}
# Shop values that mean the same as an amenity of that name.
SHOP_AS = {'chemist': 'pharmacy', 'confectionery': 'sweets'}
SETTLEMENTS = {'city', 'town', 'suburb', 'quarter', 'neighbourhood', 'village', 'locality', 'hamlet'}


def kind_of(t):
    if 'place' in t and t['place'] in KINDS:
        return t['place']
    a = t.get('amenity')
    if a == 'place_of_worship':
        return 'temple' if t.get('religion') in ('hindu', 'buddhist', 'jain', 'sikh') else 'worship'
    if a in KINDS:
        return a
    if t.get('tourism') in KINDS:
        return t['tourism']
    if t.get('leisure') in KINDS:
        return t['leisure']
    if t.get('railway') in ('station', 'halt'):
        return 'railway'
    if t.get('aeroway') in ('aerodrome', 'terminal'):
        return t['aeroway']
    shop = t.get('shop')
    if shop == 'mall':
        return 'mall'
    if shop:
        shop = SHOP_AS.get(shop, shop)
        if shop in KINDS:
            return shop
    if t.get('natural') in KINDS:
        return t['natural']
    if t.get('historic') in KINDS:
        return t['historic']
    if t.get('man_made') in KINDS:
        return t['man_made']
    return None


def latin(s):
    letters = [c for c in s if c.isalpha()]
    return bool(letters) and sum(c < 'ɐ' for c in letters) / len(letters) >= 0.7


def first(s):
    return s.split(';')[0].strip()


def clean_name(t):
    n = first(t.get('name', ''))
    if n and latin(n):
        return n
    e = first(t.get('name:en', ''))
    return e if e and latin(e) else None


def aliases(t, name):
    out = []
    for k in ('name:en', 'short_name', 'alt_name', 'official_name', 'old_name'):
        for v in t.get(k, '').split(';'):
            v = v.strip()
            if v and latin(v) and v.lower() != name.lower() and v not in out:
                out.append(v)
    return out[:3]


def metres(a, b):
    dy = (a[1] - b[1]) * 111_000
    dx = (a[0] - b[0]) * 111_000 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, dy)


def main(src, out):
    d = json.load(open(src, encoding='utf-8'))
    items = []
    for e in d['elements']:
        t = e.get('tags', {})
        k = kind_of(t)
        if not k:
            continue
        name = clean_name(t)
        if not name or len(name) < 3:
            continue
        c = e.get('center') or e
        if 'lon' not in c:
            continue
        items.append({'name': name, 'lon': c['lon'], 'lat': c['lat'], 'kind': k, 'alias': aliases(t, name),
                      'osm': f"{e['type'][0]}{e['id']}", 'rank': KINDS[k][1]})
    # One entry per name and kind within 250 m; keep the node (a settlement label) over a way's centre.
    items.sort(key=lambda i: (i['rank'], i['osm'][0] != 'n'))
    kept, seen = [], {}
    for i in items:
        key = (i['name'].lower(), KINDS[i['kind']][0])
        if any(metres((i['lon'], i['lat']), (j['lon'], j['lat'])) < 250 for j in seen.get(key, [])):
            continue
        seen.setdefault(key, []).append(i)
        kept.append(i)
    settlements = [i for i in kept if i['kind'] in SETTLEMENTS]
    kinds, kind_ix, rows = [], {}, []
    for i in sorted(kept, key=lambda i: (i['name'].lower(), i['rank'])):
        label = KINDS[i['kind']][0]
        if label not in kind_ix:
            kind_ix[label] = len(kinds)
            kinds.append(label)
        near = ''
        if i['kind'] not in SETTLEMENTS and settlements:
            best = min(settlements, key=lambda s: metres((i['lon'], i['lat']), (s['lon'], s['lat'])))
            if best['name'].lower() != i['name'].lower() and metres((i['lon'], i['lat']), (best['lon'], best['lat'])) < 12_000:
                near = best['name']
        rows.append([i['name'], round(i['lon'], 5), round(i['lat'], 5), kind_ix[label], i['rank'], near, i['osm'], i['alias']])
    json.dump({'source': 'OpenStreetMap (ODbL), extract ' + str(d.get('timestamp_osm_base', '')), 'kinds': kinds,
               'fields': ['name', 'lon', 'lat', 'kind', 'rank', 'near', 'osm', 'alias'], 'places': rows},
              open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    by = {}
    for i in kept:
        by[KINDS[i['kind']][0]] = by.get(KINDS[i['kind']][0], 0) + 1
    print(len(items), 'named features;', len(kept), 'places after merging;', dict(sorted(by.items(), key=lambda x: -x[1])))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
