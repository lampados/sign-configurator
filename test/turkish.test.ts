import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { fontWithAll, missingLetters, plainText } from '../src/fonts/coverage';
import { FONTS } from '../src/fonts/registry';
import type { FontBytesReader } from '../src/fonts/loadFont';
import { DEFAULT_CUSTOMER, type SignOrderV4 } from '../src/order/schema';
import { generateSign } from '../src/worker/generate';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

// The letters Turkish adds to the basic Latin alphabet.
const TURKISH = 'çÇğĞıİöÖşŞüÜ';
/** Latin fonts with the whole Turkish alphabet. */
const WITH_TURKISH = ['sacramento', 'neonderthaw', 'hershey-script-simplex', 'ems-allure', 'beon', 'pecita', 'primer-print', 'comfortaa', 'poppins', 'kanit', 'playpen-arabic', 'varela-round', 'playpen-hebrew'];
/** Fonts whose file stops before ğ, ş and İ. */
const WITHOUT = ['compagnon-italic', 'wire-one'];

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

const ledsPerPiece = async (text: string, fontId: string) =>
  (await generateSign(order(text, fontId, 150), readPublic)).bom.segments.map((segment) => segment.ledCount);

describe('Turkish letters (SPEC §4ter)', () => {
  it('every font is on one of the two lists, except those downloaded only when chosen', () => {
    expect([...WITH_TURKISH, ...WITHOUT].sort()).toEqual(FONTS.filter((font) => !font.lazy).map((font) => font.id).sort());
  });

  it('thirteen fonts have the whole alphabet; two lack ğ, ş and İ and say which', async () => {
    for (const id of WITH_TURKISH) expect(await missingLetters(id, TURKISH, readPublic), id).toEqual([]);
    for (const id of WITHOUT) expect(await missingLetters(id, TURKISH, readPublic), id).toEqual(['ğ', 'Ğ', 'İ', 'ş', 'Ş']);
    expect(await missingLetters('wire-one', 'ağaç', readPublic)).toEqual(['ğ']);
  });

  it('spaces are never missing, and a plain text needs no check', async () => {
    expect(await missingLetters('wire-one', 'a ğ  ğ', readPublic)).toEqual(['ğ']);
    expect(plainText('Ciao 2026!')).toBe(true);
    expect(plainText('ağaç')).toBe(false);
  });

  it('the font to suggest is the first card that has every letter', async () => {
    expect((await fontWithAll('ağaç', 'wire-one', readPublic))?.id).toBe('sacramento');
    expect((await fontWithAll('ağaç', 'sacramento', readPublic))?.id).toBe('neonderthaw');
    expect((await fontWithAll('Привет', 'sacramento', readPublic))?.id).toBe('comfortaa');
    expect((await fontWithAll('नमस्ते', 'sacramento', readPublic))?.id).toBe('poppins');
    expect((await fontWithAll('สวัสดี', 'sacramento', readPublic))?.id).toBe('kanit');
    // Chinese and Japanese files are not downloaded to answer: the script of the text points to them.
    expect((await fontWithAll('中文', 'sacramento', readPublic))?.id).toBe('noto-sans-sc');
    expect((await fontWithAll('ひらがな', 'sacramento', readPublic))?.id).toBe('mplus-rounded');
    expect(await fontWithAll('Ciao नमस्ते สวัสดี', 'sacramento', readPublic)).toBeNull();
  });

  it('"ağaç" in Sacramento: nothing is left out, the breve and the cedilla are lit', async () => {
    const result = await generateSign(order('ağaç', 'sacramento', 150), readPublic);
    expect(result.warnings.join(' ')).not.toMatch(/missing from|not manifold/);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
    // The breve is a piece of its own, with its LEDs; so is the cedilla.
    const g = await ledsPerPiece('g', 'sacramento');
    const gBreve = await ledsPerPiece('ğ', 'sacramento');
    expect(gBreve).toHaveLength(g.length + 1);
    expect(gBreve.reduce((a, b) => a + b, 0)).toBeGreaterThan(g.reduce((a, b) => a + b, 0));
    const c = await ledsPerPiece('c', 'sacramento');
    const cedilla = await ledsPerPiece('ç', 'sacramento');
    expect(cedilla.reduce((a, b) => a + b, 0)).toBeGreaterThan(c.reduce((a, b) => a + b, 0));
  }, 180_000);

  it('dotless ı and dotted i are two different letters: the dot is a piece of its own, with its LED', async () => {
    // Comfortaa, Beon and Poppins draw the dot as a full disc, Sacramento as a small ring: both are lit.
    for (const id of ['sacramento', 'comfortaa', 'beon', 'poppins']) {
      const dotless = await ledsPerPiece('ı', id);
      const dotted = await ledsPerPiece('i', id);
      expect(dotted, id).toHaveLength(dotless.length + 1);
      expect(Math.min(...dotted), id).toBeGreaterThanOrEqual(1);
    }
  }, 180_000);

  it('"ışık" and "ağaç" give a printable sign in the fonts that have the letters', async () => {
    for (const id of ['neonderthaw', 'beon', 'comfortaa']) {
      for (const word of ['ışık', 'ağaç']) {
        const result = await generateSign(order(word, id, 150), readPublic);
        expect(result.warnings.join(' '), `${id} «${word}»`).not.toMatch(/missing from|not manifold/);
        expect(result.lightPoints.length, `${id} «${word}»`).toBeGreaterThan(10);
      }
    }
  }, 180_000);

  it('Wire One leaves the ğ out and says so; the rest of the word is built', async () => {
    const result = await generateSign(order('ağaç', 'wire-one', 150), readPublic);
    expect(result.warnings.filter((warning) => /^Character "ğ" \(U\+011F\) missing from Wire One/.test(warning))).toHaveLength(1);
    expect(result.housingMesh.triVerts.length).toBeGreaterThan(0);
  }, 180_000);
});
