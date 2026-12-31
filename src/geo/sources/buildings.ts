import { Cartesian3, Cartesian4, Cesium3DTileset, Cesium3DTileStyle, createOsmBuildingsAsync, Credit, CustomShader, CustomShaderMode, TextureUniform, UniformType } from 'cesium';
import { APARTMENT_HIDDEN } from '../apartmentModel';
import { HEIGHT_DATA_COLORS, type BuildingSourceId } from '../config';
import { plasterNormals, TURN_NORMAL } from '../realMaterials';

/**
 * 3D building sources. Both are 3D Tiles, so the engine treats them the same.
 *
 * - vizag-open: built by scripts/data/ from OpenStreetMap footprints, plus
 *   Microsoft Global ML Building Footprints where OSM has none, and Google Open
 *   Buildings v3 where neither has (mostly north of 17.83 N), with heights
 *   from OSM tags or Google Open Buildings 2.5D Temporal (2023). Served with
 *   the site, no key. Each building carries height, heightSource, footprint,
 *   osmId and name.
 * - cesium-osm: Cesium OSM Buildings via Cesium ion (token required).
 */

/** Footprints the apartment models (apartmentModel.ts) stand in for. */
const NOT_MODELLED = `\${replaced} !== 1 && ${APARTMENT_HIDDEN.map((id) => `\${osmId} !== '${id}'`).join(' && ')}`;

const PAPER = "color('#e8ecf0', 1.0)";

/** Low-rise and high-rise colour of each building use. */
const USE_COLORS = {
  residential: ['#e4e9ef', '#f5f7fa'],
  commercial: ['#d8e3ef', '#edf2f8'],
  industrial: ['#d2d7dd', '#e5e8ec'],
  civic: ['#ebe3c9', '#f5f0e2'],
  religious: ['#efcdb9', '#f6e3d8'],
  generic: ['#e6eaee', '#f6f8fa'],
} as const;

const STYLES: Record<Exclude<BuildingSourceId, 'none'>, { plain: Cesium3DTileStyle; data: Cesium3DTileStyle }> = {
  'vizag-open': {
    // Model view: soft colours by use (from scripts/data/classify_buildings.py), lightened with height
    // so tall blocks read clearly. Tiles built without `use` fall back to warm white.
    plain: new Cesium3DTileStyle({
      // Footprints a landmark model stands in for (build_landmarks.py) are hidden; older tiles have no flag.
      show: NOT_MODELLED,
      color: {
        conditions: [
          ...(Object.entries(USE_COLORS) as [string, [string, string]][]).map(
            ([use, [low, high]]) => [`\${use} === '${use}'`, `mix(color('${low}'), color('${high}'), clamp(\${height} / 45.0, 0.0, 1.0))`] as [string, string],
          ),
          ['true', "color('#f6f8fa')"],
        ],
      },
    }),
    data: new Cesium3DTileStyle({
      show: NOT_MODELLED,
      color: {
        conditions: [
          ["${heightSource} === 'osm-height'", `color('${HEIGHT_DATA_COLORS.height}')`],
          ["${heightSource} === 'osm-levels'", `color('${HEIGHT_DATA_COLORS.levels}')`],
          ["${heightSource} === 'google-2.5d'", `color('${HEIGHT_DATA_COLORS.google}')`],
          ['true', `color('${HEIGHT_DATA_COLORS.estimated}')`],
        ],
      },
    }),
  },
  'cesium-osm': {
    plain: new Cesium3DTileStyle({ color: PAPER }),
    data: new Cesium3DTileStyle({
      color: {
        conditions: [
          ["${feature['height']} !== undefined", `color('${HEIGHT_DATA_COLORS.height}')`],
          ["${feature['building:levels']} !== undefined", `color('${HEIGHT_DATA_COLORS.levels}')`],
          ['true', `color('${HEIGHT_DATA_COLORS.estimated}')`],
        ],
      },
    }),
  },
};

export function buildingStyle(id: BuildingSourceId, dataView: boolean): Cesium3DTileStyle | undefined {
  if (id === 'none') return undefined;
  return dataView ? STYLES[id].data : STYLES[id].plain;
}

/**
 * Facade detail for the open buildings, drawn in the fragment shader so it costs no geometry or download:
 * window bays and storeys from each vertex's _FACADE grid (build_tiles.py fits a whole number of bays to
 * each wall and of storeys to the building's height), a darker band at the foot of each wall, and a
 * concrete roof tone that varies a little between buildings. Windows fade to their average tone once they
 * are only a few pixels wide, so distant views don't shimmer. At Night some windows are lit.
 * The style's colour multiplies the result afterwards, so the use colours still apply.
 * Tiles built before the facade grid have no _FACADE attribute; Cesium then reads it as (0, 0): plain walls.
 */
const facadeUniforms = () => ({
    u_night: { type: UniformType.FLOAT, value: 0 },
    /** Control Room: 1 draws the city outside a circle (u_holoCentre, Earth-fixed metres; u_holoRadius, m) as a glowing hologram. */
    u_holo: { type: UniformType.FLOAT, value: 0 },
    u_holoCentre: { type: UniformType.VEC3, value: new Cartesian3(0, 0, 0) },
    u_holoRadius: { type: UniformType.FLOAT, value: 1e9 },
    /** 1: the hologram takes its colour from the population grid u_pop (RGBA by lon/lat in u_popBox: W, S, E, N degrees). */
    u_popOn: { type: UniformType.FLOAT, value: 0 },
    u_popBox: { type: UniformType.VEC4, value: new Cartesian4(0, 0, 1, 1) },
    u_pop: { type: UniformType.SAMPLER_2D, value: new TextureUniform({ typedArray: new Uint8Array(4), width: 1, height: 1 }) },
    /** Warm bounce light on every surface (share of its colour), so walls in shade read as warm stucco, not slate. */
    u_fill: { type: UniformType.VEC3, value: new Cartesian3(0.3, 0.27, 0.22) },
});

/** `//REAL` lines are the "Realistic look"'s own (facadeShader). */
const FACADE_FRAGMENT = /* glsl */ `
    float facadeHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    // How much of the hologram this fragment gets: 0 inside the circle, 1 a quarter of its radius beyond it.
    float holoAmount(FragmentInput fsInput) {
      if (u_holo <= 0.0) return 0.0;
      return u_holo * smoothstep(u_holoRadius * 0.97, u_holoRadius * 1.22, distance(fsInput.attributes.positionWC, u_holoCentre));
    }
    // The hologram's colour: cyan, or the population density colour at this place.
    vec3 holoTint(FragmentInput fsInput) {
      vec3 cyan = vec3(0.15, 0.78, 1.0);
      if (u_popOn <= 0.0) return cyan;
      vec3 p = fsInput.attributes.positionWC;
      // Geodetic longitude and latitude from Earth-fixed coordinates (exact at the ground; tall roofs shift it < 1 m).
      float lon = degrees(atan(p.y, p.x));
      float lat = degrees(atan(p.z, length(p.xy) * (1.0 - 0.00669438)));
      vec2 uv = vec2((lon - u_popBox.x) / (u_popBox.z - u_popBox.x), (u_popBox.w - lat) / (u_popBox.w - u_popBox.y));
      vec4 s = texture(u_pop, uv);
      return mix(cyan * 0.35, s.rgb, s.a);
    }
    void base(FragmentInput fsInput, inout czm_modelMaterial material) {
      float ha = holoAmount(fsInput);
      vec3 ht = ha > 0.0 ? holoTint(fsInput) : vec3(0.0);
      vec2 f = fsInput.attributes.facade;
      float id = float(fsInput.featureIds.featureId_0);
      if (f.x > 65000.0) {
        // Roof and parapet insides: weathered concrete, a little different on each building.
        float tone = mix(0.80, 0.93, facadeHash(vec2(id, 7.0)));
        material.diffuse *= vec3(tone, tone * 0.985, tone * 0.96);
        // Industrial roofs (marked 65400 by build_tiles.py): sheet metal, cooler and a little darker.
        if (f.x < 65500.0) material.diffuse *= mix(vec3(0.90, 0.94, 1.0), vec3(1.0, 0.86, 0.80), step(0.85, facadeHash(vec2(id, 23.0))));
        //REAL vec2 ruv = fsInput.attributes.positionMC.xy * 0.22;
        //REAL vec4 rp = texture(u_plaster, ruv);
        //REAL float rnear = 1.0 - smoothstep(150.0, 900.0, length(fsInput.attributes.positionEC));
        //REAL vec3 rts = vec3((rp.xy * 2.0 - 1.0) * 0.8 * rnear, 1.0);
        //REAL material.normalEC = turnNormal(material.normalEC, fsInput.attributes.positionEC, ruv, rts);
        //REAL material.diffuse *= mix(1.0, mix(0.80, 1.06, rp.a), rnear);
        //REAL material.roughness = f.x < 65500.0 ? 0.42 : 0.88;
        //REAL material.specular = f.x < 65500.0 ? vec3(0.22) : vec3(0.035);
        material.emissive += material.diffuse * u_fill * 0.6;
        material.emissive += ht * 0.03 * ha;
        return;
      }
      if (f.y < 1.0) {
        material.emissive += material.diffuse * u_fill; // tiles without the facade grid
        material.emissive += ht * 0.02 * ha;
        return;
      }
      if (f.x >= 32768.0) {
        // Industrial walls (x carries +32768, see build_tiles.py): ribbed sheet cladding on a concrete plinth with a
        // ribbon of glazing on each storey (high clerestory on a one-storey shed), instead of office windows.
        // The look is generic: which buildings are industrial comes from OSM and land use, the cladding is invented.
        vec2 gi = vec2((f.x - 32768.0) / 64.0, f.y / 256.0 - 4.0);
        vec2 wi = max(fwidth(gi), vec2(1e-4));
        vec2 ri = fract(gi);
        float ribD = 1.0 - smoothstep(0.25, 0.6, wi.x * 6.0);
        float rib = abs(fract(gi.x * 6.0) - 0.5) * 2.0;
        float shade = 1.0 - 0.15 * mix(0.5, rib, ribD);
        float dI = 1.0 - smoothstep(0.18, 0.35, max(wi.x, wi.y));
        float above = step(0.0, gi.y);
        float plinth = (1.0 - smoothstep(0.12, 0.12 + wi.y, ri.y)) * (1.0 - step(1.0, gi.y)) * above;
        float band = smoothstep(0.56 - wi.y, 0.56 + wi.y, ri.y) * (1.0 - smoothstep(0.80 - wi.y, 0.80 + wi.y, ri.y));
        float d = min(ri.x, 1.0 - ri.x);
        float mull = 1.0 - smoothstep(0.02, 0.05 + wi.x, d);
        float winI = mix(0.20 * above * step(0.5, f.x - 32768.0), band * (1.0 - 0.7 * mull) * above * step(0.5, f.x - 32768.0), dI);
        // Cladding colour: mostly pale grey, some blue-grey, sand or faded red, one building at a time.
        float c = facadeHash(vec2(id, 11.0));
        vec3 clad = c < 0.45 ? vec3(1.0) : c < 0.70 ? vec3(0.88, 0.94, 1.0) : c < 0.88 ? vec3(1.0, 0.95, 0.84) : vec3(1.0, 0.80, 0.72);
        vec3 body = material.diffuse * clad * shade * mix(1.0, 0.78, plinth);
        float footI = mix(0.74, 1.0, smoothstep(-0.15, 0.85, gi.y));
        material.diffuse = mix(body, vec3(0.20, 0.26, 0.31), winI * 0.80) * footI;
        material.roughness = mix(material.roughness, 0.4, winI);
        //REAL float slopeI = cos(gi.x * 37.699) * 0.55 * ribD * (1.0 - winI);
        //REAL material.normalEC = turnNormal(material.normalEC, fsInput.attributes.positionEC, gi, vec3(slopeI, 0.0, 1.0));
        //REAL material.roughness = mix(0.45, 0.1, winI);
        //REAL material.specular = mix(vec3(0.16), vec3(0.06), winI);
        material.emissive += material.diffuse * u_fill;
        if (ha > 0.0) {
          material.emissive += (ht * 0.01 + mix(ht, vec3(1.0), 0.3) * (winI * dI * 1.0 + (1.0 - rib) * ribD * 0.25)) * ha;
        }
        if (u_night > 0.0) {
          // Work lights: some bays of the glazing lit in sodium white, patchy along the wall.
          float litI = step(0.45, facadeHash(vec2(floor(gi.x * 0.5) + floor(gi.y) * 7.0, id * 2.9)));
          material.emissive += vec3(1.0, 0.82, 0.5) * mix(0.4, litI, dI) * winI * u_night * mix(0.45, 1.3, dI); // averaged out at a distance
        }
        return;
      }
      vec2 g = vec2(f.x / 64.0, f.y / 256.0 - 4.0); // (bays along the wall, storeys above ground)
      vec2 w = max(fwidth(g), vec2(1e-4));
      vec2 r = fract(g);
      float mu = smoothstep(0.24 - w.x, 0.24 + w.x, r.x) * (1.0 - smoothstep(0.76 - w.x, 0.76 + w.x, r.x));
      float mv = smoothstep(0.30 - w.y, 0.30 + w.y, r.y) * (1.0 - smoothstep(0.76 - w.y, 0.76 + w.y, r.y));
      float win = mu * mv * step(0.0, g.y) * step(0.5, f.x);
      // Average window cover (0.52 x 0.46) once a bay is under about 4 px.
      float detail = 1.0 - smoothstep(0.18, 0.35, max(w.x, w.y));
      float avgWin = 0.24 * step(0.0, g.y) * step(0.5, f.x);
      win = mix(avgWin, win, detail);
      // Thin slab line at each floor, and a darker foot where walls meet the ground.
      float slab = (1.0 - smoothstep(0.0, 0.06 + w.y, r.y)) * step(1.0, g.y) * detail;
      float foot = mix(0.72, 1.0, smoothstep(-0.15, 0.85, g.y));
      vec3 glass = vec3(0.36, 0.42, 0.48);
      material.diffuse = mix(material.diffuse, glass, win * 0.78) * foot * (1.0 - 0.10 * slab);
      material.roughness = mix(material.roughness, 0.35, win);
      //REAL vec2 puv = g * vec2(1.0, 0.9);
      //REAL vec4 pl = texture(u_plaster, puv);
      // Window reveals: the wall leans in at each side of the opening; the glass itself is a touch uneven, pane by pane.
      //REAL float rx = smoothstep(0.17, 0.24, r.x) * (1.0 - smoothstep(0.24, 0.29, r.x)) - smoothstep(0.71, 0.76, r.x) * (1.0 - smoothstep(0.76, 0.83, r.x));
      //REAL float ry = smoothstep(0.23, 0.30, r.y) * (1.0 - smoothstep(0.30, 0.36, r.y)) - smoothstep(0.70, 0.76, r.y) * (1.0 - smoothstep(0.76, 0.83, r.y));
      //REAL float inX = step(0.2, r.x) * step(r.x, 0.8), inY = step(0.26, r.y) * step(r.y, 0.8);
      //REAL vec2 reveal = vec2(rx * inY, ry * inX) * 0.9 * detail * step(0.0, g.y) * step(0.5, f.x);
      //REAL vec2 pane = (vec2(facadeHash(floor(g) + id), facadeHash(floor(g) * 1.7 + id)) - 0.5) * 0.05 * detail;
      //REAL vec2 grain = (pl.xy * 2.0 - 1.0) * 0.7 * detail;
      //REAL material.normalEC = turnNormal(material.normalEC, fsInput.attributes.positionEC, g, vec3(mix(grain, pane, win) + reveal, 1.0));
      //REAL material.diffuse *= mix(mix(1.0, mix(0.86, 1.04, pl.a), detail), 0.55, win);
      //REAL material.specular = mix(vec3(0.035), vec3(0.09), win);
      //REAL material.roughness = mix(0.86, 0.07, win);
      material.emissive += material.diffuse * u_fill;
      if (ha > 0.0) {
        // Window grid and floor lines glow in the hologram colour (lighter where they cross), over a dim body.
        material.emissive += (ht * 0.01 + mix(ht, vec3(1.0), 0.3) * (win * detail * 1.1 + slab * 1.4 + (1.0 - detail) * avgWin * 0.12)) * ha;
      }
      if (u_night > 0.0) {
        // Shopfronts: the ground storey of about one building in five is lit, bay by bay in warm white, cool white or a
        // coloured sign, with a few bays shuttered, and a sign band above the glass. Which buildings is random (a hash
        // of the building), NOT where shops really are: the tiles carry each building's use as text, which a shader
        // cannot read, and rebuilding them with a numeric use (build_tiles.py) needs the pipeline's inputs. Decoration.
        float shop = step(0.8, facadeHash(vec2(id, 19.0)));
        float ground = step(0.0, g.y) * (1.0 - step(1.0, g.y)) * step(0.5, f.x) * shop;
        if (ground > 0.0) {
          float bay = floor(g.x);
          float h1 = facadeHash(vec2(bay, id * 2.3));
          float h2 = facadeHash(vec2(bay * 1.7, id * 5.1));
          vec3 tint = h1 < 0.45 ? vec3(1.0, 0.78, 0.45) : h1 < 0.72 ? vec3(0.95, 0.95, 0.85) : h1 < 0.88 ? vec3(0.62, 0.85, 1.0) : vec3(1.0, 0.45, 0.6);
          float open = step(0.2, h2);
          float bayMask = smoothstep(0.06 - w.x, 0.06 + w.x, r.x) * (1.0 - smoothstep(0.94 - w.x, 0.94 + w.x, r.x));
          float glassBand = smoothstep(0.08 - w.y, 0.08 + w.y, r.y) * (1.0 - smoothstep(0.66 - w.y, 0.66 + w.y, r.y));
          float signBand = smoothstep(0.72 - w.y, 0.72 + w.y, r.y) * (1.0 - smoothstep(0.90 - w.y, 0.90 + w.y, r.y));
          float lit = mix(0.42 * open, bayMask * (glassBand * open + signBand * 0.9), detail);
          material.emissive += tint * lit * 1.5 * u_night;
        }
        // About a third of the windows lit, warm, chosen per window.
        float lit = step(0.64, facadeHash(floor(g) + vec2(id * 3.1, id * 1.7)));
        material.emissive += vec3(1.0, 0.72, 0.38) * lit * win * detail * u_night
          + vec3(1.0, 0.72, 0.38) * 0.30 * (1.0 - detail) * avgWin * u_night;
      }
    }
    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      base(fsInput, material);
      float ha = holoAmount(fsInput);
      if (ha > 0.0) {
        vec3 ht = holoTint(fsInput);
        vec3 n = normalize(fsInput.attributes.normalEC);
        vec3 v = normalize(-fsInput.attributes.positionEC);
        // Glass-like: a dark tinted body, bright where the surface turns away from the eye.
        float rim = pow(1.0 - abs(dot(n, v)), 2.2);
        material.diffuse = mix(material.diffuse, ht * 0.02, ha * 0.97);
        material.emissive += ht * (0.006 + 1.5 * rim) * ha;
      }
      if (u_holo > 0.0) {
        // The scan line where the real city turns into the hologram.
        float d = distance(fsInput.attributes.positionWC, u_holoCentre);
        float band = exp(-pow((d - u_holoRadius * 1.02) / max(1.0, u_holoRadius * 0.03), 2.0));
        material.emissive += vec3(0.5, 0.9, 1.0) * band * 2.2;
      }
    }
  `;

export const FACADE_SHADER = new CustomShader({ mode: CustomShaderMode.MODIFY_MATERIAL, uniforms: facadeUniforms(), fragmentShaderText: FACADE_FRAGMENT });

/** The realistic facade, made when first asked for: phones and the plain look never compile it. */
let realFacade: CustomShader | undefined;
/** What the plain shader was last given, so the realistic one starts the same; later changes go to both. */
const given = new Map<string, unknown>();
{
  const own = FACADE_SHADER.setUniform.bind(FACADE_SHADER);
  FACADE_SHADER.setUniform = (name: string, value: Parameters<CustomShader['setUniform']>[1]) => {
    own(name, value);
    given.set(name, value);
    realFacade?.setUniform(name, value);
  };
}
export function facadeShader(real: boolean): CustomShader {
  if (!real) return FACADE_SHADER;
  if (!realFacade) {
    realFacade = new CustomShader({
      mode: CustomShaderMode.MODIFY_MATERIAL,
      uniforms: { ...facadeUniforms(), u_plaster: { type: UniformType.SAMPLER_2D, value: plasterNormals() } },
      fragmentShaderText: TURN_NORMAL + FACADE_FRAGMENT.replaceAll('//REAL', ''),
    });
    for (const [name, value] of given) realFacade.setUniform(name, value as Parameters<CustomShader['setUniform']>[1]);
  }
  return realFacade;
}

export async function createBuildings(id: Exclude<BuildingSourceId, 'none'>, lowPower: boolean): Promise<Cesium3DTileset> {
  let tileset: Cesium3DTileset;
  if (id === 'cesium-osm') {
    tileset = await createOsmBuildingsAsync();
  } else {
    tileset = await Cesium3DTileset.fromUrl(`${import.meta.env.BASE_URL}data/buildings/tileset.json`);
    tileset.customShader = FACADE_SHADER;
  }
  tileset.maximumScreenSpaceError = lowPower ? 24 : 16;
  if (lowPower) {
    // Phones close or reload a page that holds too much memory; the default keeps 512 MB of tiles gone out of view.
    tileset.cacheBytes = 128 * 1024 * 1024;
    tileset.maximumCacheOverflowBytes = 256 * 1024 * 1024;
    // Going over every tile twice a frame during a flight, once for where it ends, cost a slow phone a third of its frames.
    tileset.preloadFlightDestinations = false;
  }
  return tileset;
}

/** Shown in Cesium's credit area while the open buildings are on screen. */
export const OPEN_BUILDINGS_CREDIT = new Credit(
  'Buildings: © OpenStreetMap contributors (ODbL), Microsoft Global ML Building Footprints (CDLA-Permissive-2.0), Google Open Buildings v3 (CC BY 4.0); heights: Google Open Buildings 2.5D Temporal (CC BY 4.0)',
);

