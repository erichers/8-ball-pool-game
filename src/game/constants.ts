import type { ClothThemeId, Pocket, WallSegment } from './types';

export const TABLE_WIDTH = 1000;
export const TABLE_HEIGHT = 500;
export const BALL_RADIUS = 14.2;

/** Head string (kitchen line) X coordinate: 1/4 of table length */
export const HEAD_STRING_X = TABLE_WIDTH * 0.25;
/** Foot spot X coordinate: 3/4 of table length */
export const FOOT_SPOT_X = TABLE_WIDTH * 0.75;
export const TABLE_CENTER_Y = TABLE_HEIGHT * 0.5;

/** Physics constants calibrated to authentic 9-ft (2.54m = 1000px => 394 px/m) worsted cloth */
export const GRAVITY = 3860; // 9.81 m/s^2 * 394 px/m
export const MU_SLIDE = 0.17; // kinetic sliding friction (worsted Simonis cloth)
export const MU_ROLL = 0.025; // rolling resistance (~96 px/s^2 => authentic 9-ft roll distance)
export const MU_SPIN_Z = 0.052; // vertical spin (sidespin) decay
export const BALL_RESTITUTION = 0.965; // phenolic resin ball-ball elasticity (crisp shockwave transfer)
export const RAIL_RESTITUTION = 0.82; // vulcanized rubber cushion restitution
export const JAW_RESTITUTION = 0.75; // pocket facing jaw restitution
export const BALL_COLLISION_FRICTION = 0.05; // collision-induced throw (CIT) & spin transfer
export const RAIL_SPIN_FACTOR = 0.30; // how strongly sidespin alters rail rebound angle
export const SWERVE_FACTOR = 0.014; // subtle cue-elevation swerve when sliding with sidespin
export const SQUIRT_MAX_RAD = 0.015; // subtle cue deflection with extreme side English (~0.85 deg)

export const MIN_SHOT_SPEED = 140;
export const MAX_SHOT_SPEED = 2750; // ~7.0 m/s (~16 mph) authentic tournament 8-ball break speed
export const MAX_SPIN_RADIUS = 0.84; // prevent miscue at extreme edge of cue ball
export const STOP_VEL_EPS = 7.5;
export const STOP_SPIN_EPS = 0.5;
export const PHYSICS_SUBSTEPS = 10;

/** Pocket openings & geometry */
const CORNER_MOUTH = 35;
const SIDE_MOUTH = 27;
const CORNER_CAPTURE_R = 25.5;
const SIDE_CAPTURE_R = 25.0;

export const POCKETS: Pocket[] = [
  { id: 'tl', x: 6, y: 6, radius: CORNER_CAPTURE_R, isCorner: true },
  { id: 'tm', x: TABLE_WIDTH / 2, y: -8, radius: SIDE_CAPTURE_R, isCorner: false },
  { id: 'tr', x: TABLE_WIDTH - 6, y: 6, radius: CORNER_CAPTURE_R, isCorner: true },
  { id: 'bl', x: 6, y: TABLE_HEIGHT - 6, radius: CORNER_CAPTURE_R, isCorner: true },
  { id: 'bm', x: TABLE_WIDTH / 2, y: TABLE_HEIGHT + 8, radius: SIDE_CAPTURE_R, isCorner: false },
  { id: 'br', x: TABLE_WIDTH - 6, y: TABLE_HEIGHT - 6, radius: CORNER_CAPTURE_R, isCorner: true },
];

function makeSegment(x1: number, y1: number, x2: number, y2: number, isJaw: boolean): WallSegment {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  // Normal pointing inward toward center of table (500, 250)
  let nx = -dy / len;
  let ny = dx / len;
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const toCenterX = TABLE_WIDTH * 0.5 - mx;
  const toCenterY = TABLE_HEIGHT * 0.5 - my;
  if (nx * toCenterX + ny * toCenterY < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { x1, y1, x2, y2, nx, ny, isJaw };
}

/** 6 main rubber cushions + 12 angled pocket jaws */
export const WALL_SEGMENTS: WallSegment[] = [
  // Main 6 rails
  makeSegment(CORNER_MOUTH, 0, TABLE_WIDTH / 2 - SIDE_MOUTH, 0, false), // Top-Left
  makeSegment(TABLE_WIDTH / 2 + SIDE_MOUTH, 0, TABLE_WIDTH - CORNER_MOUTH, 0, false), // Top-Right
  makeSegment(CORNER_MOUTH, TABLE_HEIGHT, TABLE_WIDTH / 2 - SIDE_MOUTH, TABLE_HEIGHT, false), // Bottom-Left
  makeSegment(TABLE_WIDTH / 2 + SIDE_MOUTH, TABLE_HEIGHT, TABLE_WIDTH - CORNER_MOUTH, TABLE_HEIGHT, false), // Bottom-Right
  makeSegment(0, CORNER_MOUTH, 0, TABLE_HEIGHT - CORNER_MOUTH, false), // Left
  makeSegment(TABLE_WIDTH, CORNER_MOUTH, TABLE_WIDTH, TABLE_HEIGHT - CORNER_MOUTH, false), // Right

  // Corner pocket angled jaws (45-degree chamfered facings)
  // Top-Left corner
  makeSegment(CORNER_MOUTH, 0, 12, -23, true),
  makeSegment(0, CORNER_MOUTH, -23, 12, true),
  // Top-Right corner
  makeSegment(TABLE_WIDTH - CORNER_MOUTH, 0, TABLE_WIDTH - 12, -23, true),
  makeSegment(TABLE_WIDTH, CORNER_MOUTH, TABLE_WIDTH + 23, 12, true),
  // Bottom-Left corner
  makeSegment(CORNER_MOUTH, TABLE_HEIGHT, 12, TABLE_HEIGHT + 23, true),
  makeSegment(0, TABLE_HEIGHT - CORNER_MOUTH, -23, TABLE_HEIGHT - 12, true),
  // Bottom-Right corner
  makeSegment(TABLE_WIDTH - CORNER_MOUTH, TABLE_HEIGHT, TABLE_WIDTH - 12, TABLE_HEIGHT + 23, true),
  makeSegment(TABLE_WIDTH, TABLE_HEIGHT - CORNER_MOUTH, TABLE_WIDTH + 23, TABLE_HEIGHT - 12, true),

  // Side pocket angled jaws
  makeSegment(TABLE_WIDTH / 2 - SIDE_MOUTH, 0, TABLE_WIDTH / 2 - 18, -24, true),
  makeSegment(TABLE_WIDTH / 2 + SIDE_MOUTH, 0, TABLE_WIDTH / 2 + 18, -24, true),
  makeSegment(TABLE_WIDTH / 2 - SIDE_MOUTH, TABLE_HEIGHT, TABLE_WIDTH / 2 - 18, TABLE_HEIGHT + 24, true),
  makeSegment(TABLE_WIDTH / 2 + SIDE_MOUTH, TABLE_HEIGHT, TABLE_WIDTH / 2 + 18, TABLE_HEIGHT + 24, true),
];

export interface BallVisualSpec {
  id: number;
  color: string;
  shade: string;
  isStripe: boolean;
}

/** Authentic phenolic tournament ball palette with high luminance separation on Ulric navy felt */
export const BALL_VISUALS: Record<number, BallVisualSpec> = {
  0: { id: 0, color: '#f7f4ec', shade: '#d4cec0', isStripe: false },
  1: { id: 1, color: '#eab308', shade: '#a16207', isStripe: false }, // Yellow
  2: { id: 2, color: '#2563eb', shade: '#1e3a8a', isStripe: false }, // Royal Blue
  3: { id: 3, color: '#dc2626', shade: '#7f1d1d', isStripe: false }, // Crimson Red
  4: { id: 4, color: '#7c3aed', shade: '#4c1d95', isStripe: false }, // Deep Violet
  5: { id: 5, color: '#ea580c', shade: '#9a3412', isStripe: false }, // Burnt Orange
  6: { id: 6, color: '#16a34a', shade: '#14532d', isStripe: false }, // Forest Green
  7: { id: 7, color: '#881337', shade: '#4c0519', isStripe: false }, // Burgundy Maroon
  8: { id: 8, color: '#18181b', shade: '#09090b', isStripe: false }, // Obsidian 8
  9: { id: 9, color: '#eab308', shade: '#a16207', isStripe: true },
  10: { id: 10, color: '#2563eb', shade: '#1e3a8a', isStripe: true },
  11: { id: 11, color: '#dc2626', shade: '#7f1d1d', isStripe: true },
  12: { id: 12, color: '#7c3aed', shade: '#4c1d95', isStripe: true },
  13: { id: 13, color: '#ea580c', shade: '#9a3412', isStripe: true },
  14: { id: 14, color: '#16a34a', shade: '#14532d', isStripe: true },
  15: { id: 15, color: '#881337', shade: '#4c0519', isStripe: true },
};

export interface ClothTheme {
  id: ClothThemeId;
  label: string;
  feltLight: string;
  feltMid: string;
  feltDark: string;
  cushionFace: string;
  railWoodOuter: string;
  railWoodInner: string;
  inlayAccent: string;
}

export const CLOTH_THEMES: Record<ClothThemeId, ClothTheme> = {
  'ulric-navy': {
    id: 'ulric-navy',
    label: 'Ulric Navy',
    feltLight: '#1c406b',
    feltMid: '#132e4f',
    feltDark: '#0c1f37',
    cushionFace: '#0b213b',
    railWoodOuter: '#251e18',
    railWoodInner: '#362a21',
    inlayAccent: '#c96a42',
  },
  'tournament-emerald': {
    id: 'tournament-emerald',
    label: 'Club Emerald',
    feltLight: '#195e43',
    feltMid: '#114732',
    feltDark: '#0a2f21',
    cushionFace: '#0c3726',
    railWoodOuter: '#271c16',
    railWoodInner: '#3b291f',
    inlayAccent: '#d28b4c',
  },
  'espresso-slate': {
    id: 'espresso-slate',
    label: 'Studio Slate',
    feltLight: '#33363d',
    feltMid: '#25282e',
    feltDark: '#191b20',
    cushionFace: '#1d1f24',
    railWoodOuter: '#221c17',
    railWoodInner: '#312720',
    inlayAccent: '#c96a42',
  },
};
