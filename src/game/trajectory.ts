import { cloneBalls, createEmptyShotRecord, stepPhysics, strikeCueBall } from './physics';
import { isLegalFirstHit } from './rules';
import type {
  AimGuideLevel,
  Ball,
  MatchState,
  PhysicsEvent,
  SpinInput,
  TrajectoryPoint,
  TrajectoryPreview,
  Vec2,
} from './types';

/**
 * Forward-simulate the exact billiard physics engine for a short horizon to produce
 * physically faithful trajectory lines:
 * - Cue path (including real swerve curve under English)
 * - Ghost ball at first collision
 * - Object ball path INCLUDING predicted bank shot off rails
 * - Post-impact cue ball path (follow curve, stun, draw pullback, or English rail rebound)
 */
export function computeTrajectoryPreview(
  balls: Ball[],
  match: MatchState,
  aimAngle: number,
  power: number,
  spin: SpinInput,
  guideLevel: AimGuideLevel = 'full'
): TrajectoryPreview | null {
  const cueSource = balls.find((b) => b.id === 0);
  if (!cueSource || cueSource.pocketed) return null;

  const simBalls = cloneBalls(balls);
  const previewPower = Math.max(0.24, Math.min(1, power));
  const { effectiveAngle } = strikeCueBall(simBalls, aimAngle, previewPower, spin);

  const simCue = simBalls.find((b) => b.id === 0)!;
  const record = createEmptyShotRecord();

  const cuePath: TrajectoryPoint[] = [{ x: simCue.x, y: simCue.y }];
  const cuePostPath: TrajectoryPoint[] = [];
  const objectPath: TrajectoryPoint[] = [];

  let ghostPos: Vec2 | null = null;
  let hitType: 'ball' | 'rail' | 'pocket' | 'none' = 'none';
  let targetBallId: number | null = null;
  let objectBankPoint: Vec2 | null = null;
  let objectWillPocket = false;
  let objectRailCount = 0;
  let cuePostRailCount = 0;

  const dt = 1 / 75;
  const maxSteps = guideLevel === 'full' ? 95 : guideLevel === 'classic' ? 68 : 42;
  const maxPostSteps = guideLevel === 'full' ? 48 : guideLevel === 'classic' ? 28 : 10;
  let postSteps = 0;

  const stepEvents: PhysicsEvent[] = [];

  for (let step = 0; step < maxSteps; step++) {
    stepEvents.length = 0;
    stepPhysics(simBalls, dt, record, stepEvents, 2);

    if (hitType === 'none') {
      cuePath.push({ x: simCue.x, y: simCue.y });

      // Check if cue ball had its first event
      for (const ev of stepEvents) {
        if (ev.type === 'ball_ball' && (ev.ballA === 0 || ev.ballB === 0)) {
          hitType = 'ball';
          targetBallId = ev.ballA === 0 ? (ev.ballB ?? null) : ev.ballA;
          ghostPos = { x: simCue.x, y: simCue.y };
          cuePostPath.push({ x: simCue.x, y: simCue.y });
          const targetObj = simBalls.find((b) => b.id === targetBallId);
          if (targetObj) {
            objectPath.push({ x: targetObj.x, y: targetObj.y });
          }
          break;
        }
        if (ev.type === 'ball_rail' && ev.ballA === 0) {
          hitType = 'rail';
          ghostPos = { x: simCue.x, y: simCue.y };
          cuePostPath.push({ x: simCue.x, y: simCue.y });
          break;
        }
        if (ev.type === 'ball_pocket' && ev.ballA === 0) {
          hitType = 'pocket';
          ghostPos = { x: simCue.x, y: simCue.y };
          break;
        }
      }

      if (hitType === 'pocket') break;
      if (Math.hypot(simCue.vx, simCue.vy) < 6) break;
    } else {
      postSteps++;

      // Track cue post-collision trajectory (follow, draw, stun, or rail bank rebound)
      if (!simCue.pocketed) {
        for (const ev of stepEvents) {
          if (ev.type === 'ball_rail' && ev.ballA === 0) {
            cuePostRailCount++;
          }
        }
        if (cuePostRailCount <= 1 && cuePostPath.length < 48) {
          const last = cuePostPath[cuePostPath.length - 1];
          if (!last || Math.hypot(simCue.x - last.x, simCue.y - last.y) > 4.5) {
            cuePostPath.push({ x: simCue.x, y: simCue.y });
          }
        }
      }

      // Track target object ball trajectory including predicted bank shot!
      if (hitType === 'ball' && targetBallId !== null) {
        const targetObj = simBalls.find((b) => b.id === targetBallId);
        if (targetObj) {
          for (const ev of stepEvents) {
            if (ev.type === 'ball_rail' && ev.ballA === targetBallId) {
              objectRailCount++;
              if (objectRailCount === 1) {
                objectBankPoint = { x: targetObj.x, y: targetObj.y };
                objectPath.push({ x: targetObj.x, y: targetObj.y });
              }
            }
            if (ev.type === 'ball_pocket' && ev.ballA === targetBallId) {
              objectWillPocket = true;
              objectPath.push({ x: ev.x, y: ev.y });
            }
          }

          if (!targetObj.pocketed && objectRailCount <= (guideLevel === 'full' ? 1 : 0)) {
            const last = objectPath[objectPath.length - 1];
            if (!last || Math.hypot(targetObj.x - last.x, targetObj.y - last.y) > 5) {
              objectPath.push({ x: targetObj.x, y: targetObj.y });
            }
          }
        }
      }

      if (postSteps >= maxPostSteps) break;
      if (objectWillPocket && postSteps >= 18) break;
    }
  }

  const isLegalTarget =
    targetBallId !== null ? isLegalFirstHit(balls, match, targetBallId) : true;

  // Thin out dense cuePath points for smooth lightweight rendering
  const decimatedCuePath = decimatePolyline(cuePath, 6);

  return {
    cuePath: decimatedCuePath,
    ghostPos,
    hitType,
    targetBallId,
    isLegalTarget,
    objectPath: guideLevel === 'minimal' ? objectPath.slice(0, 8) : objectPath,
    objectBankPoint: guideLevel === 'full' ? objectBankPoint : null,
    objectWillPocket,
    cuePostPath: guideLevel === 'minimal' ? [] : cuePostPath,
    effectiveAngle,
  };
}

function decimatePolyline(pts: TrajectoryPoint[], minStep: number): TrajectoryPoint[] {
  if (pts.length <= 2) return pts;
  const out: TrajectoryPoint[] = [pts[0]];
  let last = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    if (Math.hypot(p.x - last.x, p.y - last.y) >= minStep) {
      out.push(p);
      last = p;
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
