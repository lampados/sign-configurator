import { describe, expect, it } from 'vitest';
import {
  SCALE_ART,
  SCALE_GAP_MM,
  SCALE_REFERENCES,
  nextScaleReference,
  parseScaleReference,
  scaleReferenceRect,
} from '../src/viewer/scaleArt';
import { WALL_STYLES, nextWallStyle, parseWallStyle, wallIsLight, wallStyleIndex } from '../src/viewer/wallStyles';

describe('preview walls', () => {
  it('starts from the plain wall and comes back to it after a full round', () => {
    expect(WALL_STYLES[0]).toBe('plain');
    expect(wallStyleIndex('plain')).toBe(0);
    let style = WALL_STYLES[0]!;
    const seen = [];
    for (let i = 0; i < WALL_STYLES.length; i++) {
      seen.push(style);
      style = nextWallStyle(style);
    }
    expect(seen).toEqual([...WALL_STYLES]);
    expect(style).toBe('plain');
  });

  it('reads a stored wall and falls back to plain on anything else', () => {
    expect(parseWallStyle('brick')).toBe('brick');
    expect(parseWallStyle('marble')).toBe('plain');
    expect(parseWallStyle(null)).toBe('plain');
  });

  it('asks for dark texts only on white plaster in daylight', () => {
    for (const style of WALL_STYLES) {
      expect(wallIsLight(style, true)).toBe(false);
      expect(wallIsLight(style, false)).toBe(style === 'plaster');
    }
  });
});

describe('scale reference', () => {
  it('cycles none, banana, hand and back to none', () => {
    expect(SCALE_REFERENCES).toEqual(['none', 'banana', 'hand']);
    expect(nextScaleReference('none')).toBe('banana');
    expect(nextScaleReference('banana')).toBe('hand');
    expect(nextScaleReference('hand')).toBe('none');
    expect(parseScaleReference('hand')).toBe('hand');
    expect(parseScaleReference('person')).toBe('none');
  });

  it('draws every object in millimetres, at the size of the real thing', () => {
    for (const art of Object.values(SCALE_ART)) {
      expect(art.svg).toContain(`viewBox="0 0 ${art.widthMm} ${art.heightMm}"`);
      // A banana and a hand are both about 19 cm long: the drawing adds only the outline.
      expect(art.widthMm).toBeGreaterThanOrEqual(185);
      expect(art.widthMm).toBeLessThanOrEqual(210);
    }
  });

  it('hangs under the sign, flush right, without touching it', () => {
    const sign = { minX: -145, maxX: 145, minY: -60, maxY: 67 };
    const rect = scaleReferenceRect(sign, SCALE_ART.banana);
    expect(rect.maxX).toBe(sign.maxX);
    expect(rect.maxY).toBe(sign.minY - SCALE_GAP_MM);
    expect(rect.maxX - rect.minX).toBe(SCALE_ART.banana.widthMm);
    expect(rect.maxY - rect.minY).toBe(SCALE_ART.banana.heightMm);
  });
});
