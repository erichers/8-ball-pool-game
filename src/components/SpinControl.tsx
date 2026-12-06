import React, { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { MAX_SPIN_RADIUS } from '../game/constants';
import type { SpinInput } from '../game/types';

interface SpinControlProps {
  spin: SpinInput;
  disabled?: boolean;
  onChange: (spin: SpinInput) => void;
}

export function describeSpin(spin: SpinInput): string {
  const parts: string[] = [];
  if (spin.y > 0.14) parts.push('Follow');
  else if (spin.y < -0.14) parts.push('Draw');
  if (spin.x > 0.14) parts.push('Right');
  else if (spin.x < -0.14) parts.push('Left');
  return parts.length > 0 ? parts.join(' · ') : 'Center';
}

export function SpinControl({ spin, disabled = false, onChange }: SpinControlProps) {
  const [expanded, setExpanded] = useState(false);
  const draggingRef = useRef(false);

  const updateFromClient = (clientX: number, clientY: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const radius = rect.width * 0.5;
    let nx = (clientX - cx) / radius;
    let ny = -(clientY - cy) / radius; // +Y is top of ball (Follow)
    const mag = Math.hypot(nx, ny);
    if (mag > MAX_SPIN_RADIUS) {
      nx = (nx / mag) * MAX_SPIN_RADIUS;
      ny = (ny / mag) * MAX_SPIN_RADIUS;
    }
    if (mag < 0.08) {
      nx = 0;
      ny = 0;
    }
    onChange({ x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    updateFromClient(e.clientX, e.clientY, e.currentTarget);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    updateFromClient(e.clientX, e.clientY, e.currentTarget);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) {
      draggingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
    }
  };

  const hasSpin = Math.abs(spin.x) > 0.05 || Math.abs(spin.y) > 0.05;
  const label = describeSpin(spin);

  const renderBallVisual = (sizePx: number, interactive: boolean) => {
    const dotLeft = 50 + spin.x * 46;
    const dotTop = 50 - spin.y * 46;

    const inner = (
      <>
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(circle at 34% 30%, #ffffff 0%, #f3efe4 52%, #c9c1b0 100%)',
          }}
        />
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none">
          <circle
            cx="50"
            cy="50"
            r="41"
            fill="none"
            stroke="rgba(25,25,23,0.16)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line x1="16" y1="50" x2="84" y2="50" stroke="rgba(25,25,23,0.18)" strokeWidth="1" />
          <line x1="50" y1="16" x2="50" y2="84" stroke="rgba(25,25,23,0.18)" strokeWidth="1" />
          {hasSpin && (
            <line
              x1="50"
              y1="50"
              x2={dotLeft}
              y2={dotTop}
              stroke="#c96a42"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          )}
        </svg>
        <div
          className={`absolute rounded-full bg-[#c96a42] border border-[#faf9f5] shadow-sm pointer-events-none ${
            sizePx > 80 ? 'w-3.5 h-3.5 -ml-[7px] -mt-[7px]' : 'w-2.5 h-2.5 -ml-[5px] -mt-[5px]'
          }`}
          style={{ left: `${dotLeft}%`, top: `${dotTop}%` }}
        />
      </>
    );

    if (!interactive) {
      return (
        <div
          style={{ width: sizePx, height: sizePx }}
          className="relative rounded-full shrink-0 border border-[#faf9f5]/25 select-none pointer-events-none"
        >
          {inner}
        </div>
      );
    }

    return (
      <div
        role="slider"
        aria-label="Cue ball spin contact point"
        aria-valuetext={label}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={(e) => {
          if (disabled) return;
          const step = 0.18;
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onChange({ x: spin.x, y: Math.min(MAX_SPIN_RADIUS, spin.y + step) });
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onChange({ x: spin.x, y: Math.max(-MAX_SPIN_RADIUS, spin.y - step) });
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange({ x: Math.max(-MAX_SPIN_RADIUS, spin.x - step), y: spin.y });
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            onChange({ x: Math.min(MAX_SPIN_RADIUS, spin.x + step), y: spin.y });
          } else if (e.key === '0' || e.key === 'Backspace') {
            onChange({ x: 0, y: 0 });
          }
        }}
        style={{ width: sizePx, height: sizePx }}
        className={`relative rounded-full shrink-0 border border-[#faf9f5]/25 select-none touch-none ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-crosshair'
        }`}
      >
        {inner}
      </div>
    );
  };

  return (
    <div className="relative flex items-center gap-2.5 shrink-0">
      {/* Mobile: 44x44+ tap button opening native iOS bottom sheet; Desktop: direct drag ball + label */}
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.currentTarget.blur();
          setExpanded(true);
        }}
        aria-label={`Adjust cue spin (${label})`}
        className="sm:hidden flex items-center gap-2 min-h-[44px] pr-1 rounded-xl active:scale-95 transition-transform disabled:opacity-45 cursor-pointer"
      >
        {renderBallVisual(42, false)}
        <div className="flex flex-col items-start leading-tight">
          <span className="text-[11px] font-semibold text-[#faf9f5] whitespace-nowrap">
            {label}
          </span>
          <span className="font-mono-tabular text-[10px] text-[#939085]">Spin</span>
        </div>
      </button>

      {/* Desktop inline direct-drag cue ball */}
      <div className="hidden sm:flex items-center gap-3">
        {renderBallVisual(46, true)}
        <div className="flex flex-col min-w-[92px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={(e) => {
                e.currentTarget.blur();
                setExpanded((v) => !v);
              }}
              aria-expanded={expanded}
              className="text-left text-xs font-semibold text-[#faf9f5] hover:text-[#dd7f56] transition-colors whitespace-nowrap cursor-pointer"
            >
              Spin · {label}
            </button>
            {hasSpin && (
              <button
                type="button"
                disabled={disabled}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onChange({ x: 0, y: 0 });
                }}
                aria-label="Reset spin to center"
                title="Reset spin to center"
                className="p-0.5 text-[#c9c4b8] hover:text-[#faf9f5] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="font-mono-tabular text-[11px] text-[#939085] whitespace-nowrap">
            X {spin.x >= 0 ? '+' : ''}
            {Math.round(spin.x * 100)} · Y {spin.y >= 0 ? '+' : ''}
            {Math.round(spin.y * 100)}
          </span>
        </div>
      </div>

      {/* Precision Spin Bottom Sheet (mobile iOS sheet) / Popover (desktop) */}
      {expanded && !disabled && (
        <div
          className="fixed inset-0 z-40 flex items-end sm:items-center justify-center sm:p-6"
          style={{ backgroundColor: 'rgba(6, 12, 22, 0.72)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Cue tip spin English"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExpanded(false);
          }}
        >
          <div className="w-full sm:max-w-xs rounded-t-3xl sm:rounded-2xl bg-[#131c2b] border-t sm:border border-[#faf9f5]/15 px-5 pt-3 pb-5 pb-safe shadow-2xl flex flex-col items-center gap-4">
            {/* iOS drag handle */}
            <div className="sm:hidden w-10 h-1 rounded-full bg-[#faf9f5]/25" />

            <div className="w-full flex items-center justify-between">
              <div>
                <h3 className="font-editorial text-lg font-medium text-[#faf9f5]">
                  Cue Tip English
                </h3>
                <span className="font-mono-tabular text-[11px] text-[#939085]">
                  {label} · X {spin.x >= 0 ? '+' : ''}
                  {Math.round(spin.x * 100)} · Y {spin.y >= 0 ? '+' : ''}
                  {Math.round(spin.y * 100)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#1c293d] text-xs font-semibold text-[#faf9f5] cursor-pointer"
              >
                Done
              </button>
            </div>

            <div className="flex flex-col items-center gap-2 py-1">
              <span className="text-[11px] font-medium text-[#c9c4b8]">Follow (Top)</span>
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-medium text-[#c9c4b8] w-8 text-right">Left</span>
                {renderBallVisual(148, true)}
                <span className="text-[11px] font-medium text-[#c9c4b8] w-8 text-left">Right</span>
              </div>
              <span className="text-[11px] font-medium text-[#c9c4b8]">Draw (Back)</span>
            </div>

            <div className="grid grid-cols-3 gap-2 w-full pt-2 border-t border-[#faf9f5]/10">
              {[
                { label: 'Follow', x: 0, y: 0.72 },
                { label: 'Center', x: 0, y: 0 },
                { label: 'Draw', x: 0, y: -0.72 },
                { label: 'Left', x: -0.68, y: 0 },
                { label: 'Stun', x: 0, y: -0.22 },
                { label: 'Right', x: 0.68, y: 0 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onChange({ x: preset.x, y: preset.y });
                  }}
                  className="min-h-[44px] px-2 text-xs font-medium rounded-xl bg-[#1b273a] hover:bg-[#25354f] active:scale-95 text-[#faf9f5] transition-all whitespace-nowrap cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
