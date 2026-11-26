// Mount heads: small printed parts screwed into the threaded inserts of the anchor holes, as an
// alternative to the backdrop. One fixing screw each, from the wall side, with the head sunk in.
//   'wall':   keyhole that hangs on a screw in the wall;
//   'skadis': hook for the slots of an IKEA SKÅDIS pegboard;
//   'magnet': cup for a disc magnet over the fixing screw; with MAGNET_LIP the magnet slides in from
//             the side under a lip that holds it, so it does not rely on glue alone.
// Every head is built in the position it prints in, without supports.
import type { Box, ErrorStatus, Manifold, ManifoldToplevel } from 'manifold-3d';
import { getManifold } from './manifold';

export type MountKind = 'wall' | 'skadis' | 'magnet';
export const MOUNT_KINDS: readonly MountKind[] = ['wall', 'skadis', 'magnet'];

export interface MountParams {
  /** Clearance hole of the fixing screw (M2.5: 2.9), mm. */
  FIX_HOLE_D: number;
  /** Counterbore of its head (M2.5 cap head Ø4.5: 5.2), mm. */
  FIX_HEAD_D: number;
  /** Height of the screw head, mm. */
  FIX_HEAD_H: number;
  /** Plastic between the screw head and the back of the sign, mm. */
  FIX_SEAT: number;
  /** Distance between the back of the sign and the wall or the board, mm. */
  STANDOFF: number;
  /** Wall screw: head and shank diameters, head height, mm. */
  WALL_HEAD_D: number;
  WALL_SHANK_D: number;
  WALL_HEAD_H: number;
  /** SKÅDIS: slot width and height, board thickness, mm. To be checked on the real board. */
  SKADIS_SLOT_W: number;
  SKADIS_SLOT_H: number;
  SKADIS_BOARD_T: number;
  /** Disc magnet, mm. */
  MAGNET_D: number;
  MAGNET_T: number;
  /** Added to the diameter of the magnet pocket: press fit, mm. */
  MAGNET_FIT: number;
  /**
   * How much the mouth of the cup closes over the magnet, mm: the magnet then slides in from the side.
   * 0: plain cup, magnet pressed in from the top.
   */
  MAGNET_LIP: number;
}

export const MOUNT_DEFAULTS: MountParams = {
  FIX_HOLE_D: 2.9,
  FIX_HEAD_D: 5.2,
  FIX_HEAD_H: 2.8,
  FIX_SEAT: 3,
  STANDOFF: 8,
  WALL_HEAD_D: 8,
  WALL_SHANK_D: 4,
  WALL_HEAD_H: 3.5,
  SKADIS_SLOT_W: 5,
  SKADIS_SLOT_H: 15,
  SKADIS_BOARD_T: 5,
  MAGNET_D: 10,
  MAGNET_T: 3,
  MAGNET_FIT: 0.1,
  MAGNET_LIP: 0.6,
};

/**
 * SKÅDIS hook: how far below the centre of its slot the fixing screw is, mm. The neck of the hook rests
 * on the bottom of the slot; the screw is under the hook, where the screwdriver clears the tab.
 */
export function skadisScrewDrop(overrides: Partial<MountParams> = {}): number {
  const p: MountParams = { ...MOUNT_DEFAULTS, ...overrides };
  return p.SKADIS_SLOT_H / 2 + HOOK_DROP + p.FIX_HEAD_D / 2 + SCREW_BELOW_HOOK;
}

const SEGMENTS = 48;
/** Lip of the keyhole that holds the head of the wall screw, mm. */
const KEYHOLE_LIP = 2;
/** Travel of the wall screw in the keyhole, mm. */
const KEYHOLE_TRAVEL = 9;
const SIDE_WALL = 2.5;
/** How far the SKÅDIS hook drops behind the board, mm. */
const HOOK_DROP = 6;
/** Plastic between the bottom of the hook and the pocket of the fixing screw, mm. */
const SCREW_BELOW_HOOK = 2.5;
const HOOK_TAB_T = 3;
const HOOK_AIR = 0.3;

export interface MountResult {
  kind: MountKind;
  /** To be freed with `delete()` by the caller. */
  manifold: Manifold;
  status: ErrorStatus;
  bounds: Box;
  genus: number;
  /** Distance between the back of the sign and the wall, board or metal sheet, mm. */
  standoff: number;
  /** Longest fixing screw that does not go past an insert seat `seatDepth` deep (under-head length), mm. */
  maxScrew: (seatDepth: number) => number;
  warnings: string[];
}

type Keep = (m: Manifold) => Manifold;

/** Vertical prism with rounded ends between (0, y0) and (0, y1). */
function stadium(wasm: ManifoldToplevel, keep: Keep, y0: number, y1: number, d: number, z0: number, z1: number): Manifold {
  const { Manifold } = wasm;
  const h = z1 - z0;
  return keep(
    Manifold.union([
      keep(Manifold.cylinder(h, d / 2, d / 2, SEGMENTS).translate([0, y0, z0])),
      keep(Manifold.cylinder(h, d / 2, d / 2, SEGMENTS).translate([0, y1, z0])),
      keep(Manifold.cube([d, Math.abs(y1 - y0), h]).translate([-d / 2, Math.min(y0, y1), z0])),
    ]),
  );
}

/** Fixing hole along +z at the origin: clearance all the way, counterbore above `seat`. */
function fixingCut(wasm: ManifoldToplevel, keep: Keep, p: MountParams, top: number): Manifold {
  const { Manifold } = wasm;
  return keep(
    Manifold.union([
      keep(Manifold.cylinder(top + 2, p.FIX_HOLE_D / 2, p.FIX_HOLE_D / 2, SEGMENTS).translate([0, 0, -1])),
      keep(Manifold.cylinder(top + 1 - p.FIX_SEAT, p.FIX_HEAD_D / 2, p.FIX_HEAD_D / 2, SEGMENTS).translate([0, 0, p.FIX_SEAT])),
    ]),
  );
}

/** Back of the sign at z = 0, wall at z = STANDOFF, up on the wall = +y. Prints as built. */
function wallHead(wasm: ManifoldToplevel, keep: Keep, p: MountParams, warnings: string[]): { body: Manifold; standoff: number } {
  const { Manifold } = wasm;
  const needed = p.FIX_SEAT + p.FIX_HEAD_H;
  const keyholeNeeds = 2 + p.WALL_HEAD_H + KEYHOLE_LIP;
  const h = Math.max(p.STANDOFF, needed, keyholeNeeds);
  if (h > p.STANDOFF) warnings.push(`Wall head ${h.toFixed(1)} mm thick instead of ${p.STANDOFF} mm: screws need the room.`);
  const cavityD = p.WALL_HEAD_D + 1;
  const slotD = p.WALL_SHANK_D + 0.5;
  const width = cavityD + 2 * SIDE_WALL;
  // The fixing screw is at the origin; the keyhole is below it, clear of its counterbore.
  const yTop = -(p.FIX_HEAD_D / 2 + 2 + cavityD / 2);
  const yEntry = yTop - KEYHOLE_TRAVEL;
  const yMin = yEntry - cavityD / 2 - SIDE_WALL;
  const yMax = p.FIX_HEAD_D / 2 + SIDE_WALL + 1.5;
  const block = keep(Manifold.cube([width, yMax - yMin, h]).translate([-width / 2, yMin, 0]));
  const lipZ = h - KEYHOLE_LIP;
  const cuts = keep(
    Manifold.union([
      fixingCut(wasm, keep, p, h),
      stadium(wasm, keep, yEntry, yTop, cavityD, lipZ - p.WALL_HEAD_H, lipZ),
      stadium(wasm, keep, yEntry, yTop, slotD, lipZ - 0.1, h + 1),
      keep(Manifold.cylinder(KEYHOLE_LIP + 1.1, cavityD / 2, cavityD / 2, SEGMENTS).translate([0, yEntry, lipZ - 0.1])),
    ]),
  );
  return { body: block.subtract(cuts), standoff: h };
}

/** Air above a magnet that slides in under the lip, mm. */
const MAGNET_SLIDE_AIR = 0.2;

/**
 * Back of the sign at z = 0. The magnet covers the fixing screw. Without lip it is flush with the top,
 * pressed in. With MAGNET_LIP the cup is open towards +x: the magnet slides in from there, under a 45°
 * lip that runs along the two sides and around the closed end, and sits MAGNET_LIP below the top.
 */
function magnetHead(wasm: ManifoldToplevel, keep: Keep, p: MountParams, warnings: string[]): { body: Manifold; standoff: number } {
  const { Manifold } = wasm;
  const lip = Math.max(p.MAGNET_LIP, 0);
  const sliding = lip > 0;
  const pocketD = p.MAGNET_D + p.MAGNET_FIT + (sliding ? 0.1 : 0);
  const cavityH = p.MAGNET_T + (sliding ? MAGNET_SLIDE_AIR : 0);
  const base = p.FIX_SEAT + p.FIX_HEAD_H;
  const h = base + cavityH + lip;
  if (pocketD < p.FIX_HEAD_D) warnings.push(`A ${p.MAGNET_D} mm magnet is smaller than the screw head pocket: it has no ledge to sit on.`);
  if (sliding && pocketD - 2 * lip < p.MAGNET_D / 2) warnings.push(`A ${lip} mm lip covers most of the ${p.MAGNET_D} mm magnet.`);
  const outerD = Math.max(pocketD, p.FIX_HEAD_D) + 2 * SIDE_WALL;
  const body = keep(Manifold.cylinder(h, outerD / 2, outerD / 2, SEGMENTS * 2));
  const r = pocketD / 2;
  const parts: Manifold[] = [fixingCut(wasm, keep, p, h)];
  if (!sliding) {
    parts.push(keep(Manifold.cylinder(cavityH + 1, r, r, SEGMENTS).translate([0, 0, base])));
  } else {
    // Each solid swept from the centre out of the body along +x.
    const sweep = (height: number, low: number, high: number, z: number): Manifold =>
      keep(
        Manifold.hull([
          keep(Manifold.cylinder(height, low, high, SEGMENTS).translate([0, 0, z])),
          keep(Manifold.cylinder(height, low, high, SEGMENTS).translate([outerD, 0, z])),
        ]),
      );
    parts.push(
      sweep(cavityH + 0.01, r, r, base),
      sweep(lip, r, r - lip, base + cavityH),
      sweep(1, r - lip, r - lip, h - 0.01),
    );
  }
  return { body: body.subtract(keep(Manifold.union(parts))), standoff: h };
}

/**
 * Built standing on its top face, the way it prints: x across the slot, y from the back of the sign
 * (y = 0) towards the board, z down the board. The hook goes into a slot and drops HOOK_DROP.
 */
function skadisHead(wasm: ManifoldToplevel, keep: Keep, p: MountParams, warnings: string[]): { body: Manifold; standoff: number } {
  const { Manifold } = wasm;
  const base = Math.max(p.STANDOFF, p.FIX_SEAT + p.FIX_HEAD_H);
  if (base > p.STANDOFF) warnings.push(`SKÅDIS head ${base.toFixed(1)} mm thick instead of ${p.STANDOFF} mm: the screw needs the room.`);
  const hookW = p.SKADIS_SLOT_W - 0.4;
  const hookH = p.SKADIS_SLOT_H - 0.6;
  const neckH = hookH - HOOK_DROP;
  if (neckH < 4) warnings.push(`SKÅDIS slot ${p.SKADIS_SLOT_H} mm tall: the neck of the hook is only ${neckH.toFixed(1)} mm.`);
  const neckL = p.SKADIS_BOARD_T + HOOK_AIR;
  const baseW = Math.max(p.FIX_HEAD_D + 2 * SIDE_WALL, hookW + 4);
  // The fixing screw sits below the hook, where the screwdriver clears the tab.
  const screwZ = hookH + p.FIX_HEAD_D / 2 + SCREW_BELOW_HOOK;
  const baseH = screwZ + p.FIX_HEAD_D / 2 + SIDE_WALL;
  const solid = keep(
    Manifold.union([
      keep(Manifold.cube([baseW, base, baseH]).translate([-baseW / 2, 0, 0])),
      keep(Manifold.cube([hookW, neckL + 0.1, neckH]).translate([-hookW / 2, base - 0.1, 0])),
      keep(Manifold.cube([hookW, HOOK_TAB_T, hookH]).translate([-hookW / 2, base + neckL, 0])),
    ]),
  );
  // z of the fixing cut becomes +y.
  const cut = keep(fixingCut(wasm, keep, p, base).rotate([-90, 0, 0]).translate([0, 0, screwZ]));
  return { body: solid.subtract(cut), standoff: base };
}

export async function buildMountHead(kind: MountKind, overrides: Partial<MountParams> = {}): Promise<MountResult> {
  const wasm = await getManifold();
  const p: MountParams = { ...MOUNT_DEFAULTS, ...overrides };
  const trash: Manifold[] = [];
  const keep: Keep = (m) => {
    trash.push(m);
    return m;
  };
  const warnings: string[] = [];
  try {
    const build = kind === 'wall' ? wallHead : kind === 'magnet' ? magnetHead : skadisHead;
    const { body: manifold, standoff } = build(wasm, keep, p, warnings);
    return {
      kind,
      manifold,
      status: manifold.status(),
      bounds: manifold.boundingBox(),
      genus: manifold.genus(),
      standoff,
      maxScrew: (seatDepth) => p.FIX_SEAT + Math.max(seatDepth, 0),
      warnings,
    };
  } finally {
    for (const m of trash) m.delete();
  }
}
