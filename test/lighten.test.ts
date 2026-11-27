import { describe, expect, it } from 'vitest';
import type { Vec2 } from 'manifold-3d';
import { offsetCenterline } from '../src/geometry/housing';
import { lightSection, thinLine, thinRing } from '../src/geometry/lighten';
import { getManifold } from '../src/geometry/manifold';

function distToLine(p: Vec2, line: readonly Vec2[], closed: boolean): number {
  let best = Infinity;
  const n = closed ? line.length : line.length - 1;
  for (let i = 0; i < n; i++) {
    const a = line[i]!;
    const b = line[(i + 1) % line.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

describe('lightening a shape within a tolerance that holds', () => {
  it('a finely sampled arc loses most points and none moves more than the tolerance', () => {
    const arc: Vec2[] = [];
    for (let i = 0; i <= 1800; i++) arc.push([40 * Math.cos((i * Math.PI) / 1800), 40 * Math.sin((i * Math.PI) / 1800)]);
    const thin = thinLine(arc, 0.02);
    expect(thin.length).toBeLessThan(arc.length / 10);
    expect(thin[0]).toEqual(arc[0]);
    expect(thin[thin.length - 1]).toEqual(arc[arc.length - 1]);
    // The error does not add up along the arc.
    for (const p of arc) expect(distToLine(p, thin, false)).toBeLessThanOrEqual(0.02 + 1e-9);
  });

  it('a straight line keeps its two ends, a short one is left alone', () => {
    expect(thinLine([[0, 0], [1, 0], [2, 0], [3, 0]], 0.02)).toEqual([[0, 0], [3, 0]]);
    expect(thinLine([[0, 0], [1, 1]], 0.02)).toEqual([[0, 0], [1, 1]]);
  });

  it('a ring stays a ring: same turn, every old point within the tolerance', () => {
    const ring: Vec2[] = [];
    for (let i = 0; i < 720; i++) ring.push([10 * Math.cos((i * Math.PI) / 360), 10 * Math.sin((i * Math.PI) / 360)]);
    const thin = thinRing(ring, 0.02);
    expect(thin.length).toBeLessThan(120);
    expect(thin.length).toBeGreaterThan(20);
    for (const p of ring) expect(distToLine(p, thin, true)).toBeLessThanOrEqual(0.02 + 1e-9);
    const area = (poly: readonly Vec2[]) => poly.reduce((sum, a, i) => sum + a[0] * poly[(i + 1) % poly.length]![1] - poly[(i + 1) % poly.length]![0] * a[1], 0) / 2;
    expect(area(thin)).toBeGreaterThan(0);
    // 2π·10 of perimeter, 20 µm of band at most.
    expect(Math.abs(area(thin) - area(ring))).toBeLessThan(2 * Math.PI * 10 * 0.02);
  });

  it('a section keeps its holes and its area, within a band as wide as the tolerance', async () => {
    const wasm = await getManifold();
    const ring: Vec2[] = [];
    for (let i = 0; i < 360; i++) ring.push([30 * Math.cos((i * Math.PI) / 180), 30 * Math.sin((i * Math.PI) / 180)]);
    const section = offsetCenterline(wasm, [...ring, ring[0]!], 7);
    const light = lightSection(wasm, section, 0.02);
    try {
      const before = section.toPolygons();
      const after = light.toPolygons();
      expect(before).toHaveLength(2);
      expect(after).toHaveLength(2);
      expect(after.reduce((sum, poly) => sum + poly.length, 0)).toBeLessThan(before.reduce((sum, poly) => sum + poly.length, 0) / 2);
      const off = section.subtract(light);
      const on = light.subtract(section);
      // Perimeter about 2π·37 + 2π·23 ≈ 377 mm: at most 20 µm of band along it.
      expect(off.area() + on.area()).toBeLessThan(377 * 0.02);
      off.delete();
      on.delete();
    } finally {
      section.delete();
      light.delete();
    }
  });
});
