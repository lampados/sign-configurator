import { describe, expect, it } from 'vitest';
import { MOUNT_DEFAULTS, MOUNT_KINDS, buildMountHead } from '../src/geometry/mounts';

const size = (b: { min: ArrayLike<number>; max: ArrayLike<number> }): number[] =>
  [0, 1, 2].map((i) => b.max[i]! - b.min[i]!);

describe('mount heads', () => {
  it.each(MOUNT_KINDS)('%s head is one valid solid with a single through hole', async (kind) => {
    const result = await buildMountHead(kind);
    try {
      expect(result.status).toBe('NoError');
      // The fixing hole is the only through hole: keyhole and magnet pocket are blind.
      expect(result.genus).toBe(1);
      expect(result.manifold.decompose().length).toBe(1);
      expect(result.bounds.min[2]).toBeCloseTo(0, 4);
      expect(result.warnings).toEqual([]);
    } finally {
      result.manifold.delete();
    }
  });

  it('wall head is as thick as the standoff', async () => {
    const result = await buildMountHead('wall');
    try {
      expect(size(result.bounds)[2]).toBeCloseTo(MOUNT_DEFAULTS.STANDOFF, 4);
      expect(result.standoff).toBe(MOUNT_DEFAULTS.STANDOFF);
    } finally {
      result.manifold.delete();
    }
  });

  it('magnet head stacks seat, screw head and magnet', async () => {
    const result = await buildMountHead('magnet', { MAGNET_D: 8, MAGNET_T: 3, MAGNET_LIP: 0 });
    try {
      expect(size(result.bounds)[2]).toBeCloseTo(3 + 2.8 + 3, 4);
      expect(size(result.bounds)[0]).toBeCloseTo(8.1 + 5, 2);
    } finally {
      result.manifold.delete();
    }
  });

  it('SKÅDIS hook passes the slot and reaches behind the board', async () => {
    const result = await buildMountHead('skadis');
    try {
      const p = MOUNT_DEFAULTS;
      // Along y: standoff, board with air, tab.
      expect(size(result.bounds)[1]).toBeCloseTo(p.STANDOFF + p.SKADIS_BOARD_T + 0.3 + 3, 4);
      // The hook is the only thing beyond the standoff: narrower and shorter than the slot.
      const { Manifold } = await (await import('../src/geometry/manifold')).getManifold();
      const beyond = Manifold.cube([100, 100, 100]).translate([-50, p.STANDOFF + 0.01, -50]);
      const hook = result.manifold.intersect(beyond);
      const s = size(hook.boundingBox());
      expect(s[0]).toBeLessThan(p.SKADIS_SLOT_W);
      expect(s[2]).toBeLessThan(p.SKADIS_SLOT_H);
      beyond.delete();
      hook.delete();
    } finally {
      result.manifold.delete();
    }
  });

  it('magnet slides in from the side and is held under the lip', async () => {
    const result = await buildMountHead('magnet');
    const { Manifold } = await (await import('../src/geometry/manifold')).getManifold();
    const p = MOUNT_DEFAULTS;
    const base = p.FIX_SEAT + p.FIX_HEAD_H;
    const magnet = Manifold.cylinder(p.MAGNET_T, p.MAGNET_D / 2, p.MAGNET_D / 2, 64).translate([0, 0, base + 0.05]);
    const clash = (dx: number, dz: number): number => {
      const moved = magnet.translate([dx, 0, dz]);
      const hit = result.manifold.intersect(moved);
      const v = hit.volume();
      moved.delete();
      hit.delete();
      return v;
    };
    try {
      expect(size(result.bounds)[2]).toBeCloseTo(base + p.MAGNET_T + 0.2 + p.MAGNET_LIP, 4);
      // Seated: no clash. Lifted: the lip stops it. Along +x it slides out freely.
      expect(clash(0, 0)).toBeLessThan(0.01);
      expect(clash(0, 1)).toBeGreaterThan(1);
      expect(clash(4, 0)).toBeLessThan(0.01);
      expect(clash(20, 0)).toBeLessThan(0.01);
      expect(clash(-1, 0)).toBeGreaterThan(1);
    } finally {
      magnet.delete();
      result.manifold.delete();
    }
  });

  it('warns when a magnet is smaller than the screw head', async () => {
    const result = await buildMountHead('magnet', { MAGNET_D: 4 });
    try {
      expect(result.warnings.length).toBe(1);
    } finally {
      result.manifold.delete();
    }
  });
});
