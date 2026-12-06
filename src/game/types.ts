export type BallGroup = 'solid' | 'stripe' | 'eight' | 'cue';

export type GameMode = 'ai' | 'local' | 'solo';

export type AIDifficulty = 'novice' | 'club' | 'master';

export type ClothThemeId = 'ulric-navy' | 'tournament-emerald' | 'espresso-slate';

export type AimGuideLevel = 'full' | 'classic' | 'minimal';

export type AppScreenState = 'title' | 'playing' | 'paused' | 'gameover';

export type TurnPhase =
  | 'aiming'
  | 'ai_thinking'
  | 'shooting'
  | 'ball_in_hand'
  | 'game_over';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Quat {
  w: number;
  x: number;
  y: number;
  z: number;
}

export interface SpinInput {
  /** Horizontal tip offset: -1 = full left English, +1 = full right English */
  x: number;
  /** Vertical tip offset: -1 = full draw (backspin), +1 = full follow (topspin) */
  y: number;
}

export interface Ball {
  id: number; // 0 = cue, 1-7 = solid, 8 = eight, 9-15 = stripe
  group: BallGroup;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 3D angular velocity (rad/s). wx, wy drive roll/follow/draw; wz drives side English */
  wx: number;
  wy: number;
  wz: number;
  /** 3D orientation quaternion for realistic stripe/number rolling */
  q: Quat;
  pocketed: boolean;
  /** Visual drop-in animation progress (0..1) when pocketing */
  pocketAnim: number;
  pocketTarget?: Vec2;
}

export interface Pocket {
  id: string;
  x: number;
  y: number;
  radius: number;
  isCorner: boolean;
}

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Outward unit normal pointing into the playing surface */
  nx: number;
  ny: number;
  isJaw: boolean;
}

export interface PhysicsEvent {
  type: 'ball_ball' | 'ball_rail' | 'ball_pocket' | 'cue_strike';
  x: number;
  y: number;
  intensity: number; // 0..1
  ballA: number;
  ballB?: number;
  pocketId?: string;
}

export interface ShotRecord {
  firstContactBallId: number | null;
  pocketedBallIds: number[];
  pocketedDetails: Array<{ ballId: number; pocketId: string }>;
  railContactsAfterFirstHit: number;
  cueRailContacts: number;
  totalRailContacts: number;
  cueScratched: boolean;
}

export interface PlayerState {
  id: 0 | 1;
  name: string;
  isAI: boolean;
  group: 'solid' | 'stripe' | null;
  shotsTaken: number;
  ballsPocketed: number;
  fouls: number;
  currentStreak: number;
  bestStreak: number;
  hintsRemaining: number;
}

export interface MatchState {
  mode: GameMode;
  difficulty: AIDifficulty;
  players: [PlayerState, PlayerState];
  activePlayer: 0 | 1;
  isBreakShot: boolean;
  phase: TurnPhase;
  ballInHandBehindLine: boolean;
  calledEightPocketId: string | null;
  hintActiveForShot: boolean;
  winner: 0 | 1 | null;
  winReason: string | null;
  lastCallout: string | null;
  turnCount: number;
}

export interface TrajectoryPoint {
  x: number;
  y: number;
}

export interface TrajectoryPreview {
  /** Curved/straight path of cue ball until first impact or stop */
  cuePath: TrajectoryPoint[];
  /** Ghost cue ball center at first collision (ball or rail) */
  ghostPos: Vec2 | null;
  /** Hit type of first impact */
  hitType: 'ball' | 'rail' | 'pocket' | 'none';
  /** ID of the first object ball struck, if any */
  targetBallId: number | null;
  /** Whether hitting targetBallId is a legal first hit for active player */
  isLegalTarget: boolean;
  /** Object ball path including predicted bank shot bounce(s) */
  objectPath: TrajectoryPoint[];
  /** Rail impact point on object ball bank shot, if any */
  objectBankPoint: Vec2 | null;
  /** All rail impact points on object ball when full-path hint is active */
  objectBankPoints?: Vec2[];
  /** Whether object ball is predicted to pocket */
  objectWillPocket: boolean;
  /** Cue ball post-collision path (shows follow curve, stun, draw pullback, or rail English rebound!) */
  cuePostPath: TrajectoryPoint[];
  /** Final resting position of cue ball when full-path hint is active */
  cueRestPos?: Vec2 | null;
  /** Final resting position of object ball when full-path hint is active */
  objectRestPos?: Vec2 | null;
  /** True when computed with full-physics extended Hint mode */
  isExtendedHint?: boolean;
  /** Initial launch angle including subtle squirt */
  effectiveAngle: number;
}

export interface ShotSnapshot {
  balls: Ball[];
  match: MatchState;
}
