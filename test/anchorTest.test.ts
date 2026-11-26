import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/config';
import { buildAnchorTest, planAnchorTest } from '../src/tools/anchorTestGeometry';

describe('anchor test coupon', () => {
  it('thickens the floor to seat the insert and stays flat', async () => {
    const result = await buildAnchorTest({ INSERT_L: 6, SEAT_MODE: 'floor' });
    try {
      expect(result.status).toBe('NoError');
      // Blind seats: the only through holes are those at the ends of the grooves.
      expect(result.genus).toBe(result.plan.grooveHoles.length);
      expect(result.plan.floor).toBeCloseTo(6 + 0.4 + 0.6, 6);
      expect(result.bounds.min[2]).toBeCloseTo(0, 4);
      expect(result.bounds.max[2]).toBeCloseTo(result.plan.floor + DEFAULT_PARAMS.CHANNEL_DEPTH, 4);
    } finally {
      result.manifold.delete();
    }
  });

  it('keeps the floor of the sign when the insert fits in it', () => {
    const plan = planAnchorTest({ INSERT_L: 3, SEAT_EXTRA_DEPTH: 0.4, SEAT_SKIN: 0.6, FLOOR: 4, GROOVE_COUNT: 0 });
    expect(plan.floor).toBe(4);
    expect(plan.bossH).toBe(0);
    expect(plan.warnings).toEqual([]);
  });

  it('adds standoffs on the back in boss mode', async () => {
    const result = await buildAnchorTest({ INSERT_L: 6, SEAT_MODE: 'boss', FLOOR: 4 });
    try {
      expect(result.status).toBe('NoError');
      expect(result.genus).toBe(result.plan.grooveHoles.length);
      expect(result.plan.floor).toBe(4);
      expect(result.plan.bossH).toBeCloseTo(3, 6);
      expect(result.bounds.min[2]).toBeCloseTo(-3, 4);
      expect(result.plan.warnings.some((w) => w.includes('supports'))).toBe(true);
    } finally {
      result.manifold.delete();
    }
  });

  it('removes the volume of the seat and of its notch', async () => {
    const result = await buildAnchorTest({ INSERT_D: 5, SEAT_COUNT: 1, SEAT_D_FIRST: 4.4, GROOVE_COUNT: 0 });
    try {
      const { plan } = result;
      const p = plan.params;
      const height = plan.floor + p.CHANNEL_DEPTH;
      const solid = plan.length * (plan.width * height - p.CHANNEL_W * p.CHANNEL_DEPTH);
      const seat = Math.PI * 2.2 ** 2 * plan.seatDepth;
      const notch = 1.4 * 0.8 * height;
      const volume = result.manifold.volume();
      // The seat is a 48-sided prism: a hair less than the cylinder.
      expect(volume).toBeGreaterThan(solid - seat - notch - 0.01);
      expect(volume).toBeLessThan(solid - seat * 0.99 - notch + 0.01);
    } finally {
      result.manifold.delete();
    }
  });

  it('marks seats with 1, 2, 3… notches and growing diameters', () => {
    const plan = planAnchorTest({ INSERT_D: 5, SEAT_D_FIRST: 4.2, SEAT_D_STEP: 0.2, SEAT_COUNT: 4 });
    expect(plan.seats.map((s) => s.d)).toEqual([4.2, 4.4, 4.6, 4.8]);
    expect(plan.seats.map((s) => s.notches)).toEqual([1, 2, 3, 4]);
  });
});

describe('anchor test defaults', () => {
  it('seat the M2.5 × 4 insert in a 5 mm floor', () => {
    const plan = planAnchorTest();
    expect(plan.floor).toBeCloseTo(5, 6);
    expect(plan.seats.map((s) => s.d)).toEqual([2.9, 3, 3.1, 3.2]);
  });
});

describe('wire grooves of the coupon', () => {
  it('one groove per width, each between two through holes', async () => {
    const result = await buildAnchorTest();
    try {
      const { plan } = result;
      expect(plan.grooves.map((g) => g.w)).toEqual([3, 4, 5]);
      expect(plan.grooveHoles.length).toBe(4);
      expect(result.status).toBe('NoError');
      expect(result.genus).toBe(4);
      expect(result.manifold.decompose().length).toBe(1);
      // Grooves start after the last seat: no seat is cut by one.
      expect(plan.grooves[0]!.x0).toBeGreaterThan(plan.seats[plan.seats.length - 1]!.x + 5);
    } finally {
      result.manifold.delete();
    }
  });

  it('removes about the section of the groove along its length', async () => {
    const withGroove = await buildAnchorTest({ GROOVE_COUNT: 1, GROOVE_W_FIRST: 4, GROOVE_LIP: 0, GROOVE_HOLE_D: 0.4 });
    try {
      const { plan } = withGroove;
      const p = plan.params;
      const height = plan.floor + p.CHANNEL_DEPTH;
      const solid = plan.length * (plan.width * height - p.CHANNEL_W * p.CHANNEL_DEPTH);
      const seats = plan.seats.reduce((sum, s) => sum + Math.PI * (s.d / 2) ** 2 * plan.seatDepth, 0);
      const notches = (1 + 2 + 3 + 4 + 1) * 1.4 * 0.8 * height;
      const groove = 24 * 4 * 2.5;
      const volume = withGroove.manifold.volume();
      expect(volume).toBeGreaterThan(solid - seats - notches - groove - 2);
      expect(volume).toBeLessThan(solid - seats * 0.99 - notches - groove + 0.5);
    } finally {
      withGroove.manifold.delete();
    }
  });

  it('warns when the groove leaves too little floor', () => {
    const plan = planAnchorTest({ GROOVE_DEPTH: 4.5 });
    expect(plan.warnings.some((w) => w.includes('under the strip'))).toBe(true);
  });
});
