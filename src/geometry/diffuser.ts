// Diffuser on top of the channel (SPEC §3): a plate DIFFUSER_T thick, the channel minus
// DIFFUSER_CLEARANCE, flush with the top edge. With DIFFUSER_LEDGE the housing passes the wider seat
// instead of the channel, and the plate rests on its step. With DIFFUSER_SKIRT_T a thin skirt goes down
// from the plate along the right wall of every path (DIN → DOUT): the strip stands on the left wall,
// LEDs towards the skirt, which printed white is the reflector.
import type { CrossSection, Manifold, ManifoldToplevel, Vec2 } from 'manifold-3d';
import { totalHeight, type Params } from '../config';

const ROUND_SEGMENTS = 32;
/** The skirt stops this much above the floor: the plate rests on the step, not on the skirt. */
export const SKIRT_FLOOR_GAP = 0.3;
/** The right-side band reaches this far past the wall, mm: it takes the whole skirt, not the next channel. */
const SIDE_REACH_EXTRA = 0.3;

export function diffuserSection(
  channel: CrossSection,
  clearance: number,
): CrossSection {
  if (!(clearance > 0)) return channel;
  return channel.offset(-clearance, 'Round', 2, ROUND_SEGMENTS);
}

/** Where the skirt goes: the channel it hangs in and the centrelines it runs along, DIN → DOUT. */
export interface SkirtRequest {
  channel: CrossSection;
  lines: readonly (readonly Vec2[])[];
}

const signedArea = (poly: readonly Vec2[]): number => {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area / 2;
};

const ccw = (poly: Vec2[]): Vec2[] => (signedArea(poly) < 0 ? poly.reverse() : poly);

/**
 * Plan region on the right of a line, from the centreline to `reach`: one quad per chord and a wedge at
 * every vertex, all wound the same way, so a tight curve folds onto itself without leaving holes.
 */
export function rightSidePolygons(line: readonly Vec2[], reach: number): Vec2[][] {
  const polys: Vec2[][] = [];
  const normals: (Vec2 | null)[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) {
      normals.push(null);
      continue;
    }
    // Right of the direction of travel.
    const n: Vec2 = [((b[1] - a[1]) / len) * reach, (-(b[0] - a[0]) / len) * reach];
    normals.push(n);
    polys.push(ccw([a, b, [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]]));
  }
  let prev: Vec2 | null = null;
  for (let i = 0; i < normals.length; i++) {
    const n = normals[i];
    if (!n) continue;
    if (prev) {
      const at = line[i]!;
      const wedge: Vec2[] = [at, [at[0] + prev[0], at[1] + prev[1]], [at[0] + n[0], at[1] + n[1]]];
      if (Math.abs(signedArea(wedge)) > 1e-9) polys.push(ccw(wedge));
    }
    prev = n;
  }
  return polys;
}

/** Fewer points on the same line, within `tolerance` mm (Douglas–Peucker). */
function thinned(line: readonly Vec2[], tolerance: number): Vec2[] {
  if (line.length <= 2) return [...line];
  const keepPoint = new Uint8Array(line.length);
  keepPoint[0] = 1;
  keepPoint[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [from, to] = stack.pop()!;
    const a = line[from]!;
    const b = line[to]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let worst = -1;
    let far = tolerance;
    for (let i = from + 1; i < to; i++) {
      const q = line[i]!;
      const d =
        len < 1e-9
          ? Math.hypot(q[0] - a[0], q[1] - a[1])
          : Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / len;
      if (d > far) {
        far = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keepPoint[worst] = 1;
      stack.push([from, worst], [worst, to]);
    }
  }
  return line.filter((_, i) => keepPoint[i] === 1);
}

/** The skirt in plan: the band `thickness` wide along the walls of `inner`, on the right of the lines. */
function skirtBand(
  wasm: ManifoldToplevel,
  inner: CrossSection,
  lines: readonly (readonly Vec2[])[],
  thickness: number,
  reach: number,
): CrossSection {
  const { CrossSection } = wasm;
  const core = inner.offset(-thickness, 'Round', 2, ROUND_SEGMENTS);
  const ring = inner.subtract(core);
  core.delete();
  const polys = lines.flatMap((line) => rightSidePolygons(thinned(line, 0.02), reach));
  const side = new CrossSection(polys, 'Positive');
  const band = ring.intersect(side);
  ring.delete();
  side.delete();
  return band;
}

/** Solid of the diffuser. It does not free `channel` nor the sections of `skirt`. */
export function buildDiffuser(
  wasm: ManifoldToplevel,
  channel: CrossSection,
  p: Pick<Params, 'DIFFUSER_T' | 'DIFFUSER_CLEARANCE' | 'FLOOR' | 'CHANNEL_DEPTH'> &
    Partial<Pick<Params, 'DIFFUSER_SKIRT_T' | 'CHANNEL_W'>>,
  skirt?: SkirtRequest,
): Manifold {
  const { Manifold } = wasm;
  const thickness = Math.max(p.DIFFUSER_T, 0);
  if (thickness <= 0) return Manifold.cube([0, 0, 0]);
  const section = diffuserSection(channel, p.DIFFUSER_CLEARANCE);
  const flat = section.extrude(thickness);
  const plate = flat.translate([0, 0, totalHeight(p) - thickness]);
  if (plate !== flat) flat.delete();
  if (section !== channel) section.delete();

  const skirtT = Math.max(p.DIFFUSER_SKIRT_T ?? 0, 0);
  const skirtH = p.CHANNEL_DEPTH - thickness - SKIRT_FLOOR_GAP;
  if (!skirt || !(skirtT > 0) || !(skirtH > 0) || skirt.lines.length === 0) return plate;

  const inner = diffuserSection(skirt.channel, p.DIFFUSER_CLEARANCE);
  const reach = (p.CHANNEL_W ?? 0) / 2 + SIDE_REACH_EXTRA;
  const band = skirtBand(wasm, inner, skirt.lines, skirtT, reach);
  if (inner !== skirt.channel) inner.delete();
  if (band.area() <= 1e-6) {
    band.delete();
    return plate;
  }
  // 0.01 into the plate: one solid, not two touching ones.
  const raw = band.extrude(skirtH + 0.01);
  band.delete();
  const wall = raw.translate([0, 0, p.FLOOR + SKIRT_FLOOR_GAP]);
  if (wall !== raw) raw.delete();
  const whole = Manifold.union([plate, wall]);
  plate.delete();
  wall.delete();
  return whole;
}
