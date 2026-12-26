import type { CameraView, Landmark, LandmarkImage, LonLat, SourceRef } from '../types';
import { distanceMetres } from '../geo/distance';

/**
 * The 14 landmarks, with coordinates taken from OpenStreetMap (cross-checked
 * against Wikidata and, for the lighthouse, the Directorate General of
 * Lighthouses and Lightships). Text is limited to what the listed sources
 * support; anything that could not be verified is `null` and shows as
 * "Not verified" in the UI.
 *
 * All sources were checked on ACCESSED. Coordinate order is always lon, lat.
 */
const ACCESSED = '2026-12-10';

const osm = (type: 'node' | 'way' | 'relation', id: number, what: string): SourceRef => ({
  label: `OpenStreetMap ${type} ${id} (${what})`,
  url: `https://www.openstreetmap.org/${type}/${id}`,
  accessed: ACCESSED,
});
const wiki = (title: string): SourceRef => ({
  label: `Wikipedia: ${title.replace(/_/g, ' ')}`,
  url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
  accessed: ACCESSED,
});
const src = (label: string, url: string): SourceRef => ({ label, url, accessed: ACCESSED });

const commons = (
  file: string,
  src: string,
  author: string,
  license: string,
  licenseUrl: string,
  caption: string,
): LandmarkImage => ({
  src,
  page: `https://commons.wikimedia.org/wiki/File:${file}`,
  author,
  license,
  licenseUrl,
  caption,
});

const BY_SA_4 = 'https://creativecommons.org/licenses/by-sa/4.0';
const BY_SA_3 = 'https://creativecommons.org/licenses/by-sa/3.0';

/**
 * Opening framing: from over the Bay of Bengal, looking north-west at the curve of Beach Road, with
 * Kailasagiri and the Eastern Ghats behind the city (close enough that the buildings read as a model).
 */
export const OVERVIEW = {
  target: { lon: 83.322, lat: 17.728 } satisfies LonLat,
  view: { heading: 300, pitch: -30, range: 9000 } satisfies CameraView,
};

type LandmarkInput = Omit<Landmark, 'near'>;

const DATA: LandmarkInput[] = [
  {
    id: 'rk-beach',
    name: 'Ramakrishna Beach',
    shortName: 'RK Beach',
    category: 'beach',
    area: 'Beach Road, central Visakhapatnam',
    location: { lon: 83.31936, lat: 17.71132 },
    locationSource: osm('way', 63133082, 'Ramakrishna Beach, natural=beach; polygon centroid'),
    view: { heading: 285, pitch: -24, range: 1600 },
    tagline: 'The city’s best-known beach, on Beach Road beside the naval museums.',
    best: null,
    experience: 'Beach & promenade',
    history:
      'Ramakrishna Beach, usually called RK Beach, lies on the Bay of Bengal along Beach Road in central Visakhapatnam. It takes its name from the Ramakrishna Mission Ashrama, which stands on the road just behind the beach.',
    culture:
      'Three of the city’s naval heritage sites — the INS Kursura submarine museum, the TU-142 aircraft museum and the Victory at Sea memorial — stand along the same stretch of Beach Road, just north of the sand.',
    facts: [
      'The Ramakrishna Mission Ashrama that gives the beach its name is about 500 m west of the beach, on the inland side of Beach Road.',
      'OpenStreetMap records the beach as a supervised sand beach.',
    ],
    glance: [
      { label: 'Named after', value: 'Ramakrishna Mission' },
      { label: 'Coast', value: 'Bay of Bengal' },
    ],
    image: commons(
      'RK_Beach_Night.jpg',
      '/photos/RK_Beach_Night.webp',
      'Av9',
      'CC BY-SA 4.0',
      BY_SA_4,
      'Ramakrishna Beach at night',
    ),
    sources: [wiki('RK_Beach'), osm('node', 2333123120, 'Ramakrishna Mission Ashrama')],
  },
  {
    id: 'ins-kursura',
    name: 'INS Kursura Submarine Museum',
    shortName: 'INS Kursura',
    category: 'heritage',
    area: 'Beach Road, RK Beach',
    location: { lon: 83.33013, lat: 17.71728 },
    locationSource: osm('way', 170618228, 'INS Kursura Museum'),
    view: { heading: 300, pitch: -26, range: 420 },
    tagline: 'A Kalvari-class submarine, preserved on the beach as a museum.',
    best: null,
    experience: 'Walk-through submarine museum',
    history:
      'INS Kursura (S20) was a Kalvari-class (a variant of the Soviet Foxtrot class) diesel-electric submarine and India’s fourth submarine. She was commissioned at Riga on 18 December 1969, patrolled the Arabian Sea during the Indo-Pakistani War of 1971, and was decommissioned on 27 February 2001 after 31 years of service.',
    culture:
      'After decommissioning she was towed onto RK Beach and converted into a museum, opened to the public on 24 August 2002. It is described as the first submarine museum in South Asia, and retired naval personnel serve as guides.',
    facts: [
      'The hull is 91.3 m long overall with a beam of 7.5 m.',
      'In service she covered about 73,500 nautical miles.',
      'Although decommissioned, she still receives the Navy’s “Dressing Ship” honour, normally given only to active ships.',
    ],
    glance: [
      { label: 'Commissioned', value: '18 Dec 1969' },
      { label: 'Museum opened', value: '24 Aug 2002' },
    ],
    image: commons(
      'INS_Kursura_Submarine_Museum.jpg',
      '/photos/INS_Kursura_Submarine_Museum.webp',
      'Raja Ramakrishna Chinna Swamy Naidu',
      'CC BY-SA 4.0',
      BY_SA_4,
      'INS Kursura submarine museum on Beach Road',
    ),
    sources: [
      wiki('INS_Kursura_(S20)'),
      src('Visakhapatnam District (Govt. of AP): Museums', 'https://visakhapatnam.ap.gov.in/museums/'),
    ],
  },
  {
    id: 'tu-142',
    name: 'TU-142 Aircraft Museum',
    shortName: 'TU-142',
    category: 'heritage',
    area: 'Beach Road, opposite INS Kursura',
    location: { lon: 83.32993, lat: 17.71817 },
    locationSource: osm('way', 635586146, 'TU 142 Aircraft Museum'),
    view: { heading: 255, pitch: -28, range: 450 },
    tagline: 'A retired Indian Navy maritime patrol aircraft, preserved on Beach Road.',
    best: null,
    experience: 'Aircraft museum',
    history:
      'The museum preserves a Tupolev Tu-142MK-E long-range maritime patrol aircraft that served the Indian Navy for almost three decades. It was retired on 29 March 2017 at INS Rajali, Arakkonam, and the Government of Andhra Pradesh chose to preserve it in Visakhapatnam, with the project funded through the Andhra Pradesh Tourism Development Corporation.',
    culture:
      'President Ram Nath Kovind inaugurated the museum in December 2017. It stands across Beach Road from the INS Kursura submarine museum, and an exhibition hall displays equipment such as sonobuoys, a propeller, an engine, a survival kit, an anti-submarine missile and a data recorder.',
    facts: [
      'The district administration lists a VR flight-simulator platform among the exhibits.',
      'The aircraft is a Tu-142MK-E, the Indian Navy’s export variant of the Tu-142.',
    ],
    glance: [
      { label: 'Retired', value: '29 Mar 2017' },
      { label: 'Inaugurated', value: 'Dec 2017' },
    ],
    image: commons(
      'TU-142_Aircraft_Model.jpg',
      '/photos/TU-142_Aircraft_Model.webp',
      'Hemant_sahu_Raj',
      'CC BY-SA 3.0',
      BY_SA_3,
      'The Tu-142 at the aircraft museum, Visakhapatnam',
    ),
    sources: [
      wiki('TU_142_Aircraft_Museum'),
      src('Visakhapatnam District (Govt. of AP): Aircraft Museum', 'https://visakhapatnam.ap.gov.in/?p=24244'),
      src(
        'Business Standard (PTI), Dec 2017: President inaugurates naval maritime aircraft museum',
        'https://www.business-standard.com/article/pti-stories/president-inaugurates-naval-maritime-aircraft-museum-117120701011_1.html',
      ),
    ],
  },
  {
    id: 'victory-at-sea',
    name: 'Victory at Sea Memorial',
    shortName: 'Victory at Sea',
    category: 'heritage',
    area: 'Beach Road, north of RK Beach',
    location: { lon: 83.3321, lat: 17.71864 },
    locationSource: osm('way', 224491094, 'Victory at Sea 1971 war memorial'),
    view: { heading: 290, pitch: -30, range: 380 },
    tagline: 'A Beach Road memorial to the naval war of 1971.',
    best: null,
    experience: 'War memorial',
    history:
      'The memorial was built in 1996 and is dedicated to the sailors of the Indian Navy and the Eastern Naval Command who served in the Indo-Pakistani War of 1971.',
    culture:
      'During that war the Pakistani submarine PNS Ghazi sank off the coast of Visakhapatnam — the naval engagement most closely associated with the city, and the reason the memorial stands on its seafront.',
    facts: ['OpenStreetMap maps the memorial as “Victory at Sea 1971” on the seaward side of Beach Road.'],
    glance: [
      { label: 'Built', value: '1996' },
      { label: 'Commemorates', value: '1971 war' },
    ],
    image: commons(
      'War_Memorial,_Vizag.jpg',
      '/photos/War_Memorial__Vizag.webp',
      'Indian Navy',
      'GODL-India',
      'https://data.gov.in/sites/default/files/Gazette_Notification_OGDL.pdf',
      'Victory at Sea war memorial, Visakhapatnam',
    ),
    sources: [wiki('Victory_at_Sea_Memorial')],
  },
  {
    id: 'kailasagiri',
    name: 'Kailasagiri',
    shortName: 'Kailasagiri',
    category: 'nature',
    area: 'Hilltop park above Beach Road',
    location: { lon: 83.34177, lat: 17.74926 },
    locationSource: osm('way', 63130714, 'Kailasagiri park'),
    view: { heading: 300, pitch: -24, range: 2300 },
    tagline: 'A hilltop park overlooking the city and the bay.',
    best: null,
    experience: 'Viewpoints & ropeway',
    history:
      'Kailasagiri is a hilltop park developed by the Visakhapatnam Metropolitan Region Development Authority (VMRDA). The hill rises to about 173 m and the park covers about 380 acres (150 ha) planted with native trees. In 2003 the Government of Andhra Pradesh named it the state’s “Best Tourist Spot”.',
    culture:
      'A white Shiva–Parvati statue, given as 40 ft tall by the national tourism portal, faces the sea. A 350 m ropeway, the first of its kind in Andhra Pradesh, climbs the hill, and a 55 m glass skybridge looks out over the coast.',
    facts: [
      'VMRDA has declared the hill a plastic-free zone.',
      'Tenneti Park lies at the foot of the hill, on Beach Road.',
    ],
    glance: [
      { label: 'Hill height', value: '≈ 173 m' },
      { label: 'Park area', value: '≈ 380 acres' },
    ],
    image: commons(
      'Kailasagiri.jpg',
      '/photos/Kailasagiri.webp',
      'kmdangi',
      'CC BY-SA 3.0',
      BY_SA_3,
      'Kailasagiri hill, Visakhapatnam',
    ),
    sources: [
      wiki('Kailasagiri'),
      src('Incredible India (Ministry of Tourism): Kailasagiri', 'https://www.incredibleindia.gov.in/en/andhra-pradesh/visakhapatnam/kailasagiri'),
    ],
  },
  {
    id: 'tenneti-park',
    name: 'Tenneti Park',
    shortName: 'Tenneti Park',
    category: 'nature',
    area: 'Beach Road, below Kailasagiri',
    location: { lon: 83.34981, lat: 17.74769 },
    locationSource: osm('way', 1058239064, 'Tenneti Park'),
    view: { heading: 280, pitch: -26, range: 1100 },
    tagline: 'A seafront park at the foot of Kailasagiri.',
    best: null,
    experience: 'Coastal park',
    history:
      'Tenneti Park is a coastal park on Beach Road overlooking the Bay of Bengal, named after the freedom fighter and social reformer Tenneti Viswanadham. After Cyclone Hudhud, an alumni group of GITAM University funded its refurbishment.',
    culture:
      'On 13 October 2020, during a depression in the Bay of Bengal, the Bangladeshi cargo ship MV Maa lost her anchor and ran aground on the beach below the park. The stranded hull has since become an attraction in its own right, and plans to convert it into a floating restaurant have been announced.',
    facts: [
      'MV Maa is about 80 m long.',
      'No injuries or pollution were reported from the 2020 grounding.',
    ],
    glance: [
      { label: 'Named after', value: 'Tenneti Viswanadham' },
      { label: 'MV Maa aground', value: '13 Oct 2020' },
    ],
    image: commons(
      'Tenneti_park_as_seen_from_Kailasagiri_(May_2019).jpg',
      '/photos/Tenneti_park_as_seen_from_Kailasagiri__May_2019_.webp',
      'IM3847',
      'CC BY-SA 4.0',
      BY_SA_4,
      'Tenneti Park seen from Kailasagiri (May 2019)',
    ),
    sources: [
      wiki('Tenneti_Park'),
      src('The Daily Star, Oct 2020: Bangladeshi vessel runs aground amid storm in India', 'https://www.thedailystar.net/node/1977717'),
      src(
        'The Maritime Executive: Grounded freighter in Vizag may be turned into a restaurant',
        'https://maritime-executive.com/article/grounded-freighter-in-vizag-may-be-turned-into-a-restaurant',
      ),
    ],
  },
  {
    id: 'rushikonda',
    name: 'Rushikonda Beach',
    shortName: 'Rushikonda',
    category: 'beach',
    area: 'Rushikonda, north of the city centre',
    location: { lon: 83.38548, lat: 17.781 },
    locationSource: osm('way', 562030077, 'Rushikonda Beach, natural=beach'),
    view: { heading: 275, pitch: -24, range: 1800 },
    tagline: 'A Blue Flag certified beach on the northern coast.',
    best: null,
    experience: 'Beach & water sports',
    history:
      'Rushikonda Beach lies on the Bay of Bengal north of the city centre and is maintained by the Andhra Pradesh Tourism Development Corporation (APTDC). In October 2020 it was one of the first eight beaches in India awarded the international Blue Flag eco-label by the Foundation for Environmental Education, and the first in Andhra Pradesh.',
    culture:
      'The Blue Flag is awarded against 33 criteria covering water quality, safety, environmental management and education. The eight Indian beaches certified in 2020, Rushikonda among them, were recertified in 2021.',
    facts: ['The hills inland of the beach include the APIIC IT/ITES Special Economic Zone at Madhurawada.'],
    glance: [
      { label: 'Blue Flag', value: 'Oct 2020' },
      { label: 'Maintained by', value: 'APTDC' },
    ],
    image: commons(
      'Rushikonda_beach_view_001.jpg',
      '/photos/Rushikonda_beach_view_001.webp',
      'Amit Chattopadhyay',
      'CC BY 2.0',
      'https://creativecommons.org/licenses/by/2.0',
      'Rushikonda beach, Visakhapatnam',
    ),
    sources: [
      wiki('Rushikonda_Beach'),
      src('PIB (MoEFCC), Oct 2020: Blue Flag certification for eight Indian beaches', 'https://pib.gov.in/PressReleasePage.aspx?PRID=1663535'),
      src('PIB (MoEFCC), Sep 2021: Blue Flag recertification', 'https://pib.gov.in/PressReleasePage.aspx?PRID=1756806'),
    ],
  },
  {
    id: 'it-sez',
    name: 'Rushikonda IT SEZ',
    shortName: 'IT SEZ',
    category: 'modern',
    area: 'Hill No. 3, Madhurawada',
    location: { lon: 83.3881, lat: 17.81121 },
    locationSource: osm('node', 13586469143, 'IT SEZ, place=quarter'),
    locationNote: 'The pin marks the “IT SEZ” locality as mapped in OpenStreetMap, beside Hill Number 3.',
    view: { heading: 265, pitch: -28, range: 2200 },
    tagline: 'An IT/ITES special economic zone on the hills above Rushikonda.',
    best: null,
    experience: 'IT & business district',
    history:
      'The Andhra Pradesh Industrial Infrastructure Corporation (APIIC) developed a sector-specific IT/ITES Special Economic Zone on Hill No. 3 in Madhurawada village, notified by the Government of India under the SEZ Act, 2005. Its notified area has changed several times through additions and partial de-notifications, most recently by notification S.O. 6117(E) of 29 December 2025.',
    culture:
      'The zone is part of the IT corridor that has grown up on the hills between Rushikonda and Madhurawada along the road to Bheemunipatnam.',
    facts: ['OpenStreetMap maps an Infosys office within the zone (survey date 2024).'],
    glance: [
      { label: 'Developer', value: 'APIIC' },
      { label: 'Sector', value: 'IT / ITES SEZ' },
    ],
    image: null,
    sources: [
      src('SEZ India (Ministry of Commerce): Visakhapatnam zone notifications', 'https://sezindia.gov.in/notifications-for-establishments/61'),
      osm('node', 11896343482, 'Infosys, office=it'),
    ],
  },
  {
    id: 'dolphins-nose',
    name: 'Dolphin’s Nose Lighthouse',
    shortName: 'Dolphin’s Nose',
    category: 'nature',
    area: 'Headland south of the city, above the port entrance',
    location: { lon: 83.29273, lat: 17.67646 },
    locationSource: osm('node', 1054461946, 'Dolphin’s Nose Lighthouse, man_made=lighthouse'),
    view: { heading: 315, pitch: -22, range: 2400 },
    tagline: 'A rocky headland that shelters the harbour entrance.',
    best: null,
    experience: 'Headland & lighthouse',
    history:
      'Dolphin’s Nose is a rocky headland between Yarada and the port, named for its resemblance to a dolphin’s snout. The hill lies beside the harbour entrance channel and shields the harbour from cyclones striking the east coast. In 1804 British and French ships fought the Battle of Vizagapatam close to the hill.',
    culture:
      'The lighthouse on its crest guides ships into Visakhapatnam Port. Before independence the British Army used the hill as a military camp.',
    facts: [
      'The Directorate General of Lighthouses and Lightships lists the light at 17°40.5′N, 83°17.7′E.',
      'OpenStreetMap seamark data gives the light a height of 173 m and a nominal range of 32 nautical miles (≈ 59 km); Wikipedia gives 64 km. The sources differ.',
      'The light flashes white once every 10 seconds (OpenStreetMap seamark data).',
    ],
    glance: [
      { label: 'Light height', value: '173 m' },
      { label: 'Light range', value: '≈ 59–64 km' },
    ],
    image: commons(
      'Dolphins_nose_hill_at_Vizag.jpg',
      '/photos/Dolphins_nose_hill_at_Vizag.webp',
      'RameshSharma',
      'CC BY 2.0',
      'https://creativecommons.org/licenses/by/2.0',
      'Dolphin’s Nose hill, Visakhapatnam',
    ),
    sources: [
      wiki("Dolphin's_Nose"),
      src(
        'Directorate General of Lighthouses and Lightships: Dolphin Nose Lighthouse',
        'https://dgll.nic.in/DGLL-light-house-location/about-vishakhapatnam/dolphin-nose-lighthouse',
      ),
      wiki('Visakhapatnam_Port'),
    ],
  },
  {
    id: 'yarada-beach',
    name: 'Yarada Beach',
    shortName: 'Yarada',
    category: 'beach',
    area: 'Yarada village, beyond Dolphin’s Nose',
    location: { lon: 83.26615, lat: 17.6542 },
    locationSource: osm('way', 1528782011, 'Yarada beach, natural=beach; polygon centroid'),
    view: { heading: 330, pitch: -24, range: 1900 },
    tagline: 'A beach in Yarada village, on the far side of Dolphin’s Nose.',
    best: null,
    experience: 'Beach',
    history:
      'Yarada Beach lies on the Bay of Bengal at Yarada, a village about 15 km from Visakhapatnam, near Dolphin’s Nose and Gangavaram Port.',
    culture:
      'A study of the beach’s sediments from May 2009 to May 2010 found that Pigeon Hill strongly influences how sand is deposited on, and eroded from, the beach.',
    facts: ['The road to the beach, Yarada Beach Road, climbs over the Dolphin’s Nose hills from the port side.'],
    glance: [
      { label: 'Village', value: 'Yarada' },
      { label: 'From the city', value: '≈ 15 km' },
    ],
    image: commons(
      'Aerial_photograph_of_Yarada_beach,_Visakhapatnam.jpg',
      '/photos/Aerial_photograph_of_Yarada_beach__Visakhapatnam.webp',
      'Lokesh Manikanta',
      'CC BY-SA 4.0',
      BY_SA_4,
      'Aerial photograph of Yarada beach',
    ),
    sources: [wiki('Yarada_Beach'), osm('way', 90829914, 'Yarada Beach Road')],
  },
  {
    id: 'vizag-port',
    name: 'Visakhapatnam Port',
    shortName: 'Vizag Port',
    category: 'modern',
    area: 'Inner harbour, west of Dolphin’s Nose',
    location: { lon: 83.28497, lat: 17.70136 },
    locationSource: osm('relation', 14721813, 'industrial=port area'),
    locationNote: 'The pin stands on the quay east of the inner harbour’s channel, inside the port area mapped in OpenStreetMap; the port spans the inner and outer harbours. OSM names no port office, so the pin marks no single building.',
    view: { heading: 300, pitch: -30, range: 4200 },
    tagline: 'One of India’s twelve major ports, and the only one in Andhra Pradesh.',
    best: null,
    experience: 'Working harbour',
    history:
      'The Inner Harbour was built by the Bengal Nagpur Railway between 1927 and 1933 to export manganese ore from the Central Provinces. The port opened to ocean traffic on 7 October 1933 with the arrival of the S.S. Jaladurga and was formally inaugurated by Lord Willingdon on 19 December 1933. It became a major port in 1964 and is now run by the Visakhapatnam Port Authority.',
    culture:
      'The inner harbour is shared by the port, Hindustan Shipyard and the Indian Navy’s Eastern Naval Command, whose headquarters is beside the port. The Dolphin’s Nose hill protects the entrance channel.',
    facts: [
      'The port has an inner harbour, an outer harbour protected by about 3 km of breakwaters, and a fishing harbour.',
      'Its main cargoes include iron ore, manganese ore, steel products, coal and crude oil.',
      'The port was built where the coastal river Narava Gedda met the sea in a creek.',
    ],
    glance: [
      { label: 'Opened', value: '7 Oct 1933' },
      { label: 'Major port since', value: '1964' },
    ],
    image: commons(
      'Vizag_Seaport_aerial_view.jpg',
      '/photos/Vizag_Seaport_aerial_view.webp',
      'Sureshiras at English Wikipedia',
      'CC BY-SA 3.0',
      BY_SA_3,
      'Visakhapatnam seaport, aerial view',
    ),
    sources: [wiki('Visakhapatnam_Port'), src('Wikidata Q7935583 (Visakhapatnam Port)', 'https://www.wikidata.org/wiki/Q7935583')],
  },
  {
    id: 'simhachalam',
    name: 'Simhachalam Temple',
    shortName: 'Simhachalam',
    category: 'temple',
    area: 'Simhachalam Hill Range, north-west of the city',
    location: { lon: 83.25052, lat: 17.76633 },
    locationSource: osm('way', 397989468, 'Sri Varaha Lakshmi Narasimha temple'),
    view: { heading: 250, pitch: -26, range: 1500 },
    tagline: 'A Kalinga-style hill temple to Varaha Lakshmi Narasimha.',
    best: null,
    experience: 'Temple & pilgrimage',
    history:
      'The Sri Varaha Lakshmi Narasimha temple stands on the Simhachalam Hill Range, about 300 m above sea level. The present temple was built in the Kalinga style by the Eastern Ganga king Narasingha Deva I in the 13th century and consecrated by his son Bhanudeva I in 1268 CE.',
    culture:
      'The deity, Vishnu as Varaha Narasimha, is covered in sandalwood paste throughout the year. Only on Akshaya Tritiya, during the Chandanotsavam festival, is the paste removed for the nija rupa darshan — the “true form” — which draws more than a lakh of devotees.',
    facts: [
      'Under the covering of sandalwood paste, the idol resembles a linga.',
      'By temple tradition the hereditary trustee receives the first darshan at Chandanotsavam.',
    ],
    glance: [
      { label: 'Deity', value: 'Varaha Narasimha' },
      { label: 'Festival', value: 'Chandanotsavam' },
    ],
    image: commons(
      'Simhachalam_temple_from_a_hilltop.jpg',
      '/photos/Simhachalam_temple_from_a_hilltop.webp',
      'eclicks_by_bunny',
      'CC BY-SA 4.0',
      BY_SA_4,
      'Simhachalam temple from a hilltop',
    ),
    sources: [
      wiki('Varaha_Lakshmi_Narasimha_temple,_Simhachalam'),
      src(
        'The Hans India: Simhachalam gears up for “Nijaroopa” darshan',
        'https://www.thehansindia.com/andhra-pradesh/visakhapatnam-simhachalam-gears-up-for-nijaroopa-darshan-794101',
      ),
    ],
  },
  {
    id: 'thotlakonda',
    name: 'Thotlakonda Buddhist Complex',
    shortName: 'Thotlakonda',
    category: 'heritage',
    area: 'Hill near Bheemunipatnam, on the coast',
    location: { lon: 83.40927, lat: 17.82852 },
    locationSource: osm('way', 1088318134, 'Thotlakonda Buddhist Complex, historic=ruins; outline centre'),
    locationNote:
      'The pin marks the centre of the site outline mapped in OpenStreetMap. OpenStreetMap maps none of the structures inside it, so the model’s layout is invented (see below).',
    view: { heading: 200, pitch: -30, range: 650 },
    tagline: 'A Buddhist monastery of 2,000 years ago on a hill above the sea.',
    best: null,
    experience: 'Ruins & sea views',
    history:
      'Thotlakonda’s peak activity was between the 2nd century BCE and the 2nd century CE, and it had declined by the end of the 3rd century; Nikaya Buddhism appears to have been practised here. The site came to light during an aerial survey by the Indian Navy for a naval base, and the Andhra Pradesh State Archaeology Department excavated it from 1988 to 1993.',
    culture:
      'Excavations found terracotta tiles, stucco pieces, sculptured panels, miniature stone stupas, Buddha footprints, Satavahana lead and Roman silver coins and twelve inscriptions. Rock-cut cisterns are hewn into the bedrock, and a tank south of the complex supplied water. The stupa, partly damaged by the 2019 monsoon, was restored by 2021.',
    facts: [
      'The hill is about 128 m above sea level and overlooks the ocean.',
      'It lies about 15 km from Visakhapatnam, near Bheemunipatnam.',
      'In the 3D model only the site outline is mapped: the main stupa, three small stupas, the chaitya hall and the monastery cells are stylised, and where they stand inside the outline is invented.',
    ],
    glance: [
      { label: 'Active', value: '2nd c. BCE – 2nd c. CE' },
      { label: 'Excavated', value: '1988–1993' },
    ],
    image: commons(
      '001_Maha_Stupa_and_Three_Stupas.jpg',
      '/photos/001_Maha_Stupa_and_Three_Stupas.webp',
      'Anandajoti Bhikkhu',
      'CC BY-SA 4.0',
      BY_SA_4,
      'The Maha Stupa and three smaller stupas at Thotlakonda',
    ),
    sources: [
      { ...wiki('Thotlakonda'), accessed: '2026-12-18' },
      { ...osm('way', 1088318134, 'Thotlakonda Buddhist Complex'), accessed: '2026-12-18' },
      { label: 'Wikimedia Commons: Category Thotlakonda', url: 'https://commons.wikimedia.org/wiki/Category:Thotlakonda', accessed: '2026-12-18' },
    ],
  },
  {
    id: 'kambalakonda',
    name: 'Kambalakonda Wildlife Sanctuary',
    shortName: 'Kambalakonda',
    category: 'nature',
    area: 'Eastern Ghats, north of the city',
    location: { lon: 83.33793, lat: 17.77537 },
    locationSource: osm('way', 1583758813, 'Kambalakonda Eco Park'),
    locationNote:
      'The pin marks the Kambalakonda Eco Park on the sanctuary’s southern edge, where visitors enter. The sanctuary boundary itself (OpenStreetMap relation 9332867) is drawn as an outline.',
    view: { heading: 315, pitch: -30, range: 9000 },
    tagline: 'Dry evergreen forest and scrub in the hills behind the city.',
    best: null,
    experience: 'Forest & nature trails',
    history:
      'The sanctuary protects about 70.70 km² of dry evergreen forest mixed with scrub and meadows on the hills north of Visakhapatnam. The land was formerly under the Maharaja of Vizianagaram, and the sanctuary is named after the nearby hillock of Kambalakonda.',
    culture:
      'It is managed by the Andhra Pradesh Forest Department, and the Indian leopard is its indicator species. Sources disagree on when it became a sanctuary: a paper in the Indian Forester says the reserved forest was upgraded to a sanctuary in 2002.',
    facts: [
      'The terrain is hilly with steep slopes.',
      'The Kambalakonda peak itself rises to 351 m (OpenStreetMap).',
    ],
    glance: [
      { label: 'Area', value: '70.70 km²' },
      { label: 'Indicator species', value: 'Indian leopard' },
    ],
    image: commons(
      'Kambalakonda_wildlife_sanctuary_Landscape.jpg',
      '/photos/Kambalakonda_wildlife_sanctuary_Landscape.webp',
      'Srichakra Pranav',
      'CC BY-SA 4.0',
      BY_SA_4,
      'Kambalakonda Wildlife Sanctuary after sunrise',
    ),
    sources: [
      wiki('Kambalakonda_Wildlife_Sanctuary'),
      osm('relation', 9332867, 'Kambalakonda WLS boundary'),
      src('Indian Forester: Plant Wealth of Kambalakonda Wildlife Sanctuary', 'https://indianforester.co.in/index.php/indianforester/article/view/4537'),
    ],
  },
];

/** Landmarks within this distance (metres) of each other are listed as "nearby". */
const NEAR_RADIUS_M = 6000;

/** "Nearby attractions" are computed from the real coordinates, so they are always geographically correct. */
export const LANDMARKS: Landmark[] = DATA.map((l) => ({
  ...l,
  near: DATA.filter((o) => o.id !== l.id)
    .map((o) => ({ id: o.id, d: distanceMetres(l.location, o.location) }))
    .filter((o) => o.d <= NEAR_RADIUS_M)
    .sort((a, b) => a.d - b.d)
    .slice(0, 4)
    .map((o) => o.id),
}));

export const getLandmark = (id: string | null): Landmark | undefined =>
  id ? LANDMARKS.find((l) => l.id === id) : undefined;

export const landmarkIndex = (id: string): number => LANDMARKS.findIndex((l) => l.id === id);
