// Walls behind the sign in the preview (SPEC §12.2, "Wall"). They are drawn by the wall shader, in
// millimetres, so bricks and grain keep their real size next to the sign. Only looks: nothing here
// reaches the order.

export type WallStyle = 'plain' | 'plaster' | 'brick' | 'dark';

/** Tap order of the Wall button. `plain` is the grey the preview has always had. */
export const WALL_STYLES: readonly WallStyle[] = ['plain', 'plaster', 'brick', 'dark'];

/** Index of the style in the shader. */
export function wallStyleIndex(style: WallStyle): number {
  return WALL_STYLES.indexOf(style);
}

export function nextWallStyle(current: WallStyle): WallStyle {
  return WALL_STYLES[(wallStyleIndex(current) + 1) % WALL_STYLES.length]!;
}

export function parseWallStyle(value: string | null | undefined): WallStyle {
  return WALL_STYLES.includes(value as WallStyle) ? (value as WallStyle) : 'plain';
}

/** A brick with its joint, mm: the pitch of the pattern in the shader. */
export const BRICK_PITCH_MM = { x: 220, y: 70 } as const;
export const BRICK_JOINT_MM = 10;

/**
 * Whether the texts drawn over the preview need dark ink: only white plaster in daylight is that
 * bright. With the sign lit the room is dimmed and every wall takes the light texts.
 */
export function wallIsLight(style: WallStyle, lit: boolean): boolean {
  return style === 'plaster' && !lit;
}

/** How much of the daylight the textured walls keep when the sign is lit. */
export const WALL_DIM_LIT = 0.42;
