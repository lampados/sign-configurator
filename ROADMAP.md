# Roadmap

What we are working on, what comes next, and what is further away. This is a shared project:
if something here matters to you, open an issue and say so. Dates are not promised.

Last updated: November 2026.

## Now

- **Sending a request to the shop.** "Send request" saves the design and hands it to the shop's
  cart, where the customer enters contact and shipping details. Being tested end to end.
- **A starting sign that can be ordered.** The sign the page opens with ("Ciao" in Sacramento)
  is too tight for the default 10 mm strip at every size. We need a better starting point.
- **Real prices for parts.** Power supplies and boxes already carry a price range. Controllers,
  LED strips, filament and backplate materials are next, each with a date and a source.
  You can help: tell us what you paid and where.

## Next

- **Translations.** One JSON file per language, English as the source. Italian, French, Spanish,
  Portuguese and Chinese first. An issue form will let anyone translate the interface without
  using git.
- **Joined handwriting.** The text-shaping engine that Hindi, Thai and Arabic use can fix joined
  scripts such as Pecita, whose letters do not connect today, and allow joined Russian handwriting.
- **Arabic and Hebrew checked by readers.** Both are in, but nobody who reads them has looked at the
  signs yet. If you do, tell us what looks wrong.
- **More fonts.** Seven more are checked and waiting. A font enters only with a licence that
  allows redistribution, stated by its author.
- **Mounting without a backdrop.** The download now carries three small printed heads (a keyhole
  for a wall screw, a hook for an IKEA SKÅDIS pegboard, a cup for a magnet) and the sign has its
  inserts on the grid of the board. Still to do: hooks that hide behind the stroke, and a wall
  drilling template.
- **Assembly time you can trust.** The strip now stands on the channel wall and is cut only where
  a stroke ends. The minutes per piece are a first estimate, to be timed on real signs.
- **A drawing of the channel** in Technical settings, with every parameter explained in a line.
- **An up-to-date specification.** It is detailed and now in English, but partly out of date.

## Later

- Splitting tall signs with horizontal cuts, movable cuts, and alignment pins between parts.
- Production files to download: hole drawings, bill of materials.
- A light for the dot of the "i" that is easier to wire.
- Per-letter transforms in the path editor, and one colour per segment.
- Prices recalculated on the server, so a quote can be automatic.

## Done recently

- English everywhere in the repository: specification, code comments, test titles, generator
  warnings and the names of the downloaded files.
- Cutting the sign into parts that fit your printer's plate, set in Technical settings.
- A menu of LED strips that fills in the measurements, with a scale drawing of each strip.
- Arabic (Playpen Sans Arabic) and Hebrew (Varela Round for square letters, Playpen Sans Hebrew for
  handwriting), written from right to left, with numbers and Latin words in their place.
- Letter spacing: move the letters apart or closer, under the text field. Fonts whose letters join
  can only be tightened.
- Greek, in Comfortaa: the whole alphabet with its accents. "Ciao Γειά" is one sign.
- Round dots are lit: the dot of "i" in the geometric fonts used to be left out without a word.
- Thai (Kanit), with vowel signs and tone marks placed above and below the letters as they
  should be. It also takes Latin: "Ciao รัก" is one sign.
- Turkish letters (ç, ğ, ı, İ, ö, ş, ü) in most of the fonts. A font that lacks a letter of your text
  now says so on its card, and the page names a font that has it.
- Hindi (Poppins), with letters that join and reorder as they should. It also takes Latin:
  "Ciao नमस्ते" is one sign.
- A Cyrillic font (Comfortaa), which also takes Latin: "Ciao Привет" is one sign.
- Chinese and Japanese fonts; five more Latin fonts.
- Saving, sharing and reopening a design; editing the paths by hand.

## How to take part

- [Report a problem or propose an idea](https://github.com/lampados/sign-configurator/issues)
- Add a part, with its price and where you found it: use the "+ Add one" form in the parts page.
