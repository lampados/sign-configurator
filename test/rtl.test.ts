import { readFile } from 'node:fs/promises';
import bidiFactory from 'bidi-js';
import { describe, expect, it } from 'vitest';
import { fontWithAll, missingLetters } from '../src/fonts/coverage';
import { getFont, heightGlyphOf, NO_LETTERS } from '../src/fonts/registry';
import { loadFont, type FontBytesReader } from '../src/fonts/loadFont';
import { loadShaper, scriptRuns, visualRuns } from '../src/fonts/shaper';
import { squaredDistanceTo } from '../src/geometry/distance';
import { measureFontMetrics, rasterize, rasterizeText, type Raster } from '../src/geometry/rasterize';
import { skeletonize } from '../src/geometry/skeleton';
import { DEFAULT_CUSTOMER, type SignOrderV4 } from '../src/order/schema';
import { generateSign } from '../src/worker/generate';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const ARABIC = 'playpen-arabic';
const HEBREW = ['varela-round', 'playpen-hebrew'] as const;
const ARABIC_LETTERS = 'ابتثجحخدذرزسشصضطظعغفقكلمنهويءآأؤإئةى';
const ARABIC_SIGNS = 'ًٌٍَُِّْ٠١٢٣٤٥٦٧٨٩،؛؟';
const HEBREW_LETTERS = 'אבגדהוזחטיכלמנסעפצקרשתךםןףץ';

const bidi = bidiFactory();
const runsOf = (text: string) => visualRuns(text, bidi.getEmbeddingLevels(text).levels).map((run) => [text.slice(run.start, run.end), run.script, run.rtl]);
const draw = (fontId: string, text: string, heightMm = 150) => rasterize({ text, fontId, heightMm }, readPublic);
/** The groups the page sees, from left to right as they are drawn. */
const groups = async (fontId: string, text: string) => (await draw(fontId, text)).glyphs.map((g) => g.char).filter((c) => c !== null);

function order(text: string, fontId: string, heightMm: number): SignOrderV4 {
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

/** Footprint in mm of every connected component of the bitmap: a letter, a group of joined letters, a dot. */
function components(raster: Raster): { x0: number; x1: number; y0: number; y1: number }[] {
  const { data, width: w, height: h } = raster;
  const { mmPerPx, originX, originY } = raster.pxToMm;
  const seen = new Uint8Array(w * h);
  const out: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!data[s] || seen[s]) continue;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx;
          const Y = y + dy;
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const j = Y * w + X;
          if (data[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    out.push({ x0: originX + minX * mmPerPx, x1: originX + (maxX + 1) * mmPerPx, y0: originY - (maxY + 1) * mmPerPx, y1: originY - minY * mmPerPx });
  }
  return out;
}

/** Pieces of the drawing (letters, dots, marks) that end up without a single LED. */
async function unlit(fontId: string, text: string, heightMm = 150): Promise<number> {
  const parts = components(await draw(fontId, text, heightMm));
  const { lightPoints } = await generateSign(order(text, fontId, heightMm), readPublic);
  return parts.filter((c) => !lightPoints.some((led) => led.pos[0] >= c.x0 - 1 && led.pos[0] <= c.x1 + 1 && led.pos[1] >= c.y0 - 1 && led.pos[1] <= c.y1 + 1)).length;
}

/** Stroke width on the skeleton pixels: spread between the deciles. */
async function strokeSpread(fontId: string, text: string): Promise<number> {
  const raster = await draw(fontId, text, 200);
  const skel = skeletonize(raster.data, raster.width, raster.height);
  const d2 = squaredDistanceTo(raster.data, raster.width, raster.height, 0);
  const widths: number[] = [];
  for (let i = 0; i < skel.length; i++) if (skel[i]) widths.push(2 * Math.sqrt(d2[i]!) - 1);
  widths.sort((a, b) => a - b);
  const at = (p: number) => widths[Math.min(widths.length - 1, Math.floor((widths.length - 1) * p))]!;
  return Math.max(at(0.9) / at(0.5) - 1, 1 - at(0.1) / at(0.5));
}

describe('Right to left: the order of the runs (SPEC §4ter)', () => {
  it('a script run is one run; Latin and the other scripts stay as they were', () => {
    expect(scriptRuns('مرحبا').map((run) => run.script)).toEqual(['Arab']);
    expect(scriptRuns('שלום').map((run) => run.script)).toEqual(['Hebr']);
    expect(runsOf('Ciao')).toEqual([['Ciao', null, false]]);
    expect(runsOf('Ciao สวัสดี')).toEqual([['Ciao ', null, false], ['สวัสดี', 'Thai', false]]);
  });

  it('a number inside a right-to-left line reads left to right, and is drawn on the left', () => {
    expect(runsOf('שלום 2026')).toEqual([['2026', 'Hebr', false], ['שלום ', 'Hebr', true]]);
    expect(runsOf('مرحبا 2026')).toEqual([['2026', 'Arab', false], ['مرحبا ', 'Arab', true]]);
  });

  it('the first letter with a direction sets that of the line', () => {
    // Latin first: the line goes left to right and the Hebrew word keeps its own direction.
    expect(runsOf('Ciao שלום')).toEqual([['Ciao ', null, false], ['שלום', 'Hebr', true]]);
    // Hebrew first: the line goes right to left, so the Latin word is drawn on the left.
    expect(runsOf('שלום Ciao')).toEqual([['Ciao', null, false], ['שלום ', 'Hebr', true]]);
    // A Latin word between two Arabic ones: the second Arabic word is drawn first, on the left.
    expect(runsOf('مرحبا Ciao شكرا').map((run) => [run[0], run[2]])).toEqual([['شكرا', true], [' ', true], ['Ciao', false], ['مرحبا ', true]]);
  });
});

describe('Arabic font (SPEC §4ter)', () => {
  it('playpen-arabic: Arabic, shaped by harfbuzz, height on alef, alternates off', () => {
    const entry = getFont(ARABIC)!;
    expect(entry.script).toBe('arabic');
    expect(entry.shaper).toBe('harfbuzz');
    expect(entry.features).toEqual(['-calt']);
    expect(heightGlyphOf(entry)).toBe('ا');
    expect(entry.lazy).toBeFalsy();
    expect(entry.sample).toBe('مرحبا');
  });

  it('the registry measurements match the file; it has the alphabet, the vowel marks and the digits', async () => {
    const entry = getFont(ARABIC)!;
    const font = await loadFont(ARABIC, readPublic);
    expect(measureFontMetrics(font, 'ا')).toEqual({ capHeight: entry.capHeightMeasured, xHeight: entry.xHeightMeasured });
    expect(await missingLetters(ARABIC, ARABIC_LETTERS + ARABIC_SIGNS, readPublic)).toEqual([]);
  });

  it('the word is drawn from right to left', async () => {
    expect(await groups(ARABIC, 'مرحبا')).toEqual(['ا', 'ب', 'ح', 'ر', 'م']);
    const { glyphs } = await draw(ARABIC, 'مرحبا');
    expect(glyphs.find((g) => g.char === 'م')!.x).toBeGreaterThan(glyphs.find((g) => g.char === 'ا')!.x);
  });

  it('a letter changes shape with its place in the word, and joined letters are one piece', async () => {
    const shape = (await loadShaper(ARABIC, readPublic))!;
    // Final, medial, medial, medial, initial: the three in the middle are the same drawing.
    const beh = shape('ببببب').map((g) => g.glyphIndex);
    expect(new Set(beh).size).toBe(3);
    expect(beh[1]).toBe(beh[2]);
    expect(beh[2]).toBe(beh[3]);
    // ب joins on both sides: five letters, one stroke and five dots.
    expect(components(await draw(ARABIC, 'ببببب'))).toHaveLength(6);
    // ر does not join the letter after it: "مر" and "حبا" are two strokes, plus the dot of ب.
    expect(components(await draw(ARABIC, 'مرحبا'))).toHaveLength(3);
    // Lam and alef fuse into one glyph.
    expect(shape('لا')).toHaveLength(1);
    expect(await groups(ARABIC, 'لا')).toEqual(['لا']);
  });

  it('the same letter is always the same drawing: the alternates of the font are off', async () => {
    const shape = (await loadShaper(ARABIC, readPublic))!;
    expect(new Set(shape('ااا').map((g) => g.glyphIndex)).size).toBe(1);
    expect(new Set(shape('aaaa').map((g) => g.glyphIndex)).size).toBe(1);
  });

  it('without a shaper the font refuses, instead of giving unjoined letters in the wrong order', async () => {
    const font = await loadFont(ARABIC, readPublic);
    expect(() => rasterizeText(font, getFont(ARABIC)!, { text: 'مرحبا', heightMm: 200 })).toThrow(/harfbuzz/);
  });

  it('Arabic with a number and with Latin: nothing missing, each part in its place', async () => {
    expect(await groups(ARABIC, 'مرحبا 2026')).toEqual(['2', '0', '2', '6', 'ا', 'ب', 'ح', 'ر', 'م']);
    expect(await groups(ARABIC, 'Ciao مرحبا')).toEqual(['C', 'i', 'a', 'o', 'ا', 'ب', 'ح', 'ر', 'م']);
    expect((await draw(ARABIC, 'مرحبا ١٢٣ (Ciao)؟')).missing).toEqual([]);
    expect((await draw(ARABIC, 'مَرْحَبًا')).missing).toEqual([]);
    expect((await draw(ARABIC, 'مرحبا 中')).warnings.join(' ')).toMatch(/U\+4E2D.* missing from Playpen Sans Arabic/);
  });

  it('no dot is left without light: every letter with dots, alone and in words', async () => {
    // A dot tells ب from ت from ث, ج from ح from خ: one that stays dark changes the word.
    for (const text of ['بتثجخذزشضظغفقني', 'ةأإؤئآ', 'حبيبتي', 'شكرا', 'قهوة', 'السلام عليكم']) {
      expect(await unlit(ARABIC, text), `«${text}»`).toBe(0);
    }
  }, 240_000);

  it('vowel marks are drawn and lit like the other marks', async () => {
    expect(await unlit(ARABIC, 'مَرْحَبًا')).toBe(0);
    expect(await unlit('varela-round', 'שָׁלוֹם')).toBe(0);
  }, 180_000);

  it('stroke width constant within 25 %', async () => {
    for (const sample of ['مرحبا', 'حبيبتي', 'قهوة']) expect(await strokeSpread(ARABIC, sample), `«${sample}»`).toBeLessThan(0.25);
  }, 180_000);

  it('"مرحبا" at 15 cm goes through the whole pipeline and gives a printable part', async () => {
    const result = await generateSign(order('مرحبا', ARABIC, 150), readPublic);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
    expect(result.lightPoints.length).toBeGreaterThan(10);
    expect(result.bom.assembly.segments).toBeGreaterThanOrEqual(3);
    expect(result.warnings.join(' ')).not.toMatch(/not manifold|missing from/);
  }, 180_000);

  it('a font without Arabic says so, and the font to suggest is this one', async () => {
    await expect(generateSign(order('مرحبا', 'sacramento', 150), readPublic)).rejects.toThrow(NO_LETTERS);
    expect((await fontWithAll('مرحبا', 'sacramento', readPublic))?.id).toBe(ARABIC);
  }, 180_000);
});

describe('Hebrew fonts (SPEC §4ter)', () => {
  it('two fonts: square letters (Varela Round) and handwriting (Playpen Sans Hebrew)', () => {
    for (const id of HEBREW) {
      const entry = getFont(id)!;
      expect(entry.script, id).toBe('hebrew');
      expect(entry.shaper, id).toBe('harfbuzz');
      expect(heightGlyphOf(entry), id).toBe('ה');
      expect(entry.lazy, id).toBeFalsy();
      expect(entry.sample, id).toBe('שלום');
    }
    expect(getFont('varela-round')!.features).toBeUndefined();
    expect(getFont('playpen-hebrew')!.features).toEqual(['-calt']);
  });

  it('the registry measurements match the files; both have the alphabet with its final forms', async () => {
    for (const id of HEBREW) {
      const entry = getFont(id)!;
      const font = await loadFont(id, readPublic);
      expect(measureFontMetrics(font, 'ה'), id).toEqual({ capHeight: entry.capHeightMeasured, xHeight: entry.xHeightMeasured });
      expect(await missingLetters(id, HEBREW_LETTERS + '־׳״', readPublic), id).toEqual([]);
      // ל rises above the others: the footprint is taller than the height asked for.
      expect(measureFontMetrics(font, 'ל').capHeight!, id).toBeGreaterThan(entry.capHeightMeasured * 1.2);
    }
  });

  it('the word is drawn from right to left: the final mem is on the left', async () => {
    for (const id of HEBREW) {
      expect(await groups(id, 'שלום'), id).toEqual(['ם', 'ו', 'ל', 'ש']);
      // Hebrew letters do not join: four letters, four pieces. In Varela Round the middle arm of ש is
      // detached from the letter, which makes five.
      expect(components(await draw(id, 'שלום')), id).toHaveLength(id === 'varela-round' ? 5 : 4);
    }
  });

  it('Hebrew with a number and with Latin: nothing missing, each part in its place', async () => {
    for (const id of HEBREW) {
      expect(await groups(id, 'שלום 2026'), id).toEqual(['2', '0', '2', '6', 'ם', 'ו', 'ל', 'ש']);
      expect(await groups(id, 'Ciao שלום'), id).toEqual(['C', 'i', 'a', 'o', 'ם', 'ו', 'ל', 'ש']);
      expect((await draw(id, '(שלום) שָׁלוֹם')).missing, id).toEqual([]);
    }
  });

  it('no letter is left without light, the small yod included', async () => {
    for (const id of HEBREW) {
      for (const text of ['אבגדהוזחטיכלמנ', 'סעפצקרשתךםןףץ', 'יום', 'אהבה']) expect(await unlit(id, text), `${id} «${text}»`).toBe(0);
    }
  }, 240_000);

  it('stroke width constant within 25 %', async () => {
    for (const id of HEBREW) expect(await strokeSpread(id, 'שלום'), id).toBeLessThan(0.25);
  }, 180_000);

  it('"שלום" at 15 cm goes through the whole pipeline and gives a printable part, in both fonts', async () => {
    for (const id of HEBREW) {
      const result = await generateSign(order('שלום', id, 150), readPublic);
      expect(result.housingMesh.triVerts.length, id).toBeGreaterThan(0);
      expect(result.lightPoints.length, id).toBeGreaterThan(10);
      expect(result.bom.assembly.segments, id).toBeGreaterThanOrEqual(4);
      expect(result.warnings.join(' '), id).not.toMatch(/not manifold|missing from/);
    }
  }, 180_000);

  it('a font without Hebrew says so, and the font to suggest is the first of the two', async () => {
    await expect(generateSign(order('שלום', 'sacramento', 150), readPublic)).rejects.toThrow(NO_LETTERS);
    expect((await fontWithAll('שלום', 'sacramento', readPublic))?.id).toBe('varela-round');
    expect((await fontWithAll('שלום', 'varela-round', readPublic))?.id).toBe('playpen-hebrew');
  }, 180_000);
});
