// Order v4 (SPEC §6). v1 → v2 → v3 → v4. On old orders `plate` is null:
// same STLs and the previous BOM plus "plate": null.
import type { Params } from '../config';

export interface OrderV1 {
  schemaVersion: 1;
  generatorVersion: string;
  text: string;
  fontId: string;
  heightMm: number;
  color: string;
  params?: Partial<Params>;
}

export type TraceMode = 'centerline' | 'outline';

export interface TextSource {
  kind: 'text';
  text: string;
  fontId: string;
  /**
   * Letter spacing: extra space after every letter, in percent of `heightMm` (negative: tighter).
   * Absent: 0, the spacing of the font. Limits in `trackingRange` (registry).
   */
  tracking?: number;
}

export interface SvgStrokeElement {
  d: string;
  kind: 'stroke';
}

export interface SvgFillElement {
  d: string;
  kind: 'fill';
  fillRule: 'nonzero' | 'evenodd';
}

export interface SvgImageSource {
  kind: 'image';
  format: 'svg';
  name: string;
  trace: TraceMode;
  svg: { elements: (SvgStrokeElement | SvgFillElement)[] };
}

export interface RasterImageSource {
  kind: 'image';
  format: 'raster';
  name: string;
  trace: TraceMode;
  threshold: number;
  invert: boolean;
  bitmap: { width: number; height: number; rle: string };
}

export type OrderSource = TextSource | SvgImageSource | RasterImageSource;

/** Node of a cubic Bézier, handles relative to the point, mm (SPEC §5bis). */
export interface CurveNode {
  p: [number, number];
  in: [number, number];
  out: [number, number];
}

export interface CurvePath {
  id: string;
  closed: boolean;
  nodes: CurveNode[];
}

export interface DotPath {
  id: string;
  type: 'dot';
  center: [number, number];
  angle: number;
}

export type OrderPath = CurvePath | DotPath;

export interface OrderCrossing {
  at: [number, number];
  under: string;
}

/** Order v2: geometry, without the customer's choices. */
export interface SignOrder {
  schemaVersion: 2;
  generatorVersion: string;
  source: OrderSource;
  heightMm: number;
  color: string;
  params: Partial<Params>;
  /** null until the customer freezes the paths. */
  paths: OrderPath[] | null;
  crossings: OrderCrossing[];
}

export type SizePreset = 'S' | 'M' | 'L' | 'XL';

export type PlateShape = 'rect' | 'pill' | 'contour';
export type PlateMaterial = 'clear' | 'black' | 'wood';

/** Backdrop chosen by the customer. Thickness and kerf are in config, not here (SPEC §6, §13). */
export interface PlateChoice {
  shape: PlateShape;
  material: PlateMaterial;
  marginMm: number;
  cornerRMm: number;
}

/**
 * Light effects the customer can pick. They are WLED effects: the preview animates them, the
 * controller plays them. Solid, Rainbow, Breathe, Chase and Twinkle in the page.
 */
export const LIGHT_EFFECTS = ['colore fisso', 'arcobaleno', 'respiro', 'scia', 'scintille'] as const;
export type LightEffect = (typeof LIGHT_EFFECTS)[number];

/** Plug of the power supply (universal 100–240 V): only the shape changes. */
export type PlugType = 'EU' | 'UK' | 'CH' | 'US';

/**
 * How the customer hangs the sign, for the quote (SPEC §18.1): screws in the wall, an IKEA SKÅDIS
 * pegboard, magnets. They are not alternatives: any of them can be asked for together, or none. The
 * printed sign is the same: the download carries all three heads.
 */
export const MOUNT_CHOICES = ['wall', 'skadis', 'magnet'] as const;
export type MountChoice = (typeof MOUNT_CHOICES)[number];

/**
 * The mountings in a stored value, in the order of `MOUNT_CHOICES` and without repeats. An order saved
 * when the choice was a single one carries a string: it counts as that one. null: not readable.
 */
export function mountsOf(value: unknown): MountChoice[] | null {
  const list = typeof value === 'string' ? [value] : Array.isArray(value) ? value : null;
  if (!list || list.some((item) => !MOUNT_CHOICES.some((id) => id === item))) return null;
  return MOUNT_CHOICES.filter((id) => list.includes(id));
}

/** Choices that do not change the geometry (SPEC §6). */
export interface CustomerChoices {
  effect: LightEffect;
  diffuser: boolean;
  mount: readonly MountChoice[];
  plug: PlugType;
  proof: boolean;
}

export const DEFAULT_CUSTOMER: Readonly<CustomerChoices> = Object.freeze({
  effect: 'colore fisso',
  diffuser: true,
  mount: Object.freeze(['wall'] as const),
  plug: 'EU',
  proof: true,
});

/** Order v3. `sizePreset` is informative: `heightMm` is what counts. */
export interface SignOrderV3 {
  schemaVersion: 3;
  generatorVersion: string;
  pricingVersion: string | null;
  source: OrderSource;
  heightMm: number;
  sizePreset: SizePreset | null;
  color: string;
  params: Partial<Params>;
  paths: OrderPath[] | null;
  crossings: OrderCrossing[];
  customer: CustomerChoices;
}

/** Order v4. `plate` is null without a backdrop. */
export interface SignOrderV4 {
  schemaVersion: 4;
  generatorVersion: string;
  pricingVersion: string | null;
  source: OrderSource;
  heightMm: number;
  sizePreset: SizePreset | null;
  color: string;
  params: Partial<Params>;
  paths: OrderPath[] | null;
  crossings: OrderCrossing[];
  customer: CustomerChoices;
  plate: PlateChoice | null;
}

export type AnyOrder = OrderV1 | SignOrder | SignOrderV3 | SignOrderV4;

function copySource(source: OrderSource): OrderSource {
  if (source.kind === 'text') {
    return { kind: 'text', text: source.text, fontId: source.fontId, ...(source.tracking ? { tracking: source.tracking } : {}) };
  }
  if (source.format === 'svg') {
    return {
      kind: 'image',
      format: 'svg',
      name: source.name,
      trace: source.trace,
      svg: {
        elements: source.svg.elements.map((element) =>
          element.kind === 'stroke'
            ? { d: element.d, kind: 'stroke' }
            : { d: element.d, kind: 'fill', fillRule: element.fillRule },
        ),
      },
    };
  }
  return {
    kind: 'image',
    format: 'raster',
    name: source.name,
    trace: source.trace,
    threshold: source.threshold,
    invert: source.invert,
    bitmap: { width: source.bitmap.width, height: source.bitmap.height, rle: source.bitmap.rle },
  };
}

function isDotPath(path: OrderPath): path is DotPath {
  return 'type' in path && path.type === 'dot';
}

function copyPath(path: OrderPath): OrderPath {
  if (isDotPath(path)) {
    return { id: path.id, type: 'dot', center: [path.center[0], path.center[1]], angle: path.angle };
  }
  return {
    id: path.id,
    closed: path.closed,
    nodes: path.nodes.map((node) => ({
      p: [node.p[0], node.p[1]],
      in: [node.in[0], node.in[1]],
      out: [node.out[0], node.out[1]],
    })),
  };
}

function copyCrossing(crossing: OrderCrossing): OrderCrossing {
  return { at: [crossing.at[0], crossing.at[1]], under: crossing.under };
}

function copyPlate(plate: PlateChoice | null): PlateChoice | null {
  if (plate === null) return null;
  return {
    shape: plate.shape,
    material: plate.material,
    marginMm: plate.marginMm,
    cornerRMm: plate.cornerRMm,
  };
}

function asV2(order: AnyOrder): SignOrder {
  if (order.schemaVersion === 1) {
    return {
      schemaVersion: 2,
      generatorVersion: order.generatorVersion,
      source: { kind: 'text', text: order.text, fontId: order.fontId },
      heightMm: order.heightMm,
      color: order.color,
      params: { ...(order.params ?? {}) },
      paths: null,
      crossings: [],
    };
  }
  return {
    schemaVersion: 2,
    generatorVersion: order.generatorVersion,
    source: copySource(order.source),
    heightMm: order.heightMm,
    color: order.color,
    params: { ...order.params },
    paths: order.paths ? order.paths.map(copyPath) : null,
    crossings: order.crossings.map(copyCrossing),
  };
}

/** v1 → v2 → v3 → v4. Missing fields take the defaults; the geometry does not change. */
export function migrateOrder(order: AnyOrder): SignOrderV4 {
  const geometry = asV2(order);
  const carried = order.schemaVersion === 3 || order.schemaVersion === 4;
  const customer = carried
    ? { ...order.customer, mount: mountsOf((order.customer as { mount?: unknown }).mount) ?? DEFAULT_CUSTOMER.mount }
    : { ...DEFAULT_CUSTOMER };
  return {
    schemaVersion: 4,
    generatorVersion: geometry.generatorVersion,
    pricingVersion: carried ? order.pricingVersion : null,
    source: geometry.source,
    heightMm: geometry.heightMm,
    sizePreset: carried ? order.sizePreset : null,
    color: geometry.color,
    params: geometry.params,
    paths: geometry.paths,
    crossings: geometry.crossings,
    customer,
    plate: order.schemaVersion === 4 ? copyPlate(order.plate) : null,
  };
}
