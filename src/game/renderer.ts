import {
  BALL_RADIUS,
  BALL_VISUALS,
  CLOTH_THEMES,
  FOOT_SPOT_X,
  HEAD_STRING_X,
  POCKETS,
  TABLE_CENTER_Y,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from './constants';
import type {
  Ball,
  ClothThemeId,
  PhysicsEvent,
  Quat,
  SpinInput,
  TrajectoryPreview,
  Vec2,
} from './types';
import {
  computeTableTransform,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  RAIL_THICKNESS,
  type TableTransform,
} from './viewport';

export { LOGICAL_HEIGHT, LOGICAL_WIDTH, RAIL_THICKNESS };

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const PARTICLE_POOL_SIZE = 90;

export interface RenderState {
  balls: Ball[];
  clothTheme: ClothThemeId;
  aimAngle: number;
  power: number;
  spin: SpinInput;
  showCue: boolean;
  showTrajectory: boolean;
  trajectory: TrajectoryPreview | null;
  /** Cue pullback distance in px (0..115) */
  cuePullback: number;
  /** Brief strike-forward animation offset */
  cueStrikeOffset: number;
  ballInHand: boolean;
  ballInHandBehindLine: boolean;
  ballInHandPos: Vec2 | null;
  ballInHandValid: boolean;
  /** True during break shot before striking so player knows cue can drag anywhere behind kitchen */
  canRepositionBreakCue?: boolean;
  isDraggingBreakCue?: boolean;
  /** True when active human player is on the 8-ball and needs to tap a pocket */
  needsEightPocketCall?: boolean;
  /** Currently called 8-ball pocket ID (tl, tm, tr, bl, bm, br) */
  calledEightPocketId?: string | null;
  /** Subtle title-screen cursor shimmer */
  ambientLightOffset?: Vec2;
  /** Micro camera trauma shake on hard breaks */
  shakeX?: number;
  shakeY?: number;
}

/** Rotate a 3D unit vector by quaternion q */
function rotateVecByQuat(vx: number, vy: number, vz: number, q: Quat): [number, number, number] {
  const tx = 2 * (q.y * vz - q.z * vy);
  const ty = 2 * (q.z * vx - q.x * vz);
  const tz = 2 * (q.x * vy - q.y * vx);
  return [
    vx + q.w * tx + (q.y * tz - q.z * ty),
    vy + q.w * ty + (q.z * tx - q.x * tz),
    vz + q.w * tz + (q.x * ty - q.y * tx),
  ];
}

export class PoolRenderer {
  private tableCache: HTMLCanvasElement | null = null;
  private cachedTheme: ClothThemeId | null = null;
  private particles: Particle[] = [];
  private particleCursor = 0;

  constructor() {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.3,
        size: 2,
        color: '#faf9f5',
      });
    }
  }

  public spawnParticlesFromEvents(events: PhysicsEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'ball_ball' && ev.intensity > 0.2) {
        const count = Math.min(10, Math.floor(3 + ev.intensity * 7));
        this.emitBurst(ev.x, ev.y, count, 60 + ev.intensity * 130, 0.22, '#faf9f5', 1.8);
      } else if (ev.type === 'ball_pocket') {
        this.emitBurst(ev.x, ev.y, 12, 95, 0.42, '#dd7f56', 2.4);
      } else if (ev.type === 'cue_strike') {
        const count = Math.min(14, Math.floor(4 + ev.intensity * 10));
        this.emitBurst(ev.x, ev.y, count, 50 + ev.intensity * 110, 0.32, '#9ec5e8', 2.1);
      }
    }
  }

  private emitBurst(
    x: number,
    y: number,
    count: number,
    speed: number,
    maxLife: number,
    color: string,
    size: number
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.65) * speed;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd;
      p.life = maxLife * (0.65 + Math.random() * 0.35);
      p.maxLife = p.life;
      p.size = size * (0.7 + Math.random() * 0.6);
      p.color = color;
    }
  }

  public stepParticles(dt: number): boolean {
    const damping = Math.exp(-5.5 * dt);
    let anyActive = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      anyActive = true;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= damping;
      p.vy *= damping;
    }
    return anyActive;
  }

  private ensureTableCache(themeId: ClothThemeId): HTMLCanvasElement {
    if (this.tableCache && this.cachedTheme === themeId) {
      return this.tableCache;
    }

    const off = document.createElement('canvas');
    off.width = LOGICAL_WIDTH;
    off.height = LOGICAL_HEIGHT;
    const ctx = off.getContext('2d')!;
    const theme = CLOTH_THEMES[themeId];
    const R = RAIL_THICKNESS;

    // 1. Outer walnut cabinet with soft rounded corners
    ctx.save();
    this.roundedRect(ctx, 2, 2, LOGICAL_WIDTH - 4, LOGICAL_HEIGHT - 4, 30);
    const woodGrad = ctx.createLinearGradient(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    woodGrad.addColorStop(0, theme.railWoodInner);
    woodGrad.addColorStop(0.5, theme.railWoodOuter);
    woodGrad.addColorStop(1, '#15120f');
    ctx.fillStyle = woodGrad;
    ctx.fill();

    // Subtle procedural walnut grain
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 240, 220, 0.03)';
    ctx.lineWidth = 1.5;
    for (let y = 6; y < LOGICAL_HEIGHT; y += 7) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        LOGICAL_WIDTH * 0.33,
        y + Math.sin(y * 0.05) * 6,
        LOGICAL_WIDTH * 0.66,
        y - Math.cos(y * 0.04) * 5,
        LOGICAL_WIDTH,
        y
      );
      ctx.stroke();
    }

    // Inner rail bevel sheen
    ctx.strokeStyle = 'rgba(250, 249, 245, 0.12)';
    ctx.lineWidth = 1.5;
    this.roundedRect(ctx, 4, 4, LOGICAL_WIDTH - 8, LOGICAL_HEIGHT - 8, 28);
    ctx.stroke();
    ctx.restore();

    // 2. Inner cushion liner border
    ctx.save();
    this.roundedRect(ctx, R - 18, R - 18, TABLE_WIDTH + 36, TABLE_HEIGHT + 36, 14);
    ctx.fillStyle = theme.cushionFace;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    // 3. Playing surface felt with studio overhead lamp gradient
    ctx.save();
    ctx.beginPath();
    ctx.rect(R, R, TABLE_WIDTH, TABLE_HEIGHT);
    ctx.clip();

    const feltGrad = ctx.createRadialGradient(
      R + TABLE_WIDTH * 0.5,
      R + TABLE_HEIGHT * 0.48,
      40,
      R + TABLE_WIDTH * 0.5,
      R + TABLE_HEIGHT * 0.5,
      TABLE_WIDTH * 0.68
    );
    feltGrad.addColorStop(0, theme.feltLight);
    feltGrad.addColorStop(0.58, theme.feltMid);
    feltGrad.addColorStop(1, theme.feltDark);
    ctx.fillStyle = feltGrad;
    ctx.fillRect(R, R, TABLE_WIDTH, TABLE_HEIGHT);

    // Subtle worsted cloth micro-texture
    ctx.fillStyle = 'rgba(250, 249, 245, 0.015)';
    for (let x = R; x < R + TABLE_WIDTH; x += 6) {
      ctx.fillRect(x, R, 1, TABLE_HEIGHT);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.02)';
    for (let y = R; y < R + TABLE_HEIGHT; y += 6) {
      ctx.fillRect(R, y, TABLE_WIDTH, 1);
    }

    // Subtle Ulric studio emblem watermark pressed cleanly into cloth center (low-contrast felt weave)
    ctx.save();
    ctx.translate(R + TABLE_WIDTH * 0.5, R + TABLE_HEIGHT * 0.5);
    ctx.strokeStyle = 'rgba(250, 249, 245, 0.045)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.stroke();
    // Ulric tilted baton woven subtly inside center circle
    ctx.rotate(-0.36);
    ctx.fillStyle = 'rgba(201, 106, 66, 0.09)';
    this.roundedRect(ctx, -20, -4.5, 40, 9, 4.5);
    ctx.fill();
    ctx.restore();

    // Regulation baulk (head string) line
    ctx.strokeStyle = 'rgba(250, 249, 245, 0.14)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(R + HEAD_STRING_X, R + 4);
    ctx.lineTo(R + HEAD_STRING_X, R + TABLE_HEIGHT - 4);
    ctx.stroke();

    // Head spot & foot spot
    ctx.fillStyle = 'rgba(250, 249, 245, 0.26)';
    for (const sx of [HEAD_STRING_X, FOOT_SPOT_X]) {
      ctx.beginPath();
      ctx.arc(R + sx, R + TABLE_CENTER_Y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cushion rail overhang inner shadows (top, bottom, left, right)
    const drawInnerShadow = (x1: number, y1: number, x2: number, y2: number, rx: number, ry: number, rw: number, rh: number) => {
      const g = ctx.createLinearGradient(x1, y1, x2, y2);
      g.addColorStop(0, 'rgba(0, 0, 0, 0.44)');
      g.addColorStop(0.45, 'rgba(0, 0, 0, 0.12)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };
    drawInnerShadow(R, R, R, R + 22, R, R, TABLE_WIDTH, 22);
    drawInnerShadow(R, R + TABLE_HEIGHT, R, R + TABLE_HEIGHT - 22, R, R + TABLE_HEIGHT - 22, TABLE_WIDTH, 22);
    drawInnerShadow(R, R, R + 22, R, R, R, 22, TABLE_HEIGHT);
    drawInnerShadow(R + TABLE_WIDTH, R, R + TABLE_WIDTH - 22, R, R + TABLE_WIDTH - 22, R, 22, TABLE_HEIGHT);
    ctx.restore();

    // 4. Cushion rubber nose bevel lines (around openings)
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 249, 245, 0.11)';
    ctx.lineWidth = 1.2;
    const cushionPaths: Array<[number, number, number, number]> = [
      [35, 0, 473, 0],
      [527, 0, 965, 0],
      [35, 500, 473, 500],
      [527, 500, 965, 500],
      [0, 35, 0, 465],
      [1000, 35, 1000, 465],
    ];
    for (const [x1, y1, x2, y2] of cushionPaths) {
      ctx.beginPath();
      ctx.moveTo(R + x1, R + y1);
      ctx.lineTo(R + x2, R + y2);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Brushed copper pocket castings + deep dark leather pocket cups
    for (const p of POCKETS) {
      const px = R + p.x;
      const py = R + p.y;
      const outerR = p.isCorner ? 34 : 30;
      const cupR = p.isCorner ? 26.5 : 24.5;

      // Brushed copper outer bezel
      const metalGrad = ctx.createLinearGradient(px - outerR, py - outerR, px + outerR, py + outerR);
      metalGrad.addColorStop(0, '#d8825a');
      metalGrad.addColorStop(0.5, '#9d4f2f');
      metalGrad.addColorStop(1, '#582917');
      ctx.beginPath();
      ctx.arc(px, py, outerR, 0, Math.PI * 2);
      ctx.fillStyle = metalGrad;
      ctx.fill();

      // Deep pocket shadow cup
      const cupGrad = ctx.createRadialGradient(px, py, 3, px, py, cupR);
      cupGrad.addColorStop(0, '#040507');
      cupGrad.addColorStop(0.75, '#0b0c10');
      cupGrad.addColorStop(1, '#1d1917');
      ctx.beginPath();
      ctx.arc(px, py, cupR, 0, Math.PI * 2);
      ctx.fillStyle = cupGrad;
      ctx.fill();
    }

    // 6. Inlaid diamond rail sights (regulation 18 sights)
    const drawDiamond = (cx: number, cy: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      ctx.moveTo(0, -4.2);
      ctx.lineTo(3.2, 0);
      ctx.lineTo(0, 4.2);
      ctx.lineTo(-3.2, 0);
      ctx.closePath();
      ctx.fillStyle = '#d6c8b4';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    };

    const railMidOffset = R * 0.48;
    // Top & bottom rail sights (3 per half)
    for (const frac of [0.125, 0.25, 0.375, 0.625, 0.75, 0.875]) {
      drawDiamond(R + TABLE_WIDTH * frac, railMidOffset);
      drawDiamond(R + TABLE_WIDTH * frac, R + TABLE_HEIGHT + (R - railMidOffset));
    }
    // Left & right rail sights (3 each)
    for (const frac of [0.25, 0.5, 0.75]) {
      drawDiamond(railMidOffset, R + TABLE_HEIGHT * frac);
      drawDiamond(R + TABLE_WIDTH + (R - railMidOffset), R + TABLE_HEIGHT * frac);
    }

    // Subtle outer border depth baked cleanly into static table cache (zero per-frame shadowBlur cost)
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.lineWidth = 4;
    this.roundedRect(ctx, 1, 1, LOGICAL_WIDTH - 2, LOGICAL_HEIGHT - 2, 31);
    ctx.stroke();
    ctx.restore();

    this.tableCache = off;
    this.cachedTheme = themeId;
    return off;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number,
    state: RenderState
  ): TableTransform {
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    const transform = computeTableTransform(canvasWidth, canvasHeight);
    const { isPortrait, scale, centerX, centerY } = transform;

    ctx.save();
    ctx.translate(centerX + (state.shakeX ?? 0), centerY + (state.shakeY ?? 0));
    if (isPortrait) {
      ctx.rotate(-Math.PI / 2);
    }
    ctx.scale(scale, scale);
    ctx.translate(-LOGICAL_WIDTH * 0.5, -LOGICAL_HEIGHT * 0.5);

    // Lightweight layered floor shadow (no expensive blur filter)
    ctx.fillStyle = 'rgba(2, 6, 12, 0.34)';
    this.roundedRect(ctx, -4, 10, LOGICAL_WIDTH + 8, LOGICAL_HEIGHT + 8, 34);
    ctx.fill();
    ctx.fillStyle = 'rgba(2, 6, 12, 0.22)';
    this.roundedRect(ctx, -10, 18, LOGICAL_WIDTH + 20, LOGICAL_HEIGHT + 14, 38);
    ctx.fill();

    // Blit cached high-craft table
    const tableBitmap = this.ensureTableCache(state.clothTheme);
    ctx.drawImage(tableBitmap, 0, 0);

    // Stamp single upright Ulric copper nameplate on whichever rail sits at the bottom edge
    ctx.save();
    if (isPortrait) {
      ctx.translate(RAIL_THICKNESS * 0.44, RAIL_THICKNESS + TABLE_HEIGHT * 0.5);
      ctx.rotate(Math.PI / 2);
    } else {
      ctx.translate(RAIL_THICKNESS + TABLE_WIDTH * 0.5, RAIL_THICKNESS + TABLE_HEIGHT + RAIL_THICKNESS * 0.56);
    }
    this.roundedRect(ctx, -45, -10.5, 90, 21, 4);
    ctx.fillStyle = '#181512';
    ctx.fill();
    ctx.strokeStyle = 'rgba(201, 106, 66, 0.52)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.save();
    ctx.translate(-25, 0);
    ctx.rotate(-0.34);
    this.roundedRect(ctx, -6.8, -2, 13.6, 4, 2);
    ctx.fillStyle = CLOTH_THEMES[state.clothTheme].inlayAccent;
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#e5dfd3';
    ctx.font = '600 11.5px "Fraunces", Georgia, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Ulric', -12, 0.5);
    ctx.restore();

    // Translate into playing surface coordinates (0..1000, 0..500)
    ctx.save();
    ctx.translate(RAIL_THICKNESS, RAIL_THICKNESS);

    // Optional subtle dynamic studio overhead lamp sheen (for title centerpiece interactivity)
    if (state.ambientLightOffset) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
      ctx.clip();
      const lx = TABLE_WIDTH * 0.5 + state.ambientLightOffset.x * 160;
      const ly = TABLE_HEIGHT * 0.5 + state.ambientLightOffset.y * 90;
      const lamp = ctx.createRadialGradient(lx, ly, 20, lx, ly, 420);
      lamp.addColorStop(0, 'rgba(250, 249, 245, 0.065)');
      lamp.addColorStop(1, 'rgba(250, 249, 245, 0)');
      ctx.fillStyle = lamp;
      ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
      ctx.restore();
    }

    // Break-shot kitchen zone cue: subtly highlights legal behind-the-line break area
    if (state.canRepositionBreakCue && !state.ballInHand) {
      ctx.save();
      ctx.fillStyle = state.isDraggingBreakCue
        ? 'rgba(201, 106, 66, 0.11)'
        : 'rgba(250, 249, 245, 0.032)';
      ctx.fillRect(0, 0, HEAD_STRING_X, TABLE_HEIGHT);
      ctx.strokeStyle = state.isDraggingBreakCue
        ? 'rgba(221, 127, 86, 0.72)'
        : 'rgba(221, 127, 86, 0.36)';
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(HEAD_STRING_X, 3);
      ctx.lineTo(HEAD_STRING_X, TABLE_HEIGHT - 3);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Ball-in-hand kitchen zone highlight when active
    if (state.ballInHand) {
      this.drawBallInHandGuide(ctx, state);
    }

    // 8-ball pocket calling targets & called-pocket badge
    if (state.needsEightPocketCall || state.calledEightPocketId) {
      this.drawEightPocketCallGuides(ctx, state, isPortrait);
    }

    // Trajectory guide system (rendered cleanly under balls)
    if (state.showTrajectory && state.trajectory && !state.ballInHand) {
      this.drawTrajectory(ctx, state.trajectory, state.spin, state.balls);
    }

    // Render balls (pocketed animating first, then active balls)
    for (const b of state.balls) {
      if (b.pocketed && b.pocketAnim < 1) {
        this.drawBall(ctx, b, 1 - b.pocketAnim * 0.55, 1 - b.pocketAnim, isPortrait);
      }
    }
    for (const b of state.balls) {
      if (!b.pocketed) {
        this.drawBall(ctx, b, 1, 1, isPortrait);
      }
    }

    // Subtle drag-anywhere ring around cue ball on break shot
    const cue = state.balls.find((b) => b.id === 0);
    if (cue && !cue.pocketed && state.canRepositionBreakCue && !state.ballInHand) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cue.x, cue.y, BALL_RADIUS + (state.isDraggingBreakCue ? 9 : 6.5), 0, Math.PI * 2);
      ctx.strokeStyle = state.isDraggingBreakCue
        ? 'rgba(221, 127, 86, 0.92)'
        : 'rgba(221, 127, 86, 0.52)';
      ctx.lineWidth = state.isDraggingBreakCue ? 2 : 1.4;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Spin vector arrows around cue ball when aiming with spin
    if (
      cue &&
      !cue.pocketed &&
      state.showCue &&
      !state.ballInHand &&
      (Math.abs(state.spin.x) > 0.05 || Math.abs(state.spin.y) > 0.05)
    ) {
      this.drawCueSpinVectors(ctx, cue, state.aimAngle, state.spin);
    }

    // Pooled chalk dust & collision micro-particles
    this.drawParticles(ctx);

    // Custom Ulric Cue Stick (rendered above balls)
    if (state.showCue && cue && !cue.pocketed && !state.ballInHand && !state.isDraggingBreakCue) {
      this.drawCueStick(
        ctx,
        cue,
        state.aimAngle,
        state.cuePullback - state.cueStrikeOffset
      );
    }

    ctx.restore();
    ctx.restore();

    return transform;
  }

  private drawBallInHandGuide(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const zoneW = state.ballInHandBehindLine ? HEAD_STRING_X : TABLE_WIDTH;
    ctx.save();
    ctx.fillStyle = 'rgba(201, 106, 66, 0.08)';
    ctx.fillRect(0, 0, zoneW, TABLE_HEIGHT);
    ctx.strokeStyle = 'rgba(201, 106, 66, 0.45)';
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(2, 2, zoneW - 4, TABLE_HEIGHT - 4);
    ctx.setLineDash([]);

    if (state.ballInHandPos) {
      const { x, y } = state.ballInHandPos;
      ctx.beginPath();
      ctx.arc(x, y, BALL_RADIUS + 6, 0, Math.PI * 2);
      ctx.strokeStyle = state.ballInHandValid ? '#dd7f56' : '#ef4444';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y, BALL_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = state.ballInHandValid
        ? 'rgba(250, 249, 245, 0.85)'
        : 'rgba(239, 68, 68, 0.45)';
      ctx.fill();
    }
    ctx.restore();
  }

  /** Render interactive 8-ball pocket calling markers & active called-pocket copper badge */
  private drawEightPocketCallGuides(
    ctx: CanvasRenderingContext2D,
    state: RenderState,
    isPortrait: boolean
  ): void {
    ctx.save();
    for (const p of POCKETS) {
      const isCalled = state.calledEightPocketId === p.id;
      const showPrompt = state.needsEightPocketCall && !isCalled;
      if (!isCalled && !showPrompt) continue;

      // Keep marker comfortably inside pocket mouth / cushion rim
      const mx = Math.max(8, Math.min(TABLE_WIDTH - 8, p.x));
      const my = Math.max(8, Math.min(TABLE_HEIGHT - 8, p.y));
      const ringR = p.isCorner ? 27 : 25;

      if (isCalled) {
        // Bold glowing copper collar + solid called-pocket "8" badge
        ctx.beginPath();
        ctx.arc(mx, my, ringR + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(201, 106, 66, 0.24)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(mx, my, ringR + 2, 0, Math.PI * 2);
        ctx.strokeStyle = '#dd7f56';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Crisp upright "8" badge centered on called pocket
        ctx.save();
        ctx.translate(mx, my);
        if (isPortrait) ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
        ctx.fillStyle = '#c96a42';
        ctx.fill();
        ctx.strokeStyle = '#faf9f5';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = '#faf9f5';
        ctx.font = '700 12px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('8', 0, 0.5);
        ctx.restore();
      } else if (showPrompt) {
        // Inviting dashed copper target ring + subtle upright "8" inside each callable pocket
        ctx.beginPath();
        ctx.arc(mx, my, ringR + 3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(201, 106, 66, 0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(221, 127, 86, 0.88)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.save();
        ctx.translate(mx, my);
        if (isPortrait) ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(15, 24, 38, 0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(221, 127, 86, 0.78)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = '#faf9f5';
        ctx.font = '600 10.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('8', 0, 0.5);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  private drawTrajectory(
    ctx: CanvasRenderingContext2D,
    traj: TrajectoryPreview,
    spin: SpinInput,
    balls: Ball[]
  ): void {
    ctx.save();

    // 1. Primary cue ball path (shows true curved swerve when English is applied!)
    if (traj.cuePath.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(traj.cuePath[0].x, traj.cuePath[0].y);
      for (let i = 1; i < traj.cuePath.length; i++) {
        ctx.lineTo(traj.cuePath[i].x, traj.cuePath[i].y);
      }
      ctx.strokeStyle = traj.isLegalTarget
        ? 'rgba(250, 249, 245, 0.78)'
        : 'rgba(239, 68, 68, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. Post-impact cue ball path (follow curve, draw pullback, or full-physics multi-rail hint!)
    if (traj.cuePostPath.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(traj.cuePostPath[0].x, traj.cuePostPath[0].y);
      for (let i = 1; i < traj.cuePostPath.length; i++) {
        ctx.lineTo(traj.cuePostPath[i].x, traj.cuePostPath[i].y);
      }
      // Cool sky tint distinguishes cue deflection/spin/hint path from object ball path
      const hasSpin = Math.hypot(spin.x, spin.y) > 0.1;
      const isExtended = !!traj.isExtendedHint;
      ctx.strokeStyle = isExtended
        ? 'rgba(125, 211, 252, 0.9)'
        : hasSpin
          ? 'rgba(147, 197, 253, 0.82)'
          : 'rgba(201, 196, 184, 0.55)';
      ctx.lineWidth = isExtended ? 2.2 : hasSpin ? 2 : 1.6;
      ctx.setLineDash(isExtended ? [6, 4] : [4, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small directional arrow tip at end of post cue path (or final rest ring when Hint is active)
      if (isExtended && traj.cueRestPos) {
        ctx.beginPath();
        ctx.arc(traj.cueRestPos.x, traj.cueRestPos.y, BALL_RADIUS * 0.88, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(125, 211, 252, 0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.92)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const last = traj.cuePostPath[traj.cuePostPath.length - 1];
        const prev = traj.cuePostPath[traj.cuePostPath.length - 2];
        const ang = Math.atan2(last.y - prev.y, last.x - prev.x);
        if (Math.hypot(last.x - prev.x, last.y - prev.y) > 2) {
          this.drawArrowHead(
            ctx,
            last.x,
            last.y,
            ang,
            6.5,
            hasSpin ? 'rgba(147, 197, 253, 0.9)' : 'rgba(201, 196, 184, 0.7)'
          );
        }
      }
    }

    // 3. Object ball path + predicted bank shot(s)
    if (traj.objectPath.length >= 2) {
      const bankIdx = traj.objectBankPoint
        ? traj.objectPath.findIndex(
            (pt) =>
              Math.hypot(pt.x - traj.objectBankPoint!.x, pt.y - traj.objectBankPoint!.y) < 2
          )
        : -1;

      // Segment before bank (or full direct path)
      const directEnd = bankIdx > 0 ? bankIdx : traj.objectPath.length - 1;
      ctx.beginPath();
      ctx.moveTo(traj.objectPath[0].x, traj.objectPath[0].y);
      for (let i = 1; i <= directEnd; i++) {
        ctx.lineTo(traj.objectPath[i].x, traj.objectPath[i].y);
      }
      ctx.strokeStyle = traj.isLegalTarget
        ? 'rgba(221, 127, 86, 0.94)'
        : 'rgba(239, 68, 68, 0.6)';
      ctx.lineWidth = traj.isExtendedHint ? 2.6 : 2.4;
      ctx.stroke();

      // Predicted bank rebound segment(s) (distinct crisp dashed warm gold)
      if (bankIdx > 0 && bankIdx < traj.objectPath.length - 1) {
        ctx.beginPath();
        ctx.moveTo(traj.objectPath[bankIdx].x, traj.objectPath[bankIdx].y);
        for (let i = bankIdx + 1; i < traj.objectPath.length; i++) {
          ctx.lineTo(traj.objectPath[i].x, traj.objectPath[i].y);
        }
        ctx.strokeStyle = 'rgba(245, 179, 114, 0.92)';
        ctx.lineWidth = traj.isExtendedHint ? 2.3 : 2.1;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Diamond bank contact indicator(s) on cushion
        const bankPts =
          traj.objectBankPoints && traj.objectBankPoints.length > 0
            ? traj.objectBankPoints
            : traj.objectBankPoint
              ? [traj.objectBankPoint]
              : [];
        for (const bp of bankPts) {
          ctx.save();
          ctx.translate(bp.x, bp.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#f5b372';
          ctx.fillRect(-4, -4, 8, 8);
          ctx.restore();
        }
      }

      // Arrowhead, pocket target ring, or extended-hint resting ring at end of object path
      const endPt = traj.objectPath[traj.objectPath.length - 1];
      const prevPt = traj.objectPath[traj.objectPath.length - 2];
      if (traj.objectWillPocket && traj.isLegalTarget) {
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 14, 0, Math.PI * 2);
        ctx.strokeStyle = '#dd7f56';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      } else if (traj.isExtendedHint && traj.objectRestPos) {
        ctx.beginPath();
        ctx.arc(traj.objectRestPos.x, traj.objectRestPos.y, BALL_RADIUS * 0.88, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 179, 114, 0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(245, 179, 114, 0.92)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (Math.hypot(endPt.x - prevPt.x, endPt.y - prevPt.y) > 2) {
        const ang = Math.atan2(endPt.y - prevPt.y, endPt.x - prevPt.x);
        this.drawArrowHead(ctx, endPt.x, endPt.y, ang, 7.5, '#dd7f56');
      }
    }

    // 4. Ghost ball at collision point
    if (traj.ghostPos) {
      const { x, y } = traj.ghostPos;
      ctx.beginPath();
      ctx.arc(x, y, BALL_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = traj.isLegalTarget
        ? 'rgba(250, 249, 245, 0.14)'
        : 'rgba(239, 68, 68, 0.18)';
      ctx.fill();
      ctx.strokeStyle = traj.isLegalTarget
        ? 'rgba(250, 249, 245, 0.85)'
        : 'rgba(239, 68, 68, 0.92)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Center precision dot or illegal-hit cross (non-hue-only cue)
      if (!traj.isLegalTarget && traj.hitType === 'ball') {
        ctx.beginPath();
        ctx.moveTo(x - 4.5, y - 4.5);
        ctx.lineTo(x + 4.5, y + 4.5);
        ctx.moveTo(x + 4.5, y - 4.5);
        ctx.lineTo(x - 4.5, y + 4.5);
        ctx.strokeStyle = '#fca5a5';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#faf9f5';
        ctx.fill();
      }
    }

    // Subtle highlight ring + exact impact contact-point reticle on target ball rim
    if (traj.targetBallId !== null) {
      const target = balls.find((b) => b.id === traj.targetBallId && !b.pocketed);
      if (target) {
        ctx.beginPath();
        ctx.arc(target.x, target.y, BALL_RADIUS + 4, 0, Math.PI * 2);
        ctx.strokeStyle = traj.isLegalTarget
          ? 'rgba(221, 127, 86, 0.72)'
          : 'rgba(239, 68, 68, 0.82)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Exact contact axis & rim impact point between ghost ball and target ball
        if (traj.ghostPos) {
          const contactX = (traj.ghostPos.x + target.x) * 0.5;
          const contactY = (traj.ghostPos.y + target.y) * 0.5;

          ctx.beginPath();
          ctx.moveTo(traj.ghostPos.x, traj.ghostPos.y);
          ctx.lineTo(target.x, target.y);
          ctx.strokeStyle = traj.isLegalTarget
            ? 'rgba(250, 249, 245, 0.48)'
            : 'rgba(239, 68, 68, 0.55)';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          // Exact point-of-contact dot on target ball surface
          ctx.beginPath();
          ctx.arc(contactX, contactY, 3.1, 0, Math.PI * 2);
          ctx.fillStyle = traj.isLegalTarget ? '#dd7f56' : '#ef4444';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(contactX, contactY, 1.3, 0, Math.PI * 2);
          ctx.fillStyle = '#faf9f5';
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  /** Visualize active spin vectors directly around the cue ball */
  private drawCueSpinVectors(
    ctx: CanvasRenderingContext2D,
    cue: Ball,
    aimAngle: number,
    spin: SpinInput
  ): void {
    ctx.save();
    ctx.translate(cue.x, cue.y);

    // Side English circular rotation arc
    if (Math.abs(spin.x) > 0.08) {
      const radius = BALL_RADIUS + 9;
      const sweep = Math.abs(spin.x) * 1.45;
      const dir = spin.x > 0 ? 1 : -1; // right English = clockwise from top
      const startAngle = aimAngle + (dir > 0 ? -sweep * 0.5 : sweep * 0.5);
      const endAngle = aimAngle + (dir > 0 ? sweep * 0.5 : -sweep * 0.5);

      ctx.beginPath();
      ctx.arc(0, 0, radius, startAngle, endAngle, dir < 0);
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.88)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const tipX = Math.cos(endAngle) * radius;
      const tipY = Math.sin(endAngle) * radius;
      const tangentAngle = endAngle + (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.drawArrowHead(ctx, tipX, tipY, tangentAngle, 5.5, 'rgba(147, 197, 253, 0.95)');
    }

    // Follow (topspin) / Draw (backspin) linear spin force vector
    if (Math.abs(spin.y) > 0.08) {
      const len = 12 + Math.abs(spin.y) * 24;
      const dirAngle = spin.y > 0 ? aimAngle : aimAngle + Math.PI;
      const startR = BALL_RADIUS + 5;
      const x1 = Math.cos(dirAngle) * startR;
      const y1 = Math.sin(dirAngle) * startR;
      const x2 = Math.cos(dirAngle) * (startR + len);
      const y2 = Math.sin(dirAngle) * (startR + len);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = spin.y > 0 ? 'rgba(221, 127, 86, 0.92)' : 'rgba(147, 197, 253, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      this.drawArrowHead(
        ctx,
        x2,
        y2,
        dirAngle,
        6,
        spin.y > 0 ? 'rgba(221, 127, 86, 0.98)' : 'rgba(147, 197, 253, 0.98)'
      );
    }

    ctx.restore();
  }

  private drawBall(
    ctx: CanvasRenderingContext2D,
    ball: Ball,
    scale: number,
    alpha: number,
    isPortrait: boolean = false
  ): void {
    const spec = BALL_VISUALS[ball.id];
    const r = BALL_RADIUS * scale;
    const x = ball.x;
    const y = ball.y;

    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. Soft directional overhead shadow + contact ambient shadow
    const shadowOffX = (x - TABLE_WIDTH * 0.5) * 0.012 + (isPortrait ? -3.2 : 2.2);
    const shadowOffY = (y - TABLE_HEIGHT * 0.5) * 0.015 + (isPortrait ? 2.2 : 3.4);
    ctx.beginPath();
    ctx.ellipse(x + shadowOffX, y + shadowOffY, r * 1.03, r * 0.97, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(3, 8, 16, 0.45)';
    ctx.fill();

    // 2. Clip to sphere circle
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();

    // Base sphere fill
    if (ball.id === 0) {
      ctx.fillStyle = '#f5f1e6';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);

      // 3 Aramith-style copper-red spin tracking dots rotated in 3D by ball.q!
      const dotAxes: Array<[number, number, number]> = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ];
      for (const [ax, ay, az] of dotAxes) {
        const [rx, ry, rz] = rotateVecByQuat(ax, ay, az, ball.q);
        if (rz > 0.05) {
          const px = x + rx * r * 0.92;
          const py = y + ry * r * 0.92;
          ctx.beginPath();
          ctx.ellipse(
            px,
            py,
            2.3 * scale * Math.max(0.35, rz),
            2.3 * scale,
            Math.atan2(ry, rx),
            0,
            Math.PI * 2
          );
          ctx.fillStyle = 'rgba(201, 106, 66, 0.85)';
          ctx.fill();
        }
      }
    } else if (spec.isStripe) {
      // Ivory base + 3D-projected colored equatorial stripe
      ctx.fillStyle = '#f5f1e6';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);

      // Pole vector of the stripe axis (0, 1, 0) rotated by ball.q
      const [px, py, pz] = rotateVecByQuat(0, 1, 0, ball.q);
      const bandAngle = Math.atan2(py, px) + Math.PI / 2;
      const tiltCos = Math.sqrt(Math.max(0, 1 - pz * pz));

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(bandAngle);
      // Paint colored equatorial stripe band oriented in 3D
      const bandHalf = r * 0.56;
      const poleOffset = -pz * r * 0.55;
      ctx.fillStyle = spec.color;
      ctx.beginPath();
      ctx.rect(-r * 1.2, poleOffset - bandHalf * Math.max(0.55, tiltCos), r * 2.4, bandHalf * 2 * Math.max(0.55, tiltCos));
      ctx.fill();
      ctx.restore();
    } else {
      // Solid color ball
      ctx.fillStyle = spec.color;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // 3. 3D-rotated number medallion (drawn on +Z and -Z poles of ball so it rolls cleanly!)
    if (ball.id !== 0) {
      const poles: Array<[number, number, number]> = [
        [0, 0, 1],
        [0, 0, -1],
      ];
      for (const [ax, ay, az] of poles) {
        const [rx, ry, rz] = rotateVecByQuat(ax, ay, az, ball.q);
        if (rz > 0.14) {
          const mx = x + rx * r * 0.88;
          const my = y + ry * r * 0.88;
          const medR = r * 0.43;

          ctx.save();
          ctx.translate(mx, my);
          const radialAngle = Math.atan2(ry, rx);
          ctx.rotate(radialAngle);
          ctx.scale(Math.max(0.22, rz), 1);
          ctx.rotate(-radialAngle);

          ctx.beginPath();
          ctx.arc(0, 0, medR, 0, Math.PI * 2);
          ctx.fillStyle = '#faf8f2';
          ctx.fill();

          if (rz > 0.34) {
            if (isPortrait) {
              ctx.rotate(Math.PI / 2);
            }
            ctx.fillStyle = '#141416';
            ctx.font = `700 ${Math.round(r * 0.58)}px "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(ball.id), 0, 0.5);
          }
          ctx.restore();
        }
      }
    }

    // 4. Spherical 3D shading + studio overhead specular highlight
    const shadeGrad = ctx.createRadialGradient(
      x - r * 0.34,
      y - r * 0.34,
      r * 0.12,
      x,
      y,
      r * 1.05
    );
    shadeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    shadeGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.0)');
    shadeGrad.addColorStop(0.78, 'rgba(0, 0, 0, 0.22)');
    shadeGrad.addColorStop(1, 'rgba(0, 0, 0, 0.56)');
    ctx.fillStyle = shadeGrad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    // Crisp specular light catch from studio fixture
    ctx.beginPath();
    ctx.ellipse(x - r * 0.32, y - r * 0.34, r * 0.26, r * 0.16, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fill();

    ctx.restore();
  }

  private drawCueStick(
    ctx: CanvasRenderingContext2D,
    cue: Ball,
    aimAngle: number,
    pullback: number
  ): void {
    const tipGap = BALL_RADIUS + 8 + Math.max(-BALL_RADIUS * 0.3, pullback);
    const cueLength = 355;

    ctx.save();
    ctx.translate(cue.x, cue.y);
    ctx.rotate(aimAngle + Math.PI); // Stick extends behind cue ball

    // Soft cast shadow on felt
    ctx.save();
    ctx.translate(4, 7);
    ctx.beginPath();
    ctx.moveTo(tipGap, -2.5);
    ctx.lineTo(tipGap + cueLength, -6.5);
    ctx.lineTo(tipGap + cueLength, 6.5);
    ctx.lineTo(tipGap, 2.5);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fill();
    ctx.restore();

    // 1. Blue-chalked leather tip
    ctx.fillStyle = '#3b6d9c';
    this.roundedRect(ctx, tipGap, -2.6, 5.5, 5.2, 2);
    ctx.fill();

    // 2. Ivory ferrule
    ctx.fillStyle = '#f3efe5';
    ctx.fillRect(tipGap + 5, -2.8, 9, 5.6);

    // 3. Tapered maple shaft
    const shaftLen = 175;
    const shaftGrad = ctx.createLinearGradient(0, -4.5, 0, 4.5);
    shaftGrad.addColorStop(0, '#f3dec0');
    shaftGrad.addColorStop(0.5, '#d8b484');
    shaftGrad.addColorStop(1, '#9c784b');
    ctx.beginPath();
    ctx.moveTo(tipGap + 14, -2.8);
    ctx.lineTo(tipGap + 14 + shaftLen, -4.6);
    ctx.lineTo(tipGap + 14 + shaftLen, 4.6);
    ctx.lineTo(tipGap + 14, 2.8);
    ctx.closePath();
    ctx.fillStyle = shaftGrad;
    ctx.fill();

    // 4. Brushed Ulric copper joint collar
    const jointX = tipGap + 14 + shaftLen;
    ctx.fillStyle = '#c96a42';
    ctx.fillRect(jointX, -4.7, 9, 9.4);
    ctx.fillStyle = '#faf9f5';
    ctx.fillRect(jointX + 9, -4.7, 2, 9.4);

    // 5. Espresso walnut handle & butt
    const buttX = jointX + 11;
    const buttLen = cueLength - (14 + shaftLen + 11);
    const buttGrad = ctx.createLinearGradient(0, -6.5, 0, 6.5);
    buttGrad.addColorStop(0, '#44372d');
    buttGrad.addColorStop(0.45, '#251e18');
    buttGrad.addColorStop(1, '#120e0b');
    ctx.beginPath();
    ctx.moveTo(buttX, -4.7);
    ctx.lineTo(buttX + buttLen, -6.6);
    ctx.lineTo(buttX + buttLen, 6.6);
    ctx.lineTo(buttX, 4.7);
    ctx.closePath();
    ctx.fillStyle = buttGrad;
    ctx.fill();

    // Textured linen wrap section
    ctx.fillStyle = 'rgba(250, 249, 245, 0.08)';
    ctx.fillRect(buttX + 22, -5.2, 74, 10.4);

    // Signature tilted copper baton inlay on butt
    ctx.save();
    ctx.translate(buttX + buttLen - 34, 0);
    ctx.rotate(-0.28);
    ctx.fillStyle = '#dd7f56';
    this.roundedRect(ctx, -9, -1.8, 18, 3.6, 1.8);
    ctx.fill();
    ctx.restore();

    // Rubber bumper
    ctx.fillStyle = '#0e0e10';
    this.roundedRect(ctx, buttX + buttLen - 1, -6.4, 7, 12.8, 3);
    ctx.fill();

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha * 0.78;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawArrowHead(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    size: number,
    color: string
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, -size * 0.55);
    ctx.lineTo(-size, size * 0.55);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  private roundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
