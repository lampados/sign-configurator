import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  DEFAULT_STRIP,
  NO_BEND_LIMIT_DEG,
  STRIP_DEPTH_EXTRA,
  WALL_MOUNT_CHANNEL_W,
  wallMountDepth,
  minLetterH,
  resolveParams,
  rMin,
  shopCartUrl,
  shopOf,
  supportOf,
  STRIP_PROFILES,
  stripFitWarnings,
  totalHeight,
} from '../src/config';

describe('config', () => {
  it('R_MIN = HINGE_PITCH / (2·sin(HINGE_MAX_DEG / 2)): 14.6 mm with 10 mm hinges at 40°', () => {
    expect(rMin({ HINGE_PITCH: 10, HINGE_MAX_DEG: 40 })).toBeCloseTo(14.62, 2);
  });

  it('on the wall no strip has a bend limit: no curve is too tight, no corner is a cusp', () => {
    expect(NO_BEND_LIMIT_DEG).toBe(180);
    for (const strip of STRIP_PROFILES) expect(strip.HINGE_MAX_DEG, strip.id).toBe(NO_BEND_LIMIT_DEG);
    // Only the COB is drawn as a continuous band.
    expect(STRIP_PROFILES.filter((strip) => strip.cob).map((strip) => strip.id)).toEqual(['cob-5mm']);
    expect(DEFAULT_PARAMS.HINGE_MAX_DEG).toBe(180);
    // The formula still gives a radius, half a pitch: no curve of a sign is that tight.
    expect(rMin(DEFAULT_PARAMS)).toBeCloseTo(DEFAULT_PARAMS.HINGE_PITCH / 2, 6);
  });

  it('total height = FLOOR + CHANNEL_DEPTH', () => {
    expect(totalHeight(DEFAULT_PARAMS)).toBe(DEFAULT_PARAMS.FLOOR + DEFAULT_PARAMS.CHANNEL_DEPTH);
    // 5 of floor, the 10 mm strip on its edge, 2 of air, 1.2 of diffuser.
    expect(totalHeight(DEFAULT_PARAMS)).toBeCloseTo(18.2, 9);
  });

  it('a connector opening at each end, no round holes; the last millimetres carry no strip', () => {
    expect([DEFAULT_PARAMS.CONNECTOR_L, DEFAULT_PARAMS.CONNECTOR_W]).toEqual([16, 6]);
    expect([DEFAULT_PARAMS.WIRE_HOLE_D, DEFAULT_PARAMS.PATH_HOLE_D]).toEqual([0, 0]);
    // Ties hold the strip on the wall: 1.2 mm holes, one about every 40 mm.
    expect([DEFAULT_PARAMS.TIE_HOLE_D, DEFAULT_PARAMS.TIE_PITCH]).toEqual([1.2, 40]);
    expect(DEFAULT_PARAMS.WIRE_SLOT_W).toBe(DEFAULT_PARAMS.CHANNEL_W);
    expect(DEFAULT_PARAMS.WIRE_SLOT_L).toBe(6);
    expect(DEFAULT_PARAMS.WALL_MIN).toBe(1.2);
    expect(DEFAULT_PARAMS.MIN_GAP).toBe(1);
    expect(DEFAULT_PARAMS.SLOT_LIP_CHAMFER).toBe(1);
  });

  it('the standard strip is the WS2812B 144 LED/m, and MIN_LETTER_H is twice R_MIN', () => {
    expect(DEFAULT_STRIP.id).toBe('ws2812b-144');
    expect(DEFAULT_PARAMS.STRIP_W).toBe(10);
    expect(DEFAULT_PARAMS.STRIP_T).toBe(2);
    expect(DEFAULT_PARAMS.CHANNEL_W).toBe(10);
    expect(DEFAULT_PARAMS.LED_PER_M).toBe(144);
    expect(DEFAULT_PARAMS.STRIP_W).toBe(DEFAULT_STRIP.STRIP_W);
    expect(DEFAULT_PARAMS.STRIP_T).toBe(DEFAULT_STRIP.STRIP_T);
    expect(DEFAULT_PARAMS.CHANNEL_W).toBe(DEFAULT_STRIP.CHANNEL_W);
    expect(DEFAULT_PARAMS.HINGE_PITCH).toBe(DEFAULT_STRIP.HINGE_PITCH);
    expect(DEFAULT_PARAMS.HINGE_MAX_DEG).toBe(DEFAULT_STRIP.HINGE_MAX_DEG);
    expect(DEFAULT_PARAMS.CUT_PITCH).toBe(DEFAULT_STRIP.CUT_PITCH);
    expect(DEFAULT_PARAMS.LED_PER_M).toBe(DEFAULT_STRIP.LED_PER_M);
    expect(DEFAULT_PARAMS.MIN_LETTER_H).toBeCloseTo(minLetterH(DEFAULT_STRIP));
    expect(DEFAULT_PARAMS.MIN_LETTER_H).toBeCloseTo(2 * rMin(DEFAULT_STRIP));
    const wider = resolveParams({ HINGE_PITCH: 20 });
    expect(wider.MIN_LETTER_H).toBeCloseTo(2 * rMin(wider));
    expect(wider.HINGE_PITCH).toBe(20);
    // One hinge per LED: 1000 / 144.
    expect(DEFAULT_PARAMS.HINGE_PITCH).toBeCloseTo(6.94, 2);
    expect(DEFAULT_PARAMS.CUT_PITCH).toBe(DEFAULT_PARAMS.HINGE_PITCH);
  });

  it('overrides do not touch the defaults', () => {
    const p = resolveParams({ WALL: 3 });
    expect(p.WALL).toBe(3);
    expect(p.FLOOR).toBe(DEFAULT_PARAMS.FLOOR);
    expect(DEFAULT_PARAMS.WALL).toBe(2.2);
  });
});

describe('strip and channel', () => {
  it('the strip stands on the wall: the channel has the same width for every profile', () => {
    for (const profile of STRIP_PROFILES) expect(profile.CHANNEL_W, profile.id).toBe(WALL_MOUNT_CHANNEL_W);
  });

  it('the depth is the width of the strip plus the air above it and the diffuser', () => {
    expect(STRIP_DEPTH_EXTRA).toBeCloseTo(3.2, 9);
    expect(DEFAULT_PARAMS.CHANNEL_DEPTH).toBeCloseTo(DEFAULT_PARAMS.STRIP_W + STRIP_DEPTH_EXTRA, 9);
    expect(DEFAULT_PARAMS.CHANNEL_DEPTH).toBe(wallMountDepth(10));
    // A narrow strip makes a lower sign.
    expect(resolveParams({ STRIP_ID: 'ws2812b-60-5mm' }).CHANNEL_DEPTH).toBe(wallMountDepth(5));
  });

  it('the diffuser rests on a step and carries a skirt', () => {
    expect(DEFAULT_PARAMS.DIFFUSER_LEDGE).toBe(1);
    expect(DEFAULT_PARAMS.DIFFUSER_SKIRT_T).toBe(0.8);
  });

  it('a channel that does not hold the strip warns', () => {
    expect(stripFitWarnings(DEFAULT_PARAMS)).toEqual([]);
    const narrow = stripFitWarnings({ ...DEFAULT_PARAMS, CHANNEL_W: 2.5 });
    expect(narrow).toHaveLength(1);
    expect(narrow[0]).toMatch(/Channel 2.5 mm wide: no room for the 2 mm strip on the wall/);
    const shallow = stripFitWarnings({ ...DEFAULT_PARAMS, CHANNEL_DEPTH: 9 });
    expect(shallow).toHaveLength(1);
    expect(shallow[0]).toMatch(/Channel 9 mm deep: the 10 mm strip standing on the wall does not fit under the diffuser/);
    // Exactly the strip under the diffuser passes: the air above is advice, not an obligation.
    expect(stripFitWarnings({ ...DEFAULT_PARAMS, CHANNEL_DEPTH: DEFAULT_PARAMS.STRIP_W + DEFAULT_PARAMS.DIFFUSER_T })).toEqual([]);
  });
});

describe('narrow strips', () => {
  it('the depth follows the width, the pitch stays that of the density', async () => {
    const { STRIP_PROFILES } = await import('../src/config');
    const byId = (id: string) => STRIP_PROFILES.find((strip) => strip.id === id)!;
    for (const [id, width, pitch] of [
      ['ws2812b-60-8mm', 8, 16.67],
      ['ws2812b-60-5mm', 5, 16.67],
      ['ws2812b-60-4mm', 4, 16.67],
      ['ws2812b-144-5mm', 5, 6.94],
    ] as const) {
      const strip = byId(id);
      expect(strip.STRIP_W).toBe(width);
      expect(resolveParams({ STRIP_ID: id }).CHANNEL_DEPTH).toBe(wallMountDepth(width));
      expect(strip.CUT_PITCH).toBe(pitch);
      expect(strip.cob).toBe(false);
      expect(strip.measured).toBe(false);
    }
    expect(new Set(STRIP_PROFILES.map((strip) => strip.id)).size).toBe(STRIP_PROFILES.length);
    // The earlier profiles change neither name nor code: saved orders stay valid.
    expect(byId('ws2812b-60').name).toBe('WS2812B 60 LED/m IP20');
    expect(byId('ws2812b-60-ip65').STRIP_W).toBe(10);
  });
});

describe('shop and support', () => {
  it('the shop comes from build variables; without them, no cart', () => {
    expect(shopOf('https://shop.example.test/', '1637')).toEqual({ url: 'https://shop.example.test', productId: 1637 });
    expect(shopOf(' https://example.test/negozio/ ', ' 12 ')).toEqual({ url: 'https://example.test/negozio', productId: 12 });
    for (const [url, id] of [
      [undefined, undefined],
      ['', '1637'],
      ['https://shop.example.test', undefined],
      ['https://shop.example.test', '0'],
      ['https://shop.example.test', '1.5'],
      ['https://shop.example.test', 'abc'],
      ['shop.example.test', '1637'],
      ['javascript:alert(1)', '1637'],
    ] as const) {
      expect(shopOf(url, id)).toBeNull();
    }
    const shop = shopOf('https://shop.example.test', '1637');
    expect(shopCartUrl('K7F3-92QD', shop)).toBe('https://shop.example.test/?add-to-cart=1637&design=K7F3-92QD');
    expect(shopCartUrl('a b', shop)).toBe('https://shop.example.test/?add-to-cart=1637&design=a%20b');
    expect(shopCartUrl('K7F3-92QD', null)).toBeNull();
  });

  it('the donation page comes from a build variable; without it, no invitation', () => {
    expect(supportOf('https://ko-fi.com/vongomben')).toBe('https://ko-fi.com/vongomben');
    expect(supportOf(' https://ko-fi.com/vongomben ')).toBe('https://ko-fi.com/vongomben');
    for (const url of [undefined, '', 'ko-fi.com/vongomben', 'javascript:alert(1)', 'mailto:a@example.test']) {
      expect(supportOf(url), String(url)).toBeNull();
    }
  });
});
