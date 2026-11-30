import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { Manifold, Vec2 } from 'manifold-3d';
import { resolveParams, totalHeight } from '../src/config';
import { anchorHoleCount } from '../src/export/bom';
import { toDxf } from '../src/export/dxf';
import { anchorHolesAlong, placeAnchorHoles } from '../src/geometry/holes';
import { buildHousing, type HousingPath } from '../src/geometry/housing';
import { tieOffsets, tieTargets } from '../src/geometry/ties';
import { getManifold } from '../src/geometry/manifold';
import type { Point } from '../src/geometry/rasterize';
import { sourceFromPaths } from '../src/geometry/segment';
import { buildStrip } from '../src/geometry/strip';
import type { FontBytesReader } from '../src/fonts/loadFont';
import { generateSign } from '../src/worker/generate';
import { cpuMs } from './cpuTime';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

// The openings the housing can still make without a connector size: round holes at the ends and along the
// path, or the old slots. The tests below that are about them switch the connector opening off.
const NO_CONNECTOR = { CONNECTOR_L: 0, CONNECTOR_W: 0, WIRE_HOLE_D: 8, PATH_HOLE_D: 4, TIE_HOLE_D: 0, DIFFUSER_LEDGE: 0, DIFFUSER_SKIRT_T: 0, ANCHOR_GRID: 0, ANCHOR_HOLE_DEPTH: 3, FLOOR: 4 };
// A strip that takes at most 40° per hinge: a 90° cusp splits it in two.
const BENDABLE = resolveParams({ STRIP_ID: 'cob-5mm', HINGE_PITCH: 10, HINGE_MAX_DEG: 40, CHANNEL_W: 5.4, ...NO_CONNECTOR });
const P = resolveParams({ STRIP_ID: 'ws2812b-60', ...NO_CONNECTOR });
/** What a customer gets: connector openings, diffuser on its step with the skirt. */
const NOW = resolveParams({});

function line(length: number, id: number, origin: Vec2 = [0, 0]): HousingPath {
  return {
    id,
    points: [origin, [origin[0] + length, origin[1]]],
    closed: false,
    lengthMm: length,
    hinges: [],
  };
}

async function sliceArea(solid: Manifold, z: number, c: Vec2, half = 0.08): Promise<number> {
  const { CrossSection } = await getManifold();
  const slice = solid.slice(z);
  const box = new CrossSection([
    [
      [c[0] - half, c[1] - half],
      [c[0] + half, c[1] - half],
      [c[0] + half, c[1] + half],
      [c[0] - half, c[1] + half],
    ],
  ]);
  const hit = slice.intersect(box);
  const area = hit.area();
  hit.delete();
  box.delete();
  slice.delete();
  return area;
}

describe('anchor holes', () => {
  it('same stations as the BOM, and skips a crossing closer than 10 mm', () => {
    expect(anchorHoleCount(15, P)).toBe(0);
    expect(anchorHoleCount(50, P)).toBe(2);
    expect(anchorHoleCount(200, P)).toBe(3);
    const linePts: Vec2[] = Array.from({ length: 21 }, (_, i) => [i * 10, 0]);
    const holes = anchorHolesAlong(linePts, [[80, 0]], P);
    expect(holes.map((h) => h.along)).toEqual([16, 90, 156]);
  });
});

describe('moved holes', () => {
  it('short segment with wire slots at both ends: the holes move, or a warning is left', () => {
    const moved = placeAnchorHoles(
      [
        [0, 0],
        [70, 0],
      ],
      P,
      { occupies: (x) => x < 20 || x > 50, segmentId: 1 },
    );
    expect(moved.holes.map((hole) => hole.along)).toEqual([20, 50]);
    expect(moved.warnings).toEqual([]);
    expect(moved.holes).toHaveLength(P.ANCHOR_MIN_PER_SEGMENT);

    const short = placeAnchorHoles(
      [
        [0, 0],
        [30, 0],
      ],
      P,
      { occupies: (x) => x < 14 || x > 16, segmentId: 2 },
    );
    expect(short.holes.length).toBeLessThan(P.ANCHOR_MIN_PER_SEGMENT);
    expect(short.warnings).toHaveLength(1);
    expect(short.warnings[0]).toContain('Segment 2');
    expect(short.warnings[0]).toContain('(15.0, 0.0)');
    for (const hole of short.holes) expect(hole.along).toBeGreaterThanOrEqual(14);
  });
});

describe('housing', () => {
  it('straight: a round wire hole at each end, inside the channel, with the floor left around it', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(80, 1)], crossings: [], unlit: [], params: P });
    try {
      expect(P.WIRE_HOLE_D).toBe(8);
      expect(built.solid.status()).toBe('NoError');
      expect(built.holes.wireSlots.map((s) => s.role)).toEqual(['DIN', 'DOUT']);
      const floorZ = P.FLOOR / 2;
      const voidAt = async (c: Vec2) => (await sliceArea(built.solid, floorZ, c)) < 1e-6;
      const solidAt = async (c: Vec2) => (await sliceArea(built.solid, floorZ, c)) > 0.01;
      // DOUT end, at x = 80: the hole sits halfway along the last WIRE_SLOT_L, that is at x = 77.
      const cx = 80 - P.WIRE_SLOT_L / 2;
      const r = P.WIRE_HOLE_D / 2;
      expect(await voidAt([cx, 0])).toBe(true);
      expect(await voidAt([cx + r - 0.3, 0])).toBe(true);
      expect(await voidAt([cx, r - 0.3])).toBe(true);
      // Around the hole the floor is there: towards the strip, towards the end of the channel, at the sides.
      expect(await solidAt([cx - r - 0.4, 0])).toBe(true);
      expect(await solidAt([cx + r + 0.4, 0])).toBe(true);
      expect(await solidAt([cx, r + 0.4])).toBe(true);
      expect(await solidAt([cx, -(r + 0.4)])).toBe(true);
      // The outline of the hole for DXF and backdrop is a circle of that diameter, centred there.
      const dout = built.holes.wireSlots.find((slot) => slot.role === 'DOUT')!;
      const xs = dout.points.map((q) => q[0]);
      const ys = dout.points.map((q) => q[1]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(P.WIRE_HOLE_D, 1);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(P.WIRE_HOLE_D, 1);
      expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(cx, 1);
      expect(built.solid.decompose()).toHaveLength(1);
      // The cable goes through the large hole of the first end: there is no second one next to it.
      expect(built.holes.cable).toMatchObject({ x: P.WIRE_SLOT_L / 2, y: 0 });
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('small holes along the whole path, at a regular pitch, away from the other holes', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(200, 1)], crossings: [], unlit: [], params: P });
    try {
      expect([P.PATH_HOLE_D, P.PATH_HOLE_PITCH]).toEqual([4, 12]);
      const holes = built.holes.pathHoles;
      expect(holes.length).toBeGreaterThan(8);
      for (const hole of holes) {
        expect(hole.d).toBe(4);
        expect(hole.y).toBeCloseTo(0, 6);
      }
      // Regular pitch: the distances between neighbouring holes are multiples of the same pitch (where an
      // anchor took the place of a hole, the jump is double).
      const xs = holes.map((hole) => hole.x).sort((a, b) => a - b);
      const step = Math.min(...xs.slice(1).map((x, i) => x - xs[i]!));
      expect(step).toBeGreaterThan(11);
      expect(step).toBeLessThan(13);
      for (let i = 1; i < xs.length; i++) expect(((xs[i]! - xs[i - 1]!) / step) % 1).toBeCloseTo(0, 6);
      // Between a small hole and any other hole at least 1.5 mm of floor is left.
      const others = [
        ...built.holes.anchors.map((hole) => ({ x: hole.x, r: P.ANCHOR_HOLE_D / 2 })),
        { x: P.WIRE_SLOT_L / 2, r: P.WIRE_HOLE_D / 2 },
        { x: 200 - P.WIRE_SLOT_L / 2, r: P.WIRE_HOLE_D / 2 },
      ];
      for (const hole of holes) for (const other of others) expect(Math.abs(hole.x - other.x) - other.r - 2).toBeGreaterThanOrEqual(1.5 - 1e-6);
      // They are through holes, and between two holes the floor is there.
      const floorZ = P.FLOOR / 2;
      expect(await sliceArea(built.solid, floorZ, [xs[2]!, 0])).toBeLessThan(1e-6);
      expect(await sliceArea(built.solid, floorZ, [xs[2]! + step / 2, 0])).toBeGreaterThan(0.01);
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
    const none = buildHousing(wasm, { paths: [line(200, 1)], crossings: [], unlit: [], params: { ...P, PATH_HOLE_D: 0 } });
    try {
      expect(none.holes.pathHoles).toEqual([]);
    } finally {
      none.solid.delete();
      none.diffuser.delete();
    }
  });

  it('the hole is never wider than the channel', async () => {
    const wasm = await getManifold();
    const narrow = { ...P, CHANNEL_W: 3, WIRE_SLOT_W: 3, WIRE_HOLE_D: 8 };
    const built = buildHousing(wasm, { paths: [line(80, 1)], crossings: [], unlit: [], params: narrow });
    try {
      const dout = built.holes.wireSlots.find((slot) => slot.role === 'DOUT')!;
      const ys = dout.points.map((q) => q[1]);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(3 + 1e-6);
      expect(built.solid.decompose()).toHaveLength(1);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('WIRE_HOLE_D 0 and PATH_HOLE_D 0: through slots as before, blind anchor, cable and diffuser', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(80, 1)], crossings: [], unlit: [], params: { ...P, WIRE_HOLE_D: 0, PATH_HOLE_D: 0 } });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.diffuser.status()).toBe('NoError');
      expect(built.holes.anchors.map((h) => h.x)).toEqual([16, 64]);
      expect(built.holes.cable).toMatchObject({ x: 0, y: 0, d: P.CABLE_HOLE_D });
      expect(built.holes.wireSlots.map((s) => s.role)).toEqual(['DIN', 'DOUT']);
      expect(built.outline.length).toBeGreaterThan(0);

      const floorZ = P.FLOOR / 2;
      const channelZ = P.FLOOR + P.CHANNEL_DEPTH / 2;
      const voidAt = async (z: number, c: Vec2) => (await sliceArea(built.solid, z, c)) < 1e-6;
      const solidAt = async (z: number, c: Vec2) => (await sliceArea(built.solid, z, c)) > 0.01;

      expect(await voidAt(floorZ, [-2, 0])).toBe(true);
      expect(await solidAt(floorZ, [P.WIRE_SLOT_L + 2, 0])).toBe(true);
      expect(await voidAt(floorZ, [0, 2.9])).toBe(true);
      expect(await voidAt(channelZ, [40, 0])).toBe(true);
      expect(await solidAt(channelZ, [40, P.CHANNEL_W / 2 + 1])).toBe(true);
      expect(await voidAt(1, [16, 0])).toBe(true);
      expect(await solidAt(P.ANCHOR_HOLE_DEPTH + 0.5, [16, 0])).toBe(true);

      const cap = -(P.CHANNEL_W / 2);
      expect(await voidAt(floorZ, [cap + 0.2, 0])).toBe(true);
      expect(await solidAt(floorZ, [cap - 0.3, 0])).toBe(true);

      const lidZ = totalHeight(P) - P.DIFFUSER_T / 2;
      expect(built.diffuser.boundingBox().min[2]).toBeCloseTo(totalHeight(P) - P.DIFFUSER_T, 5);
      expect(built.diffuser.boundingBox().max[2]).toBeCloseTo(totalHeight(P), 5);
      expect(await sliceArea(built.diffuser, lidZ, [40, 0])).toBeGreaterThan(0.01);
      expect(await sliceArea(built.diffuser, lidZ, [40, P.CHANNEL_W / 2 - 0.05])).toBeLessThan(1e-6);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('DIFFUSER_LEDGE: the diffuser is wider than the channel and rests on a step', async () => {
    const wasm = await getManifold();
    const ledged = { ...P, DIFFUSER_LEDGE: 0.6 };
    const built = buildHousing(wasm, { paths: [line(80, 1)], crossings: [], unlit: [], params: ledged });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.diffuser.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
      const lidZ = totalHeight(P) - P.DIFFUSER_T / 2;
      const underZ = totalHeight(P) - P.DIFFUSER_T - 0.3;
      const onStep: Vec2 = [40, P.CHANNEL_W / 2 + 0.3];
      // On the step: diffuser at the height of the lid, wall right under it.
      expect(await sliceArea(built.diffuser, lidZ, onStep)).toBeGreaterThan(0.01);
      expect(await sliceArea(built.solid, lidZ, onStep)).toBeLessThan(1e-6);
      expect(await sliceArea(built.solid, underZ, onStep)).toBeGreaterThan(0.01);
      // Beyond the step the wall goes up to the top, and the diffuser stops.
      const beyond: Vec2 = [40, P.CHANNEL_W / 2 + 0.6 + 0.4];
      expect(await sliceArea(built.solid, lidZ, beyond)).toBeGreaterThan(0.01);
      expect(await sliceArea(built.diffuser, lidZ, beyond)).toBeLessThan(1e-6);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('DIFFUSER_LEDGE wider than the wall allows: at least 0.8 mm of wall stays on top', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(80, 1)], crossings: [], unlit: [], params: { ...P, DIFFUSER_LEDGE: 2 } });
    try {
      const lidZ = totalHeight(P) - P.DIFFUSER_T / 2;
      expect(await sliceArea(built.solid, lidZ, [40, P.CHANNEL_W / 2 + P.WALL - 0.4])).toBeGreaterThan(0.01);
      expect(built.solid.decompose()).toHaveLength(1);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it("at a crossing the channel continues and the floor does not", async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, {
      paths: [line(20, 1), line(24, 2, [26, 0])],
      crossings: [[23, 0]],
      unlit: [],
      params: P,
    });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.holes.wireSlots.map((s) => s.role)).toEqual(['DIN', 'DOUT']);
      const floor = 2;
      const channelZ = P.FLOOR + 2;
      expect(await sliceArea(built.solid, channelZ, [23, 0])).toBeLessThan(1e-6);
      expect(await sliceArea(built.solid, floor, [23, 0])).toBeGreaterThan(0.01);
      expect(await sliceArea(built.solid, floor, [21, 0])).toBeGreaterThan(0.01);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('on an arc the channel keeps its width: the strip follows the wall', async () => {
    const pts: Vec2[] = [];
    for (let i = 0; i <= 180; i++) {
      const a = (i * Math.PI) / 180;
      pts.push([40 * Math.cos(a), 40 * Math.sin(a)]);
    }
    const wasm = await getManifold();
    const built = buildHousing(wasm, {
      paths: [{ id: 1, points: pts, closed: false, lengthMm: Math.PI * 40, hinges: [] }],
      crossings: [],
      unlit: [],
      params: P,
    });
    try {
      expect(built.solid.status()).toBe('NoError');
      const z = P.FLOOR + P.CHANNEL_DEPTH / 2;
      // At the top of the arc, (0, 40): void up to half the width on both sides, wall just beyond.
      for (const side of [-1, 1]) {
        expect(await sliceArea(built.solid, z, [0, 40 + side * (P.CHANNEL_W / 2 - 0.2)], 0.04)).toBeLessThan(1e-6);
        expect(await sliceArea(built.solid, z, [0, 40 + side * (P.CHANNEL_W / 2 + 0.2)], 0.04)).toBeGreaterThan(0.005);
      }
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('the bosses stick out of the back and the hole stays inside them', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, {
      paths: [line(80, 1)],
      crossings: [],
      unlit: [],
      params: resolveParams({ ANCHOR_BOSS: true, ...NO_CONNECTOR }),
    });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.boundingBox().min[2]).toBeCloseTo(-P.ANCHOR_BOSS_H, 2);
      expect(await sliceArea(built.solid, -P.ANCHOR_BOSS_H + 1, [16, 0])).toBeLessThan(1e-6);
      expect(await sliceArea(built.solid, -1, [16, 0])).toBeGreaterThan(0.01);
      expect(await sliceArea(built.solid, 1, [16, 0])).toBeGreaterThan(0.01);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });
});

describe('connector openings and skirt', () => {
  it('straight: an opening for the connector at each end, along the channel, clear of the walls', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(120, 1)], crossings: [], unlit: [], params: NOW });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
      expect(built.holes.wireSlots.map((s) => [s.role, s.connector])).toEqual([['DIN', true], ['DOUT', true]]);
      expect(built.holes.pathHoles).toEqual([]);
      // 16 × 6 mm connector plus 0.3 mm of air per side, lying along the channel.
      const dout = built.holes.wireSlots.find((slot) => slot.role === 'DOUT')!;
      const xs = dout.points.map((q) => q[0]);
      const ys = dout.points.map((q) => q[1]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(16.6, 1);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(6.6, 1);
      // It goes 2 mm past the end of the centreline, into the rounded end.
      expect(Math.max(...xs)).toBeCloseTo(122, 1);
      const floorZ = NOW.FLOOR / 2;
      expect(await sliceArea(built.solid, floorZ, [112, 0])).toBeLessThan(1e-6);
      // Floor is left at the sides, under the foot of the walls, and past the opening on both sides.
      expect(await sliceArea(built.solid, floorZ, [112, 4.2])).toBeGreaterThan(0.01);
      expect(await sliceArea(built.solid, floorZ, [112, -4.2])).toBeGreaterThan(0.01);
      expect(await sliceArea(built.solid, floorZ, [123.5, 0])).toBeGreaterThan(0.01);
      expect(await sliceArea(built.solid, floorZ, [104, 0])).toBeGreaterThan(0.01);
      // The cable leaves through the first opening: no hole of its own.
      expect(built.holes.cable!.x).toBeCloseTo(16.6 / 2 - 2, 1);
      expect(await sliceArea(built.solid, floorZ, [0, 0])).toBeLessThan(1e-6);
      // The anchors keep away from the openings.
      for (const anchor of built.holes.anchors) {
        expect(anchor.x).toBeGreaterThan(14.6 + 3);
        expect(anchor.x).toBeLessThan(120 - 14.6 - 3);
      }
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('a closed loop has two openings end to end at its seam', async () => {
    const wasm = await getManifold();
    const ring: Vec2[] = [];
    for (let i = 0; i < 120; i++) ring.push([40 * Math.cos((i * Math.PI) / 60), 40 * Math.sin((i * Math.PI) / 60)]);
    const built = buildHousing(wasm, {
      paths: [{ id: 1, points: ring, closed: true, lengthMm: 2 * Math.PI * 40, hinges: [] }],
      crossings: [],
      unlit: [],
      params: NOW,
    });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
      expect(built.holes.wireSlots.map((s) => s.role).sort()).toEqual(['DIN', 'DOUT']);
      // One on each side of the seam, at (40, 0).
      const ys = built.holes.wireSlots.map((slot) => slot.points.reduce((sum, q) => sum + q[1], 0) / slot.points.length);
      expect(Math.min(...ys)).toBeLessThan(-3);
      expect(Math.max(...ys)).toBeGreaterThan(3);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('a dot 12.5 mm long: the opening against its start, a seat for an insert under its far end', async () => {
    const wasm = await getManifold();
    expect(NOW.DOT_MIN_L).toBe(12.5);
    const dot: HousingPath = { id: 2, points: [[0, 0], [12.5, 0]], closed: false, lengthMm: 12.5, hinges: [], dot: true };
    const built = buildHousing(wasm, { paths: [dot], crossings: [], unlit: [], params: NOW });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
      expect(built.holes.wireSlots).toHaveLength(1);
      const xs = built.holes.wireSlots[0]!.points.map((q) => q[0]);
      // The whole 16.6 mm opening, from 3.5 mm before the start of the centreline.
      expect(Math.min(...xs)).toBeCloseTo(-3.5, 1);
      expect(Math.max(...xs)).toBeCloseTo(13.1, 1);
      // One seat, off the grid, 1 mm inside the outline at the far end and 1.5 mm of floor from the opening.
      expect(built.holes.anchors).toHaveLength(1);
      const seat = built.holes.anchors[0]!;
      expect(seat.y).toBeCloseTo(0, 6);
      expect(seat.x).toBeCloseTo(12.5 + 5 + NOW.WALL - 1.6 - 1, 6);
      expect(seat.x - 1.6 - 13.1).toBeGreaterThanOrEqual(1.5 - 0.05);
      expect(built.mountGrid!.offGrid).toEqual([{ x: seat.x, y: seat.y }]);
      // Blind from the back.
      expect(await sliceArea(built.solid, 2, [seat.x, 0])).toBeLessThan(1e-6);
      expect(await sliceArea(built.solid, NOW.FLOOR + 0.1, [seat.x + 1.2, 0])).toBeGreaterThan(0.01);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('a dot too short for both keeps the opening in its middle and has no seat', async () => {
    const wasm = await getManifold();
    const dot: HousingPath = { id: 2, points: [[0, 0], [7, 0]], closed: false, lengthMm: 7, hinges: [], dot: true };
    const built = buildHousing(wasm, { paths: [dot], crossings: [], unlit: [], params: NOW });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
      expect(built.holes.dotWires).toEqual([]);
      expect(built.holes.anchors).toEqual([]);
      expect(built.holes.wireSlots).toHaveLength(1);
      const opening = built.holes.wireSlots[0]!;
      expect(opening.connector).toBe(true);
      const xs = opening.points.map((q) => q[0]);
      const ys = opening.points.map((q) => q[1]);
      // Centred on the dot, as wide as the connector, as long as the floor of the dot allows: 1 mm is
      // left at the foot of the walls all around.
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(3.5, 1);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(6.6, 1);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(12);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(-NOW.CHANNEL_W / 2 + 1 - 1e-6);
      expect(Math.max(...xs)).toBeLessThanOrEqual(7 + NOW.CHANNEL_W / 2 - 1 + 1e-6);
      expect(await sliceArea(built.solid, NOW.FLOOR / 2, [3.5, 0])).toBeLessThan(1e-6);
      // The dot has its skirt too.
      expect(built.diffuser.boundingBox().min[2]).toBeCloseTo(NOW.FLOOR + 0.3, 3);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('the diffuser rests on the step and its skirt goes down along the right wall only', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(120, 1)], crossings: [], unlit: [], params: NOW });
    try {
      expect(built.diffuser.status()).toBe('NoError');
      expect(built.diffuser.decompose()).toHaveLength(1);
      const top = totalHeight(NOW);
      const box = built.diffuser.boundingBox();
      expect(box.max[2]).toBeCloseTo(top, 3);
      // The skirt stops 0.3 mm above the floor.
      expect(box.min[2]).toBeCloseTo(NOW.FLOOR + 0.3, 3);
      // The plate is wider than the channel: it sits on the 1 mm step.
      expect(box.max[1] - box.min[1]).toBeCloseTo(NOW.CHANNEL_W + 2 * NOW.DIFFUSER_LEDGE - 2 * NOW.DIFFUSER_CLEARANCE, 1);
      // Travelling along +x the right wall is at y = −5: the skirt is there, not on the left.
      const mid = NOW.FLOOR + NOW.CHANNEL_DEPTH / 2;
      expect(await sliceArea(built.diffuser, mid, [60, -(NOW.CHANNEL_W / 2 - 0.5)])).toBeGreaterThan(0.01);
      expect(await sliceArea(built.diffuser, mid, [60, NOW.CHANNEL_W / 2 - 0.5])).toBeLessThan(1e-6);
      expect(await sliceArea(built.diffuser, mid, [60, 0])).toBeLessThan(1e-6);
      // The step is cut in the housing: just outside the channel, at the height of the plate, there is no wall.
      expect(await sliceArea(built.solid, top - NOW.DIFFUSER_T / 2, [60, NOW.CHANNEL_W / 2 + 0.5])).toBeLessThan(1e-6);
      expect(await sliceArea(built.solid, mid, [60, NOW.CHANNEL_W / 2 + 0.5])).toBeGreaterThan(0.01);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });
});

describe('ties', () => {
  it('one at each end of the strip and the others in between, close to the pitch', () => {
    expect(tieTargets(120, 20, 40)).toEqual([20, 60, 100]);
    expect(tieTargets(100, 20, 40).map((s) => Math.round(s))).toEqual([20, 50, 80]);
    // A short stretch has one, in the middle; one that is all openings has none.
    expect(tieTargets(50, 20, 40)).toEqual([25]);
    expect(tieTargets(30, 20, 40)).toEqual([]);
    expect(tieTargets(120, 20, 0)).toEqual([]);
  });

  it('straight: a hole in the floor in front of the strip, one down the left wall, a notch and a recess', async () => {
    const wasm = await getManifold();
    const build = (params = NOW) => buildHousing(wasm, { paths: [line(120, 1)], crossings: [], unlit: [], params });
    const built = build();
    const bare = build({ ...NOW, TIE_HOLE_D: 0 });
    try {
      expect([NOW.TIE_HOLE_D, NOW.TIE_PITCH]).toEqual([1.2, 40]);
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
      expect(built.warnings).toEqual(bare.warnings);
      expect(bare.holes.ties).toEqual([]);
      const ties = built.holes.ties;
      expect(ties).toHaveLength(3);
      // Two through holes each: the notch and the recess are grooves.
      expect(built.solid.genus()).toBe(bare.solid.genus() + 2 * ties.length);
      const at = tieOffsets(NOW);
      expect([at.floor, at.wall]).toEqual([NOW.CHANNEL_W / 2 - NOW.STRIP_T - 0.4 - 0.6, NOW.CHANNEL_W / 2 + NOW.WALL / 2]);
      const top = totalHeight(NOW);
      for (const tie of ties) {
        // On the left of the path, clear of the connector openings and of the seats.
        expect([tie.y, tie.wy]).toEqual([at.floor, at.wall]);
        expect(tie.wx).toBeCloseTo(tie.x, 9);
        expect(tie.x).toBeGreaterThan(14.6 + 4);
        expect(tie.x).toBeLessThan(120 - 14.6 - 4);
        for (const anchor of built.holes.anchors) expect(Math.hypot(anchor.x - tie.x, anchor.y - tie.y)).toBeGreaterThan(NOW.ANCHOR_HOLE_D / 2 + 2);
        const z = { floor: NOW.FLOOR - 1, wall: NOW.FLOOR + 5, notch: NOW.FLOOR + NOW.STRIP_W + 1, recess: 0.5 };
        expect(await sliceArea(built.solid, z.floor, [tie.x, tie.y])).toBeLessThan(1e-6);
        expect(await sliceArea(built.solid, z.wall, [tie.x, tie.wy])).toBeLessThan(1e-6);
        expect(await sliceArea(built.solid, top - 0.1, [tie.x, tie.wy])).toBeLessThan(1e-6);
        // The wall is whole on both sides of its hole, and between the hole and the strip.
        expect(await sliceArea(built.solid, z.wall, [tie.x, tie.wy - 0.85])).toBeGreaterThan(0.01);
        expect(await sliceArea(built.solid, z.wall, [tie.x, tie.wy + 0.85])).toBeGreaterThan(0.01);
        // Over the strip the notch joins the channel to the hole; next to it the wall is there.
        expect(await sliceArea(built.solid, z.notch, [tie.x, NOW.CHANNEL_W / 2 + 0.3])).toBeLessThan(1e-6);
        expect(await sliceArea(built.solid, z.notch, [tie.x + 2, NOW.CHANNEL_W / 2 + 0.3])).toBeGreaterThan(0.01);
        // Under the floor the recess for the knot, 1.5 mm deep.
        expect(await sliceArea(built.solid, z.recess, [tie.x, 4])).toBeLessThan(1e-6);
        expect(await sliceArea(built.solid, 2.5, [tie.x, 4])).toBeGreaterThan(0.01);
      }
      // The diffuser is the same: nothing of a tie is in it.
      expect(built.diffuser.volume()).toBeCloseTo(bare.diffuser.volume(), 6);
    } finally {
      for (const m of [built, bare]) {
        m.solid.delete();
        m.diffuser.delete();
      }
    }
  });

  it('a wall too thin for the hole: no ties, and a warning', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(120, 1)], crossings: [], unlit: [], params: { ...NOW, TIE_HOLE_D: 2 } });
    try {
      expect(built.holes.ties).toEqual([]);
      expect(built.warnings.filter((w) => w.includes('TIE_HOLE_D'))).toHaveLength(1);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('two strokes side by side and a loop: every tie keeps its two holes, none in a wall that is not there', async () => {
    const wasm = await getManifold();
    const ring: Vec2[] = [];
    for (let i = 0; i < 120; i++) ring.push([200 + 30 * Math.cos((i * Math.PI) / 60), 30 * Math.sin((i * Math.PI) / 60)]);
    // The second stroke runs 13 mm above the first: the wall between their channels is shared.
    const paths: HousingPath[] = [
      line(120, 1),
      line(120, 2, [0, 13]),
      { id: 3, points: ring, closed: true, lengthMm: 2 * Math.PI * 30, hinges: [] },
    ];
    const build = (params = NOW) => buildHousing(wasm, { paths, crossings: [], unlit: [], params });
    const built = build();
    const bare = build({ ...NOW, TIE_HOLE_D: 0 });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(bare.solid.decompose().length);
      const ties = built.holes.ties;
      expect(new Set(ties.map((tie) => tie.segmentId))).toEqual(new Set([1, 2, 3]));
      expect(ties.filter((tie) => tie.segmentId === 3).length).toBeGreaterThanOrEqual(3);
      expect(built.solid.genus()).toBe(bare.solid.genus() + 2 * ties.length);
      const wallZ = NOW.FLOOR + 5;
      for (const tie of ties) {
        expect(await sliceArea(built.solid, wallZ, [tie.wx, tie.wy])).toBeLessThan(1e-6);
        expect(await sliceArea(bare.solid, wallZ, [tie.wx, tie.wy], 0.8)).toBeGreaterThan(1.6 * 1.6 - 0.01);
        expect(await sliceArea(bare.solid, NOW.FLOOR / 2, [tie.x, tie.y], 0.8)).toBeGreaterThan(1.6 * 1.6 - 0.01);
      }
    } finally {
      for (const m of [built, bare]) {
        m.solid.delete();
        m.diffuser.delete();
      }
    }
  });
});

describe('corner pocket', () => {
  it('90° cusp: two segments, one pocket, manifold mesh', async () => {
    const arm = 40;
    const pts: Point[] = [];
    for (let t = arm; t > 0; t -= 1) pts.push([-t, t]);
    pts.push([0, 0]);
    for (let t = 1; t <= arm; t += 1) pts.push([t, t]);
    const model = buildStrip(sourceFromPaths([{ points: pts }]), BENDABLE, 100);
    expect(model.chains).toHaveLength(2);
    expect(model.bom.corners).toHaveLength(1);
    expect(model.bom.corners[0]!.wireMm).toBe(0);
    expect(model.bom.wireSlots).toBe(2);
    const corner = model.bom.corners[0]!;
    for (const chain of model.chains) {
      const holes = anchorHolesAlong(chain.points, [], BENDABLE, [[corner.x, corner.y]]);
      for (const hole of holes) {
        expect(Math.hypot(hole.x - corner.x, hole.y - corner.y)).toBeGreaterThanOrEqual(10 - 1e-6);
      }
    }

    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: model.chains, crossings: [], unlit: [], params: BENDABLE });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.holes.cornerPockets).toHaveLength(1);
      expect(built.holes.wireSlots).toHaveLength(2);
      expect(built.holes.cornerPockets[0]!.segments).toEqual(corner.segments);
      const dxf = toDxf({
        polylines: built.holes.cornerPockets.map((pocket) => ({ layer: 'CORNER_POCKETS', points: pocket.points })),
      });
      expect(dxf).toContain('CORNER_POCKETS');
      expect(dxf).toContain('LWPOLYLINE');
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });
});

describe('generate', () => {
  it('an 8-letter word is manifold and stays under 3 seconds of CPU', async () => {
    const { ms, result } = await cpuMs(() =>
      generateSign(
        {
          schemaVersion: 2,
          generatorVersion: '0.2.0',
          source: { kind: 'text', text: 'Torinese', fontId: 'sacramento' },
          heightMm: 100,
          color: '#ff2fd6',
          params: {},
          paths: null,
          crossings: [],
        },
        readPublic,
      ),
    );
    // CPU time: the wall clock doubled inside the parallel suite (test/cpuTime.ts). Alone: about 1.5 s.
    expect(ms).toBeLessThan(3000);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(12);
    expect(result.diffuserMesh.triVerts.length).toBeGreaterThan(0);
    // Every open segment has two slots, minus those merged into pockets. The "dot" dot has none.
    const slotEnds = result.bom.wireSlots + result.bom.corners.length * 2;
    expect(slotEnds).toBeLessThanOrEqual(result.bom.segments.length * 2);
    expect((result.bom.segments.length * 2 - slotEnds) % 2).toBe(0);
    expect(result.outline.length).toBeGreaterThan(0);

    const { Manifold, Mesh } = await getManifold();
    const housing = new Manifold(new Mesh(result.housingMesh));
    const diffuser = new Manifold(new Mesh(result.diffuserMesh));
    try {
      expect(housing.status()).toBe('NoError');
      expect(diffuser.status()).toBe('NoError');
    } finally {
      housing.delete();
      diffuser.delete();
    }
  }, 120_000);
});
