// Everyday objects drawn at their real size, to hang next to the sign as a scale reference
// (SPEC §12.2, "Scale reference"). Each drawing is an SVG whose viewBox is in millimetres: the scene
// rasterises it and puts it on the wall at exactly `widthMm` × `heightMm`.

export type ScaleReference = 'none' | 'banana' | 'hand';

/** Tap order of the Scale button. */
export const SCALE_REFERENCES: readonly ScaleReference[] = ['none', 'banana', 'hand'];

export function nextScaleReference(current: ScaleReference): ScaleReference {
  const index = SCALE_REFERENCES.indexOf(current);
  return SCALE_REFERENCES[(index + 1) % SCALE_REFERENCES.length]!;
}

export function parseScaleReference(value: string | null | undefined): ScaleReference {
  return SCALE_REFERENCES.includes(value as ScaleReference) ? (value as ScaleReference) : 'none';
}

export interface ScaleArt {
  /** Size on the wall, mm. The same numbers as the viewBox of `svg`. */
  widthMm: number;
  heightMm: number;
  svg: string;
}

const INK = '#2a2622';

/** A banana lying on its back: about 19 cm from tip to stem. */
const BANANA: ScaleArt = {
  widthMm: 200,
  heightMm: 84,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 84" width="200" height="84">
  <path d="M9 21 C5 18 7 11 13 12 C17 13 19 17 22 22 C40 49 71 57 106 53 C141 49 167 34 182 14 L180 6 C179 3 186 1 188 4 L193 17 C177 49 146 72 106 78 C65 83 27 66 10 30 C8 27 8 24 9 21 Z" fill="#ffd23f" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M22 37 C41 61 73 70 107 66 C140 62 166 47 184 25" fill="none" stroke="#e0a81c" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M9 21 C5 18 7 11 13 12 C16 13 18 16 20 19 C16 19 12 20 9 21 Z" fill="#5a4326"/>
  <path d="M182 14 L180 6 C179 3 186 1 188 4 L191 12 C188 12 185 13 182 14 Z" fill="#8a6a2c"/>
</svg>`,
};

// The hand is drawn upright and laid on its side: fingers to the left, wrist to the right, as if
// someone reached in from the edge of the picture. About 19 cm from wrist to fingertip, 84 mm at the knuckles.
const HAND_SHAPES = `
    <rect x="38" y="150" width="56" height="52" rx="14"/>
    <rect x="22" y="92" width="84" height="92" rx="26"/>
    <rect x="25" y="26" width="19" height="96" rx="9.5" transform="rotate(-5 34.5 122)"/>
    <rect x="46" y="6" width="20" height="112" rx="10"/>
    <rect x="67" y="18" width="19" height="102" rx="9.5" transform="rotate(4 76.5 120)"/>
    <rect x="86" y="50" width="17" height="78" rx="8.5" transform="rotate(10 94.5 128)"/>
    <rect x="6" y="98" width="23" height="64" rx="11.5" transform="rotate(-34 17.5 158)"/>`;

const HAND: ScaleArt = {
  widthMm: 206,
  heightMm: 146,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 206 146" width="206" height="146">
  <g transform="translate(0 146) rotate(-90) translate(25 0)">
    <g fill="${INK}" stroke="${INK}" stroke-width="4.8" stroke-linejoin="round">${HAND_SHAPES}
    </g>
    <g fill="#d8cfc1">${HAND_SHAPES}
    </g>
    <path d="M40 132 C52 124 74 122 92 128 M52 160 C60 150 70 146 84 146" fill="none" stroke="#b3a898" stroke-width="1.6" stroke-linecap="round"/>
  </g>
</svg>`,
};

export const SCALE_ART: Record<Exclude<ScaleReference, 'none'>, ScaleArt> = { banana: BANANA, hand: HAND };

/** Air between the sign and the reference, mm. */
export const SCALE_GAP_MM = 18;

/**
 * Where the reference hangs: under the sign, flush with its right edge. Signs are wide and the preview
 * has height to spare, so below costs the least room. Coordinates as in the scene: y grows upwards.
 */
export function scaleReferenceRect(
  sign: { minX: number; maxX: number; minY: number; maxY: number },
  art: ScaleArt,
): { minX: number; maxX: number; minY: number; maxY: number } {
  const maxX = sign.maxX;
  const maxY = sign.minY - SCALE_GAP_MM;
  return { minX: maxX - art.widthMm, maxX, minY: maxY - art.heightMm, maxY };
}
