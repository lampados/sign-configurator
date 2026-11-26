// Where the sign is fixed: a few points on the back, all on the same staggered grid (SPEC §18.1).
// The grid is that of the slots of an IKEA SKÅDIS pegboard: 5 × 15 mm slots, columns 20 mm apart, 40 mm
// between two slots of a column, every other column shifted by 20 mm (measured on the drawing of the
// board). A threaded insert goes in each point; the same points take the hooks for the board, the wall
// keyholes, the magnet cups and the screws of the backdrop. The board decides where its slots are, so
// the sign looks for the shift of the grid that gives every printed part enough points, well apart.
import type { Vec2 } from 'manifold-3d';

/** Half pitch of the SKÅDIS grid, mm: slots at (20·i, 20·j) with i + j even. */
export const SKADIS_GRID = 20;
/** Slot of the board, mm. */
export const SKADIS_SLOT_W = 5;
export const SKADIS_SLOT_H = 15;

/** Cell of the mask, mm: the shifts of the grid are tried at this step. */
const CELL = 1;
/** Fewest points that hold a part without letting it turn. */
export const MOUNT_MIN_PER_PART = 2;
const MOUNT_MAX_PER_PART = 6;
/** Two seats of a part are at least this far apart, mm. */
const MOUNT_MIN_APART = 15;
/** One more point for every this many mm of the longest side of a part. */
const MOUNT_SPAN_PER_POINT = 90;

export interface MountLine {
  /** Centreline of a strip piece (no dots), front view, mm. */
  points: readonly Vec2[];
  /** Printed part the piece belongs to: pieces joined in one body share it. */
  part: number;
}

export interface MountGridRequest {
  lines: readonly MountLine[];
  /** How far from a centreline the centre of a seat may be, mm: it stays under the housing. */
  reach: number;
  /** Openings of the floor to stay clear of, as polygons. */
  openings: readonly (readonly (readonly [number, number])[])[];
  /** Air between a seat and an opening, measured from the centre of the seat, mm. */
  openingClear: number;
  /** Half pitch of the grid, mm. */
  grid: number;
}

export interface MountPoint {
  x: number;
  y: number;
  part: number;
  /** false: a seat added off the grid, because the grid gave the part fewer than two. Not for the pegboard. */
  onGrid: boolean;
}

export interface MountGridResult {
  points: MountPoint[];
  /** A point of the grid, mm: the others are at (x + grid·i, y + grid·j) with i + j even. */
  origin: Vec2;
  /**
   * Parts the grid gave fewer than `MOUNT_MIN_PER_PART` points: `found` on the grid, `added` off it (on
   * the centreline, as far apart as they go), and where the part is.
   */
  short: { part: number; found: number; added: number; x: number; y: number }[];
}

function distToSegment(px: number, py: number, a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

function insidePolygon(px: number, py: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a[1] > py !== b[1] > py && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** How many points a part wants: two, and one more every `MOUNT_SPAN_PER_POINT` of its longest side. */
export function mountTarget(spanMm: number): number {
  return Math.max(MOUNT_MIN_PER_PART, Math.min(MOUNT_MAX_PER_PART, MOUNT_MIN_PER_PART + Math.floor(spanMm / MOUNT_SPAN_PER_POINT)));
}

/** The `count` candidates farthest from each other: the two extremes first, then the one farthest from those taken. */
function spread(candidates: readonly MountPoint[], count: number): MountPoint[] {
  if (candidates.length <= count) return [...candidates];
  let first = 0;
  let second = 1;
  let far = -1;
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const d = Math.hypot(candidates[i]!.x - candidates[j]!.x, candidates[i]!.y - candidates[j]!.y);
      if (d > far + 1e-9) {
        far = d;
        first = i;
        second = j;
      }
    }
  }
  const taken = [first, second];
  while (taken.length < count) {
    let best = -1;
    let bestD = -1;
    for (let i = 0; i < candidates.length; i++) {
      if (taken.includes(i)) continue;
      let nearest = Infinity;
      for (const k of taken) nearest = Math.min(nearest, Math.hypot(candidates[i]!.x - candidates[k]!.x, candidates[i]!.y - candidates[k]!.y));
      if (nearest > bestD + 1e-9) {
        bestD = nearest;
        best = i;
      }
    }
    if (best < 0) break;
    taken.push(best);
  }
  return taken.sort((a, b) => a - b).map((i) => candidates[i]!);
}

/**
 * The shift of the grid that serves the sign best, and the points to use. A part with two points
 * counts more than anything else; then the points up to what each part wants; then how far apart they are.
 */
export function pickMountPoints(request: MountGridRequest): MountGridResult {
  const grid = request.grid;
  const lines = request.lines.filter((line) => line.points.length >= 2);
  if (!(grid > 0) || lines.length === 0) return { points: [], origin: [0, 0], short: [] };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const boxes = new Map<number, { minX: number; minY: number; maxX: number; maxY: number }>();
  for (const line of lines) {
    const box = boxes.get(line.part) ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const p of line.points) {
      box.minX = Math.min(box.minX, p[0]);
      box.minY = Math.min(box.minY, p[1]);
      box.maxX = Math.max(box.maxX, p[0]);
      box.maxY = Math.max(box.maxY, p[1]);
    }
    boxes.set(line.part, box);
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }
  const reach = Math.max(request.reach, 0);
  const x0 = Math.floor(minX - reach) - 1;
  const y0 = Math.floor(minY - reach) - 1;
  const cols = Math.ceil((maxX + reach - x0) / CELL) + 2;
  const rows = Math.ceil((maxY + reach - y0) / CELL) + 2;

  // Mask at 1 mm: the part a seat centred there would belong to (−1: no housing there), and how far
  // from the centreline it would be.
  const part = new Int32Array(cols * rows).fill(-1);
  const dist = new Float32Array(cols * rows).fill(Infinity);
  for (const line of lines) {
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1]!;
      const b = line.points[i]!;
      const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach - x0) / CELL));
      const c1 = Math.min(cols - 1, Math.ceil((Math.max(a[0], b[0]) + reach - x0) / CELL));
      const r0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach - y0) / CELL));
      const r1 = Math.min(rows - 1, Math.ceil((Math.max(a[1], b[1]) + reach - y0) / CELL));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const d = distToSegment(x0 + c * CELL, y0 + r * CELL, a, b);
          const k = r * cols + c;
          if (d <= reach && d < dist[k]!) {
            dist[k] = d;
            part[k] = line.part;
          }
        }
      }
    }
  }
  const clear = Math.max(request.openingClear, 0);
  for (const poly of request.openings) {
    if (poly.length < 3) continue;
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    const c0 = Math.max(0, Math.floor((Math.min(...xs) - clear - x0) / CELL));
    const c1 = Math.min(cols - 1, Math.ceil((Math.max(...xs) + clear - x0) / CELL));
    const r0 = Math.max(0, Math.floor((Math.min(...ys) - clear - y0) / CELL));
    const r1 = Math.min(rows - 1, Math.ceil((Math.max(...ys) + clear - y0) / CELL));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const k = r * cols + c;
        if (part[k] === -1) continue;
        const px = x0 + c * CELL;
        const py = y0 + r * CELL;
        let near = insidePolygon(px, py, poly);
        for (let i = 0; !near && i < poly.length; i++) near = distToSegment(px, py, poly[i]!, poly[(i + 1) % poly.length]!) < clear;
        if (near) part[k] = -1;
      }
    }
  }

  const wants = new Map<number, number>();
  for (const [id, box] of boxes) wants.set(id, mountTarget(Math.max(box.maxX - box.minX, box.maxY - box.minY)));

  let best: { score: number; points: MountPoint[]; origin: Vec2 } | null = null;
  const period = Math.round((2 * grid) / CELL);
  const half = Math.round(grid / CELL);
  // The grid repeats every 2·grid along x and every grid along y (with the stagger): those shifts are all.
  for (let sy = 0; sy < half; sy++) {
    for (let sx = 0; sx < period; sx++) {
      const found = new Map<number, MountPoint[]>();
      for (let r = sy, j = 0; r < rows; r += half, j++) {
        for (let c = (sx + (j % 2) * half) % period; c < cols; c += period) {
          const id = part[r * cols + c]!;
          if (id === -1) continue;
          const list = found.get(id) ?? [];
          list.push({ x: x0 + c * CELL, y: y0 + r * CELL, part: id, onGrid: true });
          found.set(id, list);
        }
      }
      let score = 0;
      const points: MountPoint[] = [];
      for (const [id, want] of wants) {
        const chosen = spread(found.get(id) ?? [], want);
        score += Math.min(chosen.length, MOUNT_MIN_PER_PART) * 1e6 + chosen.length * 1e4;
        let apart = Infinity;
        for (let i = 0; i < chosen.length; i++) {
          for (let j = i + 1; j < chosen.length; j++) apart = Math.min(apart, Math.hypot(chosen[i]!.x - chosen[j]!.x, chosen[i]!.y - chosen[j]!.y));
        }
        if (Number.isFinite(apart)) score += Math.min(apart, 999);
        // Closer to the centreline is better: more plastic around the insert.
        for (const p of chosen) score -= dist[Math.round((p.y - y0) / CELL) * cols + Math.round((p.x - x0) / CELL)]!;
        points.push(...chosen);
      }
      if (!best || score > best.score + 1e-9) best = { score, points, origin: [x0 + sx * CELL, y0 + sy * CELL] };
    }
  }

  const points = best?.points ?? [];
  const short: MountGridResult['short'] = [];
  for (const [id, box] of boxes) {
    const mine = points.filter((p) => p.part === id);
    const found = mine.length;
    if (found >= MOUNT_MIN_PER_PART) continue;
    // A small part can miss the grid: it still gets its two seats, on the centreline, for the wall, the
    // magnets and the backdrop. They do not meet a slot of the pegboard.
    const free: MountPoint[] = [];
    for (const line of lines) {
      if (line.part !== id) continue;
      for (const p of line.points) {
        const c = Math.round((p[0] - x0) / CELL);
        const r = Math.round((p[1] - y0) / CELL);
        if (c < 0 || r < 0 || c >= cols || r >= rows || part[r * cols + c] !== id) continue;
        free.push({ x: p[0], y: p[1], part: id, onGrid: false });
      }
    }
    let added = 0;
    while (mine.length < MOUNT_MIN_PER_PART && free.length > 0) {
      // Farthest from those already there; the first one, nearest the middle of the part.
      const cx = (box.minX + box.maxX) / 2;
      const cy = (box.minY + box.maxY) / 2;
      let bestAt = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < free.length; i++) {
        const q = free[i]!;
        const score =
          mine.length === 0
            ? -Math.hypot(q.x - cx, q.y - cy)
            : Math.min(...mine.map((m) => Math.hypot(q.x - m.x, q.y - m.y)));
        if (score > bestScore) {
          bestScore = score;
          bestAt = i;
        }
      }
      const [taken] = free.splice(bestAt, 1);
      // Two seats closer than a head is wide are no use.
      if (mine.length > 0 && bestScore < MOUNT_MIN_APART) break;
      mine.push(taken!);
      points.push(taken!);
      added += 1;
    }
    short.push({ part: id, found, added, x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });
  }
  return { points, origin: best?.origin ?? [0, 0], short };
}
