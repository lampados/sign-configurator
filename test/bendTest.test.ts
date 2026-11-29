import { describe, expect, it } from 'vitest';
import type { Manifold, Vec2 } from 'manifold-3d';
import { COB_5MM, totalHeight } from '../src/config';
import { toDxf } from '../src/export/dxf';
import { manifoldToStl } from '../src/export/stl';
import { wireSlotSection } from '../src/geometry/holes';
import { getManifold } from '../src/geometry/manifold';
import {
  bendTestPath,
  bankedChannelHalf,
  buildBendTest,
  channelSection,
  cornerOuterRadius,
  markHoleCenters,
  leanGeometry,
  mountWarnings,
  railSection,
  railStations,
  tieStations,
  resolveBendTestParams,
  SKIRT_FLOOR_GAP,
  WALL_DIFFUSER_SKIRT_T,
  wallDiffuserTeethHeight,
  WALL_RAIL,
  wallRailHeight,
  wallWireHoleD,
  wallMountChannel,
  sagitta,
  wireSlots,
  type BendTestKind,
} from '../src/tools/bendTestGeometry';

/** Markers 1+2+3+4+5 plus the 2 slots. The lip chamfer is not an extra hole. */
const HOLES = 15 + 2;

/**
 * The test parts are designed for the 5 mm COB (arcs down to R7): the tests check them with
 * that strip, whatever the standard strip is.
 */
const COB = {
  STRIP_W: COB_5MM.STRIP_W,
  STRIP_T: COB_5MM.STRIP_T,
  CHANNEL_W: 5.4,
  WIRE_SLOT_W: 5.4,
  CHANNEL_DEPTH: 8,
};
const P = resolveBendTestParams(COB);
const outerHalf = P.CHANNEL_W / 2 + P.WALL;
const KINDS: BendTestKind[] = ['arcs', 'corners'];

const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const scale = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k];
const left = (t: Vec2): Vec2 => [-t[1], t[0]];

/** Area of the part of `poly` that stays outside the channel. */
async function areaOutside(channel: Awaited<ReturnType<typeof makeChannel>>, poly: Vec2[] | Vec2[][], grow = 0) {
  const { CrossSection } = await getManifold();
  const raw = new CrossSection(poly, 'NonZero');
  const shape = grow > 0 ? raw.offset(grow, 'Round', 2, 64) : raw;
  const out = shape.subtract(channel);
  const area = out.area();
  for (const x of new Set([raw, shape, out])) x.delete();
  return area;
}

async function makeChannel(kind: BendTestKind, channelW = P.CHANNEL_W) {
  const wasm = await getManifold();
  return channelSection(wasm, bendTestPath(kind, P.HINGE_PITCH), { ...P, CHANNEL_W: channelW });
}

function square(c: Vec2, half: number): Vec2[] {
  return [
    [c[0] - half, c[1] - half],
    [c[0] + half, c[1] - half],
    [c[0] + half, c[1] + half],
    [c[0] - half, c[1] + half],
  ];
}

function dxfVertices(dxf: string, layer: string): [number, number][] {
  const lines = dxf.split('\n');
  const found: [number, number][] = [];
  let entity = '';
  let current = '';
  let x: number | undefined;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i]!;
    const value = lines[i + 1]!;
    if (code === '0') {
      entity = value;
      current = '';
      x = undefined;
    } else if (code === '8') current = value;
    else if (entity === 'LWPOLYLINE' && current === layer && code === '10') x = Number(value);
    else if (entity === 'LWPOLYLINE' && current === layer && code === '20' && x !== undefined) {
      found.push([x, Number(value)]);
      x = undefined;
    }
  }
  return found;
}

/** Area of material in the small square, on the slice at height z. */
async function sliceArea(solid: Manifold, z: number, poly: Vec2[]): Promise<number> {
  const { CrossSection } = await getManifold();
  const slice = solid.slice(z);
  const box = new CrossSection([poly], 'NonZero');
  const hit = slice.intersect(box);
  const area = hit.area();
  hit.delete();
  box.delete();
  slice.delete();
  return area;
}

describe('bend test: paths', () => {
  it('A: arcs R40…R7, 15 marker holes', () => {
    const path = bendTestPath('arcs');
    expect(path.bends.map((b) => b.label)).toEqual([40, 25, 15, 10, 7]);
    expect(markHoleCenters(path)).toHaveLength(15);
    expect(path.length).toBeCloseTo(6 * 30 + Math.PI * (40 + 25 + 15 + 10 + 7), 6);
  });

  it('B: straights exactly 3·HINGE_PITCH long, corners 30…90°', () => {
    const path = bendTestPath('corners', P.HINGE_PITCH);
    expect(path.bends.map((b) => b.label)).toEqual([30, 45, 60, 75, 90]);
    for (let i = 1; i < path.points.length; i++) {
      const [a, b] = [path.points[i - 1]!, path.points[i]!];
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(3 * P.HINGE_PITCH, 9);
    }
    for (const bend of path.bends) {
      const deg = (Math.acos(bend.heading[0] * bend.headingOut[0] + bend.heading[1] * bend.headingOut[1]) * 180) / Math.PI;
      expect(deg).toBeCloseTo(bend.label, 9);
    }
    expect(markHoleCenters(path)).toHaveLength(15);
  });
});

describe('bend test: channel', () => {
  it('A: on the arcs the inner edge is widened by s = P²/(8R), the outer one is not', async () => {
    const channel = await makeChannel('arcs');
    try {
      for (const bend of bendTestPath('arcs').bends) {
        const { center, radius } = bend.arc!;
        const s = sagitta(P.HINGE_PITCH, radius);
        // Half of a 180° arc: radial direction = entry tangent.
        const radial = bend.heading;
        const at = (r: number): Vec2 => add(center, scale(radial, r));
        const inner = radius - P.CHANNEL_W / 2 - s;
        const outer = radius + P.CHANNEL_W / 2;
        expect(await areaOutside(channel, square(at(inner + 0.05), 0.01))).toBeLessThan(1e-9);
        expect(await areaOutside(channel, square(at(inner - 0.05), 0.01))).toBeGreaterThan(0);
        expect(await areaOutside(channel, square(at(outer - 0.05), 0.01))).toBeLessThan(1e-9);
        expect(await areaOutside(channel, square(at(outer + 0.05), 0.01))).toBeGreaterThan(0);
      }
    } finally {
      channel.delete();
    }
  });

  it('B: the strip bent at a single notch fits, with a pivot anywhere across the width', async () => {
    for (const channelW of [5.4, 5.8]) {
      const channel = await makeChannel('corners', channelW);
      const clearance = (channelW - P.STRIP_W) / 2;
      try {
        for (const bend of bendTestPath('corners', P.HINGE_PITCH).bends) {
          const n1 = left(bend.heading);
          const n2 = left(bend.headingOut);
          const cos = n1[0] * n2[0] + n1[1] * n2[1];
          for (const p of [-P.STRIP_W / 2, 0, P.STRIP_W / 2]) {
            // Pivot X at lateral distance p from both centrelines.
            const X = add(bend.start, scale(add(n1, n2), p / (1 + cos)));
            const end1 = add(X, scale(n1, -p));
            const start2 = add(X, scale(n2, -p));
            const rect = (a: Vec2, t: Vec2, n: Vec2, len: number): Vec2[] => {
              const h = P.STRIP_W / 2;
              const b = add(a, scale(t, len));
              return [add(a, scale(n, -h)), add(b, scale(n, -h)), add(b, scale(n, h)), add(a, scale(n, h))];
            };
            const strip = [rect(end1, bend.heading, n1, -12), rect(start2, bend.headingOut, n2, 12)];
            expect(await areaOutside(channel, strip)).toBeLessThan(1e-6);
            expect(await areaOutside(channel, strip, clearance * 0.9)).toBeLessThan(1e-6);
          }
        }
      } finally {
        channel.delete();
      }
    }
  });

  for (const kind of KINDS) {
    it(`${kind}: wire slot as wide as the channel and flush with the end wall`, async () => {
      const path = bendTestPath(kind, P.HINGE_PITCH);
      const slots = wireSlots(path);
      expect(slots.map((s) => s.role)).toEqual(['DIN', 'DOUT']);
      expect(slots[0]!.center).toEqual(path.start);
      expect(slots[1]!.center).toEqual(path.end);
      const last = path.points[path.points.length - 1]!;
      const prev = path.points[path.points.length - 2]!;
      const t = [last[0] - prev[0], last[1] - prev[1]] as Vec2;
      const len = Math.hypot(t[0], t[1]);
      expect(slots[1]!.tangent[0]).toBeCloseTo(t[0] / len, 9);
      expect(slots[1]!.tangent[1]).toBeCloseTo(t[1] / len, 9);
      expect(slots[0]!.outward[0]).toBeCloseTo(-slots[0]!.tangent[0], 9);
      expect(slots[1]!.outward[1]).toBeCloseTo(slots[1]!.tangent[1], 9);

      const channel = await makeChannel(kind);
      const wasm = await getManifold();
      try {
        for (const slot of slots) {
          // On the floor the bend test keeps the slot: the round hole belongs to the wall mount.
          const section = wireSlotSection(
            wasm,
            channel,
            { at: slot.center, outward: slot.outward },
            { ...P, WIRE_HOLE_D: 0 },
          );
          try {
            const half = P.CHANNEL_W / 2;
            const along = (d: number): Vec2 => add(slot.center, scale(slot.outward, d));
            const n = left(slot.outward);
            const mid = along(-P.WIRE_SLOT_L / 2);
            expect(await areaOutside(section, square(mid, 0.05))).toBeLessThan(1e-9);
            expect(await areaOutside(section, square(add(mid, scale(n, half - 0.15)), 0.04))).toBeLessThan(1e-9);
            expect(await areaOutside(section, square(add(mid, scale(n, half + 0.2)), 0.04))).toBeGreaterThan(0);
            expect(await areaOutside(section, square(along(-P.WIRE_SLOT_L - 0.3), 0.05))).toBeGreaterThan(0);
            expect(await areaOutside(section, square(along(-P.WIRE_SLOT_L + 0.3), 0.05))).toBeLessThan(1e-9);

            const cap = half;
            expect(await areaOutside(section, square(along(cap - 0.15), 0.04))).toBeLessThan(1e-9);
            expect(await areaOutside(section, square(along(cap + 0.2), 0.04))).toBeGreaterThan(0);
            expect(await areaOutside(channel, section.toPolygons())).toBeLessThan(1e-6);
            expect(await areaOutside(channel, square(along(cap - 0.1), 0.02))).toBeLessThan(1e-9);
            expect(await areaOutside(channel, square(along(cap + 0.15), 0.02))).toBeGreaterThan(0);

            const contours = section.toPolygons();
            const dxf = toDxf({ polylines: contours.map((points) => ({ layer: 'WIRE_SLOTS', points })) });
            const written = dxfVertices(dxf, 'WIRE_SLOTS');
            expect(written.length).toBeGreaterThan(8);
            for (const [x, y] of contours.flat()) {
              const hit = written.some(([mx, my]) => Math.abs(mx + x) < 1e-5 && Math.abs(my - y) < 1e-5);
              expect(hit).toBe(true);
            }
          } finally {
            section.delete();
          }
        }
      } finally {
        channel.delete();
      }
    });
  }

  it('B: the outer radius of the corner grows with the angle', () => {
    const r = [30, 45, 60, 75, 90].map((a) => cornerOuterRadius(P.STRIP_W, P.CHANNEL_W, a));
    for (let i = 1; i < r.length; i++) expect(r[i]!).toBeGreaterThan(r[i - 1]!);
    expect(r[4]!).toBeCloseTo(2.5 / Math.cos(Math.PI / 4) + 0.2, 9);
  });
});

describe('bend test: parts D and E', () => {
  it('D: sloped floor, manifold mesh, 10 markers + 2 wire slots', async () => {
    const path = bendTestPath('bank');
    expect(path.bends.map((b) => b.label)).toEqual([0, 20, 35, 50]);
    expect(path.bends.every((b) => b.arc?.radius === 10)).toBe(true);
    expect(markHoleCenters(path)).toHaveLength(10);
    expect(bankedChannelHalf(P.STRIP_W, P.STRIP_T, P.CHANNEL_W, 20)).toBeGreaterThan(P.CHANNEL_W / 2);

    const r = await buildBendTest({ kind: 'bank', params: COB });
    try {
      expect(r.status).toBe('NoError');
      expect(r.expectedHoles).toBe(12);
      expect(r.pieces[0]!.genus).toBe(12);
      const bend0 = path.bends[0]!.arc!;
      const bend3 = path.bends[3]!.arc!;
      const at = (arc: { center: Vec2; points: Vec2[] }, towardInner: number): Vec2 => {
        const mid = arc.points[Math.floor(arc.points.length / 2)]!;
        const radial = scale(sub(mid, arc.center), 1 / Math.hypot(mid[0] - arc.center[0], mid[1] - arc.center[1]));
        return add(mid, scale(radial, -towardInner));
      };
      const z = P.FLOOR - 0.6;
      expect(await sliceArea(r.manifold, z, square(at(bend0, 1.8), 0.12))).toBeGreaterThan(0.02);
      expect(await sliceArea(r.manifold, z, square(at(bend3, 1.8), 0.12))).toBeLessThan(1e-6);
      expect(await sliceArea(r.manifold, z, square(at(bend3, -1.8), 0.12))).toBeGreaterThan(0.02);
    } finally {
      r.manifold.delete();
    }
  });

  it('E: two 90° corners and one at 120°, three pockets, manifold mesh', async () => {
    const path = bendTestPath('joints');
    expect(path.bends.map((b) => b.label)).toEqual([90, 90, 120]);
    expect(markHoleCenters(path)).toHaveLength(6);
    const r = await buildBendTest({ kind: 'joints', params: COB });
    try {
      expect(r.status).toBe('NoError');
      expect(r.expectedHoles).toBe(11);
      expect(r.pieces[0]!.genus).toBe(11);
    } finally {
      r.manifold.delete();
    }
  });
});

describe('bend test: solids', () => {
  it('A alone: manifold, 15 holes + 2 through slots, expected size', async () => {
    const r = await buildBendTest({ kind: 'arcs', params: COB });
    try {
      expect(r.status).toBe('NoError');
      expect(r.expectedHoles).toBe(HOLES);
      expect(r.pieces[0]!.genus).toBe(HOLES);
      const { min, max } = r.bounds;
      // X: straights at x=0 and x=2·(40+25+15+10+7)=194; Y: from −25 (arc R25) to 30+40 (arc R40).
      expect(min[0]).toBeCloseTo(-outerHalf, 2);
      expect(max[0]).toBeCloseTo(194 + outerHalf, 2);
      expect(min[1]).toBeCloseTo(-25 - outerHalf, 2);
      expect(max[1]).toBeCloseTo(70 + outerHalf, 2);
      expect(min[2]).toBeCloseTo(0, 6);
      expect(max[2]).toBeCloseTo(totalHeight(P), 6);

      const hole = (z: number, y: number, x = 0) => sliceArea(r.manifold, z, square([x, y], 0.03)).then((a) => a < 1e-8);
      const wall = (z: number, y: number, x = 0) => sliceArea(r.manifold, z, square([x, y], 0.03)).then((a) => a > 0.002);
      const lip = P.WIRE_SLOT_L;
      const cap = -(P.CHANNEL_W / 2);
      expect(await hole(2, -1)).toBe(true);
      expect(await hole(2, lip - 0.4)).toBe(true);
      expect(await wall(2, lip + 0.4)).toBe(true);
      expect(await hole(2, 3, P.CHANNEL_W / 2 - 0.15)).toBe(true);
      expect(await wall(2, 3, P.CHANNEL_W / 2 + 0.25)).toBe(true);
      expect(await hole(2, cap + 0.15)).toBe(true);
      expect(await wall(2, cap - 0.25)).toBe(true);
      // 45° chamfer on the lip: at z = FLOOR − 0.2 the material is missing until ~0.8 mm in.
      expect(await hole(P.FLOOR - 0.2, lip + 0.05)).toBe(true);
      expect(await wall(P.FLOOR - 0.2, lip + 0.92)).toBe(true);
      expect(await wall(P.FLOOR - P.SLOT_LIP_CHAMFER - 0.5, lip + 0.05)).toBe(true);
    } finally {
      r.manifold.delete();
    }
  });

  it('B alone: manifold, 15 holes + 2 through slots', async () => {
    const r = await buildBendTest({ kind: 'corners', params: COB });
    try {
      expect(r.status).toBe('NoError');
      expect(r.expectedHoles).toBe(HOLES);
      expect(r.pieces[0]!.genus).toBe(HOLES);
      expect(r.bounds.max[2] - r.bounds.min[2]).toBeCloseTo(totalHeight(P), 6);
    } finally {
      r.manifold.delete();
    }
  });

  for (const kind of KINDS) {
    it(`${kind}: 2 separate variants (5.4 / 5.8), 1 and 2 notches, genus = holes`, async () => {
      const r = await buildBendTest({ kind, variants: true, params: COB });
      try {
        expect(r.status).toBe('NoError');
        expect(r.pieces.map((p) => p.channelW)).toEqual([5.4, 5.8]);
        expect(r.pieces.map((p) => p.notches)).toEqual([1, 2]);
        for (const p of r.pieces) expect(p.genus).toBe(r.expectedHoles);
        const parts = r.manifold.decompose();
        expect(parts).toHaveLength(2);
        for (const m of parts) m.delete();
      } finally {
        r.manifold.delete();
      }
    });

    it(`${kind}: the STL read back as loose triangles is a closed solid with the same holes`, async () => {
      const r = await buildBendTest({ kind, variants: true, params: COB });
      const { Manifold, Mesh } = await getManifold();
      const stl = manifoldToStl(r.manifold);
      const volume = r.manifold.volume();
      const triExpected = r.manifold.numTri();
      r.manifold.delete();

      const view = new DataView(stl);
      const triCount = view.getUint32(80, true);
      expect(triCount).toBe(triExpected);
      expect(stl.byteLength).toBe(84 + 50 * triCount);
      const vertProperties = new Float32Array(triCount * 9);
      for (let t = 0; t < triCount; t++) {
        for (let k = 0; k < 9; k++) vertProperties[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
      }
      const triVerts = Uint32Array.from({ length: triCount * 3 }, (_, i) => i);
      const mesh = new Mesh({ numProp: 3, vertProperties, triVerts });
      mesh.merge();
      const back = new Manifold(mesh);
      try {
        expect(back.status()).toBe('NoError');
        expect(back.volume()).toBeCloseTo(volume, 0);
        const parts = back.decompose();
        expect(parts.map((m) => m.genus())).toEqual([r.expectedHoles, r.expectedHoles]);
        for (const m of parts) m.delete();
      } finally {
        back.delete();
      }
    });
  }
});

describe('bend test: strip on the wall', () => {
  /** 12 mm strip standing on the wall of a 10 mm channel: 12 + 2 of air + the 1.2 mm diffuser. */
  const WALL = { STRIP_W: 12, STRIP_T: 2, ...wallMountChannel(12, 5.4), WIRE_HOLE_D: 8, RAIL_H: 2.5, STRIP_LEAN: 0, CATCH_OUT: 0, TIE_HOLE_D: 0 };
  /** The same with the strip leaning on its wedge under the catches, as the kit proposes. */
  const LEANING = { STRIP_W: 10, STRIP_T: 1, ...wallMountChannel(10, 5.4), WIRE_HOLE_D: 8, RAIL_H: 2.5, STRIP_LEAN: 12, CATCH_OUT: 0.8, TIE_HOLE_D: 0 };
  /** The sign as it is printed today: 12 × 1 mm strip, 15 mm channel, 3 mm walls, nothing but ties. */
  const TIED = { STRIP_W: 12, STRIP_T: 1, ...wallMountChannel(12, 15), WALL: 3 };

  it('the proposed channel is deeper than the strip is wide, and wide enough for a finger', () => {
    expect(WALL.CHANNEL_DEPTH).toBe(15.2);
    expect(WALL.CHANNEL_W).toBe(10);
    expect(wallMountChannel(5, 15)).toEqual({ CHANNEL_W: 15, CHANNEL_DEPTH: 8.2 });
  });

  it('A: the channel keeps its width on the arcs, no room added for the chords', async () => {
    const wasm = await getManifold();
    const path = bendTestPath('arcs');
    const p = resolveBendTestParams(WALL);
    const wall = channelSection(wasm, path, p, 'wall');
    const floor = channelSection(wasm, path, p, 'floor');
    try {
      expect(wall.area()).toBeLessThan(floor.area());
      const half = p.CHANNEL_W / 2;
      for (const bend of path.bends) {
        const { center, radius, points } = bend.arc!;
        const mid = points[Math.floor(points.length / 2)]!;
        const out = scale(sub(mid, center), 1 / radius);
        for (const side of [1, -1]) {
          expect(await areaOutside(wall, square(add(mid, scale(out, side * (half - 0.1))), 0.03))).toBeLessThan(1e-9);
          expect(await areaOutside(wall, square(add(mid, scale(out, side * (half + 0.1))), 0.03))).toBeGreaterThan(0);
        }
      }
    } finally {
      wall.delete();
      floor.delete();
    }
  });

  for (const kind of KINDS) {
    it(`${kind}: manifold, markers + 2 round wire holes, as tall as floor + depth`, async () => {
      const r = await buildBendTest({ kind, mount: 'wall', params: WALL });
      try {
        expect(r.status).toBe('NoError');
        expect(r.mount).toBe('wall');
        expect(r.warnings).toEqual([]);
        expect(r.expectedHoles).toBe(HOLES);
        expect(r.pieces[0]!.genus).toBe(HOLES);
        expect(r.bounds.max[2] - r.bounds.min[2]).toBeCloseTo(resolveBendTestParams(WALL).FLOOR + WALL.CHANNEL_DEPTH, 6);
      } finally {
        r.diffuser?.delete();
        r.manifold.delete();
      }
    });
  }

  it('WIRE_HOLE_D 0: no wire holes, only the markers', async () => {
    const r = await buildBendTest({ kind: 'arcs', mount: 'wall', params: { ...WALL, WIRE_HOLE_D: 0 } });
    try {
      expect(r.expectedHoles).toBe(HOLES - 2);
      expect(r.pieces[0]!.genus).toBe(HOLES - 2);
    } finally {
      r.diffuser?.delete();
      r.manifold.delete();
    }
  });

  it('a channel shallower than the strip is reported; the floor mount is not', () => {
    const shallow = { CHANNEL_W: 10, CHANNEL_DEPTH: 8, STRIP_W: 12, STRIP_T: 2 };
    expect(mountWarnings('wall', shallow)).toHaveLength(1);
    expect(mountWarnings('floor', shallow)).toEqual([]);
    // 12 mm of channel hold the strip alone, not the strip under a 1.2 mm diffuser.
    const tight = { ...resolveBendTestParams(WALL), CHANNEL_DEPTH: 12.5 };
    expect(mountWarnings('wall', tight).join(' ')).toMatch(/under the 1\.2 mm diffuser/);
  });

  for (const kind of KINDS) {
    it(`${kind}: with a skirt the diffuser is one closed solid, print-ready, as tall as plate + skirt`, async () => {
      const skirted = { ...WALL, DIFFUSER_SKIRT_T: WALL_DIFFUSER_SKIRT_T };
      const p = resolveBendTestParams(skirted);
      const r = await buildBendTest({ kind, mount: 'wall', params: skirted });
      try {
        const d = r.diffuser!;
        expect(d).toBeDefined();
        expect(d.status()).toBe('NoError');
        expect(d.genus()).toBe(0);
        expect(d.decompose()).toHaveLength(1);
        const box = d.boundingBox();
        expect(box.min[2]).toBeCloseTo(0, 6);
        expect(box.max[2]).toBeCloseTo(p.CHANNEL_DEPTH - SKIRT_FLOOR_GAP, 2);
        // The plate overhangs the channel by the step, minus the clearance, on both sides.
        const housing = r.bounds;
        const inset = p.WALL - p.DIFFUSER_LEDGE + p.DIFFUSER_CLEARANCE;
        expect(box.max[0] - box.min[0]).toBeCloseTo(housing.max[0] - housing.min[0] - 2 * inset, 1);
        // Plate in the seat + skirt along one wall only: far less than a liner on both walls.
        const plateArea = d.volume() / p.DIFFUSER_T;
        expect(plateArea).toBeGreaterThan(r.pathLength * (p.CHANNEL_W + 2 * p.DIFFUSER_LEDGE - 1));
      } finally {
        r.manifold.delete();
        r.diffuser?.delete();
      }
    });
  }

  it('the housing loses exactly the seat: a step DIFFUSER_LEDGE wide in the top DIFFUSER_T', async () => {
    const p = resolveBendTestParams(WALL);
    const withSeat = await buildBendTest({ kind: 'arcs', mount: 'wall', params: WALL });
    const noSeat = await buildBendTest({ kind: 'arcs', mount: 'wall', params: { ...WALL, DIFFUSER_LEDGE: 0 } });
    try {
      const lost = noSeat.manifold.volume() - withSeat.manifold.volume();
      const perimeter = 2 * withSeat.pathLength + Math.PI * p.CHANNEL_W;
      expect(lost / (perimeter * p.DIFFUSER_LEDGE * p.DIFFUSER_T)).toBeGreaterThan(0.9);
      expect(lost / (perimeter * p.DIFFUSER_LEDGE * p.DIFFUSER_T)).toBeLessThan(1.15);
      expect(withSeat.pieces[0]!.genus).toBe(HOLES);
      expect(noSeat.warnings.join(' ')).toMatch(/DIFFUSER_LEDGE 0/);
      expect(withSeat.warnings).toEqual([]);
    } finally {
      for (const r of [withSeat, noSeat]) {
        r.manifold.delete();
        r.diffuser?.delete();
      }
    }
  });

  for (const kind of KINDS) {
    it(`${kind}: no skirt by default; with DIFFUSER_TEETH_H the diffuser has teeth over the top of the strip`, async () => {
      const p = resolveBendTestParams({ ...WALL, DIFFUSER_TEETH_H: 1.5 });
      expect(p.DIFFUSER_SKIRT_T).toBe(0);
      expect(resolveBendTestParams(WALL).DIFFUSER_TEETH_H).toBe(0);
      const toothed = await buildBendTest({ kind, mount: 'wall', params: { ...WALL, DIFFUSER_TEETH_H: 1.5 } });
      const flat = await buildBendTest({ kind, mount: 'wall', params: { ...WALL, DIFFUSER_TEETH_H: 0 } });
      try {
        const d = toothed.diffuser!;
        expect(d.status()).toBe('NoError');
        expect(d.decompose()).toHaveLength(1);
        expect(toothed.diffuserTeeth).toBe(toothed.railTeeth);
        expect(flat.diffuserTeeth).toBe(0);
        // Printed plate down, teeth up: from the plate to DIFFUSER_TEETH_H below the top of the strip.
        const reach = p.CHANNEL_DEPTH - p.DIFFUSER_T - p.STRIP_W + p.DIFFUSER_TEETH_H;
        const box = d.boundingBox();
        expect(box.min[2]).toBeCloseTo(0, 6);
        expect(box.max[2]).toBeCloseTo(p.DIFFUSER_T + reach, 2);
        const tooth = p.RAIL_L * p.RAIL_T * reach;
        const added = d.volume() - flat.diffuser!.volume();
        expect(added).toBeGreaterThan(toothed.diffuserTeeth * tooth * 0.6);
        expect(added).toBeLessThan(toothed.diffuserTeeth * tooth * 1.4);
        // The housing is the same: the teeth of the diffuser are its own.
        expect(toothed.manifold.volume()).toBeCloseTo(flat.manifold.volume(), 6);
      } finally {
        for (const r of [toothed, flat]) {
          r.manifold.delete();
          r.diffuser?.delete();
        }
      }
    });
  }

  it('teeth of the diffuser too long for the strip are reported; the proposed ones never', () => {
    expect([5, 10, 12].map(wallDiffuserTeethHeight)).toEqual([1.3, 1.5, 1.5]);
    const base = { ...resolveBendTestParams(WALL) };
    expect(mountWarnings('wall', base)).toEqual([]);
    expect(mountWarnings('wall', { ...base, DIFFUSER_TEETH_H: 5 }).join(' ')).toMatch(/teeth of the diffuser cover the LEDs/);
    expect(mountWarnings('wall', { ...base, DIFFUSER_TEETH_H: 5, DIFFUSER_T: 0 })).toEqual([]);
  });

  it('DIFFUSER_SKIRT_T and DIFFUSER_TEETH_H 0: plate only. DIFFUSER_T 0 or strip on the floor: no diffuser', async () => {
    const plate = await buildBendTest({ kind: 'corners', mount: 'wall', params: { ...WALL, DIFFUSER_SKIRT_T: 0, DIFFUSER_TEETH_H: 0 } });
    const none = await buildBendTest({ kind: 'corners', mount: 'wall', params: { ...WALL, DIFFUSER_T: 0 } });
    const floor = await buildBendTest({ kind: 'corners', params: COB });
    try {
      const box = plate.diffuser!.boundingBox();
      expect(box.max[2] - box.min[2]).toBeCloseTo(resolveBendTestParams(WALL).DIFFUSER_T, 6);
      expect(none.diffuser).toBeUndefined();
      expect(floor.diffuser).toBeUndefined();
    } finally {
      for (const r of [plate, none, floor]) {
        r.manifold.delete();
        r.diffuser?.delete();
      }
    }
  });

  it('rail: teeth on the floor one strip away from the wall, closer on the bends, none on corners or ends', async () => {
    const wasm = await getManifold();
    const p = resolveBendTestParams(WALL);
    // Rail, wedge and catches did not work in print: off unless asked for.
    expect(resolveBendTestParams()).toMatchObject({ ...WALL_RAIL, RAIL_H: 0, STRIP_LEAN: 0, CATCH_OUT: 0, TIE_HOLE_D: 1.2 });
    for (const kind of KINDS) {
      const path = bendTestPath(kind, p.HINGE_PITCH);
      const stations = railStations(path, p);
      const gaps = stations.slice(1).map((st, i) => st.s - stations[i]!.s);
      // Two teeth never touch.
      expect(Math.min(...gaps), kind).toBeGreaterThanOrEqual(p.RAIL_L + 1 - 1e-9);
      // With a pitch for the straights as well, no stretch is left longer than that without a tooth.
      const all = railStations(path, { ...p, RAIL_STRAIGHT_PITCH: 24 });
      expect(Math.max(...all.slice(1).map((st, i) => st.s - all[i]!.s)), kind).toBeLessThanOrEqual(24 + 1e-9);
      expect(all.length, kind).toBeGreaterThanOrEqual(stations.length);
      // Clear of the ends, where the wires go down through the round hole.
      expect(stations[0]!.s, kind).toBeGreaterThan(wallWireHoleD(p) + p.RAIL_L / 2);
      expect(path.length - stations[stations.length - 1]!.s, kind).toBeGreaterThan(wallWireHoleD(p) + p.RAIL_L / 2);

      const channel = channelSection(wasm, path, p, 'wall');
      const rail = railSection(wasm, path, channel, p)!;
      // Every tooth is inside the channel and leaves the strip its seat against the wall.
      const seat = channel.offset(-(p.STRIP_T + p.RAIL_GAP - 0.01), 'Round', 2, 96);
      const outside = rail.section.subtract(seat);
      expect(outside.area(), kind).toBeLessThan(0.01);
      // Along both walls: the strip goes on either. One wall only has half of them.
      expect(rail.teeth, kind).toBe(stations.length * 2);
      for (const side of ['left', 'right'] as const) {
        const one = railSection(wasm, path, channel, { ...p, RAIL_SIDES: side })!;
        expect(one.teeth, `${kind} ${side}`).toBe(stations.length);
        expect(one.section.area() / rail.section.area(), `${kind} ${side}`).toBeGreaterThan(0.35);
        expect(one.section.area() / rail.section.area(), `${kind} ${side}`).toBeLessThan(0.65);
        one.section.delete();
      }
      // About RAIL_L × RAIL_T each: on the inside of a bend a little less, on the outside a little more.
      const each = rail.section.area() / rail.teeth;
      expect(each, kind).toBeGreaterThan(p.RAIL_L * p.RAIL_T * 0.6);
      expect(each, kind).toBeLessThan(p.RAIL_L * p.RAIL_T * 1.4);
      for (const cs of [channel, seat, outside, rail.section]) cs.delete();
    }
    // Part A: teeth on the arcs only. Its 30 mm straights have none: every tooth is where the path turns.
    const arcs = bendTestPath('arcs', p.HINGE_PITCH);
    const onArcs = railStations(arcs, p);
    expect(onArcs.length).toBeGreaterThan(20);
    for (const bend of arcs.bends) {
      if (!bend.arc) continue;
      const near = onArcs.filter((st) => Math.abs(Math.hypot(st.center[0] - bend.arc!.center[0], st.center[1] - bend.arc!.center[1]) - bend.arc!.radius) < 0.5);
      expect(near.length, `R${bend.arc.radius}`).toBeGreaterThanOrEqual(2);
    }
    const straightOnly = railStations({ ...arcs, points: [arcs.points[0]!, [arcs.points[0]![0] + 200, arcs.points[0]![1]]] }, p);
    expect(straightOnly).toEqual([]);
    // No tooth where the strip is folded.
    const corners = bendTestPath('corners', p.HINGE_PITCH);
    let along = 0;
    const vertices: number[] = [];
    for (let i = 1; i < corners.points.length - 1; i++) {
      along += Math.hypot(corners.points[i]![0] - corners.points[i - 1]![0], corners.points[i]![1] - corners.points[i - 1]![1]);
      vertices.push(along);
    }
    for (const st of railStations(corners, p)) {
      expect(Math.min(...vertices.map((v) => Math.abs(v - st.s)))).toBeGreaterThanOrEqual(p.RAIL_L / 2 + p.CHANNEL_W / 2 - 1e-6);
    }
  });

  for (const kind of KINDS) {
    it(`${kind}: the rail adds its teeth and nothing else: one solid, same holes, same size`, async () => {
      const railed = await buildBendTest({ kind, mount: 'wall', params: WALL });
      const plain = await buildBendTest({ kind, mount: 'wall', params: { ...WALL, RAIL_H: 0 } });
      try {
        expect(railed.status).toBe('NoError');
        expect(railed.railTeeth).toBeGreaterThan(8);
        expect(plain.railTeeth).toBe(0);
        expect(railed.pieces[0]!.genus).toBe(plain.pieces[0]!.genus);
        expect(railed.manifold.decompose()).toHaveLength(1);
        expect(railed.bounds.max).toEqual(plain.bounds.max);
        expect(railed.bounds.min).toEqual(plain.bounds.min);
        const added = railed.manifold.volume() - plain.manifold.volume();
        const tooth = WALL_RAIL.RAIL_L * WALL_RAIL.RAIL_T * WALL.RAIL_H;
        expect(added).toBeGreaterThan(railed.railTeeth * tooth * 0.6);
        expect(added).toBeLessThan(railed.railTeeth * tooth * 1.4);
        // The diffuser is the same: the skirt goes down along the other wall.
        expect(railed.diffuser!.volume()).toBeCloseTo(plain.diffuser!.volume(), 6);
      } finally {
        for (const r of [railed, plain]) {
          r.diffuser?.delete();
          r.manifold.delete();
        }
      }
    });
  }

  it('rail: a channel with no room left, teeth over the LEDs or too thin are reported; the floor mount has none', async () => {
    expect(mountWarnings('wall', { ...WALL_RAIL, ...WALL })).toEqual([]);
    expect(mountWarnings('wall', { ...WALL_RAIL, ...WALL, CHANNEL_W: 5 }).join(' ')).toMatch(/cannot be pressed in/);
    expect(mountWarnings('wall', { ...WALL_RAIL, ...WALL, RAIL_H: 6 }).join(' ')).toMatch(/cover the LEDs/);
    expect(mountWarnings('wall', { ...WALL_RAIL, ...WALL, RAIL_T: 0.5 }).join(' ')).toMatch(/snap/);
    // A 1 mm strip leaves the skirt 1.3 mm between the right wall and the teeth: 0.8 + 0.15 fit, 1.2 do not.
    const thin = { ...WALL_RAIL, ...WALL, STRIP_T: 1, DIFFUSER_T: 1.2, DIFFUSER_LEDGE: 1, DIFFUSER_CLEARANCE: 0.15 };
    expect(mountWarnings('wall', { ...thin, DIFFUSER_SKIRT_T: 0.8 })).toEqual([]);
    expect(mountWarnings('wall', { ...thin, DIFFUSER_SKIRT_T: 1.2 }).join(' ')).toMatch(/does not go down/);
    expect(mountWarnings('wall', { ...thin, DIFFUSER_SKIRT_T: 1.2, RAIL_SIDES: 'left' })).toEqual([]);
    // The height proposed for a strip never earns the warning: 5 mm COB, 10 and 12 mm strips.
    expect([5, 10, 12].map(wallRailHeight)).toEqual([1.3, 2.5, 2.5]);
    for (const w of [5, 8, 10, 12]) {
      const fit = { STRIP_W: w, STRIP_T: 2, ...wallMountChannel(w, 5.4), ...WALL_RAIL, RAIL_H: wallRailHeight(w), STRIP_LEAN: 0, CATCH_OUT: 0 };
      expect(mountWarnings('wall', fit), `strip ${w}`).toEqual([]);
    }
    const floor = await buildBendTest({ kind: 'arcs', params: COB });
    expect(floor.railTeeth).toBe(0);
    floor.manifold.delete();
  });

  it('leaning strip: foot away from the wall, top lower, and a catch holds it by a fraction of a millimetre', () => {
    expect(leanGeometry({ STRIP_W: 10, STRIP_T: 1 })).toEqual({ foot: 0, top: 10, thick: 1, rise: 0 });
    const g = leanGeometry({ STRIP_W: 10, STRIP_T: 1, STRIP_LEAN: 12, CATCH_OUT: 0.8 });
    expect(g.foot).toBeCloseTo(2.079, 3);
    expect(g.top).toBeCloseTo(9.781, 3);
    expect(g.thick).toBeCloseTo(1.022, 3);
    // To get out from under the catch the top edge turns around the foot and rises this much.
    expect(g.rise).toBeCloseTo(0.136, 3);
    // More lean, or a deeper catch, holds more.
    expect(leanGeometry({ STRIP_W: 10, STRIP_T: 1, STRIP_LEAN: 20, CATCH_OUT: 0.8 }).rise).toBeGreaterThan(g.rise);
    expect(leanGeometry({ STRIP_W: 10, STRIP_T: 1, STRIP_LEAN: 12, CATCH_OUT: 1.2 }).rise).toBeGreaterThan(g.rise);
    const p = resolveBendTestParams(LEANING);
    expect(mountWarnings('wall', p)).toEqual([]);
    expect(mountWarnings('wall', { ...p, STRIP_LEAN: 0 }).join(' ')).toMatch(/does not hold a strip that stands upright/);
    expect(mountWarnings('wall', { ...p, STRIP_LEAN: 25 }).join(' ')).toMatch(/rides up or down/);
    expect(mountWarnings('wall', { ...p, CATCH_GAP: 0.3 }).join(' ')).toMatch(/hold the strip by/);
    expect(mountWarnings('wall', { ...p, CATCH_H: 4 }).join(' ')).toMatch(/reach the diffuser/);
    expect(mountWarnings('wall', { ...p, STRIP_T: 2.5 }).join(' ')).toMatch(/cannot be pressed in/);
  });

  for (const kind of KINDS) {
    it(`${kind}: leaning strip: a wedge along both walls, the teeth in front of it, catches above; diffuser untouched`, async () => {
      const p = resolveBendTestParams(LEANING);
      const g = leanGeometry(p);
      const upright = { ...LEANING, STRIP_LEAN: 0, CATCH_OUT: 0 };
      const full = await buildBendTest({ kind, mount: 'wall', params: LEANING });
      const wedged = await buildBendTest({ kind, mount: 'wall', params: { ...LEANING, CATCH_OUT: 0, RAIL_H: 0 } });
      const bare = await buildBendTest({ kind, mount: 'wall', params: { ...upright, RAIL_H: 0 } });
      const railed = await buildBendTest({ kind, mount: 'wall', params: upright });
      try {
        for (const r of [full, wedged]) {
          expect(r.status).toBe('NoError');
          expect(r.manifold.decompose()).toHaveLength(1);
          expect(r.pieces[0]!.genus).toBe(HOLES);
          expect(r.bounds.max).toEqual(bare.bounds.max);
          expect(r.bounds.min).toEqual(bare.bounds.min);
          expect(r.warnings).toEqual([]);
        }
        // The wedge: a triangle foot × top along both walls of the whole path (less where the holes are).
        const wedge = wedged.manifold.volume() - bare.manifold.volume();
        const triangle = (g.foot * g.top) / 2;
        expect(wedge / (2 * full.pathLength * triangle)).toBeGreaterThan(0.8);
        expect(wedge / (2 * full.pathLength * triangle)).toBeLessThan(1.15);
        // Thick at the floor, nothing at the top of the strip: the channel opens upwards.
        const low = wedged.manifold.slice(p.FLOOR + 0.2);
        const high = wedged.manifold.slice(p.FLOOR + g.top + 0.3);
        expect((low.area() - high.area()) / (2 * full.pathLength)).toBeGreaterThan(g.foot * 0.75);
        expect((low.area() - high.area()) / (2 * full.pathLength)).toBeLessThan(g.foot * 1.1);
        low.delete();
        high.delete();
        // As many teeth and catches as before, a pair at every station.
        expect(full.railTeeth).toBe(railed.railTeeth);
        expect(full.catches).toBe(full.railTeeth);
        expect(wedged.catches).toBe(0);
        const extras = full.manifold.volume() - wedged.manifold.volume();
        const each = p.RAIL_L * (p.RAIL_T * p.RAIL_H + p.CATCH_OUT * p.CATCH_H);
        expect(extras / (full.railTeeth * each)).toBeGreaterThan(0.6);
        expect(extras / (full.railTeeth * each)).toBeLessThan(1.4);
        // The catches are under the plate: the diffuser is the plain plate it was, and still goes in.
        expect(full.diffuser!.volume()).toBeCloseTo(bare.diffuser!.volume(), 6);
        const inPlate = p.FLOOR + p.CHANNEL_DEPTH - p.DIFFUSER_T / 2;
        const underCatch = p.FLOOR + g.top + p.CATCH_GAP + p.CATCH_H / 2;
        expect(underCatch + p.CATCH_H / 2).toBeLessThan(p.FLOOR + p.CHANNEL_DEPTH - p.DIFFUSER_T);
        const [a, b, c, d] = [full.manifold.slice(inPlate), bare.manifold.slice(inPlate), full.manifold.slice(underCatch), bare.manifold.slice(underCatch)];
        expect(a.area()).toBeCloseTo(b.area(), 6);
        expect((c.area() - d.area()) / (full.catches * p.RAIL_L * p.CATCH_OUT)).toBeGreaterThan(0.6);
        for (const cs of [a, b, c, d]) cs.delete();
      } finally {
        for (const r of [full, wedged, bare, railed]) {
          r.manifold.delete();
          r.diffuser?.delete();
        }
      }
    }, 60_000);
  }

  it('ties: where the strip leaves a bend, two through holes each, a notch over the strip and a recess under the floor', async () => {
    const p = resolveBendTestParams(TIED);
    // Part A: before and after each of the five half turns. Part B: on both sides of each corner.
    const arcs = bendTestPath('arcs');
    expect(tieStations(arcs)).toHaveLength(10);
    expect(tieStations(bendTestPath('corners'))).toHaveLength(10);
    for (const st of tieStations(arcs)) {
      // On a straight: the path does not turn within 1 mm of a tie.
      const near = arcs.bends.filter((b) => b.arc).map((b) => Math.abs(Math.hypot(st.center[0] - b.arc!.center[0], st.center[1] - b.arc!.center[1]) - b.arc!.radius));
      expect(st.s).toBeGreaterThanOrEqual(4);
      expect(Math.min(...near)).toBeLessThan(6);
    }
    const tied = await buildBendTest({ kind: 'arcs', mount: 'wall', params: TIED, radii: [25, 12], openEnds: true });
    const bare = await buildBendTest({ kind: 'arcs', mount: 'wall', params: { ...TIED, TIE_HOLE_D: 0 }, radii: [25, 12], openEnds: true });
    const oneSide = await buildBendTest({ kind: 'arcs', mount: 'wall', params: { ...TIED, RAIL_SIDES: 'left' }, radii: [25, 12], openEnds: true });
    try {
      expect(tied.status).toBe('NoError');
      expect(tied.manifold.decompose()).toHaveLength(1);
      expect(tied.warnings).toEqual([]);
      // Four stations, both walls. Each tie is two through holes.
      expect(tied.ties).toBe(8);
      expect(oneSide.ties).toBe(4);
      expect(bare.ties).toBe(0);
      expect(tied.expectedHoles).toBe(bare.expectedHoles + 16);
      expect(tied.pieces[0]!.genus).toBe(tied.expectedHoles);
      expect(oneSide.pieces[0]!.genus).toBe(bare.expectedHoles + 8);
      expect(tied.railTeeth + tied.catches).toBe(0);
      // Small: a few cubic millimetres each, and the outside of the housing is untouched.
      const lost = (bare.manifold.volume() - tied.manifold.volume()) / tied.ties;
      expect(lost).toBeGreaterThan(20);
      expect(lost).toBeLessThan(80);
      expect(tied.bounds.max).toEqual(bare.bounds.max);
      expect(tied.bounds.min).toEqual(bare.bounds.min);
      const mid = p.FLOOR + p.STRIP_W / 2;
      const [a, b] = [tied.manifold.slice(mid), bare.manifold.slice(mid)];
      // Half way up only the holes inside the walls: 8 circles, nothing opens on the channel or outside.
      expect((b.area() - a.area()) / (8 * Math.PI * 0.6 ** 2)).toBeGreaterThan(0.95);
      expect((b.area() - a.area()) / (8 * Math.PI * 0.6 ** 2)).toBeLessThan(1.02);
      expect(a.numContour()).toBe(b.numContour() + 8);
      a.delete();
      b.delete();
      // The diffuser is the same plate.
      expect(tied.diffuser!.volume()).toBeCloseTo(bare.diffuser!.volume(), 6);
    } finally {
      for (const r of [tied, bare, oneSide]) {
        r.manifold.delete();
        r.diffuser?.delete();
      }
    }
    expect(mountWarnings('wall', { ...p, WALL: 2 }).join(' ')).toMatch(/TIE_HOLE_D 1\.2 mm in a 2 mm wall/);
    expect(mountWarnings('wall', { ...p, WALL: 2.2 })).toEqual([]);
  }, 60_000);

  it('quick print: two radii of its own and a channel open at both ends, housing and diffuser cut square', async () => {
    const p = resolveBendTestParams(LEANING);
    const open = await buildBendTest({ kind: 'arcs', mount: 'wall', params: LEANING, radii: [25, 10], openEnds: true });
    const closed = await buildBendTest({ kind: 'arcs', mount: 'wall', params: LEANING, radii: [25, 10] });
    try {
      expect(open.status).toBe('NoError');
      expect(open.manifold.decompose()).toHaveLength(1);
      expect(open.diffuser!.decompose()).toHaveLength(1);
      // Three 30 mm straights and two half turns; markers 1 + 2, no wire holes when the ends are open.
      expect(open.pathLength).toBeCloseTo(90 + Math.PI * 35, 6);
      expect(open.expectedHoles).toBe(3);
      expect(open.pieces[0]!.genus).toBe(3);
      expect(closed.expectedHoles).toBe(5);
      expect(open.warnings).toEqual([]);
      // The round end and its wall are gone at both ends.
      expect(open.manifold.volume()).toBeLessThan(closed.manifold.volume());
      // At the cut the channel is open: just past the first point the slice has two walls and no end wall.
      const across = open.manifold.slice(p.FLOOR + p.CHANNEL_DEPTH - p.DIFFUSER_T - 0.2);
      const start = bendTestPath('arcs').points[0]!;
      const probe = across.intersect(
        new (await getManifold()).CrossSection([[
          [start[0] - 0.5, start[1] + 0.1], [start[0] + 0.5, start[1] + 0.1], [start[0] + 0.5, start[1] + 0.6], [start[0] - 0.5, start[1] + 0.6],
        ]], 'NonZero'),
      );
      expect(probe.area()).toBeLessThan(1e-6);
      probe.delete();
      across.delete();
      expect(open.diffuser!.volume()).toBeLessThan(closed.diffuser!.volume());
    } finally {
      for (const r of [open, closed]) {
        r.manifold.delete();
        r.diffuser?.delete();
      }
    }
  }, 60_000);

  it('parts D and E do not exist on the wall', async () => {
    await expect(buildBendTest({ kind: 'bank', mount: 'wall' })).rejects.toThrow(/floor/);
    await expect(buildBendTest({ kind: 'joints', mount: 'wall' })).rejects.toThrow(/floor/);
  });
});
