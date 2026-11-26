// Backdrop (SPEC §13): plate to laser cut behind the housing, rectangular, pill-shaped or
// contoured around the sign. Preview, STL and cutting SVG come from the same polygons in mm.
// The customer's choice is `plate` of the v4 order (SPEC §6); the fixed measurements are in config.
import type { CrossSection, Manifold, ManifoldToplevel, Vec2 } from 'manifold-3d';
import {
  PLATE_CORNER_R,
  PLATE_CORNER_R_MAX,
  PLATE_CORNER_R_MIN,
  PLATE_FIX_HOLE_D,
  PLATE_KERF,
  PLATE_MARGIN,
  PLATE_MARGIN_MAX,
  PLATE_MARGIN_MIN,
  PLATE_MOUNT_CLEARANCE,
  PLATE_MOUNT_HOLE_D,
  PLATE_MOUNT_INSET,
  PLATE_T,
  PLATE_PATH_HOLES,
  PLATE_WIRE_HOLE_D,
  PLATE_WIRE_HOLES,
} from '../config';
import type { PlateChoice, PlateMaterial, PlateShape } from '../order/schema';
import type { HousingModel } from './housing';

export type { PlateChoice, PlateMaterial, PlateShape };

export const PLATE_SHAPES: readonly { value: PlateShape; label: string }[] = [
  { value: 'rect', label: 'Rectangle' },
  { value: 'pill', label: 'Pill' },
  { value: 'contour', label: 'Contour' },
];

/** Labels for the customer (in English, SPEC §12.2); the thickness comes from `PLATE_T` (placeholder). */
export const PLATE_MATERIALS: Readonly<Record<PlateMaterial, { label: string; thicknessMm: number }>> = {
  clear: { label: 'Clear acrylic', thicknessMm: PLATE_T.clear },
  black: { label: 'Smoked black acrylic', thicknessMm: PLATE_T.black },
  wood: { label: 'Wood', thicknessMm: PLATE_T.wood },
};

export const DEFAULT_PLATE: Readonly<PlateChoice> = Object.freeze({
  shape: 'rect',
  material: 'black',
  marginMm: PLATE_MARGIN,
  cornerRMm: PLATE_CORNER_R,
});

export type PlateHoleKind = 'fix' | 'cable' | 'wire' | 'mount';

export interface PlateHole {
  kind: PlateHoleKind;
  x: number;
  y: number;
  /** Nominal diameter: the one after cutting. For a shaped opening, the circle that contains it. */
  d: number;
  /** Outline of a connector opening, front view, mm: cut as drawn instead of the circle. */
  points?: [number, number][];
}

export interface PlateModel {
  choice: PlateChoice;
  thicknessMm: number;
  /** Outer outline in front view, mm (without kerf). */
  outline: [number, number][][];
  holes: PlateHole[];
  widthMm: number;
  heightMm: number;
  areaMm2: number;
  /** Where the preview draws the arrows that explain margin and corner radius. */
  guides: PlateGuides;
  warnings: string[];
  /** Plate between Z = −thickness and Z = 0, behind the housing. Whoever receives it deletes it. */
  solid: Manifold;
}

/** A segment in front view, mm: an arrow goes from `a` to `b`. */
export interface PlateGuide {
  a: [number, number];
  b: [number, number];
}

/**
 * The two measurements the customer sets, as segments on the plate. `margin` runs from the highest
 * point of the sign up to the edge. `corner` runs from the centre of the top left corner to its arc:
 * only on the rectangle, and only when there is a radius to show.
 */
export interface PlateGuides {
  margin: PlateGuide | null;
  corner: PlateGuide | null;
}

/** Summary of the backdrop in the BOM (SPEC §13). */
export interface PlateBom {
  shape: PlateShape;
  material: PlateMaterial;
  widthMm: number;
  heightMm: number;
  areaMm2: number;
  /** Cut length: outline plus circumferences of the holes. */
  cutLengthMm: number;
  thicknessMm: number;
  fixHoles: number;
  mountHoles: number;
  wireHoles: number;
}

const ROUND_SEGMENTS = 48;
const HOLE_SEGMENTS = 32;
/** Closing radii tried to join the parts of a contoured backdrop. */
const CLOSING_STEPS = [10, 20, 40, 80, 160];

const clamp = (v: number, min: number, max: number, fallback: number): number =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export function clampMargin(mm: number): number {
  return clamp(mm, PLATE_MARGIN_MIN, PLATE_MARGIN_MAX, PLATE_MARGIN);
}

export function clampCornerR(mm: number): number {
  return clamp(mm, PLATE_CORNER_R_MIN, PLATE_CORNER_R_MAX, PLATE_CORNER_R);
}

function signedArea(poly: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function perimeter(poly: readonly (readonly [number, number])[]): number {
  let total = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    total += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  return total;
}

/** Keeps only the outer contours: the holes of the outline (the counter of the "o") are filled. */
function fillHoles(wasm: ManifoldToplevel, section: CrossSection): CrossSection {
  const outers = section.toPolygons().filter((poly) => signedArea(poly) > 0);
  return new wasm.CrossSection(outers, 'NonZero');
}

function roundedRect(wasm: ManifoldToplevel, min: Vec2, max: Vec2, radius: number): CrossSection {
  const w = max[0] - min[0];
  const h = max[1] - min[1];
  const r = Math.max(0, Math.min(radius, w / 2 - 0.01, h / 2 - 0.01));
  if (r <= 0.01) return wasm.CrossSection.square([w, h]).translate(min);
  const core = wasm.CrossSection.square([w - 2 * r, h - 2 * r]).translate([min[0] + r, min[1] + r]);
  const out = core.offset(r, 'Round', 2, ROUND_SEGMENTS);
  core.delete();
  return out;
}

/** Offset of the outline; if it stays in several pieces, a morphological closing joins them. */
function contourSection(wasm: ManifoldToplevel, sign: CrossSection, margin: number, warnings: string[]): CrossSection {
  let best = sign.offset(margin, 'Round', 2, ROUND_SEGMENTS);
  for (const close of CLOSING_STEPS) {
    const parts = best.decompose();
    const count = parts.length;
    for (const part of parts) part.delete();
    if (count <= 1) break;
    const grown = sign.offset(margin + close, 'Round', 2, ROUND_SEGMENTS);
    const closed = grown.offset(-close, 'Round', 2, ROUND_SEGMENTS);
    grown.delete();
    best.delete();
    best = closed;
  }
  const parts = best.decompose();
  if (parts.length > 1) {
    warnings.push('Contoured backdrop: the parts stay separate, their convex hull is used.');
    const hull = best.hull();
    best.delete();
    best = hull;
  }
  for (const part of parts) part.delete();
  const filled = fillHoles(wasm, best);
  best.delete();
  return filled;
}

function circle(wasm: ManifoldToplevel, hole: PlateHole, kerf: number): CrossSection {
  if (hole.points) {
    const shape = new wasm.CrossSection([hole.points], 'NonZero');
    if (!(kerf > 0)) return shape;
    const cut = shape.offset(-kerf / 2, 'Round', 2, HOLE_SEGMENTS);
    shape.delete();
    return cut;
  }
  return wasm.CrossSection.circle(Math.max(0.2, (hole.d - kerf) / 2), HOLE_SEGMENTS).translate([hole.x, hole.y]);
}

function centroid(points: readonly (readonly [number, number])[]): [number, number] {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
  }
  const n = Math.max(1, points.length);
  return [x / n, y / n];
}

/** Radius the corners of a rectangle really get: never more than half the short side. */
export function effectiveCornerR(radius: number, width: number, height: number): number {
  return Math.max(0, Math.min(radius, width / 2 - 0.01, height / 2 - 0.01));
}

/**
 * Distance of a corner mounting hole from the two sides of the rectangle. With a small radius it is
 * `PLATE_MOUNT_INSET` from both sides; when the corner is rounder than that, the hole moves inwards
 * along the diagonal and stays `PLATE_MOUNT_INSET` from the arc, instead of ending up outside the plate.
 */
export function mountCornerOffset(cornerR: number): number {
  const inset = PLATE_MOUNT_INSET + PLATE_MOUNT_HOLE_D / 2;
  return cornerR <= inset ? inset : cornerR - (cornerR - inset) / Math.SQRT2;
}

/** Where the mounting holes go: four corners of the rectangle, the two centres of the ends of the pill. */
function mountSpots(shape: PlateShape, min: Vec2, max: Vec2, cornerR: number): Vec2[] {
  const inset = PLATE_MOUNT_INSET + PLATE_MOUNT_HOLE_D / 2;
  if (shape === 'rect') {
    const corner = mountCornerOffset(cornerR);
    return [
      [min[0] + corner, min[1] + corner],
      [max[0] - corner, min[1] + corner],
      [max[0] - corner, max[1] - corner],
      [min[0] + corner, max[1] - corner],
    ];
  }
  if (shape === 'pill') {
    const cx = (min[0] + max[0]) / 2;
    const cy = (min[1] + max[1]) / 2;
    return max[0] - min[0] >= max[1] - min[1]
      ? [
          [min[0] + inset, cy],
          [max[0] - inset, cy],
        ]
      : [
          [cx, min[1] + inset],
          [cx, max[1] - inset],
        ];
  }
  return [];
}

/**
 * Holes of the backdrop: fixing under the anchors, main cable, wire passages under the
 * holes at the ends, those along the path and the dots (if `PLATE_WIRE_HOLES`), wall mounting
 * if they do not fall under the sign.
 */
function plateHoles(
  wasm: ManifoldToplevel,
  housing: Pick<HousingModel, 'holes'>,
  sign: CrossSection,
  shape: PlateShape,
  min: Vec2,
  max: Vec2,
  cornerR: number,
  warnings: string[],
): PlateHole[] {
  const holes: PlateHole[] = [];
  for (const anchor of housing.holes.anchors) holes.push({ kind: 'fix', x: anchor.x, y: anchor.y, d: PLATE_FIX_HOLE_D });
  const cable = housing.holes.cable;
  if (cable) holes.push({ kind: 'cable', x: cable.x, y: cable.y, d: cable.d });
  if (PLATE_WIRE_HOLES) {
    // The same holes as the housing, at the same point and with the same diameter: the wires go
    // straight through. Under a slot or a pocket (not round) the PLATE_WIRE_HOLE_D hole stays.
    const wire = (x: number, y: number, d: number): void => {
      // The cable goes through the large hole of the first end: a single hole is made there, the wider of the two.
      const same = holes.find((hole) => hole.kind === 'cable' && Math.hypot(hole.x - x, hole.y - y) < (hole.d + d) / 2);
      if (same) same.d = Math.max(same.d, d);
      else holes.push({ kind: 'wire', x, y, d });
    };
    // Connector openings: the same shape as in the housing, so the connector goes through both.
    // Two that overlap (a corner, a short piece, the seam of a loop) become one cut.
    const shaped = [...housing.holes.wireSlots, ...housing.holes.cornerPockets].filter((o) => o.connector && o.points.length >= 3);
    if (shaped.length > 0) {
      const parts = shaped.map((o) => new wasm.CrossSection([o.points.map((pt): Vec2 => [pt[0], pt[1]])], 'NonZero'));
      const merged = wasm.CrossSection.union(parts);
      for (const part of parts) part.delete();
      for (const poly of merged.toPolygons()) {
        if (signedArea(poly) <= 0) continue;
        const points = poly.map((pt): [number, number] => [pt[0], pt[1]]);
        const [x, y] = centroid(points);
        const reach = Math.max(...points.map((pt) => Math.hypot(pt[0] - x, pt[1] - y)));
        // The cable leaves through the first opening: no hole of its own inside it.
        const inside = holes.findIndex((hole) => hole.kind === 'cable' && Math.hypot(hole.x - x, hole.y - y) < reach);
        if (inside >= 0) holes.splice(inside, 1);
        holes.push({ kind: 'wire', x, y, d: 2 * reach, points });
      }
      merged.delete();
    }
    for (const slot of housing.holes.wireSlots) {
      if (slot.connector) continue;
      const [x, y] = centroid(slot.points);
      wire(x, y, slot.d ?? PLATE_WIRE_HOLE_D);
    }
    for (const pocket of housing.holes.cornerPockets) {
      if (pocket.connector) continue;
      const [x, y] = pocket.d ? [pocket.x, pocket.y] : centroid(pocket.points);
      wire(x, y, pocket.d ?? PLATE_WIRE_HOLE_D);
    }
    for (const dot of housing.holes.dotWires) wire(dot.x, dot.y, dot.d);
    if (PLATE_PATH_HOLES) for (const hole of housing.holes.pathHoles) wire(hole.x, hole.y, hole.d);
  }

  let dropped = 0;
  for (const [x, y] of mountSpots(shape, min, max, cornerR)) {
    const hole: PlateHole = { kind: 'mount', x, y, d: PLATE_MOUNT_HOLE_D };
    const disk = circle(wasm, { ...hole, d: hole.d + 2 * PLATE_MOUNT_CLEARANCE }, 0);
    const hit = sign.intersect(disk);
    const blocked = hit.area() > 1e-6;
    hit.delete();
    disk.delete();
    if (blocked) dropped += 1;
    else holes.push(hole);
  }
  if (dropped > 0) {
    warnings.push(`Backdrop: ${dropped} mounting holes fall under the sign and were removed. Increase the margin.`);
  }
  return holes;
}

/**
 * Plate behind the sign. `housing.outline` is the front outline of the housing (mm): the backdrop
 * contains it with the chosen margin. The kerf widens the outline and narrows the holes by kerf/2.
 */
export function buildPlate(
  wasm: ManifoldToplevel,
  housing: Pick<HousingModel, 'outline' | 'holes'>,
  choice: PlateChoice,
): PlateModel | null {
  const polys = housing.outline.filter((poly) => poly.length >= 3);
  if (polys.length === 0) return null;
  const warnings: string[] = [];
  const margin = clampMargin(choice.marginMm);
  const cornerRMm = clampCornerR(choice.cornerRMm);
  const thicknessMm = PLATE_MATERIALS[choice.material].thicknessMm;
  const kerf = Math.max(0, PLATE_KERF[choice.material] ?? 0);
  const sign = new wasm.CrossSection(polys, 'NonZero');
  const temps: { delete(): void }[] = [sign];
  try {
    const box = sign.bounds();
    const min: Vec2 = [box.min[0] - margin, box.min[1] - margin];
    const max: Vec2 = [box.max[0] + margin, box.max[1] + margin];
    const shortSide = Math.min(max[0] - min[0], max[1] - min[1]);
    const rectR = effectiveCornerR(cornerRMm, max[0] - min[0], max[1] - min[1]);
    const shape =
      choice.shape === 'contour'
        ? contourSection(wasm, sign, margin, warnings)
        : roundedRect(wasm, min, max, choice.shape === 'pill' ? shortSide / 2 : cornerRMm);
    temps.push(shape);
    const shapeBox = shape.bounds();
    const holes = plateHoles(wasm, housing, sign, choice.shape, shapeBox.min, shapeBox.max, rectR, warnings);

    // The highest point of the sign: from there to the edge, straight up, is the margin on every shape.
    let top: readonly [number, number] | null = null;
    for (const poly of polys) for (const p of poly) if (!top || p[1] > top[1]) top = p;
    const guides: PlateGuides = {
      margin: top ? { a: [top[0], top[1]], b: [top[0], top[1] + margin] } : null,
      corner:
        choice.shape === 'rect' && rectR >= 1
          ? {
              // 30° off the vertical, not on the diagonal: that is where the mounting hole is.
              a: [min[0] + rectR, max[1] - rectR],
              b: [min[0] + rectR - rectR * 0.5, max[1] - rectR + rectR * Math.sqrt(0.75)],
            }
          : null,
    };

    const cutOutline = kerf > 0 ? shape.offset(kerf / 2, 'Round', 2, ROUND_SEGMENTS) : shape;
    if (cutOutline !== shape) temps.push(cutOutline);
    const holeCuts = holes.map((hole) => circle(wasm, hole, kerf));
    temps.push(...holeCuts);
    const drilled = holeCuts.length > 0 ? wasm.CrossSection.difference([cutOutline, ...holeCuts]) : cutOutline;
    if (drilled !== cutOutline) temps.push(drilled);
    const solid = drilled.extrude(thicknessMm).translate([0, 0, -thicknessMm]);

    const outline = shape
      .toPolygons()
      .filter((poly) => signedArea(poly) > 0)
      .map((poly) => poly.map((p): [number, number] => [p[0], p[1]]));
    return {
      choice: { shape: choice.shape, material: choice.material, marginMm: margin, cornerRMm },
      thicknessMm,
      outline,
      holes,
      widthMm: shapeBox.max[0] - shapeBox.min[0],
      heightMm: shapeBox.max[1] - shapeBox.min[1],
      areaMm2: shape.area(),
      guides,
      warnings,
      solid,
    };
  } finally {
    for (const t of temps) t.delete();
  }
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Summary of the backdrop for the BOM: measurements, cut and holes by type. */
export function plateBom(plate: Omit<PlateModel, 'solid'>): PlateBom {
  const count = (kind: PlateHoleKind): number => plate.holes.filter((hole) => hole.kind === kind).length;
  const cut =
    plate.outline.reduce((sum, poly) => sum + perimeter(poly), 0) +
    plate.holes.reduce((sum, hole) => sum + (hole.points ? perimeter(hole.points) : Math.PI * hole.d), 0);
  return {
    shape: plate.choice.shape,
    material: plate.choice.material,
    widthMm: round2(plate.widthMm),
    heightMm: round2(plate.heightMm),
    areaMm2: round2(plate.areaMm2),
    cutLengthMm: round2(cut),
    thicknessMm: plate.thicknessMm,
    fixHoles: count('fix'),
    mountHoles: count('mount'),
    wireHoles: count('wire') + count('cable'),
  };
}
