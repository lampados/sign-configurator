import { describe, expect, it } from 'vitest';
import type { Vec2 } from 'manifold-3d';
import { resolveParams } from '../src/config';
import { hookSlots, mountMapSvg } from '../src/export/mountMap';
import { mountNotes } from '../src/export/mountNotes';
import { buildHousing, type HousingPath } from '../src/geometry/housing';
import { getManifold } from '../src/geometry/manifold';
import { MOUNT_MIN_PER_PART, SKADIS_GRID, mountTarget, pickMountPoints } from '../src/geometry/mountGrid';
import { skadisScrewDrop } from '../src/geometry/mounts';
import { DEFAULT_CUSTOMER, MOUNT_CHOICES, migrateOrder, mountsOf } from '../src/order/schema';
import { decodeShare, encodeShare } from '../src/order/share';

/** On the grid of the board: (20·i, 20·j) from the origin, with i + j even. */
function onGrid(point: { x: number; y: number }, origin: readonly [number, number], grid = SKADIS_GRID): boolean {
  const i = (point.x - origin[0]) / grid;
  const j = (point.y - origin[1]) / grid;
  const whole = Math.abs(i - Math.round(i)) < 1e-6 && Math.abs(j - Math.round(j)) < 1e-6;
  return whole && Math.abs(Math.round(i) + Math.round(j)) % 2 === 0;
}

const straight = (length: number, y = 0, x = 0): Vec2[] => [[x, y], [x + length, y]];

describe('mounting points on the grid of the pegboard', () => {
  it('the grid is that of the SKÅDIS slots: 20 mm half pitch, staggered', () => {
    expect(SKADIS_GRID).toBe(20);
    expect(resolveParams().ANCHOR_GRID).toBe(SKADIS_GRID);
  });

  it('a part wants two points, and one more every 90 mm of its longest side, up to six', () => {
    expect(MOUNT_MIN_PER_PART).toBe(2);
    expect([0, 89, 90, 200, 400, 2000].map(mountTarget)).toEqual([2, 2, 3, 4, 6, 6]);
  });

  it('a 200 mm straight: four points on one grid, on the line, far apart', () => {
    const picked = pickMountPoints({ lines: [{ points: straight(200), part: 0 }], reach: 4, openings: [], openingClear: 3, grid: 20 });
    expect(picked.short).toEqual([]);
    expect(picked.points).toHaveLength(4);
    for (const point of picked.points) {
      expect(point.onGrid).toBe(true);
      expect(onGrid(point, picked.origin)).toBe(true);
      expect(Math.abs(point.y)).toBeLessThanOrEqual(4);
      expect(point.x).toBeGreaterThanOrEqual(-4);
      expect(point.x).toBeLessThanOrEqual(204);
    }
    const xs = picked.points.map((p) => p.x).sort((a, b) => a - b);
    // The two extremes are taken first: the points span most of the line.
    expect(xs[xs.length - 1]! - xs[0]!).toBeGreaterThanOrEqual(160);
  });

  it('two parts share one grid, and each gets its points', () => {
    const picked = pickMountPoints({
      lines: [
        { points: straight(120, 0), part: 0 },
        { points: straight(120, 53, 7), part: 1 },
      ],
      reach: 4,
      openings: [],
      openingClear: 3,
      grid: 20,
    });
    expect(picked.short).toEqual([]);
    for (const id of [0, 1]) expect(picked.points.filter((p) => p.part === id).length).toBeGreaterThanOrEqual(2);
    for (const point of picked.points) expect(onGrid(point, picked.origin)).toBe(true);
  });

  it('keeps clear of the openings in the floor', () => {
    const opening: [number, number][] = [[-2, -3.3], [14.6, -3.3], [14.6, 3.3], [-2, 3.3]];
    const picked = pickMountPoints({ lines: [{ points: straight(100), part: 0 }], reach: 4, openings: [opening], openingClear: 3.1, grid: 20 });
    for (const point of picked.points) expect(point.x).toBeGreaterThanOrEqual(14.6 + 3.1 - 1e-6);
  });

  it('a part the grid misses still gets two seats on its centreline, marked as off the grid', () => {
    // 30 mm long, 13 mm above a long line: no shift of the grid gives both two points.
    const picked = pickMountPoints({
      lines: [
        { points: straight(400, 0), part: 0 },
        { points: [[100, 13], [110, 13], [120, 13], [130, 13]], part: 1 },
      ],
      reach: 2,
      openings: [],
      openingClear: 3,
      grid: 20,
    });
    const small = picked.points.filter((p) => p.part === 1);
    expect(small).toHaveLength(2);
    expect(picked.short).toHaveLength(1);
    expect(picked.short[0]).toMatchObject({ part: 1 });
    expect(picked.short[0]!.found + picked.short[0]!.added).toBe(2);
    const added = small.filter((p) => !p.onGrid);
    expect(added.length).toBe(picked.short[0]!.added);
    for (const point of added) expect(point.y).toBe(13);
    // As far apart as the part allows.
    expect(Math.abs(small[0]!.x - small[1]!.x)).toBeGreaterThanOrEqual(20);
  });

  it('no grid, no points', () => {
    expect(pickMountPoints({ lines: [{ points: straight(100), part: 0 }], reach: 4, openings: [], openingClear: 3, grid: 0 }).points).toEqual([]);
  });
});

describe('insert seats in the housing', () => {
  const NOW = resolveParams({});
  const line = (length: number): HousingPath => ({ id: 1, points: [[0, 0], [length, 0]], closed: false, lengthMm: length, hinges: [] });

  it('a 5 mm floor seats the M2.5 × 4 insert and leaves 0.6 mm under the strip', () => {
    expect([NOW.FLOOR, NOW.ANCHOR_HOLE_D, NOW.ANCHOR_HOLE_DEPTH]).toEqual([5, 3.2, 4.4]);
  });

  it('a straight sign: a few blind seats on the grid, clear of the connector openings', async () => {
    const wasm = await getManifold();
    const built = buildHousing(wasm, { paths: [line(240)], crossings: [], unlit: [], params: NOW });
    try {
      expect(built.solid.status()).toBe('NoError');
      expect(built.solid.decompose()).toHaveLength(1);
      expect(built.mountGrid).not.toBeNull();
      expect(built.mountGrid!.offGrid).toEqual([]);
      const seats = built.holes.anchors;
      // Far fewer than one every 70 mm plus the path holes of before.
      expect(seats.length).toBeGreaterThanOrEqual(2);
      expect(seats.length).toBeLessThanOrEqual(6);
      for (const seat of seats) {
        expect(onGrid(seat, built.mountGrid!.origin)).toBe(true);
        expect(seat.d).toBe(NOW.ANCHOR_HOLE_D);
        // Clear of the two openings (0…14.6 and 225.4…240) by the radius of the seat plus 1.5 mm.
        expect(seat.x).toBeGreaterThan(14.6 + 3);
        expect(seat.x).toBeLessThan(225.4 - 3);
        // Blind: open at the back, closed towards the channel.
        const at = (z: number) => {
          const slice = built.solid.slice(z);
          const box = new wasm.CrossSection([[[seat.x - 0.1, seat.y - 0.1], [seat.x + 0.1, seat.y - 0.1], [seat.x + 0.1, seat.y + 0.1], [seat.x - 0.1, seat.y + 0.1]]]);
          const hit = slice.intersect(box);
          const area = hit.area();
          for (const s of [slice, box, hit]) s.delete();
          return area;
        };
        expect(at(2)).toBeLessThan(1e-6);
        expect(at(4.3)).toBeLessThan(1e-6);
        if (Math.abs(seat.y) < NOW.CHANNEL_W / 2) expect(at(4.7)).toBeGreaterThan(0.01);
      }
      expect(built.warnings.filter((w) => /mounting points/.test(w))).toEqual([]);
    } finally {
      built.solid.delete();
      built.diffuser.delete();
    }
  });
});

describe('mounting sheet and notes', () => {
  it('the screw of a hook is 18.6 mm below the centre of its slot', () => {
    expect(skadisScrewDrop()).toBeCloseTo(18.6, 6);
  });

  it('the sheet fills one slot per seat on the grid, numbered, and draws the board around the sign', () => {
    const input = {
      outline: [[[0, -7], [200, -7], [200, 7], [0, 7]] as [number, number][]],
      points: [{ x: 20, y: 0 }, { x: 100, y: 0 }, { x: 180, y: 0 }, { x: 55, y: 3 }],
      offGrid: [{ x: 55, y: 3 }],
      origin: [20, 0] as [number, number],
      grid: 20,
      screwDrop: 18.6,
    };
    expect(hookSlots(input)).toEqual([{ x: 20, y: 18.6 }, { x: 100, y: 18.6 }, { x: 180, y: 18.6 }]);
    const svg = mountMapSvg(input);
    expect(svg).toMatch(/^<\?xml/);
    expect(svg.match(/data-kind="hook"/g)).toHaveLength(3);
    expect(svg.match(/data-kind="seat"/g)).toHaveLength(4);
    expect(svg.match(/data-hook="/g)).toHaveLength(3);
    // The board: many more slots than hooks, 5 × 15 mm.
    expect(svg.match(/<rect /g)!.length).toBeGreaterThan(20);
    expect(svg).toContain('width="5" height="15"');
    expect(svg).toMatch(/width="[\d.]+mm"/);
  });

  it('the notes say how many inserts and heads, and which screw', () => {
    const text = mountNotes(6, skadisScrewDrop());
    expect(text).toContain('6 seats');
    expect(text).toContain('Print 6 heads');
    expect(text).toContain('M2.5 x 4');
    expect(text).toContain('at most 7 mm');
    expect(text).toContain('18.6 mm below');
    expect(text).toContain('10 x 3 mm disc magnet');
  });
});

describe('mounting choice of the customer', () => {
  it('wall, SKÅDIS and magnets, any of them together: they survive the shared link, an unknown one falls back to the wall', () => {
    expect(MOUNT_CHOICES).toEqual(['wall', 'skadis', 'magnet']);
    expect(DEFAULT_CUSTOMER.mount).toEqual(['wall']);
    const order = (mount: unknown) =>
      migrateOrder({
        schemaVersion: 4,
        generatorVersion: 'test',
        pricingVersion: null,
        source: { kind: 'text', text: 'Ciao', fontId: 'sacramento' },
        heightMm: 120,
        sizePreset: null,
        color: '#ff9500',
        params: {},
        paths: null,
        crossings: [],
        customer: { ...DEFAULT_CUSTOMER, mount },
        plate: null,
      } as never);
    // They are not alternatives: one, several, all or none.
    for (const mount of [['wall'], ['skadis', 'magnet'], [...MOUNT_CHOICES], []]) {
      const read = decodeShare(encodeShare(order(mount)).hash ?? '');
      expect(read.warnings.join(' ')).not.toMatch(/mounting/i);
      expect(read.order?.customer.mount).toEqual(mount);
    }
    // Out of order or repeated, they come back tidy.
    expect(mountsOf(['magnet', 'wall', 'magnet'])).toEqual(['wall', 'magnet']);
    // An order saved when the choice was a single one.
    expect(mountsOf('skadis')).toEqual(['skadis']);
    expect(decodeShare(encodeShare(order('magnet')).hash ?? '').order?.customer.mount).toEqual(['magnet']);
    expect(mountsOf(['wall', 'ceiling'])).toBeNull();
    expect(mountsOf(3)).toBeNull();
    const odd = decodeShare(encodeShare(order('ceiling')).hash ?? '');
    expect(odd.order?.customer.mount).toEqual(['wall']);
    // In a link written by hand the unknown one is reported.
    const hash = encodeShare(order(['wall'])).hash ?? '';
    expect(hash).not.toBe('');
  });
});
