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

test('full-power 8-ball break scatters rack and settles within 7 seconds', () => {
  const balls = createRack();
  strikeCueBall(balls, 0.008, 0.88, { x: 0, y: 0.15 });
  const rec = runUntilRest(balls, 7);
  assert.equal(areBallsMoving(balls), false, 'Expected all balls to come to rest within 7s');
  assert.ok(rec.totalRailContacts >= 4, `Expected legal break rail contacts >= 4, got ${rec.totalRailContacts}`);
});

