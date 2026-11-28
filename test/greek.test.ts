import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { beyondLatin, fontWithAll, missingLetters } from '../src/fonts/coverage';
import { FONTS, getFont, NO_LETTERS } from '../src/fonts/registry';
import { loadFont, type FontBytesReader } from '../src/fonts/loadFont';
import { squaredDistanceTo } from '../src/geometry/distance';
import { buildGraph } from '../src/geometry/graph';
import { measureFontMetrics, rasterize } from '../src/geometry/rasterize';
import { skeletonize } from '../src/geometry/skeleton';
import { DEFAULT_CUSTOMER, type SignOrderV4 } from '../src/order/schema';
import { generateSign } from '../src/worker/generate';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const FONT_ID = 'comfortaa';
const CAPITALS = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ';
const SMALL = 'αβγδεζηθικλμνξοπρσςτυφχψω';
// Monotonic Greek: the accent (tonos), the diaeresis and the two together.
const ACCENTED = 'άέήίόύώϊϋΐΰΆΈΉΊΌΎΏ';

/** Stroke width on the skeleton pixels (spread between the deciles) and topology of the graph. */
async function strokeSpread(text: string, heightMm: number) {
  const raster = await rasterize({ text, fontId: FONT_ID, heightMm }, readPublic);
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

const ledsPerPiece = async (text: string) => (await generateSign(order(text, 200), readPublic)).bom.segments.map((segment) => segment.ledCount);

describe('Greek, in the Cyrillic font (SPEC §4ter)', () => {
  it('comfortaa has the whole monotonic alphabet, accents and final sigma included', async () => {
    expect([...CAPITALS]).toHaveLength(24);
    expect(await missingLetters(FONT_ID, CAPITALS + SMALL + ACCENTED, readPublic)).toEqual([]);
  });

  it('Greek capitals are as tall as the "H": the requested height holds for them too', async () => {
    const entry = getFont(FONT_ID)!;
    const font = await loadFont(FONT_ID, readPublic);
    expect(measureFontMetrics(font, 'Π').capHeight).toBe(entry.capHeightMeasured);
    // Round and pointed letters overshoot a little, as "O" and "A" do.
    for (const ch of 'ΑΔΩ') expect(Math.abs(measureFontMetrics(font, ch).capHeight! - entry.capHeightMeasured), ch).toBeLessThanOrEqual(12);
  });

  it('it is the font the page suggests for a Greek text; the Latin fonts do not have it', async () => {
    expect(beyondLatin('Γειά σου')).toBe(true);
    expect((await fontWithAll('Γειά σου', 'sacramento', readPublic))?.id).toBe(FONT_ID);
    const without = FONTS.filter((font) => !font.script && font.id !== 'pecita');
    for (const font of without) expect((await missingLetters(font.id, 'Γειά', readPublic)).length, font.id).toBeGreaterThan(0);
    await expect(generateSign(order('Γειά', 200, 'sacramento'), readPublic)).rejects.toThrow(NO_LETTERS);
  }, 180_000);

  it('stroke width constant within 25 %, and the topology does not change between 200 and 400 mm', async () => {
    for (const sample of ['Γειά σου', 'Ελλάδα', 'αγάπη']) {
      const small = await strokeSpread(sample, 200);
      const large = await strokeSpread(sample, 400);
      expect(small.missing, `«${sample}»`).toEqual([]);
      expect(small.spread, `«${sample}»`).toBeLessThan(0.25);
      expect(small.topology, `«${sample}»`).toBe(large.topology);
    }
  }, 240_000);

  it('the accent is a piece of its own, with its LEDs: ά is not α', async () => {
    const plain = await ledsPerPiece('α');
    const accented = await ledsPerPiece('ά');
    expect(accented).toHaveLength(plain.length + 1);
    expect(Math.min(...accented)).toBeGreaterThanOrEqual(1);
    // Diaeresis with accent: three more pieces.
    expect(await ledsPerPiece('ΐ')).toHaveLength((await ledsPerPiece('ι')).length + 3);
  }, 180_000);

  it('"Γειά σου" at 30 cm goes through the whole pipeline and gives a printable part', async () => {
    const result = await generateSign(order('Γειά σου', 300), readPublic);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
    expect(result.lightPoints.length).toBeGreaterThan(10);
    expect(result.bom.assembly.segments).toBeGreaterThanOrEqual(8);
    expect(result.warnings.join(' ')).not.toMatch(/not manifold|missing from/);
  }, 180_000);

  it('Latin and Greek in the same sign, with the same font', async () => {
    const result = await generateSign(order('Ciao Γειά', 200), readPublic);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
    expect(result.warnings.join(' ')).not.toMatch(/missing from/);
  }, 180_000);
});
