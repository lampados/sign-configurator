import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { ASSEMBLY_FULL_CUTS, ASSEMBLY_MIN_PER_CUT, ASSEMBLY_MIN_PER_EXTRA_CUT, assemblyMinutes } from '../src/config';
import type { FontBytesReader } from '../src/fonts/loadFont';
import { DEFAULT_CUSTOMER, type SignOrderV4 } from '../src/order/schema';
import { generateSign } from '../src/worker/generate';

const readPublic: FontBytesReader = async (file) => {
  const b = await readFile(`public/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

function order(params: SignOrderV4['params'], fontId = 'sacramento', text = 'Ciao'): SignOrderV4 {
  return {
    schemaVersion: 4,
    generatorVersion: 'test',
    pricingVersion: null,
    source: { kind: 'text', text, fontId },
    heightMm: 120,
    sizePreset: 'M',
    color: '#ff2fd6',
    params,
    paths: null,
    crossings: [],
    customer: { ...DEFAULT_CUSTOMER },
    plate: null,
  };
}

describe('strip pieces and assembly time', () => {
  it('the first 5 pieces count 10 minutes each, the following ones 4', () => {
    expect([ASSEMBLY_MIN_PER_CUT, ASSEMBLY_FULL_CUTS, ASSEMBLY_MIN_PER_EXTRA_CUT]).toEqual([10, 5, 4]);
    expect(assemblyMinutes(0)).toBe(0);
    expect(assemblyMinutes(1)).toBe(10);
    expect(assemblyMinutes(5)).toBe(50);
    expect(assemblyMinutes(6)).toBe(54);
    expect(assemblyMinutes(41)).toBe(194);
    expect(assemblyMinutes(-3)).toBe(0);
  });

  it('on a cursive the strip is cut only where a piece ends: pieces and jumpers count the tiered minutes', async () => {
    const result = await generateSign(order({ STRIP_ID: 'ws2812b-60' }), readPublic);
    const { stripPieces, jumpers, assemblyMin, totalLeds } = result.bom.assembly;
    expect(stripPieces).toBeGreaterThan(0);
    // A handful of pieces, not one per curl.
    expect(stripPieces).toBeLessThan(12);
    expect(stripPieces).toBeLessThan(totalLeds / 2);
    expect(assemblyMin).toBe(assemblyMinutes(stripPieces + jumpers));
    expect(jumpers).toBeGreaterThan(0);
  }, 120_000);

  it('a denser strip is not cut more: the pieces are those of the strokes', async () => {
    const coarse = await generateSign(order({ STRIP_ID: 'ws2812b-60' }), readPublic);
    const fine = await generateSign(order({ STRIP_ID: 'ws2812b-144' }), readPublic);
    expect(Math.abs(fine.bom.assembly.stripPieces - coarse.bom.assembly.stripPieces)).toBeLessThanOrEqual(2);
    expect(fine.bom.assembly.stripPieces).toBeLessThan(12);
  }, 240_000);
});
