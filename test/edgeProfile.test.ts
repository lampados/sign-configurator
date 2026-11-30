import { describe, expect, it } from 'vitest';
import type { CrossSection } from 'manifold-3d';
import { COB_5MM, type EdgeProfile, resolveParams } from '../src/config';
import { MIN_TOP_WALL, planChamfer, type EdgeProfileParams } from '../src/geometry/edgeProfile';
import { getManifold } from '../src/geometry/manifold';
import {
  bendTestPath,
  buildBendTest,
  channelSection,
  resolveBendTestParams,
} from '../src/tools/bendTestGeometry';

/**
 * These tests are about the bending of the strip, so they use a strip that bends: the COB.
 * The default one (WS2812B on a flexible circuit) does not curve, and would say nothing useful here.
 */
// The geometry the references below were taken on: the COB on the floor, round end holes, no step.
const BENDABLE = resolveParams({
  STRIP_ID: 'cob-5mm',
  CHANNEL_W: 5.4,
  CHANNEL_DEPTH: 8,
  HINGE_PITCH: 10,
  HINGE_MAX_DEG: 40,
  WIRE_SLOT_W: 5.4,
  CONNECTOR_L: 0,
  CONNECTOR_W: 0,
  WIRE_HOLE_D: 8,
  PATH_HOLE_D: 4,
  TIE_HOLE_D: 0,
  DIFFUSER_LEDGE: 0,
  DIFFUSER_SKIRT_T: 0,
  ANCHOR_GRID: 0,
  ANCHOR_HOLE_DEPTH: 3,
  FLOOR: 4,
});

const PROFILES: EdgeProfile[] = ['square', 'outer', 'inner', 'both'];
const KINDS = ['arcs', 'corners'] as const;

/** Reference of the square profile, slots included. The other profiles are measured from here. */
const SQUARE_BASELINE: Record<'arcs' | 'corners', { volume: number; tris: number }> = {
  arcs: { volume: 36568.133772, tris: 26114 },
  corners: { volume: 13643.147918, tris: 5406 },
};

const base: EdgeProfileParams = BENDABLE;
/** The test parts are designed for the 5 mm COB. */
const COB = { STRIP_W: COB_5MM.STRIP_W, STRIP_T: COB_5MM.STRIP_T, CHANNEL_W: 5.4, WIRE_SLOT_W: 5.4, CHANNEL_DEPTH: 8 };
const plan = (o: Partial<EdgeProfileParams>) => planChamfer({ ...base, ...o });

function perimeter(cs: CrossSection): number {
  let sum = 0;
  for (const poly of cs.toPolygons()) {
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length]!;
      sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
    });
  }
  return sum;
}

describe('planChamfer', () => {
  it('square: no chamfer', () => {
    const c = plan({ EDGE_PROFILE: 'square' });
    expect(c.height).toBe(0);
    expect(c.warnings).toEqual([]);
  });

  it('outer: CHAMFER_SIZE unchanged, run = size / tan(angle)', () => {
    const c = plan({ EDGE_PROFILE: 'outer' });
    expect(c.height).toBe(1.5);
    expect(c.run).toBeCloseTo(1.5, 9);
    expect(c.warnings).toEqual([]);
    expect(plan({ EDGE_PROFILE: 'outer', CHAMFER_ANGLE: 60 }).run).toBeCloseTo(1.5 / Math.tan(Math.PI / 3), 9);
  });

  it('inner/both: reduced so that 0.8 mm of wall is left on top, with a warning', () => {
    const inner = plan({ EDGE_PROFILE: 'inner' });
    expect(BENDABLE.WALL - inner.run).toBeCloseTo(MIN_TOP_WALL, 9);
    expect(inner.height).toBeLessThan(BENDABLE.CHAMFER_SIZE);
    expect(inner.warnings).toHaveLength(1);

    const both = plan({ EDGE_PROFILE: 'both' });
    expect(BENDABLE.WALL - 2 * both.run).toBeCloseTo(MIN_TOP_WALL, 9);
    expect(both.warnings).toHaveLength(1);

    const ok = plan({ EDGE_PROFILE: 'inner', CHAMFER_SIZE: 1.0 });
    expect(ok.height).toBe(1.0);
    expect(ok.warnings).toEqual([]);
  });

  it('CHAMFER_SIZE capped at CHANNEL_DEPTH', () => {
    const c = plan({ EDGE_PROFILE: 'outer', CHAMFER_SIZE: 20 });
    expect(c.height).toBe(BENDABLE.CHANNEL_DEPTH);
    expect(c.warnings).toHaveLength(1);
  });

  it('invalid parameters: back to square with a warning', () => {
    for (const o of [{ CHAMFER_ANGLE: 90 }, { CHAMFER_ANGLE: 0 }, { LAYER_STEP: 0 }, { WALL: 0.5 }]) {
      const c = plan({ EDGE_PROFILE: 'both', ...o });
      expect(c.profile).toBe('square');
      expect(c.height).toBe(0);
      expect(c.warnings.length).toBeGreaterThan(0);
    }
  });
});

describe('edge profile on the test parts', () => {
  for (const kind of KINDS) {
    it(`${kind} square: geometry identical to before (volume and triangles)`, async () => {
      const r = await buildBendTest({ kind, params: { ...COB, EDGE_PROFILE: 'square' } });
      try {
        expect(r.manifold.volume()).toBeCloseTo(SQUARE_BASELINE[kind].volume, 3);
        expect(r.manifold.numTri()).toBe(SQUARE_BASELINE[kind].tris);
      } finally {
        r.manifold.delete();
      }
    });

    it(`${kind}: manifold and genus unchanged for every profile, volume removed as expected`, async () => {
      const wasm = await getManifold();
      const P = resolveBendTestParams(COB);
      const channel = channelSection(wasm, bendTestPath(kind, P.HINGE_PITCH), P);
      const outline = channel.offset(P.WALL, 'Round', 2, 96);
      const pOuter = perimeter(outline);
      const pInner = perimeter(channel);
      outline.delete();
      channel.delete();

      const square = await buildBendTest({ kind, params: { ...COB, EDGE_PROFILE: 'square' } });
      const vSquare = square.manifold.volume();
      const genus = square.pieces[0]!.genus;
      square.manifold.delete();

      for (const profile of PROFILES) {
        const r = await buildBendTest({ kind, params: { ...COB, EDGE_PROFILE: profile } });
        try {
          expect(r.status).toBe('NoError');
          expect(r.pieces[0]!.genus).toBe(genus);
          expect(r.manifold.decompose().map((m) => (m.delete(), 1))).toHaveLength(1);
          if (profile === 'square') continue;

          const { height, run, outer, inner } = r.chamfer;
          expect(height).toBeGreaterThan(0);
          // Triangular section h·run/2 along every chamfered edge.
          const expected = ((height * run) / 2) * ((outer ? pOuter : 0) + (inner ? pInner : 0));
          const removed = vSquare - r.manifold.volume();
          expect(removed).toBeGreaterThan(0);
          expect(Math.abs(removed - expected) / expected).toBeLessThan(0.02);
        } finally {
          r.manifold.delete();
        }
      }
    // Three profiles of the largest part: about 3 s alone, over the default 5 s when the whole suite runs.
    }, 30_000);
  }

  it('2 variants with a "both" chamfer: both manifold with the same genus', async () => {
    const r = await buildBendTest({ kind: 'corners', variants: true, params: { ...COB, EDGE_PROFILE: 'both' } });
    try {
      expect(r.status).toBe('NoError');
      for (const p of r.pieces) expect(p.genus).toBe(r.expectedHoles);
      expect(r.chamfer.warnings).toHaveLength(1);
    } finally {
      r.manifold.delete();
    }
  });
});
