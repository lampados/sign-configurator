import { describe, expect, it } from 'vitest';
import { zipStore } from '../src/export/zip';
import { downloadEntries, downloadNotes, type ReadyStl } from '../src/ui/downloadFiles';
import { zipFileName } from '../src/ui/signSlug';

const stl = (n: number): ArrayBuffer => new Uint8Array(84 + n).buffer;
const MOUNTS = ['mount-wall.stl', 'mount-skadis.stl', 'mount-magnet.stl', 'mounting-sheet-skadis.svg', 'README.txt'];

function ready(over: Partial<ReadyStl> = {}): ReadyStl {
  return {
    housing: stl(1),
    diffuser: stl(2),
    label: 'Ciao',
    heightMm: 120,
    diffuserOn: true,
    plate: null,
    parts: null,
    mounts: MOUNTS.map((name) => ({ name, data: 'x' })),
    ...over,
  };
}

describe('Download STL: one archive, whatever the sign', () => {
  it('a plain sign: housing, diffuser, the mounts in their folder, the notes', () => {
    expect(downloadEntries(ready()).map((file) => file.name)).toEqual([
      'ciao-120mm-housing.stl',
      'ciao-120mm-diffuser.stl',
      ...MOUNTS.map((name) => `mounts/${name}`),
      'README.txt',
    ]);
    expect(zipFileName('Ciao', 120)).toBe('ciao-120mm.zip');
  });

  it('without the diffuser its file is left out; with a backdrop the plate and its laser file come along', () => {
    const names = downloadEntries(ready({ diffuserOn: false, plate: { stl: stl(3), svg: '<svg/>' }, mounts: [] })).map((file) => file.name);
    expect(names).toEqual(['ciao-120mm-housing.stl', 'ciao-120mm-backdrop.stl', 'ciao-120mm-backdrop.svg', 'README.txt']);
  });

  it('a sign split for the bed lists its parts instead of the whole pieces', () => {
    const names = downloadEntries(ready({ parts: { housing: [stl(1), stl(1)], diffuser: [stl(2), stl(2)] }, mounts: [] })).map((file) => file.name);
    expect(names).toEqual([
      'ciao-120mm-housing-1of2.stl',
      'ciao-120mm-housing-2of2.stl',
      'ciao-120mm-diffuser-1of2.stl',
      'ciao-120mm-diffuser-2of2.stl',
      'README.txt',
    ]);
  });

  it('the notes speak only of what is in the archive', () => {
    const plain = downloadNotes(ready({ diffuserOn: false, mounts: [] }));
    expect(plain).toContain('housing');
    expect(plain).not.toMatch(/diffuser {2}print|backdrop|mounts\//);
    const full = downloadNotes(ready({ plate: { stl: stl(3), svg: '<svg/>' }, parts: { housing: [stl(1), stl(1), stl(1)], diffuser: [] } }));
    expect(full).toContain('housing (3 parts)');
    expect(full).toContain('print in white');
    expect(full).toContain('backdrop');
    expect(full).toContain('mounts/README.txt');
  });

  it('the archive holds every file', () => {
    const zip = zipStore(downloadEntries(ready()));
    const count = new DataView(zip.buffer, zip.byteOffset, zip.byteLength).getUint16(zip.byteLength - 12, true);
    expect(count).toBe(2 + MOUNTS.length + 1);
  });
});
