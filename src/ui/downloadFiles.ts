// What "Download STL" gives: one archive with everything, whatever the sign (SPEC §12.9bis). A single
// file to save instead of three to five, which browsers stop to ask about. Pure module: no DOM.
import type { ZipEntry } from '../export/zip';
import { partFileName, plateSvgFileName, stlFileName } from './signSlug';

export interface ReadyStl {
  housing: ArrayBuffer;
  diffuser: ArrayBuffer;
  label: string;
  heightMm: number;
  diffuserOn: boolean;
  /** Backdrop: STL of the plate and laser cutting SVG. */
  plate: { stl: ArrayBuffer; svg: string } | null;
  /** Pieces for the print bed (SPEC §14). null: a single piece. */
  parts: { housing: ArrayBuffer[]; diffuser: ArrayBuffer[] } | null;
  /** Mount heads, mounting sheet and notes (SPEC §18.1). */
  mounts: ZipEntry[];
}

/** A few lines on what each file is and how it prints. */
export function downloadNotes(ready: Pick<ReadyStl, 'diffuserOn' | 'plate' | 'parts' | 'mounts'>): string {
  const pieces = ready.parts ? ready.parts.housing.length : 1;
  const lines = [
    'Ciao: files of your sign',
    '',
    pieces > 1
      ? `housing (${pieces} parts)  print as it is, back on the bed, in the colour of the sign. Join the parts in order, left to right.`
      : 'housing   print as it is, back on the bed, in the colour of the sign.',
  ];
  if (ready.diffuserOn) {
    lines.push(
      pieces > 1
        ? `diffuser (${pieces} parts) print in white, as it is: it is already turned over, plate on the bed and skirt up.`
        : 'diffuser  print in white, as it is: it is already turned over, plate on the bed and skirt up.',
    );
  }
  if (ready.plate) lines.push('backdrop  .svg for the laser (blue: holes, first; red: outline, last); .stl to see or print it.');
  if (ready.mounts.length > 0) lines.push('mounts/   heads to hang the sign without a backdrop: see mounts/README.txt.');
  lines.push('', 'The LED strip stands on the left wall of the channel, LEDs towards the skirt of the diffuser.', '');
  return lines.join('\r\n');
}

/** The files of the archive, in the order they are listed: sign, backdrop, mounts, notes. */
export function downloadEntries(ready: ReadyStl): ZipEntry[] {
  const files: ZipEntry[] = [];
  if (ready.parts) {
    const count = ready.parts.housing.length;
    ready.parts.housing.forEach((data, i) => {
      files.push({ name: partFileName(ready.label, ready.heightMm, 'housing', i + 1, count), data });
    });
    if (ready.diffuserOn) {
      ready.parts.diffuser.forEach((data, i) => {
        files.push({ name: partFileName(ready.label, ready.heightMm, 'diffuser', i + 1, count), data });
      });
    }
  } else {
    files.push({ name: stlFileName(ready.label, ready.heightMm, 'housing'), data: ready.housing });
    if (ready.diffuserOn) files.push({ name: stlFileName(ready.label, ready.heightMm, 'diffuser'), data: ready.diffuser });
  }
  if (ready.plate) {
    files.push({ name: stlFileName(ready.label, ready.heightMm, 'backdrop'), data: ready.plate.stl });
    files.push({ name: plateSvgFileName(ready.label, ready.heightMm), data: ready.plate.svg });
  }
  for (const file of ready.mounts) files.push({ name: `mounts/${file.name}`, data: file.data });
  files.push({ name: 'README.txt', data: downloadNotes(ready) });
  return files;
}
