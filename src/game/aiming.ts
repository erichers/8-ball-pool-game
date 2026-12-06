import type { Vec2 } from './types';

/** Canonical signed shortest angular difference in [-PI, PI] */
export function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export interface AdaptiveDragAimParams {
  cuePos: Vec2;
  prevPt: Vec2;
  nextPt: Vec2;
  dtSec: number;
  isLockedOnBall: boolean;
  isFineModifier: boolean;
}

/**
 * Compute smooth, distance-clamped, speed-adaptive angular delta for canvas drag aiming.
 *
 * - Clamps minimum effective lever arm to 175 table units so dragging near the cue ball
 *   never spikes angular sensitivity.
 * - Uses quadratic speed-adaptive Vernier scaling: slow micro-drags yield ~6x finer
 *   precision (~0.04 deg/px), while fast sweeps maintain full 1.0x 360-degree responsiveness.
 * - Applies an additional target-contact precision cushion during slow drags when the
 *   trajectory is currently intersecting a target ball so players can walk the ghost ball
 *   millimeter-by-millimeter across every contact point (including thin cuts).
 */
export function computeAdaptiveDragAimDelta({
  cuePos,
  prevPt,
  nextPt,
  dtSec,
  isLockedOnBall,
  isFineModifier,
}: AdaptiveDragAimParams): number {
  const dx = nextPt.x - prevPt.x;
  const dy = nextPt.y - prevPt.y;
  const moveDist = Math.hypot(dx, dy);
  if (moveDist < 1e-4) return 0;

  const midX = (prevPt.x + nextPt.x) * 0.5;
  const midY = (prevPt.y + nextPt.y) * 0.5;
  const rx = midX - cuePos.x;
  const ry = midY - cuePos.y;
  const r = Math.hypot(rx, ry);
  if (r < 10) return 0;

  // Project pointer motion onto unit tangent perpendicular to cue->pointer ray
  const tangentialMove = (rx * dy - ry * dx) / r;

  // Minimum lever arm prevents wild angular jumps when finger/cursor is near the cue ball
  const effectiveRadius = Math.max(r, 175);
  const rawDelta = tangentialMove / effectiveRadius;

  // Speed-adaptive Vernier curve (table px / sec)
  const clampedDt = Math.max(0.008, Math.min(0.1, dtSec));
  const speed = moveDist / clampedDt;
  const speedNorm = Math.max(0, Math.min(1, (speed - 45) / 260));
  const speedGain = 0.16 + 0.84 * (speedNorm * speedNorm);

  // Extra fine-grain cushion while slowly dialing contact points on a target ball
  const targetGain = isLockedOnBall ? 0.45 + 0.55 * speedNorm : 1.0;

  // Explicit Shift/fine-aim modifier gives surgical micro-steps
  const fineGain = isFineModifier ? 0.18 : 1.0;

  return rawDelta * speedGain * targetGain * fineGain;
}

/**
 * Compute ultra-fine angular delta from vertical thumb movement on the Vernier Aim Wheel.
 * Slow micro-slides yield ~0.017 deg/px; normal slides yield ~0.032 deg/px.
 */
export function computeVernierWheelDelta(deltaScreenY: number, isFineModifier = false): number {
  const absY = Math.abs(deltaScreenY);
  if (absY < 1e-4) return 0;
  // Sub-pixel slow motion gets extra Vernier precision
  const baseRadPerPx = absY < 1.5 ? 0.0003 : 0.00056;
  return deltaScreenY * baseRadPerPx * (isFineModifier ? 0.35 : 1);
}
