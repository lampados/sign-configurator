import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { resolveParams } from '../src/config';
import { meshToStl } from '../src/export/stl';
import type { FontBytesReader } from '../src/fonts/loadFont';
import { resampleChain } from '../src/geometry/chain';
import { buildHousing, type HousingPath } from '../src/geometry/housing';
import { getManifold } from '../src/geometry/manifold';
import type { Point } from '../src/geometry/rasterize';
import { sourceFromPaths } from '../src/geometry/segment';
import { buildStrip } from '../src/geometry/strip';
import { generateSign } from '../src/worker/generate';
import { cpuMs } from './cpuTime';

// The geometry the housing still makes without a connector size: round holes at the ends and along the
// path, and a strip that takes 40° per hinge, so a 90° cusp splits it and makes a pocket.
const BENDABLE = resolveParams({
  STRIP_ID: 'cob-5mm',
  HINGE_PITCH: 10,
  HINGE_MAX_DEG: 40,
  CHANNEL_W: 5.4,
  CONNECTOR_L: 0,
  CONNECTOR_W: 0,
  WIRE_HOLE_D: 8,
  PATH_HOLE_D: 4,
  TIE_HOLE_D: 0,
  ANCHOR_GRID: 0,
  ANCHOR_HOLE_DEPTH: 3,
  FLOOR: 4,
});

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

function straight(length: number): HousingPath {
  const chain = resampleChain(
    [
      [0, 0],
      [length, 0],
    ],
    {
      hingePitch: BENDABLE.HINGE_PITCH,
      hingeMaxDeg: BENDABLE.HINGE_MAX_DEG,
      channelW: BENDABLE.CHANNEL_W,
      closed: false,
    },
  );
  return { id: 1, points: chain.points, closed: false, lengthMm: chain.lengthMm, hinges: chain.hinges };
}

function vee(): Point[] {
  const pts: Point[] = [];
  for (let t = 40; t > 0; t -= 1) pts.push([-t, t]);
  pts.push([0, 0]);
  for (let t = 1; t <= 40; t += 1) pts.push([t, t]);
  return pts;
}

async function diskHits(polys: readonly (readonly [number, number][])[], x: number, y: number, r: number): Promise<boolean> {
  const { CrossSection } = await getManifold();
  const shapes = polys.filter((poly) => poly.length >= 3);
  if (shapes.length === 0) return false;
  const opening = new CrossSection(shapes as [number, number][][], 'NonZero');
  const disk = CrossSection.circle(r, 24).translate([x, y]);
  const hit = opening.intersect(disk);
  const area = hit.area();
  hit.delete();
  disk.delete();
  opening.delete();
  return area > 1e-6;
}

describe('production geometry', () => {
  it('100 mm straight: one through hole per end plus those along the path, stable volume, identical STL, anchors away from the holes', async () => {
    const wasm = await getManifold();
    const path = straight(100);
    const build = () => buildHousing(wasm, { paths: [path], crossings: [], unlit: [], params: BENDABLE });
    const a = build();
    const b = build();
    try {
      expect(a.solid.status()).toBe('NoError');
      // The genus counts the through holes: the two at the ends (the cable goes through the first) and the small ones.
      expect(a.holes.pathHoles.length).toBeGreaterThan(0);
      expect(a.solid.genus()).toBe(2 + a.holes.pathHoles.length);
      expect(b.solid.genus()).toBe(a.solid.genus());
      expect(a.solid.volume()).toBeCloseTo(b.solid.volume(), 6);
      expect(a.solid.volume()).toBeGreaterThan(1000);
      const bytes = (mesh: ReturnType<typeof a.solid.getMesh>) => new Uint8Array(meshToStl(mesh));
      const left = bytes(a.solid.getMesh());
      const right = bytes(b.solid.getMesh());
      expect(left.length).toBe(right.length);
      expect(left.every((value, i) => value === right[i])).toBe(true);
      for (const hole of a.holes.anchors) {
        const slots = a.holes.wireSlots.map((slot) => slot.points);
        expect(await diskHits(slots, hole.x, hole.y, hole.d / 2)).toBe(false);
      }
    } finally {
      a.solid.delete();
      a.diffuser.delete();
      b.solid.delete();
      b.diffuser.delete();
    }
  });

  it('the 90° cusp puts no anchors in the pocket', async () => {
    const model = buildStrip(sourceFromPaths([{ points: vee() }]), BENDABLE, 100);
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: model.chains, crossings: [], unlit: [], params: BENDABLE });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.holes.cornerPockets.length).toBeGreaterThan(0);
      const openings = [
        ...built.holes.wireSlots.map((slot) => slot.points),
        ...built.holes.cornerPockets.map((pocket) => pocket.points),
      ];
      for (const hole of built.holes.anchors) {
        expect(await diskHits(openings, hole.x, hole.y, hole.d / 2)).toBe(false);
      }
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });

  it('Ciao Torino stays within time: Sacramento under 4 s of CPU, Neonderthaw under 8', async () => {
    for (const fontId of ['sacramento', 'neonderthaw']) {
      const { ms, result } = await cpuMs(() =>
        generateSign(
          {
            schemaVersion: 2,
            generatorVersion: '0.2.0',
            source: { kind: 'text', text: 'Ciao Torino', fontId },
            heightMm: 100,
            color: '#ff2fd6',
            params: {},
            paths: null,
            crossings: [],
          },
          readPublic,
        ),
      );
      // CPU time, not the wall clock: the suite runs in parallel and the clock measured the load of the
      // machine (test/cpuTime.ts). Alone Sacramento takes about 2 s and Neonderthaw, with two strips
      // per tube, about 3 s: the ceilings leave room for a slower machine, not for a slower generator
      // (SPEC §5: well under 3 s for Sacramento).
      expect(ms).toBeLessThan(fontId === 'neonderthaw' ? 8000 : 4000);
      expect(result.centerlines.length).toBeGreaterThan(0);
      expect(result.housingMesh.triVerts.length).toBeGreaterThan(12);
      expect(result.diffuserMesh.triVerts.length).toBeGreaterThan(0);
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
    }
  }, 120_000);
});
