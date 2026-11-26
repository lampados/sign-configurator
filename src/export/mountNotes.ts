// Notes that travel with the mount heads (SPEC §18.1): what to print, what to buy, how it goes together.
import { DEFAULT_PARAMS } from '../config';
import { MOUNT_DEFAULTS } from '../geometry/mounts';

export function mountNotes(points: number, screwDrop: number): string {
  const p = MOUNT_DEFAULTS;
  const screw = Math.floor(p.FIX_SEAT + DEFAULT_PARAMS.ANCHOR_HOLE_DEPTH);
  return [
    'Ciao: mounting without a backdrop',
    '',
    `The back of the sign has ${points} seat${points === 1 ? '' : 's'}, ${DEFAULT_PARAMS.ANCHOR_HOLE_D} mm wide, for M2.5 x 4 threaded inserts`,
    '(brass, 3.5 mm over the knurls). Press them in with a soldering iron, from the back.',
    '',
    `Print ${points} head${points === 1 ? '' : 's'} of the kind you use, as they are, without supports:`,
    '  mount-wall.stl    a keyhole that hangs on a screw in the wall (head up to 8 mm, shank 4 mm)',
    '  mount-skadis.stl  a hook for the slots of an IKEA SKADIS pegboard',
    `  mount-magnet.stl  a cup for a ${p.MAGNET_D} x ${p.MAGNET_T} mm disc magnet, which slides in from the side`,
    '',
    `Each head takes one M2.5 screw, at most ${screw} mm long under the head, into its insert.`,
    '',
    'IKEA SKADIS: mounting-sheet-skadis.svg shows the sign from the front over the slots of the board.',
    `The filled slots take a hook. The screw of a hook is ${Math.round(screwDrop * 10) / 10} mm below the centre of its slot:`,
    'the seats are already on the grid of the board, so all the hooks go in together.',
    '',
    'With a backdrop, the same inserts take the M2.5 screws that hold the plate.',
    '',
  ].join('\r\n');
}
