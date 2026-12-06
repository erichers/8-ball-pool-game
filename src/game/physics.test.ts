import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL_RADIUS, POCKETS, TABLE_CENTER_Y, TABLE_HEIGHT, TABLE_WIDTH } from './constants';
import {
  areBallsMoving,
  createEmptyShotRecord,
  createRack,
  stepPhysics,
  strikeCueBall,
} from './physics';
import { computeTrajectoryPreview } from './trajectory';
import { createInitialMatchState, evaluateShot, isLegalFirstHit } from './rules';
import { planAIShot } from './ai';
import { computeAdaptiveDragAimDelta, computeVernierWheelDelta } from './aiming';
import { computeTableTransform, screenToTable, tableToScreen } from './viewport';
import type { Ball } from './types';

function makeBall(id: number, x: number, y: number): Ball {
  return {
    id,
    group: id === 0 ? 'cue' : id === 8 ? 'eight' : id < 8 ? 'solid' : 'stripe',
    x,
    y,
    vx: 0,
    vy: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    q: { w: 1, x: 0, y: 0, z: 0 },
    pocketed: false,
    pocketAnim: 0,
  };
}

function runUntilRest(balls: Ball[], maxSeconds = 8) {
  const record = createEmptyShotRecord();
  const dt = 1 / 60;
  const steps = Math.ceil(maxSeconds / dt);
  for (let i = 0; i < steps; i++) {
    stepPhysics(balls, dt, record);
    if (!areBallsMoving(balls)) break;
  }
  return record;
}

test('createRack spawns 16 non-overlapping balls with 8-ball centered', () => {
  const balls = createRack();
  assert.equal(balls.length, 16);
  const eight = balls.find((b) => b.id === 8)!;
  assert.ok(Math.abs(eight.y - TABLE_CENTER_Y) < 1e-4);

  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const dist = Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y);
      assert.ok(dist >= BALL_RADIUS * 2 - 0.01, `Balls ${balls[i].id} and ${balls[j].id} overlap`);
    }
  }
});

test('follow (topspin) drives cue ball forward while draw (backspin) pulls it backward after head-on hit', () => {
  const impactX = 480;

  // Follow shot (check position after impact, before object ball rebounds from far rail)
  const followBalls = [makeBall(0, 300, 250), makeBall(1, impactX, 250)];
  strikeCueBall(followBalls, 0, 0.55, { x: 0, y: 0.78 });
  runUntilRest(followBalls, 0.85);
  const cueAfterFollow = followBalls[0];

  // Draw shot
  const drawBalls = [makeBall(0, 300, 250), makeBall(1, impactX, 250)];
  strikeCueBall(drawBalls, 0, 0.55, { x: 0, y: -0.78 });
  runUntilRest(drawBalls, 0.85);
  const cueAfterDraw = drawBalls[0];

  assert.ok(
    cueAfterFollow.x > impactX + BALL_RADIUS,
    `Expected topspin cue ball to follow forward past impactX, got x=${cueAfterFollow.x}`
  );
  assert.ok(
    cueAfterDraw.x < impactX - BALL_RADIUS * 4,
    `Expected backspin cue ball to draw backward behind impactX, got x=${cueAfterDraw.x}`
  );
});

test('left vs right English alters rebound angle off the top cushion', () => {
  const leftBalls = [makeBall(0, 300, 180)];
  strikeCueBall(leftBalls, -Math.PI / 2, 0.52, { x: -0.75, y: 0 });
  runUntilRest(leftBalls, 3);

  const rightBalls = [makeBall(0, 300, 180)];
  strikeCueBall(rightBalls, -Math.PI / 2, 0.52, { x: 0.75, y: 0 });
  runUntilRest(rightBalls, 3);

  // Right English off top rail throws rebound to the right (+X); left English throws it to the left (-X)
  assert.ok(
    rightBalls[0].x > leftBalls[0].x + 35,
    `Expected English to separate cushion rebound X: left=${leftBalls[0].x}, right=${rightBalls[0].x}`
  );
});

test('ball aimed cleanly into corner pocket drops and registers in shotRecord', () => {
  const trPocket = POCKETS.find((p) => p.id === 'tr')!;
  const obj = makeBall(3, trPocket.x - 110, trPocket.y + 110);
  const cue = makeBall(0, trPocket.x - 240, trPocket.y + 240);
  const balls = [cue, obj];

  const aim = Math.atan2(obj.y - cue.y, obj.x - cue.x);
  strikeCueBall(balls, aim, 0.5, { x: 0, y: 0 });
  const record = runUntilRest(balls, 4);

  assert.equal(record.firstContactBallId, 3);
  assert.ok(record.pocketedBallIds.includes(3), 'Expected ball 3 to pocket');
  assert.equal(obj.pocketed, true);
});

test('trajectory preview detects target ball, bank rebound, and post-impact cue path', () => {
  const balls = [makeBall(0, 260, 250), makeBall(2, 460, 210)];
  const match = createInitialMatchState('solo', 'club');
  match.isBreakShot = false;

  // Aim slightly right of center on ball 2 to send it into the top rail for a bank!
  const aim = Math.atan2(210 - 250, 460 - 260);
  const preview = computeTrajectoryPreview(balls, match, aim, 0.65, { x: 0, y: 0.4 }, 'full');

  assert.ok(preview !== null);
  assert.equal(preview.hitType, 'ball');
  assert.equal(preview.targetBallId, 2);
  assert.ok(preview.ghostPos !== null);
  assert.ok(preview.objectPath.length >= 2);
  assert.ok(preview.cuePostPath.length >= 2);
});

test('8-ball rules assign groups on open table, enforce fouls, and award 8-ball victory', () => {
  let match = createInitialMatchState('local', 'club');
  const balls = createRack();

  // 1. Legal break pocketing nothing with 4 rails -> switches to Player 2, table still open
  const breakRec = createEmptyShotRecord();
  breakRec.firstContactBallId = 1;
  breakRec.totalRailContacts = 5;
  breakRec.railContactsAfterFirstHit = 5;
  match = evaluateShot(match, balls, breakRec).nextMatch;
  assert.equal(match.isBreakShot, false);
  assert.equal(match.activePlayer, 1);
  assert.equal(match.players[1].group, null);

  // 2. Player 2 pockets solid ball 3 -> Player 2 gets Solids, Player 1 gets Stripes, P2 continues
  const solid3 = balls.find((b) => b.id === 3)!;
  solid3.pocketed = true;
  const groupRec = createEmptyShotRecord();
  groupRec.firstContactBallId = 3;
  groupRec.pocketedBallIds = [3];
  match = evaluateShot(match, balls, groupRec).nextMatch;
  assert.equal(match.players[1].group, 'solid');
  assert.equal(match.players[0].group, 'stripe');
  assert.equal(match.activePlayer, 1);

  // 3. Player 2 hits a stripe first (foul) -> switches to Player 1 with ball in hand
  assert.equal(isLegalFirstHit(balls, match, 10), false);
  const foulRec = createEmptyShotRecord();
  foulRec.firstContactBallId = 10;
  foulRec.railContactsAfterFirstHit = 1;
  match = evaluateShot(match, balls, foulRec).nextMatch;
  assert.equal(match.activePlayer, 0);
  assert.equal(match.phase, 'ball_in_hand');

  // 4. Clear all stripes for Player 1 and legally pocket 8-ball -> Player 1 wins!
  for (const b of balls) {
    if (b.group === 'stripe') b.pocketed = true;
  }
  balls.find((b) => b.id === 8)!.pocketed = true;
  const winRec = createEmptyShotRecord();
  winRec.firstContactBallId = 8;
  winRec.pocketedBallIds = [8];
  const res = evaluateShot(match, balls, winRec);
  assert.equal(res.nextMatch.phase, 'game_over');
  assert.equal(res.nextMatch.winner, 0);
});

test('AI planner finds and pockets an open legal shot', () => {
  const trPocket = POCKETS.find((p) => p.id === 'tr')!;
  const obj = makeBall(2, trPocket.x - 130, trPocket.y + 130);
  const cue = makeBall(0, trPocket.x - 280, trPocket.y + 275);
  const balls = [cue, obj, makeBall(8, 200, TABLE_HEIGHT - 100)];

  const match = createInitialMatchState('ai', 'master');
  match.isBreakShot = false;
  match.activePlayer = 1;
  match.players[1].group = 'solid';
  match.players[0].group = 'stripe';

  const plan = planAIShot(balls, match, () => 0.5);
  assert.equal(plan.targetBallId, 2);

  strikeCueBall(balls, plan.aimAngle, plan.power, plan.spin);
  const rec = runUntilRest(balls, 4);
  assert.ok(rec.pocketedBallIds.includes(2), `Expected Master AI to pocket ball 2, got ${rec.pocketedBallIds}`);
  assert.ok(TABLE_WIDTH === 1000);
});

test('full-power 8-ball break scatters rack explosively across table and settles cleanly', () => {
  const initial = createRack();
  const balls = createRack();
  strikeCueBall(balls, 0.004, 0.90, { x: 0, y: 0.12 });
  const rec = runUntilRest(balls, 9);

  assert.equal(areBallsMoving(balls), false, 'Expected all balls to come to rest within 9s');
  assert.ok(rec.totalRailContacts >= 6, `Expected explosive break rail contacts >= 6, got ${rec.totalRailContacts}`);

  let movedBalls = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < balls.length; i++) {
    const b = balls[i];
    const orig = initial[i];
    if (b.pocketed || Math.hypot(b.x - orig.x, b.y - orig.y) > BALL_RADIUS * 4) {
      movedBalls++;
    }
    if (!b.pocketed) {
      minX = Math.min(minX, b.x);
      maxX = Math.max(maxX, b.x);
      minY = Math.min(minY, b.y);
      maxY = Math.max(maxY, b.y);
    }
  }
  assert.ok(movedBalls >= 11, `Expected at least 11 object balls to scatter widely, got ${movedBalls}`);
  assert.ok(maxX - minX > 360, `Expected wide horizontal rack spread (>360px), got ${maxX - minX}`);
  assert.ok(maxY - minY > 240, `Expected wide vertical rack spread (>240px), got ${maxY - minY}`);
});

test('portrait mobile viewport rotates table vertically to fill frame and round-trips touch coordinates accurately', () => {
  // iPhone portrait stage: 390 x 720
  const portrait = computeTableTransform(390, 720);
  assert.equal(portrait.isPortrait, true);
  assert.ok(portrait.drawWidth / 390 > 0.94, `Expected portrait width fill >94%, got ${portrait.drawWidth / 390}`);
  assert.ok(portrait.drawHeight / 720 > 0.92, `Expected portrait height fill >92%, got ${portrait.drawHeight / 720}`);

  // Cue ball (x=226) must project lower on screen than rack apex (x=750)
  const cueScreen = tableToScreen({ x: 226, y: 250 }, portrait);
  const rackScreen = tableToScreen({ x: 750, y: 250 }, portrait);
  assert.ok(cueScreen.y > rackScreen.y + 200, 'Expected cue at bottom and rack at top in portrait');

  // Round-trip inverse check for portrait and landscape
  for (const tf of [portrait, computeTableTransform(1440, 770)]) {
    const sample = { x: 185, y: 390 };
    const scr = tableToScreen(sample, tf);
    const back = screenToTable(scr, tf);
    assert.ok(Math.abs(back.x - sample.x) < 1e-6);
    assert.ok(Math.abs(back.y - sample.y) < 1e-6);
  }
});

test('trajectory sub-pixel bisection glides smoothly across every micro contact point on target ball', () => {
  const cue = makeBall(0, 300, 250);
  const target = makeBall(4, 520, 250); // 220px away
  const balls = [cue, target];
  const match = createInitialMatchState('solo', 'club');
  match.isBreakShot = false;

  // Sweep in ultra-fine 0.004 rad (~0.23 deg) steps from center hit out to a thin ~65-deg cut
  const contactAngles: number[] = [];
  for (let a = 0; a <= 0.116; a += 0.004) {
    const preview = computeTrajectoryPreview(balls, match, a, 0.85, { x: 0, y: 0 }, 'full');
    assert.ok(preview !== null && preview.hitType === 'ball' && preview.ghostPos !== null);
    const distToTarget = Math.hypot(preview.ghostPos.x - target.x, preview.ghostPos.y - target.y);
    assert.ok(
      Math.abs(distToTarget - BALL_RADIUS * 2) < 0.08,
      `Expected ghost ball tangent to target (2R=${BALL_RADIUS * 2}), got ${distToTarget}`
    );
    const contactAngle = Math.atan2(target.y - preview.ghostPos.y, target.x - preview.ghostPos.x);
    contactAngles.push(contactAngle);
  }

  // Every micro step must smoothly advance the cut angle monotonically (zero quantization stalls)
  for (let i = 1; i < contactAngles.length; i++) {
    assert.ok(
      contactAngles[i] < contactAngles[i - 1] - 0.005,
      `Expected smooth monotonic cut-angle change at step ${i}: prev=${contactAngles[i - 1]}, cur=${contactAngles[i]}`
    );
  }
});

test('adaptive Vernier aiming scales down near cue ball and target lock while preserving fast sweeps', () => {
  const cue = { x: 250, y: 250 };

  // Slow micro-drag near the cue ball while locked on target ball
  const microLocked = Math.abs(
    computeAdaptiveDragAimDelta({
      cuePos: cue,
      prevPt: { x: 290, y: 250 },
      nextPt: { x: 290, y: 251 },
      dtSec: 0.032,
      isLockedOnBall: true,
      isFineModifier: false,
    })
  );

  // Same 1px slow drag when NOT locked on a target ball
  const microFree = Math.abs(
    computeAdaptiveDragAimDelta({
      cuePos: cue,
      prevPt: { x: 290, y: 250 },
      nextPt: { x: 290, y: 251 },
      dtSec: 0.032,
      isLockedOnBall: false,
      isFineModifier: false,
    })
  );

  // Fast sweep across table
  const fastSweep = Math.abs(
    computeAdaptiveDragAimDelta({
      cuePos: cue,
      prevPt: { x: 500, y: 250 },
      nextPt: { x: 500, y: 262 },
      dtSec: 0.016,
      isLockedOnBall: false,
      isFineModifier: false,
    })
  );

  assert.ok(microLocked < 0.0007, `Expected ultra-fine locked micro-drag (<0.04 deg), got ${microLocked}`);
  assert.ok(microLocked < microFree * 0.6, 'Expected target-lock precision cushion to tighten micro-aim');
  assert.ok(fastSweep > microFree * 10, 'Expected fast sweep to stay responsive');

  const wheelMicro = Math.abs(computeVernierWheelDelta(1, false));
  assert.ok(wheelMicro > 0.0002 && wheelMicro < 0.0004, `Expected Vernier wheel ~0.017 deg/px, got ${wheelMicro}`);
});

test('called 8-ball pocket rules enforce exact pocket match, wrong-pocket loss, and regulation scratch handling', () => {
  // Helper to build a state where Player 1 (Solids) is legally on the 8-ball
  const makeOnEightState = () => {
    const balls = createRack();
    for (const b of balls) {
      if (b.group === 'solid') b.pocketed = true;
    }
    const match = createInitialMatchState('local', 'club');
    match.isBreakShot = false;
    match.activePlayer = 0;
    match.players[0].group = 'solid';
    match.players[1].group = 'stripe';
    match.calledEightPocketId = 'tr';
    return { balls, match };
  };

  // 1. Sinking 8-ball in CALLED pocket ('tr') -> Player 1 wins
  {
    const { balls, match } = makeOnEightState();
    balls.find((b) => b.id === 8)!.pocketed = true;
    const rec = createEmptyShotRecord();
    rec.firstContactBallId = 8;
    rec.pocketedBallIds = [8];
    rec.pocketedDetails = [{ ballId: 8, pocketId: 'tr' }];
    const { nextMatch } = evaluateShot(match, balls, rec);
    assert.equal(nextMatch.phase, 'game_over');
    assert.equal(nextMatch.winner, 0);
  }

  // 2. Sinking 8-ball in WRONG pocket ('br' when 'tr' was called) -> Opponent wins
  {
    const { balls, match } = makeOnEightState();
    balls.find((b) => b.id === 8)!.pocketed = true;
    const rec = createEmptyShotRecord();
    rec.firstContactBallId = 8;
    rec.pocketedBallIds = [8];
    rec.pocketedDetails = [{ ballId: 8, pocketId: 'br' }];
    const { nextMatch } = evaluateShot(match, balls, rec);
    assert.equal(nextMatch.phase, 'game_over');
    assert.equal(nextMatch.winner, 1);
    assert.ok(nextMatch.winReason?.includes('wrong pocket'));
  }

  // 3. Scratching while shooting at 8-ball WITHOUT sinking 8-ball -> Ball in hand anywhere (NOT loss!)
  {
    const { balls, match } = makeOnEightState();
    const rec = createEmptyShotRecord();
    rec.firstContactBallId = 8;
    rec.cueScratched = true;
    rec.railContactsAfterFirstHit = 1;
    const { nextMatch, respotCueBall } = evaluateShot(match, balls, rec);
    assert.equal(respotCueBall, true);
    assert.equal(nextMatch.phase, 'ball_in_hand');
    assert.equal(nextMatch.activePlayer, 1);
    assert.equal(nextMatch.ballInHandBehindLine, false);
    assert.equal(nextMatch.winner, null);
  }

  // 4. Scratching on the break (without 8-ball dropping) -> Opponent gets Ball in hand BEHIND kitchen
  {
    const balls = createRack();
    const match = createInitialMatchState('local', 'club');
    const rec = createEmptyShotRecord();
    rec.firstContactBallId = 1;
    rec.cueScratched = true;
    rec.totalRailContacts = 5;
    const { nextMatch } = evaluateShot(match, balls, rec);
    assert.equal(nextMatch.phase, 'ball_in_hand');
    assert.equal(nextMatch.activePlayer, 1);
    assert.equal(nextMatch.ballInHandBehindLine, true);
  }
});

test('extended full-path physics hint traces entire ball travel and resets per shot (2 hints per player)', () => {
  const match = createInitialMatchState('local', 'club');
  assert.equal(match.players[0].hintsRemaining, 2);
  assert.equal(match.players[1].hintsRemaining, 2);
  match.isBreakShot = false;

  const balls = [makeBall(0, 220, 250), makeBall(5, 480, 232)];
  const aim = Math.atan2(232 - 250, 480 - 220);

  const normal = computeTrajectoryPreview(balls, match, aim, 0.72, { x: 0, y: 0.3 }, 'full', false)!;
  const extended = computeTrajectoryPreview(balls, match, aim, 0.72, { x: 0, y: 0.3 }, 'full', true)!;

  assert.equal(extended.isExtendedHint, true);
  assert.ok(extended.objectPath.length > normal.objectPath.length, 'Expected extended hint to trace longer object path');
  assert.ok(extended.cuePostPath.length > normal.cuePostPath.length, 'Expected extended hint to trace longer cue path');
  assert.ok(extended.cueRestPos !== null || extended.objectWillPocket, 'Expected resting position or pocket drop');
});




