import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { FONTS, TRACKING_MAX, TRACKING_MIN, clampTracking, getFont, trackingRange } from '../src/fonts/registry';
import type { FontBytesReader } from '../src/fonts/loadFont';
import { rasterize } from '../src/geometry/rasterize';
import { layoutStroke } from '../src/geometry/strokeLayout';
import { DEFAULT_CUSTOMER, migrateOrder, type SignOrderV4 } from '../src/order/schema';
import { decodeShare, encodeShare } from '../src/order/share';
import { generateSign } from '../src/worker/generate';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

function order(text: string, fontId: string, heightMm: number, tracking?: number): SignOrderV4 {
  return {
    schemaVersion: 4,
    generatorVersion: 'test',
    pricingVersion: null,
    source: { kind: 'text', text, fontId, ...(tracking ? { tracking } : {}) },
    heightMm,
    sizePreset: null,
    color: '#ff2fd6',
    params: {},
    paths: null,
    crossings: [],
    customer: { ...DEFAULT_CUSTOMER },
    plate: null,
  };
}

/** Left edge of every drawn group, mm, from left to right. */
async function lefts(fontId: string, text: string, heightMm: number, tracking?: number): Promise<number[]> {
  const entry = getFont(fontId)!;
  const input = { text, heightMm, ...(tracking !== undefined ? { tracking } : {}) };
  const raster = entry.kind === 'stroke' ? (await layoutStroke(entry, input, readPublic)).raster : await rasterize({ ...input, fontId }, readPublic);
  return raster.glyphs.filter((g) => g.char !== null).map((g) => g.x);
}

const JOINED = ['sacramento', 'neonderthaw', 'hershey-script-simplex', 'ems-allure', 'pecita', 'poppins', 'playpen-arabic'];

describe('Letter spacing (SPEC §4quater)', () => {
  it('fonts with joined letters can only be tightened, the others go both ways', () => {
    expect(FONTS.filter((font) => font.joined).map((font) => font.id).sort()).toEqual([...JOINED].sort());
    expect(trackingRange(getFont('sacramento')!)).toEqual({ min: TRACKING_MIN, max: 0 });
    expect(trackingRange(getFont('comfortaa')!)).toEqual({ min: TRACKING_MIN, max: TRACKING_MAX });
    expect(clampTracking(getFont('sacramento')!, 12)).toBe(0);
    expect(clampTracking(getFont('sacramento')!, -4)).toBe(-4);
    expect(clampTracking(getFont('comfortaa')!, 99)).toBe(TRACKING_MAX);
    expect(clampTracking(getFont('comfortaa')!, -99)).toBe(TRACKING_MIN);
    expect(clampTracking(getFont('comfortaa')!, Number.NaN)).toBe(0);
    expect(clampTracking(getFont('comfortaa')!, undefined)).toBe(0);
  });

  it('every letter moves by the same step: the percent of the height, after each letter before it', async () => {
    // One font per way of laying out: opentype.js, harfbuzz, single stroke.
    for (const [fontId, text, tracking] of [['comfortaa', 'Ciao', 10], ['kanit', 'Ciao', 10], ['hershey-script-simplex', 'Ciao', -5]] as const) {
      const plain = await lefts(fontId, text, 200);
      const spaced = await lefts(fontId, text, 200, tracking);
      expect(spaced, fontId).toHaveLength(plain.length);
      const step = (tracking / 100) * 200;
      spaced.forEach((x, k) => expect(x - plain[k]!, `${fontId} letter ${k}`).toBeCloseTo(k * step, 3));
    }
  });

  it('0 and no value are the spacing of the font; the step grows with the height', async () => {
    expect(await lefts('comfortaa', 'Ciao', 200, 0)).toEqual(await lefts('comfortaa', 'Ciao', 200));
    const small = await lefts('comfortaa', 'ab', 100, 10);
    const large = await lefts('comfortaa', 'ab', 200, 10);
    expect(large[1]! - large[0]!).toBeCloseTo(2 * (small[1]! - small[0]!), 3);
  });

  it('a mark stays on its letter: the space goes between groups, not between glyphs', async () => {
    // Thai: the vowel below and the mark above are glyphs of their own, with the letter they belong to.
    const gap = async (tracking?: number) => {
      const { glyphs } = await rasterize({ text: 'นุ', fontId: 'kanit', heightMm: 200, ...(tracking ? { tracking } : {}) }, readPublic);
      return glyphs[1]!.bbox!.minX - glyphs[0]!.bbox!.minX;
    };
    expect(await gap(20)).toBeCloseTo(await gap(), 3);
    // Right to left: the word is still drawn from the right, with wider gaps.
    const hebrew = await rasterize({ text: 'שלום', fontId: 'varela-round', heightMm: 200, tracking: 10 }, readPublic);
    expect(hebrew.glyphs.map((g) => g.char).filter((c) => c !== null)).toEqual(['ם', 'ו', 'ל', 'ש']);
    const plain = await rasterize({ text: 'שלום', fontId: 'varela-round', heightMm: 200 }, readPublic);
    expect(hebrew.advanceMm - plain.advanceMm).toBeCloseTo(4 * 20, 3);
  });

  it('a joined font ignores a wider spacing, whatever the order says', async () => {
    expect(await lefts('sacramento', 'Ciao', 200, 20)).toEqual(await lefts('sacramento', 'Ciao', 200));
    expect(await lefts('playpen-arabic', 'مرحبا', 200, 20)).toEqual(await lefts('playpen-arabic', 'مرحبا', 200));
    const tighter = await lefts('sacramento', 'Ciao', 200, -5);
    expect(tighter[3]!).toBeLessThan((await lefts('sacramento', 'Ciao', 200))[3]!);
  });

  it('the sign gets wider or narrower by the step for every letter, and stays printable', async () => {
    const width = (outline: [number, number][][]) => {
      const xs = outline.flat().map((p) => p[0]);
      return Math.max(...xs) - Math.min(...xs);
    };
    const plain = await generateSign(order('Ciao', 'comfortaa', 150), readPublic);
    const wide = await generateSign(order('Ciao', 'comfortaa', 150, 10), readPublic);
    const tight = await generateSign(order('Ciao', 'comfortaa', 150, -4), readPublic);
    // Four letters, three gaps between them: the space after the last one draws nothing.
    expect(width(wide.outline) - width(plain.outline)).toBeCloseTo(3 * 15, 0);
    expect(width(plain.outline) - width(tight.outline)).toBeCloseTo(3 * 6, 0);
    for (const result of [wide, tight]) {
      expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
      expect(result.warnings.join(' ')).not.toMatch(/not manifold/);
    }
  }, 180_000);

  it('letters brought too close share a channel, and the usual note says so', async () => {
    const merging = (warnings: string[]) => warnings.some((w) => w.startsWith('Outlines merging'));
    expect(merging((await generateSign(order('ll', 'comfortaa', 80), readPublic)).warnings)).toBe(false);
    expect(merging((await generateSign(order('ll', 'comfortaa', 80, -10), readPublic)).warnings)).toBe(true);
  }, 180_000);

  it('and the other way: Wire One sets its letters close, a wider spacing gives each its own channel', async () => {
    const merging = (warnings: string[]) => warnings.some((w) => w.startsWith('Outlines merging'));
    expect(merging((await generateSign(order('ll', 'wire-one', 100), readPublic)).warnings)).toBe(true);
    expect(merging((await generateSign(order('ll', 'wire-one', 100, 10), readPublic)).warnings)).toBe(false);
  }, 180_000);

  it('the spacing travels with the design: link, file, and older orders without it', () => {
    const spaced = order('Ciao', 'comfortaa', 120, 12);
    const back = decodeShare(encodeShare(spaced).hash!);
    expect(back.order?.source).toEqual({ kind: 'text', text: 'Ciao', fontId: 'comfortaa', tracking: 12 });
    // No spacing: the field is not written, and an order that never had it reads as before.
    const plain = decodeShare(encodeShare(order('Ciao', 'comfortaa', 120)).hash!);
    expect(plain.order?.source).toEqual({ kind: 'text', text: 'Ciao', fontId: 'comfortaa' });
    expect(migrateOrder(spaced).source).toEqual(spaced.source);
    // Out of range in a link: clamped, with a warning, never an exception.
    const wild = decodeShare(encodeShare(order('Ciao', 'comfortaa', 120, 500)).hash!);
    expect(wild.order?.source).toMatchObject({ tracking: TRACKING_MAX });
    expect(wild.warnings.join(' ')).toMatch(/Letter spacing out of range/);
  });
});
