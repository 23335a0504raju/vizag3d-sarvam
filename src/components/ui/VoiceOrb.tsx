import { useEffect, useRef, useState } from 'react';
import { lowPower as isLowPower } from '../../utils/device';

/**
 * The guide's voice: a grainy liquid sphere drawn with a small WebGL shader. Its outline wobbles and its surface
 * churns with `getActivity()` (0-1, read every frame, so a changing level never re-renders React), and it eases
 * between colour sets (idle and speaking in sea blue, listening in coral). It draws only while on screen, holds one
 * still frame for reduced motion, and falls back to a CSS gradient where WebGL is missing.
 */
export type OrbColors = readonly [base: string, highlight: string, shadow: string];

export const ORB_SEA: OrbColors = ['#1683c9', '#b8ecff', '#0a2d52'];
export const ORB_CORAL: OrbColors = ['#f26b3a', '#ffe1c7', '#7c2410'];

const VERT = `attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}`;

// Value noise and fbm, domain-warped over the sphere's normal; lit from the upper left, with a rim and film grain.
const FRAG = `precision highp float;
varying vec2 v;
uniform vec2 uRes;uniform float uTime;uniform float uAct;uniform vec3 uC0;uniform vec3 uC1;uniform vec3 uC2;
float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n(vec3 x){vec3 i=floor(x);vec3 f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n(p);p*=2.03;a*=.5;}return s;}
void main(){
vec2 p=v*2.-1.;
float r=length(p);
float ang=atan(p.y,p.x);
float wob=(n(vec3(cos(ang)*1.7,sin(ang)*1.7,uTime*.7))-.5)*(.025+.11*uAct);
float R=.78+wob+.035*uAct;
float px=2.4/uRes.x;
float m=1.-smoothstep(R-px,R+px,r);
float glow=exp(-max(r-R,0.)*13.)*(.16+.38*uAct)*(1.-m);
vec3 col=vec3(0.);
if(m>0.){
vec2 q=p/R;float z=sqrt(max(0.,1.-dot(q,q)));vec3 nn=vec3(q,z);
float t=uTime*(.22+.35*uAct);
vec3 sp=nn*2.6+vec3(0.,0.,t);
vec3 wq=vec3(fbm(sp+vec3(t*.8,0.,0.)),fbm(sp+vec3(0.,t*1.1,5.2)),fbm(sp+vec3(3.1,0.,t)));
float w=fbm(sp+wq*2.2);
float bands=sin(w*18.+t*2.)*.5+.5;
col=mix(uC2,uC0,smoothstep(.3,.56,w));
col=mix(col,uC1,smoothstep(.5,.72,w+uAct*.1)*.85);
col=mix(col,uC1,pow(bands,6.)*smoothstep(.42,.6,w)*.25);
vec3 L=normalize(vec3(-.45,.6,.68));
col*=.5+.62*clamp(dot(nn,L),0.,1.);
col+=pow(clamp(dot(reflect(-L,nn),vec3(0,0,1)),0.,1.),22.)*.38;
col=mix(col,uC1,pow(1.-z,2.6)*.4);
col+=(h(vec3(gl_FragCoord.xy,floor(uTime*24.)))-.5)*.11;
}
gl_FragColor=vec4(col*m+uC0*glow,m+glow);
}`;

const rgb = (hex: string): [number, number, number] => {
  const s = hex.replace('#', '');
  const f = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255) as [number, number, number];
};

function makeRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  // Compiled in the background where the browser can: asking for the result at once held the page up for 1.4 s on a phone.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const compiled = () => !parallel || Boolean(gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR));
  /** Call once compiled: the finished renderer. */
  const start = () => {
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`orb program: ${gl.getProgramInfoLog(prog) || 'no log'}; context lost: ${gl.isContextLost()}`);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (name: string) => gl.getUniformLocation(prog, name);
    const U = { res: u('uRes'), time: u('uTime'), act: u('uAct'), c0: u('uC0'), c1: u('uC1'), c2: u('uC2') };
    return {
      draw(time: number, act: number, c: number[][]) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        if (canvas.width !== w || canvas.height !== w) {
          canvas.width = w;
          canvas.height = w;
        }
        gl.viewport(0, 0, w, w);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(U.res, w, w);
        gl.uniform1f(U.time, time);
        gl.uniform1f(U.act, act);
        gl.uniform3fv(U.c0, c[0]);
        gl.uniform3fv(U.c1, c[1]);
        gl.uniform3fv(U.c2, c[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      dispose() {
        // No loseContext(): StrictMode re-runs the effect on the same canvas, which would then only hand back the lost context.
      },
    };
  };
  return { compiled, start };
}

export function VoiceOrb({
  getActivity,
  colors = ORB_SEA,
  calm = 0.6,
  className = '',
  label,
}: {
  getActivity?: () => number;
  colors?: OrbColors;
  /** Motion speed while idle, 0-1: small orbs on the map move slowly. */
  calm?: number;
  className?: string;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Until the shader is ready (or where WebGL is missing) the orb is a still gradient of the same colours.
  const [live, setLive] = useState(false);
  const latest = useRef({ getActivity, colors, calm });
  latest.current = { getActivity, colors, calm };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let stop = () => {};
    let timer = 0;
    const step = (next: () => void) => {
      try {
        next();
      } catch (e) {
        console.warn('[orb] WebGL orb unavailable, drawing the still one', e);
      }
    };
    // Made once the page has settled, not in the first paint.
    timer = window.setTimeout(
      () =>
        step(() => {
          const made = makeRenderer(canvas);
          if (!made) return;
          const wait = () => {
            if (!made.compiled()) return void (timer = window.setTimeout(wait, 60));
            step(() => {
              stop = run(made.start());
              setLive(true);
            });
          };
          wait();
        }),
      120,
    );
    return () => {
      window.clearTimeout(timer);
      stop();
    };

    function run(renderer: ReturnType<NonNullable<ReturnType<typeof makeRenderer>>['start']>) {
      if (!canvas) return () => {};
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const current = latest.current.colors.map(rgb);
      let act = 0;
      let time = Math.random() * 50;
      let last = performance.now();
      let raf = 0;
      let visible = true;
      // Idle, the orb drifts slowly: 60 redraws a second kept phones busy for nothing. Full rate only while it listens or
      // speaks; idle at 30 fps. On phones and machines with four cores or fewer (the map's low-power test) an idle orb
      // holds still: even 15 redraws a second waited on the map's GPU work and took more time than the map itself.
      const lowPower = isLowPower();
      const idleGap = 1000 / 30;
      let poll = 0;
      let drawnWidth = 0;
      /** An idle low-power orb: nothing moving, its colours settled, its size as drawn. */
      const settled = () => latest.current.colors.map(rgb).every((c, i) => c.every((v, k) => Math.abs(v - current[i][k]) < 0.01));
      const rest = () => {
        poll = window.setTimeout(() => {
          const busy = (latest.current.getActivity?.() ?? 0) >= 0.02;
          if (busy || !settled() || canvas.clientWidth !== drawnWidth) {
            last = performance.now() - idleGap;
            raf = requestAnimationFrame(frame);
          } else rest();
        }, 200);
      };
      const frame = (now: number) => {
        const wantNow = Math.max(0, Math.min(1, latest.current.getActivity?.() ?? 0));
        if (act < 0.02 && wantNow < 0.02 && now - last < idleGap - 2) {
          raf = requestAnimationFrame(frame);
          return;
        }
        const dt = Math.min(64, now - last);
        last = now;
        const { getActivity: get, colors: target, calm: speed } = latest.current;
        const want = Math.max(0, Math.min(1, get?.() ?? 0));
        act += (want - act) * (1 - Math.exp(-dt / 90));
        const goal = target.map(rgb);
        for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) current[i][k] += (goal[i][k] - current[i][k]) * (1 - Math.exp(-dt / 220));
        time += (dt / 1000) * (speed + act * 1.4);
        renderer.draw(time, reduced ? 0 : act, current);
        drawnWidth = canvas.clientWidth;
        if (reduced || !visible) return;
        if (lowPower && act < 0.02 && want < 0.02 && settled()) rest();
        else raf = requestAnimationFrame(frame);
      };
      const io = new IntersectionObserver(([e]) => {
        visible = e.isIntersecting && document.visibilityState === 'visible';
        cancelAnimationFrame(raf);
        window.clearTimeout(poll);
        if (visible) {
          last = performance.now();
          raf = requestAnimationFrame(frame);
        }
      });
      io.observe(canvas);
      raf = requestAnimationFrame(frame);
      return () => {
        cancelAnimationFrame(raf);
        window.clearTimeout(poll);
        io.disconnect();
        renderer.dispose();
      };
    }
  }, []);

  return (
    <div role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={`relative aspect-square ${className}`}>
      {!live && (
        <div
          className="absolute inset-[11%] rounded-full"
          style={{ background: `radial-gradient(circle at 35% 30%, ${colors[1]}, ${colors[0]} 45%, ${colors[2]})` }}
        />
      )}
      <canvas ref={canvasRef} className="relative block h-full w-full" />
    </div>
  );
}
