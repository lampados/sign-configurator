import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { getFont, heightGlyphOf, NO_LETTERS } from '../src/fonts/registry';
import { loadFont, type FontBytesReader } from '../src/fonts/loadFont';
import { scriptRuns } from '../src/fonts/shaper';
import { squaredDistanceTo } from '../src/geometry/distance';
import { buildGraph } from '../src/geometry/graph';
import { measureFontMetrics, rasterize, rasterizeText } from '../src/geometry/rasterize';
import { skeletonize } from '../src/geometry/skeleton';
import { DEFAULT_CUSTOMER, type SignOrderV4 } from '../src/order/schema';
import { generateSign } from '../src/worker/generate';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const FONT_ID = 'kanit';
const CONSONANTS = 'กขฃคฅฆงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ';
// Vowel signs, tone marks and the other signs, then digits and the baht sign.
const SIGNS = 'ฤฦฯะัาำิีึืฺุูเแโใไๅๆ็่้๊๋์ํ๐๑๒๓๔๕๖๗๘๙฿';
const draw = (text: string, heightMm = 200) => rasterize({ text, fontId: FONT_ID, heightMm }, readPublic);
/** Footprint of a drawn glyph, mm. */
const box = (glyph: { bbox: { minX: number; minY: number; maxX: number; maxY: number } | null } | undefined) => glyph!.bbox!;
/** The groups (a consonant with its marks) the page sees, from left to right. */
const groups = async (text: string) => (await draw(text)).glyphs.map((g) => g.char).filter((c) => c !== null);

/** Stroke width on the skeleton pixels (spread between the deciles) and topology of the graph. */
async function strokeSpread(text: string, heightMm: number) {
  const raster = await draw(text, heightMm);
  const skel = skeletonize(raster.data, raster.width, raster.height);
  const d2 = squaredDistanceTo(raster.data, raster.width, raster.height, 0);
  const widths: number[] = [];
  for (let i = 0; i < skel.length; i++) if (skel[i]) widths.push(2 * Math.sqrt(d2[i]!) - 1);
  widths.sort((a, b) => a - b);
  const at = (p: number) => widths[Math.min(widths.length - 1, Math.floor((widths.length - 1) * p))]!;
  const median = at(0.5);
  const graph = buildGraph(raster);
  const degrees = [...graph.nodes].reduce((acc, node) => acc.set(node.degree, (acc.get(node.degree) ?? 0) + 1), new Map<number, number>());
  return {
    spread: Math.max(at(0.9) / median - 1, 1 - at(0.1) / median),
    topology: `${graph.edges.length}/${[...degrees].sort((a, b) => a[0] - b[0]).join(',')}`,
    missing: raster.missing,
  };
}

function order(text: string, heightMm: number, fontId = FONT_ID): SignOrderV4 {
  return {
    schemaVersion: 4,
    generatorVersion: 'test',
    pricingVersion: null,
    source: { kind: 'text', text, fontId },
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

describe('Thai font (SPEC §4ter)', () => {
  it('kanit: Thai, shaped by harfbuzz, height on ก, small file that is preloaded', () => {
    const entry = getFont(FONT_ID)!;
    expect(entry.script).toBe('thai');
    expect(entry.shaper).toBe('harfbuzz');
    expect(heightGlyphOf(entry)).toBe('ก');
    expect(entry.lazy).toBeFalsy();
    expect(entry.stripMode).toBe('centerline');
    expect(entry.sample).toBe('สวัสดี');
  });

  it('the registry measurements match the file; consonants are as tall as ก, within the overshoot', async () => {
    const entry = getFont(FONT_ID)!;
    const font = await loadFont(FONT_ID, readPublic);
    expect(measureFontMetrics(font, 'ก')).toEqual({ capHeight: entry.capHeightMeasured, xHeight: entry.xHeightMeasured });
    for (const ch of 'ขคงจชดตนบพมยรลวสหอ') {
      const top = measureFontMetrics(font, ch).capHeight!;
      expect(Math.abs(top - entry.capHeightMeasured), ch).toBeLessThanOrEqual(10);
    }
    // The three consonants with an ascender rise above the others.
    for (const ch of 'ปฝฟ') expect(measureFontMetrics(font, ch).capHeight!, ch).toBeGreaterThan(entry.capHeightMeasured + 100);
  });

  it('has the 44 consonants, the vowel signs, the tone marks and the Thai digits', async () => {
    const font = await loadFont(FONT_ID, readPublic);
    expect([...CONSONANTS]).toHaveLength(44);
    expect([...CONSONANTS, ...SIGNS].filter((ch) => !font.hasChar(ch)).join('')).toBe('');
  });

  it('a consonant and its marks are one group; the marks are glyphs of their own', async () => {
    expect(await groups('มนุษย์')).toEqual(['ม', 'นุ', 'ษ', 'ย์']);
    expect(await groups('สวัสดี')).toEqual(['ส', 'วั', 'ส', 'ดี']);
    expect((await draw('มนุษย์')).glyphs).toHaveLength(6);
  });

  it('the vowel below hangs under its consonant, the mark above sits over it', async () => {
    const [nu, below] = (await draw('นุ')).glyphs;
    expect(box(below).maxY).toBeLessThan(box(nu).minY);
    expect(box(below).minX).toBeGreaterThan(box(nu).minX);
    expect(box(below).maxX).toBeLessThanOrEqual(box(nu).maxX + 0.1);

    const [yo, above] = (await draw('ย์')).glyphs;
    expect(box(above).minY).toBeGreaterThan(box(yo).maxY);
    expect(box(above).minX).toBeGreaterThan(box(yo).minX);
  });

  it('a tone mark stacks above the vowel sign, and both move aside for an ascender', async () => {
    const plain = (await draw('ที่')).glyphs;
    const tall = (await draw('ปี่')).glyphs;
    for (const [, vowel, tone] of [plain, tall]) expect(box(tone).minY).toBeGreaterThan(box(vowel).maxY);
    // ป rises on the right: the same marks sit further left than on ท.
    expect(box(tall[1]).maxX).toBeLessThan(box(plain[1]).maxX - 20);
    expect(box(tall[2]).maxX).toBeLessThan(box(plain[2]).maxX - 20);
    // No mark is drawn through the ascender.
    expect(box(tall[1]).maxX).toBeLessThan(box(tall[0]).maxX - 20);
  });

  it('without a shaper the font refuses, instead of giving marks in the wrong place', async () => {
    const font = await loadFont(FONT_ID, readPublic);
    expect(() => rasterizeText(font, getFont(FONT_ID)!, { text: 'มนุษย์', heightMm: 200 })).toThrow(/harfbuzz/);
  });

  it('Thai and Latin on the same line: each run with the rules of its script', async () => {
    expect(scriptRuns('Ciao สวัสดี 2026').map((run) => [run.start, run.end, run.script])).toEqual([
      [0, 5, null],
      [5, 16, 'Thai'],
    ]);
    expect(scriptRuns('สวัสดี नमस्ते').map((run) => run.script)).toEqual(['Thai', 'Deva']);
    expect(await groups('Ciao สวัสดี')).toEqual(['C', 'i', 'a', 'o', 'ส', 'วั', 'ส', 'ดี']);
    const mixed = await draw('Ciao สวัสดี', 100);
    const thai = await draw('สวัสดี', 100);
    expect(mixed.missing).toEqual([]);
    expect(mixed.advanceMm).toBeGreaterThan(thai.advanceMm);
  });

  it('Thai digits and the baht sign are not missing characters; a character of another script is', async () => {
    expect((await draw('๑๒๓ ฿')).missing).toEqual([]);
    expect((await draw('สวัสดี 中')).warnings.join(' ')).toMatch(/U\+4E2D.* missing from Kanit/);
  });

  it('stroke width constant within 25 %, in Thai and in Latin', async () => {
    for (const sample of ['มนุษย์', 'สวัสดี', 'ขอบคุณ', 'Ciao']) {
      const { spread, missing } = await strokeSpread(sample, 200);
      expect(missing, `«${sample}»`).toEqual([]);
      expect(spread, `«${sample}»`).toBeLessThan(0.25);
    }
  }, 180_000);

  it('the topology does not change between 200 and 400 mm', async () => {
    const small = await strokeSpread('รัก', 200);
    const large = await strokeSpread('รัก', 400);
    expect(small.topology).toBe(large.topology);
  }, 180_000);

  it('"มนุษย์" at 15 cm goes through the whole pipeline and gives a printable part', async () => {
    const result = await generateSign(order('มนุษย์', 150), readPublic);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
    expect(result.lightPoints.length).toBeGreaterThan(10);
    // Four consonants, the vowel below and the mark above: none is dropped.
    expect(result.bom.assembly.segments).toBeGreaterThanOrEqual(6);
    expect(result.warnings.join(' ')).not.toMatch(/not manifold|missing from/);
  }, 180_000);

  it('Latin and Thai in the same sign, with the same font', async () => {
    const result = await generateSign(order('Ciao รัก', 150), readPublic);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
    expect(result.warnings.join(' ')).not.toMatch(/missing from/);
  }, 180_000);

  it('a font without Thai says so: recognizable error if everything is missing, warning if part is', async () => {
    await expect(generateSign(order('รัก', 150, 'sacramento'), readPublic)).rejects.toThrow(NO_LETTERS);
    const mixed = await generateSign(order('Ciao รัก', 150, 'sacramento'), readPublic);
    expect(mixed.warnings.filter((warning) => /^Character .* missing from Sacramento/.test(warning))).toHaveLength(3);
    expect(mixed.housingMesh.triVerts.length).toBeGreaterThan(0);
  }, 180_000);
});
