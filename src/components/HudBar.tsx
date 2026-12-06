import { Compass, Pause, RotateCcw, Undo2, Volume2, VolumeX } from 'lucide-react';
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
  trajectory: TrajectoryPreview | null;
  onPowerChange: (power: number) => void;
  onSpinChange: (spin: SpinInput) => void;
  onAimNudge: (deltaRad: number) => void;
  onShoot: () => void;
  onCycleGuide: () => void;
  onToggleMute: () => void;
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

export function TopHud({
  match,
  balls,
  guideLevel,
  muted,
  canUndo,
  onCycleGuide,
  onToggleMute,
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
  | 'onCycleGuide'
  | 'onToggleMute'
  | 'onUndo'
  | 'onRerack'
  | 'onPause'
>) {
  const p1 = match.players[0];
  const p2 = match.players[1];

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
    <div className="w-full h-14 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 bg-[#101927]/95 border-b border-[#faf9f5]/10 shrink-0 pointer-events-auto">
      {/* Left: Brand + Player 1 */}
      <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
        <UlricLogo size="sm" />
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
            className={`items-center gap-3 px-2.5 py-1 rounded-md transition-colors ${
              match.activePlayer === 0
                ? 'flex bg-[#1c2b40] border border-[#c96a42]/70'
                : 'hidden sm:flex border border-transparent opacity-75'
            }`}
          >
            <div className="flex flex-col leading-tight">
              <span className="text-xs font-semibold text-[#faf9f5] whitespace-nowrap">
                {p1.name}
                {match.activePlayer === 0 ? ' · Turn' : ''}
              </span>
              <span className="text-[11px] text-[#939085] whitespace-nowrap">
                {p1.group === 'solid' ? 'Solids 1–7' : p1.group === 'stripe' ? 'Stripes 9–15' : 'Unassigned'}
              </span>
            </div>
            <div className="hidden lg:flex">{renderGroupBalls(p1.group)}</div>
          </div>
        )}
      </div>

      {/* Center: Live callout / turn prompt */}
      <div className="hidden md:flex flex-col items-center text-center min-w-0 px-2">
        <span
          className="text-xs font-medium text-[#faf9f5] truncate max-w-[340px]"
          data-testid="status-callout"
        >
          {match.phase === 'ball_in_hand'
            ? match.ballInHandBehindLine
              ? 'Ball in hand · Place behind head line'
              : 'Ball in hand · Click table to place cue ball'
            : match.phase === 'ai_thinking'
              ? `${p2.name} lining up shot…`
              : match.lastCallout ?? 'Ready to shoot'}
        </span>
      </div>

      {/* Right: Player 2 (if competitive) + compact utility icon buttons */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {match.mode !== 'solo' && (
          <div
            className={`items-center gap-3 px-2.5 py-1 rounded-md transition-colors ${
              match.activePlayer === 1
                ? 'flex bg-[#1c2b40] border border-[#c96a42]/70'
                : 'hidden sm:flex border border-transparent opacity-75'
            }`}
          >
            <div className="hidden lg:flex">{renderGroupBalls(p2.group)}</div>
            <div className="flex flex-col items-end leading-tight">
              <span className="text-xs font-semibold text-[#faf9f5] whitespace-nowrap">
                {match.activePlayer === 1 ? 'Turn · ' : ''}
                {p2.name}
              </span>
              <span className="text-[11px] text-[#939085] whitespace-nowrap">
                {p2.group === 'solid' ? 'Solids 1–7' : p2.group === 'stripe' ? 'Stripes 9–15' : 'Unassigned'}
              </span>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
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
                className="w-9 h-9 rounded-md border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] disabled:opacity-35 text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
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
                className="w-9 h-9 rounded-md border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleGuide();
            }}
            aria-label={`Trajectory guide: ${guideLevel}`}
            title={`Trajectory guide: ${guideLevel} (G)`}
            className="h-9 px-2.5 rounded-md border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5 text-[#dd7f56]" />
            <span className="hidden sm:inline capitalize">{guideLevel}</span>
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
            className="w-9 h-9 rounded-md border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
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
            className="w-9 h-9 rounded-md border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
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
  | 'trajectory'
  | 'onPowerChange'
  | 'onSpinChange'
  | 'onAimNudge'
  | 'onShoot'
>) {
  const canControl = match.phase === 'aiming' && !match.players[match.activePlayer].isAI;
  const deg = (((aimAngle * 180) / Math.PI) % 360 + 360) % 360;

  let shotSummary = 'Open aim';
  if (trajectory) {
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
    <div className="w-full h-[70px] px-4 sm:px-6 flex items-center justify-between gap-4 bg-[#101927]/95 border-t border-[#faf9f5]/10 shrink-0 pointer-events-auto">
      {/* Left: Interactive Cue Ball Spin / English Control */}
      <SpinControl spin={spin} disabled={!canControl} onChange={onSpinChange} />

      {/* Center: Power Slider & Primary Strike CTA */}
      <div className="flex items-center gap-3 sm:gap-4 flex-1 max-w-lg justify-center">
        <div className="flex flex-col gap-1 flex-1 max-w-[260px]">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="shot-power-slider" className="text-[#c9c4b8] font-medium">
              Cue Power
            </label>
            <span className="font-mono-tabular text-[#faf9f5] font-medium">
              {Math.round(power * 100)}%
            </span>
          </div>
          <input
            id="shot-power-slider"
            type="range"
            min={10}
            max={100}
            step={1}
            disabled={!canControl}
            value={Math.round(power * 100)}
            onChange={(e) => onPowerChange(Number(e.target.value) / 100)}
            className="w-full h-2 rounded-full accent-[#c96a42] bg-[#1e2d44] cursor-pointer disabled:opacity-40"
          />
        </div>

        <button
          type="button"
          disabled={!canControl}
          onClick={(e) => {
            e.currentTarget.blur();
            onShoot();
          }}
          className="px-5 py-2.5 rounded-lg bg-[#c96a42] hover:bg-[#dd7f56] disabled:bg-[#2a3342] disabled:text-[#7f8794] text-[#faf9f5] text-xs sm:text-sm font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          Shoot
        </button>
      </div>

      {/* Right: Fine-Tune Aim + Shot Telemetry Readout */}
      <div className="hidden sm:flex items-center gap-3 shrink-0">
        <div className="flex flex-col items-end leading-tight min-w-[116px]">
          <span
            className={`text-xs font-medium whitespace-nowrap ${
              trajectory && !trajectory.isLegalTarget ? 'text-red-400' : 'text-[#faf9f5]'
            }`}
          >
            {shotSummary}
          </span>
          <span className="font-mono-tabular text-[11px] text-[#939085]">
            Angle {deg.toFixed(1)}°
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canControl}
            onClick={(e) => {
              e.currentTarget.blur();
              onAimNudge(-0.008);
            }}
            aria-label="Fine aim counter-clockwise"
            title="Fine aim left (Left Arrow)"
            className="w-8 h-9 rounded-md border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] disabled:opacity-35 text-[#faf9f5] font-mono-tabular text-xs flex items-center justify-center cursor-pointer"
          >
            −
          </button>
          <button
            type="button"
            disabled={!canControl}
            onClick={(e) => {
              e.currentTarget.blur();
              onAimNudge(0.008);
            }}
            aria-label="Fine aim clockwise"
            title="Fine aim right (Right Arrow)"
            className="w-8 h-9 rounded-md border border-[#faf9f5]/12 bg-[#162132] hover:bg-[#1e2d44] disabled:opacity-35 text-[#faf9f5] font-mono-tabular text-xs flex items-center justify-center cursor-pointer"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}
