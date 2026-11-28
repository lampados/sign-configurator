## 4ter. Non-Latin scripts

Draft, to be pasted into `SPEC.md` after §4bis. For these four scripts it replaces the entry
"scripts not covered" of §12.8 (custom quote): Chinese, Japanese, Arabic and Hebrew enter
the configurator.

**Status**: Chinese and Japanese are **measured and integrated** (14 November 2026). **Cyrillic** has been
integrated since 17 November 2026: see "Cyrillic" below. **Hindi** (Devanagari) has been integrated since
18 November 2026, and is the first script that goes through harfbuzzjs: see "Hindi" below. **Thai** has been
integrated since 28 November 2026, through the same engine: see "Thai" below. **Turkish** and **Greek** need no font of
their own: see "Turkish" and "Greek" below.

**Arabic and Hebrew** have been integrated since 28 November 2026: see "Arabic and Hebrew" below. The
outline that this section carried for them is replaced by what was built; where the two differ,
the text below says so. **Not yet checked by someone who reads Arabic or Hebrew.**

Phase 0, variation of the stroke width on the skeleton (limit 25 %):

| Font | Variation | Outcome |
|---|---|---|
| M PLUS Rounded 1c Light | 7–10 % | adopted for Japanese |
| Noto Sans SC Light | 6–9 % | adopted for Chinese |
| LXGW WenKai Light | 30–37 % | **rejected**: the brush modulates the stroke too much |
| Comfortaa Light | 6–11 % | adopted for Cyrillic |
| Poppins Light | within 25 % (test) | adopted for Hindi |
| Kanit Light | 13–24 % | adopted for Thai |
| Playpen Sans Arabic Light | within 25 % (test) | adopted for Arabic |
| Varela Round, Playpen Sans Hebrew Light | within 25 % (test) | adopted for Hebrew, both |
| Mukta ExtraLight | — | **rejected**: teardrop terminals, they leave hooks in the skeleton |

The files are subsets (GB 2312 and Shift-JIS) of about 2.5 MB each, instead of 18 and 27 MB: see
`public/fonts/README.md`. They must be **static instances**: opentype.js ignores the axes of variable
fonts and would read the wrong master.

### Fonts

One font per script, all SIL OFL, all `kind: "outline"`, `stripMode: "centerline"`,
`hollowTubes: false`. The **Light** weight is used: thin, constant stroke, the skeleton [B] is clean.

| Script | `id` | Font | Why | Fallback |
|---|---|---|---|---|
| Chinese (simplified) | `noto-sans-sc` | **Noto Sans SC** Light | uniform stroke, covers all everyday Chinese, pairs with M PLUS Rounded | — |
| Cyrillic | `comfortaa` | **Comfortaa** Light | geometric, round terminals, constant stroke; it also has Latin | Neucha (handwritten) |
| Hindi (Devanagari) | `poppins` | **Poppins** Light | geometric, constant stroke, clean terminals; it also has Latin | — |
| Thai | `kanit` | **Kanit** Light | loopless, constant stroke, fewest strip pieces of the four tried; it also has Latin | Noto Sans Thai Looped (traditional, with loops) |
| Japanese (kana + kanji) | `mplus-rounded` | **M PLUS Rounded 1c** Light | round terminals and constant stroke: it already is the shape of a tube | Klee One (pen) |
| Arabic | `playpen-arabic` | **Playpen Sans Arabic** Light | handwriting, monoline, it also has Latin | Lemonada |
| Hebrew, square letters | `varela-round` | **Varela Round** | the letterforms of signs and print; round terminals, it also has Latin | Rubik |
| Hebrew, handwriting | `playpen-hebrew` | **Playpen Sans Hebrew** Light | handwritten cursive, same family as the Arabic | — |

- The TTFs go in `public/fonts/` with their `OFL.txt`. Reserved names: the original file is
  distributed, without changes to the design.
- Playpen Sans is a variable font: a **static** Light **instance** (a file of its own) is used, not the `wght` axis
  read at runtime. Its shuffler of alternate glyphs stays **off**: every letter always has
  the same shape (determinism, §6).
- For Chinese the starting point was LXGW WenKai, which is brush writing and would have followed the spirit
  of the Latin cursives. Measurement rejected it: the stroke width varies by 30–37 %, beyond the
  25 % limit. The channel has a fixed width anyway, so the thin/thick of the brush would have been
  lost all the same.

### Registry (`src/fonts/registry.ts`)

New fields, with defaults that leave the four Latin fonts unchanged:

| Field | Default | Meaning |
|---|---|---|
| `script` | `"latin"` | `"latin"` \| `"han"` \| `"japanese"` \| `"cyrillic"` \| `"devanagari"` \| `"thai"` \| `"arabic"` \| `"hebrew"` |
| `features` | none | OpenType features switched on or off for the shaper, as harfbuzz writes them: `["-calt"]` |
| `shaper` | `"opentype"` | `"opentype"` (as today) \| `"harfbuzz"` |
| `heightGlyph` | `"H"` | glyph that defines the height the customer asks for |
| `lazy` | `false` | `true`: the file is downloaded only when the font is chosen |

### Cyrillic

It asks nothing new of the pipeline: it is written left to right, printed letters do not
join, one glyph per character. A font that has the glyphs is enough.

- **Font**: Comfortaa Light, original static file (125 KB, reserved name: no subset).
  It covers Russian, Ukrainian, Belarusian, Bulgarian, Serbian and Macedonian, plus all of Latin: "Ciao Привет"
  is a single sign in a single font.
- **Height**: it stays the "H". Cyrillic capitals (П) have the same top, checked in the tests.
- **Loading**: it is not `lazy`. The file is small, it is preloaded with the Latin ones and its thumbnail is
  drawn in the font itself, with the sample "Привет".
- **Already covered elsewhere**: M PLUS Rounded 1c, Noto Sans SC and Pecita have the Russian glyphs and
  draw them, but they are chosen for other scripts; the other Latin fonts do not have them.
- **Out**: joined Russian handwriting (letters connected as by hand) waits for the shaping engine,
  like Arabic.

### Hindi

It is written left to right, but letters do not sit one per box: consonants without a vowel
fuse into conjuncts (स + ् + त) and the vowel sign ि is drawn **before** the consonant that precedes it in the
text. `forEachGlyph` of opentype.js would give unjoined letters, a visible virama and the ि
in the wrong place.

- **Font**: Poppins Light, original static file (162 KB), with its Latin: "Ciao नमस्ते" is a
  single sign in a single font.
- **Shaping** (`src/fonts/shaper.ts`): `shaper: "harfbuzz"` in the registry. harfbuzzjs decides
  which glyphs to use and where (index, advance, offset, in font units); the contours are read
  from the same file with opentype.js, and from there [A] continues unchanged. The module (WASM, 440 KB) is
  loaded with a dynamic `import()` at the first request of a font that asks for it: the other fonts do not
  download it. It runs in the main thread, in the worker and in Node; it is deterministic.
- **Runs per script**: harfbuzz shapes one run with a single script. The line is split into
  Devanagari runs (script `Deva`, language `hi`) and others; spaces, digits, punctuation, ZWNJ and ZWJ
  stay in the current run.
- **Without a shaper** `rasterizeText` refuses with an error: unjoined letters would be
  a wrong sign that looks right.
- **Vowel sign without a consonant**: no dotted circle (`DO_NOT_INSERT_DOTTED_CIRCLE`).
- **Height**: `heightGlyph` क. Its top is the horizontal line above (shirorekha), from which
  the letters hang. Vowel signs above the line (े, ि, ी) rise by about another 35 %: the real
  footprint is that of the bbox. The Latin "H" of Poppins is 6 % lower.
- **Groups**: `glyphs[].char` is the text of the syllable ("स्ते"), on the leftmost glyph of the group;
  the coverage per letter (§5) becomes coverage per syllable.
- **Geometry**: the line above joins the whole word into one continuous stroke. Every stem that
  comes down from it is a T junction, hence many segments: "नमस्ते" has 11–13. Anusvara and nukta are
  small components and follow `I_DOT_MODE`.
- **Known limit**: where a vowel sign above the line meets it at a narrow angle (े) validation
  reports "outlines merging" with a minimum height that grows together with the height. It is a
  crossing, not two close strokes: the warning does not block, but the height suggested there is not reliable.
- **Loading**: it is not `lazy`; the thumbnail is drawn in the font itself ("नमस्ते"), shaped by the
  browser.

### Thai

It is written left to right and the consonants do not join, but a syllable is not one box: vowel
signs and tone marks sit **above and below** the consonant, a tone mark stacks on top of a vowel
sign, and both move aside when the consonant has an ascender (ป, ฝ, ฟ). `forEachGlyph` of opentype.js
would draw every mark at its default place, on top of the letter next to it.

- **Font**: Kanit Light, original static file (171 KB), with its Latin: "Ciao รัก" is a single sign
  in a single font. Loopless: the heads of the letters are plain strokes, not small rings.
- **Trial** (27 November 2026), "มนุษย์" at 120 mm through the whole pipeline, default strip:

  | Font | Strip pieces | LEDs | Minimum height asked | Latin |
  |---|---|---|---|---|
  | Kanit Light | 9 | 168 | none | yes |
  | Prompt Light | 10 | 173 | 131 mm | yes |
  | Noto Sans Thai Light | 11 | 175 | 140 mm | no |
  | Noto Sans Thai Looped Light | 14 | 265 | 162 mm | no |

  All four are SIL OFL without a reserved name. The looped design is the traditional one and stays
  the fallback, should a second Thai font be asked for: it costs about 55 % more LEDs.
- **Shaping**: `shaper: "harfbuzz"`, as for Hindi. The line is split into runs per script
  (`scriptRuns`): Thai runs go to harfbuzz with script `Thai` and language `th`, Devanagari runs with
  `Deva` and `hi`, the rest is guessed. Without this the marks of "Ciao รัก" would follow the Latin
  rules, that is none.
- **Height**: `heightGlyph` ก, the top of the consonants (the others are within 2 % of it). Marks
  above rise by another 40 %, 85 % when a tone mark stacks on a vowel sign; vowels below hang 45 % under
  the baseline; ป, ฝ and ฟ rise by 27 %. The real
  footprint is that of the bbox. The Latin "H" of Kanit is 17 % taller than ก.
- **Groups**: `glyphs[].char` is the consonant with its marks ("นุ", "ย์"), on the leftmost glyph of the
  group; coverage is per group.
- **Geometry**: every mark is a detached component and becomes a strip piece of its own, like the
  accent of "è" (§5, isolated marks). "มนุษย์" has 9 pieces: the four consonants, their inner strokes,
  the vowel below and the mark above.
- **Loading**: it is not `lazy`; the thumbnail is drawn in the font itself ("สวัสดี"), shaped by the
  browser.
- **Not tried**: Lao and the minority languages written in Thai script; the font has only Thai.

### Turkish

Turkish is Latin with six more letters (ç, ğ, ı, ö, ş, ü), their capitals and the dotted İ: it needs glyphs, not
a new font or the shaper.

- **Fonts that have them all**: Sacramento, Neonderthaw, Hershey Script Simplex, EMS Allure, Beon,
  Pecita, Primer Print, and also Comfortaa, Poppins and Kanit.
- **Fonts that stop before**: Compagnon Italic and Wire One lack ğ, ş and İ (and their other case).
  The files are upstream and unchanged; the letter is left out, with the usual warning.
- **Geometry**: the breve of ğ and the dots of ö, ü and İ are detached components and follow the
  rules of the dot and of isolated marks (§5); the cedilla of ç and ş touches the letter and is a
  branch of it. Dotless ı is the stem alone.
- **No case change**: the text is never upper- or lowercased by the page, so i/İ and ı/I stay as typed.

### Greek

Greek asks nothing new of the pipeline, like Cyrillic: left to right, letters that do not join, one
glyph per character. Comfortaa, the Cyrillic font, has it in the same design, so since 28 November
2026 it is also the font for Greek. No new file.

- **Coverage**: the whole monotonic alphabet, capitals and small letters, the accent (tonos), the
  diaeresis, the two together (ΐ, ΰ) and the final sigma (ς). Pecita has it too, by chance of its
  very large glyph set; the two CJK fonts have only the unaccented letters; no other font has Greek.
- **Height**: it stays the "H": Π has the same top, Α, Δ and Ω overshoot by about 1 %.
- **Geometry**: the accent and the dots of the diaeresis are detached marks, one strip piece each
  (§5, isolated marks and dots).
- **Tight bowls**: in α (and in в, е of the Cyrillic) the bowl comes close to the stem, closer
  than two channels side by side. "Γειά σου" asks for 17 cm at 15 cm and more at larger sizes
  before the two stop sharing a channel; under that the sign is built with the usual note. It is
  inside the letter: letter spacing (SPEC §4quater) does not change it.
- **Font card**: the card keeps its sample "Привет", but when the typed text is beyond Latin and the
  font has all of it, the card shows the text itself. This holds for every card with a sample: a
  Greek text shows in Greek on Comfortaa, a Hebrew one on both Hebrew fonts.
- **Suggestion**: a Greek text in a font without Greek gets "Comfortaa has them all." (fonts with a
  script come first, `fontWithAll`).
- **Not done**: polytonic Greek (breathings, circumflex) is not checked; a dedicated Greek
  handwriting font, should one be asked for.

### Missing letters on the font cards

A browser draws a letter the font lacks in another font, silently: the thumbnail of Wire One showed
"ağaç" with a bold ğ that the sign would not have. So (`src/fonts/coverage.ts`):

- When the typed text is not plain ASCII, every card whose font is not `lazy` is checked against
  the same file the generator reads. A font that lacks letters shows them under its name ("no ğ",
  at most four, then "…"; "none of these letters" if none is left), its thumbnail leaves them out
  as the sign will, and it is dimmed. It can still be chosen.
- A card with its own sample (Привет, नमस्ते, สวัสดี) keeps the sample and gets only the note.
- The note next to the LED count names a font that has every letter: "… Sacramento has them all."
  It is the first card that has them; for a text beyond Latin, the fonts of a script come first
  (Kanit for Thai, not a Latin font that happens to carry it). Chinese and Japanese files are not
  downloaded to answer: the script of the text points to them.
- The parsers are loaded only when a text needs the check: "Ciao" never asks for them.

### Arabic and Hebrew

Both are written from right to left. Arabic letters also join, and each has up to four shapes
according to its place in the word; Hebrew letters stand apart, with five final forms that are
characters of their own and are already in the text.

- **Fonts**: Playpen Sans Arabic Light for Arabic; for Hebrew two, because they are two ways of
  writing: Varela Round (square letters, as on signs and in print) and Playpen Sans Hebrew Light
  (cursive handwriting, the same family as the Arabic). All three carry Latin. The Playpen files are
  static Light instances of the variable ones (`public/fonts/README.md`).
- **Trial** (28 November 2026), "مرحبا" and "שלום" at 120 mm through the whole pipeline, default strip:

  | Arabic | Strip pieces | LEDs | Minimum height asked | Dot of ب |
  |---|---|---|---|---|
  | Tajawal Light | 4 | 122 | none | lost |
  | Almarai Light | 5 | 114 | none | lost |
  | IBM Plex Sans Arabic Light | 5 | 94 | 132 mm | lost |
  | Playpen Sans Arabic Light | 5 | 94 | none | lit |
  | Lemonada Light | 7 | 142 | 135 mm | lit |
  | Rubik Light | 5 | 90 | 129 mm | lost |

  | Hebrew | Strip pieces | LEDs | Style |
  |---|---|---|---|
  | Varela Round | 5 | 136 | square, round terminals |
  | Playpen Sans Hebrew Light | 4 | 145 | cursive handwriting |
  | Heebo Light | 5 | 153 | square, sharp |
  | Rubik Light | 5 | 146 | square, round |

  The lost dots were round discs: see "Round dots" below. They are lit now in every font, so the
  column no longer rules a font out.
- **Shaping**: `shaper: "harfbuzz"`. Runs of Arabic go to harfbuzz with script `Arab` and language
  `ar`, runs of Hebrew with `Hebr` and `he`. Lam and alef fuse into one glyph (لا).
- **Right to left** (`visualRuns` in `src/fonts/shaper.ts`): the embedding levels of the Unicode
  bidirectional algorithm come from `bidi-js` (12 KB, loaded with harfbuzz, only for the fonts that
  ask for it). A script run is split where the level changes, each piece is shaped in its own
  direction, and the pieces are put in visual order by rule L2. Within a right-to-left piece harfbuzz
  already returns the glyphs from left to right. So in "שלום 2026" the number reads left to right
  and is drawn to the left of the word; brackets are mirrored by harfbuzz.
- **Base direction**: that of the first letter with a direction, as in a text field with
  `dir="auto"` (which the text field of the page now has). "Ciao שלום" is a left-to-right line with
  a Hebrew word; "שלום Ciao" a right-to-left line with a Latin word, drawn on the left. This replaces
  the outline, which took the direction from the font: no `direction` field in the registry.
- **Always the same letter**: Playpen Sans rotates four drawings of every letter (`calt`), so that
  handwriting does not look typed. It is switched off (`features: ["-calt"]`): on a sign a letter is
  always the same and does not change when another letter of the word does. Joining forms are other
  features (`init`, `medi`, `fina`, `rlig`) and stay on. The thumbnails switch it off in CSS too.
- **Height**: `heightGlyph` ا for Arabic (ل is as tall; the Latin "H" of the font too). For Hebrew ה:
  ל rises 24–41 % above it, final letters hang below. The real footprint is that of the bbox.
- **Dots**: in Playpen Sans Arabic two dots are written as a dash and three as a caret, as by hand:
  each group is one short stroke and becomes one strip piece (§5, isolated marks). A test checks
  that no component of the drawing, for every dotted letter, is left without an LED.
- **Vowel marks** (harakat, niqqud): they are drawn where harfbuzz puts them and lit like the other
  marks, one LED each. The outline removed them with a warning; they are few on a sign and whoever
  types them wants them. They make many small pieces: the price says so.
- **Groups**: `glyphs[].char` is the letter, or the fused group (لا), listed from left to right as
  drawn: "مرحبا" is ا ب ح ر م.
- **Geometry**: the stroke that joins Arabic letters is continuous, as in Sacramento; letters that do
  not join the next one (ا د ذ ر ز و) break the word into pieces. The direction of the segments
  (DIN → DOUT) stays "smaller x, then smaller y": it is wiring, not reading. DXF from the back: no change.
- **Not done**: Persian and Urdu forms (the font has the letters, the language passed is always
  `ar`); Yiddish; kashida. Not tried.

### Round dots

A dot drawn as a full disc (the dot of "i" in Comfortaa, Beon, Poppins and M PLUS Rounded, the dots
of ö and ё, "!" and "?", the dots of most Arabic fonts) thins down to one pixel: a node with no
edge, which the graph dropped without a warning, so the dot was not in the sign. Since 28 November
2026 `trace` (`src/geometry/graph.ts`) turns such a node into the smallest closed loop; from there it
is a dot like the ring-shaped one of Sacramento and follows `I_DOT_MODE`: a piece of its own with
one LED. The admin warning "Dot smaller than the LED pill" tells when the pill is larger than the
drawing.

### Text shaping

- **Normalization**: the text of the order is NFC, in **logical order** (as it was typed).
  The visual order is computed by the pipeline, never the saved order.
- **Arabic, Hebrew, bidirectional lines**: see "Arabic and Hebrew" above.
- **Chinese and Japanese**: `shaper: "opentype"`, one glyph per character, horizontal from left to
  right. Vertical writing: out of scope.
- **Missing character**: the rule of §5 [A] stays (warning with U+XXXX, character skipped). No automatic
  fallback font: a sign with two different fonts is not generated silently.

### Height

The height the customer asks for cannot be the top of the "H". `heightGlyph` per script:

| Script | `heightGlyph` | The height is |
|---|---|---|
| Chinese, Japanese | 永 | the height of the character box (from the lowest to the highest point) |
| Hindi | क | from the baseline to the top of the horizontal line above |
| Arabic | ا (isolated alef) | from the baseline to the top of the alef |
| Hebrew | ה | from the baseline to the top of the letter |

`capHeightMeasured` holds that measurement; `xHeightMeasured` can be `null`. The real footprint
(Arabic descenders, the Hebrew lamed that rises) stays that of the bbox, already shown to the customer.

### Geometry: what changes

- **Chinese and Japanese**: a character is made of many separate strokes, often straight and with sharp
  cusps. Every stroke is a segment, with its two slots: 永 is about 5 segments, a dense character
  has 15–20. Consequences, all already foreseen by the pipeline but with much higher numbers:
  - the minimum height is set by the distance between strokes (`CHANNEL_W + 2·WALL + MIN_GAP`), not by the
    curves: a minimum of 250–400 mm is expected for dense characters;
  - `COVERAGE_MIN` (0.85) is easily violated: slots and cut leftovers weigh on short strokes;
  - solder joints, segments and price (§12.5) grow with the number of strokes; the controller limits
    (§2) are reached sooner.
  An understandable constraint is added (§12.4): "This character needs at least N cm".
- **Arabic and Hebrew**: dots, vowel marks, joined strokes and direction of the segments are in
  "Arabic and Hebrew" above.

### Loading

CJK fonts weigh a few MB each (M PLUS Rounded 1c about 3 MB per weight; LXGW WenKai more: to be
measured). With `lazy: true`:

- the file is downloaded when the font is chosen, with a progress indicator; the page stays on "Ciao"
  until it is ready;
- it does not enter preloading or the thumbnails of the Font tool (static SVG thumbnail, generated
  once and saved in `public/fonts/thumbs/`);
- admin regenerates from the same file: no different subsets between customer and admin. If a
  subset is made to lighten it, it is **a single file** per font, with the list of characters in the registry.

### Customer page (§12)

- The Font tool shows the fonts grouped by script, with the name in the script itself
  (中文, 日本語, العربية, עברית).
- If the typed text contains characters of a script that the chosen font does not have, the page
  **suggests** the right font with one tap; it does not change it by itself.
- The text field has `dir="auto"`. The initial example does not change with the font: the card
  of the font shows a sample in its script (中文, 日本語, مرحبا, שלום).
- The path editor (§5bis) works without changes: it works on segments, not on letters.
- §12.8: scripts not listed, vertical text and multiple lines stay with the custom quote.

### Order (§6)

No new field: `fontId` is enough, script and direction come from the registry. `generatorVersion`
goes up; no schema migration.

### Phases

0. **Trial on the pipeline**: for every font, in `debug.html`, the four sample words at 200 and
   400 mm. What to look at: stroke width (variation), spurious branches, number of segments, minimum
   height, coverage. Here the font is confirmed or the fallback is taken.
1. Extended registry + `heightGlyph` + `lazy` loading. Chinese and Japanese already work here.
2. `shaper: "harfbuzz"` + bidi. Hindi, Thai, then Arabic and Hebrew together.
3. Customer page: groups by script, font suggestion, constraints and messages.

### Tests

- Registry measurements equal to the TTF for `heightGlyph` (as today for "H").
- Arabic: "مرحبا" produces the expected joined forms (number of connected components of the bitmap = number
  of joined groups + dots), and the visual order goes from right to left.
- Hebrew: "שלום" has the final mem on the left; "שלום 2026" keeps the number in LTR order.
- 永 at 300 mm: 5 segments, no branch shorter than the stroke, same topology at 8, 10 and 12 px/mm.
- Byte-for-byte determinism of [A] for the four words, in Node and in the worker.
- Arabic: no component of the drawing without an LED, for every letter with dots.
- Smoke: choosing a `lazy` font the page gives no network errors and the 2D arrives.

### Open questions

- Weight of the CJK fonts on the first load from mobile: to be measured. harfbuzzjs weighs 440 KB and is
  downloaded only with a font that asks for it.
- Other languages in Devanagari (Marathi, Nepali, Sanskrit): the font covers them, but the language passed
  to harfbuzz is always `hi` and some local forms may differ. Not tried.
- Chinese: should the menu distinguish simplified and traditional, or is one font that covers both enough?
- Korean: outside this section.
- Thai has no spaces between words: a long line cannot be broken by the page. Not a problem today
  (one line per sign).
