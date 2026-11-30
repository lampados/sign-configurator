import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { GENERATOR_VERSION, PLATE_FIX_HOLE_D, PLATE_MARGIN_MAX, PLATE_MOUNT_HOLE_D, PLATE_MOUNT_INSET, PLATE_T } from '../src/config';
import { plateToSvg } from '../src/export/plate';
import type { FontBytesReader } from '../src/fonts/loadFont';
import { buildPlate, effectiveCornerR, mountCornerOffset, plateBom, PLATE_MATERIALS, type PlateChoice } from '../src/geometry/plate';
import type { HousingModel } from '../src/geometry/housing';
import { getManifold } from '../src/geometry/manifold';
import { decodeShare, encodeShare } from '../src/order/share';
import { DEFAULT_CUSTOMER, migrateOrder, type SignOrderV4 } from '../src/order/schema';
import { generateSign } from '../src/worker/generate';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

/** Two detached rectangles (like two letters), an anchor, the cable and a slot. */
function twoBlocks(): Pick<HousingModel, 'outline' | 'holes'> {
  return {
    outline: [
      [[0, 0], [40, 0], [40, 20], [0, 20]],
      [[60, 0], [100, 0], [100, 20], [60, 20]],
    ],
    holes: {
      anchors: [{ kind: 'anchor', x: 20, y: 10, d: 3.2 }],
      cable: { kind: 'cable', x: 80, y: 10, d: 6 },
      wireSlots: [{ segmentId: 1, role: 'DIN', points: [[35, 8], [39, 8], [39, 12], [35, 12]] }],
      cornerPockets: [],
      dotWires: [],
    pathHoles: [],
    ties: [],
    },
  };
}

const choice = (over: Partial<PlateChoice>): PlateChoice => ({
  shape: 'rect',
  material: 'wood',
  marginMm: 20,
  cornerRMm: 8,
  ...over,
});

const order = (plate: PlateChoice | null): SignOrderV4 => ({
  schemaVersion: 4,
  generatorVersion: GENERATOR_VERSION,
  pricingVersion: null,
  source: { kind: 'text', text: 'Ciao', fontId: 'sacramento' },
  heightMm: 120,
  sizePreset: 'M',
  color: '#ff2fd6',
  params: {},
  paths: null,
  crossings: [],
  customer: { ...DEFAULT_CUSTOMER },
  plate,
});

describe('backdrop', () => {
  it('rectangular: footprint + margin, material thickness, holes and mounting in the corners', async () => {
    const wasm = await getManifold();
    const plate = buildPlate(wasm, twoBlocks(), choice({}))!;
    try {
      expect(plate.widthMm).toBeCloseTo(140, 3);
      expect(plate.heightMm).toBeCloseTo(60, 3);
      expect(plate.thicknessMm).toBe(PLATE_T.wood);
      const kinds = plate.holes.map((h) => h.kind).sort();
      expect(kinds).toEqual(['cable', 'fix', 'mount', 'mount', 'mount', 'mount', 'wire']);
      expect(plate.holes.find((h) => h.kind === 'fix')!.d).toBe(PLATE_FIX_HOLE_D);
      const box = plate.solid.boundingBox();
      expect(box.min[2]).toBeCloseTo(-PLATE_T.wood, 6);
      expect(box.max[2]).toBeCloseTo(0, 6);
      // One hole per hole: the genus of the plate is the number of holes.
      expect(plate.solid.genus()).toBe(plate.holes.length);
    } finally {
      plate.solid.delete();
    }
  });

  it('each of the three materials has its own thickness', async () => {
    const wasm = await getManifold();
    for (const material of ['clear', 'black', 'wood'] as const) {
      const plate = buildPlate(wasm, twoBlocks(), choice({ material }))!;
      expect(plate.thicknessMm).toBe(PLATE_T[material]);
      expect(PLATE_MATERIALS[material].thicknessMm).toBe(PLATE_T[material]);
      plate.solid.delete();
    }
    expect(PLATE_MATERIALS.black.label).toBe('Smoked black acrylic');
  });

  it('rectangular with the largest radius: the mounting holes move inwards and stay inside the plate', async () => {
    const wasm = await getManifold();
    const plate = buildPlate(wasm, twoBlocks(), choice({ marginMm: PLATE_MARGIN_MAX, cornerRMm: 50 }))!;
    try {
      const mounts = plate.holes.filter((h) => h.kind === 'mount');
      expect(mounts).toHaveLength(4);
      const xs = plate.outline.flatMap((poly) => poly.map((p) => p[0]));
      const ys = plate.outline.flatMap((poly) => poly.map((p) => p[1]));
      const min = [Math.min(...xs), Math.min(...ys)] as const;
      const max = [Math.max(...xs), Math.max(...ys)] as const;
      const r = effectiveCornerR(50, max[0] - min[0], max[1] - min[1]);
      for (const hole of mounts) {
        // Centre of the arc of the corner the hole belongs to: the hole edge stays PLATE_MOUNT_INSET from it.
        const cx = hole.x < (min[0] + max[0]) / 2 ? min[0] + r : max[0] - r;
        const cy = hole.y < (min[1] + max[1]) / 2 ? min[1] + r : max[1] - r;
        const fromArc = r - Math.hypot(hole.x - cx, hole.y - cy) - hole.d / 2;
        expect(fromArc).toBeCloseTo(PLATE_MOUNT_INSET, 3);
      }
      // The solid really has the four holes: removing them changed its volume.
      const holesArea = plate.holes.reduce((sum, h) => sum + (Math.PI * h.d * h.d) / 4, 0);
      expect(plate.solid.volume()).toBeCloseTo((plate.areaMm2 - holesArea) * plate.thicknessMm, -2);
    } finally {
      plate.solid.delete();
    }
  });

  it('a small radius leaves the mounting holes where they were', () => {
    const inset = PLATE_MOUNT_INSET + PLATE_MOUNT_HOLE_D / 2;
    expect(mountCornerOffset(0)).toBe(inset);
    expect(mountCornerOffset(8)).toBe(inset);
    expect(mountCornerOffset(inset)).toBe(inset);
    expect(mountCornerOffset(50)).toBeGreaterThan(inset);
    expect(mountCornerOffset(50)).toBeLessThan(50);
  });

  it('guides: the margin arrow is as long as the margin, the corner arrow as long as the radius', async () => {
    const wasm = await getManifold();
    const rect = buildPlate(wasm, twoBlocks(), choice({ marginMm: 30, cornerRMm: 12 }))!;
    const pill = buildPlate(wasm, twoBlocks(), choice({ shape: 'pill', marginMm: 30 }))!;
    try {
      const length = (g: { a: [number, number]; b: [number, number] }): number => Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
      expect(length(rect.guides.margin!)).toBeCloseTo(30, 6);
      expect(length(rect.guides.corner!)).toBeCloseTo(12, 2);
      expect(length(pill.guides.margin!)).toBeCloseTo(30, 6);
      expect(pill.guides.corner).toBeNull();
    } finally {
      rect.solid.delete();
      pill.solid.delete();
    }
  });

  it('pill: radius half the short side, area smaller than the rectangle, mounting on the ends', async () => {
    const wasm = await getManifold();
    const pill = buildPlate(wasm, twoBlocks(), choice({ shape: 'pill' }))!;
    const rect = buildPlate(wasm, twoBlocks(), choice({ shape: 'rect', cornerRMm: 0 }))!;
    try {
      expect(pill.widthMm).toBeCloseTo(140, 1);
      expect(pill.heightMm).toBeCloseTo(60, 1);
      // 140×60 rectangle with ends of radius 30: 140·60 − (4 − π)·30².
      // Polygonal arcs with 48 sides: a few mm² less than the true circle.
      expect(Math.abs(pill.areaMm2 - (140 * 60 - (4 - Math.PI) * 900))).toBeLessThan(20);
      expect(rect.areaMm2).toBeCloseTo(140 * 60, 0);
      expect(pill.holes.filter((h) => h.kind === 'mount')).toHaveLength(2);
    } finally {
      pill.solid.delete();
      rect.solid.delete();
    }
  });

  it('contoured: a single piece around the two outlines, smaller than the rectangle, without mounting', async () => {
    const wasm = await getManifold();
    const contour = buildPlate(wasm, twoBlocks(), choice({ shape: 'contour', material: 'black', marginMm: 10 }))!;
    const rect = buildPlate(wasm, twoBlocks(), choice({ shape: 'rect', material: 'black', marginMm: 10 }))!;
    try {
      expect(contour.outline.length).toBe(1);
      expect(contour.areaMm2).toBeLessThan(rect.areaMm2);
      expect(contour.holes.some((h) => h.kind === 'mount')).toBe(false);
    } finally {
      contour.solid.delete();
      rect.solid.delete();
    }
  });

  it('a narrow margin removes the mounting holes that would fall under the sign', async () => {
    const wasm = await getManifold();
    const plate = buildPlate(wasm, twoBlocks(), choice({ marginMm: 10, cornerRMm: 0 }))!;
    try {
      expect(plate.holes.some((h) => h.kind === 'mount')).toBe(false);
      expect(plate.warnings.join(' ')).toContain('mounting holes');
    } finally {
      plate.solid.delete();
    }
  });

  it('the margin stays within the config limits', async () => {
    const wasm = await getManifold();
    const plate = buildPlate(wasm, twoBlocks(), choice({ marginMm: 500 }))!;
    expect(plate.choice.marginMm).toBe(PLATE_MARGIN_MAX);
    plate.solid.delete();
  });

  it('cutting SVG in mm, seen from the back: blue holes, red outline', async () => {
    const wasm = await getManifold();
    const plate = buildPlate(wasm, twoBlocks(), choice({}))!;
    plate.solid.delete();
    const svg = plateToSvg(plate);
    expect(svg).toContain('width="150mm"');
    expect(svg).toContain('height="70mm"');
    expect((svg.match(/<circle /g) ?? []).length).toBe(plate.holes.length);
    expect(svg).toContain('stroke="#ff0000"');
    // Seen from the back: the front anchor at x = 20 is on the right in the file.
    const fix = /cx="([\d.]+)"[^>]*data-kind="fix"/.exec(svg)!;
    expect(Number(fix[1])).toBeGreaterThan(75);
  });

  it('backdrop BOM: sizes, cut and holes by type', async () => {
    const wasm = await getManifold();
    const plate = buildPlate(wasm, twoBlocks(), choice({ cornerRMm: 0 }))!;
    plate.solid.delete();
    const bom = plateBom(plate);
    expect(bom).toMatchObject({ shape: 'rect', material: 'wood', widthMm: 140, heightMm: 60, thicknessMm: PLATE_T.wood });
    expect(bom.fixHoles).toBe(1);
    expect(bom.mountHoles).toBe(4);
    expect(bom.wireHoles).toBe(2);
    const holes = plate.holes.reduce((sum, h) => sum + Math.PI * h.d, 0);
    expect(bom.cutLengthMm).toBeCloseTo(2 * (140 + 60) + holes, 0);
  });

  it('the generator returns it only if the v4 order asks for it, in the BOM too', async () => {
    const none = await generateSign(order(null), readPublic);
    expect(none.plate).toBeNull();
    expect(none.plateMesh).toBeNull();
    expect(none.bom.plate).toBeNull();
    const withPlate = await generateSign(order(choice({ shape: 'contour', marginMm: 15 })), readPublic);
    expect(withPlate.plate?.outline.length).toBe(1);
    expect(withPlate.plateMesh?.triVerts.length).toBeGreaterThan(0);
    expect(withPlate.bom.plate?.shape).toBe('contour');
    // The STLs of the sign do not change with the backdrop.
    expect(withPlate.housingMesh.triVerts.length).toBe(none.housingMesh.triVerts.length);
  }, 60_000);

  it('carries over the round holes of the housing: same point, same diameter, ends and path', async () => {
    const wasm = await getManifold();
    const housing = twoBlocks();
    // The cable goes through the large hole of the first end; a second end and three holes along the path.
    housing.holes.cable = { kind: 'cable', x: 3, y: 10, d: 6 };
    housing.holes.wireSlots = [
      { segmentId: 1, role: 'DIN', d: 8, points: [[-1, 10], [3, 6], [7, 10], [3, 14]] },
      { segmentId: 1, role: 'DOUT', d: 8, points: [[33, 10], [37, 6], [41, 10], [37, 14]] },
    ];
    housing.holes.pathHoles = [10, 28, 70].map((x) => ({ segmentId: 1, x, y: 10, d: 4 }));
    const plate = buildPlate(wasm, housing, choice({}))!;
    try {
      const at = (x: number) => plate.holes.filter((hole) => Math.abs(hole.x - x) < 1e-6 && Math.abs(hole.y - 10) < 1e-6);
      // A single hole where cable and end coincide, as wide as the larger of the two.
      expect(at(3)).toEqual([{ kind: 'cable', x: 3, y: 10, d: 8 }]);
      expect(at(37)).toEqual([{ kind: 'wire', x: 37, y: 10, d: 8 }]);
      for (const x of [10, 28, 70]) expect(at(x)).toEqual([{ kind: 'wire', x, y: 10, d: 4 }]);
      // No hole overlaps another: the genus of the plate is the number of holes.
      expect(plate.solid.genus()).toBe(plate.holes.length);
      expect(plateBom(plate).wireHoles).toBe(5);
    } finally {
      plate.solid.delete();
    }
  });

  it('under a real sign the backdrop has a hole for every hole of the housing', async () => {
    const result = await generateSign(order(choice({ shape: 'rect', marginMm: 20 })), readPublic);
    expect(result.pathHoles).toEqual([]);
    const holes = result.plate!.holes;
    // Every connector opening of the housing is repeated on the plate with its shape; two that overlap are one cut.
    const shaped = holes.filter((hole) => hole.points);
    expect(result.slots.every((slot) => slot.connector)).toBe(true);
    expect(shaped.length).toBeGreaterThan(0);
    expect(shaped.length).toBeLessThanOrEqual(result.slots.length + result.pockets.length);
    for (const hole of shaped) expect(hole.kind).toBe('wire');
    // The cable leaves through the first opening: no round hole of its own.
    expect(holes.filter((hole) => hole.kind === 'cable')).toEqual([]);
    // Dots keep their two small round holes each.
    const round = holes.filter((hole) => hole.kind === 'wire' && !hole.points);
    expect(round.length % 2).toBe(0);
    // In the laser file the openings are paths, the other holes circles.
    const svg = plateToSvg(result.plate!);
    expect(svg.match(/<path [^>]*data-kind="wire"/g)).toHaveLength(shaped.length);
    expect(svg.match(/<circle /g)).toHaveLength(holes.length - shaped.length);
  }, 180_000);

  it('survives the shared link', () => {
    const plate = choice({ shape: 'pill', material: 'black', marginMm: 25 });
    const link = encodeShare(migrateOrder(order(plate)));
    const read = decodeShare(link.hash ?? '');
    expect(read.order?.plate).toEqual(plate);
  });
});
