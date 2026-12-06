import { CLOTH_THEMES } from '../game/constants';
import type { AimGuideLevel, ClothThemeId, MatchState } from '../game/types';

interface PauseModalProps {
  clothTheme: ClothThemeId;
  guideLevel: AimGuideLevel;
  onClothChange: (theme: ClothThemeId) => void;
  onGuideChange: (level: AimGuideLevel) => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
}

export function PauseModal({
  clothTheme,
  guideLevel,
  onClothChange,
  onGuideChange,
  onResume,
  onRestart,
  onReturnToTitle,
}: PauseModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 14, 24, 0.80)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[#141d2c] border border-[#faf9f5]/14 p-6 flex flex-col gap-5 shadow-2xl">
        <div>
          <h2 id="pause-modal-title" className="font-editorial text-2xl font-medium text-[#faf9f5]">
            Match Paused
          </h2>
          <p className="text-xs text-[#939085] mt-1">
            Adjust cloth surface or trajectory assistance without resetting your rack.
          </p>
        </div>

        {/* Cloth finish selector */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-[#c9c4b8]">Table cloth</span>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(CLOTH_THEMES) as ClothThemeId[]).map((id) => {
              const t = CLOTH_THEMES[id];
              const active = clothTheme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onClothChange(id)}
                  className={`px-3 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#c96a42] bg-[#1d2b40] text-[#faf9f5]'
                      : 'border-[#faf9f5]/10 bg-[#101825] text-[#c9c4b8] hover:text-[#faf9f5]'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                    style={{ backgroundColor: t.feltLight }}
                  />
                  <span>{t.label.split(' ')[1]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Trajectory guide depth */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-[#c9c4b8]">Trajectory guide</span>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'full', label: 'Full + Banks' },
                { id: 'classic', label: 'Classic' },
                { id: 'minimal', label: 'Minimal' },
              ] as Array<{ id: AimGuideLevel; label: string }>
            ).map((opt) => {
              const active = guideLevel === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onGuideChange(opt.id)}
                  className={`px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#c96a42] bg-[#1d2b40] text-[#faf9f5]'
                      : 'border-[#faf9f5]/10 bg-[#101825] text-[#c9c4b8] hover:text-[#faf9f5]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-2 border-t border-[#faf9f5]/10">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 rounded-lg bg-[#c96a42] hover:bg-[#dd7f56] text-[#faf9f5] text-sm font-semibold transition-colors cursor-pointer"
          >
            Resume Match
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRestart}
              className="py-2.5 rounded-lg border border-[#faf9f5]/14 bg-[#192436] hover:bg-[#223047] text-[#faf9f5] text-xs font-medium transition-colors cursor-pointer"
            >
              New Rack
            </button>
            <button
              type="button"
              onClick={onReturnToTitle}
              className="py-2.5 rounded-lg border border-[#faf9f5]/14 bg-[#192436] hover:bg-[#223047] text-[#c9c4b8] hover:text-[#faf9f5] text-xs font-medium transition-colors cursor-pointer"
            >
              Title Screen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface GameOverModalProps {
  match: MatchState;
  onPlayAgain: () => void;
  onReturnToTitle: () => void;
}

export function GameOverModal({
  match,
  onPlayAgain,
  onReturnToTitle,
}: GameOverModalProps) {
  const winnerPlayer = match.winner !== null ? match.players[match.winner] : match.players[0];
  const isPlayerVictory = match.mode === 'solo' || match.mode === 'local' || match.winner === 0;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 14, 24, 0.82)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[#141d2c] border border-[#faf9f5]/14 p-6 flex flex-col gap-5 shadow-2xl">
        <div>
          <span className="text-xs font-medium text-[#dd7f56]">
            {match.mode === 'solo' ? 'Rack Complete' : isPlayerVictory ? 'Match Victory' : 'Match Concluded'}
          </span>
          <h2 id="gameover-modal-title" className="font-editorial text-3xl font-medium text-[#faf9f5] mt-1">
            {match.mode === 'solo' ? 'Table Cleared' : `${winnerPlayer.name} Wins`}
          </h2>
          {match.winReason && (
            <p className="text-sm text-[#c9c4b8] mt-1.5">{match.winReason}</p>
          )}
        </div>

        {/* 3 clean tabular-nums mastery stat tiles */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-lg bg-[#101825] border border-[#faf9f5]/10">
            <div className="text-[11px] text-[#939085]">Shots</div>
            <div className="font-mono-tabular text-xl font-semibold text-[#faf9f5] mt-0.5">
              {winnerPlayer.shotsTaken}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#101825] border border-[#faf9f5]/10">
            <div className="text-[11px] text-[#939085]">Pocketed</div>
            <div className="font-mono-tabular text-xl font-semibold text-[#faf9f5] mt-0.5">
              {winnerPlayer.ballsPocketed}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#101825] border border-[#faf9f5]/10">
            <div className="text-[11px] text-[#939085]">Best Run</div>
            <div className="font-mono-tabular text-xl font-semibold text-[#dd7f56] mt-0.5">
              {winnerPlayer.bestStreak}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-2 border-t border-[#faf9f5]/10">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="w-full py-3 rounded-lg bg-[#c96a42] hover:bg-[#dd7f56] text-[#faf9f5] text-sm font-semibold transition-colors cursor-pointer"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onReturnToTitle}
            className="w-full py-2.5 rounded-lg border border-[#faf9f5]/14 bg-[#192436] hover:bg-[#223047] text-[#c9c4b8] hover:text-[#faf9f5] text-xs font-medium transition-colors cursor-pointer"
          >
            Change Mode
          </button>
        </div>
      </div>
    </div>
  );
}
