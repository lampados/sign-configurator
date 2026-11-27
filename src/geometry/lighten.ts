// Fewer points on the same shape, within a tolerance that holds (Douglas–Peucker): no point of the
// result is farther than `tolerance` from the original line. `CrossSection.simplify` drops a point by
// looking at its neighbours only, and along a finely sampled arc the error adds up to millimetres.
import type { CrossSection, ManifoldToplevel, Vec2 } from 'manifold-3d';

/** An open line with fewer points, ends kept. */
export function thinLine(line: readonly Vec2[], tolerance: number): Vec2[] {
  if (line.length <= 2) return line.map((p): Vec2 => [p[0], p[1]]);
  const keepPoint = new Uint8Array(line.length);
  keepPoint[0] = 1;
  keepPoint[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [from, to] = stack.pop()!;
    const a = line[from]!;
    const b = line[to]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let far = tolerance;
    for (let i = from + 1; i < to; i++) {
      const q = line[i]!;
      // Distance from the chord as a segment, not as an endless line: a ring folds back on itself.
      const t = len2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / len2));
      const d = Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
      if (d > far) {
        far = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keepPoint[worst] = 1;
      stack.push([from, worst], [worst, to]);
    }
  }
  const out: Vec2[] = [];
  for (let i = 0; i < line.length; i++) if (keepPoint[i] === 1) out.push([line[i]![0], line[i]![1]]);
  return out;
}

/** A closed ring with fewer points: split at its first point and at the one farthest from it. */
export function thinRing(ring: readonly Vec2[], tolerance: number): Vec2[] {
  if (ring.length <= 4) return ring.map((p): Vec2 => [p[0], p[1]]);
  let far = 0;
  let split = 0;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i]![0] - ring[0]![0], ring[i]![1] - ring[0]![1]);
    if (d > far) {
      far = d;
      split = i;
    }
  }
  const first = thinLine(ring.slice(0, split + 1), tolerance);
  const second = thinLine([...ring.slice(split), ring[0]!], tolerance);
  // The two halves share their ends: `split` once, the first point once.
  return [...first, ...second.slice(1, -1)];
}

/**
 * The same section with fewer points, within `tolerance` mm. A new section: the caller frees both.
 * Rings that would lose their area are left as they are.
 */
export function lightSection(wasm: ManifoldToplevel, section: CrossSection, tolerance: number): CrossSection {
  const polys = section.toPolygons().map((ring) => {
    const thin = thinRing(ring, tolerance);
    return thin.length >= 3 ? thin : ring;
  });
  // Outer rings turn one way and holes the other: their windings cancel inside a hole.
  return new wasm.CrossSection(polys, 'NonZero');
}
