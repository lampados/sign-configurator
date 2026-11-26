// Contribution of every LED on the diffuser: a gaussian whose width is the distance
// between the face of the LED and the diffuser. A pitch wide compared with that distance
// lets the points show; a dense pitch blends them.
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  ShaderMaterial,
  type Texture,
  Vector2,
} from 'three';
import { BRICK_JOINT_MM, BRICK_PITCH_MM } from './wallStyles';

/** Starting ACES exposure. Adjustable in admin; the customer stays here. */
export const DEFAULT_EXPOSURE = 0.85;
/** Starting halo: bloom radius. It stays narrow; the wall takes the gaussian. */
export const DEFAULT_HALO = 0.16;
/** Above the base of the stroke, so the bloom does not widen the halo beyond the gaussian. */
export const BLOOM_THRESHOLD = 0.85;
const GLOW_GAIN = 0.7;
const WALL_HALO_GAIN = 0.2;
const GLOW_FLOOR = 0;

/** Weight of an LED at (dx, dy) mm from the sample. `sigma` is the LED–diffuser distance. */
export function gaussianWeight(dx: number, dy: number, sigma: number): number {
  const s = Math.max(sigma, 1e-3);
  return Math.exp(-(dx * dx + dy * dy) / (2 * s * s));
}

/** Narkowicz ACES curve, one channel. */
export function acesChannel(x: number): number {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  const y = (x * (a * x + b)) / (x * (c * x + d) + e);
  return Math.min(1, Math.max(0, y));
}

/** Colour of the diffuser at a point: sum of the gaussians, then ACES. */
export function diffuserRgb(
  x: number,
  y: number,
  lights: readonly { x: number; y: number; rgb: readonly [number, number, number] }[],
  sigma: number,
  exposure = DEFAULT_EXPOSURE,
): [number, number, number] {
  let r = GLOW_FLOOR;
  let g = GLOW_FLOOR;
  let b = GLOW_FLOOR;
  for (const light of lights) {
    const weight = gaussianWeight(x - light.x, y - light.y, sigma);
    r += light.rgb[0] * weight * GLOW_GAIN;
    g += light.rgb[1] * weight * GLOW_GAIN;
    b += light.rgb[2] * weight * GLOW_GAIN;
  }
  return [acesChannel(r * exposure), acesChannel(g * exposure), acesChannel(b * exposure)];
}

/** Hue in degrees, 0 = red. A grey returns 0. */
export function hueDegrees(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const span = max - min;
  if (span < 1e-6) return 0;
  let hue: number;
  if (max === r) hue = ((g - b) / span) % 6;
  else if (max === g) hue = (b - r) / span + 2;
  else hue = (r - g) / span + 4;
  return ((hue * 60) % 360 + 360) % 360;
}

/** The point covers ±3 sigma, where the gaussian is already negligible. */
export const GAUSSIAN_RADIUS_SIGMA = 3;

export function createSplatMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uPointSize: { value: 32 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 ledColor;
      varying vec3 vColor;
      uniform float uPointSize;
      void main() {
        vColor = ledColor;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uPointSize;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float d = sqrt(r2) * ${GAUSSIAN_RADIUS_SIGMA.toFixed(1)};
        float g = exp(-0.5 * d * d);
        gl_FragColor = vec4(vColor * g, 1.0);
      }
    `,
  });
}

/** Lit diffuser: the map is the sum of the gaussians, already coloured. */
export function createDiffuserGlowMaterial(map: Texture): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      uGlow: { value: map },
      uOrigin: { value: new Vector2() },
      uSpan: { value: new Vector2(1, 1) },
      uGain: { value: GLOW_GAIN },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uGlow;
      uniform vec2 uOrigin;
      uniform vec2 uSpan;
      uniform float uGain;
      varying vec3 vPos;
      void main() {
        vec2 uv = (vPos.xy - uOrigin) / uSpan;
        vec3 glow = texture2D(uGlow, uv).rgb * uGain;
        gl_FragColor = vec4(glow, 1.0);
      }
    `,
  });
}

/**
 * Wall: the colour of the wall plus the same gaussian, which fades at about 3 sigma.
 * `uStyle` picks the wall (`wallStyleIndex`): 0 is the flat `uWall`, the others are drawn here in
 * millimetres. While `uWipe` runs from 0 to 1 the wall `uStyleNext` slides in from the left like a
 * curtain. `uDim` is the light left in the room on the drawn walls; `uDirect` is 1 when the frame goes
 * straight to the screen, without the output pass that would encode it.
 */
export function createWallGlowMaterial(map: Texture, wall: Color): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uGlow: { value: map },
      uOrigin: { value: new Vector2() },
      uSpan: { value: new Vector2(1, 1) },
      uGain: { value: 0 },
      uWall: { value: wall.clone() },
      uStyle: { value: 0 },
      uStyleNext: { value: 0 },
      uWipe: { value: 0 },
      uDim: { value: 1 },
      uDirect: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      varying vec4 vClip;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClip = gl_Position;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uGlow;
      uniform vec2 uOrigin;
      uniform vec2 uSpan;
      uniform float uGain;
      uniform vec3 uWall;
      uniform int uStyle;
      uniform int uStyleNext;
      uniform float uWipe;
      uniform float uDim;
      uniform float uDirect;
      varying vec3 vPos;
      varying vec4 vClip;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.03 + 17.0;
          a *= 0.5;
        }
        return v;
      }

      // px: millimetres covered by a pixel. Detail finer than a pixel fades to its mean instead of flickering.
      vec3 plaster(vec2 p, float px) {
        float grain = mix(noise(p / 2.4), 0.5, smoothstep(1.0, 4.0, px));
        return vec3(0.80, 0.77, 0.72) * (0.92 + 0.10 * fbm(p / 42.0) + 0.04 * grain);
      }
      vec3 darkWall(vec2 p, float px) {
        float grain = mix(noise(p / 2.4), 0.5, smoothstep(1.0, 4.0, px));
        return vec3(0.085, 0.088, 0.102) * (0.75 + 0.5 * fbm(p / 60.0) + 0.12 * grain);
      }
      vec3 brick(vec2 p, float px) {
        vec2 pitch = vec2(${BRICK_PITCH_MM.x.toFixed(1)}, ${BRICK_PITCH_MM.y.toFixed(1)});
        float row = floor(p.y / pitch.y);
        vec2 q = vec2(p.x + mod(row, 2.0) * pitch.x * 0.5, p.y);
        vec2 cell = floor(q / pitch);
        vec2 f = q - cell * pitch;
        vec2 d = min(f, pitch - f);
        float inside = smoothstep(-px, px + 1.2, min(d.x, d.y) - ${(BRICK_JOINT_MM / 2).toFixed(1)});
        float tone = hash(cell + 3.0);
        vec3 clay = mix(vec3(0.36, 0.13, 0.085), vec3(0.50, 0.21, 0.13), tone);
        clay *= 0.82 + 0.36 * mix(fbm(q / 8.0), 0.5, smoothstep(2.0, 8.0, px));
        vec3 joint = vec3(0.46, 0.44, 0.40) * (0.9 + 0.2 * mix(noise(q / 3.0), 0.5, smoothstep(1.0, 4.0, px)));
        // Far away the joints are thinner than a pixel: the wall goes to the mix of clay and mortar.
        return mix(mix(joint, clay, inside), mix(joint, clay, 0.82), smoothstep(6.0, 24.0, px));
      }

      vec3 shade(int style, vec2 p, float px, vec3 glow) {
        if (style == 0) return uWall + glow;
        vec3 base = style == 1 ? plaster(p, px) : style == 2 ? brick(p, px) : darkWall(p, px);
        // The wall gives back the halo in its own colour: joints and grain show through it.
        vec3 lit = base * uDim + glow * (0.3 + 0.9 * base);
        return mix(lit, pow(lit, vec3(1.0 / 2.2)), uDirect);
      }

      void main() {
        vec2 uv = (vPos.xy - uOrigin) / uSpan;
        vec3 glow = vec3(0.0);
        if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) {
          glow = texture2D(uGlow, uv).rgb * uGain;
        }
        float px = max(fwidth(vPos.x), fwidth(vPos.y));
        vec3 color = shade(uStyle, vPos.xy, px, glow);
        if (uWipe > 0.0) {
          float x = vClip.x / vClip.w * 0.5 + 0.5;
          float edge = uWipe * 1.06 - 0.03;
          // The old wall darkens just ahead of the edge, like the shadow of a curtain.
          color *= mix(0.55, 1.0, smoothstep(0.0, 0.05, x - edge));
          if (x < edge) color = shade(uStyleNext, vPos.xy, px, glow);
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

export const WALL_GLOW_GAIN = WALL_HALO_GAIN;

/** Bare LED in the channel: a soft small disc, already in the colour of the segment. */
export function createEmitterMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uPointSize: { value: 8 } },
    vertexShader: /* glsl */ `
      attribute vec3 ledColor;
      varying vec3 vColor;
      uniform float uPointSize;
      void main() {
        vColor = ledColor;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = uPointSize * (400.0 / max(1.0, -view.z));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float g = exp(-2.2 * r2);
        gl_FragColor = vec4(vColor * g * 1.6, g);
      }
    `,
  });
}

export function parseHexColor(hex: string, target: Color): Color {
  try {
    return target.set(hex);
  } catch {
    return target.set('#ff9500');
  }
}
