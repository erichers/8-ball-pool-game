import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FineAimWheel } from './components/FineAimWheel';
import { BottomControlDock, TopHud } from './components/HudBar';
import { RulesDrawer } from './components/RulesDrawer';
import { GameOverModal, PauseModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { planAICuePlacement, planAIShot } from './game/ai';
import { computeAdaptiveDragAimDelta, computeVernierWheelDelta, shortestAngleDiff } from './game/aiming';
import { BALL_RADIUS, HEAD_STRING_X, POCKETS, TABLE_CENTER_Y, TABLE_HEIGHT, TABLE_WIDTH } from './game/constants';
import {
  areBallsMoving,
  cloneBalls,
  createEmptyShotRecord,
  createRack,
  findNearestValidCuePos,
  isValidCuePlacement,
  stepPhysics,
  strikeCueBall,
} from './game/physics';
import { PoolRenderer } from './game/renderer';
import {
  createInitialMatchState,
  evaluateShot,
  getPocketShortLabel,
  isActivePlayerOnEightBall,
} from './game/rules';
import { soundEngine } from './game/sound';
import { computeTrajectoryPreview } from './game/trajectory';
import { computeTableTransform, screenToTable, type TableTransform } from './game/viewport';
import type {
  AIDifficulty,
  AimGuideLevel,
  AppScreenState,
  Ball,
  ClothThemeId,
  GameMode,
  MatchState,
  PhysicsEvent,
  ShotRecord,
  ShotSnapshot,
  SpinInput,
  TrajectoryPreview,
  Vec2,
} from './game/types';

interface StrikeAnim {
  active: boolean;
  phase: 'pullback' | 'forward';
  elapsed: number;
  targetPullback: number;
  aimAngle: number;
  power: number;
  spin: SpinInput;
}

interface AITurnState {
  active: boolean;
  elapsed: number;
  startAngle: number;
  targetAngle: number;
  targetPower: number;
  targetSpin: SpinInput;
  needsPlacement: boolean;
  placementTarget: Vec2 | null;
  placed: boolean;
  fired: boolean;
}

function getInitialAutoStart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

function getInitialModeFromUrl(): GameMode {
  if (typeof window === 'undefined') return 'ai';
  const m = new URLSearchParams(window.location.search).get('mode');
  if (m === 'solo' || m === 'local' || m === 'ai') return m;
  return 'ai';
}

function getInitialScenarioFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('scenario');
}

function buildEightBallScenario(mode: GameMode, difficulty: AIDifficulty): {
  balls: Ball[];
  match: MatchState;
  aimAngle: number;
} {
  const balls = createRack();
  // Pocket all solids (1-7) and most stripes so Player 1 is legally on the 8-ball
  for (const b of balls) {
    if (b.id === 0) {
      b.x = 420;
      b.y = 260;
    } else if (b.id === 8) {
      b.x = 710;
      b.y = 195;
    } else if (b.id === 10) {
      b.x = 640;
      b.y = 390;
    } else if (b.id === 14) {
      b.x = 290;
      b.y = 140;
    } else {
      b.pocketed = true;
      b.pocketAnim = 1;
    }
  }
  const match = createInitialMatchState(mode === 'solo' ? 'local' : mode, difficulty);
  match.isBreakShot = false;
  match.ballInHandBehindLine = false;
  match.players[0].group = 'solid';
  match.players[1].group = 'stripe';
  match.players[0].ballsPocketed = 7;
  match.lastCallout = 'Player 1 on 8-ball · Call a pocket';
  const cue = balls.find((b) => b.id === 0)!;
  const eight = balls.find((b) => b.id === 8)!;
  const aimAngle = Math.atan2(eight.y - cue.y, eight.x - cue.x);
  return { balls, match, aimAngle };
}

export default function App() {
  const autoStart = getInitialAutoStart();
  const initialMode = getInitialModeFromUrl();
  const initialScenario = getInitialScenarioFromUrl();
  const initialEightSetup =
    initialScenario === 'eightball' ? buildEightBallScenario(initialMode, 'club') : null;

  const [screenState, setScreenState] = useState<AppScreenState>(autoStart ? 'playing' : 'title');
  const [selectedMode, setSelectedMode] = useState<GameMode>(
    initialEightSetup ? initialEightSetup.match.mode : initialMode
  );
  const [selectedDifficulty, setSelectedDifficulty] = useState<AIDifficulty>('club');
  const [clothTheme, setClothTheme] = useState<ClothThemeId>('ulric-navy');
  const [guideLevel, setGuideLevel] = useState<AimGuideLevel>('full');
  const [muted, setMuted] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const rulesOpenRef = useRef(false);
  rulesOpenRef.current = rulesOpen;

  // Discrete HUD snapshots (never updated at 60Hz)
  const [hudMatch, setHudMatch] = useState<MatchState>(() =>
    initialEightSetup ? initialEightSetup.match : createInitialMatchState(initialMode, 'club')
  );
  const [hudBalls, setHudBalls] = useState<Ball[]>(() =>
    initialEightSetup ? cloneBalls(initialEightSetup.balls) : createRack()
  );
  const [hudPower, setHudPower] = useState(initialEightSetup ? 0.62 : 0.84);
  const [hudSpin, setHudSpin] = useState<SpinInput>(
    initialEightSetup ? { x: 0, y: 0 } : { x: 0, y: 0.15 }
  );
  const [hudAimAngle, setHudAimAngle] = useState(initialEightSetup ? initialEightSetup.aimAngle : 0);
  const [hudTrajectory, setHudTrajectory] = useState<TrajectoryPreview | null>(null);
  const [undoCount, setUndoCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<PoolRenderer | null>(null);
  const transformRef = useRef<TableTransform>(computeTableTransform(1200, 700));

  // Authoritative high-frequency simulation state
  const simRef = useRef({
    screenState: (autoStart ? 'playing' : 'title') as AppScreenState,
    clothTheme: 'ulric-navy' as ClothThemeId,
    guideLevel: 'full' as AimGuideLevel,
    balls: initialEightSetup ? cloneBalls(initialEightSetup.balls) : createRack(),
    match: initialEightSetup
      ? initialEightSetup.match
      : createInitialMatchState(initialMode, 'club'),
    aimAngle: initialEightSetup ? initialEightSetup.aimAngle : 0,
    power: initialEightSetup ? 0.62 : 0.84,
    spin: (initialEightSetup ? { x: 0, y: 0 } : { x: 0, y: 0.15 }) as SpinInput,
    trajectory: null as TrajectoryPreview | null,
    trajectoryDirty: true,
    needsRender: true,
    lastTrajComputeAt: 0,
    shotRecord: createEmptyShotRecord() as ShotRecord,
    strikeAnim: {
      active: false,
      phase: 'pullback' as const,
      elapsed: 0,
      targetPullback: 0,
      aimAngle: 0,
      power: 0.6,
      spin: { x: 0, y: 0 },
    } as StrikeAnim,
    aiState: {
      active: false,
      elapsed: 0,
      startAngle: 0,
      targetAngle: 0,
      targetPower: 0.5,
      targetSpin: { x: 0, y: 0 },
      needsPlacement: false,
      placementTarget: null,
      placed: false,
      fired: false,
    } as AITurnState,
    draggingAim: false,
    dragStartPt: { x: 0, y: 0 } as Vec2,
    lastDragPt: { x: 0, y: 0 } as Vec2,
    lastDragTime: 0,
    dragTotalDist: 0,
    draggingBreakCue: false,
    aimKeyHoldTime: 0,
    ballInHandPos: { x: HEAD_STRING_X - 30, y: TABLE_CENTER_Y } as Vec2,
    ballInHandValid: true,
    ambientLightOffset: { x: 0, y: 0 } as Vec2,
    cameraTrauma: 0,
    keysHeld: new Set<string>(),
    lastHudSyncAt: 0,
    undoStack: [] as ShotSnapshot[],
  });

  // Keep body data-state in sync with Game State Machine
  useEffect(() => {
    document.body.dataset.state = screenState;
    simRef.current.screenState = screenState;
    simRef.current.needsRender = true;
  }, [screenState]);

  useEffect(() => {
    simRef.current.clothTheme = clothTheme;
    simRef.current.needsRender = true;
  }, [clothTheme]);

  useEffect(() => {
    simRef.current.guideLevel = guideLevel;
    simRef.current.trajectoryDirty = true;
    simRef.current.needsRender = true;
  }, [guideLevel]);

  const syncHudNow = useCallback(() => {
    const s = simRef.current;
    setHudMatch({ ...s.match, players: [{ ...s.match.players[0] }, { ...s.match.players[1] }] });
    setHudBalls(cloneBalls(s.balls));
    setHudAimAngle(s.aimAngle);
    setHudPower(s.power);
    setHudSpin({ ...s.spin });
    setHudTrajectory(s.trajectory);
    setUndoCount(s.undoStack.length);
  }, []);

  const recomputeTrajectoryIfNeeded = useCallback(() => {
    const s = simRef.current;
    if (!s.trajectoryDirty) return;
    s.trajectoryDirty = false;
    if (s.match.phase === 'aiming' || s.match.phase === 'ai_thinking') {
      s.trajectory = computeTrajectoryPreview(
        s.balls,
        s.match,
        s.aimAngle,
        s.power,
        s.spin,
        s.guideLevel,
        s.match.hintActiveForShot
      );
    } else {
      s.trajectory = null;
    }
  }, []);

  const resetRack = useCallback(
    (mode: GameMode, difficulty: AIDifficulty, enterPlaying: boolean) => {
      const s = simRef.current;
      s.balls = createRack();
      s.match = createInitialMatchState(mode, difficulty);
      s.aimAngle = 0; // Aim straight at apex 1-ball for crisp opening break
      s.power = 0.84; // Ready for a strong opening break
      s.spin = { x: 0, y: 0.15 };
      s.strikeAnim.active = false;
      s.aiState.active = false;
      s.shotRecord = createEmptyShotRecord();
      s.undoStack = [];
      s.keysHeld.clear();
      s.draggingAim = false;
      s.draggingBreakCue = false;
      s.trajectoryDirty = true;
      s.needsRender = true;
      recomputeTrajectoryIfNeeded();

      if (enterPlaying) {
        s.screenState = 'playing';
        document.body.dataset.state = 'playing';
        setScreenState('playing');
      }
      syncHudNow();
    },
    [recomputeTrajectoryIfNeeded, syncHudNow]
  );

  const startMatch = useCallback(() => {
    soundEngine.unlock();
    resetRack(selectedMode, selectedDifficulty, true);
  }, [resetRack, selectedDifficulty, selectedMode]);

  const triggerShoot = useCallback(
    (overrideAngle?: number, overridePower?: number, overrideSpin?: SpinInput) => {
      const s = simRef.current;
      if (s.screenState !== 'playing') return;
      if (s.strikeAnim.active) return;
      if (s.match.phase !== 'aiming' && s.match.phase !== 'ai_thinking') return;

      // Require a called pocket before human player fires when shooting on the 8-ball
      if (
        s.match.phase === 'aiming' &&
        !s.match.players[s.match.activePlayer].isAI &&
        isActivePlayerOnEightBall(s.balls, s.match) &&
        s.match.calledEightPocketId === null
      ) {
        s.match = {
          ...s.match,
          lastCallout: 'Tap a pocket on the table to call your 8-ball shot',
        };
        s.needsRender = true;
        syncHudNow();
        return;
      }

      soundEngine.unlock();

      // Save undo snapshot in Solo Practice mode
      if (s.match.mode === 'solo') {
        s.undoStack.push({
          balls: cloneBalls(s.balls),
          match: {
            ...s.match,
            players: [{ ...s.match.players[0] }, { ...s.match.players[1] }],
          },
        });
        if (s.undoStack.length > 20) s.undoStack.shift();
      }

      const shotAngle = overrideAngle ?? s.aimAngle;
      const shotPower = overridePower ?? s.power;
      const shotSpin = overrideSpin ?? s.spin;

      s.strikeAnim = {
        active: true,
        phase: 'pullback',
        elapsed: 0,
        targetPullback: 18 + shotPower * 90,
        aimAngle: shotAngle,
        power: shotPower,
        spin: { ...shotSpin },
      };
    },
    [syncHudNow]
  );

  const handleActivateHint = useCallback(() => {
    const s = simRef.current;
    if (s.screenState !== 'playing' || s.match.phase !== 'aiming' || s.strikeAnim.active) return;
    const activePlayer = s.match.players[s.match.activePlayer];
    if (activePlayer.isAI || s.match.hintActiveForShot || activePlayer.hintsRemaining <= 0) return;

    soundEngine.unlock();
    const updatedPlayers: [typeof s.match.players[0], typeof s.match.players[1]] = [
      { ...s.match.players[0] },
      { ...s.match.players[1] },
    ];
    updatedPlayers[s.match.activePlayer].hintsRemaining -= 1;

    s.match = {
      ...s.match,
      players: updatedPlayers,
      hintActiveForShot: true,
      lastCallout: `Full-path physics hint active (${updatedPlayers[s.match.activePlayer].hintsRemaining} left)`,
    };
    s.trajectoryDirty = true;
    s.needsRender = true;
    recomputeTrajectoryIfNeeded();
    syncHudNow();
  }, [recomputeTrajectoryIfNeeded, syncHudNow]);

  const handleUndo = useCallback(() => {
    const s = simRef.current;
    if (s.match.mode !== 'solo' || s.undoStack.length === 0) return;
    if (s.strikeAnim.active) return;
    const prev = s.undoStack.pop()!;
    s.balls = cloneBalls(prev.balls);
    s.match = {
      ...prev.match,
      phase: 'aiming',
      lastCallout: 'Shot undone',
    };
    s.trajectoryDirty = true;
    s.needsRender = true;
    recomputeTrajectoryIfNeeded();
    syncHudNow();
  }, [recomputeTrajectoryIfNeeded, syncHudNow]);

  const handleCycleGuide = useCallback(() => {
    setGuideLevel((prev) =>
      prev === 'full' ? 'classic' : prev === 'classic' ? 'minimal' : 'full'
    );
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  // Convert client pointer coordinates to table playing surface (0..1000, 0..500),
  // supporting both landscape (0deg) and portrait (-90deg) orientations
  const clientToTable = useCallback((clientX: number, clientY: number): Vec2 => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: TABLE_WIDTH * 0.5, y: TABLE_HEIGHT * 0.5 };
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return screenToTable({ x: localX, y: localY }, transformRef.current);
  }, []);

  // Pointer handlers on canvas
  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const s = simRef.current;
      if (s.screenState !== 'playing') return;
      soundEngine.unlock();

      const pt = clientToTable(e.clientX, e.clientY);

      if (s.match.phase === 'ball_in_hand' && !s.match.players[s.match.activePlayer].isAI) {
        const valid = isValidCuePlacement(s.balls, pt.x, pt.y, s.match.ballInHandBehindLine);
        const finalPos = valid
          ? pt
          : findNearestValidCuePos(s.balls, pt.x, pt.y, s.match.ballInHandBehindLine);
        const cue = s.balls.find((b) => b.id === 0);
        if (cue) {
          cue.pocketed = false;
          cue.pocketAnim = 0;
          cue.x = finalPos.x;
          cue.y = finalPos.y;
          cue.vx = 0;
          cue.vy = 0;
          cue.wx = 0;
          cue.wy = 0;
          cue.wz = 0;
        }
        s.match = {
          ...s.match,
          phase: 'aiming',
          lastCallout: `${s.match.players[s.match.activePlayer].name} ready to shoot`,
        };
        s.trajectoryDirty = true;
        s.needsRender = true;
        recomputeTrajectoryIfNeeded();
        syncHudNow();
        return;
      }

      if (s.match.phase === 'aiming' && !s.match.players[s.match.activePlayer].isAI && !s.strikeAnim.active) {
        // When legally on the 8-ball, tapping any of the 6 pockets calls (or updates) your 8-ball pocket!
        if (isActivePlayerOnEightBall(s.balls, s.match)) {
          let nearestPocket: (typeof POCKETS)[number] | null = null;
          let nearestDist = 56;
          for (const p of POCKETS) {
            const d = Math.hypot(pt.x - p.x, pt.y - p.y);
            if (d < nearestDist) {
              nearestDist = d;
              nearestPocket = p;
            }
          }
          if (nearestPocket) {
            const label = getPocketShortLabel(nearestPocket.id, transformRef.current.isPortrait);
            s.match = {
              ...s.match,
              calledEightPocketId: nearestPocket.id,
              lastCallout: `8-Ball called · ${label}`,
            };
            s.needsRender = true;
            syncHudNow();
            return;
          }
        }

        const cue = s.balls.find((b) => b.id === 0);
        // On break shot, grabbing near the cue ball drags it anywhere behind the kitchen line!
        if (
          s.match.isBreakShot &&
          cue &&
          !cue.pocketed &&
          Math.hypot(pt.x - cue.x, pt.y - cue.y) <= BALL_RADIUS * 2.9
        ) {
          e.currentTarget.setPointerCapture(e.pointerId);
          s.draggingBreakCue = true;
          const clamped = findNearestValidCuePos(s.balls, pt.x, pt.y, true);
          cue.x = clamped.x;
          cue.y = clamped.y;
          const apex = s.balls.find((b) => b.id === 1 && !b.pocketed);
          if (apex) {
            s.aimAngle = Math.atan2(apex.y - cue.y, apex.x - cue.x);
          }
          s.trajectoryDirty = true;
          s.needsRender = true;
          recomputeTrajectoryIfNeeded();
          syncHudNow();
          return;
        }

        e.currentTarget.setPointerCapture(e.pointerId);
        s.draggingAim = true;
        s.dragStartPt = pt;
        s.lastDragPt = pt;
        s.lastDragTime = performance.now();
        s.dragTotalDist = 0;
      }
    },
    [clientToTable, recomputeTrajectoryIfNeeded, syncHudNow]
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const s = simRef.current;
      const pt = clientToTable(e.clientX, e.clientY);

      // Title screen interactive studio lamp parallax
      if (s.screenState === 'title') {
        s.ambientLightOffset = {
          x: (pt.x / TABLE_WIDTH - 0.5) * 2,
          y: (pt.y / TABLE_HEIGHT - 0.5) * 2,
        };
        s.needsRender = true;
        return;
      }

      if (s.screenState !== 'playing') return;

      if (s.match.phase === 'ball_in_hand' && !s.match.players[s.match.activePlayer].isAI) {
        s.ballInHandPos = pt;
        s.ballInHandValid = isValidCuePlacement(
          s.balls,
          pt.x,
          pt.y,
          s.match.ballInHandBehindLine
        );
        s.needsRender = true;
        return;
      }

      if (s.draggingBreakCue && s.match.isBreakShot && s.match.phase === 'aiming') {
        const cue = s.balls.find((b) => b.id === 0);
        if (cue && !cue.pocketed) {
          const clamped = findNearestValidCuePos(s.balls, pt.x, pt.y, true);
          cue.x = clamped.x;
          cue.y = clamped.y;
          const apex = s.balls.find((b) => b.id === 1 && !b.pocketed);
          if (apex) {
            s.aimAngle = Math.atan2(apex.y - cue.y, apex.x - cue.x);
          }
          s.trajectoryDirty = true;
          s.needsRender = true;
        }
        return;
      }

      if (s.draggingAim && s.match.phase === 'aiming' && !s.strikeAnim.active) {
        const cue = s.balls.find((b) => b.id === 0);
        if (cue && !cue.pocketed) {
          const now = performance.now();
          const dtSec = (now - s.lastDragTime) / 1000;
          const stepDist = Math.hypot(pt.x - s.lastDragPt.x, pt.y - s.lastDragPt.y);
          s.dragTotalDist += stepDist;

          const delta = computeAdaptiveDragAimDelta({
            cuePos: cue,
            prevPt: s.lastDragPt,
            nextPt: pt,
            dtSec,
            isLockedOnBall: s.trajectory?.hitType === 'ball',
            isFineModifier: e.shiftKey,
          });
          s.lastDragPt = pt;
          s.lastDragTime = now;

          if (Math.abs(delta) > 1e-6) {
            s.aimAngle += delta;
            s.trajectoryDirty = true;
            s.needsRender = true;
          }
        }
      }
    },
    [clientToTable]
  );

  const handleCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const s = simRef.current;
      if (s.draggingBreakCue) {
        s.draggingBreakCue = false;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        s.trajectoryDirty = true;
        s.needsRender = true;
        recomputeTrajectoryIfNeeded();
        syncHudNow();
        return;
      }
      if (s.draggingAim) {
        s.draggingAim = false;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if capture already released
        }

        // Clean quick tap on a target spot/ball snaps aim straight toward that spot
        if (s.dragTotalDist < 9 && s.match.phase === 'aiming' && !s.strikeAnim.active) {
          const cue = s.balls.find((b) => b.id === 0);
          if (cue && !cue.pocketed) {
            const tapPt = clientToTable(e.clientX, e.clientY);
            if (Math.hypot(tapPt.x - cue.x, tapPt.y - cue.y) > BALL_RADIUS * 1.4) {
              s.aimAngle = Math.atan2(tapPt.y - cue.y, tapPt.x - cue.x);
              s.trajectoryDirty = true;
              s.needsRender = true;
            }
          }
        }

        recomputeTrajectoryIfNeeded();
        syncHudNow();
      }
    },
    [clientToTable, recomputeTrajectoryIfNeeded, syncHudNow]
  );

  const handleCanvasWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      const s = simRef.current;
      if (
        s.screenState !== 'playing' ||
        s.match.phase !== 'aiming' ||
        s.match.players[s.match.activePlayer].isAI ||
        s.strikeAnim.active
      ) {
        return;
      }
      const clampedY = Math.max(-24, Math.min(24, e.deltaY * 0.18));
      const delta = computeVernierWheelDelta(clampedY, e.shiftKey);
      if (Math.abs(delta) > 1e-6) {
        s.aimAngle += delta;
        s.trajectoryDirty = true;
        s.needsRender = true;
        recomputeTrajectoryIfNeeded();
        setHudAimAngle(s.aimAngle);
        setHudTrajectory(s.trajectory);
      }
    },
    [recomputeTrajectoryIfNeeded]
  );

  // Unified keyboard listener (Title handshake, fine aim, spin, power, shoot, pause, mute, guide)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = simRef.current;
      const activeTag = (document.activeElement?.tagName ?? '').toLowerCase();
      const isSliderFocused = activeTag === 'input';

      if (s.screenState === 'title') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startMatch();
        }
        return;
      }

      if (e.key === 'Escape' && rulesOpenRef.current) {
        e.preventDefault();
        setRulesOpen(false);
        return;
      }

      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        if (s.screenState === 'playing') {
          e.preventDefault();
          setScreenState('paused');
          return;
        }
        if (s.screenState === 'paused') {
          e.preventDefault();
          setScreenState('playing');
          return;
        }
      }

      if (s.screenState !== 'playing') return;

      if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        handleToggleMute();
        return;
      }
      if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        handleCycleGuide();
        return;
      }
      if (e.key.toLowerCase() === 'r' && s.match.mode === 'solo' && !s.strikeAnim.active) {
        e.preventDefault();
        resetRack('solo', s.match.difficulty, true);
        return;
      }

      const canAim = s.match.phase === 'aiming' && !s.match.players[s.match.activePlayer].isAI;
      if (!canAim) return;

      if (e.key === ' ' && !isSliderFocused) {
        e.preventDefault();
        triggerShoot();
        return;
      }

      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D'].includes(e.key)) {
        if (!isSliderFocused) {
          e.preventDefault();
          s.keysHeld.add(e.key);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      simRef.current.keysHeld.delete(e.key);
    };

    const onClearHeld = () => {
      simRef.current.keysHeld.clear();
      simRef.current.draggingAim = false;
      simRef.current.draggingBreakCue = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onClearHeld);
    document.addEventListener('visibilitychange', onClearHeld);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onClearHeld);
      document.removeEventListener('visibilitychange', onClearHeld);
    };
  }, [handleCycleGuide, handleToggleMute, resetRack, startMatch, triggerShoot]);

  // Mount Canvas & 60fps Simulation Loop ONCE (strictly decoupled from React state)
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const renderer = new PoolRenderer();
    rendererRef.current = renderer;

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(200, Math.floor(rect.height));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      simRef.current.needsRender = true;
    };

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(container);

    // Initial trajectory compute
    recomputeTrajectoryIfNeeded();
    syncHudNow();

    let rafId = 0;
    let lastTime = performance.now();
    const frameEvents: PhysicsEvent[] = [];

    const tick = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const s = simRef.current;

      if (s.screenState === 'playing') {
        // 1. Continuous held-key fine aim (progressive precision ramp), power, and spin adjustments
        const canAim = s.match.phase === 'aiming' && !s.match.players[s.match.activePlayer].isAI && !s.strikeAnim.active;
        const holdingAimKey = s.keysHeld.has('ArrowLeft') || s.keysHeld.has('ArrowRight');
        if (!holdingAimKey) {
          s.aimKeyHoldTime = 0;
        }
        if (canAim && s.keysHeld.size > 0) {
          const fine = s.keysHeld.has('Shift') ? 0.14 : 1.0;
          let changed = false;
          if (holdingAimKey) {
            s.aimKeyHoldTime += dt;
            // Start ultra-fine for short taps (~0.08 deg), then ramp smoothly for wide swings
            const ramp = Math.min(1, s.aimKeyHoldTime / 0.45);
            const angRate = (0.09 + 0.56 * ramp * ramp) * fine;
            if (s.keysHeld.has('ArrowLeft')) {
              s.aimAngle -= angRate * dt;
              changed = true;
            }
            if (s.keysHeld.has('ArrowRight')) {
              s.aimAngle += angRate * dt;
              changed = true;
            }
          }
          if (s.keysHeld.has('ArrowUp')) {
            s.power = Math.min(1, s.power + 0.55 * dt);
            changed = true;
          }
          if (s.keysHeld.has('ArrowDown')) {
            s.power = Math.max(0.1, s.power - 0.55 * dt);
            changed = true;
          }
          if (s.keysHeld.has('w') || s.keysHeld.has('W')) {
            s.spin = { ...s.spin, y: Math.min(0.84, s.spin.y + 0.9 * dt) };
            changed = true;
          }
          if (s.keysHeld.has('s') || s.keysHeld.has('S')) {
            s.spin = { ...s.spin, y: Math.max(-0.84, s.spin.y - 0.9 * dt) };
            changed = true;
          }
          if (s.keysHeld.has('a') || s.keysHeld.has('A')) {
            s.spin = { ...s.spin, x: Math.max(-0.84, s.spin.x - 0.9 * dt) };
            changed = true;
          }
          if (s.keysHeld.has('d') || s.keysHeld.has('D')) {
            s.spin = { ...s.spin, x: Math.min(0.84, s.spin.x + 0.9 * dt) };
            changed = true;
          }
          if (changed) s.trajectoryDirty = true;
        }

        // 2. AI turn orchestration
        if (s.match.phase === 'ai_thinking' && !s.strikeAnim.active) {
          const ai = s.aiState;
          if (!ai.active) {
            const cue = s.balls.find((b) => b.id === 0);
            const needsPlacement =
              (cue?.pocketed ?? false) ||
              (s.match.lastCallout?.includes('ball in hand') ?? false);
            const placementTarget = needsPlacement ? planAICuePlacement(s.balls, s.match) : null;

            // Preview balls with placement applied so AI plans from its chosen spot
            const planningBalls = cloneBalls(s.balls);
            if (placementTarget) {
              const pCue = planningBalls.find((b) => b.id === 0);
              if (pCue) {
                pCue.pocketed = false;
                pCue.x = placementTarget.x;
                pCue.y = placementTarget.y;
              }
            }

            const plan = planAIShot(planningBalls, s.match);
            if (isActivePlayerOnEightBall(planningBalls, s.match) && plan.targetPocketId) {
              const label = getPocketShortLabel(plan.targetPocketId, transformRef.current.isPortrait);
              s.match = {
                ...s.match,
                calledEightPocketId: plan.targetPocketId,
                lastCallout: `${s.match.players[s.match.activePlayer].name} calls ${label}`,
              };
              syncHudNow();
            }
            ai.active = true;
            ai.elapsed = 0;
            ai.startAngle = s.aimAngle;
            ai.targetAngle = plan.aimAngle;
            ai.targetPower = plan.power;
            ai.targetSpin = plan.spin;
            ai.needsPlacement = needsPlacement;
            ai.placementTarget = placementTarget;
            ai.placed = !needsPlacement;
            ai.fired = false;
          }

          ai.elapsed += dt;

          if (ai.needsPlacement && !ai.placed && ai.elapsed >= 0.35 && ai.placementTarget) {
            const cue = s.balls.find((b) => b.id === 0);
            if (cue) {
              cue.pocketed = false;
              cue.pocketAnim = 0;
              cue.x = ai.placementTarget.x;
              cue.y = ai.placementTarget.y;
              cue.vx = 0;
              cue.vy = 0;
            }
            ai.placed = true;
            s.trajectoryDirty = true;
          }

          const aimStart = ai.needsPlacement ? 0.4 : 0.08;
          const aimDur = 0.72;
          if (ai.placed && !ai.fired) {
            const t = Math.max(0, Math.min(1, (ai.elapsed - aimStart) / aimDur));
            // Smooth cubic ease-out rotation toward target
            const eased = 1 - Math.pow(1 - t, 3);
            const diff = shortestAngleDiff(ai.startAngle, ai.targetAngle);
            s.aimAngle = ai.startAngle + diff * eased;
            s.power = ai.targetPower;
            s.spin = ai.targetSpin;
            s.trajectoryDirty = true;

            if (ai.elapsed >= aimStart + aimDur + 0.18) {
              ai.fired = true;
              ai.active = false;
              triggerShoot(ai.targetAngle, ai.targetPower, ai.targetSpin);
            }
          }
        }

        // 3. Cue Strike pullback -> forward snap animation -> physics launch
        if (s.strikeAnim.active) {
          const st = s.strikeAnim;
          st.elapsed += dt;
          if (st.phase === 'pullback') {
            if (st.elapsed >= 0.14) {
              st.phase = 'forward';
              st.elapsed = 0;
            }
          } else {
            if (st.elapsed >= 0.065) {
              st.active = false;
              s.shotRecord = createEmptyShotRecord();
              strikeCueBall(s.balls, st.aimAngle, st.power, st.spin);
              s.match = { ...s.match, phase: 'shooting' };
              s.trajectory = null;
              s.trajectoryDirty = false;

              const cue = s.balls.find((b) => b.id === 0);
              soundEngine.playCueStrike(st.power);
              if (cue) {
                renderer.spawnParticlesFromEvents([
                  {
                    type: 'cue_strike',
                    x: cue.x,
                    y: cue.y,
                    intensity: st.power,
                    ballA: 0,
                  },
                ]);
              }
              if (st.power > 0.76) {
                s.cameraTrauma = Math.min(1, (st.power - 0.65) * 1.4);
              }
              syncHudNow();
            }
          }
        }

        // 4. Step realistic physics while balls are in motion
        if (s.match.phase === 'shooting') {
          frameEvents.length = 0;
          stepPhysics(s.balls, dt, s.shotRecord, frameEvents);
          if (frameEvents.length > 0) {
            soundEngine.playPhysicsEvents(frameEvents);
            renderer.spawnParticlesFromEvents(frameEvents);
            // Subtle impact trauma on massive break collision
            for (const ev of frameEvents) {
              if (ev.type === 'ball_ball' && ev.intensity > 0.72) {
                s.cameraTrauma = Math.min(0.85, s.cameraTrauma + ev.intensity * 0.25);
              }
            }
          }

          if (!areBallsMoving(s.balls)) {
            const { nextMatch, respotCueBall } = evaluateShot(
              s.match,
              s.balls,
              s.shotRecord
            );
            s.match = nextMatch;

            if (respotCueBall) {
              const cue = s.balls.find((b) => b.id === 0);
              if (cue) {
                if (nextMatch.phase === 'ball_in_hand') {
                  cue.pocketed = true;
                  cue.pocketAnim = 1;
                } else {
                  const pos = findNearestValidCuePos(
                    s.balls,
                    HEAD_STRING_X - 30,
                    TABLE_CENTER_Y,
                    nextMatch.ballInHandBehindLine
                  );
                  cue.pocketed = false;
                  cue.pocketAnim = 0;
                  cue.x = pos.x;
                  cue.y = pos.y;
                }
              }
            }

            // Reset spin slightly back toward center for clean next shot
            s.spin = { x: 0, y: 0 };
            s.power = Math.min(0.65, Math.max(0.42, s.power));
            s.trajectoryDirty = true;
            s.needsRender = true;

            if (nextMatch.phase === 'game_over') {
              soundEngine.playChime(
                nextMatch.mode === 'ai' && nextMatch.winner === 1 ? 'foul' : 'win'
              );
              s.screenState = 'gameover';
              document.body.dataset.state = 'gameover';
              setScreenState('gameover');
            } else if (nextMatch.lastCallout?.startsWith('Foul')) {
              soundEngine.playChime('foul');
            }

            recomputeTrajectoryIfNeeded();
            syncHudNow();
          }
        }
      }

      // Update particles & camera trauma
      const particlesActive = renderer.stepParticles(dt);
      if (s.cameraTrauma > 0) {
        s.cameraTrauma = Math.max(0, s.cameraTrauma - dt * 3.8);
        s.needsRender = true;
      }

      // Mark dirty whenever active motion or animation is happening
      if (
        particlesActive ||
        s.match.phase === 'shooting' ||
        s.strikeAnim.active ||
        s.aiState.active ||
        s.keysHeld.size > 0
      ) {
        s.needsRender = true;
      }

      // Compute trajectory preview (throttled to ~30Hz during continuous drags/key holds)
      if (s.trajectoryDirty) {
        const isContinuous = s.draggingAim || s.keysHeld.size > 0 || s.aiState.active;
        if (!isContinuous || now - s.lastTrajComputeAt > 32) {
          s.lastTrajComputeAt = now;
          recomputeTrajectoryIfNeeded();
          s.needsRender = true;
        }
      }

      // Throttle HUD numeric sync during continuous drag/key aiming (~15Hz)
      if (
        (s.draggingAim || s.keysHeld.size > 0 || s.aiState.active) &&
        now - s.lastHudSyncAt > 65
      ) {
        s.lastHudSyncAt = now;
        setHudAimAngle(s.aimAngle);
        setHudPower(s.power);
        setHudSpin({ ...s.spin });
        setHudTrajectory(s.trajectory);
      }

      // Render frame only when visual state changed (0% idle CPU overhead!)
      if (s.needsRender) {
        s.needsRender = false;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const cssW = canvas.width / dpr;
          const cssH = canvas.height / dpr;

          ctx.save();
          ctx.scale(dpr, dpr);

          let cuePullback = 0;
          let cueStrikeOffset = 0;
          if (s.strikeAnim.active) {
            if (s.strikeAnim.phase === 'pullback') {
              const t = Math.min(1, s.strikeAnim.elapsed / 0.14);
              cuePullback = s.strikeAnim.targetPullback * (1 - Math.pow(1 - t, 2));
            } else {
              const t = Math.min(1, s.strikeAnim.elapsed / 0.065);
              cuePullback = s.strikeAnim.targetPullback * (1 - t);
              cueStrikeOffset = t * 8;
            }
          } else if (s.match.phase === 'aiming' || s.match.phase === 'ai_thinking') {
            // Subtle visual cue pullback reflecting currently dialed power
            cuePullback = s.power * 34;
          }

          const shakeMag = s.cameraTrauma * s.cameraTrauma * 5.5;
          const shakeX = shakeMag > 0.05 ? (Math.random() * 2 - 1) * shakeMag : 0;
          const shakeY = shakeMag > 0.05 ? (Math.random() * 2 - 1) * shakeMag : 0;

          const transform = renderer.render(ctx, cssW, cssH, {
            balls: s.balls,
            clothTheme: s.clothTheme,
            aimAngle: s.aimAngle,
            power: s.power,
            spin: s.spin,
            showCue:
              s.screenState === 'playing' &&
              (s.match.phase === 'aiming' || s.match.phase === 'ai_thinking' || s.strikeAnim.active),
            showTrajectory:
              s.screenState === 'playing' &&
              !s.strikeAnim.active &&
              (s.match.phase === 'aiming' || s.match.phase === 'ai_thinking'),
            trajectory: s.trajectory,
            cuePullback,
            cueStrikeOffset,
            ballInHand:
              s.screenState === 'playing' &&
              s.match.phase === 'ball_in_hand' &&
              !s.match.players[s.match.activePlayer].isAI,
            ballInHandBehindLine: s.match.ballInHandBehindLine,
            ballInHandPos: s.ballInHandPos,
            ballInHandValid: s.ballInHandValid,
            canRepositionBreakCue:
              s.screenState === 'playing' &&
              s.match.isBreakShot &&
              s.match.phase === 'aiming' &&
              !s.match.players[s.match.activePlayer].isAI &&
              !s.strikeAnim.active,
            isDraggingBreakCue: s.draggingBreakCue,
            needsEightPocketCall:
              s.screenState === 'playing' &&
              s.match.phase === 'aiming' &&
              !s.match.players[s.match.activePlayer].isAI &&
              isActivePlayerOnEightBall(s.balls, s.match) &&
              s.match.calledEightPocketId === null,
            calledEightPocketId: s.screenState === 'playing' ? s.match.calledEightPocketId : null,
            ambientLightOffset: s.screenState === 'title' ? s.ambientLightOffset : undefined,
            shakeX,
            shakeY,
          });
          transformRef.current = transform;

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [recomputeTrajectoryIfNeeded, syncHudNow, triggerShoot]);

  const hudNeedsEightPocketCall =
    hudMatch.phase === 'aiming' &&
    !hudMatch.players[hudMatch.activePlayer].isAI &&
    isActivePlayerOnEightBall(hudBalls, hudMatch) &&
    hudMatch.calledEightPocketId === null;

  // Compact contextual table banner (only shown when action required: call 8-ball pocket, scratch/ball-in-hand, or active full-path hint)
  let tableBannerText: string | null = null;
  let tableBannerTone: 'copper' | 'alert' | 'sky' = 'copper';
  if (screenState === 'playing') {
    if (hudMatch.phase === 'ball_in_hand' && !hudMatch.players[hudMatch.activePlayer].isAI) {
      const isScratch = hudMatch.lastCallout?.toLowerCase().includes('scratch');
      tableBannerTone = 'alert';
      tableBannerText = hudMatch.ballInHandBehindLine
        ? 'Scratch on break · Tap behind kitchen to place cue'
        : isScratch
          ? 'Scratch · Tap felt to place cue ball'
          : `${hudMatch.lastCallout ?? 'Foul'} · Tap felt to place cue`;
    } else if (hudNeedsEightPocketCall) {
      tableBannerTone = 'copper';
      tableBannerText = 'On 8-Ball · Tap any glowing pocket to call your shot';
    } else if (hudMatch.hintActiveForShot && hudMatch.phase === 'aiming') {
      tableBannerTone = 'sky';
      tableBannerText = 'Full-Path Hint Active · Adjust aim, power & spin freely';
    }
  }

  return (
    <div className="w-screen h-[100dvh] flex flex-col bg-[#0b1524] overflow-hidden select-none">
      {/* Top Perimeter HUD (visible only during active play / pause / gameover) */}
      {screenState !== 'title' && (
        <TopHud
          match={hudMatch}
          balls={hudBalls}
          guideLevel={guideLevel}
          muted={muted}
          canUndo={undoCount > 0}
          needsEightPocketCall={hudNeedsEightPocketCall}
          onActivateHint={handleActivateHint}
          onCycleGuide={handleCycleGuide}
          onToggleMute={handleToggleMute}
          onOpenRules={() => setRulesOpen(true)}
          onUndo={handleUndo}
          onRerack={() => resetRack('solo', selectedDifficulty, true)}
          onPause={() => setScreenState((st) => (st === 'paused' ? 'playing' : 'paused'))}
        />
      )}

      {/* Central Full-Bleed Billiard Table Canvas Stage */}
      <main
        ref={containerRef}
        className="relative flex-1 w-full min-h-0 flex items-center justify-center overflow-hidden"
        style={{
          background:
            'radial-gradient(ellipse at 50% 48%, #132540 0%, #0b1524 68%, #070e19 100%)',
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid="pool-canvas"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          onWheel={handleCanvasWheel}
          className="block touch-none cursor-crosshair"
        />

        {/* Contextual action banner (only visible on 8-ball pocket call, scratch/ball-in-hand, or active hint) */}
        {tableBannerText && (
          <div
            data-testid="table-action-banner"
            className={`pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-10 px-3.5 py-1.5 rounded-xl border text-[11px] sm:text-xs font-medium shadow-lg whitespace-nowrap max-w-[92vw] truncate ${
              tableBannerTone === 'alert'
                ? 'bg-[#2a1419]/95 border-red-400/55 text-[#fde8e8]'
                : tableBannerTone === 'sky'
                  ? 'bg-[#0e2238]/95 border-sky-300/50 text-[#e0f2fe]'
                  : 'bg-[#1a1a1f]/95 border-[#dd7f56]/70 text-[#faf9f5]'
            }`}
          >
            {tableBannerText}
          </div>
        )}

        {/* Sleek Vernier Precision Aim Wheel for surgical target-contact aiming */}
        <FineAimWheel
          aimAngle={hudAimAngle}
          visible={
            screenState === 'playing' &&
            hudMatch.phase === 'aiming' &&
            !hudMatch.players[hudMatch.activePlayer].isAI
          }
          onAimDelta={(delta) => {
            simRef.current.aimAngle += delta;
            simRef.current.trajectoryDirty = true;
            simRef.current.needsRender = true;
            recomputeTrajectoryIfNeeded();
            setHudAimAngle(simRef.current.aimAngle);
            setHudTrajectory(simRef.current.trajectory);
          }}
        />
      </main>

      {/* Bottom Perimeter Control Dock (visible only when playing) */}
      {screenState !== 'title' && (
        <BottomControlDock
          match={hudMatch}
          power={hudPower}
          aimAngle={hudAimAngle}
          spin={hudSpin}
          needsEightPocketCall={hudNeedsEightPocketCall}
          trajectory={hudTrajectory}
          onPowerChange={(p) => {
            simRef.current.power = p;
            simRef.current.trajectoryDirty = true;
            simRef.current.needsRender = true;
            recomputeTrajectoryIfNeeded();
            setHudPower(p);
            setHudTrajectory(simRef.current.trajectory);
          }}
          onSpinChange={(sp) => {
            simRef.current.spin = sp;
            simRef.current.trajectoryDirty = true;
            simRef.current.needsRender = true;
            recomputeTrajectoryIfNeeded();
            setHudSpin(sp);
            setHudTrajectory(simRef.current.trajectory);
          }}
          onAimNudge={(delta) => {
            simRef.current.aimAngle += delta;
            simRef.current.trajectoryDirty = true;
            simRef.current.needsRender = true;
            recomputeTrajectoryIfNeeded();
            setHudAimAngle(simRef.current.aimAngle);
            setHudTrajectory(simRef.current.trajectory);
          }}
          onShoot={() => triggerShoot()}
        />
      )}

      {/* Title Screen Overlay over Live Table Centerpiece */}
      {screenState === 'title' && (
        <TitleOverlay
          mode={selectedMode}
          difficulty={selectedDifficulty}
          onModeChange={setSelectedMode}
          onDifficultyChange={setSelectedDifficulty}
          onStart={startMatch}
        />
      )}

      {/* Pause Modal */}
      {screenState === 'paused' && (
        <PauseModal
          clothTheme={clothTheme}
          guideLevel={guideLevel}
          onClothChange={setClothTheme}
          onGuideChange={setGuideLevel}
          onOpenRules={() => {
            setScreenState('playing');
            setRulesOpen(true);
          }}
          onResume={() => setScreenState('playing')}
          onRestart={() => resetRack(selectedMode, selectedDifficulty, true)}
          onReturnToTitle={() => setScreenState('title')}
        />
      )}

      {/* Victory / Game Over Modal */}
      {screenState === 'gameover' && (
        <GameOverModal
          match={hudMatch}
          onPlayAgain={() => resetRack(selectedMode, selectedDifficulty, true)}
          onReturnToTitle={() => setScreenState('title')}
        />
      )}

      {/* Compact Rules & Regulations Drawer */}
      {rulesOpen && <RulesDrawer onClose={() => setRulesOpen(false)} />}
    </div>
  );
}
