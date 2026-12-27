import * as internals from './cesiumInternals';
import type { Scene } from 'cesium';

/**
 * Shaders compiled off the main thread.
 *
 * Cesium compiles a shader the moment something is first drawn with it and waits for the result: 4-5 s in all while the
 * city loads on a slow phone, in single stops of up to 1.4 s with nothing answering a tap. Here the browser compiles it
 * in the background (KHR_parallel_shader_compile) and the thing is drawn a moment later, once its shader is there.
 *
 * Only something that has never been drawn waits. What is on screen already and changes its shader (night, height data)
 * compiles as Cesium does it, or it would blink away. So does a pick, which needs its answer now, and anything without
 * a render pass (copies, sky tables), whose result other steps read at once.
 */

interface Shader {
  _gl: WebGL2RenderingContext;
  _program?: WebGLProgram;
  _vertexShaderText: string;
  _fragmentShaderText: string;
  _attributeLocations?: Record<string, number>;
  _bind(): void;
  isDestroyed(): boolean;
}
interface Command {
  _shaderProgram?: Shader;
  _pass?: number;
  _owner?: object;
}
interface Context {
  _gl: WebGL2RenderingContext;
  uniformState: { frameState?: { frameNumber: number; passes: { render: boolean; pick: boolean } } };
}
interface Job {
  shader: Shader;
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
  since: number;
  ground: boolean;
}

/** Past this a shader is waited for after all: a driver that never reports must not leave the city undrawn. */
const GIVE_UP_MS = 10_000;

const jobs = new Map<Shader, Job>();
/** Did not link in the background: Cesium's own way is used, so its error is seen. */
const failed = new WeakSet<Shader>();
/** What has been drawn, and in which frame first: all of a thing's shaders (colour, depth) are met in one frame. */
const drawn = new WeakMap<object, number>();
let extension: { COMPLETION_STATUS_KHR: number } | null = null;
let watched: Scene | null = null;
let timer = 0;

/** Whether the ground still waits for its shader: the city is not shown before it is there. */
export const groundShadersPending = () => [...jobs.values()].some((j) => j.ground);

const cesium = internals as unknown as {
  DrawCommand: { prototype: object };
  ShaderProgram: { fromCache(o: object): Shader };
  ShaderSource: new (o: { sources: string[] }) => object;
  SkyAtmosphere: new () => object;
} & Record<string, string>;

/**
 * The shaders Cesium lights models with from the sky (over 2 s to compile), started while the terrain still downloads.
 * Holding on to them keeps them for the next change of light too.
 */
function warmSkyLight(context: Context): void {
  const quad = { position: 0, textureCoordinates: 1 };
  const make = (fs: string | object, vs = cesium._shadersViewportQuadVS, attributeLocations: object = quad) => {
    const s = cesium.ShaderProgram.fromCache({ context, vertexShaderSource: vs, fragmentShaderSource: fs, attributeLocations });
    if (!s._program && !jobs.has(s)) start(s, false);
  };
  make(new cesium.ShaderSource({ sources: [cesium._shadersAtmosphereCommon, cesium._shadersComputeRadianceMapFS] }));
  make(cesium._shadersConvolveSpecularMapFS, cesium._shadersConvolveSpecularMapVS, { positions: 0 });
  make(new cesium.ShaderSource({ sources: [cesium._shadersComputeIrradianceFS] }));
  make(cesium._shadersBrdfLutGeneratorFS);
  timer ||= window.setTimeout(poll, 30);
}

function start(shader: Shader, ground: boolean): void {
  const gl = shader._gl;
  const make = (type: number, text: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, text);
    gl.compileShader(s);
    return s;
  };
  const vs = make(gl.VERTEX_SHADER, shader._vertexShaderText);
  const fs = make(gl.FRAGMENT_SHADER, shader._fragmentShaderText);
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  for (const [name, at] of Object.entries(shader._attributeLocations ?? {})) gl.bindAttribLocation(program, at, name);
  gl.linkProgram(program);
  jobs.set(shader, { shader, program, vs, fs, since: performance.now(), ground });
}

const done = (j: Job) =>
  j.shader._gl.isContextLost() ||
  performance.now() - j.since > GIVE_UP_MS ||
  Boolean(j.shader._gl.getProgramParameter(j.program, extension!.COMPLETION_STATUS_KHR));

function drop(j: Job): void {
  const gl = j.shader._gl;
  jobs.delete(j.shader);
  gl.deleteShader(j.vs);
  gl.deleteShader(j.fs);
}

/** Cesium's own set-up of a shader (uniforms, attributes), given the program already linked instead of a new one. */
function hand(j: Job): void {
  const gl = j.shader._gl;
  if (!gl.getProgramParameter(j.program, gl.LINK_STATUS)) {
    // Let Cesium compile it itself, and report what is wrong as it always does.
    gl.deleteProgram(j.program);
    failed.add(j.shader);
    drop(j);
    return;
  }
  const own = gl as unknown as Record<string, unknown>;
  const nothing = () => {};
  const stand: Record<string, unknown> = {
    createShader: (type: number) => (type === gl.VERTEX_SHADER ? j.vs : j.fs),
    createProgram: () => j.program,
    shaderSource: nothing,
    compileShader: nothing,
    attachShader: nothing,
    bindAttribLocation: nothing,
    linkProgram: nothing,
    deleteShader: nothing,
  };
  // Shadows the context's methods for this one synchronous call only.
  const before = Object.keys(stand).map((k) => [k, Object.getOwnPropertyDescriptor(gl, k)] as const);
  Object.assign(own, stand);
  try {
    j.shader._bind();
  } finally {
    for (const [k, d] of before) {
      delete own[k];
      if (d) Object.defineProperty(gl, k, d);
    }
    drop(j);
  }
}

/** Looks in on the compiling shaders, and asks for a frame when some are ready to draw with. */
function poll(): void {
  timer = 0;
  const from = performance.now();
  let ready = false;
  for (const j of [...jobs.values()]) {
    if (j.shader.isDestroyed() || j.shader._program) {
      j.shader._gl.deleteProgram(j.program);
      drop(j);
      ready = true;
    } else if (done(j)) {
      // Set up here, between frames, a few at a time, whether or not something still draws with it. One the ground had
      // meanwhile swapped for another was never asked for again, and the loading screen waited on it for 25 s.
      if (performance.now() - from > 12) break;
      hand(j);
      ready = true;
    }
  }
  if (ready && watched && !watched.isDestroyed()) watched.requestRender();
  if (jobs.size) timer = window.setTimeout(poll, 30);
}

let patched = false;

/** `settled`: the ground is on screen, so a new ground shader is waited for rather than leaving a hole in the map. */
export function compileInBackground(scene: Scene, settled: () => boolean): () => void {
  const context = (scene as unknown as { context: Context }).context;
  extension = context._gl.getExtension('KHR_parallel_shader_compile') as typeof extension;
  watched = scene;
  if (extension && !patched) {
    patched = true;
    const proto = cesium.DrawCommand.prototype as unknown as { execute(this: Command, c: Context, p?: unknown): void };
    const execute = proto.execute;
    let budgetFrame = -1;
    let spent = 0;
    proto.execute = function (c, passState) {
      const shader = this._shaderProgram;
      const frame = c.uniformState.frameState;
      // Started early (the sky's light): taken over now, waiting for the rest of it if it must.
      if (shader && !shader._program && this._pass === undefined && jobs.has(shader)) hand(jobs.get(shader)!);
      const sky = this._owner instanceof cesium.SkyAtmosphere;
      if (!shader || (this._pass === undefined && !sky) || !frame || !frame.passes.render || frame.passes.pick) return execute.call(this, c, passState);
      const owner = this._owner;
      if (!shader._program && !failed.has(shader)) {
        const j = jobs.get(shader);
        if (!j) {
          const first = owner && drawn.get(owner);
          const onScreen = this._pass === GLOBE || sky ? isSettled() : first !== undefined && first < frame.frameNumber;
          if (!onScreen) {
            start(shader, this._pass === GLOBE || sky);
            timer ||= window.setTimeout(poll, 30);
            return;
          }
        } else {
          // Even linked, taking a shader over costs a few ms: a few per frame, the rest in the next.
          if (budgetFrame !== frame.frameNumber) [budgetFrame, spent] = [frame.frameNumber, 0];
          if (spent > 12 || !done(j)) {
            timer ||= window.setTimeout(poll, 30);
            return;
          }
          const t = performance.now();
          hand(j);
          spent += performance.now() - t;
        }
      }
      if (owner && !drawn.has(owner)) drawn.set(owner, frame.frameNumber);
      execute.call(this, c, passState);
    };
  }
  isSettled = settled;
  if (extension) {
    try {
      warmSkyLight(context);
    } catch (e) {
      console.warn('[vizag] sky light shaders not started early', e); // Cesium compiles them when it needs them.
    }
  }
  return () => {
    if (watched !== scene) return;
    window.clearTimeout(timer);
    timer = 0;
    watched = null;
    jobs.clear(); // The context goes with the map, and its programs with it.
  };
}

let isSettled: () => boolean = () => false;
/** Pass.GLOBE, which Cesium keeps private. */
const GLOBE = 2;
