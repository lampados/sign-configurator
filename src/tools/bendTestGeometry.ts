// Geometry of the test parts for R_MIN / HINGE_MAX_DEG (SPEC §2).
// Part A (arcs): an S of alternating 180° arcs, channel widened by the sagitta s = P²/(8R).
// Part B (corners): zig-zag of straights 3·HINGE_PITCH long with sharp corners.
// Part D (tilt): four R10 arcs, 40 mm straights, floor rotated about the tangent.
// Part E (joints): corners 90°, 90°, 120° with a CORNER_POCKET. In the sample only.
// Strip mount "wall" (parts A and B only): the strip stands on a channel wall and bends the way it rolls
// on its reel, so the channel keeps its nominal width everywhere and a round hole replaces each wire slot.
// The wall mount also gives a diffuser: a plate resting on a step of the housing (DIFFUSER_LEDGE), with a
// skirt that goes down along the wall facing the LEDs. Printed in white it is the reflector, so the
// housing stays in one colour.
// The wall mount can also hold the strip with a rail: short teeth rising from the floor, one strip
// thickness away from the wall the strip stands on. The foot of the strip slides between wall and
// teeth, so on a bend it is held by the part and not only by its adhesive. The teeth are along both
// walls, so the strip can go on either, and only where the path bends: on a straight the adhesive is
// enough. They stay off the corners and the wire holes.
// The foot is not enough when the top of the strip comes off the wall. A strip standing upright cannot
// be caught from the wall: its top moves inwards and down, never up against a catch. So the strip
// leans back (STRIP_LEAN): the wall has a wedge, thick at the floor, the foot of the strip stands away
// from the wall behind the teeth and its top rests on the wall under a small catch. To come off, the
// top would first have to rise. The LEDs look a little up, towards the diffuser.
// The diffuser is a plain plate: no skirt, and its teeth (DIFFUSER_TEETH_H) are off, they cast shadows.
// Printed and tried on 29 November 2026, rail, wedge and catches did not work: they are off by default
// (RAIL_H, STRIP_LEAN, CATCH_OUT 0). What holds the strip where it leaves a bend is a tie: a wire, or
// a nylon thread, that comes up through the floor in front of the strip, crosses it between two LEDs,
// goes over its top through a notch in the wall and back down through a hole inside the wall. Both
// ends are twisted in a recess under the floor: nothing shows from the front or the sides.
// Markers without text: through holes in the floor before every bend, notches on the outer edge.
// As in the sign: DIN/DOUT wire slots over the whole end of the channel (holes.ts).
import type { Box, CrossSection, ErrorStatus, Manifold, ManifoldToplevel, Vec2, Vec3 } from 'manifold-3d';
import { COB_5MM, resolveParams, type Params, totalHeight } from '../config';

/**
 * The test parts were designed for the COB strip lying on the floor, bending sideways at its notches
 * (10 mm hinges, 40° each). They keep those measurements: the configurator has moved to the strip
 * standing on the wall, the kit still lets both be printed and compared.
 */
const DEFAULT_PARAMS = resolveParams({
  STRIP_ID: COB_5MM.id,
  CHANNEL_W: 5.4,
  CHANNEL_DEPTH: 8,
  HINGE_PITCH: 10,
  HINGE_MAX_DEG: 40,
  WIRE_SLOT_W: 5.4,
  WIRE_HOLE_D: 8,
  CONNECTOR_L: 0,
  CONNECTOR_W: 0,
  FLOOR: 4,
});
import { planChamfer, profiledBody, type ChamferPlan } from '../geometry/edgeProfile';
import {
  lipChamferSolid,
  wireHoleD,
  wireHoleSection,
  wireSlotCuts,
  wireSlotSection,
  type SlotEnd,
} from '../geometry/holes';
import { getManifold } from '../geometry/manifold';

export type BendTestKind = 'arcs' | 'corners' | 'bank' | 'joints';

/**
 * Where the strip sits. `floor`: flat on the floor, it has to bend edgewise to follow a curve.
 * `wall`: standing on a wall, LEDs facing the opposite wall, it bends on its easy axis.
 */
export type StripMount = 'floor' | 'wall';

/** Parts that exist with each mount: tilt (D) and corner pockets (E) only make sense on the floor. */
export const MOUNT_KINDS: Readonly<Record<StripMount, readonly BendTestKind[]>> = {
  floor: ['arcs', 'corners', 'bank', 'joints'],
  wall: ['arcs', 'corners'],
};

/** Wall mount: air above the standing strip, below the diffuser, mm. */
export const WALL_MOUNT_HEADROOM = 2;
/** Wall mount: narrowest channel a finger can still press the strip into, mm. */
export const WALL_MOUNT_MIN_W = 10;

/** Wall mount: step the diffuser rests on, mm. Wider than a print tolerance, narrower than the wall. */
export const WALL_DIFFUSER_LEDGE = 1.0;
/** Wall mount: skirt of the diffuser when it has one, two 0.4 mm perimeters. Off by default in the kit. */
export const WALL_DIFFUSER_SKIRT_T = 0.8;

/** Channel that suits a strip `stripW` wide standing on the wall. */
export function wallMountChannel(stripW: number, channelW: number): { CHANNEL_W: number; CHANNEL_DEPTH: number } {
  return {
    CHANNEL_W: Math.max(channelW, WALL_MOUNT_MIN_W),
    CHANNEL_DEPTH: Math.round((stripW + WALL_MOUNT_HEADROOM + DEFAULT_PARAMS.DIFFUSER_T) * 10) / 10,
  };
}

/**
 * Wall mount: the rail that holds the foot of the strip (mm). The teeth are low, so that they stay
 * under the LEDs of a 10 mm strip, and thick enough to print as three perimeters.
 */
export const WALL_RAIL = {
  RAIL_H: 0,
  RAIL_T: 1.0,
  RAIL_GAP: 0.3,
  RAIL_L: 6,
  RAIL_PITCH: 8,
  RAIL_STRAIGHT_PITCH: 0,
  RAIL_SIDES: 'both',
  DIFFUSER_TEETH_H: 0,
  STRIP_LEAN: 0,
  CATCH_OUT: 0,
  CATCH_H: 0.8,
  CATCH_GAP: 0,
  TIE_HOLE_D: 1.2,
} as const satisfies RailParams;
/** A tie: how far from the bend along the straight, the air between strip and wire, the recess for the knot. */
const TIE_OFF_BEND = 5;
const TIE_GAP = 0.4;
const TIE_RECESS = { depth: 1.5, along: 3 } as const;
/** The strip never leans more than this, degrees: beyond it does not follow a bend. */
export const STRIP_LEAN_MAX = 30;
/** Height of a slice of the wedge, mm: two 0.2 mm layers. */
const WEDGE_STEP = 0.4;

/**
 * The leaning strip, seen across the channel. `foot`: how far from the wall its back stands on the
 * floor (the thickness of the wedge there). `top`: height of its top edge above the floor. `thick`:
 * its thickness measured along the floor. `rise`: how much the top edge has to rise to get out from
 * under a catch CATCH_OUT deep: that is all that locks it, apart from the adhesive.
 */
export function leanGeometry(
  p: Pick<BendTestParams, 'STRIP_W' | 'STRIP_T'> & Partial<Pick<BendTestParams, 'STRIP_LEAN' | 'CATCH_OUT'>>,
): { foot: number; top: number; thick: number; rise: number } {
  const a = (Math.min(Math.max(p.STRIP_LEAN ?? 0, 0), STRIP_LEAN_MAX) * Math.PI) / 180;
  const foot = p.STRIP_W * Math.sin(a);
  const top = p.STRIP_W * Math.cos(a);
  const out = Math.min(Math.max(p.CATCH_OUT ?? 0, 0), foot);
  return { foot, top, thick: p.STRIP_T / Math.cos(a), rise: Math.sqrt(p.STRIP_W ** 2 - (foot - out) ** 2) - top };
}
/** Teeth never taller than this share of the strip: above it they shade the LEDs. */
export const RAIL_MAX_SHARE = 0.3;
/** Height of the teeth that suits a strip `stripW` wide: a quarter of it, RAIL_H at most. */
export function wallRailHeight(stripW: number): number {
  return Math.min(2.5, Math.round(stripW * 2.5) / 10);
}
/** How far the teeth of the diffuser go down over a strip `stripW` wide: a quarter of it, 1.5 mm at most. */
export function wallDiffuserTeethHeight(stripW: number): number {
  return Math.min(1.5, Math.round(stripW * 2.5) / 10);
}
/** Under this radius the path is a bend, with a tooth every RAIL_PITCH: there the strip pulls away. */
export const RAIL_TIGHT_RADIUS = 60;
/** A change of direction of more than this at one point of the path is a corner: no tooth on it. */
const RAIL_CORNER_DEG = 15;

/** Wall mount: what does not fit, in words. Empty with the strip on the floor. */
export function mountWarnings(
  mount: StripMount,
  p: Pick<BendTestParams, 'CHANNEL_W' | 'CHANNEL_DEPTH' | 'STRIP_W' | 'STRIP_T'> &
    Partial<Pick<BendTestParams, 'WALL' | 'DIFFUSER_T' | 'DIFFUSER_LEDGE' | 'DIFFUSER_CLEARANCE' | 'DIFFUSER_SKIRT_T'>> &
    Partial<RailParams>,
): string[] {
  if (mount !== 'wall') return [];
  const out: string[] = [];
  const plate = Math.max(p.DIFFUSER_T ?? 0, 0);
  const room = p.CHANNEL_DEPTH - plate;
  if (room < p.STRIP_W) {
    out.push(
      plate > 0
        ? `Channel ${p.CHANNEL_DEPTH} mm deep: under the ${plate} mm diffuser the ${p.STRIP_W} mm strip on the wall does not fit.`
        : `Channel ${p.CHANNEL_DEPTH} mm deep: the ${p.STRIP_W} mm strip standing on the wall sticks out.`,
    );
  }
  const skirt = plate > 0 ? Math.max(p.DIFFUSER_SKIRT_T ?? 0, 0) + Math.max(p.DIFFUSER_CLEARANCE ?? 0, 0) : 0;
  if (p.CHANNEL_W - skirt < p.STRIP_T) {
    out.push(`Channel ${p.CHANNEL_W} mm wide: no room for the ${p.STRIP_T} mm strip on the wall next to the skirt.`);
  }
  const ledge = Math.max(p.DIFFUSER_LEDGE ?? 0, 0);
  if (plate > 0 && !(ledge > 0)) {
    out.push('DIFFUSER_LEDGE 0: on the side without skirt nothing holds the diffuser, it can tip into the channel.');
  }
  if (plate > 0 && p.WALL !== undefined && p.WALL - ledge < MIN_SEAT_WALL) {
    out.push(`DIFFUSER_LEDGE ${ledge} mm leaves ${(p.WALL - ledge).toFixed(1)} mm of wall around the diffuser.`);
  }
  const railH = Math.max(p.RAIL_H ?? 0, 0);
  if (railH > 0) {
    const railT = Math.max(p.RAIL_T ?? WALL_RAIL.RAIL_T, 0);
    const lean = leanGeometry(p);
    const slot = lean.foot + lean.thick + Math.max(p.RAIL_GAP ?? WALL_RAIL.RAIL_GAP, 0);
    const sides = p.RAIL_SIDES ?? WALL_RAIL.RAIL_SIDES;
    // Teeth on the right wall: the skirt goes down in their slot. Without them it stands in the open.
    const onRight = sides !== 'left';
    const taken = (sides === 'both' ? 2 : 1) * (slot + railT) + (onRight && sides !== 'both' ? p.STRIP_T : 0) + (onRight ? 0 : skirt);
    // Teeth on both walls must stay apart; with one wall only, a finger must still reach the floor.
    if (p.CHANNEL_W - taken < (sides === 'both' ? 1 : 2)) {
      out.push(`Channel ${p.CHANNEL_W} mm wide: strip, rail and skirt take ${taken.toFixed(1)} mm, the strip cannot be pressed in.`);
    }
    if (onRight && skirt > slot + 1e-9) {
      out.push(`The skirt of the diffuser needs ${skirt.toFixed(2)} mm along the right wall, the teeth leave ${slot.toFixed(2)} mm: it does not go down.`);
    }
    if (railH > p.STRIP_W * RAIL_MAX_SHARE + 1e-9) {
      out.push(`RAIL_H ${railH} mm: the teeth cover the LEDs of a strip ${p.STRIP_W} mm wide.`);
    }
    if (railT < 0.8) out.push(`RAIL_T ${railT} mm: thinner than two perimeters, the teeth snap.`);
  }
  const tieD = Math.max(p.TIE_HOLE_D ?? 0, 0);
  if (tieD > 0 && p.WALL !== undefined && p.WALL - tieD < 0.9) {
    out.push(`TIE_HOLE_D ${tieD} mm in a ${p.WALL} mm wall leaves ${((p.WALL - tieD) / 2).toFixed(1)} mm on each side of the hole.`);
  }
  const leanDeg = Math.max(p.STRIP_LEAN ?? 0, 0);
  if (leanDeg > 20) out.push(`STRIP_LEAN ${leanDeg}°: a strip leaning this much rides up or down on a bend.`);
  const catchOut = Math.max(p.CATCH_OUT ?? 0, 0);
  if (catchOut > 0) {
    const lean = leanGeometry(p);
    const catchTop = lean.top + (p.CATCH_GAP ?? 0) + Math.max(p.CATCH_H ?? WALL_RAIL.CATCH_H, 0);
    if (catchTop > room + 1e-9) out.push('The catches reach the diffuser: the channel is too shallow for them.');
    if (!(leanDeg > 0)) out.push('STRIP_LEAN 0: a catch does not hold a strip that stands upright.');
    else if (lean.rise - (p.CATCH_GAP ?? 0) < 0.05) {
      out.push(`The catches hold the strip by ${(lean.rise - (p.CATCH_GAP ?? 0)).toFixed(2)} mm only: more STRIP_LEAN or CATCH_OUT, or less CATCH_GAP.`);
    }
  }
  const over = plate > 0 ? Math.max(p.DIFFUSER_TEETH_H ?? 0, 0) : 0;
  if (over > p.STRIP_W * RAIL_MAX_SHARE + 1e-9) {
    out.push(`DIFFUSER_TEETH_H ${over} mm: the teeth of the diffuser cover the LEDs of a strip ${p.STRIP_W} mm wide.`);
  }
  if (over > 0 && room < p.STRIP_W) {
    out.push('The teeth of the diffuser land on the strip: the channel is too shallow for it.');
  }
  return out;
}

/** Thinnest wall left beside the seat of the diffuser before a warning, mm. */
const MIN_SEAT_WALL = 0.8;
/** The skirt stops this much above the floor: the plate rests on the step, not on the skirt. */
export const SKIRT_FLOOR_GAP = 0.3;

export const BEND_RADII: readonly number[] = [40, 25, 15, 10, 7];
export const BEND_ANGLES_DEG: readonly number[] = [30, 45, 60, 75, 90];
export const BANK_DEGS: readonly number[] = [0, 20, 35, 50];
export const BANK_RADIUS = 10;
export const BANK_STRAIGHT = 40;
const BANK_SWEEP_DEG = 90;
export const JOINT_ANGLES_DEG: readonly number[] = [90, 90, 120];
export const JOINT_STRAIGHT = 40;
/** Channel tolerance variants: the one in use and one wider by this step, mm. */
export const VARIANT_STEP = 0.4;

/** The two widths of the variants: the channel of the parameters and +VARIANT_STEP. */
export function variantWidths(channelW: number): number[] {
  return [channelW, Math.round((channelW + VARIANT_STEP) * 100) / 100];
}

const ARC_STRAIGHT = 30;
const ARC_SWEEP_DEG = 180;
/** Part B: direction of the first stretch, chosen so that the zig-zag advances along +X. */
const CORNER_START_DEG = -15;
/** Maximum chord-to-arc deviation of the central polyline. */
const ARC_TOLERANCE = 0.005;

const MARK_HOLE_D = 2;
/** Distance from the start of the bend to the centre of the first hole, along the preceding straight. */
const MARK_HOLE_FIRST = 2.5;
const MARK_HOLE_PITCH = 4;
const MARK_HOLE_SEGMENTS = 24;

const NOTCH_W = 1.6;
const NOTCH_DEPTH = 1.0;
const NOTCH_FIRST = 6;
const NOTCH_PITCH = 3.5;

/** Half-width of the thin ribbon around the centreline, then inflated with an offset. */
const RIBBON_HALF = 0.05;
const ROUND_SEGMENTS = 96;

const PACK_GAP = 4;
const PACK_STEP = 0.5;

/** Diffuser of the wall mount: thickness of the skirt along the wall facing the LEDs (0 = plate only). */
export interface DiffuserSkirtParams {
  DIFFUSER_SKIRT_T: number;
}

/**
 * Rail of the wall mount. RAIL_H: height of the teeth above the floor (0 = no rail). RAIL_T: their
 * thickness. RAIL_GAP: air between the strip and the teeth, on top of STRIP_T. RAIL_L: length of a
 * tooth along the path. RAIL_PITCH: distance between teeth on a bend. RAIL_STRAIGHT_PITCH: the same on
 * a straight (0 = no teeth on the straights). RAIL_SIDES: the walls with teeth, looking from DIN to DOUT.
 * DIFFUSER_TEETH_H: how far the teeth under the diffuser go down over the top of the strip (0 = none);
 * they are as thick and long as the ones of the floor, and above them.
 * STRIP_LEAN: how much the strip leans back against the wall, degrees (0 = upright, no wedge).
 * CATCH_OUT: how far the catches over the top of the strip stick out of the wall (0 = none), CATCH_H
 * tall, CATCH_GAP above the top edge of the strip (negative: the strip is pressed under them).
 * TIE_HOLE_D: diameter of the holes of the ties (0 = none), on the walls of RAIL_SIDES.
 */
export type RailSides = 'both' | 'left' | 'right';
export interface RailParams {
  RAIL_H: number;
  RAIL_T: number;
  RAIL_GAP: number;
  RAIL_L: number;
  RAIL_PITCH: number;
  RAIL_STRAIGHT_PITCH: number;
  RAIL_SIDES: RailSides;
  DIFFUSER_TEETH_H: number;
  STRIP_LEAN: number;
  CATCH_OUT: number;
  CATCH_H: number;
  CATCH_GAP: number;
  TIE_HOLE_D: number;
}

export type BendTestParams = DiffuserSkirtParams & RailParams & Pick<
  Params,
  | 'CHANNEL_W'
  | 'CHANNEL_DEPTH'
  | 'WALL'
  | 'FLOOR'
  | 'STRIP_W'
  | 'STRIP_T'
  | 'BANK_TRANSITION_L'
  | 'HINGE_PITCH'
  | 'WIRE_SLOT_W'
  | 'WIRE_SLOT_L'
  | 'SLOT_LIP_CHAMFER'
  | 'WIRE_HOLE_D'
  | 'DIFFUSER_T'
  | 'DIFFUSER_CLEARANCE'
  | 'DIFFUSER_LEDGE'
  | 'EDGE_PROFILE'
  | 'CHAMFER_SIZE'
  | 'CHAMFER_ANGLE'
  | 'LAYER_STEP'
>;

export interface BendTestOptions {
  kind: BendTestKind;
  /** Default `floor`. */
  mount?: StripMount;
  params?: Partial<BendTestParams>;
  /** true: one part for every width of `variantWidths(CHANNEL_W)`, marked with 1/2 notches. */
  variants?: boolean;
  /** Part A only: its own radii instead of BEND_RADII, for a shorter print. */
  radii?: readonly number[];
  /**
   * Wall mount only: the channel is open at both ends, cut square at the first and last point of the
   * path, so the strip slides in from the side. No wire holes then.
   */
  openEnds?: boolean;
}

export interface BendTestPiece {
  channelW: number;
  notches: number;
  offsetY: number;
  /** Through holes: expectedHoles must hold (markers 1 + 2 + … plus 2 wire slots). */
  genus: number;
}

export interface BendTestResult {
  kind: BendTestKind;
  mount: StripMount;
  /** Wall mount: channel too shallow or too narrow for the standing strip. */
  warnings: string[];
  /** To be freed with `delete()` by the caller. */
  manifold: Manifold;
  /**
   * Wall mount with DIFFUSER_T > 0: the diffusers of all the pieces, turned over for printing (plate on
   * the bed, skirt up). To be freed with `delete()` by the caller.
   */
  diffuser: Manifold | undefined;
  status: ErrorStatus;
  bounds: Box;
  pieces: BendTestPiece[];
  pathLength: number;
  /** Markers + wire slots. */
  expectedHoles: number;
  /** Effective chamfer (after validation) and its warnings. */
  chamfer: ChamferPlan;
  /** Wall mount with RAIL_H > 0: teeth of the rail on each piece. 0 without a rail. */
  railTeeth: number;
  /** Wall mount with DIFFUSER_TEETH_H > 0: teeth under each diffuser. */
  diffuserTeeth: number;
  /** Wall mount with CATCH_OUT > 0: catches over the top of the strip on each piece. */
  catches: number;
  /** Wall mount with TIE_HOLE_D > 0: ties on each piece, two through holes each. */
  ties: number;
}

export interface Bend {
  /** Radius (arcs) or angle in degrees (corners): what the marker identifies. */
  label: number;
  /** Point where the bend starts (start of the arc or vertex of the corner). */
  start: Vec2;
  /** Incoming direction. */
  heading: Vec2;
  /** Outgoing direction. */
  headingOut: Vec2;
  /** +1 = left (counter-clockwise), −1 = right. */
  turn: 1 | -1;
  /** Arcs only. */
  arc?: { center: Vec2; radius: number; points: Vec2[] };
}

/** Path of the strip: `start` is the DIN, `end` the DOUT (SPEC §5 "Direction of the segments"). */
export interface CenterPath {
  points: Vec2[];
  bends: Bend[];
  start: Vec2;
  startHeading: Vec2;
  end: Vec2;
  endHeading: Vec2;
  length: number;
  /** Part D: arcs with tilt, by arc length. */
  bankSpans?: readonly BankSpan[];
  /** Part E: a through pocket on every corner. */
  cornerPockets?: boolean;
}

export interface BankSpan {
  s0: number;
  s1: number;
  deg: number;
  turn: 1 | -1;
  headingIn: Vec2;
  headingOut: Vec2;
}

export interface WireSlot {
  role: 'DIN' | 'DOUT';
  /** End of the segment: inner lip of the slot when EXTRA = L. */
  center: Vec2;
  /** Tangent of the path in the DIN → DOUT direction. */
  tangent: Vec2;
  /** Out of the segment, towards the end wall. */
  outward: Vec2;
}

const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const scale = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k];
const dot = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
const unit = (a: Vec2): Vec2 => scale(a, 1 / Math.hypot(a[0], a[1]));
const leftNormal = (t: Vec2): Vec2 => [-t[1], t[0]];
const dirOf = (rad: number): Vec2 => [Math.cos(rad), Math.sin(rad)];

/** Sagitta of a chord `pitch` long on an arc of radius R (SPEC §5 [F]). */
export const sagitta = (pitch: number, radius: number): number => (pitch * pitch) / (8 * radius);

/**
 * Part B: maximum distance from the vertex of the centreline reached by a strip `stripW`
 * wide bent by `angleDeg` at a single notch. Worst case: pivot on the outer edge,
 * the corner of the stiff stretch sticks out by (w/2)/cos(θ/2).
 */
export const cornerOuterRadius = (stripW: number, channelW: number, angleDeg: number): number =>
  Math.max(
    channelW / 2,
    stripW / 2 / Math.cos((angleDeg * Math.PI) / 360) + (channelW - stripW) / 2,
  );

export function bendTestPath(kind: BendTestKind, hingePitch = DEFAULT_PARAMS.HINGE_PITCH): CenterPath {
  switch (kind) {
    case 'arcs':
      return arcsPath(BEND_RADII);
    case 'corners':
      return cornersPath(BEND_ANGLES_DEG, 3 * hingePitch);
    case 'bank':
      return bankPath();
    case 'joints':
      return { ...cornersPath(JOINT_ANGLES_DEG, JOINT_STRAIGHT), cornerPockets: true };
  }
}

/**
 * Horizontal footprint of a STRIP_W × STRIP_T strip rotated by `bankDeg`
 * about the tangent, plus the tolerance already in CHANNEL_W.
 */
export function bankedChannelHalf(stripW: number, stripT: number, channelW: number, bankDeg: number): number {
  const th = (Math.abs(bankDeg) * Math.PI) / 180;
  const footprint = stripW * Math.abs(Math.cos(th)) + stripT * Math.abs(Math.sin(th));
  const clearance = Math.max(0, channelW - stripW);
  return Math.max(channelW, footprint + clearance) / 2;
}

/** Straight, then for every radius a 180° arc + straight. Starts at (0,0) towards +Y, first arc to the right. */
function arcsPath(radii: readonly number[]): CenterPath {
  const sweep = (ARC_SWEEP_DEG * Math.PI) / 180;
  let pos: Vec2 = [0, 0];
  let heading = Math.PI / 2;
  const points: Vec2[] = [pos];
  const bends: Bend[] = [];
  let length = 0;

  const straight = (len: number): void => {
    pos = add(pos, scale(dirOf(heading), len));
    points.push(pos);
    length += len;
  };

  straight(ARC_STRAIGHT);
  radii.forEach((radius, i) => {
    const turn: 1 | -1 = i % 2 === 0 ? -1 : 1;
    const startPos = pos;
    const startHeading = dirOf(heading);
    const center = add(pos, scale(leftNormal(startHeading), turn * radius));
    const phi0 = Math.atan2(pos[1] - center[1], pos[0] - center[0]);
    const maxStep = 2 * Math.acos(1 - ARC_TOLERANCE / radius);
    const n = Math.ceil(sweep / maxStep);
    const arcPoints: Vec2[] = [startPos];
    for (let k = 1; k <= n; k++) {
      const phi = phi0 + (turn * sweep * k) / n;
      const pt: Vec2 = [center[0] + radius * Math.cos(phi), center[1] + radius * Math.sin(phi)];
      points.push(pt);
      arcPoints.push(pt);
    }
    pos = arcPoints[arcPoints.length - 1]!;
    heading += turn * sweep;
    length += radius * sweep;
    bends.push({
      label: radius,
      start: startPos,
      heading: startHeading,
      headingOut: dirOf(heading),
      turn,
      arc: { center, radius, points: arcPoints },
    });
    straight(ARC_STRAIGHT);
  });

  return {
    points,
    bends,
    start: [0, 0],
    startHeading: dirOf(Math.PI / 2),
    end: pos,
    endHeading: dirOf(heading),
    length,
  };
}

/** Zig-zag: straight, then for every angle a corner + straight; left/right alternating. */
function cornersPath(anglesDeg: readonly number[], segment: number): CenterPath {
  let heading = (CORNER_START_DEG * Math.PI) / 180;
  let pos: Vec2 = add([0, 0], scale(dirOf(heading), segment));
  const points: Vec2[] = [[0, 0], pos];
  const bends: Bend[] = anglesDeg.map((deg, i) => {
    const turn: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const start = pos;
    const headingIn = dirOf(heading);
    heading += (turn * deg * Math.PI) / 180;
    pos = add(pos, scale(dirOf(heading), segment));
    points.push(pos);
    return { label: deg, start, heading: headingIn, headingOut: dirOf(heading), turn };
  });
  return {
    points,
    bends,
    start: [0, 0],
    startHeading: dirOf((CORNER_START_DEG * Math.PI) / 180),
    end: pos,
    endHeading: dirOf(heading),
    length: segment * (anglesDeg.length + 1),
  };
}

/** Four R10 90° arcs, alternating, separated by 40 mm straights. Starts towards +X, first arc to the right. */
function bankPath(): CenterPath {
  const radius = BANK_RADIUS;
  const sweep = (BANK_SWEEP_DEG * Math.PI) / 180;
  let pos: Vec2 = [0, 0];
  let heading = 0;
  const points: Vec2[] = [pos];
  const bends: Bend[] = [];
  const bankSpans: BankSpan[] = [];
  let length = 0;

  const straight = (len: number): void => {
    pos = add(pos, scale(dirOf(heading), len));
    points.push(pos);
    length += len;
  };

  straight(BANK_STRAIGHT);
  BANK_DEGS.forEach((deg, i) => {
    const turn: 1 | -1 = i % 2 === 0 ? -1 : 1;
    const startPos = pos;
    const startHeading = dirOf(heading);
    const s0 = length;
    const center = add(pos, scale(leftNormal(startHeading), turn * radius));
    const phi0 = Math.atan2(pos[1] - center[1], pos[0] - center[0]);
    const maxStep = 2 * Math.acos(1 - ARC_TOLERANCE / radius);
    const n = Math.ceil(sweep / maxStep);
    const arcPoints: Vec2[] = [startPos];
    for (let k = 1; k <= n; k++) {
      const phi = phi0 + (turn * sweep * k) / n;
      const pt: Vec2 = [center[0] + radius * Math.cos(phi), center[1] + radius * Math.sin(phi)];
      points.push(pt);
      arcPoints.push(pt);
    }
    pos = arcPoints[arcPoints.length - 1]!;
    heading += turn * sweep;
    length += radius * sweep;
    const headingOut = dirOf(heading);
    bends.push({
      label: deg,
      start: startPos,
      heading: startHeading,
      headingOut,
      turn,
      arc: { center, radius, points: arcPoints },
    });
    bankSpans.push({ s0, s1: length, deg, turn, headingIn: startHeading, headingOut });
    straight(BANK_STRAIGHT);
  });

  return {
    points,
    bends,
    start: [0, 0],
    startHeading: dirOf(0),
    end: pos,
    endHeading: dirOf(heading),
    length,
    bankSpans,
  };
}

/**
 * Closed ribbon of half-width `half` around an open polyline, with mitred normals
 * so that the later inflation leaves the inner corners sharp in the right position.
 */
function ribbon(points: readonly Vec2[], half: number): Vec2[] {
  const right: Vec2[] = [];
  const left: Vec2[] = [];
  points.forEach((p, i) => {
    const prev = points[i - 1];
    const next = points[i + 1];
    const tIn = prev ? unit(sub(p, prev)) : undefined;
    const tOut = next ? unit(sub(next, p)) : undefined;
    const n1 = leftNormal(tIn ?? tOut!);
    const n2 = leftNormal(tOut ?? tIn!);
    const mid = unit(add(n1, n2));
    const n = scale(mid, half / dot(mid, n1));
    right.push(sub(p, n));
    left.push(add(p, n));
  });
  return [...right, ...left.reverse()];
}

/** Oriented rectangle: `along` along t (centred on c), from `n0` to `n1` along the normal n. */
function orientedRect(c: Vec2, t: Vec2, n: Vec2, along: number, n0: number, n1: number): Vec2[] {
  const h = along / 2;
  return [
    add(add(c, scale(t, -h)), scale(n, n0)),
    add(add(c, scale(t, h)), scale(n, n0)),
    add(add(c, scale(t, h)), scale(n, n1)),
    add(add(c, scale(t, -h)), scale(n, n1)),
  ];
}

/** Markers + slots (or round holes, on the wall). Part E adds a pocket per corner. */
export function expectedHoleCount(path: CenterPath): number {
  return markHoleCenters(path).length + wireSlots(path).length + (path.cornerPockets ? path.bends.length : 0);
}

export function markHoleCenters(path: CenterPath): Vec2[] {
  // On the corner pocket the first standard hole (2.5 mm) falls into the void: it starts further back.
  const first = path.cornerPockets ? 9 : MARK_HOLE_FIRST;
  return path.bends.flatMap((bend, i) =>
    Array.from({ length: i + 1 }, (_, j) =>
      add(bend.start, scale(bend.heading, -(first + j * MARK_HOLE_PITCH))),
    ),
  );
}

/** Wire slots: the lip is the end of the segment, the opening faces the end wall. */
export function wireSlots(path: CenterPath): WireSlot[] {
  return [
    { role: 'DIN', center: path.start, tangent: path.startHeading, outward: scale(path.startHeading, -1) },
    { role: 'DOUT', center: path.end, tangent: path.endHeading, outward: path.endHeading },
  ];
}

function slotEnd(slot: WireSlot): SlotEnd {
  return { at: slot.center, outward: slot.outward };
}

/** Notches on the outer side of the first straight (opposite the first bend). */
function notchPolygons(path: CenterPath, count: number, outerHalf: number): Vec2[][] {
  const firstTurn = path.bends[0]?.turn ?? -1;
  const n = scale(leftNormal(path.startHeading), -firstTurn);
  return Array.from({ length: count }, (_, j) => {
    const c = add(path.start, scale(path.startHeading, NOTCH_FIRST + j * NOTCH_PITCH));
    return orientedRect(c, path.startHeading, n, NOTCH_W, outerHalf - NOTCH_DEPTH, outerHalf + 1);
  });
}

/**
 * Plan footprint of the channel (void): rounded end at the extremity,
 * widened on the inner side of arcs and corners (strip on the floor only).
 */
export function channelSection(
  wasm: ManifoldToplevel,
  path: CenterPath,
  p: Pick<BendTestParams, 'CHANNEL_W' | 'STRIP_W' | 'STRIP_T' | 'HINGE_PITCH' | 'BANK_TRANSITION_L'>,
  mount: StripMount = 'floor',
): CrossSection {
  const { CrossSection } = wasm;
  const halfW = p.CHANNEL_W / 2;
  const temps: CrossSection[] = [];
  const tmp = (x: CrossSection): CrossSection => (temps.push(x), x);
  const fills: CrossSection[] = [];
  try {
    const centerline = path.points;
    const centre = tmp(new CrossSection(ribbon(centerline, RIBBON_HALF), 'NonZero'));
    fills.push(tmp(centre.offset(halfW - RIBBON_HALF, 'Round', 2, ROUND_SEGMENTS)));
    // On the wall the strip follows the wall itself: no room to add for chords or pivots.
    if (mount === 'wall') return CrossSection.union(fills);

    for (const bend of path.bends) {
      if (bend.arc) {
        // The chords of the chain fall towards the centre: only the inner side is widened by s.
        const { center, radius, points } = bend.arc;
        const s = sagitta(p.HINGE_PITCH, radius);
        const k = (radius - s / 2) / radius;
        const shifted = points.map((pt) => add(center, scale(sub(pt, center), k)));
        const band = tmp(new CrossSection(ribbon(shifted, RIBBON_HALF), 'NonZero'));
        fills.push(tmp(band.offset(halfW + s / 2 - RIBBON_HALF, 'Round', 2, ROUND_SEGMENTS)));
      } else {
        // Corner: sharp inside (given by the offset), outside rounded with the needed radius.
        const angle = Math.acos(Math.max(-1, Math.min(1, dot(bend.heading, bend.headingOut))));
        const rOut = cornerOuterRadius(p.STRIP_W, p.CHANNEL_W, (angle * 180) / Math.PI);
        const far = (2 * rOut) / Math.sin(angle / 2);
        const innerWedge = tmp(
          new CrossSection(
            [bend.start, add(bend.start, scale(bend.heading, -far)), add(bend.start, scale(bend.headingOut, far))],
            'NonZero',
          ),
        );
        const disc = tmp(tmp(CrossSection.circle(rOut, ROUND_SEGMENTS)).translate(bend.start));
        fills.push(tmp(disc.subtract(innerWedge)));
      }
    }
    if (path.bankSpans && path.bankSpans.length > 0) {
      for (const band of bankRibbons(path, p)) {
        const section = tmp(new CrossSection([band.points], 'NonZero'));
        fills.push(tmp(section.offset(band.half - RIBBON_HALF, 'Round', 2, ROUND_SEGMENTS)));
      }
    }
    return CrossSection.union(fills);
  } finally {
    for (const t of temps) t.delete();
  }
}

interface Piece {
  solid: Manifold;
  outline: CrossSection;
  /** Teeth of the rail (wall mount). */
  railTeeth: number;
  /** Teeth under the diffuser (wall mount). */
  diffuserTeeth: number;
  /** Catches over the top of the strip (wall mount). */
  catches: number;
  /** Ties (wall mount), and the through holes they add. */
  ties: number;
  tieHoles: number;
  /** Wall mount: diffuser in its place on the housing. */
  diffuser: Manifold | undefined;
}

function rampRadians(s: number, span: BankSpan, transition: number): number {
  const full = (span.deg * Math.PI) / 180;
  if (!(full > 0)) return 0;
  if (s >= span.s0 && s <= span.s1) return full;
  if (transition > 0 && s >= span.s0 - transition && s < span.s0) return (full * (s - (span.s0 - transition))) / transition;
  if (transition > 0 && s > span.s1 && s <= span.s1 + transition) return full * (1 - (s - span.s1) / transition);
  return 0;
}

function spanInner(span: BankSpan, s: number, tangent: Vec2): Vec2 {
  const heading = s < span.s0 ? span.headingIn : s > span.s1 ? span.headingOut : tangent;
  return scale(leftNormal(heading), span.turn);
}

/** Half-width of the channel and tilt (inner side lower) at an abscissa. */
function bankFrame(
  path: CenterPath,
  s: number,
  tangent: Vec2,
  p: Pick<BendTestParams, 'CHANNEL_W' | 'STRIP_W' | 'STRIP_T' | 'HINGE_PITCH' | 'BANK_TRANSITION_L'>,
): { half: number; tilt: Vec2 } {
  const spans = path.bankSpans ?? [];
  let deg = 0;
  let tilt: Vec2 = [0, 0];
  for (const span of spans) {
    const rad = rampRadians(s, span, p.BANK_TRANSITION_L);
    if (!(rad > 0)) continue;
    deg = Math.max(deg, (rad * 180) / Math.PI);
    tilt = add(tilt, scale(spanInner(span, s, tangent), Math.sin(rad)));
  }
  let half = bankedChannelHalf(p.STRIP_W, p.STRIP_T, p.CHANNEL_W, deg);
  for (const span of spans) {
    if (s >= span.s0 && s <= span.s1) half += sagitta(p.HINGE_PITCH, BANK_RADIUS) / 2;
  }
  return { half, tilt };
}

interface Station {
  pos: Vec2;
  tangent: Vec2;
  lateral: Vec2;
  s: number;
  half: number;
  tilt: Vec2;
}

function stationsOf(
  path: CenterPath,
  p: Pick<BendTestParams, 'CHANNEL_W' | 'STRIP_W' | 'STRIP_T' | 'HINGE_PITCH' | 'BANK_TRANSITION_L'>,
  step: number,
): Station[] {
  const extra = p.CHANNEL_W;
  const poly = [
    add(path.start, scale(path.startHeading, -extra)),
    ...path.points,
    add(path.end, scale(path.endHeading, extra)),
  ];
  const out: Station[] = [];
  let s = -extra;
  const push = (pos: Vec2, tangent: Vec2, at: number): void => {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(pos[0] - prev.pos[0], pos[1] - prev.pos[1]) < 0.05) return;
    const frame = bankFrame(path, at, tangent, p);
    out.push({ pos, tangent, lateral: leftNormal(tangent), s: at, half: frame.half, tilt: frame.tilt });
  };
  push(poly[0]!, unit(sub(poly[1]!, poly[0]!)), s);
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1]!;
    const b = poly[i]!;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (seg < 1e-6) continue;
    const tangent = scale(sub(b, a), 1 / seg);
    let walked = 0;
    while (walked + step < seg - 1e-6) {
      walked += step;
      s += step;
      push(add(a, scale(tangent, walked)), tangent, s);
    }
    s += seg - walked;
    push(b, tangent, s);
  }
  return out;
}

function bankRibbons(
  path: CenterPath,
  p: Pick<BendTestParams, 'CHANNEL_W' | 'STRIP_W' | 'STRIP_T' | 'HINGE_PITCH' | 'BANK_TRANSITION_L'>,
): { points: Vec2[]; half: number }[] {
  const frames = stationsOf(path, p, 2);
  const bands: { points: Vec2[]; half: number }[] = [];
  let cur: Vec2[] = [];
  let half = 0;
  const flush = (): void => {
    if (cur.length >= 2 && half > p.CHANNEL_W / 2 + 0.05) bands.push({ points: cur, half });
    cur = [];
  };
  for (const frame of frames) {
    if (cur.length > 0 && Math.abs(frame.half - half) > 0.15) {
      cur.push(frame.pos);
      flush();
    }
    if (cur.length === 0) half = frame.half;
    else half = Math.max(half, frame.half);
    cur.push(frame.pos);
  }
  flush();
  return bands.map((band) => ({ points: ribbon(band.points, RIBBON_HALF), half: band.half }));
}

function floorZ(frame: Station, lateral: number, floor: number): number {
  const offset = scale(frame.lateral, lateral);
  return floor - (offset[0] * frame.tilt[0] + offset[1] * frame.tilt[1]);
}

/** Solid from a sequence of 4-vertex sections. If the winding is inward, it is flipped. */
function loftSolid(wasm: ManifoldToplevel, sections: readonly (readonly Vec3[])[]): Manifold {
  const { Manifold, Mesh } = wasm;
  const verts: number[] = [];
  const ids: number[][] = [];
  for (const section of sections) {
    const row: number[] = [];
    for (const p of section) {
      row.push(verts.length / 3);
      verts.push(p[0], p[1], p[2]);
    }
    ids.push(row);
  }
  const tris: number[] = [];
  const tri = (a: number, b: number, c: number): void => {
    tris.push(a, b, c);
  };
  const s0 = ids[0]!;
  tri(s0[0]!, s0[1]!, s0[2]!);
  tri(s0[0]!, s0[2]!, s0[3]!);
  const sN = ids[ids.length - 1]!;
  tri(sN[0]!, sN[2]!, sN[1]!);
  tri(sN[0]!, sN[3]!, sN[2]!);
  for (let i = 0; i < ids.length - 1; i++) {
    const a = ids[i]!;
    const b = ids[i + 1]!;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      tri(a[k]!, b[k]!, b[k2]!);
      tri(a[k]!, b[k2]!, a[k2]!);
    }
  }
  const build = (order: number[]): Manifold =>
    new Manifold(
      new Mesh({
        numProp: 3,
        vertProperties: new Float32Array(verts),
        triVerts: new Uint32Array(order),
      }),
    );
  try {
    const solid = build(tris);
    if (solid.status() === 'NoError' && solid.volume() > 0) return solid;
    solid.delete();
  } catch {
    // The opposite winding is the other outer face.
  }
  const flipped: number[] = [];
  for (let i = 0; i < tris.length; i += 3) flipped.push(tris[i]!, tris[i + 2]!, tris[i + 1]!);
  return build(flipped);
}

/**
 * Void of the channel: the plan is that of the channel, the floor is the swept surface
 * (inner side lower). Walls and top stay vertical / horizontal.
 */
function bankedChannelVoid(wasm: ManifoldToplevel, path: CenterPath, channel: CrossSection, p: BendTestParams): Manifold {
  const { Manifold } = wasm;
  const frames = stationsOf(path, p, 1);
  const zTop = totalHeight(p) + 1;
  const margin = 0.4;
  const sections: Vec3[][] = frames.map((frame) => {
    const half = frame.half + margin;
    const right = scale(frame.lateral, -half);
    const left = scale(frame.lateral, half);
    const zRight = floorZ(frame, -half, p.FLOOR);
    const zLeft = floorZ(frame, half, p.FLOOR);
    return [
      [frame.pos[0] + right[0], frame.pos[1] + right[1], zRight],
      [frame.pos[0] + left[0], frame.pos[1] + left[1], zLeft],
      [frame.pos[0] + left[0], frame.pos[1] + left[1], zTop],
      [frame.pos[0] + right[0], frame.pos[1] + right[1], zTop],
    ];
  });
  const swept = loftSolid(wasm, sections);
  const prism = channel.extrude(totalHeight(p) + 3).translate([0, 0, -1]);
  const voidCut = Manifold.intersection([swept, prism]);
  swept.delete();
  prism.delete();
  return voidCut;
}

/** Corner pocket: union of the two slots at full width, chamfer on the two entries. */
function cornerPocketSolids(wasm: ManifoldToplevel, channel: CrossSection, path: CenterPath, p: BendTestParams): Manifold[] {
  const { CrossSection } = wasm;
  const wide = { ...p, WIRE_SLOT_W: p.CHANNEL_W, WIRE_HOLE_D: 0 };
  const cuts: Manifold[] = [];
  for (const bend of path.bends) {
    const ends: SlotEnd[] = [
      { at: bend.start, outward: bend.heading },
      { at: bend.start, outward: scale(bend.headingOut, -1) },
    ];
    const sections = ends.map((end) => wireSlotSection(wasm, channel, end, wide));
    let pocket = CrossSection.union(sections);
    for (const section of sections) section.delete();
    if (pocket.toPolygons().length > 1) {
      const disk = CrossSection.circle(p.CHANNEL_W / 2, ROUND_SEGMENTS).translate(bend.start);
      const joined = CrossSection.union([pocket, disk]);
      pocket.delete();
      disk.delete();
      pocket = joined;
    }
    const clipped = pocket.intersect(channel);
    pocket.delete();
    pocket = clipped;
    if (pocket.area() > 1e-8) {
      const extruded = pocket.extrude(p.FLOOR + 2);
      const hole = extruded.translate([0, 0, -1]);
      if (hole !== extruded) extruded.delete();
      cuts.push(hole);
    }
    pocket.delete();
    for (const end of ends) {
      const lip = lipChamferSolid(wasm, end, wide);
      if (lip) cuts.push(lip);
    }
  }
  return cuts;
}

/** Diameter of the round holes of the wall mount: WIRE_HOLE_D, never wider than the channel. */
export function wallWireHoleD(p: Pick<BendTestParams, 'WIRE_HOLE_D' | 'CHANNEL_W'>): number {
  return wireHoleD(p);
}

/**
 * Wall mount: a round through hole centred on each end of the path, inside the rounded end of the
 * channel. Nothing descends into it but the wires, or the connector if WIRE_HOLE_D lets it through.
 */
function wallWireHoles(wasm: ManifoldToplevel, channel: CrossSection, path: CenterPath, p: BendTestParams): Manifold[] {
  const d = wallWireHoleD(p);
  if (!(d > 0)) return [];
  return wireSlots(path).map((slot) => {
    const section = wireHoleSection(wasm, channel, slot.center, d);
    const extruded = section.extrude(p.FLOOR + 2);
    const hole = extruded.translate([0, 0, -1]);
    if (hole !== extruded) extruded.delete();
    section.delete();
    return hole;
  });
}

/** A tooth of the rail: where it is along the path, and which way the path goes there. */
export interface RailStation {
  /** Distance from the start of the path, mm. */
  s: number;
  center: Vec2;
  tangent: Vec2;
}

/**
 * Where the ties go: on the straight, TIE_OFF_BEND before every bend under RAIL_TIGHT_RADIUS begins and
 * after it ends, and the same on both sides of a corner. That is where the strip springs off the wall.
 * Never closer than 4 mm to an end of the path, never two closer than 6 mm.
 */
export function tieStations(path: CenterPath): RailStation[] {
  const pts = path.points;
  if (pts.length < 2) return [];
  const at: number[] = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = at[at.length - 1]!;
  const locate = (s: number): { center: Vec2; tangent: Vec2 } => {
    const clamped = Math.min(Math.max(s, 0), total);
    let i = 1;
    while (i < pts.length - 1 && at[i]! < clamped) i++;
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const span = at[i]! - at[i - 1]!;
    return { center: add(a, scale(sub(b, a), span > 1e-9 ? (clamped - at[i - 1]!) / span : 0)), tangent: unit(sub(b, a)) };
  };
  const turnBetween = (t1: Vec2, t2: Vec2): number => Math.abs(Math.atan2(t1[0] * t2[1] - t1[1] * t2[0], dot(t1, t2)));
  const bent = (s: number): boolean => {
    const turn = turnBetween(locate(s - 2).tangent, locate(s + 2).tangent);
    return turn > 1e-4 && 4 / turn < RAIL_TIGHT_RADIUS;
  };
  const wanted: number[] = [];
  let inBend = false;
  let from = 0;
  const step = 0.5;
  for (let s = 0; s <= total + 1e-9; s += step) {
    const now = bent(s);
    if (now && !inBend) from = s;
    // The window of `bent` is 4 mm wide: the bend itself begins and ends 2 mm inside what it sees.
    if (!now && inBend) wanted.push(from + 2 - TIE_OFF_BEND, s - 2 + TIE_OFF_BEND);
    inBend = now;
  }
  const placed: number[] = [];
  for (const s of wanted.filter((x) => x >= 4 && x <= total - 4).sort((a, b) => a - b)) {
    if (placed.length === 0 || s - placed[placed.length - 1]! >= 6) placed.push(s);
  }
  return placed.map((s) => ({ s, ...locate(s) }));
}

/**
 * What a tie takes out of the housing, on each wall of RAIL_SIDES: a hole through the floor in front
 * of the strip, a hole down the middle of the wall, a notch over the top of the strip that joins the
 * channel to the hole in the wall, and under the floor a recess from one hole to the other for the knot.
 */
function tieCuts(wasm: ManifoldToplevel, path: CenterPath, p: BendTestParams): { cuts: Manifold[]; count: number } {
  const d = p.TIE_HOLE_D;
  if (!(d > 0)) return { cuts: [], count: 0 };
  const stations = tieStations(path);
  const sides = p.RAIL_SIDES === 'both' ? [1, -1] : p.RAIL_SIDES === 'left' ? [1] : [-1];
  const half = p.CHANNEL_W / 2;
  const top = totalHeight(p);
  const inFloor = half - (leanGeometry(p).foot + leanGeometry(p).thick + TIE_GAP + d / 2);
  const inWall = half + p.WALL / 2;
  const recess = Math.min(TIE_RECESS.depth, Math.max(p.FLOOR - 1.5, 0));
  const cuts: Manifold[] = [];
  const temps: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T): T => (temps.push(x), x);
  try {
    for (const st of stations) {
      for (const side of sides) {
        const n = scale(leftNormal(st.tangent), side);
        const hole = (dist: number): Manifold => {
          const c = add(st.center, scale(n, dist));
          return keep(wasm.Manifold.cylinder(top + 2, d / 2, d / 2, MARK_HOLE_SEGMENTS)).translate([c[0], c[1], -1]);
        };
        const slot = (along: number, n0: number, n1: number, z0: number, z1: number): Manifold =>
          keep(keep(new wasm.CrossSection([orientedRect(st.center, st.tangent, n, along, n0, n1)], 'NonZero')).extrude(z1 - z0)).translate([0, 0, z0]);
        // The hole in the floor stops under the channel: it is the wall one that goes all the way up.
        const floorHole = keep(hole(inFloor)).intersect(keep(slot(d + 1, inFloor - d, inFloor + d, -1, p.FLOOR + 1)));
        cuts.push(floorHole, hole(inWall));
        cuts.push(slot(d, half - 0.5, inWall, p.FLOOR + p.STRIP_W + 0.3, top + 1));
        if (recess > 0) cuts.push(slot(TIE_RECESS.along, inFloor - d / 2, inWall + d / 2, -1, recess));
      }
    }
    return { cuts, count: stations.length * sides.length };
  } finally {
    for (const t of new Set(temps)) t.delete();
  }
}

/**
 * Where the teeth of the rail go. Every RAIL_PITCH where the path bends tighter than RAIL_TIGHT_RADIUS:
 * on a bend the strip is a spring that wants to go straight, and that is where it comes off. On a
 * straight every RAIL_STRAIGHT_PITCH, or none when that is 0. No tooth on a corner (the strip is folded there, a tooth would be
 * in the fold): one just before and one just after. None at the ends, where the wires go down.
 */
export function railStations(
  path: CenterPath,
  p: Pick<BendTestParams, 'RAIL_L' | 'RAIL_PITCH' | 'RAIL_STRAIGHT_PITCH' | 'WIRE_SLOT_L' | 'WIRE_HOLE_D' | 'CHANNEL_W'>,
): RailStation[] {
  const pts = path.points;
  if (pts.length < 2 || !(p.RAIL_L > 0) || !(p.RAIL_PITCH > 0)) return [];
  const at: number[] = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = at[at.length - 1]!;
  /** Point and direction at a distance from the start. */
  const locate = (s: number): { center: Vec2; tangent: Vec2 } => {
    const clamped = Math.min(Math.max(s, 0), total);
    let i = 1;
    while (i < pts.length - 1 && at[i]! < clamped) i++;
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const span = at[i]! - at[i - 1]!;
    const k = span > 1e-9 ? (clamped - at[i - 1]!) / span : 0;
    return { center: add(a, scale(sub(b, a), k)), tangent: unit(sub(b, a)) };
  };
  const turnBetween = (t1: Vec2, t2: Vec2): number => Math.abs(Math.atan2(t1[0] * t2[1] - t1[1] * t2[0], dot(t1, t2)));
  const corners: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const turn = turnBetween(unit(sub(pts[i]!, pts[i - 1]!)), unit(sub(pts[i + 1]!, pts[i]!)));
    if (turn > (RAIL_CORNER_DEG * Math.PI) / 180) corners.push(at[i]!);
  }
  /** Radius of the path around s, over a window that a corner does not fit into by chance. */
  const radiusAt = (s: number): number => {
    const window = 4;
    const turn = turnBetween(locate(s - window / 2).tangent, locate(s + window / 2).tangent);
    return turn > 1e-4 ? window / turn : Infinity;
  };
  const endMargin = Math.max(p.WIRE_SLOT_L, wireHoleD(p)) + p.RAIL_L / 2 + 3;
  // Half a channel away from the vertex: on the inside of a corner the wall is shorter than the path,
  // and a tooth any closer would wrap around the fold.
  const cornerMargin = p.RAIL_L / 2 + p.CHANNEL_W / 2;
  const offCorners = (s: number): boolean => corners.every((c) => Math.abs(s - c) >= cornerMargin - 1e-9);
  const dense = Math.max(p.RAIL_L + 1, p.RAIL_PITCH);
  const straight = p.RAIL_STRAIGHT_PITCH > 0 ? Math.max(p.RAIL_STRAIGHT_PITCH, dense) : Infinity;
  const wanted: number[] = [];
  let last = -Infinity;
  for (let s = endMargin; s <= total - endMargin + 1e-9; s += dense) {
    if (!offCorners(s)) continue;
    // A tooth at every step on a bend, and on a straight when the last one is a whole pitch behind.
    if (radiusAt(s) < RAIL_TIGHT_RADIUS || (Number.isFinite(straight) && s - last >= straight - 1e-9)) {
      wanted.push(s);
      last = s;
    }
  }
  for (const c of corners) wanted.push(c - cornerMargin, c + cornerMargin);
  const placed: number[] = [];
  for (const s of wanted.filter((x) => x >= endMargin && x <= total - endMargin && offCorners(x)).sort((a, b) => a - b)) {
    // Two teeth never touch: at least 1 mm of floor between them.
    if (placed.length === 0 || s - placed[placed.length - 1]! >= p.RAIL_L + 1) placed.push(s);
  }
  return placed.map((s) => ({ s, ...locate(s) }));
}

/**
 * Plan footprint of the teeth: a band RAIL_T wide that follows the walls at STRIP_T + RAIL_GAP from
 * them, kept only in a window RAIL_L long at every station, on the walls of RAIL_SIDES. With teeth on
 * both, the strip goes on either wall and the skirt of the diffuser goes down in the slot of the other. Following the wall, a tooth on a bend is curved like the strip it holds. Null without a rail.
 */
export function railSection(
  wasm: ManifoldToplevel,
  path: CenterPath,
  channel: CrossSection,
  p: TeethParams & Pick<BendTestParams, 'RAIL_H'>,
): { section: CrossSection; teeth: number } | null {
  return p.RAIL_H > 0 ? teethSection(wasm, path, channel, p) : null;
}

type TeethParams = Pick<
  BendTestParams,
  'CHANNEL_W' | 'STRIP_W' | 'STRIP_T' | 'RAIL_T' | 'RAIL_GAP' | 'RAIL_L' | 'RAIL_PITCH' | 'RAIL_STRAIGHT_PITCH' | 'RAIL_SIDES' | 'WIRE_SLOT_L' | 'WIRE_HOLE_D'
> &
  Partial<Pick<BendTestParams, 'STRIP_LEAN'>>;

/** Windows RAIL_L long across the channel at every station, on the walls of RAIL_SIDES only. */
function stationWindows(
  wasm: ManifoldToplevel,
  stations: readonly RailStation[],
  p: Pick<BendTestParams, 'CHANNEL_W' | 'RAIL_L' | 'RAIL_SIDES'>,
): CrossSection {
  const half = p.CHANNEL_W / 2 + 1;
  const toRight = p.RAIL_SIDES === 'left' ? 0 : -half;
  const toLeft = p.RAIL_SIDES === 'right' ? 0 : half;
  return new wasm.CrossSection(
    stations.map((st) => orientedRect(st.center, st.tangent, leftNormal(st.tangent), p.RAIL_L, toRight, toLeft)),
    'NonZero',
  );
}

/**
 * The channel of the leaning strip: its void, narrower at the floor. Along the walls of RAIL_SIDES
 * the wall keeps a wedge, as thick as `foot` at the floor and nothing at the height of the top of the
 * strip, in steps WEDGE_STEP tall. Continuous: the strip is glued to it along its whole length.
 * Cut as one void, so the wedge is part of the wall and not a solid laid against it. Null with
 * STRIP_LEAN 0.
 */
function leaningPocket(wasm: ManifoldToplevel, path: CenterPath, channel: CrossSection, p: BendTestParams): Manifold | null {
  const lean = leanGeometry(p);
  if (!(lean.foot > 0.05)) return null;
  const temps: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T): T => (temps.push(x), x);
  try {
    // The side that keeps its upright wall, when only one wall has the wedge.
    const right = p.RAIL_SIDES === 'both' ? null : keep(rightSide(wasm, path, p.CHANNEL_W));
    const upright = right ? keep(p.RAIL_SIDES === 'left' ? channel.intersect(right) : channel.subtract(right)) : null;
    const voids: Manifold[] = [];
    let z0 = 0;
    for (; z0 < lean.top - 1e-6; z0 += WEDGE_STEP) {
      const z1 = Math.min(z0 + WEDGE_STEP, lean.top);
      const t = (lean.foot * (lean.top - (z0 + z1) / 2)) / lean.top;
      if (t < 0.05) break;
      let inner = keep(keep(channel.offset(-t, 'Round', 2, ROUND_SEGMENTS)).simplify(0.02));
      if (upright) inner = keep(inner.add(upright));
      // 0.01 up into the next, wider step: one void.
      voids.push(keep(keep(inner.extrude(z1 - z0 + 0.01)).translate([0, 0, p.FLOOR + z0])));
    }
    voids.push(keep(keep(channel.extrude(p.CHANNEL_DEPTH + 1 - z0)).translate([0, 0, p.FLOOR + z0])));
    return wasm.Manifold.union(voids);
  } finally {
    for (const t of new Set(temps)) t.delete();
  }
}

/**
 * The catches: over every tooth of the rail, a block CATCH_OUT deep and CATCH_H tall on the wall,
 * CATCH_GAP above the top edge of the leaning strip. Flat underneath: it is what the strip meets.
 */
function catchSolid(
  wasm: ManifoldToplevel,
  path: CenterPath,
  channel: CrossSection,
  p: BendTestParams,
): { solid: Manifold; count: number } | null {
  if (!(p.CATCH_OUT > 0) || !(p.CATCH_H > 0)) return null;
  const stations = railStations(path, p);
  if (stations.length === 0) return null;
  const temps: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T): T => (temps.push(x), x);
  try {
    const outer = keep(channel.offset(0.01, 'Round', 2, ROUND_SEGMENTS));
    const inner = keep(channel.offset(-p.CATCH_OUT, 'Round', 2, ROUND_SEGMENTS));
    const band = keep(keep(outer.subtract(inner)).intersect(keep(stationWindows(wasm, stations, p))));
    if (band.isEmpty()) return null;
    const z = p.FLOOR + leanGeometry(p).top + p.CATCH_GAP;
    const solid = keep(band.extrude(p.CATCH_H)).translate([0, 0, z]);
    return { solid, count: stations.length * (p.RAIL_SIDES === 'both' ? 2 : 1) };
  } finally {
    for (const t of new Set(temps)) t.delete();
  }
}

/** The footprint shared by the teeth of the floor and the ones of the diffuser. */
function teethSection(
  wasm: ManifoldToplevel,
  path: CenterPath,
  channel: CrossSection,
  p: TeethParams,
): { section: CrossSection; teeth: number } | null {
  if (!(p.RAIL_T > 0)) return null;
  const stations = railStations(path, p);
  if (stations.length === 0) return null;
  const temps: CrossSection[] = [];
  const tmp = (x: CrossSection): CrossSection => (temps.push(x), x);
  try {
    // In front of the foot of the strip: further from the wall when it leans on its wedge.
    const lean = leanGeometry(p);
    const seat = tmp(channel.offset(-(lean.foot + lean.thick + Math.max(p.RAIL_GAP, 0)), 'Round', 2, ROUND_SEGMENTS));
    const core = tmp(seat.offset(-p.RAIL_T, 'Round', 2, ROUND_SEGMENTS));
    const band = tmp(seat.subtract(core));
    const windows = tmp(stationWindows(wasm, stations, p));
    const section = band.intersect(windows);
    if (section.isEmpty()) {
      section.delete();
      return null;
    }
    return { section, teeth: stations.length * (p.RAIL_SIDES === 'both' ? 2 : 1) };
  } finally {
    for (const t of temps) t.delete();
  }
}

/** Seat of the diffuser: the channel grown by DIFFUSER_LEDGE, cut in the top DIFFUSER_T. Null without a step. */
function diffuserSeat(channel: CrossSection, p: BendTestParams): CrossSection | null {
  const ledge = Math.max(p.DIFFUSER_LEDGE, 0);
  if (!(ledge > 0) || !(p.DIFFUSER_T > 0)) return null;
  return channel.offset(ledge, 'Round', 2, ROUND_SEGMENTS);
}

/**
 * Plan region on one side of the path: from the centreline to `reach` on the right (DIN → DOUT).
 * The strip stands on the left wall, the skirt of the diffuser goes down along the right one.
 */
function rightSide(wasm: ManifoldToplevel, path: CenterPath, reach: number): CrossSection {
  const pts = path.points;
  const shifted: Vec2[] = pts.map((pt, i) => {
    const prev = pts[i - 1];
    const next = pts[i + 1];
    const tIn = prev ? unit(sub(pt, prev)) : undefined;
    const tOut = next ? unit(sub(next, pt)) : undefined;
    const n1 = leftNormal(tIn ?? tOut!);
    const n2 = leftNormal(tOut ?? tIn!);
    const mid = unit(add(n1, n2));
    return sub(pt, scale(mid, reach / dot(mid, n1)));
  });
  return new wasm.CrossSection([[...pts, ...shifted.reverse()]], 'NonZero');
}

/**
 * Diffuser of the wall mount, in its place: a plate DIFFUSER_T thick in the seat (or in the channel,
 * without a step), under it teeth in front of the top of the strip (DIFFUSER_TEETH_H over it, above the
 * teeth of the floor) and, with DIFFUSER_SKIRT_T, a skirt that thick against the right wall, down to
 * SKIRT_FLOOR_GAP from the floor.
 */
function wallDiffuser(
  wasm: ManifoldToplevel,
  path: CenterPath,
  channel: CrossSection,
  seat: CrossSection,
  p: BendTestParams,
): { solid: Manifold; teeth: number } {
  const { Manifold } = wasm;
  const temps: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T): T => (temps.push(x), x);
  try {
    const clearance = Math.max(p.DIFFUSER_CLEARANCE, 0);
    const shrink = (section: CrossSection): CrossSection =>
      clearance > 0 ? keep(section.offset(-clearance, 'Round', 2, ROUND_SEGMENTS)) : section;
    const top = totalHeight(p);
    const plate = keep(keep(shrink(seat).extrude(p.DIFFUSER_T)).translate([0, 0, top - p.DIFFUSER_T]));
    const parts: Manifold[] = [plate];
    // From the plate down to DIFFUSER_TEETH_H below the top edge of the strip, never to the floor.
    const under = top - p.DIFFUSER_T;
    const reach = Math.min(under - (p.FLOOR + p.STRIP_W - Math.max(p.DIFFUSER_TEETH_H, 0)), under - p.FLOOR - SKIRT_FLOOR_GAP);
    const grip = p.DIFFUSER_TEETH_H > 0 && reach > 0 ? teethSection(wasm, path, channel, p) : null;
    if (grip) {
      keep(grip.section);
      // 0.01 into the plate: one solid, not two touching ones.
      parts.push(keep(keep(grip.section.extrude(reach + 0.01)).translate([0, 0, under - reach])));
    }
    const teeth = grip?.teeth ?? 0;
    const skirtT = Math.max(p.DIFFUSER_SKIRT_T, 0);
    const skirtH = p.CHANNEL_DEPTH - p.DIFFUSER_T - SKIRT_FLOOR_GAP;
    if (!(skirtT > 0) || !(skirtH > 0)) return { solid: Manifold.union(parts), teeth };
    const inner = shrink(channel);
    const core = keep(inner.offset(-skirtT, 'Round', 2, ROUND_SEGMENTS));
    const ring = keep(inner.subtract(core));
    const side = keep(rightSide(wasm, path, p.CHANNEL_W));
    const band = keep(ring.intersect(side));
    // 0.01 into the plate: one solid, not two touching ones.
    const skirt = keep(keep(band.extrude(skirtH + 0.01)).translate([0, 0, p.FLOOR + SKIRT_FLOOR_GAP]));
    return { solid: Manifold.union([...parts, skirt]), teeth };
  } finally {
    for (const t of new Set(temps)) t.delete();
  }
}

function buildPiece(
  wasm: ManifoldToplevel,
  path: CenterPath,
  p: BendTestParams,
  notches: number,
  chamfer: ChamferPlan,
  mount: StripMount,
  openEnds = false,
): Piece {
  const { CrossSection, Manifold } = wasm;
  const temps: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T): T => (temps.push(x), x);

  try {
    const channel = keep(channelSection(wasm, path, p, mount));
    let outline = channel.offset(p.WALL, 'Round', 2, ROUND_SEGMENTS);
    if (notches > 0) {
      keep(outline);
      const outerHalf = p.CHANNEL_W / 2 + p.WALL;
      const cuts = keep(new CrossSection(notchPolygons(path, notches, outerHalf), 'NonZero'));
      outline = outline.subtract(cuts);
    }

    const body = keep(profiledBody(wasm, outline, channel, totalHeight(p), chamfer));
    const pocket = path.bankSpans
      ? keep(bankedChannelVoid(wasm, path, channel, p))
      : keep(channel.extrude(p.CHANNEL_DEPTH + 1).translate([0, 0, p.FLOOR]));
    const r = MARK_HOLE_D / 2;
    const holes = markHoleCenters(path).map((c) =>
      keep(Manifold.cylinder(p.FLOOR + 2, r, r, MARK_HOLE_SEGMENTS).translate([c[0], c[1], -1])),
    );
    const slots =
      mount === 'wall'
        ? wallWireHoles(wasm, channel, path, p).map((cut) => keep(cut))
        : wireSlotCuts(wasm, channel, wireSlots(path).map(slotEnd), { ...p, WIRE_HOLE_D: 0 }).map((cut) => keep(cut));
    const pockets = path.cornerPockets ? cornerPocketSolids(wasm, channel, path, p).map((cut) => keep(cut)) : [];
    const seat = mount === 'wall' ? diffuserSeat(channel, p) : null;
    if (seat) keep(seat);
    const seatCut = seat
      ? [keep(keep(seat.extrude(p.DIFFUSER_T + 1)).translate([0, 0, totalHeight(p) - p.DIFFUSER_T]))]
      : [];
    const rail = mount === 'wall' ? railSection(wasm, path, channel, p) : null;
    const leaning = mount === 'wall' && !path.bankSpans ? leaningPocket(wasm, path, channel, p) : null;
    const catches = mount === 'wall' ? catchSolid(wasm, path, channel, p) : null;
    const inside: Manifold[] = [];
    if (rail) {
      keep(rail.section);
      // 0.01 into the floor: one solid with it.
      inside.push(keep(keep(rail.section.extrude(p.RAIL_H + 0.01)).translate([0, 0, p.FLOOR - 0.01])));
    }
    if (catches) inside.push(keep(catches.solid));
    let solid: Manifold;
    if (inside.length > 0 || leaning) {
      // The holes and the seat of the diffuser are cut after: nothing added ever closes one.
      const hollow = keep(Manifold.difference([body, leaning ? keep(leaning) : pocket]));
      const fitted = keep(Manifold.union([hollow, ...inside]));
      solid = Manifold.difference([fitted, ...holes, ...slots, ...pockets, ...seatCut]);
    } else {
      solid = Manifold.difference([body, pocket, ...holes, ...slots, ...pockets, ...seatCut]);
    }
    const ties = mount === 'wall' ? tieCuts(wasm, path, p) : { cuts: [], count: 0 };
    let tieHoles = 0;
    if (ties.cuts.length > 0) {
      for (const c of ties.cuts) keep(c);
      const before = solid.genus();
      const tied = Manifold.difference([solid, ...ties.cuts]);
      solid.delete();
      solid = tied;
      // Two through holes each, as a rule; where two ties meet inside a corner their holes can join.
      tieHoles = tied.genus() - before;
    }
    const diffuser = mount === 'wall' && p.DIFFUSER_T > 0 ? wallDiffuser(wasm, path, channel, seat ?? channel, p) : undefined;
    if (openEnds) {
      // Everything past the first and the last point of the path goes: end wall, round end of the channel.
      const pts = path.points;
      const lateral = p.CHANNEL_W / 2 + p.WALL + 0.5;
      const reach = lateral + 1;
      const ends: [Vec2, Vec2][] = [
        [pts[0]!, unit(sub(pts[0]!, pts[1]!))],
        [pts[pts.length - 1]!, unit(sub(pts[pts.length - 1]!, pts[pts.length - 2]!))],
      ];
      const boxes = keep(
        new CrossSection(
          ends.map(([c, out]) => orientedRect(add(c, scale(out, reach / 2)), out, leftNormal(out), reach, -lateral, lateral)),
          'NonZero',
        ),
      );
      const cut = keep(keep(boxes.extrude(totalHeight(p) + 2)).translate([0, 0, -1]));
      const trimmed = solid.subtract(cut);
      solid.delete();
      solid = trimmed;
      if (diffuser) {
        const plate = diffuser.solid.subtract(cut);
        diffuser.solid.delete();
        diffuser.solid = plate;
      }
    }
    return { solid, outline, diffuser: diffuser?.solid, railTeeth: rail?.teeth ?? 0, diffuserTeeth: diffuser?.teeth ?? 0, catches: catches?.count ?? 0, ties: ties.count, tieHoles };
  } finally {
    for (const t of new Set(temps)) t.delete();
  }
}

/**
 * Y offset of every part: the next one goes down as far as possible into the hollows
 * of the previous one, keeping at least PACK_GAP mm of distance in plan.
 */
function packOffsets(outlines: readonly CrossSection[]): number[] {
  const first = outlines[0];
  if (!first) return [];
  const offsets = [0];
  let placed = first.offset(PACK_GAP, 'Round', 2, ROUND_SEGMENTS);
  for (let k = 1; k < outlines.length; k++) {
    const outline = outlines[k]!;
    const b = outline.bounds();
    const limit = placed.bounds().max[1] - b.min[1] + PACK_GAP;
    let dy = offsets[k - 1]!;
    for (;;) {
      dy += PACK_STEP;
      if (dy >= limit) break;
      const moved = outline.translate(0, dy);
      const hit = placed.intersect(moved);
      const overlap = hit.area();
      hit.delete();
      moved.delete();
      if (overlap < 1e-9) break;
    }
    offsets.push(dy);
    const grown = outline.translate(0, dy).offset(PACK_GAP, 'Round', 2, ROUND_SEGMENTS);
    const next = placed.add(grown);
    grown.delete();
    placed.delete();
    placed = next;
  }
  placed.delete();
  return offsets;
}

export function resolveBendTestParams(overrides: Partial<BendTestParams> = {}): BendTestParams {
  return {
    CHANNEL_W: DEFAULT_PARAMS.CHANNEL_W,
    CHANNEL_DEPTH: DEFAULT_PARAMS.CHANNEL_DEPTH,
    WALL: DEFAULT_PARAMS.WALL,
    FLOOR: DEFAULT_PARAMS.FLOOR,
    STRIP_W: DEFAULT_PARAMS.STRIP_W,
    STRIP_T: DEFAULT_PARAMS.STRIP_T,
    BANK_TRANSITION_L: DEFAULT_PARAMS.BANK_TRANSITION_L,
    HINGE_PITCH: DEFAULT_PARAMS.HINGE_PITCH,
    WIRE_SLOT_W: DEFAULT_PARAMS.WIRE_SLOT_W,
    WIRE_SLOT_L: DEFAULT_PARAMS.WIRE_SLOT_L,
    SLOT_LIP_CHAMFER: DEFAULT_PARAMS.SLOT_LIP_CHAMFER,
    WIRE_HOLE_D: DEFAULT_PARAMS.WIRE_HOLE_D,
    DIFFUSER_T: DEFAULT_PARAMS.DIFFUSER_T,
    DIFFUSER_CLEARANCE: DEFAULT_PARAMS.DIFFUSER_CLEARANCE,
    DIFFUSER_LEDGE: WALL_DIFFUSER_LEDGE,
    // No skirt: with teeth on both walls the diffuser does not have a side.
    DIFFUSER_SKIRT_T: 0,
    ...WALL_RAIL,
    EDGE_PROFILE: DEFAULT_PARAMS.EDGE_PROFILE,
    CHAMFER_SIZE: DEFAULT_PARAMS.CHAMFER_SIZE,
    CHAMFER_ANGLE: DEFAULT_PARAMS.CHAMFER_ANGLE,
    LAYER_STEP: DEFAULT_PARAMS.LAYER_STEP,
    ...overrides,
  };
}

/** With the defaults the slot is as wide as the channel, on the variants too (channel and +0.4). */
function channelParams(base: BendTestParams, channelW: number): BendTestParams {
  const followsChannel = Math.abs(base.WIRE_SLOT_W - base.CHANNEL_W) < 1e-9;
  return {
    ...base,
    CHANNEL_W: channelW,
    WIRE_SLOT_W: followsChannel ? channelW : Math.min(base.WIRE_SLOT_W, channelW),
  };
}

/** The diffusers side by side as the housings, then turned over: plate on the bed at Z = 0, skirt up. */
function printReadyDiffusers(
  wasm: ManifoldToplevel,
  parts: readonly { solid: Manifold | undefined; dy: number }[],
): Manifold | undefined {
  const placed = parts.flatMap((part) => (part.solid ? [part.solid.translate([0, part.dy, 0])] : []));
  if (placed.length === 0) return undefined;
  const all = wasm.Manifold.union(placed);
  const turned = all.rotate([180, 0, 0]);
  const box = turned.boundingBox();
  const flat = turned.translate([0, 0, -box.min[2]]);
  for (const m of new Set([...placed, all, turned])) if (m !== flat) m.delete();
  return flat;
}

export async function buildBendTest(options: BendTestOptions): Promise<BendTestResult> {
  const wasm = await getManifold();
  const mount = options.mount ?? 'floor';
  const openEnds = mount === 'wall' && options.openEnds === true;
  const base = resolveBendTestParams(openEnds ? { ...options.params, WIRE_HOLE_D: 0 } : options.params);
  if (!MOUNT_KINDS[mount].includes(options.kind)) {
    throw new Error(`Part "${options.kind}" exists only with the strip on the floor.`);
  }
  const path = options.kind === 'arcs' && options.radii ? arcsPath(options.radii) : bendTestPath(options.kind, base.HINGE_PITCH);
  const specs = options.variants
    ? variantWidths(base.CHANNEL_W).map((w, i) => ({ channelW: w, notches: i + 1 }))
    : [{ channelW: base.CHANNEL_W, notches: 0 }];

  // The chamfer depends on WALL and CHANNEL_DEPTH, the same for all the variants.
  const chamfer = planChamfer(base);
  const pieces = specs.map((s) => buildPiece(wasm, path, channelParams(base, s.channelW), s.notches, chamfer, mount, openEnds));
  try {
    const offsets = packOffsets(pieces.map((pc) => pc.outline));
    const placed = pieces.map((pc, i) => pc.solid.translate([0, offsets[i]!, 0]));
    const manifold = wasm.Manifold.union(placed);
    const diffuser = printReadyDiffusers(
      wasm,
      pieces.map((pc, i) => ({ solid: pc.diffuser, dy: offsets[i]! })),
    );
    const info = specs.map((s, i) => ({
      ...s,
      offsetY: offsets[i]!,
      genus: pieces[i]!.solid.genus(),
    }));
    for (const m of placed) m.delete();
    return {
      kind: options.kind,
      mount,
      warnings: mountWarnings(mount, base),
      manifold,
      diffuser,
      status: manifold.status(),
      bounds: manifold.boundingBox(),
      pieces: info,
      pathLength: path.length,
      // A tie is two through holes (the notch and the recess are grooves, they add none), counted on the part.
      expectedHoles:
        expectedHoleCount(path) -
        (mount === 'wall' && !(wallWireHoleD(base) > 0) ? wireSlots(path).length : 0) +
        (pieces[0]?.tieHoles ?? 0),
      chamfer,
      railTeeth: pieces[0]?.railTeeth ?? 0,
      diffuserTeeth: pieces[0]?.diffuserTeeth ?? 0,
      catches: pieces[0]?.catches ?? 0,
      ties: pieces[0]?.ties ?? 0,
    };
  } finally {
    for (const pc of pieces) {
      pc.solid.delete();
      pc.outline.delete();
      pc.diffuser?.delete();
    }
  }
}
