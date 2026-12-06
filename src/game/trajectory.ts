import { BALL_RADIUS } from './constants';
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

function findCueImpactEvent(events: PhysicsEvent[]): PhysicsEvent | null {
  for (const ev of events) {
    if (ev.type === 'ball_ball' && (ev.ballA === 0 || ev.ballB === 0)) return ev;
    if (ev.type === 'ball_rail' && ev.ballA === 0) return ev;
    if (ev.type === 'ball_pocket' && ev.ballA === 0) return ev;
  }
  return null;
}

/**
 * Forward-simulate the exact billiard physics engine with sub-pixel contact bisection
 * on the cue ball's primary collision so the ghost ball, contact point, and cut angle
 * glide continuously across every 0.01-degree aim adjustment (zero step-jumping).
 *
 * When `extendedHint` is true (active Pro Physics Hint), continues simulating real
 * cloth friction, spin deflection, and multi-rail rebounds until BOTH the cue ball and
 * target object ball come to rest or pocket.
 */
export function computeTrajectoryPreview(
  balls: Ball[],
  match: MatchState,
  aimAngle: number,
  power: number,
  spin: SpinInput,
  guideLevel: AimGuideLevel = 'full',
  extendedHint: boolean = false
): TrajectoryPreview | null {
  const cueSource = balls.find((b) => b.id === 0);
  if (!cueSource || cueSource.pocketed) return null;

  let simBalls = cloneBalls(balls);
  const previewPower = Math.max(0.24, Math.min(1, power));
  const { effectiveAngle } = strikeCueBall(simBalls, aimAngle, previewPower, spin);

  let simCue = simBalls.find((b) => b.id === 0)!;
  const record = createEmptyShotRecord();

  const cuePath: TrajectoryPoint[] = [{ x: simCue.x, y: simCue.y }];
  const cuePostPath: TrajectoryPoint[] = [];
  const objectPath: TrajectoryPoint[] = [];
  const objectBankPoints: Vec2[] = [];

  let ghostPos: Vec2 | null = null;
  let hitType: 'ball' | 'rail' | 'pocket' | 'none' = 'none';
  let targetBallId: number | null = null;
  let objectBankPoint: Vec2 | null = null;
  let objectWillPocket = false;
  let objectRailCount = 0;
  let cuePostRailCount = 0;

  const dt = 1 / 80;
  const maxSteps = extendedHint
    ? 520
    : guideLevel === 'full'
      ? 105
      : guideLevel === 'classic'
        ? 74
        : 46;
  const maxPostSteps = extendedHint
    ? 440
    : guideLevel === 'full'
      ? 52
      : guideLevel === 'classic'
        ? 30
        : 12;
  const maxCueRails = extendedHint ? 6 : 1;
  const maxObjRails = extendedHint ? 6 : guideLevel === 'full' ? 1 : 0;
  const postSubsteps = extendedHint ? 3 : 2;
  let postSteps = 0;

  const stepEvents: PhysicsEvent[] = [];
  const probeEvents: PhysicsEvent[] = [];

  for (let step = 0; step < maxSteps; step++) {
    if (hitType === 'none') {
      // Snapshot state before advancing so we can bisect exact sub-pixel contact instant
      const preStepBalls = cloneBalls(simBalls);
      stepEvents.length = 0;
      stepPhysics(simBalls, dt, record, stepEvents, 2);

      const impactEv = findCueImpactEvent(stepEvents);
      if (impactEv) {
        // Binary search exact first-contact instant to < 0.02 px precision (10 iterations -> dt / 1024)
        let lo = 0;
        let hi = dt;
        let exactEv: PhysicsEvent = impactEv;

        for (let bIter = 0; bIter < 10; bIter++) {
          const mid = (lo + hi) * 0.5;
          const probeBalls = cloneBalls(preStepBalls);
          probeEvents.length = 0;
          stepPhysics(probeBalls, mid, undefined, probeEvents, 2);
          const midEv = findCueImpactEvent(probeEvents);
          if (midEv) {
            hi = mid;
            exactEv = midEv;
          } else {
            lo = mid;
          }
        }

        // Advance to exact pre-impact tangent position for ghost ball
        const exactPreBalls = cloneBalls(preStepBalls);
        if (lo > 1e-6) {
          stepPhysics(exactPreBalls, lo, undefined, undefined, 2);
        }
        const preCue = exactPreBalls.find((b) => b.id === 0)!;
        ghostPos = { x: preCue.x, y: preCue.y };

        // For ball-ball contact, snap ghostPos onto exact 2*R tangent shell to eliminate 0.02px jitter
        if (exactEv.type === 'ball_ball') {
          const hitId = exactEv.ballA === 0 ? (exactEv.ballB ?? null) : exactEv.ballA;
          if (hitId !== null) {
            const targetPre = exactPreBalls.find((b) => b.id === hitId);
            if (targetPre) {
              const dx = preCue.x - targetPre.x;
              const dy = preCue.y - targetPre.y;
              const d = Math.hypot(dx, dy);
              if (d > 1e-4) {
                const tangentDist = BALL_RADIUS * 2;
                ghostPos = {
                  x: targetPre.x + (dx / d) * tangentDist,
                  y: targetPre.y + (dy / d) * tangentDist,
                };
              }
            }
          }
        }

        cuePath.push({ x: ghostPos.x, y: ghostPos.y });

        // Advance cleanly through the exact collision instant from exactPreBalls
        const postSlice = Math.max(dt * 0.015, hi - lo + dt * 0.01);
        const exactPostEvents: PhysicsEvent[] = [];
        stepPhysics(exactPreBalls, postSlice, record, exactPostEvents, 4);
        const resolvedEv = findCueImpactEvent(exactPostEvents) ?? exactEv;

        simBalls = exactPreBalls;
        simCue = simBalls.find((b) => b.id === 0)!;

        if (resolvedEv.type === 'ball_ball') {
          hitType = 'ball';
          targetBallId = resolvedEv.ballA === 0 ? (resolvedEv.ballB ?? null) : resolvedEv.ballA;
          cuePostPath.push({ x: ghostPos.x, y: ghostPos.y });
          const targetObj = simBalls.find((b) => b.id === targetBallId);
          if (targetObj) {
            objectPath.push({ x: targetObj.x, y: targetObj.y });
          }
        } else if (resolvedEv.type === 'ball_rail') {
          hitType = 'rail';
          cuePostPath.push({ x: ghostPos.x, y: ghostPos.y });
        } else {
          hitType = 'pocket';
          break;
        }
      } else {
        cuePath.push({ x: simCue.x, y: simCue.y });
        if (Math.hypot(simCue.vx, simCue.vy) < 6) break;
      }
    } else {
      stepEvents.length = 0;
      stepPhysics(simBalls, dt, record, stepEvents, postSubsteps);
      postSteps++;

      // Track cue post-collision trajectory (follow, draw, stun, or multi-rail rebound)
      if (!simCue.pocketed) {
        let cueHitRail = false;
        for (const ev of stepEvents) {
          if (ev.type === 'ball_rail' && ev.ballA === 0) {
            cuePostRailCount++;
            cueHitRail = true;
          }
        }
        if (cuePostRailCount <= maxCueRails && cuePostPath.length < (extendedHint ? 220 : 48)) {
          const last = cuePostPath[cuePostPath.length - 1];
          if (cueHitRail || !last || Math.hypot(simCue.x - last.x, simCue.y - last.y) > 4.5) {
            cuePostPath.push({ x: simCue.x, y: simCue.y });
          }
        }
      } else {
        for (const ev of stepEvents) {
          if (ev.type === 'ball_pocket' && ev.ballA === 0) {
            cuePostPath.push({ x: ev.x, y: ev.y });
          }
        }
      }

      // Track target object ball trajectory including predicted bank shot(s)!
      let targetObjMoving = false;
      if (hitType === 'ball' && targetBallId !== null) {
        const targetObj = simBalls.find((b) => b.id === targetBallId);
        if (targetObj) {
          for (const ev of stepEvents) {
            if (ev.type === 'ball_rail' && ev.ballA === targetBallId) {
              objectRailCount++;
              if (objectRailCount === 1) {
                objectBankPoint = { x: targetObj.x, y: targetObj.y };
              }
              if (objectRailCount <= maxObjRails) {
                objectBankPoints.push({ x: targetObj.x, y: targetObj.y });
                objectPath.push({ x: targetObj.x, y: targetObj.y });
              }
            }
            if (ev.type === 'ball_pocket' && ev.ballA === targetBallId) {
              objectWillPocket = true;
              objectPath.push({ x: ev.x, y: ev.y });
            }
          }

          if (!targetObj.pocketed) {
            const objSpeed = Math.hypot(targetObj.vx, targetObj.vy);
            targetObjMoving = objSpeed > 8;
            if (objectRailCount <= maxObjRails && objectPath.length < (extendedHint ? 220 : 72)) {
              const last = objectPath[objectPath.length - 1];
              if (!last || Math.hypot(targetObj.x - last.x, targetObj.y - last.y) > 5) {
                objectPath.push({ x: targetObj.x, y: targetObj.y });
              }
            }
          }
        }
      }

      const cueMoving = !simCue.pocketed && Math.hypot(simCue.vx, simCue.vy) > 8;

      if (extendedHint) {
        // Stop once BOTH cue ball and target ball have come to rest (or pocketed)
        if (!cueMoving && !targetObjMoving && postSteps > 8) {
          if (!simCue.pocketed) cuePostPath.push({ x: simCue.x, y: simCue.y });
          if (hitType === 'ball' && targetBallId !== null) {
            const targetObj = simBalls.find((b) => b.id === targetBallId);
            if (targetObj && !targetObj.pocketed) {
              objectPath.push({ x: targetObj.x, y: targetObj.y });
            }
          }
          break;
        }
      } else {
        if (objectWillPocket && postSteps >= 18) break;
      }

      if (postSteps >= maxPostSteps) break;
    }
  }

  const isLegalTarget =
    targetBallId !== null ? isLegalFirstHit(balls, match, targetBallId) : true;

  const decimatedCuePath = decimatePolyline(cuePath, 6);

  // Capture final resting positions when extended full-path hint is active
  let cueRestPos: Vec2 | null = null;
  let objectRestPos: Vec2 | null = null;
  if (extendedHint) {
    if (!simCue.pocketed) {
      cueRestPos = { x: simCue.x, y: simCue.y };
    }
    if (hitType === 'ball' && targetBallId !== null) {
      const targetObj = simBalls.find((b) => b.id === targetBallId);
      if (targetObj && !targetObj.pocketed) {
        objectRestPos = { x: targetObj.x, y: targetObj.y };
      }
    }
  }

  return {
    cuePath: decimatedCuePath,
    ghostPos,
    hitType,
    targetBallId,
    isLegalTarget,
    objectPath: !extendedHint && guideLevel === 'minimal' ? objectPath.slice(0, 8) : objectPath,
    objectBankPoint: extendedHint || guideLevel === 'full' ? objectBankPoint : null,
    objectBankPoints: extendedHint ? objectBankPoints : objectBankPoint ? [objectBankPoint] : [],
    objectWillPocket,
    cuePostPath: !extendedHint && guideLevel === 'minimal' ? [] : cuePostPath,
    cueRestPos,
    objectRestPos,
    isExtendedHint: extendedHint,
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
