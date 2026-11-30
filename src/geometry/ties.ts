// Ties (SPEC §5 "Ties"): what holds the strip on the wall of the channel.
// The strip stands on the left wall (DIN → DOUT) and its glue alone does not keep it there. A tie is a
// wire, or a nylon thread, that comes up through the floor in front of the strip, crosses it between two
// LEDs, goes over its top through a notch in the wall and back down through a hole inside the wall. Both
// ends are twisted in a recess under the floor. Tried on the bend test (29 November 2026), where rail,
// wedge and catches did not work.
// For each tie: a hole TIE_HOLE_D through the floor, the same hole down the middle of the wall, a notch in
// the top of the wall over the strip and a recess under the floor from one hole to the other.
// All holes are vertical, so they print clean.
import type { Manifold, ManifoldToplevel, Vec2 } from 'manifold-3d';
import { totalHeight, type Params } from '../config';

/** Air between the face of the strip and the wire, mm. */
export const TIE_GAP = 0.4;
/** Recess for the knot under the floor: depth and length along the path, mm. */
export const TIE_RECESS = { depth: 1.5, along: 3 } as const;
/** Plastic left around a tie hole, mm: one perimeter. */
export const TIE_EDGE = 0.3;
/** Floor left between a tie and the opening at the end of the strip, mm. */
export const TIE_END_CLEAR = 4;
/** Two ties are never closer than this, hole to hole, mm. */
export const TIE_APART = 1.5;
/** A tie that cannot stay where it falls moves along the path, at most this far, in steps of TIE_SHIFT_STEP. */
const TIE_SHIFT_MAX = 12;
const TIE_SHIFT_STEP = 2;
const TIE_SEGMENTS = 12;

export type TieParams = Pick<
  Params,
  'CHANNEL_W' | 'CHANNEL_DEPTH' | 'WALL' | 'FLOOR' | 'STRIP_W' | 'STRIP_T' | 'TIE_HOLE_D' | 'TIE_PITCH'
>;

export interface Tie {
  segmentId: number;
  /** Hole through the floor, in front of the strip. */
  x: number;
  y: number;
  /** Hole down the wall, behind the strip. */
  wx: number;
  wy: number;
  /** Direction of the path there. */
  tangent: [number, number];
  d: number;
}

const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const scale = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k];
const left = (v: Vec2): Vec2 => [-v[1], v[0]];
const unit = (a: Vec2): Vec2 => {
  const n = Math.hypot(a[0], a[1]);
  return n < 1e-9 ? [1, 0] : [a[0] / n, a[1] / n];
};

/** Diameter of the tie holes: 0 if there are none, or if the wall is too thin to take one. */
export function tieHoleD(p: Pick<Params, 'TIE_HOLE_D' | 'TIE_PITCH' | 'WALL'>): number {
  const d = p.TIE_HOLE_D;
  if (!(d > 0) || !(p.TIE_PITCH > 0)) return 0;
  return p.WALL - d >= 2 * TIE_EDGE - 1e-9 ? d : 0;
}

/** Why the ties asked for are not there. */
export function tieWarnings(p: Pick<Params, 'TIE_HOLE_D' | 'TIE_PITCH' | 'WALL'>): string[] {
  if (!(p.TIE_HOLE_D > 0) || !(p.TIE_PITCH > 0) || tieHoleD(p) > 0) return [];
  return [`TIE_HOLE_D ${p.TIE_HOLE_D} mm does not fit in a ${p.WALL} mm wall: no ties.`];
}

/** How far left of the centreline the two holes of a tie are, mm. */
export function tieOffsets(p: Pick<Params, 'CHANNEL_W' | 'WALL' | 'STRIP_T' | 'TIE_HOLE_D'>): { floor: number; wall: number } {
  const half = p.CHANNEL_W / 2;
  const d = p.TIE_HOLE_D;
  // In front of the strip, but never past the middle of the channel plus its own radius.
  const floor = Math.max(half - (Math.max(p.STRIP_T, 0) + TIE_GAP + d / 2), -(half - d / 2 - TIE_EDGE));
  return { floor, wall: half + p.WALL / 2 };
}

/**
 * Where along a stretch `length` long the ties are wanted: one at each end of what is left after
 * `endClear`, the others in between at equal distances, close to `pitch`. One in the middle if the
 * stretch is short; none if not even that fits.
 */
export function tieTargets(length: number, endClear: number, pitch: number): number[] {
  const usable = length - 2 * endClear;
  if (!(pitch > 0) || usable < 0) return [];
  if (usable < pitch / 2) return [length / 2];
  const count = Math.max(1, Math.round(usable / pitch));
  return Array.from({ length: count + 1 }, (_, k) => endClear + (usable * k) / count);
}

function locate(points: readonly Vec2[], at: readonly number[], s: number): Vec2 {
  const total = at[at.length - 1]!;
  const clamped = Math.min(Math.max(s, 0), total);
  let i = 1;
  while (i < points.length - 1 && at[i]! < clamped) i++;
  const a = points[i - 1]!;
  const b = points[i]!;
  const span = at[i]! - at[i - 1]!;
  return add(a, scale(sub(b, a), span > 1e-9 ? (clamped - at[i - 1]!) / span : 0));
}

/**
 * Ties of one path. `ok` says whether a tie can stay where it falls (walls, openings, seats, other
 * ties); one that cannot moves along the path to the nearest place where it can, or is left out.
 */
export function placeTies(
  line: readonly Vec2[],
  segmentId: number,
  p: TieParams,
  opts: { endClear: number; ok: (tie: Tie) => boolean },
): Tie[] {
  const d = tieHoleD(p);
  if (!(d > 0) || line.length < 2) return [];
  const at: number[] = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  const total = at[at.length - 1]!;
  const offsets = tieOffsets(p);
  const tieAt = (s: number): Tie => {
    const c = locate(line, at, s);
    // Over 2 mm: a chord of a few hundredths does not turn the tie.
    const tangent = unit(sub(locate(line, at, s + 1), locate(line, at, s - 1)));
    const n = left(tangent);
    const f = add(c, scale(n, offsets.floor));
    const w = add(c, scale(n, offsets.wall));
    return { segmentId, x: f[0], y: f[1], wx: w[0], wy: w[1], tangent: [tangent[0], tangent[1]], d };
  };
  const targets = tieTargets(total, opts.endClear, p.TIE_PITCH);
  const reach = Math.min(TIE_SHIFT_MAX, p.TIE_PITCH / 3);
  const lo = Math.min(opts.endClear, total / 2);
  const hi = Math.max(total - opts.endClear, total / 2);
  const placed: Tie[] = [];
  for (const target of targets) {
    for (let k = 0; k * TIE_SHIFT_STEP <= reach + 1e-9; k++) {
      let found: Tie | null = null;
      for (const s of k === 0 ? [target] : [target - k * TIE_SHIFT_STEP, target + k * TIE_SHIFT_STEP]) {
        if (s < lo - 1e-6 || s > hi + 1e-6) continue;
        const tie = tieAt(s);
        if (!apart(tie, placed, d) || !opts.ok(tie)) continue;
        found = tie;
        break;
      }
      if (found) {
        placed.push(found);
        break;
      }
    }
  }
  return placed;
}

/** No hole of `tie` closer than TIE_APART to a hole of the others, or to their recess. */
export function apart(tie: Tie, others: readonly Tie[], d: number): boolean {
  const min = d + Math.max(TIE_APART, TIE_RECESS.along - d);
  for (const o of others) {
    for (const [ax, ay] of [[tie.x, tie.y], [tie.wx, tie.wy]] as const) {
      if (distToSegment(ax, ay, o.x, o.y, o.wx, o.wy) < min) return false;
    }
    for (const [bx, by] of [[o.x, o.y], [o.wx, o.wy]] as const) {
      if (distToSegment(bx, by, tie.x, tie.y, tie.wx, tie.wy) < min) return false;
    }
  }
  return true;
}

export function distToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 < 1e-18 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2));
  return Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
}

/** Distance from (x, y) to the nearest edge of `polys`, mm. Infinity without polygons. */
export function distToRings(polys: readonly (readonly (readonly [number, number])[])[], x: number, y: number): number {
  let best = Infinity;
  for (const poly of polys) {
    const n = poly.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = poly[j]!;
      const b = poly[i]!;
      const dist = distToSegment(x, y, a[0], a[1], b[0], b[1]);
      if (dist < best) best = dist;
    }
  }
  return best;
}

function circle(c: Vec2, r: number): Vec2[] {
  return Array.from({ length: TIE_SEGMENTS }, (_, k): Vec2 => {
    const a = (2 * Math.PI * k) / TIE_SEGMENTS;
    return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
  });
}

/** Counter-clockwise rectangle: `along` wide on the tangent, from n0 to n1 on the normal. */
function rect(c: Vec2, t: Vec2, n: Vec2, along: number, n0: number, n1: number): Vec2[] {
  const h = scale(t, along / 2);
  const a = add(c, scale(n, Math.min(n0, n1)));
  const b = add(c, scale(n, Math.max(n0, n1)));
  // t × n = +1: a − h, a + h, b + h, b − h goes round counter-clockwise.
  return [sub(a, h), add(a, h), add(b, h), sub(b, h)];
}

/**
 * What the ties take out of the housing: four solids, however many the ties. The floor holes stop just
 * above the floor, the wall holes go from the back to the top of the wall; the notches open the top of the
 * wall over the strip; the recesses join the two holes under the floor.
 */
export function tieCutSolids(wasm: ManifoldToplevel, ties: readonly Tie[], p: TieParams): Manifold[] {
  if (ties.length === 0) return [];
  const { CrossSection } = wasm;
  const top = totalHeight(p);
  const half = p.CHANNEL_W / 2;
  const offsets = tieOffsets(p);
  const recess = Math.min(TIE_RECESS.depth, Math.max(p.FLOOR - 1.5, 0));
  const notchFrom = Math.min(p.FLOOR + p.STRIP_W + 0.3, top - 1);
  const floorHoles: Vec2[][] = [];
  const wallHoles: Vec2[][] = [];
  const notches: Vec2[][] = [];
  const recesses: Vec2[][] = [];
  for (const tie of ties) {
    const t: Vec2 = [tie.tangent[0], tie.tangent[1]];
    const n = left(t);
    const c = sub([tie.x, tie.y], scale(n, offsets.floor));
    floorHoles.push(circle([tie.x, tie.y], tie.d / 2));
    wallHoles.push(circle([tie.wx, tie.wy], tie.d / 2));
    notches.push(rect(c, t, n, tie.d, half - 0.5, offsets.wall));
    recesses.push(rect(c, t, n, TIE_RECESS.along, offsets.floor - tie.d / 2, offsets.wall + tie.d / 2));
  }
  const prism = (polys: Vec2[][], z0: number, z1: number): Manifold => {
    const section = new CrossSection(polys, 'NonZero');
    const extruded = section.extrude(z1 - z0);
    section.delete();
    const placed = extruded.translate([0, 0, z0]);
    if (placed !== extruded) extruded.delete();
    return placed;
  };
  const cuts = [prism(floorHoles, -1, p.FLOOR + 1), prism(wallHoles, -1, top + 1), prism(notches, notchFrom, top + 1)];
  if (recess > 0) cuts.push(prism(recesses, -1, recess));
  return cuts;
}
