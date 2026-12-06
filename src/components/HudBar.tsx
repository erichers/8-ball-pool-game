import React, { useRef } from 'react';
import { BookOpen, Compass, Pause, RotateCcw, Sparkles, Undo2, Volume2, VolumeX } from 'lucide-react';
import { BALL_VISUALS } from '../game/constants';
import { getRemainingBallIds } from '../game/rules';
import type { AimGuideLevel, Ball, MatchState, SpinInput, TrajectoryPreview } from '../game/types';
import { SpinControl } from './SpinControl';
import { UlricLogo } from './UlricLogo';

interface HudBarProps {
  match: MatchState;
  balls: Ball[];
  power: number;
  aimAngle: number;
  spin: SpinInput;
  guideLevel: AimGuideLevel;
  muted: boolean;
  canUndo: boolean;
  needsEightPocketCall: boolean;
  trajectory: TrajectoryPreview | null;
  onPowerChange: (power: number) => void;
  onSpinChange: (spin: SpinInput) => void;
  onAimNudge: (deltaRad: number) => void;
  onShoot: () => void;
  onActivateHint: () => void;
  onCycleGuide: () => void;
  onToggleMute: () => void;
  onOpenRules: () => void;
  onUndo: () => void;
  onRerack: () => void;
  onPause: () => void;
}

function BallTray({ ids }: { ids: number[] }) {
  return (
    <div className="flex items-center gap-1" aria-label={`${ids.length} balls remaining`}>
      {ids.map((id) => {
        const spec = BALL_VISUALS[id];
        return (
          <span
            key={id}
            title={`Ball ${id}`}
            className="w-4 h-4 rounded-full inline-flex items-center justify-center text-[9px] font-bold border border-black/40 shrink-0"
            style={{
              background: spec.isStripe
                ? `linear-gradient(180deg, #f5f1e6 0%, #f5f1e6 22%, ${spec.color} 22%, ${spec.color} 78%, #f5f1e6 78%, #f5f1e6 100%)`
                : spec.color,
              color: id === 1 || id === 9 ? '#141416' : '#faf9f5',
            }}
          >
            {id}
          </span>
        );
      })}
    </div>
  );
}

/** Tactile native-iOS thumb power track (easy horizontal drag + direct tap anywhere on bar) */
function TouchPowerTrack({
  power,
  disabled,
  onChange,
}: {
  power: number;
  disabled: boolean;
  onChange: (p: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const updateFromClientX = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const frac = (clientX - rect.left) / Math.max(1, rect.width);
    const clamped = Math.max(0.1, Math.min(1, frac));
    onChange(Number(clamped.toFixed(2)));
  };

  const pct = Math.round(power * 100);

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label="Cue Power"
      aria-valuemin={10}
      aria-valuemax={100}
      aria-valuenow={pct}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        draggingRef.current = true;
        updateFromClientX(e.clientX, e.currentTarget);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current || disabled) return;
        updateFromClientX(e.clientX, e.currentTarget);
      }}
      onPointerUp={(e) => {
        if (draggingRef.current) {
          draggingRef.current = false;
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          onChange(Math.min(1, power + 0.04));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          onChange(Math.max(0.1, power - 0.04));
        }
      }}
      className={`relative flex-1 max-w-[240px] h-11 rounded-xl bg-[#182334] border border-[#faf9f5]/12 overflow-hidden select-none touch-none flex items-center px-3 ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-ew-resize'
      }`}
    >
      {/* Filled power bar */}
      <div
        className="absolute inset-y-0 left-0 bg-[#c96a42]/40 border-r-2 border-[#dd7f56] pointer-events-none"
        style={{ width: `${pct}%` }}
      />
      <div className="relative z-10 w-full flex items-center justify-between text-xs pointer-events-none">
        <span className="text-[#c9c4b8] font-medium">Power</span>
        <span className="font-mono-tabular font-semibold text-[#faf9f5]">{pct}%</span>
      </div>
    </div>
  );
}

export function TopHud({
  match,
  balls,
  guideLevel,
  muted,
  canUndo,
  needsEightPocketCall,
  onActivateHint,
  onCycleGuide,
  onToggleMute,
  onOpenRules,
  onUndo,
  onRerack,
  onPause,
}: Pick<
  HudBarProps,
  | 'match'
  | 'balls'
  | 'guideLevel'
  | 'muted'
  | 'canUndo'
  | 'needsEightPocketCall'
  | 'onActivateHint'
  | 'onCycleGuide'
  | 'onToggleMute'
  | 'onOpenRules'
  | 'onUndo'
  | 'onRerack'
  | 'onPause'
>) {
  const p1 = match.players[0];
  const p2 = match.players[1];
  const activePlayerState = match.players[match.activePlayer];
  const hintsLeft = activePlayerState.hintsRemaining;
  const canUseHint =
    match.phase === 'aiming' &&
    !activePlayerState.isAI &&
    !match.hintActiveForShot &&
    hintsLeft > 0;

  const renderGroupBalls = (group: 'solid' | 'stripe' | null) => {
    if (!group) {
      return <span className="text-[11px] text-[#939085]">Open table</span>;
    }
    const remaining = getRemainingBallIds(balls, group);
    if (remaining.length === 0) {
      return (
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#dd7f56]">
          <BallTray ids={[8]} />
          <span>On 8-Ball</span>
        </span>
      );
    }
    return <BallTray ids={remaining} />;
  };

  const soloRemaining = balls.filter((b) => !b.pocketed && b.id !== 0).length;

  return (
    <div className="w-full pt-safe bg-[#0f1826]/95 border-b border-[#faf9f5]/10 shrink-0 pointer-events-auto">
      <div className="h-12 sm:h-14 px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Brand + Player 1 */}
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          {/* Compact Ulric baton mark on mobile, full wordmark on sm+ */}
          <div className="sm:hidden shrink-0 flex items-center" aria-label="Ulric">
            <svg viewBox="0 0 32 20" className="h-4 w-auto" aria-hidden="true">
              <g transform="translate(16 10) rotate(-21)">
                <rect x="-12" y="-3.5" width="24" height="7" rx="3.5" fill="#c96a42" />
              </g>
            </svg>
          </div>
          <div className="hidden sm:flex">
            <UlricLogo size="sm" />
          </div>
          <div className="h-5 w-px bg-[#faf9f5]/12 hidden sm:block" />

          {match.mode === 'solo' ? (
            <div className="flex items-center gap-2 sm:gap-3 text-xs min-w-0">
              <span className="font-semibold text-[#faf9f5] whitespace-nowrap">Solo</span>
              <span className="text-[#939085]" aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[#c9c4b8] whitespace-nowrap">
                {soloRemaining} left
              </span>
              <span className="text-[#939085] hidden md:inline" aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[#c9c4b8] hidden md:inline whitespace-nowrap">
                Shots {p1.shotsTaken}
              </span>
              <span className="text-[#939085] hidden md:inline" aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[#dd7f56] hidden md:inline whitespace-nowrap">
                Best run {p1.bestStreak}
              </span>
            </div>
          ) : (
            <div
              className={`items-center gap-3 px-2.5 py-1 rounded-lg transition-colors min-w-0 ${
                match.activePlayer === 0
                  ? 'flex bg-[#1b293d] border border-[#c96a42]/70'
                  : 'hidden sm:flex border border-transparent opacity-75'
              }`}
            >
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-xs font-semibold text-[#faf9f5] whitespace-nowrap truncate">
                  {p1.name}
                  {match.activePlayer === 0 ? ' · Turn' : ''}
                </span>
                <span className="text-[10px] sm:text-[11px] text-[#939085] whitespace-nowrap">
                  {match.isBreakShot
                    ? 'Drag cue in kitchen'
                    : p1.group === 'solid'
                      ? 'Solids 1–7'
                      : p1.group === 'stripe'
                        ? 'Stripes 9–15'
                        : 'Open table'}
                </span>
              </div>
              <div className="hidden lg:flex">{renderGroupBalls(p1.group)}</div>
            </div>
          )}
        </div>

        {/* Center: Live callout / turn prompt (desktop) */}
        <div className="hidden md:flex flex-col items-center text-center min-w-0 px-2">
          <span
            className="text-xs font-medium text-[#faf9f5] truncate max-w-[340px]"
            data-testid="status-callout"
          >
            {match.phase === 'ball_in_hand'
              ? match.ballInHandBehindLine
                ? 'Scratch on break · Place behind kitchen line'
                : 'Ball in hand · Tap table to place cue ball'
              : needsEightPocketCall
                ? 'On 8-Ball · Tap any pocket to call your shot'
                : match.calledEightPocketId
                  ? '8-Ball pocket called · Tap another pocket to change'
                  : match.isBreakShot
                    ? 'Break · Drag cue anywhere behind kitchen'
                    : match.phase === 'ai_thinking'
                      ? `${p2.name} lining up shot…`
                      : match.lastCallout ?? 'Ready to shoot'}
          </span>
        </div>

        {/* Right: Player 2 (if competitive) + 44px touch-friendly utility icon buttons */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {match.mode !== 'solo' && (
            <div
              className={`items-center gap-3 px-2.5 py-1 rounded-lg transition-colors ${
                match.activePlayer === 1
                  ? 'flex bg-[#1b293d] border border-[#c96a42]/70'
                  : 'hidden sm:flex border border-transparent opacity-75'
              }`}
            >
              <div className="hidden lg:flex">{renderGroupBalls(p2.group)}</div>
              <div className="flex flex-col items-end leading-tight">
                <span className="text-xs font-semibold text-[#faf9f5] whitespace-nowrap">
                  {match.activePlayer === 1 ? 'Turn · ' : ''}
                  {p2.name}
                </span>
                <span className="text-[10px] sm:text-[11px] text-[#939085] whitespace-nowrap">
                  {p2.group === 'solid' ? 'Solids 1–7' : p2.group === 'stripe' ? 'Stripes 9–15' : 'Open table'}
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1">
            {match.mode === 'solo' && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={!canUndo}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onUndo();
                  }}
                  aria-label="Undo last shot"
                  title="Undo last shot"
                  className="min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] disabled:opacity-35 text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Undo2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onRerack();
                  }}
                  aria-label="Re-rack table"
                  title="Re-rack table (R)"
                  className="min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              tabIndex={-1}
              disabled={!canUseHint && !match.hintActiveForShot}
              onClick={(e) => {
                e.currentTarget.blur();
                if (canUseHint) onActivateHint();
              }}
              aria-label={
                match.hintActiveForShot
                  ? 'Full-path physics hint active'
                  : `Full-path physics hint (${hintsLeft} remaining)`
              }
              title={
                match.hintActiveForShot
                  ? 'Full-path physics hint active for this shot'
                  : `Extend full cue & target path (${hintsLeft} left this game)`
              }
              className={`min-w-[44px] min-h-[40px] sm:h-9 px-2 sm:px-2.5 rounded-xl border flex items-center justify-center gap-1 text-xs font-medium transition-colors whitespace-nowrap ${
                match.hintActiveForShot
                  ? 'border-[#dd7f56] bg-[#c96a42]/28 text-[#faf9f5] cursor-default'
                  : canUseHint
                    ? 'border-[#c96a42]/55 bg-[#1a2638] hover:bg-[#23334b] text-[#faf9f5] cursor-pointer'
                    : 'border-[#faf9f5]/10 bg-[#141e2e] text-[#7f8794] opacity-45 cursor-not-allowed'
              }`}
            >
              <Sparkles className={`w-3.5 h-3.5 ${match.hintActiveForShot || canUseHint ? 'text-[#dd7f56]' : 'text-[#7f8794]'}`} />
              <span className="hidden md:inline">{match.hintActiveForShot ? 'Hint On' : 'Hint'}</span>
              <span className="font-mono-tabular text-[11px] font-semibold">
                {match.hintActiveForShot ? '✓' : hintsLeft}
              </span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenRules();
              }}
              aria-label="Rules and regulations"
              title="Rules & Regulations"
              className="min-w-[40px] min-h-[40px] sm:h-9 sm:px-2.5 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4 text-[#c9c4b8]" />
              <span className="hidden md:inline">Rules</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleGuide();
              }}
              aria-label={`Trajectory guide: ${guideLevel}`}
              title={`Trajectory guide: ${guideLevel} (G)`}
              className="hidden sm:flex h-9 px-2.5 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 text-[#dd7f56]" />
              <span className="capitalize">{guideLevel}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Unmute (M)' : 'Mute (M)'}
              className="min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#939085]" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              aria-label="Pause match"
              title="Pause (Esc / P)"
              className="min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BottomControlDock({
  match,
  power,
  aimAngle,
  spin,
  needsEightPocketCall,
  trajectory,
  onPowerChange,
  onSpinChange,
  onAimNudge,
  onShoot,
}: Pick<
  HudBarProps,
  | 'match'
  | 'power'
  | 'aimAngle'
  | 'spin'
  | 'needsEightPocketCall'
  | 'trajectory'
  | 'onPowerChange'
  | 'onSpinChange'
  | 'onAimNudge'
  | 'onShoot'
>) {
  const canControl = match.phase === 'aiming' && !match.players[match.activePlayer].isAI;
  const canShootNow = canControl && !needsEightPocketCall;
  const deg = (((aimAngle * 180) / Math.PI) % 360 + 360) % 360;

  let shotSummary = 'Open aim';
  if (needsEightPocketCall) {
    shotSummary = 'Tap pocket to call 8';
  } else if (trajectory) {
    if (trajectory.hitType === 'ball' && trajectory.targetBallId !== null) {
      if (!trajectory.isLegalTarget) {
        shotSummary = `Foul risk · Ball ${trajectory.targetBallId}`;
      } else if (trajectory.objectBankPoint) {
        shotSummary = `Bank · Ball ${trajectory.targetBallId}`;
      } else if (trajectory.objectWillPocket) {
        shotSummary = `On pocket · Ball ${trajectory.targetBallId}`;
      } else {
        shotSummary = `Target · Ball ${trajectory.targetBallId}`;
      }
    } else if (trajectory.hitType === 'rail') {
      shotSummary = 'Cushion bank';
    }
  }

  return (
    <div className="w-full pb-safe bg-[#0f1826]/95 border-t border-[#faf9f5]/10 shrink-0 pointer-events-auto">
      <div className="h-[68px] sm:h-[70px] px-3 sm:px-6 flex items-center justify-between gap-2.5 sm:gap-4">
        {/* Left: Interactive Cue Ball Spin / English Control */}
        <SpinControl spin={spin} disabled={!canControl} onChange={onSpinChange} />

        {/* Center: Tactile iOS Thumb Power Bar + Shoot CTA */}
        <div className="flex items-center gap-2.5 sm:gap-4 flex-1 max-w-md justify-end sm:justify-center">
          <TouchPowerTrack power={power} disabled={!canControl} onChange={onPowerChange} />

          <button
            type="button"
            disabled={!canShootNow}
            onClick={(e) => {
              e.currentTarget.blur();
              onShoot();
            }}
            className="h-11 px-4 sm:px-5 rounded-xl bg-[#c96a42] hover:bg-[#dd7f56] active:scale-95 disabled:bg-[#2a3342] disabled:text-[#9ea6b3] text-[#faf9f5] text-sm font-semibold tracking-wide transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            {needsEightPocketCall ? 'Call Pocket' : 'Shoot'}
          </button>
        </div>

        {/* Right: Desktop Fine-Tune Aim + Shot Telemetry Readout */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          <div className="flex flex-col items-end leading-tight min-w-[122px]">
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                trajectory && !trajectory.isLegalTarget ? 'text-red-400' : 'text-[#faf9f5]'
              }`}
            >
              {shotSummary}
            </span>
            <span className="font-mono-tabular text-[11px] text-[#939085]">
              Angle {deg.toFixed(2)}°
            </span>
          </div>

          <FineNudgeControls disabled={!canControl} onAimNudge={onAimNudge} />
        </div>
      </div>
    </div>
  );
}

function FineNudgeControls({
  disabled,
  onAimNudge,
}: {
  disabled: boolean;
  onAimNudge: (deltaRad: number) => void;
}) {
  const holdTimerRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);

  const stopHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  const startHold = (dir: -1 | 1, shiftKey: boolean) => {
    if (disabled) return;
    stopHold();
    const step = (shiftKey ? 0.00045 : 0.0012) * dir;
    onAimNudge(step);
    holdTimerRef.current = window.setTimeout(() => {
      holdIntervalRef.current = window.setInterval(() => {
        onAimNudge(step * 0.85);
      }, 36);
    }, 220);
  };

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        disabled={disabled}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          startHold(-1, e.shiftKey);
        }}
        onPointerUp={(e) => {
          stopHold();
          e.currentTarget.blur();
        }}
        onPointerCancel={stopHold}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onAimNudge(e.shiftKey ? -0.00045 : -0.0012);
          }
        }}
        aria-label="Fine aim counter-clockwise"
        title="Micro aim left (0.07° · hold for smooth sweep)"
        className="w-9 h-9 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] disabled:opacity-35 text-[#faf9f5] font-mono-tabular text-xs flex items-center justify-center cursor-pointer"
      >
        −
      </button>
      <button
        type="button"
        disabled={disabled}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          startHold(1, e.shiftKey);
        }}
        onPointerUp={(e) => {
          stopHold();
          e.currentTarget.blur();
        }}
        onPointerCancel={stopHold}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onAimNudge(e.shiftKey ? 0.00045 : 0.0012);
          }
        }}
        aria-label="Fine aim clockwise"
        title="Micro aim right (0.07° · hold for smooth sweep)"
        className="w-9 h-9 rounded-xl border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] disabled:opacity-35 text-[#faf9f5] font-mono-tabular text-xs flex items-center justify-center cursor-pointer"
      >
        +
      </button>
    </div>
  );
}
