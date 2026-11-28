// Text shaping with harfbuzzjs (SPEC §4ter), for fonts with `shaper: "harfbuzz"`.
// opentype.js lays out one glyph per character: not enough for Devanagari, because consonants
// fuse into conjuncts (स + ् + त) and the vowel sign ि is drawn before the consonant that precedes it in the
// text; nor for Thai, where vowel signs and tone marks are placed above and below the consonant; nor
// for Arabic, whose letters change shape with their place in the word and join. Arabic and Hebrew
// are also drawn from right to left: the order of the runs comes from bidi-js (`visualRuns`).
// harfbuzz decides which glyphs to use and where; the contours stay those read by opentype.js
// from the same file. No DOM: it runs in the main thread, in the worker and in Node.
import { fetchFontBytes, type FontBytesReader } from './loadFont';
import { getFont } from './registry';

/** A shaped glyph. Advances and offsets in font units, Y pointing up. */
export interface ShapedGlyph {
  glyphIndex: number;
  /** Index (UTF-16) in the text of the first character of the group the glyph belongs to. */
  cluster: number;
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}

/** Text on one line → glyphs in visual order, from left to right. */
export type Shaper = (text: string) => ShapedGlyph[];

type Script = 'Deva' | 'Thai' | 'Arab' | 'Hebr';
/** `script`: the ISO 15924 tag given to harfbuzz, or null to let it guess (Latin and the rest). */
type Run = { start: number; end: number; devanagari: boolean; script: Script | null };
/** A run as it is drawn: `rtl` is its own direction, from the bidirectional level of its characters. */
export type VisualRun = { start: number; end: number; script: Script | null; rtl: boolean; level: number };

/** Language given to harfbuzz with the script: it picks the local forms of the font, where it has them. */
const LANGUAGE: Record<Script, string> = { Deva: 'hi', Thai: 'th', Arab: 'ar', Hebr: 'he' };

/** Devanagari, Devanagari Extended and Vedic marks. */
const isDevanagari = (cp: number): boolean =>
  (cp >= 0x0900 && cp <= 0x097f) || (cp >= 0xa8e0 && cp <= 0xa8ff) || (cp >= 0x1cd0 && cp <= 0x1cff);

/** Thai block: consonants, vowel signs, tone marks, digits. */
const isThai = (cp: number): boolean => cp >= 0x0e00 && cp <= 0x0e7f;

/** Arabic, its supplements and the presentation forms. */
const isArabic = (cp: number): boolean =>
  (cp >= 0x0600 && cp <= 0x06ff) || (cp >= 0x0750 && cp <= 0x077f) || (cp >= 0x08a0 && cp <= 0x08ff) ||
  (cp >= 0xfb50 && cp <= 0xfdff) || (cp >= 0xfe70 && cp <= 0xfeff);

/** Hebrew and its presentation forms. */
const isHebrew = (cp: number): boolean => (cp >= 0x0590 && cp <= 0x05ff) || (cp >= 0xfb1d && cp <= 0xfb4f);

const scriptOf = (cp: number): Script | null =>
  isDevanagari(cp) ? 'Deva' : isThai(cp) ? 'Thai' : isArabic(cp) ? 'Arab' : isHebrew(cp) ? 'Hebr' : null;

/** Spaces, digits, punctuation and the two joining characters (ZWNJ, ZWJ): they stay in the current run. */
const isNeutral = (cp: number): boolean =>
  cp === 0x200c || cp === 0x200d || !/\p{L}|\p{M}/u.test(String.fromCodePoint(cp));

/**
 * harfbuzz shapes one run at a time, with a single script: "Ciao नमस्ते" must be split, otherwise
 * the Hindi part would be shaped with the Latin rules, that is not shaped. The same holds for Thai:
 * its vowel signs and tone marks are placed by the rules of the Thai script.
 */
export function scriptRuns(text: string): Run[] {
  const runs: Run[] = [];
  let i = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const last = runs[runs.length - 1];
    const script = scriptOf(cp);
    if (last && (isNeutral(cp) || last.script === script)) last.end = i + ch.length;
    else runs.push({ start: i, end: i + ch.length, devanagari: script === 'Deva', script });
    i += ch.length;
  }
  return runs;
}

/**
 * The runs in the order they are drawn, from left to right (SPEC §4ter, "Right to left").
 * `levels` are the embedding levels of the Unicode bidirectional algorithm, one per UTF-16 unit: an
 * odd level is right-to-left. A script run is split where the level changes ("שלום 2026": the
 * number reads left to right inside a right-to-left line), then the runs are reordered by rule L2:
 * from the highest level down to the lowest odd one, every sequence of runs at that level or
 * above is reversed. Within a right-to-left run harfbuzz already returns the glyphs in visual order.
 */
export function visualRuns(text: string, levels: ArrayLike<number>): VisualRun[] {
  const runs: VisualRun[] = [];
  for (const run of scriptRuns(text)) {
    let start = run.start;
    for (let i = run.start + 1; i <= run.end; i++) {
      if (i < run.end && levels[i] === levels[start]) continue;
      const level = levels[start] ?? 0;
      runs.push({ start, end: i, script: run.script, rtl: level % 2 === 1, level });
      start = i;
    }
  }
  const highest = runs.reduce((max, run) => Math.max(max, run.level), 0);
  const lowestOdd = runs.reduce((min, run) => (run.level % 2 === 1 ? Math.min(min, run.level) : min), Infinity);
  for (let level = highest; level >= lowestOdd; level--) {
    for (let i = 0; i < runs.length; ) {
      if (runs[i]!.level < level) {
        i++;
        continue;
      }
      let j = i;
      while (j < runs.length && runs[j]!.level >= level) j++;
      runs.splice(i, j - i, ...runs.slice(i, j).reverse());
      i = j;
    }
  }
  return runs;
}

type HarfBuzz = typeof import('harfbuzzjs');
let engine: Promise<HarfBuzz> | undefined;
let bidiEngine: Promise<ReturnType<typeof import('bidi-js').default>> | undefined;
const cache = new Map<string, Promise<Shaper>>();

/**
 * The shaper of a registry font, or `null` if the font does not ask for one. The harfbuzzjs
 * module (WASM, 440 KB) is downloaded at the first request, not with the page.
 */
export function loadShaper(id: string, read: FontBytesReader = fetchFontBytes): Promise<Shaper | null> {
  const entry = getFont(id);
  if (!entry) return Promise.reject(new Error(`Unknown font: "${id}"`));
  if (entry.shaper !== 'harfbuzz') return Promise.resolve(null);
  let shaper = cache.get(id);
  if (!shaper) {
    shaper = (async () => {
      engine ??= import('harfbuzzjs');
      bidiEngine ??= import('bidi-js').then((module) => module.default());
      const [hb, bidi, bytes] = await Promise.all([engine, bidiEngine, read(entry.file)]);
      const font = new hb.Font(new hb.Face(new hb.Blob(bytes)));
      const features = (entry.features ?? []).flatMap((feature) => hb.Feature.fromString(feature) ?? []);
      return (text: string): ShapedGlyph[] => {
        const out: ShapedGlyph[] = [];
        // The base direction is that of the first letter with a direction, as in a field with dir="auto".
        const { levels } = bidi.getEmbeddingLevels(text);
        for (const run of visualRuns(text, levels)) {
          const buffer = new hb.Buffer();
          buffer.addText(text, run.start, run.end - run.start);
          if (run.script) {
            buffer.setScript(run.script);
            buffer.setLanguage(LANGUAGE[run.script]);
          } else {
            buffer.guessSegmentProperties();
          }
          buffer.setDirection(run.rtl ? hb.Direction.RTL : hb.Direction.LTR);
          // A vowel sign without a consonant gets no dotted circle: on a sign it is not a letter.
          buffer.setFlags(hb.BufferFlag.DO_NOT_INSERT_DOTTED_CIRCLE);
          hb.shape(font, buffer, features);
          const infos = buffer.getGlyphInfos();
          const positions = buffer.getGlyphPositions();
          infos.forEach((info, k) => {
            const p = positions[k]!;
            out.push({
              glyphIndex: info.codepoint,
              cluster: info.cluster,
              xAdvance: p.xAdvance,
              xOffset: p.xOffset,
              yOffset: p.yOffset,
            });
          });
        }
        return out;
      };
    })();
    shaper.catch(() => cache.delete(id));
    cache.set(id, shaper);
  }
  return shaper;
}
