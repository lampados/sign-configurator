import { describe, expect, it } from 'vitest';
import { turnedOver } from '../src/export/stl';
import { getManifold } from '../src/geometry/manifold';

describe('diffuser turned over for printing', () => {
  it('plate on the bed, skirt up: same solid, lowest point at Z = 0', async () => {
    const { Manifold, Mesh } = await getManifold();
    // A plate at the top with a thin wall hanging from it, like the diffuser in its place on the housing.
    const plate = Manifold.cube([20, 10, 1.2]).translate([0, 0, 16]);
    const skirt = Manifold.cube([20, 0.8, 12]).translate([0, 0, 4.01]);
    const part = Manifold.union([plate, skirt]);
    const mesh = part.getMesh();
    const before = Float32Array.from(mesh.vertProperties);
    const turned = new Manifold(new Mesh(turnedOver(mesh)));
    // The input is left as it was.
    expect(Array.from(mesh.vertProperties)).toEqual(Array.from(before));
    try {
      expect(turned.status()).toBe('NoError');
      // A rotation, not a mirror: the volume keeps its sign.
      expect(turned.volume()).toBeCloseTo(part.volume(), 2);
      const box = turned.boundingBox();
      expect(box.min[2]).toBeCloseTo(0, 5);
      expect(box.max[2]).toBeCloseTo(17.2 - 4.01, 4);
      // The widest slice is now at the bottom: the plate lies on the bed.
      const low = turned.slice(0.6);
      const high = turned.slice(6);
      expect(low.area()).toBeCloseTo(200, 3);
      expect(high.area()).toBeCloseTo(16, 3);
      low.delete();
      high.delete();
    } finally {
      for (const m of [plate, skirt, part, turned]) m.delete();
    }
  });
});
