// Mounting sheet (SPEC §18.1): the sign seen from the front over the grid of an IKEA SKÅDIS pegboard,
// with the slots that take a hook filled in and numbered. Units: mm, 1:1 when printed at 100 %.
import { SKADIS_SLOT_H, SKADIS_SLOT_W } from '../geometry/mountGrid';

export interface MountMapInput {
  /** Outline of the sign, front view, mm. */
  outline: readonly (readonly (readonly [number, number])[])[];
  /** Centres of the insert seats. */
  points: readonly { x: number; y: number }[];
  /** Seats that are not on the grid: no hook for them. */
  offGrid?: readonly { x: number; y: number }[];
  /** A point of the grid of the seats and its half pitch. */
  origin: readonly [number, number];
  grid: number;
  /** How far below the centre of its slot the screw of a hook is, mm (`skadisScrewDrop`). */
  screwDrop: number;
}

const PAD = 30;

function num(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

/** The slots that take a hook, in the order of the numbers on the sheet: top to bottom, left to right. */
export function hookSlots(input: Pick<MountMapInput, 'points' | 'screwDrop' | 'offGrid'>): { x: number; y: number }[] {
  const off = input.offGrid ?? [];
  return input.points
    .filter((point) => !off.some((o) => Math.abs(o.x - point.x) < 1e-6 && Math.abs(o.y - point.y) < 1e-6))
    .map((point) => ({ x: point.x, y: point.y + input.screwDrop }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
}

export function mountMapSvg(input: MountMapInput): string {
  const xs = input.outline.flatMap((poly) => poly.map((p) => p[0]));
  const ys = input.outline.flatMap((poly) => poly.map((p) => p[1]));
  const used = hookSlots(input);
  const minX = Math.min(...xs, ...used.map((s) => s.x)) - PAD;
  const maxX = Math.max(...xs, ...used.map((s) => s.x)) + PAD;
  const minY = Math.min(...ys, ...used.map((s) => s.y)) - PAD;
  const maxY = Math.max(...ys, ...used.map((s) => s.y)) + PAD;
  // Front view: X as it is, Y up in the sign and down in the SVG.
  const X = (x: number): number => x - minX;
  const Y = (y: number): number => maxY - y;
  const g = input.grid;
  const slot = (x: number, y: number, cls: string): string =>
    `<rect ${cls} x="${num(X(x) - SKADIS_SLOT_W / 2)}" y="${num(Y(y) - SKADIS_SLOT_H / 2)}" width="${SKADIS_SLOT_W}" height="${SKADIS_SLOT_H}" rx="${SKADIS_SLOT_W / 2}"/>`;

  const slots: string[] = [];
  if (g > 0) {
    const oy = input.origin[1] + input.screwDrop;
    const j0 = Math.ceil((minY - oy) / g);
    const j1 = Math.floor((maxY - oy) / g);
    for (let j = j0; j <= j1; j++) {
      const i0 = Math.ceil((minX - input.origin[0]) / g);
      const i1 = Math.floor((maxX - input.origin[0]) / g);
      for (let i = i0; i <= i1; i++) {
        if ((((i + j) % 2) + 2) % 2 !== 0) continue;
        slots.push(slot(input.origin[0] + i * g, oy + j * g, 'fill="none" stroke="#99aaaa" stroke-width="0.3"'));
      }
    }
  }
  const hooks = used
    .map(
      (s, i) =>
        `${slot(s.x, s.y, 'fill="#00929f" stroke="#00929f" stroke-width="0.3" data-kind="hook"')}<text font-family="sans-serif" font-size="6" fill="#00929f" x="${num(X(s.x) + SKADIS_SLOT_W)}" y="${num(Y(s.y) + 2)}" data-hook="${i + 1}">${i + 1}</text>`,
    )
    .join('\n    ');
  const seats = input.points
    .map((p) => `<circle fill="#333333" data-kind="seat" cx="${num(X(p.x))}" cy="${num(Y(p.y))}" r="1.6"/>`)
    .join('');
  const outline = input.outline
    .map((poly) => `<path fill="none" stroke="#333333" stroke-width="0.4" d="M ${poly.map((p) => `${num(X(p[0]))} ${num(Y(p[1]))}`).join(' L ')} Z"/>`)
    .join('\n    ');
  const width = maxX - minX;
  const height = maxY - minY;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}mm" height="${num(height)}mm" viewBox="0 0 ${num(width)} ${num(height)}">
  <title>Mounting sheet: the sign from the front, over the slots of an IKEA SKÅDIS pegboard</title>
  <desc>Units: mm, 1:1. Filled slots take a hook (${used.length}). Dots: threaded inserts on the back of the sign, ${num(input.screwDrop)} mm below the centre of their slot. Slots ${SKADIS_SLOT_W} × ${SKADIS_SLOT_H} mm, ${num(2 * g)} mm apart in a column, columns ${num(g)} mm apart and staggered.</desc>
  <g id="board">
    ${slots.join('\n    ')}
  </g>
  <g id="sign">
    ${outline}
    ${seats}
  </g>
  <g id="hooks">
    ${hooks}
  </g>
</svg>
`;
}
