import { UlricLogo } from './UlricLogo';
import type { AIDifficulty, GameMode } from '../game/types';

interface TitleOverlayProps {
  mode: GameMode;
  difficulty: AIDifficulty;
  onModeChange: (mode: GameMode) => void;
  onDifficultyChange: (difficulty: AIDifficulty) => void;
  onStart: () => void;
}

const MODE_OPTIONS: Array<{ id: GameMode; label: string; detail: string }> = [
  { id: 'ai', label: 'vs Computer', detail: 'Play Ulric AI' },
  { id: 'local', label: 'Pass & Play', detail: '2P one device' },
  { id: 'solo', label: 'Solo Lab', detail: 'Free rack & undo' },
];

const DIFFICULTIES: Array<{ id: AIDifficulty; label: string }> = [
  { id: 'novice', label: 'Novice' },
  { id: 'club', label: 'Club' },
  { id: 'master', label: 'Master' },
];

export function TitleOverlay({
  mode,
  difficulty,
  onModeChange,
  onDifficultyChange,
  onStart,
}: TitleOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-10 pt-safe pb-safe pointer-events-none"
      style={{
        background:
          'linear-gradient(180deg, rgba(11, 21, 36, 0.45) 0%, rgba(11, 21, 36, 0.25) 36%, rgba(11, 21, 36, 0.90) 64%, rgba(11, 21, 36, 0.98) 100%)',
      }}
    >
      {/* Desktop horizontal editorial scrim overlay */}
      <div
        className="hidden sm:block fixed inset-0 -z-10 pointer-events-none"
        style={{
          background:
            'linear-gradient(100deg, rgba(11, 21, 36, 0.96) 0%, rgba(11, 21, 36, 0.92) 42%, rgba(11, 21, 36, 0.56) 58%, rgba(11, 21, 36, 0.16) 100%)',
        }}
      />

      {/* Top quiet brand provenance line */}
      <div className="flex items-center justify-between text-xs text-[#c9c4b8] pt-1 sm:pt-0">
        <span>Eugene, Oregon · Studio Billiards</span>
        <span className="hidden sm:inline">Regulation 8-Ball Physics</span>
      </div>

      {/* Mobile: anchored cleanly in bottom thumb zone below the visible top racked balls; Desktop: left-third editorial */}
      <div className="w-full sm:max-w-lg flex flex-col gap-5 sm:gap-7 pointer-events-auto mt-auto sm:my-auto pb-2 sm:pb-0">
        <UlricLogo
          size="lg"
          subtitle="True 3D spin dynamics, worsted cloth friction, English rail deflection, and live bank-shot vectors."
        />

        {/* Mode selection */}
        <div className="flex flex-col gap-3">
          <div
            role="radiogroup"
            aria-label="Game mode"
            className="grid grid-cols-3 gap-2"
          >
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onModeChange(opt.id)}
                  className={`min-h-[56px] px-3 py-2.5 rounded-2xl sm:rounded-xl text-left border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1c293d] border-[#c96a42] text-[#faf9f5]'
                      : 'bg-[#121c2c]/90 border-[#faf9f5]/12 text-[#c9c4b8] hover:border-[#faf9f5]/28 hover:text-[#faf9f5]'
                  }`}
                >
                  <div className="text-xs sm:text-sm font-semibold whitespace-nowrap">{opt.label}</div>
                  <div className="text-[10px] sm:text-[11px] text-[#939085] mt-0.5 leading-snug truncate">
                    {opt.detail}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Difficulty selector when playing vs Computer */}
          {mode === 'ai' && (
            <div className="flex items-center justify-between pt-0.5">
              <span className="text-xs text-[#c9c4b8]">Opponent skill</span>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#121c2c] border border-[#faf9f5]/10">
                {DIFFICULTIES.map((d) => {
                  const active = difficulty === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onDifficultyChange(d.id)}
                      className={`min-h-[34px] px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#c96a42] text-[#faf9f5]'
                          : 'text-[#c9c4b8] hover:text-[#faf9f5]'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Single dominant primary Start CTA (full-width native iOS button on mobile) */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="w-full sm:w-auto min-h-[50px] px-7 py-3 rounded-2xl sm:rounded-xl bg-[#c96a42] hover:bg-[#dd7f56] active:scale-[0.98] text-[#faf9f5] font-semibold text-sm tracking-wide transition-all whitespace-nowrap cursor-pointer shadow-lg"
          >
            Start Match
          </button>
          <span className="hidden sm:inline text-xs text-[#939085]">Press Enter or Space</span>
        </div>
      </div>

      {/* Single flat borderless control hint line in bottom safe margin */}
      <div className="text-[11px] sm:text-xs text-[#939085] tracking-normal text-center sm:text-left">
        Drag cue in kitchen to position · Drag felt to aim · Tap cue ball for spin
      </div>
    </div>
  );
}
