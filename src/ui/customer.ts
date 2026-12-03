// Customer: the sign full screen, the tools in a sheet (SPEC §12.2).
import './customer.css';
import { controllerOf, SHOP, SUPPORT_URL, shopCartUrl, DEFAULT_STRIP, CUSTOMER_STL_DOWNLOAD, DEFAULT_PARAMS, STATS_MIN_SHOWN, GENERATOR_VERSION, STRIP_DEPTH_EXTRA, ORDER_SCHEMA_VERSION, resolveParams, stripProfileOf, type Params } from '../config';
import { statsLine, type UsageEvent } from '../api/statsStore';
import { MARGIN, PRICING_VERSION } from '../pricing';
import { quoteSign, type SignQuote } from '../order/quote';
import type { StoredQuote } from '../api/designStore';
import { DEFAULT_COLOR, decodeShare, encodeShare } from '../order/share';
import type { RasterImageSource, SvgImageSource } from '../order/schema';
import { mountMapSvg } from '../export/mountMap';
import { mountNotes } from '../export/mountNotes';
import { meshToStl, turnedOver } from '../export/stl';
import type { EditSegment } from '../editor/paths';
import { scalePaths } from '../editor/paths';
import type { PathEditor } from '../editor/editor';
import { FONTS, NO_LETTERS, TRACKING_MAX, TRACKING_MIN, clampTracking, trackingRange } from '../fonts/registry';
import { beyondLatin, fontWithAll, missingLetters, plainText } from '../fonts/coverage';
import {
  DEFAULT_CUSTOMER,
  MOUNT_CHOICES,
  type LightEffect,
  type MountChoice,
  type OrderCrossing,
  type OrderPath,
  type OrderSource,
  type SignOrderV4,
  type SizePreset,
  type TraceMode,
} from '../order/schema';
import { importRaster, paintThresholdPreview, rebuildRaster } from '../sources/rasterImport';
import { IMAGE_MAX_BYTES, importSvg } from '../sources/svgImport';
import { startTour, tourSeen, type TourStep } from './tour';
import { track, trackOnce, trackVisit } from './track';
import { S, customerMessage, customerMessages } from './strings';
import type { BomBox, BomSupply } from '../export/bom';
import { BOXES } from '../parts/boxes';
import { downloadEntries, type ReadyStl } from './downloadFiles';
import { signSlug, stlFileName, zipFileName } from './signSlug';
import { zipStore, type ZipEntry } from '../export/zip';
import { plateToSvg } from '../export/plate';
import {
  DEFAULT_PLATE,
  PLATE_MATERIALS,
  PLATE_SHAPES,
  clampCornerR,
  clampMargin,
  type PlateChoice,
  type PlateMaterial,
  type PlateShape,
} from '../geometry/plate';
import { PLATE_CORNER_R_MAX, PLATE_CORNER_R_MIN, PLATE_MARGIN_MAX, PLATE_MARGIN_MIN } from '../config';
import { SIZES } from './sizes';
import { PLUGS, plugOf } from './plugs';
import { stripSvg } from './stripSvg';
import { DEFAULT_LED_DENSITY, LED_DENSITIES, EDGE_PROFILES, TECH_FIELDS, TECH_FOCUS, TECH_GROUPS, ledDensityOptions, voltageOptions, controllerOptions, boxOptions, stripOptions, techFieldInvalid, techParams, type TechFocus, type TechNumericKey } from './techParams';
import { mountSignScene, type PreviewEffect, type PreviewMode, type SignMarker } from '../viewer/scene';
import { nextScaleReference, parseScaleReference, type ScaleReference } from '../viewer/scaleArt';
import { nextWallStyle, parseWallStyle, type WallStyle } from '../viewer/wallStyles';
import { createGenerator } from '../worker/api';
import type { GenerateResult } from '../worker/generate';

const WALL_MIN_MM = 1.6;
const WALL_MAX_MM = 5;
const HEIGHT_MIN_MM = 40;
const HEIGHT_MAX_MM = 800;
const SWATCHES = ['#ff2fd6', '#ff3b30', '#ff9500', '#ffd60a', '#30d158', '#64d2ff', '#0a84ff', '#bf5af2', '#f5f5f7'] as const;

const TITLES: Record<string, string> = { ...S.sections, request: S.sheet.request };

function icon(path: string): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
}

/** Phone with an arrow: rotates the screen between portrait and landscape. */
/** Courses of bricks: changes the wall behind the sign. */
const WALL_ICON = icon('M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 9.7v4.6M9 14.3V19');
/** Ruler: hangs an everyday object next to the sign, at its real size. */
const SCALE_ICON = icon('M3 15.5 15.5 3 21 8.5 8.5 21zM7.2 13.8l1.6 1.6M10.2 10.8l1.6 1.6M13.2 7.8l1.6 1.6');
const ROTATE_ICON = icon('M9 3h6a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M4 13a8 8 0 0 0 8 8M12 21l-2.5-2.5M12 21l-2.5 2');

const ICONS: Record<string, string> = {
  text: icon('M5 6h14M5 12h14M5 18h9'),
  font: icon('M6 19 L12 5 L18 19M8.5 14h7'),
  size: icon('M4 20 L20 4M14 4h6v6M4 14v6h6'),
  color: icon('M12 5a7 7 0 1 0 0.01 0'),
  image: icon('M4 6h16v12H4zM4 15l4-4 3 3 3-4 6 5'),
  plate: icon('M4 5h16v14H4zM8 9h8M8 13h5'),
  tech: icon('M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4'),
  more: icon('M6 12h.01M12 12h.01M18 12h.01'),
};

const app = document.querySelector<HTMLElement>('#app')!;
const fontOptions = FONTS.map((font) => `<option value="${font.id}">${font.name}</option>`).join('');
const fontCard = (font: (typeof FONTS)[number], index: number): string => `
  <button type="button" class="font-card" data-font="${font.id}"${font.sample ? ` data-sample="${font.sample}"` : ''} aria-pressed="${index === 0 ? 'true' : 'false'}">
    <span class="font-sample"${font.kind === 'outline' && !font.lazy ? ` style="font-family:'${font.id}',sans-serif"` : ''}>${font.sample ?? 'Ciao'}</span>
    <span class="font-name">${font.name}</span>
    <span class="font-lacks" hidden></span>
  </button>`;
// Two groups (SPEC §12.2): the Latin fonts, then one font or two per other script.
const latinCards = FONTS.map((font, index) => (font.script ? '' : fontCard(font, index))).join('');
const scriptCards = FONTS.map((font, index) => (font.script ? fontCard(font, index) : '')).join('');
const sizeChips = SIZES.map((size) => `
  <button type="button" class="size-chip" data-size="${size.heightMm}" aria-pressed="${size.id === 'M' ? 'true' : 'false'}">
    ${size.id}<span>${size.heightMm / 10} cm</span>
  </button>`).join('');
/** Effects of the Color tool: value of the radio and of the preview, value saved in the order, label. */
const EFFECTS: readonly (readonly [PreviewEffect, LightEffect, string])[] = [
  ['fisso', 'colore fisso', S.color.fixed],
  ['respiro', 'respiro', S.color.breathe],
  ['arcobaleno', 'arcobaleno', S.color.rainbow],
  ['scia', 'scia', S.color.chase],
  ['scintille', 'scintille', S.color.twinkle],
];

const swatches = SWATCHES.map((hex) => `
  <button type="button" class="swatch" data-color="${hex}" aria-label="${hex}" aria-pressed="${hex === DEFAULT_COLOR ? 'true' : 'false'}"></button>`).join('');
const tools = [
  ['text', S.tools.text],
  ['font', S.tools.font],
  ['size', S.tools.size],
  ['color', S.tools.color],
  ['plate', S.tools.plate],
  ['image', S.tools.image],
  ['tech', S.tools.tech],
  ['more', S.tools.more],
] as const;
const techGroups = TECH_GROUPS.map((group) => `
  <fieldset class="tech-group"${group.id === 'wires' && group.fields.every((field) => field.hidden) ? ' hidden' : ''}>
    <legend>${group.title}</legend>
    ${group.id === 'edges' ? `
    <label class="tech-field" data-focus="${TECH_FOCUS.EDGE_PROFILE}">
      <span>${S.tech.profile}</span>
      <select name="tech-EDGE_PROFILE">
        ${EDGE_PROFILES.map((p) => `<option value="${p.value}"${p.value === DEFAULT_PARAMS.EDGE_PROFILE ? ' selected' : ''}>${p.label}</option>`).join('')}
      </select>
    </label>` : ''}
    ${group.id === 'strip' ? `
    <label class="tech-field">
      <span>${S.tech.strip}</span>
      <select name="tech-STRIP_ID">
        ${stripOptions().map((o) => `<option value="${o.value}"${o.isDefault ? ' selected' : ''}>${o.label}</option>`).join('')}
      </select>
    </label>
    <div id="strip-figure" class="strip-figure">${stripSvg(DEFAULT_STRIP)}</div>` : ''}
    ${group.fields.map((field) => `
    <label class="tech-field"${TECH_FOCUS[field.key] ? ` data-focus="${TECH_FOCUS[field.key]}"` : ''}${group.id === 'edges' ? ' data-chamfer' : ''}${field.hidden ? ' hidden' : ''}>
      <span>${field.label}</span>
      <span class="tech-input">
        <input name="tech-${field.key}" type="number" inputmode="decimal" min="${field.min}" max="${field.max}" step="${field.step}" value="${DEFAULT_PARAMS[field.key]}">
        <span>${field.unit}</span>
      </span>
    </label>`).join('')}
    ${group.id === 'strip' ? `
    <label class="tech-field">
      <span>${S.tech.density}</span>
      <select name="tech-LED_PER_M">
        ${ledDensityOptions().map((o) => `<option value="${o.value}"${o.isDefault ? ' selected' : ''}>${o.label}</option>`).join('')}
      </select>
    </label>
    <label class="tech-field">
      <span>${S.tech.voltage}</span>
      <select name="tech-STRIP_V">
        ${voltageOptions().map((o) => `<option value="${o.value}"${o.isDefault ? ' selected' : ''}>${o.label}</option>`).join('')}
      </select>
    </label>
    <label class="tech-field">
      <span>${S.tech.controller}</span>
      <select name="tech-CONTROLLER_ID">
        ${controllerOptions().map((o) => `<option value="${o.value}"${o.isDefault ? ' selected' : ''}>${o.label}</option>`).join('')}
      </select>
    </label>
    <label class="tech-field">
      <span>${S.tech.box}</span>
      <select name="tech-BOX_ID">
        ${boxOptions().map((o) => `<option value="${o.value}"${o.isDefault ? ' selected' : ''}>${o.label}</option>`).join('')}
      </select>
    </label>` : ''}
    ${group.id === 'channel' ? `
    <label class="tech-field" data-focus="${TECH_FOCUS.WALL}">
      <span>${S.frame.label}</span>
      <span class="tech-input">
        <input name="wallMm" type="number" inputmode="decimal" min="${WALL_MIN_MM}" max="${WALL_MAX_MM}" step="0.1" value="${DEFAULT_PARAMS.WALL}">
        <span>mm</span>
      </span>
    </label>` : ''}
  </fieldset>`).join('');

app.innerHTML = `
  <div class="shell" data-sheet="">
    <h1 class="sr-only">${S.pageTitle}</h1>
    <div class="sr-only">
      <input type="radio" name="sourceKind" value="text" checked>
      <input type="radio" name="sourceKind" value="image">
    </div>
    <div class="stage-wrap">
      <div id="stage"></div>
      <canvas id="path-editor" hidden></canvas>
      <button type="button" id="editor-done" hidden>${S.more.doneEditing}</button>
      <div class="dims" id="dims" aria-hidden="true" hidden>
        <div class="dim dim-w"><i class="dim-line"></i><span id="dim-w"></span></div>
        <div class="dim dim-h"><i class="dim-line"></i><span id="dim-h"></span></div>
      </div>
      <div class="hud">
        <p class="brand">
          <strong><span class="brand-short">${S.brand.name}</span><span class="brand-long">${S.brand.longName}</span></strong>
          ${SUPPORT_URL ? `<a id="support-brand" href="${SUPPORT_URL}" target="_blank" rel="noopener">${S.support.brand}</a>` : ''}
        </p>
        <div class="hud-actions">
          <button type="button" id="open-help" aria-label="${S.tour.help}" title="${S.tour.help}">?</button>
          <button type="button" id="rotate-screen" aria-label="${S.rotate}" title="${S.rotate}" hidden>${ROTATE_ICON}</button>
          <button type="button" id="open-request" aria-pressed="false">${S.request}</button>
        </div>
      </div>
      <div class="stage-meta">
        <div class="stage-controls">
          <p id="preview-status" data-generation="0">${S.generating}</p>
          <div class="mode-switch" role="radiogroup" aria-label="${S.view.aria}">
            <label><input type="radio" name="mode" value="accesa" checked><span>${S.view.on}</span></label>
            <label><input type="radio" name="mode" value="spenta"><span>${S.view.off}</span></label>
          </div>
          <div class="mode-switch" role="radiogroup" aria-label="${S.diffuser.aria}">
            <label><input type="radio" name="diffuser" value="on" checked><span>${S.diffuser.on}</span></label>
            <label><input type="radio" name="diffuser" value="off"><span>${S.diffuser.off}</span></label>
          </div>
          <button type="button" class="stage-chip" id="wall-cycle" data-wall="plain">${WALL_ICON}<span>${S.wall.label}</span></button>
          <button type="button" class="stage-chip" id="scale-cycle" data-scale="none" aria-pressed="false">${SCALE_ICON}<span>${S.scale.label}</span></button>
        </div>
        <div class="stage-power">
          <a id="preview-supply" href="parts.html" target="_blank" rel="noopener" hidden></a>
        </div>
      </div>
    </div>
    <section class="sheet" aria-label="${S.sheet.aria}">
      <header class="sheet-bar">
        <h2 id="sheet-title">${S.sheet.configure}</h2>
        <button type="button" id="sheet-close">${S.sheet.done}</button>
      </header>
      <div class="sheet-body">
        <div class="pane" data-pane="text" hidden>
          <input name="text" value="Ciao" dir="auto" autocomplete="off" aria-label="${S.textAria}">
          <div class="tracking" id="tracking">
            <p class="tech-note">${S.tracking.label}</p>
            <div class="height-step">
              <button type="button" data-tracking-step="-1" aria-label="${S.tracking.down}">−</button>
              <span class="unit-field">
                <input name="tracking" type="number" min="${TRACKING_MIN}" max="${TRACKING_MAX}" step="1" value="0" autocomplete="off" aria-label="${S.tracking.aria}">
                <span>%</span>
              </span>
              <button type="button" data-tracking-step="1" aria-label="${S.tracking.up}">+</button>
            </div>
            <p id="tracking-note" class="tech-note" hidden>${S.tracking.joined}</p>
          </div>
        </div>
        <div class="pane" data-pane="font" hidden>
          <div class="font-row" id="fonts-latin">${latinCards}</div>
          <h3 class="pane-title" id="fonts-scripts-title">${S.font.otherScripts}</h3>
          <div class="font-row" id="fonts-scripts">${scriptCards}</div>
          <details class="font-away" id="fonts-away" hidden>
            <summary></summary>
            <div class="font-row" id="fonts-lacking"></div>
          </details>
          <select name="fontId" hidden>${fontOptions}</select>
        </div>
        <div class="pane" data-pane="size" hidden>
          <p class="tech-note">${S.size.letter}</p>
          <div class="sizes">${sizeChips}</div>
          <div class="height-step">
            <button type="button" data-height-step="-10" aria-label="${S.heightStepDown}">−</button>
            <span class="unit-field">
              <input name="heightCm" type="number" inputmode="decimal" min="${HEIGHT_MIN_MM / 10}" max="${HEIGHT_MAX_MM / 10}" step="0.1" value="12" autocomplete="off" aria-label="${S.heightAria}">
              <span>cm</span>
            </span>
            <input name="heightMm" type="number" min="${HEIGHT_MIN_MM}" max="${HEIGHT_MAX_MM}" value="120" hidden>
            <button type="button" data-height-step="10" aria-label="${S.heightStepUp}">+</button>
          </div>
          <p id="size-overall" class="tech-note" hidden></p>
        </div>
        <div class="pane" data-pane="color" hidden>
          <div class="color-now">
            <button type="button" class="swatch" id="color-current" aria-expanded="false" aria-controls="color-choices"></button>
            <span>${S.color.change}</span>
          </div>
          <div class="swatches" id="color-choices" hidden>
            ${swatches}
            <label class="swatch color-free" title="${S.color.free}"><input type="color" name="color" value="${DEFAULT_COLOR}" aria-label="${S.color.free}"></label>
          </div>
          <div class="choice effects" role="radiogroup" aria-label="${S.color.effectAria}">
            ${EFFECTS.map(([value, , label], i) => `<label><input type="radio" name="effect" value="${value}"${i === 0 ? ' checked' : ''}><span>${label}</span></label>`).join('')}
          </div>
          <p class="tech-note">${S.color.effectNote}</p>
        </div>
        <div class="pane" data-pane="image" hidden>
          <label class="image-drop">
            <span>${S.image.upload}</span>
            <small>${S.image.hint}</small>
            <input name="image" type="file" accept=".svg,image/svg+xml,.png,.jpg,.jpeg,image/png,image/jpeg">
          </label>
          <label class="field" data-source="trace" hidden>${S.image.trace}
            <select name="trace">
              <option value="centerline" selected>${S.image.centerline}</option>
              <option value="outline">${S.image.outline}</option>
            </select>
          </label>
          <label class="field" data-source="raster" hidden>${S.image.threshold}
            <input name="threshold" type="range" min="0" max="255" step="1" value="128">
            <span id="threshold-value">128</span>
          </label>
          <label data-source="raster" hidden><input name="invert" type="checkbox"> ${S.image.invert}</label>
          <canvas id="threshold-preview" data-source="raster" hidden></canvas>
          <button type="button" id="back-to-text" data-source="trace" hidden>${S.image.backToText}</button>
        </div>
        <div class="pane" data-pane="plate" hidden>
          <div class="choice plate-material" role="radiogroup" aria-label="${S.plate.materialAria}">
            <label><input type="radio" name="plateMaterial" value="none" checked><span>${S.plate.none}</span></label>
            ${(Object.keys(PLATE_MATERIALS) as PlateMaterial[]).map((id) => `<label><input type="radio" name="plateMaterial" value="${id}"><span>${PLATE_MATERIALS[id].label} · ${PLATE_MATERIALS[id].thicknessMm} mm</span></label>`).join('')}
          </div>
          <div class="choice plate-shape plate-option" role="radiogroup" aria-label="${S.plate.shapeAria}">
            ${PLATE_SHAPES.map((shape) => `<label><input type="radio" name="plateShape" value="${shape.value}"${shape.value === DEFAULT_PLATE.shape ? ' checked' : ''}><span>${shape.label}</span></label>`).join('')}
          </div>
          <label class="tech-field plate-option" data-focus="plateMargin">
            <span>${S.plate.margin}</span>
            <span class="tech-input">
              <input name="plateMarginMm" type="number" inputmode="decimal" min="${PLATE_MARGIN_MIN}" max="${PLATE_MARGIN_MAX}" step="1" value="${DEFAULT_PLATE.marginMm}">
              <span>mm</span>
            </span>
          </label>
          <label class="tech-field plate-option plate-corner" data-focus="plateCorner">
            <span>${S.plate.corner}</span>
            <span class="tech-input">
              <input name="plateCornerRMm" type="number" inputmode="decimal" min="${PLATE_CORNER_R_MIN}" max="${PLATE_CORNER_R_MAX}" step="1" value="${DEFAULT_PLATE.cornerRMm}">
              <span>mm</span>
            </span>
          </label>
          <p id="plate-size" class="tech-note" hidden></p>
          <h3 class="pane-title">${S.mount.title}</h3>
          <div class="choice mount-choice" role="group" aria-label="${S.mount.aria}">
            ${MOUNT_CHOICES.map((id) => `<label><input type="checkbox" name="mount" value="${id}"${DEFAULT_CUSTOMER.mount.includes(id) ? ' checked' : ''}><span>${S.mount.names[id]}</span></label>`).join('')}
          </div>
          <p id="mount-note" class="tech-note" hidden></p>
        </div>
        <div class="pane" data-pane="tech" hidden>
          <p class="tech-note">${S.tech.note}</p>
          <p id="parts-tech" class="tech-note">${S.parts.techLead} <a href="${S.parts.url}" target="_blank" rel="noopener">${S.parts.link}</a>. ${S.parts.tail}</p>
          ${techGroups}
          <div class="actions">
            <button type="button" id="tech-reset">${S.tech.reset}</button>
          </div>
        </div>
        <div class="pane" data-pane="more" hidden>
          <div class="actions">
            <button type="button" id="edit-paths" disabled>${S.more.editPaths}</button>
            <button type="button" id="restore-paths" disabled>${S.more.restorePaths}</button>
          </div>
          <div id="path-toolbar" hidden></div>
          <div class="actions design-actions">
            <button type="button" id="share-design" disabled>${S.more.share}</button>
            <button type="button" id="download-design" disabled>${S.more.downloadDesign}</button>
            <button type="button" id="load-design">${S.more.loadDesign}</button>
            <button type="button" id="new-design">${S.more.startOver}</button>
            <input type="file" id="design-file" accept=".json,application/json" hidden>
          </div>
          <p id="design-note" class="tech-note" role="status" hidden></p>
          <p class="about tech-note">
            <span>${S.brand.byline}</span> ·
            <a href="${S.brand.repo}" target="_blank" rel="noopener">${S.brand.contribute}</a> ·
            <a id="parts-more" href="${S.parts.url}" target="_blank" rel="noopener">${S.parts.more}</a> ·
            <span id="wled-brand">${S.wled.brandLead} <a href="${S.wled.url}" target="_blank" rel="noopener">${S.wled.name}</a></span>
          </p>
          <p id="privacy-note" class="tech-note">${S.brand.privacy}</p>
        </div>
        <div class="pane" data-pane="request" hidden>
          <dl id="summary"></dl>
          <label class="plug-pill" title="${S.plug.title(PLUGS[0]!.label)}">
            <span class="plug-icon">${PLUGS[0]!.icon}</span>
            <span class="plug-label">${S.plug.label}</span>
            <select name="plug" aria-label="${S.plug.aria}">
              ${PLUGS.map((plug) => `<option value="${plug.value}">${plug.short}</option>`).join('')}
            </select>
          </label>
          <section id="price" aria-labelledby="price-title" hidden>
            <h3 id="price-title">${S.price.title}</h3>
            <dl id="price-lines"></dl>
            <p class="tech-note">${S.price.note}</p>
            <p id="parts-price" class="tech-note">${S.parts.priceLead} <a href="${S.parts.url}" target="_blank" rel="noopener">${S.parts.link}</a>. ${S.parts.tail}</p>
          </section>
          <p id="wled-note" class="tech-note">${S.wled.noteLead} <a href="${S.wled.url}" target="_blank" rel="noopener">${S.wled.name}</a>, ${S.wled.note}</p>
          <p id="blocked-reason" hidden></p>
          <p id="request-note" class="tech-note"${SHOP ? '' : ' hidden'}>${S.order.next}</p>
          <div class="request-actions">
            <button type="button" id="submit-order"${SHOP ? '' : ' hidden'}>${S.order.send}</button>
            ${CUSTOMER_STL_DOWNLOAD ? `<button type="button" id="download-stl" disabled>${S.generating}</button>` : ''}
            <p id="request-stats" class="tech-note" hidden></p>
            ${SUPPORT_URL ? `<p id="support-note" class="tech-note">${S.support.lead} <a href="${SUPPORT_URL}" target="_blank" rel="noopener">${S.support.link}</a>: ${S.support.sizes}</p>` : ''}
          </div>
        </div>
      </div>
    </section>
    <nav class="dock" aria-label="${S.sheet.aria}">
      ${tools.map(([id, label]) => `<button type="button" data-tool="${id}" aria-pressed="false">${ICONS[id]}<span>${label}</span></button>`).join('')}
    </nav>
  </div>
`;

const shell = document.querySelector<HTMLElement>('.shell')!;
const sheetTitle = document.querySelector<HTMLElement>('#sheet-title')!;
const sheetClose = document.querySelector<HTMLButtonElement>('#sheet-close')!;
const openRequest = document.querySelector<HTMLButtonElement>('#open-request')!;
const stage = document.querySelector<HTMLElement>('#stage')!;
const status = document.querySelector<HTMLElement>('#preview-status')!;
const supply = document.querySelector<HTMLAnchorElement>('#preview-supply')!;
// Rotates the phone screen. Orientation lock exists only where the browser grants it
// (Chrome on Android, in full screen): elsewhere, iPhone included, the button is not shown.
const rotateButton = document.querySelector<HTMLButtonElement>('#rotate-screen')!;
type LockableOrientation = ScreenOrientation & { lock?: (orientation: 'portrait' | 'landscape') => Promise<void> };
const orientation = (typeof screen !== 'undefined' ? screen.orientation : undefined) as LockableOrientation | undefined;
if (orientation && typeof orientation.lock === 'function' && typeof document.documentElement.requestFullscreen === 'function') {
  rotateButton.hidden = false;
  let rotated = false;
  const release = (): void => {
    rotated = false;
    orientation.unlock();
    if (document.fullscreenElement) void document.exitFullscreen();
  };
  rotateButton.addEventListener('click', () => {
    if (rotated) return release();
    const target = orientation.type.startsWith('landscape') ? 'portrait' : 'landscape';
    void (async () => {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
        await orientation.lock!(target);
        rotated = true;
      } catch {
        // The browser refuses the lock: it goes back as it was and the button disappears.
        if (document.fullscreenElement) void document.exitFullscreen();
        rotateButton.hidden = true;
      }
    })();
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && rotated) release();
  });
}
const plugInput = document.querySelector<HTMLSelectElement>('select[name="plug"]')!;
const mountNote = document.querySelector<HTMLElement>('#mount-note')!;
const plugPill = document.querySelector<HTMLElement>('.plug-pill')!;
const plugIcon = document.querySelector<HTMLElement>('.plug-icon')!;

/** Drawing and title of the pill follow the chosen plug. */
function syncPlug(): void {
  const plug = plugOf(plugInput.value);
  plugIcon.innerHTML = plug.icon;
  plugPill.title = S.plug.title(plug.label);
}
plugInput.addEventListener('change', () => {
  syncPlug();
  if (shell.dataset.sheet === 'request') renderSummary();
});
const editButton = document.querySelector<HTMLButtonElement>('#edit-paths')!;
const restoreButton = document.querySelector<HTMLButtonElement>('#restore-paths')!;
const submitButton = document.querySelector<HTMLButtonElement>('#submit-order')!;
const downloadButton = document.querySelector<HTMLButtonElement>('#download-stl');
const blockedReason = document.querySelector<HTMLElement>('#blocked-reason')!;
const summary = document.querySelector<HTMLElement>('#summary')!;
const priceBox = document.querySelector<HTMLElement>('#price')!;
const priceLines = document.querySelector<HTMLElement>('#price-lines')!;
const editorCanvas = document.querySelector<HTMLCanvasElement>('#path-editor')!;
const editorDone = document.querySelector<HTMLButtonElement>('#editor-done')!;
const editorToolbar = document.querySelector<HTMLElement>('#path-toolbar')!;
const textInput = document.querySelector<HTMLInputElement>('input[name="text"]')!;
const trackingBox = document.querySelector<HTMLElement>('#tracking')!;
const trackingInput = document.querySelector<HTMLInputElement>('input[name="tracking"]')!;
const trackingNote = document.querySelector<HTMLElement>('#tracking-note')!;
const fontInput = document.querySelector<HTMLSelectElement>('select[name="fontId"]')!;
const imageInput = document.querySelector<HTMLInputElement>('input[name="image"]')!;
// The height lives in millimetres, as in the order; the customer reads and types centimetres, like
// every other size of the page.
const heightInput = document.querySelector<HTMLInputElement>('input[name="heightMm"]')!;
const heightCmInput = document.querySelector<HTMLInputElement>('input[name="heightCm"]')!;
const wallInput = document.querySelector<HTMLInputElement>('input[name="wallMm"]')!;
const traceInput = document.querySelector<HTMLSelectElement>('select[name="trace"]')!;
const thresholdInput = document.querySelector<HTMLInputElement>('input[name="threshold"]')!;
const thresholdValue = document.querySelector<HTMLElement>('#threshold-value')!;
const invertInput = document.querySelector<HTMLInputElement>('input[name="invert"]')!;
const thresholdPreview = document.querySelector<HTMLCanvasElement>('#threshold-preview')!;
const backToText = document.querySelector<HTMLButtonElement>('#back-to-text')!;
const fontTool = document.querySelector<HTMLButtonElement>('[data-tool="font"]')!;
const color = document.querySelector<HTMLInputElement>('input[name="color"]')!;
const colorCurrent = document.querySelector<HTMLButtonElement>('#color-current')!;
const colorChoices = document.querySelector<HTMLElement>('#color-choices')!;
const desktop = window.matchMedia('(min-width: 900px)');
const dims = document.querySelector<HTMLElement>('#dims')!;
const dimW = document.querySelector<HTMLElement>('#dim-w')!;
const dimH = document.querySelector<HTMLElement>('#dim-h')!;
const sizeOverall = document.querySelector<HTMLElement>('#size-overall')!;

/** Footprint of the last generated sign, mm: the backdrop if there is one, otherwise the frame. */
let lastSize: { w: number; h: number } | null = null;
/** In how many pieces the last generated sign is printed (SPEC §14). 1: whole. */
let lastParts = 1;
/** Joints that fall on a lit channel: there the strip must be interrupted and resoldered. */
let lastJoins = 0;
/** Insert seats on the back of the last sign. */
let lastMountPoints = 0;
/** Strip pieces, jumpers and assembly minutes of the last sign. */
let lastAssembly = { pieces: 0, minutes: 0, jumpers: 0 };
/** Line-by-line price of the last generated sign; null until there is one, or without LEDs. */
let lastQuote: SignQuote | null = null;
/** Very close strokes: it does not block sending, but the customer reads it in the summary. */
let closeNote = '';
/** Note the customer closed with the ×: it stays hidden until its text changes or it goes away. */
let dismissedNote = '';

/** LED count bottom left, with the notes for the customer and a × to hide them. */
function showStatus(leds: string, note: string): void {
  if (!note) dismissedNote = '';
  if (!note || note === dismissedNote) {
    status.textContent = leds;
    return;
  }
  status.textContent = `${leds} ${note}`;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'status-close';
  close.title = S.status.dismiss;
  close.setAttribute('aria-label', S.status.dismiss);
  close.addEventListener('click', () => {
    dismissedNote = note;
    status.textContent = leds;
  });
  status.prepend(close);
}

function overallLabel(size: { w: number; h: number }): string {
  return `${cmLabel(size.w).replace(' cm', '')} × ${cmLabel(size.h)}`;
}

function showSize(size: { w: number; h: number } | null): void {
  lastSize = size;
  dims.hidden = !size;
  sizeOverall.hidden = !size;
  if (!size) return;
  dimW.textContent = S.size.width(cmLabel(size.w));
  dimH.textContent = S.size.height(cmLabel(size.h));
  sizeOverall.textContent =
    lastParts > 1 ? `${S.size.overall(overallLabel(size))} · ${S.size.parts(lastParts)}` : S.size.overall(overallLabel(size));
}

/**
 * The two arrows are as long as the sign looks on the screen and stand on its sides: the width
 * under the lower margin of the preview, the height against its right margin, with the measure
 * written above the arrow so that it never lies over the letters.
 */
const dimWBox = dimW.parentElement as HTMLElement;
const dimHBox = dimH.parentElement as HTMLElement;
function placeDims(): void {
  if (!dims.hidden) {
    const rect = scene.signRect();
    const stageW = dims.clientWidth;
    const stageH = dims.clientHeight;
    if (rect && stageW > 0 && stageH > 0) {
      const left = Math.max(8, Math.min(rect.left, stageW - 24));
      const right = Math.min(stageW - 8, Math.max(rect.right, left + 16));
      dimWBox.style.left = `${left}px`;
      dimWBox.style.right = 'auto';
      dimWBox.style.width = `${right - left}px`;
      const top = Math.max(8, Math.min(rect.top, stageH - 24));
      const bottom = Math.min(stageH - 8, Math.max(rect.bottom, top + 16));
      const label = dimH.offsetHeight + 5;
      dimHBox.style.top = `${Math.max(4, top - label)}px`;
      dimHBox.style.bottom = 'auto';
      (dimHBox.querySelector('.dim-line') as HTMLElement).style.height = `${bottom - top}px`;
    }
  }
  window.requestAnimationFrame(placeDims);
}

function outlineSize(outline: readonly (readonly [number, number][])[]): { w: number; h: number } | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const ring of outline) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX > minX && maxY > minY ? { w: maxX - minX, h: maxY - minY } : null;
}

let svgMarkup: string | null = null;
/** Image that came from a saved design: the normalized form of the order, without the original file. */
let loadedSource: SvgImageSource | RasterImageSource | null = null;
/** The last generated order: it is the one that is saved and shared (SPEC §12.6). */
let lastOrder: SignOrderV4 | null = null;
let svgName = 'image.svg';
let lastTool = 'text';
let blockReason = '';

interface RasterSession {
  name: string;
  luminance: Uint8Array;
  width: number;
  height: number;
  warnings: string[];
}

let raster: RasterSession | null = null;

function isDesktop(): boolean {
  return desktop.matches;
}

function imageMode(): boolean {
  return document.querySelector<HTMLInputElement>('input[name="sourceKind"][value="image"]')!.checked;
}

function traceMode(): TraceMode {
  return traceInput.value === 'outline' ? 'outline' : 'centerline';
}

/** How the customer hangs the sign, for the quote: any of the three together, or none. */
function mountOf(): MountChoice[] {
  return MOUNT_CHOICES.filter((id) => document.querySelector<HTMLInputElement>(`input[name="mount"][value="${id}"]`)?.checked === true);
}

function diffuserOn(): boolean {
  return document.querySelector<HTMLInputElement>('input[name="diffuser"][value="on"]')!.checked;
}

function effectOf(): LightEffect {
  const effect = document.querySelector<HTMLInputElement>('input[name="effect"]:checked');
  return (EFFECTS.find(([value]) => value === effect?.value) ?? EFFECTS[0]!)[1];
}

function sizePresetOf(heightMm: number): SizePreset | null {
  return SIZES.find((size) => size.heightMm === heightMm)?.id ?? null;
}

function customerOrder(source: OrderSource): SignOrderV4 {
  const heightMm = Number(heightInput.value);
  return {
    schemaVersion: ORDER_SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    pricingVersion: PRICING_VERSION,
    source,
    heightMm,
    sizePreset: sizePresetOf(heightMm),
    color: color.value,
    params: orderParams(),
    paths: edited?.paths ?? null,
    crossings: edited?.crossings ?? [],
    customer: { ...DEFAULT_CUSTOMER, effect: effectOf(), diffuser: diffuserOn(), mount: mountOf(), plug: plugOf(plugInput.value).value },
    plate: plateChoice(),
  };
}

function litOn(): boolean {
  return document.querySelector<HTMLInputElement>('input[name="mode"][value="accesa"]')!.checked;
}

function syncSourceFields(): void {
  const image = imageMode();
  const hasRaster = image && raster != null;
  const hasImage = image && (raster != null || svgMarkup != null);
  for (const el of document.querySelectorAll<HTMLElement>('[data-source]')) {
    const slot = el.dataset.source;
    const show = (slot === 'trace' && hasImage) || (slot === 'raster' && hasRaster);
    el.hidden = !show;
  }
  fontTool.classList.toggle('is-dimmed', image);
  trackingBox.hidden = image;
}

/** The letter spacing as the chosen font accepts it: whole percent, 0 for an image. */
function trackingNow(): number {
  const font = FONTS.find((entry) => entry.id === fontInput.value);
  if (!font || imageMode()) return 0;
  return Math.round(clampTracking(font, Number(trackingInput.value)));
}

/** Limits of the field for the chosen font; a value the font does not accept comes back inside them. */
function syncTracking(): void {
  const font = FONTS.find((entry) => entry.id === fontInput.value);
  const range = font ? trackingRange(font) : { min: TRACKING_MIN, max: TRACKING_MAX };
  trackingInput.min = String(range.min);
  trackingInput.max = String(range.max);
  trackingInput.value = String(trackingNow());
  trackingNote.hidden = !font?.joined;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tracking-step]')) {
    const next = trackingNow() + Number(button.dataset.trackingStep);
    button.disabled = next < range.min || next > range.max;
  }
}

function wallMm(): number {
  const n = Number(wallInput.value);
  if (!Number.isFinite(n)) return DEFAULT_PARAMS.WALL;
  return Math.min(WALL_MAX_MM, Math.max(WALL_MIN_MM, n));
}

const techNumberInputs = new Map<TechNumericKey, HTMLInputElement>(
  TECH_FIELDS.map((field) => [field.key, document.querySelector<HTMLInputElement>(`input[name="tech-${field.key}"]`)!]),
);
const techProfileInput = document.querySelector<HTMLSelectElement>('select[name="tech-EDGE_PROFILE"]')!;
const techDensityInput = document.querySelector<HTMLSelectElement>('select[name="tech-LED_PER_M"]')!;
const techVoltageInput = document.querySelector<HTMLSelectElement>('select[name="tech-STRIP_V"]')!;
const techControllerInput = document.querySelector<HTMLSelectElement>('select[name="tech-CONTROLLER_ID"]')!;
const techBoxInput = document.querySelector<HTMLSelectElement>('select[name="tech-BOX_ID"]')!;
const techStripInput = document.querySelector<HTMLSelectElement>('select[name="tech-STRIP_ID"]')!;
const stripFigure = document.querySelector<HTMLDivElement>('#strip-figure')!;
/** The drawing follows the menu: to be called after every change of strip, on restore too. */
function drawStrip(): void {
  stripFigure.innerHTML = stripSvg(stripProfileOf(techStripInput.value));
}
const boxLabels = new Map([...techBoxInput.options].map((o) => [o.value, o.textContent ?? '']));

/** Boxes that do not hold power supply and controller: "too small" in the menu. */
function markBoxes(fitting: readonly string[] | null): void {
  for (const option of techBoxInput.options) {
    const base = boxLabels.get(option.value) ?? option.textContent ?? '';
    const small = fitting !== null && BOXES.some((b) => b.id === option.value) && !fitting.includes(option.value);
    option.textContent = small ? `${base} — ${S.tech.tooSmall}` : base;
  }
}
const techReset = document.querySelector<HTMLButtonElement>('#tech-reset')!;

/** Overrides of the order: the frame from the bar, the rest from the Tech tool. */
/**
 * Parameters of the opened design that have no field in the page (a link or a file can carry any of
 * them: hinge limits, anchor grid…). They stay with the design until Reset or Start over, instead of
 * being lost at the first regeneration.
 */
let carriedParams: Partial<Params> = {};
const FIELD_PARAMS = new Set<string>([
  ...TECH_FIELDS.map((field) => field.key),
  'WALL',
  'EDGE_PROFILE',
  'LED_PER_M',
  'STRIP_V',
  'STRIP_ID',
  'CONTROLLER_ID',
  'BOX_ID',
]);
/** What the strip model sets without a field of its own: a new model takes them back. */
const STRIP_SET_PARAMS: readonly (keyof Params)[] = ['HINGE_PITCH', 'HINGE_MAX_DEG', 'CUT_PITCH'];

function carryParams(params: Partial<Params>): void {
  carriedParams = Object.fromEntries(Object.entries(params).filter(([key]) => !FIELD_PARAMS.has(key))) as Partial<Params>;
}

function orderParams(): Partial<Params> {
  const numbers: Partial<Record<TechNumericKey, string>> = {};
  for (const [key, input] of techNumberInputs) numbers[key] = input.value;
  return { ...carriedParams, WALL: wallMm(), ...techParams({ numbers, edgeProfile: techProfileInput.value, ledPerM: techDensityInput.value, stripV: techVoltageInput.value, controller: techControllerInput.value, box: techBoxInput.value, strip: techStripInput.value }) };
}

const plateMarginInput = document.querySelector<HTMLInputElement>('input[name="plateMarginMm"]')!;
const plateCornerInput = document.querySelector<HTMLInputElement>('input[name="plateCornerRMm"]')!;
const plateSize = document.querySelector<HTMLElement>('#plate-size')!;

/** Chosen backdrop (SPEC §13). `null`: no backdrop. */
function plateChoice(): PlateChoice | null {
  const material = document.querySelector<HTMLInputElement>('input[name="plateMaterial"]:checked')?.value ?? 'none';
  if (!(material in PLATE_MATERIALS)) return null;
  const shape = (document.querySelector<HTMLInputElement>('input[name="plateShape"]:checked')?.value ?? DEFAULT_PLATE.shape) as PlateShape;
  return {
    shape,
    material: material as PlateMaterial,
    marginMm: clampMargin(Number(plateMarginInput.value)),
    cornerRMm: clampCornerR(Number(plateCornerInput.value)),
  };
}

function syncPlateFields(): void {
  const plate = plateChoice();
  for (const el of document.querySelectorAll<HTMLElement>('.plate-option')) el.classList.toggle('is-dimmed', !plate);
  for (const input of document.querySelectorAll<HTMLInputElement>('.plate-option input')) input.disabled = !plate;
  // The radius applies only to the rectangle: the pill has half the short side, the contoured one follows the sign.
  document.querySelector<HTMLElement>('.plate-corner')!.hidden = plate !== null && plate.shape !== 'rect';
  if (!plate) plateSize.hidden = true;
}

function cmLabel(mm: number): string {
  const cm = Math.round((mm / 10) * 10) / 10;
  return `${Number.isInteger(cm) ? String(cm) : cm.toFixed(1)} cm`;
}

function applyNeon(hex: string): void {
  colorCurrent.style.background = hex;
  colorCurrent.setAttribute('aria-label', S.color.current(hex));
  for (const swatch of document.querySelectorAll<HTMLButtonElement>('.swatch')) {
    swatch.setAttribute('aria-pressed', swatch.dataset.color?.toLowerCase() === hex.toLowerCase() ? 'true' : 'false');
  }
}

function syncFontSamples(): void {
  const sample = textInput.value.trim() || 'Ciao';
  for (const card of document.querySelectorAll<HTMLButtonElement>('.font-card')) {
    // CJK fonts are not downloaded until they are chosen: their thumbnail stays the name of the
    // script, not the typed text, which would come out in the system font. Cyrillic too keeps
    // its sample: it is the thumbnail that says that font has those letters.
    const el = card.querySelector<HTMLElement>('.font-sample');
    if (el) el.textContent = card.dataset.sample ?? sample;
    card.setAttribute('aria-pressed', card.dataset.font === fontInput.value ? 'true' : 'false');
  }
  void markLackingFonts(sample);
}

let lackingRun = 0;
/**
 * A font that lacks a letter of the text says so on its card, and its thumbnail leaves the letter
 * out as the sign will: otherwise the browser would draw it in another font, as if it were there.
 */
async function markLackingFonts(text: string): Promise<void> {
  const run = ++lackingRun;
  for (const card of document.querySelectorAll<HTMLButtonElement>('.font-card')) {
    const font = FONTS.find((entry) => entry.id === card.dataset.font);
    const el = card.querySelector<HTMLElement>('.font-sample');
    const note = card.querySelector<HTMLElement>('.font-lacks');
    if (!font || !el || !note) continue;
    let missing: string[] = [];
    // Plain letters are in every font; `lazy` files are not downloaded just to check.
    if (!plainText(text) && !font.lazy) {
      try {
        missing = await missingLetters(font.id, text);
      } catch {
        // Without the file there is nothing to say: the generator will.
      }
      if (run !== lackingRun) return;
    }
    const left = Array.from(text).filter((ch) => !missing.includes(ch)).join('').trim();
    note.hidden = missing.length === 0;
    note.textContent = missing.length === 0 ? '' : left ? S.font.lacks(missing) : S.font.lacksAll;
    card.classList.toggle('font-card--lacking', missing.length > 0);
    if (!card.dataset.sample) el.textContent = left || '\u2014';
    // A card with its own sample (another script) keeps it, and the note is enough; but when the text
    // is in a script the font has in full, the card shows the text: Greek typed, Greek on Comfortaa.
    else el.textContent = beyondLatin(text) && !font.lazy && missing.length === 0 ? text : card.dataset.sample;
  }
  placeFontCards();
}

/**
 * Every card in its group, in the order of the registry; the fonts that cannot write the text go
 * together in a closed row at the bottom, so that with a Greek or a Thai text the choice is the few
 * fonts that have it and not fifteen cards that say they do not. The chosen font stays in view.
 */
function placeFontCards(): void {
  const latin = document.querySelector<HTMLElement>('#fonts-latin')!;
  const scripts = document.querySelector<HTMLElement>('#fonts-scripts')!;
  const away = document.querySelector<HTMLDetailsElement>('#fonts-away')!;
  const lacking = document.querySelector<HTMLElement>('#fonts-lacking')!;
  for (const font of FONTS) {
    const card = document.querySelector<HTMLElement>(`.font-card[data-font="${font.id}"]`);
    if (!card) continue;
    const aside = card.classList.contains('font-card--lacking') && font.id !== fontInput.value;
    (aside ? lacking : font.script ? scripts : latin).append(card);
  }
  away.hidden = lacking.childElementCount === 0;
  away.querySelector('summary')!.textContent = S.font.away(lacking.childElementCount);
  latin.hidden = latin.childElementCount === 0;
  scripts.hidden = scripts.childElementCount === 0;
  document.querySelector<HTMLElement>('#fonts-scripts-title')!.hidden = scripts.hidden;
}

/** After a note about missing letters: the name of a font that has them all, if there is one. */
async function fontHint(text: string, fontId: string): Promise<string> {
  try {
    const better = await fontWithAll(text, fontId);
    return better ? ` ${S.status.tryFont(better.name)}` : '';
  } catch {
    return '';
  }
}

function syncSizeChips(): void {
  const mm = Number(heightInput.value);
  if (Number.isFinite(mm)) heightCmInput.value = String(Math.round(mm) / 10);
  for (const chip of document.querySelectorAll<HTMLButtonElement>('.size-chip')) {
    chip.setAttribute('aria-pressed', Number(chip.dataset.size) === mm ? 'true' : 'false');
  }
}

/** Rows of the summary: the customer sees them and, with "Send request", the shop receives them. */
function detailRows(): [string, string][] {
  const effect = document.querySelector<HTMLInputElement>('input[name="effect"]:checked');
  const rows: [string, string][] = [];
  const t = S.summary;
  if (imageMode()) rows.push([t.image, fileLabel() || '—']);
  else {
    const font = FONTS.find((entry) => entry.id === fontInput.value);
    rows.push([t.text, textInput.value], [t.font, font?.name ?? fontInput.value]);
    if (trackingNow() !== 0) rows.push([S.tracking.summary, S.tracking.value(trackingNow())]);
  }
  const mm = Number(heightInput.value);
  rows.push(
    [t.size, lastSize ? overallLabel(lastSize) : '…'],
    [t.letter, Number.isFinite(mm) ? cmLabel(mm) : ''],
    [
      t.print,
      lastParts > 1
        ? [
            t.printParts(lastParts, resolveParams(orderParams()).BED_W, resolveParams(orderParams()).BED_H),
            ...(lastJoins > 0 ? [t.printJoins(lastJoins)] : []),
          ].join(' · ')
        : t.printOne,
    ],
    [t.assembly, t.assemblyValue(lastAssembly.pieces, lastAssembly.minutes, lastAssembly.jumpers)],
    ...(closeNote ? [[t.warning, closeNote] as [string, string]] : []),
    [t.color, color.value],
    [t.effect, (EFFECTS.find(([value]) => value === effect?.value) ?? EFFECTS[0]!)[2]],
    [t.diffuser, diffuserOn() ? t.yes : t.no],
    [t.frame, `${wallMm().toFixed(1)} mm`],
  );
  const plate = plateChoice();
  rows.push([
    t.plate,
    plate
      ? t.plateValue(
          PLATE_SHAPES.find((shape) => shape.value === plate.shape)?.label ?? plate.shape,
          PLATE_MATERIALS[plate.material].label,
          plate.marginMm,
        )
      : S.plate.none,
  ]);
  const overrides = orderParams();
  for (const field of TECH_FIELDS) {
    const value = overrides[field.key];
    if (value !== undefined) rows.push([field.label, `${value} ${field.unit}`]);
  }
  if (overrides.LED_PER_M) rows.push([t.density, `${overrides.LED_PER_M} LED/m`]);
  const controller = controllerOf(overrides.CONTROLLER_ID);
  rows.push([t.controller, `${controller.name} (${controller.model})`]);
  rows.push([t.mount, S.mount.value(mountOf().map((id) => S.mount.names[id]), lastMountPoints)]);
  rows.push([t.plug, t.plugValue(plugOf(plugInput.value).label)]);
  if (lastPower) {
    const model = lastPower.supply;
    rows.push([
      t.supply,
      model
        ? S.supply.value(model.model, lastPower.voltageV, model.amps, lastPower.supplyA)
        : S.supply.bare(lastPower.voltageV, lastPower.supplyA),
    ]);
    const box = lastPower.box;
    rows.push([t.box, box ? t.boxValue(`${box.brand} ${box.model}`, box.innerMm.join(' × '), box.auto) : t.noBox]);
    for (const warning of customerMessages(lastPower.warnings)) rows.push([t.warning, warning]);
  }
  if (overrides.EDGE_PROFILE) {
    rows.push([t.profile, EDGE_PROFILES.find((p) => p.value === overrides.EDGE_PROFILE)?.label ?? overrides.EDGE_PROFILE]);
  }
  return rows;
}

/**
 * Line-by-line price (SPEC §12.5): lines at zero do not appear; the total and the estimated
 * shipping close the list. Empty without a shop: without "Send request" there is nothing to pay.
 */
function priceRows(): { label: string; value: string; total?: boolean }[] {
  const quote = lastQuote;
  if (!SHOP || !quote) return [];
  const t = S.price;
  const rows: { label: string; value: string; total?: boolean }[] = [];
  for (const line of quote.breakdown) {
    const unpricedStrip = line.id === 'strip' && !quote.stripPriced;
    if (line.amount === 0 && !unpricedStrip) continue;
    const label =
      line.id === 'strip'
        ? t.lines.strip(quote.stripM.toFixed(2))
        : line.id === 'segments'
          ? t.lines.segments(quote.assemblyMin)
          : line.id === 'margin'
            ? t.lines.margin(Math.round((MARGIN - 1) * 100))
            : (t.lines[line.id as 'controller' | 'print' | 'joints' | 'supply' | 'box' | 'plate' | 'rounding' | 'minimum'] ?? line.label);
    rows.push({ label, value: unpricedStrip ? t.toQuote : t.eur(line.amount) });
  }
  rows.push({ label: quote.stripPriced ? t.total : t.totalNoStrip, value: t.eur(quote.total), total: true });
  rows.push({ label: t.shipping, value: t.eur(quote.shipping) });
  return rows;
}

function renderSummary(): void {
  summary.replaceChildren();
  for (const [term, detail] of detailRows()) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = detail;
    summary.append(dt, dd);
  }
  const lines = priceRows();
  priceBox.hidden = lines.length === 0;
  priceLines.replaceChildren();
  for (const line of lines) {
    const dt = document.createElement('dt');
    dt.textContent = line.label;
    const dd = document.createElement('dd');
    dd.textContent = line.value;
    if (line.total) {
      dt.className = 'price-total';
      dd.className = 'price-total';
    }
    priceLines.append(dt, dd);
  }
}

/** Rows the shop receives with "Send request": the summary, as it is on screen. */
function summaryRows(): [string, string][] {
  return detailRows();
}

/**
 * The estimate for the shop (SPEC §12.7): the same lines as the panel, each with the detail of what
 * it is (model, metres, minutes). null without a shop or without a sign with LEDs.
 */
function quotePayload(): StoredQuote | null {
  const quote = lastQuote;
  if (!SHOP || !quote) return null;
  const params = resolveParams(orderParams());
  const controller = controllerOf(params.CONTROLLER_ID);
  const t = S.price;
  const supply = lastPower?.supply;
  const box = lastPower?.box;
  const plate = plateChoice();
  const details: Record<string, string> = {
    controller: `${controller.name} (${controller.model})`,
    strip: t.detail.strip(stripProfileOf(params.STRIP_ID).name, quote.stripM.toFixed(2)),
    print: t.detail.print(lastParts),
    segments: S.summary.assemblyValue(lastAssembly.pieces, lastAssembly.minutes, lastAssembly.jumpers),
    supply: supply ? supply.model : '',
    box: box ? `${box.brand} ${box.model}` : '',
    plate: plate ? `${PLATE_MATERIALS[plate.material].label}${lastSize ? ` · ${overallLabel(lastSize)}` : ''}` : '',
    margin: t.detail.margin(Math.round((MARGIN - 1) * 100)),
  };
  const labels: Record<string, string> = {
    controller: t.lines.controller,
    strip: t.plain.strip,
    print: t.lines.print,
    segments: t.plain.segments,
    joints: t.lines.joints,
    supply: t.lines.supply,
    box: t.lines.box,
    plate: t.lines.plate,
    margin: t.plain.margin,
    rounding: t.lines.rounding,
    minimum: t.lines.minimum,
  };
  const lines = quote.breakdown
    .filter((line) => line.amount !== 0 || (line.id === 'strip' && !quote.stripPriced))
    .map((line) => ({
      id: line.id,
      label: labels[line.id] ?? line.label,
      detail: details[line.id] ?? '',
      amount: line.id === 'strip' && !quote.stripPriced ? null : line.amount,
    }));
  return { pricingVersion: PRICING_VERSION, complete: quote.stripPriced, lines, total: quote.total, shipping: quote.shipping };
}

// All the tools are in a single sheet, one below the other, each in a collapsible
// section (SPEC §12.2). The bar on the right is the index: it goes to the section and opens it.
const sheetBody = document.querySelector<HTMLElement>('.sheet-body')!;
const sectionsBox = document.createElement('div');
sectionsBox.className = 'sections';
const sections = new Map<string, HTMLDetailsElement>();
const OPEN_AT_START = new Set(['text', 'font', 'size']);
for (const [id] of tools) {
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${id}"]`)!;
  const details = document.createElement('details');
  details.className = 'section';
  details.dataset.section = id;
  // The three everyone uses are open; the others open from their title or from the bar.
  details.open = OPEN_AT_START.has(id);
  const summaryEl = document.createElement('summary');
  summaryEl.textContent = TITLES[id] ?? id;
  pane.hidden = false;
  details.append(summaryEl, pane);
  sectionsBox.append(details);
  sections.set(id, details);
}
sheetBody.prepend(sectionsBox);
const requestPane = document.querySelector<HTMLElement>('.pane[data-pane="request"]')!;

function markTool(tool: string | null): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.setAttribute('aria-pressed', button.dataset.tool === tool ? 'true' : 'false');
  }
}

/** The section on top of the sheet: it is the one highlighted in the bar. */
function sectionInView(): string | null {
  const top = sheetBody.getBoundingClientRect().top + 8;
  let current: string | null = null;
  for (const [id, details] of sections) {
    if (details.getBoundingClientRect().top <= top) current = id;
  }
  return current ?? tools[0][0];
}

let jumping = false;
function scrollToSection(details: HTMLElement): void {
  const offset = details.getBoundingClientRect().top - sheetBody.getBoundingClientRect().top + sheetBody.scrollTop;
  jumping = true;
  sheetBody.scrollTo({ top: Math.max(0, offset - 4), behavior: 'auto' });
  window.requestAnimationFrame(() => {
    jumping = false;
  });
}

sheetBody.addEventListener('scroll', () => {
  if (jumping || shell.dataset.sheet !== 'config') return;
  const id = sectionInView();
  if (id) {
    lastTool = id;
    markTool(id);
  }
});

function openSheet(pane: string): void {
  const config = pane !== 'request';
  shell.dataset.sheet = config ? 'config' : 'request';
  sheetTitle.textContent = config ? S.sheet.configure : S.sheet.request;
  sectionsBox.hidden = !config;
  requestPane.hidden = config;
  openRequest.setAttribute('aria-pressed', config ? 'false' : 'true');
  if (!config) {
    markTool(null);
    sheetBody.scrollTop = 0;
    renderSummary();
    showStats();
    trackOnce('order', orderSnapshot);
    return;
  }
  const details = sections.get(pane);
  if (details) {
    details.open = true;
    scrollToSection(details);
  }
  lastTool = pane;
  markTool(pane);
}

const requestStats = document.querySelector<HTMLElement>('#request-stats')!;
let statsAsked = false;
/**
 * Counter (SPEC §14): the totals are requested once, at the first opening of the Order panel. If
 * the endpoint is not there, does not answer or the numbers are under the threshold, the row stays hidden.
 */
function showStats(): void {
  if (statsAsked) return;
  statsAsked = true;
  void (async () => {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}api/stats`);
      if (!response.ok) return;
      const line = statsLine((await response.json()) as { downloads?: unknown; requests?: unknown } | null, STATS_MIN_SHOWN, S.order.stats);
      if (!line) return;
      requestStats.textContent = line;
      requestStats.hidden = false;
    } catch {
      // No counter: the row does not appear.
    }
  })();
}

/** One event per click on "Download STL", even when there is more than one file. Never personal data. */
function countDownload(): void {
  track([{ type: 'stl' }]);
}

/**
 * What is on the page the first time the Order panel opens (SPEC §14bis): text or image, the font,
 * the backdrop and the mountings. Ids only: never the text of the sign.
 */
function orderSnapshot(): UsageEvent[] {
  const image = imageMode();
  const mounts = mountOf();
  return [
    { type: 'order' },
    { type: 'source', detail: image ? 'image' : 'text' },
    ...(image ? [] : [{ type: 'font' as const, detail: fontInput.value }]),
    { type: 'plate', detail: plateChoice()?.material ?? 'none' },
    ...(mounts.length ? mounts.map((id) => ({ type: 'mount' as const, detail: id })) : [{ type: 'mount' as const, detail: 'none' }]),
  ];
}

function closeSheet(): void {
  if (isDesktop()) {
    openSheet(lastTool || 'text');
    return;
  }
  shell.dataset.sheet = '';
  markTool(null);
  openRequest.setAttribute('aria-pressed', 'false');
  clearTechFocus();
}

function toggleSheet(pane: string): void {
  const config = pane !== 'request';
  const showing = config ? shell.dataset.sheet === 'config' && lastTool === pane : shell.dataset.sheet === 'request';
  if (!isDesktop() && showing) {
    closeSheet();
    return;
  }
  openSheet(pane);
}

function selectKind(kind: 'text' | 'image'): void {
  const input = document.querySelector<HTMLInputElement>(`input[name="sourceKind"][value="${kind}"]`);
  if (!input || input.checked) return;
  input.checked = true;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

// Dark grey: the neon stays lit on the background, and the black frame and backdrops stand out (SPEC §12.2).
const STAGE_BACKGROUND = 0x5c5c62;
const scene = mountSignScene(stage, { background: STAGE_BACKGROUND });
const generator = createGenerator();
applyNeon(color.value);
scene.setColor(color.value);
scene.setMode('accesa');
scene.setEffect('fisso');

let previewDiffuser = true;

// Wall and scale reference: looks of the preview, remembered in this browser. They are not part of the
// design: not in the order, not in the shared link, not in the product photo.
const WALL_KEY = 'ciao-wall';
const SCALE_KEY = 'ciao-scale';

function recall(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Without browser storage the choice lasts for this visit: that is fine.
  }
}

const wallButton = document.querySelector<HTMLButtonElement>('#wall-cycle')!;
const scaleButton = document.querySelector<HTMLButtonElement>('#scale-cycle')!;
let wallStyle: WallStyle = parseWallStyle(recall(WALL_KEY));
let scaleReference: ScaleReference = parseScaleReference(recall(SCALE_KEY));

function showWall(animate: boolean): void {
  scene.setWall(wallStyle, animate);
  wallButton.dataset.wall = wallStyle;
  const label = S.wall.aria(S.wall.names[wallStyle]);
  wallButton.title = label;
  wallButton.setAttribute('aria-label', label);
}

function showScaleReference(): void {
  scene.setReference(scaleReference);
  scaleButton.dataset.scale = scaleReference;
  scaleButton.setAttribute('aria-pressed', scaleReference === 'none' ? 'false' : 'true');
  const label = S.scale.aria(S.scale.names[scaleReference]);
  scaleButton.title = label;
  scaleButton.setAttribute('aria-label', label);
}

showWall(false);
showScaleReference();
wallButton.addEventListener('click', () => {
  wallStyle = nextWallStyle(wallStyle);
  remember(WALL_KEY, wallStyle);
  showWall(true);
});
scaleButton.addEventListener('click', () => {
  scaleReference = nextScaleReference(scaleReference);
  remember(SCALE_KEY, scaleReference);
  showScaleReference();
});

// Pointing at a Tech parameter (mouse over it, or focus in its field: on a phone, a tap) highlights
// in the preview what it refers to (SPEC §12.2). The mouse wins over the field being edited.
let hoverFocus: TechFocus | null = null;
let fieldFocus: TechFocus | null = null;

function showTechFocus(): void {
  const focus = hoverFocus ?? fieldFocus;
  scene.setFocus(focus);
  stage.dataset.focus = focus ?? '';
}

/** The openings in the channel floor, as rings for the preview: the connector openings at the ends of the strip pieces. */
function holeMarkers(
  result: {
    slots: readonly { points: readonly (readonly [number, number])[]; d?: number }[];
    pathHoles: readonly { x: number; y: number; d: number }[];
  },
  z: number,
): SignMarker[] {
  const markers: SignMarker[] = [];
  for (const slot of result.slots) {
    if (slot.points.length === 0) continue;
    let x = 0;
    let y = 0;
    for (const p of slot.points) {
      x += p[0];
      y += p[1];
    }
    x /= slot.points.length;
    y /= slot.points.length;
    // A slot that is not round is ringed at its farthest corner.
    const reach = Math.max(...slot.points.map((p) => Math.hypot(p[0] - x, p[1] - y)));
    markers.push({ kind: 'end', x, y, z, r: slot.d !== undefined ? slot.d / 2 : reach });
  }
  for (const hole of result.pathHoles) markers.push({ kind: 'path', x: hole.x, y: hole.y, z, r: hole.d / 2 });
  return markers;
}

function clearTechFocus(): void {
  hoverFocus = null;
  fieldFocus = null;
  showTechFocus();
}

for (const field of document.querySelectorAll<HTMLElement>('.tech-field[data-focus]')) {
  const focus = field.dataset.focus as TechFocus;
  field.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    hoverFocus = focus;
    showTechFocus();
  });
  field.addEventListener('pointerleave', () => {
    if (hoverFocus === null) return;
    hoverFocus = null;
    showTechFocus();
  });
  field.addEventListener('focusin', () => {
    fieldFocus = focus;
    showTechFocus();
  });
  field.addEventListener('focusout', () => {
    fieldFocus = null;
    showTechFocus();
  });
}

function applyPreviewMode(): void {
  const on = diffuserOn();
  const mode: PreviewMode = on ? (litOn() ? 'accesa' : 'spenta') : 'senza diffusore';
  scene.setMode(mode);
  if (on === previewDiffuser) return;
  previewDiffuser = on;
  void showSign();
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
  input.addEventListener('change', () => {
    if (input.checked) applyPreviewMode();
  });
}
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="diffuser"]')) {
  input.addEventListener('change', () => {
    if (input.checked) applyPreviewMode();
  });
}
color.addEventListener('input', () => {
  applyNeon(color.value);
  scene.setColor(color.value);
});
for (const swatch of document.querySelectorAll<HTMLButtonElement>('.swatch')) {
  swatch.addEventListener('click', () => {
    const hex = swatch.dataset.color;
    if (!hex) return;
    color.value = hex;
    color.dispatchEvent(new Event('input', { bubbles: true }));
    showColorChoices(false);
  });
}
// The colour takes one dot; the choices open when it is touched and close once one is picked.
function showColorChoices(open: boolean): void {
  colorChoices.hidden = !open;
  colorCurrent.setAttribute('aria-expanded', open ? 'true' : 'false');
}
colorCurrent.addEventListener('click', () => showColorChoices(colorChoices.hasAttribute('hidden')));
// The system picker sends `input` while dragging and `change` when it closes.
color.addEventListener('change', () => showColorChoices(false));
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="effect"]')) {
  input.addEventListener('change', () => {
    if (input.checked) scene.setEffect((EFFECTS.find(([value]) => value === input.value) ?? EFFECTS[0]!)[0]);
  });
}

const DISCARD = S.discard;

let edited: { paths: OrderPath[]; crossings: OrderCrossing[] } | null = null;
let sourceSegments: EditSegment[] = [];
let editor: PathEditor | null = null;
let liveBlocked = false;
let workerBlocked = false;
let editEpoch = 0;
let heightAtEdit = Number(heightInput.value);
const sourceMemory = {
  text: textInput.value,
  font: fontInput.value,
  kind: 'text',
  tracking: trackingInput.value,
  trace: traceInput.value,
  threshold: thresholdInput.value,
  invert: invertInput.checked,
};

function blocksSubmit(warnings: readonly string[]): boolean {
  return warnings.some(
    (warning) =>
      warning.includes('curve too tight') || warning.includes('under the cut pitch'),
  );
}

function updateSubmit(): void {
  const blocked = liveBlocked || workerBlocked;
  submitButton.disabled = blocked;
  blockedReason.hidden = !blocked;
  blockedReason.textContent = blocked ? (liveBlocked ? S.editorBlocked : blockReason || S.order.blockedFallback) : '';
}

function rememberSource(): void {
  sourceMemory.text = textInput.value;
  sourceMemory.font = fontInput.value;
  sourceMemory.tracking = trackingInput.value;
  sourceMemory.kind = imageMode() ? 'image' : 'text';
  sourceMemory.trace = traceInput.value;
  sourceMemory.threshold = thresholdInput.value;
  sourceMemory.invert = invertInput.checked;
}

function revertSource(): void {
  textInput.value = sourceMemory.text;
  fontInput.value = sourceMemory.font;
  trackingInput.value = sourceMemory.tracking;
  syncTracking();
  traceInput.value = sourceMemory.trace;
  thresholdInput.value = sourceMemory.threshold;
  thresholdValue.textContent = sourceMemory.threshold;
  invertInput.checked = sourceMemory.invert;
  const kind = document.querySelector<HTMLInputElement>(`input[name="sourceKind"][value="${sourceMemory.kind}"]`);
  if (kind) kind.checked = true;
  syncSourceFields();
  syncFontSamples();
}

function dropEdits(): void {
  edited = null;
  editor?.close();
  editor = null;
  syncEditButton();
  liveBlocked = false;
  restoreButton.disabled = true;
  updateSubmit();
}

function keepOrDrop(changed: boolean): boolean {
  if (!edited || !changed) return true;
  if (!window.confirm(DISCARD)) {
    revertSource();
    return false;
  }
  dropEdits();
  rememberSource();
  return true;
}

let readyStl: ReadyStl | null = null;

/** What goes in the mounts archive: one head per kind, the sheet for the pegboard, a few lines of notes. */
function mountFiles(result: Pick<GenerateResult, 'mounts' | 'holes' | 'outline'>): ZipEntry[] {
  const points = result.holes.anchors;
  if (points.length === 0 || !result.mounts.grid) return [];
  const files: ZipEntry[] = result.mounts.heads.map((head) => ({
    name: `mount-${head.kind}.stl`,
    data: meshToStl(head.mesh, `mount ${head.kind}`),
  }));
  files.push({
    name: 'mounting-sheet-skadis.svg',
    data: mountMapSvg({
      outline: result.outline,
      points,
      offGrid: result.mounts.grid.offGrid,
      origin: result.mounts.grid.origin,
      grid: result.mounts.grid.grid,
      screwDrop: result.mounts.screwDrop,
    }),
  });
  files.push({ name: 'README.txt', data: mountNotes(points.length, result.mounts.screwDrop) });
  return files;
}

function clearStl(): void {
  readyStl = null;
  if (!downloadButton) return;
  downloadButton.disabled = true;
  downloadButton.textContent = S.generating;
  delete downloadButton.dataset.ready;
}

/** The result in flight is no longer the one asked for: the old mesh is not published. */
function invalidateStl(): void {
  request += 1;
  clearStl();
}

function saveStl(name: string, buffer: ArrayBuffer | string, type = 'model/stl'): void {
  const url = URL.createObjectURL(new Blob([buffer], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Recommended power supply and controller limits, from the last generation. */
let lastPower: {
  voltageV: number;
  supplyA: number;
  supply: BomSupply | null;
  box: BomBox | null;
  warnings: string[];
} | null = null;

/**
 * Pill bottom right, next to the plug: the model recommended from the catalogue, link to the
 * parts page. Red beyond the controller limits.
 */
function showSupply(
  bom: {
    assembly?: {
      supplyA?: number;
      voltageV?: number;
      supply?: BomSupply | null;
      box?: BomBox | null;
      boxWarnings?: string[];
      boxesThatFit?: string[];
      controllerWarnings?: string[];
    };
  } | null,
): void {
  const amps = bom?.assembly?.supplyA ?? 0;
  if (!(amps > 0)) {
    lastPower = null;
    markBoxes(null);
    supply.hidden = true;
    supply.textContent = '';
    supply.classList.remove('is-over');
    supply.removeAttribute('title');
    supply.href = 'parts.html';
    return;
  }
  const volts = bom?.assembly?.voltageV ?? DEFAULT_PARAMS.STRIP_V;
  const warnings = bom?.assembly?.controllerWarnings ?? [];
  const model = bom?.assembly?.supply ?? null;
  const box = bom?.assembly?.box ?? null;
  lastPower = { voltageV: volts, supplyA: amps, supply: model, box, warnings: [...warnings, ...(bom?.assembly?.boxWarnings ?? [])] };
  markBoxes(bom?.assembly?.boxesThatFit ?? null);
  // On the preview only when the sign asks for more than the controller gives, in a few words; the
  // model of the power supply is in the Order summary, where it is chosen.
  supply.hidden = warnings.length === 0;
  supply.textContent = S.supply.over(volts, amps);
  supply.href = model ? `parts.html#${model.family}` : 'parts.html#power-supplies';
  supply.classList.toggle('is-over', warnings.length > 0);
  const base = model ? S.supply.title(model.model, amps, volts) : S.supply.none(amps, volts);
  supply.title = [base, ...customerMessages(warnings)].join(' ');
}

function fileLabel(): string {
  if (!imageMode()) return textInput.value.trim();
  const name = raster?.name ?? svgName;
  return name.replace(/\.[^.]+$/, '');
}

downloadButton?.addEventListener('click', () => {
  const ready = readyStl;
  if (!ready || downloadButton?.disabled) return;
  countDownload();
  // Always one archive: sign, backdrop, mounts and notes together.
  const zip = zipStore(downloadEntries(ready));
  saveStl(zipFileName(ready.label, ready.heightMm), zip.buffer as ArrayBuffer, 'application/zip');
});

let request = 0;
async function showSign(): Promise<void> {
  const id = ++request;
  const epoch = editEpoch;
  clearStl();
  showSupply(null);
  syncSourceFields();
  const heightMm = Number(heightInput.value);
  if (!(heightMm > 0)) {
    showSize(null);
    status.textContent = S.status.needHeight;
    return;
  }
  const image = imageMode();
  const text = textInput.value.trim();
  if (!image && !text) {
    showSize(null);
    status.textContent = S.status.needText;
    return;
  }
  if (image && !svgMarkup && !raster && !loadedSource) {
    showSize(null);
    status.textContent = S.status.needImage;
    return;
  }
  let order: SignOrderV4;
  let notes: string[] = [];
  if (image && raster) {
    const built = rebuildRaster(raster.luminance, raster.width, raster.height, {
      name: raster.name,
      threshold: Number(thresholdInput.value),
      invert: invertInput.checked,
      trace: traceMode(),
    });
    if (!built) {
      if (id !== request) return;
      showSize(null);
      status.textContent = S.status.noInk;
      return;
    }
    paintThresholdPreview(thresholdPreview, built.binary);
    notes = raster.warnings;
    order = customerOrder(built.source);
  } else if (image && svgMarkup) {
    try {
      const imported = importSvg(svgMarkup, { heightMm, name: svgName, trace: traceMode() });
      notes = imported.warnings;
      order = customerOrder(imported.source);
    } catch (err) {
      if (id !== request) return;
      console.warn(err);
    showSize(null);
    status.textContent = S.status.failed;
      return;
    }
  } else if (image && loadedSource) {
    order = customerOrder(loadedSource);
  } else {
    const tracking = trackingNow();
    order = customerOrder({ kind: 'text', text, fontId: fontInput.value, ...(tracking ? { tracking } : {}) });
  }
  status.textContent = S.generating;
  const label = fileLabel();
  const withDiffuser = previewDiffuser;
  try {
    const result = await generator.generate(order);
    if (id !== request || epoch !== editEpoch) return;
    if (!edited) sourceSegments = result.segments;
    rememberDesign(order);
    if (downloadButton && result.housingMesh) {
      readyStl = {
        housing: meshToStl(result.housingMesh, 'housing'),
        // Turned over: the diffuser prints with the plate on the bed and the skirt up.
        diffuser: meshToStl(turnedOver(result.diffuserMesh), 'diffuser'),
        label,
        heightMm,
        diffuserOn: withDiffuser,
        mounts: mountFiles(result),
        plate:
          result.plate && result.plateMesh
            ? { stl: meshToStl(result.plateMesh, 'backdrop'), svg: plateToSvg(result.plate) }
            : null,
        parts: result.split
          ? {
              housing: result.split.housing.map((mesh) => meshToStl(mesh, 'housing')),
              diffuser: result.split.diffuser.map((mesh) => meshToStl(turnedOver(mesh), 'diffuser')),
            }
          : null,
      };
      downloadButton.disabled = false;
      downloadButton.textContent = result.split ? S.order.downloadParts(result.split.housing.length) : S.order.download;
      downloadButton.dataset.parts = String(result.split ? result.split.housing.length : 1);
      downloadButton.dataset.ready = stlFileName(label, heightMm, 'housing');
    }
    editButton.disabled = sourceSegments.length === 0 && !edited;
    scene.setSign({
      housing: result.housingMesh,
      diffuser: result.diffuserMesh,
      lights: result.lightPoints,
      ledGapMm: result.ledGapMm,
      plate:
        result.plate && result.plateMesh
          ? { mesh: result.plateMesh, material: result.plate.choice.material, guides: result.plate.guides }
          : null,
      cuts: result.split
        ? result.split.cutsX.map((x) => ({
            x,
            y0: result.split!.minY - 8,
            y1: result.split!.maxY + 8,
            z: resolveParams(order.params).FLOOR + resolveParams(order.params).CHANNEL_DEPTH + 1,
          }))
        : [],
      markers: holeMarkers(result, resolveParams(order.params).FLOOR),
      channel: {
        centerlines: result.centerlines.map((line) => line.points),
        floor: resolveParams(order.params).FLOOR,
        width: resolveParams(order.params).CHANNEL_W,
        wall: resolveParams(order.params).WALL,
        top: resolveParams(order.params).FLOOR + resolveParams(order.params).CHANNEL_DEPTH,
      },
    });
    if (result.plate) {
      plateSize.hidden = false;
      plateSize.textContent = S.plate.size(
        cmLabel(result.plate.widthMm).replace(' cm', ''),
        cmLabel(result.plate.heightMm).replace(' cm', ''),
        result.plate.holes.length,
      );
    } else {
      plateSize.hidden = true;
    }
    scene.setColor(color.value);
    lastMountPoints = result.holes.anchors.length;
    mountNote.hidden = lastMountPoints === 0;
    mountNote.textContent = S.mount.note(lastMountPoints);
    lastParts = result.split ? result.split.housing.length : 1;
    lastJoins = result.split ? result.split.onChannel : 0;
    lastAssembly = { pieces: result.bom.assembly.stripPieces, minutes: result.bom.assembly.assemblyMin, jumpers: result.bom.assembly.jumpers };
    const priced = resolveParams(order.params);
    lastQuote =
      result.lightPoints.length > 0
        ? quoteSign({ bom: result.bom, widthMm: outlineSize(result.outline)?.w ?? 0, stripId: priced.STRIP_ID, controllerId: priced.CONTROLLER_ID })
        : null;
    closeNote = customerMessage(result.warnings.find((warning) => warning.startsWith('Outlines merging')) ?? '') ?? '';
    status.dataset.pieces = String(lastAssembly.pieces);
    showSize(result.plate ? { w: result.plate.widthMm, h: result.plate.heightMm } : outlineSize(result.outline));
    showSupply(result.bom);
    status.dataset.generation = String(Number(status.dataset.generation ?? '0') + 1);
    const blocking = result.warnings.find(
      (warning) =>
        warning.includes('curve too tight') || warning.includes('under the cut pitch'),
    );
    blockReason = blocking ? (customerMessage(blocking) ?? '') : '';
    workerBlocked = blocksSubmit(result.warnings);
    updateSubmit();
    if (shell.dataset.sheet === 'request') renderSummary();
    const leds = result.lightPoints.length > 0 ? S.status.leds(result.lightPoints.length) : S.status.noLeds;
    // The customer gets only the warnings that concern them, simplified; the blocking ones are in Request.
    const shown = result.warnings.filter((warning) => {
      if (/^Low-resolution image|uneven stroke|^Dot too small|^Dot not lit|^Dash outside|^Channel |^Character /.test(warning)) return true;
      return image && warning.startsWith('Outlines merging');
    });
    const extra = customerMessages([...notes, ...shown]).join(' ');
    showStatus(leds, extra);
    if (!image && result.warnings.some((warning) => /^Character .* missing from /.test(warning))) {
      void fontHint(text, fontInput.value).then((hint) => {
        if (hint && id === request) showStatus(leds, extra + hint);
      });
    }
  } catch (err) {
    if (id !== request) return;
    // The font has none of these letters: it is not a fault, it says to change it.
    const noLetters = err instanceof Error && err.message === NO_LETTERS;
    if (!noLetters) console.warn(err);
    lastQuote = null;
    showSize(null);
    status.textContent = noLetters ? S.status.noLetters : S.status.failed;
    if (noLetters) {
      void fontHint(text, fontInput.value).then((hint) => {
        if (hint && id === request) status.textContent = S.status.noLetters + hint;
      });
    }
  }
}

let timer = 0;
const schedule = (): void => {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void showSign(), 350);
};
// With all the sections open there is no longer "open Text": it is the text field that brings the source back to text.
textInput.addEventListener('focus', () => selectKind('text'));
textInput.addEventListener('input', () => {
  syncFontSamples();
  if (!keepOrDrop(textInput.value !== sourceMemory.text)) return;
  // Only that the text was changed, never the text itself.
  trackOnce('text', () => [{ type: 'text' }]);
  invalidateStl();
  schedule();
});
fontInput.addEventListener('change', () => {
  syncFontSamples();
  if (!keepOrDrop(fontInput.value !== sourceMemory.font)) return;
  trackOnce('style', () => [{ type: 'style' }]);
  // A font with joined letters takes no wider spacing: the value comes back to what it accepts.
  syncTracking();
  void showSign();
});
trackingInput.addEventListener('change', () => {
  syncTracking();
  if (!keepOrDrop(trackingInput.value !== sourceMemory.tracking)) return;
  invalidateStl();
  schedule();
});
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tracking-step]')) {
  button.addEventListener('click', () => {
    trackingInput.value = String(trackingNow() + Number(button.dataset.trackingStep));
    trackingInput.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="sourceKind"]')) {
  input.addEventListener('change', () => {
    const kind = imageMode() ? 'image' : 'text';
    if (!keepOrDrop(kind !== sourceMemory.kind)) return;
    void showSign();
  });
}
traceInput.addEventListener('change', () => {
  if (!keepOrDrop(traceInput.value !== sourceMemory.trace)) return;
  void showSign();
});
thresholdInput.addEventListener('input', () => {
  thresholdValue.textContent = thresholdInput.value;
  if (!keepOrDrop(thresholdInput.value !== sourceMemory.threshold)) return;
  if (!raster) return;
  const built = rebuildRaster(raster.luminance, raster.width, raster.height, {
    name: raster.name,
    threshold: Number(thresholdInput.value),
    invert: invertInput.checked,
    trace: traceMode(),
  });
  if (built) paintThresholdPreview(thresholdPreview, built.binary);
  schedule();
});
invertInput.addEventListener('change', () => {
  if (!keepOrDrop(invertInput.checked !== sourceMemory.invert)) return;
  void showSign();
});
imageInput.addEventListener('change', () => {
  const file = imageInput.files?.[0];
  if (!file) return;
  if (!keepOrDrop(true)) {
    imageInput.value = '';
    return;
  }
  const imageRadio = document.querySelector<HTMLInputElement>('input[name="sourceKind"][value="image"]');
  if (imageRadio) imageRadio.checked = true;
  void loadImage(file);
});
heightCmInput.addEventListener('change', () => {
  const cm = Number(heightCmInput.value);
  // Not a number: the height stays, and the field shows it again.
  if (Number.isFinite(cm) && heightCmInput.value.trim() !== '') heightInput.value = String(Math.round(cm * 10));
  heightInput.dispatchEvent(new Event('change', { bubbles: true }));
});
heightInput.addEventListener('change', () => {
  const next = Number(heightInput.value);
  const clamped = Math.min(HEIGHT_MAX_MM, Math.max(HEIGHT_MIN_MM, Number.isFinite(next) ? next : 120));
  if (clamped !== next) heightInput.value = String(clamped);
  trackOnce('style', () => [{ type: 'style' }]);
  syncSizeChips();
  if (edited && clamped > 0 && heightAtEdit > 0 && Math.abs(clamped - heightAtEdit) > 1e-9) {
    const factor = clamped / heightAtEdit;
    edited = {
      paths: scalePaths(edited.paths, factor),
      crossings: edited.crossings.map((crossing) => ({
        at: [Math.round(crossing.at[0] * factor * 1000) / 1000, Math.round(crossing.at[1] * factor * 1000) / 1000],
        under: crossing.under,
      })),
    };
    heightAtEdit = clamped;
    editor?.load(edited.paths, edited.crossings);
  } else if (clamped > 0) {
    heightAtEdit = clamped;
  }
  void showSign();
});
for (const chip of document.querySelectorAll<HTMLButtonElement>('.size-chip')) {
  chip.addEventListener('click', () => {
    const mm = chip.dataset.size;
    if (!mm) return;
    heightInput.value = mm;
    heightInput.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-height-step]')) {
  button.addEventListener('click', () => {
    const delta = Number(button.dataset.heightStep);
    const current = Number(heightInput.value);
    const base = Number.isFinite(current) ? current : 120;
    const next = Math.min(HEIGHT_MAX_MM, Math.max(HEIGHT_MIN_MM, Math.round(base + delta)));
    heightInput.value = String(next);
    heightInput.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
wallInput.addEventListener('input', schedule);
wallInput.addEventListener('change', () => {
  wallInput.value = wallMm().toFixed(1);
  void showSign();
});

/**
 * Fields that follow each other (SPEC §3): the strip stands on the channel wall, so the depth of the
 * channel is the width of the strip plus the air above it and the diffuser. The downstream field follows
 * only while it still holds what it would be given: as soon as it is changed by hand, it stays put.
 */
const TECH_LINKS: readonly { from: TechNumericKey; to: TechNumericKey; add: number }[] = [
  { from: 'STRIP_W', to: 'CHANNEL_DEPTH', add: STRIP_DEPTH_EXTRA },
];

const round3 = (value: number): number => Math.round(value * 1000) / 1000;
const lastTech = new Map<TechNumericKey, string>();

/** Fixes the values the links restart from: at start, after a Reset, after a loaded design. */
function rememberTechLinks(): void {
  for (const link of TECH_LINKS) {
    lastTech.set(link.from, techNumberInputs.get(link.from)!.value);
    lastTech.set(link.to, techNumberInputs.get(link.to)!.value);
  }
}
rememberTechLinks();

/** The three measurements of the chamfer make sense only with a chamfered edge. */
function syncChamferFields(): void {
  const square = techProfileInput.value === 'square';
  for (const field of document.querySelectorAll<HTMLElement>('[data-chamfer]')) field.hidden = square;
}

function onTechChange(): void {
  syncChamferFields();
  // `lastTech` stays at the previous values for the whole pass.
  for (const link of TECH_LINKS) {
    const from = techNumberInputs.get(link.from)!;
    const to = techNumberInputs.get(link.to)!;
    const before = lastTech.get(link.from);
    if (before === undefined || from.value === before) continue;
    const previous = Number(before);
    const next = Number(from.value);
    const followed = Number.isFinite(previous) && Number(to.value) === round3(previous + link.add);
    if (followed && Number.isFinite(next)) to.value = String(round3(next + link.add));
  }
  rememberTechLinks();
  for (const field of TECH_FIELDS) {
    const input = techNumberInputs.get(field.key)!;
    input.setAttribute('aria-invalid', techFieldInvalid(field, input.value) ? 'true' : 'false');
  }
  invalidateStl();
  schedule();
}
for (const input of techNumberInputs.values()) input.addEventListener('input', onTechChange);
techProfileInput.addEventListener('change', onTechChange);
techDensityInput.addEventListener('change', onTechChange);
techVoltageInput.addEventListener('change', onTechChange);
techControllerInput.addEventListener('change', onTechChange);
techBoxInput.addEventListener('change', onTechChange);
// Choosing the strip model rewrites its measurements: that is the point of the menu. From there the links
// restart, so the channel stays attached to the new strip.
techStripInput.addEventListener('change', () => {
  const profile = stripProfileOf(techStripInput.value);
  for (const key of STRIP_SET_PARAMS) delete carriedParams[key];
  drawStrip();
  techNumberInputs.get('STRIP_W')!.value = String(profile.STRIP_W);
  techNumberInputs.get('STRIP_T')!.value = String(profile.STRIP_T);
  techNumberInputs.get('CHANNEL_W')!.value = String(profile.CHANNEL_W);
  techNumberInputs.get('CHANNEL_DEPTH')!.value = String(round3(profile.STRIP_W + STRIP_DEPTH_EXTRA));
  techDensityInput.value = String(LED_DENSITIES.includes(profile.LED_PER_M) ? profile.LED_PER_M : DEFAULT_LED_DENSITY);
  rememberTechLinks();
  onTechChange();
});
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="plateShape"], input[name="plateMaterial"]')) {
  input.addEventListener('change', () => {
    syncPlateFields();
    invalidateStl();
    void showSign();
  });
}
for (const input of [plateMarginInput, plateCornerInput]) {
  input.addEventListener('input', () => {
    invalidateStl();
    schedule();
  });
}
plateMarginInput.addEventListener('change', () => {
  plateMarginInput.value = String(clampMargin(Number(plateMarginInput.value)));
});
plateCornerInput.addEventListener('change', () => {
  plateCornerInput.value = String(clampCornerR(Number(plateCornerInput.value)));
});
syncPlateFields();
techReset.addEventListener('click', () => {
  carriedParams = {};
  for (const field of TECH_FIELDS) techNumberInputs.get(field.key)!.value = String(DEFAULT_PARAMS[field.key]);
  wallInput.value = String(DEFAULT_PARAMS.WALL);
  techProfileInput.value = DEFAULT_PARAMS.EDGE_PROFILE;
  techDensityInput.value = String(DEFAULT_LED_DENSITY);
  techVoltageInput.value = String(DEFAULT_PARAMS.STRIP_V);
  techControllerInput.value = DEFAULT_PARAMS.CONTROLLER_ID;
  techBoxInput.value = DEFAULT_PARAMS.BOX_ID;
  techStripInput.value = DEFAULT_PARAMS.STRIP_ID;
  drawStrip();
  rememberTechLinks();
  onTechChange();
});
for (const card of document.querySelectorAll<HTMLButtonElement>('.font-card')) {
  card.addEventListener('click', () => {
    const id = card.dataset.font;
    if (!id || fontInput.value === id) return;
    fontInput.value = id;
    fontInput.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function isSvgFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith('.svg') || file.type === 'image/svg+xml';
}

function isRasterFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return (
    name.endsWith('.png') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    file.type === 'image/png' ||
    file.type === 'image/jpeg'
  );
}

async function loadImage(file: File): Promise<void> {
  svgMarkup = null;
  raster = null;
  loadedSource = null;
  if (file.size > IMAGE_MAX_BYTES) {
    syncSourceFields();
    showSupply(null);
    showSize(null);
    status.textContent = S.status.fileTooBig;
    return;
  }
  if (isSvgFile(file)) {
    svgMarkup = await file.text();
    svgName = file.name || 'image.svg';
    void showSign();
    return;
  }
  if (!isRasterFile(file)) {
    syncSourceFields();
    showSupply(null);
    showSize(null);
    status.textContent = S.status.needImage;
    return;
  }
  try {
    const imported = await importRaster(file, { name: file.name || 'image' });
    raster = {
      name: imported.source.name,
      luminance: imported.luminance,
      width: imported.width,
      height: imported.height,
      warnings: imported.warnings,
    };
    thresholdInput.value = String(imported.source.threshold);
    thresholdValue.textContent = thresholdInput.value;
    invertInput.checked = imported.source.invert;
    void showSign();
  } catch (err) {
    syncSourceFields();
    showSupply(null);
    console.warn(err);
    showSize(null);
    status.textContent = S.status.failed;
  }
}

editButton.addEventListener('click', () => {
  if (editor) closeEditor();
  else {
    trackOnce('edit', () => [{ type: 'edit' }]);
    void openEditor();
  }
});
editorDone.addEventListener('click', () => closeEditor());
restoreButton.addEventListener('click', () => {
  if (!edited) return;
  dropEdits();
  void showSign();
});
const requestNote = document.querySelector<HTMLElement>('#request-note')!;
let sending = false;
// Request: the design is saved (without any personal data) and the customer moves to the cart of the
// shop with the design code. Name, email and address are entered there.
submitButton.addEventListener('click', () => {
  if (!SHOP || submitButton.disabled || sending || !lastOrder) return;
  const order = lastOrder;
  sending = true;
  submitButton.textContent = S.order.sending;
  requestNote.textContent = S.order.next;
  delete requestNote.dataset.error;
  const quote = quotePayload();
  // Photo in the standard view: from the front, lit, with the diffuser, however the customer is looking at it.
  const image = scene.snapshot();
  void (async () => {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}api/design`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order: JSON.parse(encodeShare(order).json) as unknown,
          summary: summaryRows(),
          // Estimate and photo are extras: if they are missing, the request goes anyway.
          ...(quote ? { quote } : {}),
          ...(image ? { image } : {}),
        }),
      });
      const body = (await response.json()) as { code?: unknown };
      if (!response.ok || typeof body.code !== 'string') throw new Error('design');
      const cart = shopCartUrl(body.code);
      if (!cart) throw new Error('shop');
      status.dataset.sent = body.code;
      window.location.assign(cart);
    } catch {
      requestNote.textContent = S.order.failed;
      requestNote.dataset.error = 'true';
      submitButton.textContent = S.order.send;
      sending = false;
    }
  })();
});
backToText.addEventListener('click', () => {
  selectKind('text');
  openSheet('text');
});
sheetClose.addEventListener('click', () => closeSheet());

// Guided tour: welcome, text, font and size, on/off and diffuser, order.
const tool = (id: string): Element | null => document.querySelector(`[data-tool="${id}"]`);
const TOUR_STEPS: TourStep[] = [
  { ...S.tour.welcome },
  { ...S.tour.text, before: () => openSheet('text'), targets: () => [textInput] },
  { ...S.tour.shape, before: () => closeSheet(), targets: () => [tool('font'), tool('size')] },
  { ...S.tour.backdrop, before: () => closeSheet(), targets: () => [tool('plate')] },
  { ...S.tour.view, before: () => closeSheet(), targets: () => [document.querySelector('.stage-controls')] },
  { ...S.tour.order, before: () => closeSheet(), targets: () => [openRequest] },
];
const runTour = (): void =>
  startTour(TOUR_STEPS, S.tour, (finished) => track([{ type: 'tour', detail: finished ? 'done' : 'skipped' }]));
document.querySelector<HTMLButtonElement>('#open-help')!.addEventListener('click', runTour);
// First visit: it starts by itself, but not on a design opened from a link and not in automated tests.
if (!tourSeen() && !window.location.hash.startsWith('#o=') && !navigator.webdriver) {
  window.setTimeout(runTour, 1200);
}
openRequest.addEventListener('click', () => toggleSheet('request'));
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
  button.addEventListener('click', () => {
    const tool = button.dataset.tool;
    if (tool) toggleSheet(tool);
  });
}
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
  if (shell.dataset.sheet === 'config' && editorCanvas.dataset.open === 'true') return;
  if (!shell.dataset.sheet) return;
  if (isDesktop() && shell.dataset.sheet !== 'request') return;
  closeSheet();
});
desktop.addEventListener('change', () => {
  if (isDesktop() && !shell.dataset.sheet) openSheet('text');
});

/** The button says what it does now: it opens the editor or closes it keeping the edits. */
function syncEditButton(): void {
  const open = editor !== null;
  editButton.textContent = open ? S.more.doneEditing : S.more.editPaths;
  editButton.setAttribute('aria-pressed', String(open));
  editorDone.hidden = !open;
}

/** Leaves the editor and goes back to the preview. Edited paths stay: only Restore removes them. */
function closeEditor(): void {
  if (!editor) return;
  editor.close();
  editor = null;
  syncEditButton();
}

async function openEditor(): Promise<void> {
  if (sourceSegments.length === 0 && !edited) return;
  editButton.disabled = true;
  try {
  if (!editor) {
    const { openPathEditor } = await import('../editor/editor');
    editor = await openPathEditor({
      canvas: editorCanvas,
      toolbar: editorToolbar,
      getParams: () => resolveParams(orderParams()),
      onCommit(paths, crossings) {
        edited = { paths, crossings };
        restoreButton.disabled = false;
        editEpoch += 1;
        workerBlocked = false;
        updateSubmit();
        window.clearTimeout(timer);
        const epoch = editEpoch;
        timer = window.setTimeout(() => {
          if (epoch === editEpoch) void showSign();
        }, 300);
      },
      onLive(blocked) {
        editEpoch += 1;
        liveBlocked = blocked;
        workerBlocked = false;
        updateSubmit();
      },
    });
  } else {
    editor.show();
  }
  if (!edited) {
    const paths = editor.freeze(sourceSegments);
    edited = { paths, crossings: [] };
    heightAtEdit = Number(heightInput.value);
    rememberSource();
  }
  editor.load(edited.paths, edited.crossings);
  restoreButton.disabled = false;
  editEpoch += 1;
  void showSign();
  } finally {
    editButton.disabled = sourceSegments.length === 0 && !edited;
    syncEditButton();
  }
}

// --- Saving, sharing and reopening a design (SPEC §12.6) ---

const DESIGN_KEY = 'sign-configurator:design:v1';
/** Beyond this size the design is not saved in the browser: the file stays. */
const DESIGN_STORE_MAX = 1_500_000;
const shareButton = document.querySelector<HTMLButtonElement>('#share-design')!;
const downloadDesignButton = document.querySelector<HTMLButtonElement>('#download-design')!;
const loadDesignButton = document.querySelector<HTMLButtonElement>('#load-design')!;
const newDesignButton = document.querySelector<HTMLButtonElement>('#new-design')!;
const designFile = document.querySelector<HTMLInputElement>('#design-file')!;
const designNote = document.querySelector<HTMLElement>('#design-note')!;

function noteDesign(message: string): void {
  designNote.hidden = message === '';
  designNote.textContent = message;
}

/** After every successful generation: the order stays in the browser, so a reload does not lose it. */
function rememberDesign(order: SignOrderV4): void {
  lastOrder = order;
  shareButton.disabled = false;
  downloadDesignButton.disabled = false;
  try {
    const { json } = encodeShare(order);
    if (json && json.length <= DESIGN_STORE_MAX) window.localStorage.setItem(DESIGN_KEY, json);
    else window.localStorage.removeItem(DESIGN_KEY);
  } catch {
    // Storage full or blocked: the design is saved anyway with the link or with the file.
  }
}

function storedDesign(): string | null {
  try {
    return window.localStorage.getItem(DESIGN_KEY);
  } catch {
    return null;
  }
}

function checkRadio(name: string, value: string): boolean {
  const input = document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
  if (!input) return false;
  input.checked = true;
  return true;
}

function setSelect(select: HTMLSelectElement, value: string, fallback: string): void {
  select.value = value;
  if (select.selectedIndex < 0) select.value = fallback;
}

/** Brings an order into the controls of the page. Generation is requested by the caller. */
function applyOrder(order: SignOrderV4): void {
  window.clearTimeout(timer);
  editor?.close();
  editor = null;
  syncEditButton();
  liveBlocked = false;
  svgMarkup = null;
  raster = null;
  loadedSource = null;
  imageInput.value = '';
  const source = order.source;
  if (source.kind === 'text') {
    textInput.value = source.text;
    setSelect(fontInput, source.fontId, fontInput.value);
    trackingInput.value = String(source.tracking ?? 0);
    checkRadio('sourceKind', 'text');
  } else {
    loadedSource = source;
    svgName = source.name;
    setSelect(traceInput, source.trace, traceInput.value);
    checkRadio('sourceKind', 'image');
  }
  heightInput.value = String(order.heightMm);
  heightAtEdit = order.heightMm;
  syncSizeChips();
  color.value = order.color;
  applyNeon(color.value);
  scene.setColor(color.value);

  const params = order.params;
  carryParams(params);
  const wall = typeof params.WALL === 'number' ? params.WALL : DEFAULT_PARAMS.WALL;
  wallInput.value = Math.min(WALL_MAX_MM, Math.max(WALL_MIN_MM, wall)).toFixed(1);
  for (const field of TECH_FIELDS) {
    const input = techNumberInputs.get(field.key)!;
    input.value = String(params[field.key] ?? DEFAULT_PARAMS[field.key]);
    input.setAttribute('aria-invalid', techFieldInvalid(field, input.value) ? 'true' : 'false');
  }
  rememberTechLinks();
  setSelect(techProfileInput, params.EDGE_PROFILE ?? DEFAULT_PARAMS.EDGE_PROFILE, DEFAULT_PARAMS.EDGE_PROFILE);
  const density = params.LED_PER_M ?? DEFAULT_PARAMS.LED_PER_M;
  techDensityInput.value = String(LED_DENSITIES.includes(density) ? density : DEFAULT_LED_DENSITY);
  setSelect(techVoltageInput, String(params.STRIP_V ?? DEFAULT_PARAMS.STRIP_V), String(DEFAULT_PARAMS.STRIP_V));
  setSelect(techControllerInput, params.CONTROLLER_ID ?? DEFAULT_PARAMS.CONTROLLER_ID, DEFAULT_PARAMS.CONTROLLER_ID);
  setSelect(techBoxInput, params.BOX_ID ?? DEFAULT_PARAMS.BOX_ID, DEFAULT_PARAMS.BOX_ID);
  setSelect(techStripInput, params.STRIP_ID ?? DEFAULT_PARAMS.STRIP_ID, DEFAULT_PARAMS.STRIP_ID);
  drawStrip();

  const preview = (EFFECTS.find(([, saved]) => saved === order.customer.effect) ?? EFFECTS[0]!)[0];
  checkRadio('effect', preview);
  scene.setEffect(preview);
  checkRadio('diffuser', order.customer.diffuser ? 'on' : 'off');
  previewDiffuser = order.customer.diffuser;
  scene.setMode(previewDiffuser ? (litOn() ? 'accesa' : 'spenta') : 'senza diffusore');
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="mount"]')) {
    input.checked = order.customer.mount.some((id) => id === input.value);
  }
  setSelect(plugInput, order.customer.plug, PLUGS[0]!.value);
  syncPlug();

  if (order.plate && checkRadio('plateMaterial', order.plate.material)) {
    checkRadio('plateShape', order.plate.shape);
    plateMarginInput.value = String(clampMargin(order.plate.marginMm));
    plateCornerInput.value = String(clampCornerR(order.plate.cornerRMm));
  } else {
    checkRadio('plateMaterial', 'none');
  }
  syncPlateFields();

  edited = order.paths ? { paths: order.paths, crossings: order.crossings } : null;
  restoreButton.disabled = !edited;
  sourceSegments = [];
  syncTracking();
  syncChamferFields();
  rememberSource();
  syncSourceFields();
  syncFontSamples();
  updateSubmit();
}

/** Colour, effect and plug do not regenerate the sign: the saved design follows them all the same. */
let refreshTimer = 0;
function refreshDesign(): void {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    if (!lastOrder) return;
    rememberDesign({
      ...lastOrder,
      color: color.value,
      customer: { ...lastOrder.customer, effect: effectOf(), mount: mountOf(), plug: plugOf(plugInput.value).value },
    });
  }, 400);
}
color.addEventListener('input', refreshDesign);
plugInput.addEventListener('change', refreshDesign);
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="mount"]')) {
  input.addEventListener('change', refreshDesign);
}
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="effect"]')) {
  input.addEventListener('change', refreshDesign);
}

/** Link, URL or JSON of the file → page. `false` if it is not a readable design. */
function openDesign(input: string): boolean {
  const read = decodeShare(input);
  if (!read.order) return false;
  applyOrder(read.order);
  noteDesign(read.warnings.length > 0 ? S.more.adjusted : '');
  return true;
}

/** A design opened from a link then lives in the browser: without the hash, a reload does not go back. */
function dropHash(): void {
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

function designUrl(hash: string): string {
  return `${window.location.origin}${window.location.pathname}${hash}`;
}

shareButton.addEventListener('click', () => {
  if (!lastOrder) return;
  const link = encodeShare(lastOrder);
  if (!link.hash) {
    delete designNote.dataset.link;
    noteDesign(S.more.tooBig);
    return;
  }
  const url = designUrl(link.hash);
  designNote.dataset.link = url;
  void (async () => {
    try {
      if (!isDesktop() && typeof navigator.share === 'function') {
        await navigator.share({ title: document.title, url });
        noteDesign('');
        return;
      }
      await navigator.clipboard.writeText(url);
      noteDesign(S.more.copied);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      window.prompt(S.more.copyPrompt, url);
    }
  })();
});
downloadDesignButton.addEventListener('click', () => {
  if (!lastOrder) return;
  const { json } = encodeShare(lastOrder);
  if (!json) return;
  saveStl(`${signSlug(fileLabel())}-design.json`, json, 'application/json');
});
loadDesignButton.addEventListener('click', () => designFile.click());
designFile.addEventListener('change', () => {
  const file = designFile.files?.[0];
  designFile.value = '';
  if (!file) return;
  void (async () => {
    if (edited && !window.confirm(S.more.replace)) return;
    if (!openDesign(await file.text())) {
      noteDesign(S.more.badFile);
      return;
    }
    invalidateStl();
    void showSign();
  })();
});
newDesignButton.addEventListener('click', () => {
  if (!window.confirm(S.more.startOverConfirm)) return;
  try {
    window.localStorage.removeItem(DESIGN_KEY);
  } catch {
    // Nothing to remove.
  }
  dropHash();
  window.location.reload();
});
window.addEventListener('hashchange', () => {
  if (!window.location.hash.startsWith('#o=')) return;
  const ok = openDesign(window.location.hash);
  dropHash();
  if (!ok) {
    noteDesign(S.more.badLink);
    return;
  }
  invalidateStl();
  void showSign();
});

// Design saved for the shop: ?d=<code> reopens it, even when it is too large for a link.
const savedCode = new URLSearchParams(window.location.search).get('d');
if (savedCode) {
  void (async () => {
    let ok = false;
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}api/design/${encodeURIComponent(savedCode)}?full=1`);
      const body = (await response.json()) as { order?: unknown };
      ok = response.ok && typeof body.order === 'string' && openDesign(body.order);
    } catch {
      ok = false;
    }
    window.history.replaceState(null, '', window.location.pathname);
    if (!ok) {
      noteDesign(S.order.notFound);
      return;
    }
    invalidateStl();
    void showSign();
  })();
}

// On opening: first the link, then the last design left in the browser.
if (window.location.hash.startsWith('#o=')) {
  if (!openDesign(window.location.hash)) noteDesign(S.more.badLink);
  dropHash();
} else {
  const stored = storedDesign();
  if (stored) openDesign(stored);
}

void (async () => {
  await Promise.all(
    // `lazy`: the file arrives when the customer picks the font. The worker downloads it by itself.
    FONTS.filter((font) => font.kind === 'outline' && !font.lazy).map(async (font) => {
      try {
        const face = new FontFace(font.id, `url(${import.meta.env.BASE_URL}${font.file})`);
        await face.load();
        document.fonts.add(face);
      } catch {
        // Without the file the system font stays. Thumbnails of single strokes are v1.1.
      }
    }),
  );
})();

syncTracking();
syncChamferFields();
window.requestAnimationFrame(placeDims);
if (isDesktop()) openSheet('text');
void showSign();

trackVisit();
