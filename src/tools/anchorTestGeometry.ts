// Test coupon for the threaded-insert seats (heat-set brass inserts in the anchor holes).
// A straight stretch of housing, printed like the sign (back on the bed), with one blind seat
// per diameter to try. Markers without text: 1, 2, 3… notches on the outer edge beside each seat.
// Two ways to find the depth an insert needs:
//   'floor': the whole floor is as thick as the seat needs, the coupon prints flat;
//   'boss':  the floor stays as in the parameters and a standoff grows on the back (needs supports).
// After the seats, a stretch with wire grooves: open on the back, under the channel, one per width
// to try, each between two through holes like a jumper between two cuts of the strip. Marked with
// 1, 2, 3… notches on the other edge.
import type { Box, ErrorStatus, Manifold } from 'manifold-3d';
import { DEFAULT_PARAMS, type Params } from '../config';
import { getManifold } from '../geometry/manifold';

export type SeatMode = 'floor' | 'boss';

export interface AnchorTestParams
  extends Pick<Params, 'CHANNEL_W' | 'CHANNEL_DEPTH' | 'WALL' | 'FLOOR'> {
  /** Outer diameter of the insert over the knurls, mm. */
  INSERT_D: number;
  /** Length of the insert, mm. */
  INSERT_L: number;
  /** Diameter of the first seat, mm. */
  SEAT_D_FIRST: number;
  /** Step between one seat and the next, mm. */
  SEAT_D_STEP: number;
  SEAT_COUNT: number;
  /** Room under the insert for the plastic it pushes ahead, mm. */
  SEAT_EXTRA_DEPTH: number;
  /** Floor left between the bottom of the seat and the strip, mm. */
  SEAT_SKIN: number;
  SEAT_MODE: SeatMode;
  /** Plastic around the seat in a standoff, mm. */
  BOSS_WALL: number;
  /** Width of the first wire groove, mm. */
  GROOVE_W_FIRST: number;
  GROOVE_W_STEP: number;
  /** 0: no grooves. */
  GROOVE_COUNT: number;
  GROOVE_DEPTH: number;
  /** How much each side of the mouth closes over the wires, mm. 0: straight sides. */
  GROOVE_LIP: number;
  /** Through holes at the ends of every groove, mm. */
  GROOVE_HOLE_D: number;
}

export const ANCHOR_TEST_DEFAULTS: AnchorTestParams = {
  // A short stretch of housing is enough to try the seats: the channel of the first prints.
  CHANNEL_W: 10.4,
  CHANNEL_DEPTH: 8,
  WALL: DEFAULT_PARAMS.WALL,
  FLOOR: DEFAULT_PARAMS.FLOOR,
  // M2.5 × 4 × 3.5 brass insert.
  INSERT_D: 3.5,
  INSERT_L: 4,
  SEAT_D_FIRST: 2.9,
  SEAT_D_STEP: 0.1,
  SEAT_COUNT: 4,
  SEAT_EXTRA_DEPTH: 0.4,
  SEAT_SKIN: 0.6,
  SEAT_MODE: 'floor',
  BOSS_WALL: 2,
  GROOVE_W_FIRST: 3,
  GROOVE_W_STEP: 1,
  GROOVE_COUNT: 3,
  GROOVE_DEPTH: 2.5,
  GROOVE_LIP: 0.3,
  GROOVE_HOLE_D: 4,
};

const SEAT_PITCH = 16;
const END_MARGIN = 10;
const SEAT_SEGMENTS = 48;
const NOTCH_W = 1.4;
const NOTCH_DEPTH = 0.8;
const NOTCH_PITCH = 2.8;
const GROOVE_L = 24;
/** Height of the lips at the mouth of a groove, mm. */
const GROOVE_LIP_H = 0.6;

export interface AnchorSeat {
  /** Position along the coupon, mm. */
  x: number;
  d: number;
  /** Notches that mark it. */
  notches: number;
}

export interface WireGroove {
  /** From hole to hole along the coupon, mm. */
  x0: number;
  x1: number;
  w: number;
  notches: number;
}

export interface AnchorTestPlan {
  params: AnchorTestParams;
  seats: AnchorSeat[];
  grooves: WireGroove[];
  /** Centres of the through holes at the ends of the grooves. */
  grooveHoles: number[];
  seatDepth: number;
  /** Floor of the coupon: the one of the parameters, or thicker in 'floor' mode. */
  floor: number;
  /** Height of the standoffs on the back; 0 in 'floor' mode. */
  bossH: number;
  bossD: number;
  length: number;
  width: number;
  warnings: string[];
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

export function planAnchorTest(overrides: Partial<AnchorTestParams> = {}): AnchorTestPlan {
  const params: AnchorTestParams = { ...ANCHOR_TEST_DEFAULTS, ...overrides };
  const count = Math.max(1, Math.min(8, Math.round(params.SEAT_COUNT)));
  const seatDepth = round2(params.INSERT_L + Math.max(params.SEAT_EXTRA_DEPTH, 0));
  const needed = round2(seatDepth + Math.max(params.SEAT_SKIN, 0));
  const boss = params.SEAT_MODE === 'boss';
  const floor = boss ? params.FLOOR : Math.max(params.FLOOR, needed);
  const bossH = boss ? Math.max(0, round2(needed - params.FLOOR)) : 0;
  const seats: AnchorSeat[] = [];
  for (let i = 0; i < count; i++) {
    seats.push({
      x: END_MARGIN + i * SEAT_PITCH,
      d: round2(params.SEAT_D_FIRST + i * params.SEAT_D_STEP),
      notches: i + 1,
    });
  }
  const widest = seats[seats.length - 1]!.d;
  const bossD = round2(Math.max(widest, params.INSERT_D) + 2 * Math.max(params.BOSS_WALL, 0.8));
  const width = params.CHANNEL_W + 2 * params.WALL;
  const warnings: string[] = [];
  const grooveCount = Math.max(0, Math.min(6, Math.round(params.GROOVE_COUNT)));
  const grooves: WireGroove[] = [];
  const grooveHoles: number[] = [];
  const lastSeat = seats[seats.length - 1]!.x;
  for (let i = 0; i < grooveCount; i++) {
    const x0 = lastSeat + SEAT_PITCH + i * GROOVE_L;
    if (i === 0) grooveHoles.push(x0);
    grooveHoles.push(x0 + GROOVE_L);
    grooves.push({ x0, x1: x0 + GROOVE_L, w: round2(params.GROOVE_W_FIRST + i * params.GROOVE_W_STEP), notches: i + 1 });
  }
  if (grooveCount > 0) {
    const widestGroove = grooves[grooves.length - 1]!.w;
    if (widestGroove > params.CHANNEL_W) {
      warnings.push(`Groove ${widestGroove.toFixed(1)} mm is wider than the channel (${params.CHANNEL_W.toFixed(1)} mm): it runs under the walls.`);
    }
    if (floor - params.GROOVE_DEPTH < 1) {
      warnings.push(`Groove ${params.GROOVE_DEPTH.toFixed(1)} mm deep leaves less than 1 mm of floor under the strip.`);
    }
  }
  if (!boss && floor > params.FLOOR) {
    warnings.push(
      `A ${params.INSERT_L} mm insert needs a ${floor.toFixed(1)} mm floor: the sign uses ${params.FLOOR.toFixed(1)} mm.`,
    );
  }
  if (boss && bossH > 0) {
    warnings.push(`Standoffs ${bossH.toFixed(1)} mm tall on the back: the part needs supports under the floor.`);
  }
  if (widest >= params.INSERT_D) {
    warnings.push(`Seat ${widest.toFixed(1)} mm is not smaller than the insert (${params.INSERT_D} mm): it will not grip.`);
  }
  if (widest + 1.6 > width) {
    warnings.push(`Seat ${widest.toFixed(1)} mm leaves less than 0.8 mm of floor on each side.`);
  }
  return {
    params,
    seats,
    seatDepth,
    floor,
    bossH,
    bossD,
    grooves,
    grooveHoles,
    length: grooveCount > 0 ? grooveHoles[grooveHoles.length - 1]! + END_MARGIN : 2 * END_MARGIN + (count - 1) * SEAT_PITCH,
    width,
    warnings,
  };
}

export interface AnchorTestResult {
  /** To be freed with `delete()` by the caller. */
  manifold: Manifold;
  status: ErrorStatus;
  bounds: Box;
  genus: number;
  plan: AnchorTestPlan;
}

/**
 * The coupon, in the frame of the sign: back of the floor at z = 0, channel open towards +z,
 * seats blind from the back (from the back of the standoff when there is one).
 */
export async function buildAnchorTest(overrides: Partial<AnchorTestParams> = {}): Promise<AnchorTestResult> {
  const wasm = await getManifold();
  const { Manifold } = wasm;
  const plan = planAnchorTest(overrides);
  const { params: p, floor, bossH, bossD, length, width } = plan;
  const trash: Manifold[] = [];
  const keep = (m: Manifold): Manifold => {
    trash.push(m);
    return m;
  };
  try {
    const height = floor + p.CHANNEL_DEPTH;
    let body = keep(Manifold.cube([length, width, height]).translate([0, -width / 2, 0]));
    // Channel open at both ends, as wide as the strip needs.
    const channel = keep(
      Manifold.cube([length + 2, p.CHANNEL_W, p.CHANNEL_DEPTH + 1]).translate([-1, -p.CHANNEL_W / 2, floor]),
    );
    body = keep(body.subtract(channel));
    if (bossH > 0) {
      const bosses = plan.seats.map((s) =>
        keep(Manifold.cylinder(bossH + 0.1, bossD / 2, bossD / 2, SEAT_SEGMENTS).translate([s.x, 0, -bossH])),
      );
      body = keep(Manifold.union([body, ...bosses]));
    }
    const cuts: Manifold[] = [];
    for (const s of plan.seats) {
      cuts.push(
        keep(
          Manifold.cylinder(plan.seatDepth + 0.1, s.d / 2, s.d / 2, SEAT_SEGMENTS).translate([s.x, 0, -bossH - 0.1]),
        ),
      );
      const span = (s.notches - 1) * NOTCH_PITCH;
      for (let k = 0; k < s.notches; k++) {
        const nx = s.x - span / 2 + k * NOTCH_PITCH - NOTCH_W / 2;
        cuts.push(
          keep(Manifold.cube([NOTCH_W, NOTCH_DEPTH + 1, height + 2]).translate([nx, width / 2 - NOTCH_DEPTH, -1])),
        );
      }
    }
    for (const g of plan.grooves) {
      const mouth = Math.max(g.w - 2 * Math.max(p.GROOVE_LIP, 0), 0.4);
      cuts.push(
        keep(Manifold.cube([g.x1 - g.x0, g.w, p.GROOVE_DEPTH - GROOVE_LIP_H]).translate([g.x0, -g.w / 2, GROOVE_LIP_H])),
        keep(Manifold.cube([g.x1 - g.x0, mouth, GROOVE_LIP_H + 0.2]).translate([g.x0, -mouth / 2, -0.1])),
      );
      const span = (g.notches - 1) * NOTCH_PITCH;
      const mid = (g.x0 + g.x1) / 2;
      for (let k = 0; k < g.notches; k++) {
        const nx = mid - span / 2 + k * NOTCH_PITCH - NOTCH_W / 2;
        cuts.push(keep(Manifold.cube([NOTCH_W, NOTCH_DEPTH + 1, height + 2]).translate([nx, -width / 2 - 1, -1])));
      }
    }
    for (const x of plan.grooveHoles) {
      const r = p.GROOVE_HOLE_D / 2;
      cuts.push(keep(Manifold.cylinder(floor + 2, r, r, SEAT_SEGMENTS).translate([x, 0, -1])));
    }
    const manifold = body.subtract(keep(Manifold.union(cuts)));
    return { manifold, status: manifold.status(), bounds: manifold.boundingBox(), genus: manifold.genus(), plan };
  } finally {
    for (const m of trash) m.delete();
  }
}
