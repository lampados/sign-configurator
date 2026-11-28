// Which letters of a text a registry font lacks, and which font has them all.
// The generator skips a character without a glyph (SPEC §5 [A]); the page uses this module to say so
// on the thumbnails and to name a font that has the letter. It reads the same files as the
// generator, so the two always agree. No DOM: it runs in the main thread and in Node.
import { fetchFontBytes, type FontBytesReader } from './loadFont';
import { FONTS, getFont, type FontEntry } from './registry';

type HasChar = (ch: string) => boolean;
const cache = new Map<string, Promise<HasChar>>();

/** Spaces and the two joining characters draw nothing: they are never missing. */
const invisible = (ch: string): boolean => /\s|[‌‍]/.test(ch);

function hasCharOf(entry: FontEntry, read: FontBytesReader): Promise<HasChar> {
  let known = cache.get(entry.id);
  if (!known) {
    // The parsers arrive only when a text needs the check: "Ciao" never asks for them.
    known =
      entry.kind === 'stroke'
        ? import('../geometry/strokeLayout').then(async ({ loadStrokeFont }) => {
            const font = await loadStrokeFont(entry.id, read);
            return (ch: string) => font.glyphs.has(ch);
          })
        : import('./loadFont').then(async ({ loadFont }) => {
            const font = await loadFont(entry.id, read);
            return (ch: string) => font.hasChar(ch);
          });
    known.catch(() => cache.delete(entry.id));
    cache.set(entry.id, known);
  }
  return known;
}

/** The characters of `text` the font has no glyph for, each once, in the order of the text. */
export async function missingLetters(fontId: string, text: string, read: FontBytesReader = fetchFontBytes): Promise<string[]> {
  const entry = getFont(fontId);
  if (!entry) throw new Error(`Unknown font: "${fontId}"`);
  const letters = [...new Set(Array.from(text).filter((ch) => !invisible(ch)))];
  if (letters.length === 0) return [];
  const has = await hasCharOf(entry, read);
  return letters.filter((ch) => !has(ch));
}

/** Only letters every Latin font of the registry has: nothing to check. */
export const plainText = (text: string): boolean => /^[\x20-\x7e]*$/.test(text);

/** A text with letters outside Latin and its extensions: Greek, Cyrillic, Thai, Arabic… */
export const beyondLatin = (text: string): boolean => /[^\u0000-\u024f\u1e00-\u1eff]/.test(text);

/** `lazy` fonts are not downloaded to answer a question: the script of the text points to them. */
function lazyFontFor(text: string): FontEntry | null {
  const script = /[぀-ヿ]/.test(text) ? 'japanese' : /[一-鿿]/.test(text) ? 'han' : null;
  return (script && FONTS.find((font) => font.lazy && font.script === script)) || null;
}

/**
 * A font that has every letter of the text, to suggest in place of `exceptId`: the first in the
 * order of the registry, which is the order of the cards; for a text beyond Latin, the fonts
 * of a script first. `null` if none has them all.
 */
export async function fontWithAll(text: string, exceptId: string, read: FontBytesReader = fetchFontBytes): Promise<FontEntry | null> {
  // Beyond Latin, the font chosen for that script comes before a Latin font that happens to have it.
  const order = beyondLatin(text) ? [...FONTS.filter((font) => font.script), ...FONTS.filter((font) => !font.script)] : FONTS;
  for (const font of order) {
    if (font.id === exceptId || font.lazy) continue;
    try {
      if ((await missingLetters(font.id, text, read)).length === 0) return font;
    } catch {
      // A file that does not arrive is a font that cannot be suggested.
    }
  }
  const lazy = lazyFontFor(text);
  return lazy && lazy.id !== exceptId ? lazy : null;
}
