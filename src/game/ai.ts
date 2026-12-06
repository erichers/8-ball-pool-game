import { BALL_RADIUS, HEAD_STRING_X, POCKETS, TABLE_CENTER_Y, TABLE_HEIGHT, TABLE_WIDTH } from './constants';
import { findNearestValidCuePos } from './physics';
import { getLegalTargetIds } from './rules';
import type { AIDifficulty, Ball, MatchState, SpinInput, Vec2 } from './types';

export interface AIShotPlan {
  aimAngle: number;
  power: number;
  spin: SpinInput;
  cuePlacement?: Vec2;
  targetBallId: number | null;
  targetPocketId: string | null;
}

function segmentClearOfBalls(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  balls: Ball[],
  ignoreIds: Set<number>
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return true;
  const clearance = BALL_RADIUS * 2.02;

  for (const b of balls) {
    if (b.pocketed || ignoreIds.has(b.id)) continue;
    const t = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.y - ay) * dy) / lenSq));
    const px = ax + t * dx;
    const py = ay + t * dy;
    if (Math.hypot(b.x - px, b.y - py) < clearance) {
      return false;
    }
  }
  return true;
}

/** Choose an intelligent ball-in-hand position for AI to line up the cleanest legal shot */
export function planAICuePlacement(balls: Ball[], match: MatchState): Vec2 {
  const legalIds = getLegalTargetIds(balls, match);
  let bestPos: Vec2 = { x: HEAD_STRING_X - 40, y: TABLE_CENTER_Y };
  let bestScore = -Infinity;

  const minX = BALL_RADIUS + 20;
  const maxX = match.ballInHandBehindLine ? HEAD_STRING_X - BALL_RADIUS - 6 : TABLE_WIDTH - 40;

  for (const id of legalIds) {
    const obj = balls.find((b) => b.id === id);
    if (!obj || obj.pocketed) continue;

    for (const p of POCKETS) {
      const toPocketX = p.x - obj.x;
      const toPocketY = p.y - obj.y;
      const distP = Math.hypot(toPocketX, toPocketY) || 1;
      const ux = toPocketX / distP;
      const uy = toPocketY / distP;

      // Ideal cue ball spot: straight behind the object ball along the pocket line
      for (const standoff of [110, 175, 240]) {
        const cx = obj.x - ux * standoff;
        const cy = obj.y - uy * standoff;
        if (cx < minX || cx > maxX || cy < 30 || cy > TABLE_HEIGHT - 30) continue;

        const valid = findNearestValidCuePos(balls, cx, cy, match.ballInHandBehindLine);
        if (Math.hypot(valid.x - cx, valid.y - cy) > 12) continue;

        const ignore = new Set<number>([0, obj.id]);
        if (!segmentClearOfBalls(obj.x, obj.y, p.x, p.y, balls, ignore)) continue;
        if (!segmentClearOfBalls(valid.x, valid.y, obj.x, obj.y, balls, ignore)) continue;

        const score = 1000 - distP * 0.6 - Math.abs(standoff - 150) * 0.4;
        if (score > bestScore) {
          bestScore = score;
          bestPos = valid;
        }
      }
    }
  }

  return findNearestValidCuePos(balls, bestPos.x, bestPos.y, match.ballInHandBehindLine);
}

/**
 * Evaluate all legal direct shots (and bank shots for Club/Master) and return a realistic AI shot plan.
 */
export function planAIShot(
  balls: Ball[],
  match: MatchState,
  rng: () => number = Math.random
): AIShotPlan {
  const cue = balls.find((b) => b.id === 0);
  if (!cue) {
    return { aimAngle: 0, power: 0.6, spin: { x: 0, y: 0 }, targetBallId: null, targetPocketId: null };
  }

  // Break shot: powerful slightly off-center hit with mild follow
  if (match.isBreakShot) {
    const apex = balls.find((b) => b.id === 1 && !b.pocketed);
    const angle = apex ? Math.atan2(apex.y - cue.y, apex.x - cue.x) : 0;
    const jitter = (rng() - 0.5) * 0.015;
    return {
      aimAngle: angle + jitter,
      power: 0.94,
      spin: { x: 0, y: 0.2 },
      targetBallId: apex?.id ?? null,
      targetPocketId: null,
    };
  }

  const difficulty: AIDifficulty = match.difficulty;
  const legalIds = getLegalTargetIds(balls, match);
  const legalBalls = balls.filter((b) => !b.pocketed && legalIds.includes(b.id));

  let bestScore = -Infinity;
  let bestPlan: AIShotPlan | null = null;

  // 1. Direct pocketing shots
  for (const obj of legalBalls) {
    for (const p of POCKETS) {
      const dxP = p.x - obj.x;
      const dyP = p.y - obj.y;
      const distObjToPocket = Math.hypot(dxP, dyP);
      if (distObjToPocket < 1) continue;

      const ux = dxP / distObjToPocket;
      const uy = dyP / distObjToPocket;

      // Ghost cue ball position at contact
      const ghostX = obj.x - ux * (BALL_RADIUS * 2);
      const ghostY = obj.y - uy * (BALL_RADIUS * 2);

      // Ensure ghost is inside table
      if (
        ghostX < BALL_RADIUS ||
        ghostX > TABLE_WIDTH - BALL_RADIUS ||
        ghostY < BALL_RADIUS ||
        ghostY > TABLE_HEIGHT - BALL_RADIUS
      ) {
        continue;
      }

      const dxC = ghostX - cue.x;
      const dyC = ghostY - cue.y;
      const distCueToGhost = Math.hypot(dxC, dyC);
      if (distCueToGhost < 2) continue;

      const cux = dxC / distCueToGhost;
      const cuy = dyC / distCueToGhost;

      // Cut alignment: 1.0 = straight in, 0.0 = 90 degree impossible cut
      const alignment = cux * ux + cuy * uy;
      if (alignment < 0.22) continue;

      const ignore = new Set<number>([0, obj.id]);
      const cueClear = segmentClearOfBalls(cue.x, cue.y, ghostX, ghostY, balls, ignore);
      const objClear = segmentClearOfBalls(obj.x, obj.y, p.x, p.y, balls, ignore);

      if (!cueClear || !objClear) continue;

      // Estimate scratch risk: does straight-in shot send cue ball into same pocket?
      let scratchPenalty = 0;
      if (alignment > 0.94) scratchPenalty = 40;

      // Prefer clean straight/moderate cuts and shorter distances
      const score =
        alignment * 520 -
        distObjToPocket * 0.42 -
        distCueToGhost * 0.26 +
        (p.isCorner ? 22 : 0) -
        scratchPenalty;

      if (score > bestScore) {
        bestScore = score;
        const aimAngle = Math.atan2(dyC, dxC);
        const totalDist = distCueToGhost + distObjToPocket;
        const power = Math.max(0.32, Math.min(0.84, 0.24 + totalDist / 1350 + (1 - alignment) * 0.2));

        // Master/Club AI chooses smart draw or follow to avoid scratch & hold position
        let spin: SpinInput = { x: 0, y: 0 };
        if (difficulty !== 'novice') {
          if (alignment > 0.92) {
            spin = { x: 0, y: -0.45 }; // Stop/draw shot to prevent following into pocket
          } else if (difficulty === 'master') {
            spin = { x: 0, y: 0.22 }; // Gentle natural follow
          }
        }

        bestPlan = {
          aimAngle,
          power,
          spin,
          targetBallId: obj.id,
          targetPocketId: p.id,
        };
      }
    }
  }

  // 2. Bank shot evaluation (Club & Master) if no easy direct shot found
  if ((!bestPlan || bestScore < 130) && difficulty !== 'novice') {
    for (const obj of legalBalls) {
      for (const p of POCKETS) {
        // Reflect pocket across top (y=0) and bottom (y=TABLE_HEIGHT) cushions
        const mirroredTargets = [
          { x: p.x, y: -p.y },
          { x: p.x, y: TABLE_HEIGHT * 2 - p.y },
        ];
        for (const mp of mirroredTargets) {
          const dxM = mp.x - obj.x;
          const dyM = mp.y - obj.y;
          const distM = Math.hypot(dxM, dyM);
          if (distM < 1) continue;
          const ux = dxM / distM;
          const uy = dyM / distM;
          const ghostX = obj.x - ux * (BALL_RADIUS * 2);
          const ghostY = obj.y - uy * (BALL_RADIUS * 2);
          const dxC = ghostX - cue.x;
          const dyC = ghostY - cue.y;
          const distC = Math.hypot(dxC, dyC);
          if (distC < 4) continue;
          const alignment = (dxC / distC) * ux + (dyC / distC) * uy;
          if (alignment < 0.45) continue;

          const ignore = new Set<number>([0, obj.id]);
          if (!segmentClearOfBalls(cue.x, cue.y, ghostX, ghostY, balls, ignore)) continue;

          const bankScore = alignment * 300 - distM * 0.28 - distC * 0.22;
          if (bankScore > bestScore) {
            bestScore = bankScore;
            bestPlan = {
              aimAngle: Math.atan2(dyC, dxC),
              power: Math.max(0.45, Math.min(0.82, 0.35 + (distM + distC) / 1600)),
              spin: { x: 0, y: 0.1 },
              targetBallId: obj.id,
              targetPocketId: p.id,
            };
          }
        }
      }
    }
  }

  // 3. Fallback safety / contact shot: hit nearest unobstructed legal ball
  if (!bestPlan && legalBalls.length > 0) {
    let fallbackBall = legalBalls[0];
    let minD = Infinity;
    for (const obj of legalBalls) {
      const d = Math.hypot(obj.x - cue.x, obj.y - cue.y);
      const ignore = new Set<number>([0, obj.id]);
      const clear = segmentClearOfBalls(cue.x, cue.y, obj.x, obj.y, balls, ignore);
      const weighted = clear ? d : d + 800;
      if (weighted < minD) {
        minD = weighted;
        fallbackBall = obj;
      }
    }
    // Pick nearest pocket to fallback ball for any required 8-ball call
    let nearestPocket = POCKETS[0].id;
    let nearestPocketDist = Infinity;
    for (const p of POCKETS) {
      const pd = Math.hypot(p.x - fallbackBall.x, p.y - fallbackBall.y);
      if (pd < nearestPocketDist) {
        nearestPocketDist = pd;
        nearestPocket = p.id;
      }
    }
    bestPlan = {
      aimAngle: Math.atan2(fallbackBall.y - cue.y, fallbackBall.x - cue.x),
      power: 0.48,
      spin: { x: 0, y: 0 },
      targetBallId: fallbackBall.id,
      targetPocketId: nearestPocket,
    };
  }

  if (!bestPlan) {
    return { aimAngle: 0, power: 0.5, spin: { x: 0, y: 0 }, targetBallId: null, targetPocketId: null };
  }

  // Apply realistic human-like aim jitter according to difficulty
  const maxJitterRad =
    difficulty === 'novice' ? 0.042 : difficulty === 'club' ? 0.014 : 0.003;
  const jitter = (rng() - 0.5) * 2 * maxJitterRad;

  return {
    ...bestPlan,
    aimAngle: bestPlan.aimAngle + jitter,
  };
}
