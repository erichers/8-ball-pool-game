import {
  BALL_COLLISION_FRICTION,
  BALL_RADIUS,
  BALL_RESTITUTION,
  FOOT_SPOT_X,
  GRAVITY,
  HEAD_STRING_X,
  JAW_RESTITUTION,
  MAX_SHOT_SPEED,
  MAX_SPIN_RADIUS,
  MIN_SHOT_SPEED,
  MU_ROLL,
  MU_SLIDE,
  MU_SPIN_Z,
  PHYSICS_SUBSTEPS,
  POCKETS,
  RAIL_RESTITUTION,
  RAIL_SPIN_FACTOR,
  SQUIRT_MAX_RAD,
  STOP_SPIN_EPS,
  STOP_VEL_EPS,
  SWERVE_FACTOR,
  TABLE_CENTER_Y,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  WALL_SEGMENTS,
} from './constants';
import type { Ball, BallGroup, PhysicsEvent, Quat, ShotRecord, SpinInput, Vec2 } from './types';

export function getBallGroup(id: number): BallGroup {
  if (id === 0) return 'cue';
  if (id === 8) return 'eight';
  return id < 8 ? 'solid' : 'stripe';
}

export function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q.w, q.x, q.y, q.z) || 1;
  return { w: q.w / len, x: q.x / len, y: q.y / len, z: q.z / len };
}

/** Integrate 3D quaternion orientation from angular velocity vector (wx, wy, wz) over dt */
export function integrateBallQuat(q: Quat, wx: number, wy: number, wz: number, dt: number): Quat {
  const speed = Math.hypot(wx, wy, wz);
  if (speed < 1e-5) return q;
  const halfAngle = speed * dt * 0.5;
  const s = Math.sin(halfAngle) / speed;
  const dw = Math.cos(halfAngle);
  const dx = wx * s;
  const dy = wy * s;
  const dz = wz * s;
  // Hamilton product: dq * q
  return normalizeQuat({
    w: dw * q.w - dx * q.x - dy * q.y - dz * q.z,
    x: dw * q.x + dx * q.w + dy * q.z - dz * q.y,
    y: dw * q.y - dx * q.z + dy * q.w + dz * q.x,
    z: dw * q.z + dx * q.y - dy * q.x + dz * q.w,
  });
}

/** Deterministic initial 3D orientation so numbers face nicely upward on rack */
function initialBallQuat(id: number): Quat {
  const angle = (id * 0.6180339) * Math.PI;
  const tilt = 0.25 + (id % 3) * 0.12;
  return normalizeQuat({
    w: Math.cos(tilt * 0.5),
    x: Math.sin(tilt * 0.5) * Math.cos(angle),
    y: Math.sin(tilt * 0.5) * Math.sin(angle),
    z: 0,
  });
}

/** Create regulation 8-ball triangle rack: 8-ball in center, opposite groups on back corners */
export function createRack(): Ball[] {
  const balls: Ball[] = [];

  // Cue ball behind head string
  balls.push({
    id: 0,
    group: 'cue',
    x: HEAD_STRING_X - 24,
    y: TABLE_CENTER_Y,
    vx: 0,
    vy: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    q: { w: 1, x: 0, y: 0, z: 0 },
    pocketed: false,
    pocketAnim: 0,
  });

  // Regulation 8-ball order (row by row):
  // Row 0 (apex): 1
  // Row 1: 9, 2
  // Row 2: 3, 8, 10
  // Row 3: 11, 4, 12, 5
  // Row 4: 6, 13, 14, 7, 15 (back corners: 6 solid & 15 stripe)
  const rackIds = [
    [1],
    [9, 2],
    [3, 8, 10],
    [11, 4, 12, 5],
    [6, 13, 14, 7, 15],
  ];

  const spacing = BALL_RADIUS * 2 + 0.02;
  const rowStepX = spacing * Math.cos(Math.PI / 6);

  for (let row = 0; row < rackIds.length; row++) {
    const ids = rackIds[row];
    const x = FOOT_SPOT_X + row * rowStepX;
    const startY = TABLE_CENTER_Y - ((ids.length - 1) * spacing) * 0.5;
    for (let col = 0; col < ids.length; col++) {
      const id = ids[col];
      balls.push({
        id,
        group: getBallGroup(id),
        x,
        y: startY + col * spacing,
        vx: 0,
        vy: 0,
        wx: 0,
        wy: 0,
        wz: 0,
        q: initialBallQuat(id),
        pocketed: false,
        pocketAnim: 0,
      });
    }
  }

  return balls;
}

export function cloneBalls(balls: Ball[]): Ball[] {
  return balls.map((b) => ({
    ...b,
    q: { ...b.q },
    pocketTarget: b.pocketTarget ? { ...b.pocketTarget } : undefined,
  }));
}

export function clampSpin(spin: SpinInput): SpinInput {
  const mag = Math.hypot(spin.x, spin.y);
  if (mag <= MAX_SPIN_RADIUS) return { x: spin.x, y: spin.y };
  const scale = MAX_SPIN_RADIUS / mag;
  return { x: spin.x * scale, y: spin.y * scale };
}

export function powerToSpeed(power: number): number {
  const clamped = Math.max(0.02, Math.min(1, power));
  return MIN_SHOT_SPEED + Math.pow(clamped, 1.9) * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);
}

/**
 * Apply realistic cue strike impulse to the cue ball.
 * Accounts for power curve, top/back spin (follow/draw), left/right English, and subtle squirt.
 */
export function strikeCueBall(
  balls: Ball[],
  aimAngle: number,
  power: number,
  rawSpin: SpinInput
): { effectiveAngle: number; speed: number } {
  const cue = balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) return { effectiveAngle: aimAngle, speed: 0 };

  const spin = clampSpin(rawSpin);
  const speed = powerToSpeed(power);

  // Cue deflection (squirt): striking right of center nudges cue ball slightly left initially
  const squirt = -spin.x * SQUIRT_MAX_RAD * (0.4 + 0.6 * power);
  const effectiveAngle = aimAngle + squirt;

  const dirX = Math.cos(effectiveAngle);
  const dirY = Math.sin(effectiveAngle);

  cue.vx = dirX * speed;
  cue.vy = dirY * speed;

  // Angular velocity for pure rolling along (dirX, dirY) would be:
  // wy = vx / R, wx = -vy / R (so contact point v_slip = (vx - wy*R, vy + wx*R) = 0)
  // Topspin (spin.y > 0) imparts forward roll beyond pure roll; backspin (spin.y < 0) reverses it!
  const spinFactor = (2.6 * spin.y) / BALL_RADIUS;
  cue.wy = dirX * speed * spinFactor;
  cue.wx = -dirY * speed * spinFactor;

  // Sidespin (English): spin.x > 0 (right English) => negative wz (clockwise viewed from above)
  cue.wz = -(2.4 * spin.x * speed) / BALL_RADIUS;

  return { effectiveAngle, speed };
}

export function areBallsMoving(balls: Ball[]): boolean {
  for (const b of balls) {
    if (b.pocketed) continue;
    const v = Math.hypot(b.vx, b.vy);
    const w = Math.hypot(b.wx, b.wy, b.wz);
    if (v > STOP_VEL_EPS || w > STOP_SPIN_EPS) return true;
  }
  return false;
}

export function createEmptyShotRecord(): ShotRecord {
  return {
    firstContactBallId: null,
    pocketedBallIds: [],
    pocketedDetails: [],
    railContactsAfterFirstHit: 0,
    cueRailContacts: 0,
    totalRailContacts: 0,
    cueScratched: false,
  };
}

/** Check if cue ball placement (x, y) is valid (inside cushions, no overlap, optionally behind head string) */
export function isValidCuePlacement(
  balls: Ball[],
  x: number,
  y: number,
  behindHeadString: boolean
): boolean {
  const minX = BALL_RADIUS + 4;
  const maxX = behindHeadString ? HEAD_STRING_X - BALL_RADIUS : TABLE_WIDTH - BALL_RADIUS - 4;
  const minY = BALL_RADIUS + 4;
  const maxY = TABLE_HEIGHT - BALL_RADIUS - 4;

  if (x < minX || x > maxX || y < minY || y > maxY) return false;

  // Avoid pockets
  for (const p of POCKETS) {
    if (Math.hypot(x - p.x, y - p.y) < p.radius + BALL_RADIUS * 0.6) return false;
  }

  // Avoid overlapping any active ball
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    if (Math.hypot(x - b.x, y - b.y) < BALL_RADIUS * 2 + 1.5) return false;
  }

  return true;
}

/** Find nearest legal placement position for ball-in-hand */
export function findNearestValidCuePos(
  balls: Ball[],
  targetX: number,
  targetY: number,
  behindHeadString: boolean
): Vec2 {
  const minX = BALL_RADIUS + 4;
  const maxX = behindHeadString ? HEAD_STRING_X - BALL_RADIUS : TABLE_WIDTH - BALL_RADIUS - 4;
  const minY = BALL_RADIUS + 4;
  const maxY = TABLE_HEIGHT - BALL_RADIUS - 4;

  const cx = Math.max(minX, Math.min(maxX, targetX));
  const cy = Math.max(minY, Math.min(maxY, targetY));

  if (isValidCuePlacement(balls, cx, cy, behindHeadString)) {
    return { x: cx, y: cy };
  }

  // Spiral search for nearest valid spot
  for (let r = 8; r <= 300; r += 8) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tx = cx + Math.cos(a) * r;
      const ty = cy + Math.sin(a) * r;
      if (isValidCuePlacement(balls, tx, ty, behindHeadString)) {
        return { x: tx, y: ty };
      }
    }
  }

  return { x: HEAD_STRING_X - 30, y: TABLE_CENTER_Y };
}

/**
 * Advance simulation by dt (seconds) using sub-stepped realistic rigid-body billiard dynamics.
 * Mutates `balls` and `shotRecord` in place; pushes audio/particle `PhysicsEvent`s if `events` array supplied.
 */
export function stepPhysics(
  balls: Ball[],
  dt: number,
  shotRecord?: ShotRecord,
  events?: PhysicsEvent[],
  substeps: number = PHYSICS_SUBSTEPS
): void {
  const clampedDt = Math.min(dt, 0.05);
  const subDt = clampedDt / substeps;

  for (let step = 0; step < substeps; step++) {
    // 1. Integrate positions, cloth friction (sliding vs rolling), swerve, and 3D orientation
    for (const b of balls) {
      if (b.pocketed) {
        if (b.pocketAnim < 1 && b.pocketTarget) {
          b.pocketAnim = Math.min(1, b.pocketAnim + subDt * 4.5);
          b.x += (b.pocketTarget.x - b.x) * Math.min(1, subDt * 18);
          b.y += (b.pocketTarget.y - b.y) * Math.min(1, subDt * 18);
        }
        continue;
      }

      // Move ball
      b.x += b.vx * subDt;
      b.y += b.vy * subDt;

      // Contact patch slip velocity: u = v + (w x r_contact), where r_contact = (0, 0, -R)
      // w x (0, 0, -R) = (-wy * R, wx * R, 0)
      const slipX = b.vx - b.wy * BALL_RADIUS;
      const slipY = b.vy + b.wx * BALL_RADIUS;
      const slipSpeed = Math.hypot(slipX, slipY);

      if (slipSpeed > 2.5) {
        // Sliding regime: kinetic friction opposes slip velocity
        const ux = slipX / slipSpeed;
        const uy = slipY / slipSpeed;
        const aSlide = MU_SLIDE * GRAVITY;
        // Max impulse to bring slip to zero in this substep (prevents overshoot):
        // d(slip)/dt = -3.5 * mu_s * g (for uniform solid sphere I = 2/5 m R^2)
        const maxDecel = slipSpeed / (3.5 * subDt);
        const accel = Math.min(aSlide, maxDecel);

        b.vx -= ux * accel * subDt;
        b.vy -= uy * accel * subDt;

        // Torque from cloth friction changes wx, wy toward pure roll:
        // alpha = (5 / 2R) * (r_hat x f_hat) * accel
        const dOmega = (2.5 * accel * subDt) / BALL_RADIUS;
        b.wy += ux * dOmega;
        b.wx -= uy * dOmega;

        // Swerve (subtle curve from sidespin while sliding)
        if (Math.abs(b.wz) > 0.5) {
          const vMag = Math.hypot(b.vx, b.vy);
          if (vMag > 15) {
            const perpX = -b.vy / vMag;
            const perpY = b.vx / vMag;
            // Right English (wz < 0) curves ball slightly right (or left depending on elevation sign)
            const swerveA = -b.wz * BALL_RADIUS * SWERVE_FACTOR * (slipSpeed / (vMag + 80));
            b.vx += perpX * swerveA * subDt;
            b.vy += perpY * swerveA * subDt;
          }
        }
      } else {
        // Pure rolling regime: lower rolling resistance decelerates smoothly
        const speed = Math.hypot(b.vx, b.vy);
        if (speed > 0.01) {
          const decel = MU_ROLL * GRAVITY * subDt;
          if (speed <= decel) {
            b.vx = 0;
            b.vy = 0;
            b.wx = 0;
            b.wy = 0;
          } else {
            const factor = (speed - decel) / speed;
            b.vx *= factor;
            b.vy *= factor;
            // Enforce pure rolling match
            b.wy = b.vx / BALL_RADIUS;
            b.wx = -b.vy / BALL_RADIUS;
          }
        } else {
          b.vx = 0;
          b.vy = 0;
          b.wx = 0;
          b.wy = 0;
        }
      }

      // Decay vertical sidespin (wz)
      if (Math.abs(b.wz) > 0.01) {
        const zDecel = (MU_SPIN_Z * GRAVITY * subDt) / BALL_RADIUS;
        if (Math.abs(b.wz) <= zDecel) {
          b.wz = 0;
        } else {
          b.wz -= Math.sign(b.wz) * zDecel;
        }
      }

      // Clamp micro velocities to full rest
      if (Math.hypot(b.vx, b.vy) < STOP_VEL_EPS && Math.hypot(b.wx, b.wy) < STOP_SPIN_EPS) {
        b.vx = 0;
        b.vy = 0;
        b.wx = 0;
        b.wy = 0;
        if (Math.abs(b.wz) < STOP_SPIN_EPS) b.wz = 0;
      }

      // Update 3D orientation quaternion
      b.q = integrateBallQuat(b.q, b.wx, b.wy, b.wz, subDt);
    }

    // 2. Check pocket drops
    for (const b of balls) {
      if (b.pocketed) continue;
      for (const p of POCKETS) {
        const dist = Math.hypot(b.x - p.x, b.y - p.y);
        if (dist < p.radius) {
          b.pocketed = true;
          b.pocketAnim = 0.01;
          b.pocketTarget = { x: p.x, y: p.y };
          const dropIntensity = Math.min(1, Math.hypot(b.vx, b.vy) / 550 + 0.25);
          b.vx = 0;
          b.vy = 0;
          b.wx = 0;
          b.wy = 0;
          b.wz = 0;

          if (shotRecord) {
            if (b.id === 0) {
              shotRecord.cueScratched = true;
            } else {
              shotRecord.pocketedBallIds.push(b.id);
              shotRecord.pocketedDetails.push({ ballId: b.id, pocketId: p.id });
            }
          }
          if (events) {
            events.push({
              type: 'ball_pocket',
              x: p.x,
              y: p.y,
              intensity: dropIntensity,
              ballA: b.id,
              pocketId: p.id,
            });
          }
          break;
        }
      }
    }

    // 3. Ball-to-Wall & Pocket Jaw collisions (with spin-induced rail deflection!)
    for (const b of balls) {
      if (b.pocketed) continue;
      for (const seg of WALL_SEGMENTS) {
        const sx = seg.x2 - seg.x1;
        const sy = seg.y2 - seg.y1;
        const segLenSq = sx * sx + sy * sy;
        let t = ((b.x - seg.x1) * sx + (b.y - seg.y1) * sy) / segLenSq;
        t = Math.max(0, Math.min(1, t));

        const closestX = seg.x1 + t * sx;
        const closestY = seg.y1 + t * sy;
        const dx = b.x - closestX;
        const dy = b.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < BALL_RADIUS * BALL_RADIUS) {
          const dist = Math.sqrt(distSq);
          // Contact normal pointing from rail toward ball center
          const nx = dist > 1e-5 ? dx / dist : seg.nx;
          const ny = dist > 1e-5 ? dy / dist : seg.ny;

          // Positional correction
          const overlap = BALL_RADIUS - dist;
          b.x += nx * overlap;
          b.y += ny * overlap;

          // Normal velocity component
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const restitution = seg.isJaw ? JAW_RESTITUTION : RAIL_RESTITUTION;
            const jn = -(1 + restitution) * vn;
            b.vx += nx * jn;
            b.vy += ny * jn;

            // Tangent unit vector along rail: (-ny, nx)
            // At rail contact point r = (-nx * R, -ny * R), surface velocity from wz is:
            // (0,0,wz) x (-nx*R, -ny*R, 0) = (wz*ny*R, -wz*nx*R, 0) = -wz*R * (-ny, nx)
            const tx = -ny;
            const ty = nx;
            const vt = b.vx * tx + b.vy * ty;
            const contactTangentVel = vt - b.wz * BALL_RADIUS;

            // Cushion grip impulse driven by sidespin (English) & approach angle
            const spinGrip = -contactTangentVel * RAIL_SPIN_FACTOR;
            const maxGrip = Math.abs(jn) * 0.42;
            const jt = Math.max(-maxGrip, Math.min(maxGrip, spinGrip));

            b.vx += tx * jt;
            b.vy += ty * jt;
            // Cushion friction also reduces sidespin & imparts slight opposing spin
            b.wz += (jt / BALL_RADIUS) * 0.55;
            b.wz *= 0.82;

            // Cushion compression slightly damps forward roll normal to rail
            b.wx *= 0.92;
            b.wy *= 0.92;

            if (shotRecord) {
              shotRecord.totalRailContacts++;
              if (b.id === 0) shotRecord.cueRailContacts++;
              if (shotRecord.firstContactBallId !== null) {
                shotRecord.railContactsAfterFirstHit++;
              }
            }

            if (events && Math.abs(vn) > 22) {
              events.push({
                type: 'ball_rail',
                x: closestX,
                y: closestY,
                intensity: Math.min(1, Math.abs(vn) / 750),
                ballA: b.id,
              });
            }
          }
        }
      }

      // Safety bounds clamp in case a ball escapes past jaws without dropping (should never happen)
      if (b.x < -30 || b.x > TABLE_WIDTH + 30 || b.y < -30 || b.y > TABLE_HEIGHT + 30) {
        b.pocketed = true;
        b.pocketAnim = 1;
        if (shotRecord && b.id === 0) shotRecord.cueScratched = true;
      }
    }

    // 4. Exact Per-Cluster Simultaneous Multi-Body Elastic Ball-to-Ball Solver
    // Resolves touching contact clusters symmetrically without index bias, computing the exact
    // momentum- and energy-preserving simultaneous multiplier alpha = (1 + e) * (-B / (2A)) per
    // connected contact component (exact analytical match for both 2-ball and 15-ball rack breaks).
    const minDist = BALL_RADIUS * 2;
    const contactTol = minDist + 0.16;
    const contactTolSq = contactTol * contactTol;
    const solverIterations = substeps >= 6 ? 12 : 3;
    const nBalls = balls.length;

    const dvx = new Float64Array(nBalls);
    const dvy = new Float64Array(nBalls);
    const dwz = new Float64Array(nBalls);
    const parent = new Int8Array(nBalls);
    const compA = new Float64Array(nBalls);
    const compB = new Float64Array(nBalls);
    const active = new Uint8Array(nBalls);

    const findRoot = (x: number): number => {
      let r = x;
      while (parent[r] !== r) r = parent[r];
      let cur = x;
      while (parent[cur] !== r) {
        const nxt = parent[cur];
        parent[cur] = r;
        cur = nxt;
      }
      return r;
    };

    const cA: number[] = [];
    const cB: number[] = [];
    const cNx: number[] = [];
    const cNy: number[] = [];
    const cVn: number[] = [];

    for (let iter = 0; iter < solverIterations; iter++) {
      cA.length = 0;
      cB.length = 0;
      cNx.length = 0;
      cNy.length = 0;
      cVn.length = 0;
      active.fill(0);
      for (let i = 0; i < nBalls; i++) parent[i] = i;

      for (let i = 0; i < nBalls; i++) {
        const a = balls[i];
        if (a.pocketed) continue;

        for (let j = i + 1; j < nBalls; j++) {
          const b = balls[j];
          if (b.pocketed) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < contactTolSq && distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;

            // Separate overlapping spheres cleanly
            if (dist < minDist) {
              const overlap = (minDist - dist) * 0.502;
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              b.x += nx * overlap;
              b.y += ny * overlap;

              if (shotRecord && shotRecord.firstContactBallId === null) {
                if (a.id === 0) shotRecord.firstContactBallId = b.id;
                else if (b.id === 0) shotRecord.firstContactBallId = a.id;
              }
            }

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;

            if (velAlongNormal < -1e-2) {
              if (shotRecord && shotRecord.firstContactBallId === null) {
                if (a.id === 0) shotRecord.firstContactBallId = b.id;
                else if (b.id === 0) shotRecord.firstContactBallId = a.id;
              }
              cA.push(i);
              cB.push(j);
              cNx.push(nx);
              cNy.push(ny);
              cVn.push(velAlongNormal);
              active[i] = 1;
              active[j] = 1;
              const ra = findRoot(i);
              const rb = findRoot(j);
              if (ra !== rb) parent[rb] = ra;
            }
          }
        }
      }

      const nContacts = cA.length;
      if (nContacts === 0) break;

      dvx.fill(0);
      dvy.fill(0);
      dwz.fill(0);
      compA.fill(0);
      compB.fill(0);

      // Accumulate raw simultaneous unit normal impulses: j_raw = -vn
      for (let k = 0; k < nContacts; k++) {
        const i = cA[k];
        const j = cB[k];
        const nx = cNx[k];
        const ny = cNy[k];
        const jRaw = -cVn[k];
        dvx[i] -= jRaw * nx;
        dvy[i] -= jRaw * ny;
        dvx[j] += jRaw * nx;
        dvy[j] += jRaw * ny;
      }

      // Compute exact energy-preserving elastic multiplier alpha = (1 + e) * (-B / (2A)) per component
      for (let i = 0; i < nBalls; i++) {
        if (!active[i]) continue;
        const r = findRoot(i);
        const dxv = dvx[i];
        const dyv = dvy[i];
        compA[r] += 0.5 * (dxv * dxv + dyv * dyv);
        compB[r] += balls[i].vx * dxv + balls[i].vy * dyv;
      }

      // Apply exact normal impulse deltas per component
      for (let i = 0; i < nBalls; i++) {
        if (!active[i]) continue;
        const r = findRoot(i);
        const A = compA[r];
        const B = compB[r];
        if (A > 1e-8 && B < 0) {
          const alpha = (1 + BALL_RESTITUTION) * (-B / (2 * A));
          balls[i].vx += alpha * dvx[i];
          balls[i].vy += alpha * dvy[i];
        }
      }

      // Apply tangential collision-induced throw (CIT), spin transfer, and audio events on primary pass
      if (iter === 0) {
        dvx.fill(0);
        dvy.fill(0);
        for (let k = 0; k < nContacts; k++) {
          const i = cA[k];
          const j = cB[k];
          const a = balls[i];
          const b = balls[j];
          const nx = cNx[k];
          const ny = cNy[k];
          const tx = -ny;
          const ty = nx;
          const r = findRoot(i);
          const A = compA[r];
          const B = compB[r];
          const alpha = A > 1e-8 && B < 0 ? (1 + BALL_RESTITUTION) * (-B / (2 * A)) : 0.5;
          const effImpulse = -cVn[k] * alpha;

          const relTan =
            (b.vx - a.vx) * tx + (b.vy - a.vy) * ty + (a.wz + b.wz) * BALL_RADIUS * 0.5;
          const maxTanImpulse = effImpulse * BALL_COLLISION_FRICTION;
          const tanImpulse = Math.max(-maxTanImpulse, Math.min(maxTanImpulse, -relTan * 0.14));

          dvx[i] -= tanImpulse * tx;
          dvy[i] -= tanImpulse * ty;
          dvx[j] += tanImpulse * tx;
          dvy[j] += tanImpulse * ty;

          const spinTransfer = (tanImpulse / BALL_RADIUS) * 0.45;
          dwz[i] += spinTransfer;
          dwz[j] += spinTransfer;

          if (events && Math.abs(cVn[k]) > 18) {
            events.push({
              type: 'ball_ball',
              x: (a.x + b.x) * 0.5,
              y: (a.y + b.y) * 0.5,
              intensity: Math.min(1, Math.abs(cVn[k]) / 1400),
              ballA: a.id,
              ballB: b.id,
            });
          }
        }
        for (let i = 0; i < nBalls; i++) {
          if (active[i]) {
            balls[i].vx += dvx[i];
            balls[i].vy += dvy[i];
            balls[i].wz += dwz[i];
          }
        }
      }
    }
  }
}
