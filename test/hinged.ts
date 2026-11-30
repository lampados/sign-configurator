// Parameters the geometry tests were written on: a strip with 10 mm hinges that take 40° each (minimum
// radius 14.6 mm) in a 5.4 mm channel 8 mm deep, with round holes at the ends and along the path. The
// configurator's own defaults have moved on (strip standing on the wall, connector openings); these tests
// are about chains, cusps, anchors and holes, which work the same on any measurements.
import type { Params } from '../src/config';

export const HINGED: Partial<Params> = {
  STRIP_ID: 'cob-5mm',
  HINGE_PITCH: 10,
  HINGE_MAX_DEG: 40,
  CHANNEL_W: 5.4,
  CHANNEL_DEPTH: 8,
  WIRE_SLOT_W: 5.4,
  CONNECTOR_L: 0,
  CONNECTOR_W: 0,
  WIRE_HOLE_D: 8,
  PATH_HOLE_D: 4,
  TIE_HOLE_D: 0,
  DIFFUSER_LEDGE: 0,
  DIFFUSER_SKIRT_T: 0,
  // An anchor hole every ANCHOR_SPACING along each segment, in a 4 mm floor.
  ANCHOR_GRID: 0,
  // A dot one cut unit long.
  DOT_MIN_L: 0,
  ANCHOR_HOLE_DEPTH: 3,
  FLOOR: 4,
};
