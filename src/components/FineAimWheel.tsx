import React, { useRef, useState } from 'react';
import { computeVernierWheelDelta } from '../game/aiming';

interface FineAimWheelProps {
  aimAngle: number;
  visible: boolean;
  onAimDelta: (deltaRad: number) => void;
}

/**
 * Tactile native-iOS Vernier precision aim wheel.
 * Lets players walk the ghost ball millimeter-by-millimeter around every impact point
 * of a target ball (~0.017 deg/px slow slide, ~0.032 deg/px normal slide).
 */
export function FineAimWheel({ aimAngle, visible, onAimDelta }: FineAimWheelProps) {
  const [dragging, setDragging] = useState(false);
  const [tickOffset, setTickOffset] = useState(0);
  const lastYRef = useRef<number | null>(null);

  if (!visible) return null;

  const deg = (((aimAngle * 180) / Math.PI) % 360 + 360) % 360;
  const tickSpacing = 9;
  const modOffset = ((tickOffset % tickSpacing) + tickSpacing) % tickSpacing;
  const ticks = Array.from({ length: 19 }, (_, idx) => idx - 9);

  return (
    <div
      className="absolute right-1 sm:right-3 top-[71%] sm:top-1/2 -translate-y-1/2 z-10 flex items-center gap-2 pointer-events-none select-none"
      aria-label="Precision aim wheel"
    >
      {/* Whisper-clean live degree readout while adjusting */}
      {dragging && (
        <div className="px-2 py-1 rounded-lg bg-[#0f1826]/95 border border-[#c96a42]/65 text-[11px] font-mono-tabular font-semibold text-[#faf9f5] shadow-lg whitespace-nowrap">
          {deg.toFixed(2)}°
        </div>
      )}

      {/* Generous 44px touch target wrapping sleek 24px machined Vernier track */}
      <div
        role="slider"
        aria-label="Fine trajectory aim dial"
        aria-valuetext={`${deg.toFixed(2)} degrees`}
        tabIndex={-1}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          lastYRef.current = e.clientY;
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (lastYRef.current === null) return;
          e.stopPropagation();
          const dy = e.clientY - lastYRef.current;
          lastYRef.current = e.clientY;
          if (Math.abs(dy) < 0.05) return;
          setTickOffset((prev) => prev + dy);
          onAimDelta(computeVernierWheelDelta(dy, e.shiftKey));
        }}
        onPointerUp={(e) => {
          if (lastYRef.current !== null) {
            e.stopPropagation();
            lastYRef.current = null;
            setDragging(false);
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }
        }}
        onPointerCancel={() => {
          lastYRef.current = null;
          setDragging(false);
        }}
        onWheel={(e) => {
          e.stopPropagation();
          const dy = Math.max(-24, Math.min(24, e.deltaY * 0.18));
          setTickOffset((prev) => prev + dy);
          onAimDelta(computeVernierWheelDelta(dy, e.shiftKey));
        }}
        className="pointer-events-auto touch-none px-2 py-1 -mr-1 cursor-ns-resize flex items-center justify-center"
        title="Slide up or down for ultra-fine micro-aim"
      >
        <div
          className={`relative w-6 sm:w-7 h-[152px] sm:h-[184px] rounded-full overflow-hidden transition-colors flex flex-col items-center justify-center ${
            dragging
              ? 'bg-[#121d2e] border border-[#dd7f56]/80 shadow-[0_0_0_1px_rgba(221,127,86,0.28)]'
              : 'bg-[#0f1826]/86 border border-[#faf9f5]/16 hover:border-[#faf9f5]/32'
          }`}
        >
          {/* Scrolling Vernier graduations */}
          <div className="relative w-full h-full overflow-hidden">
            {ticks.map((i) => {
              const y = 76 + i * tickSpacing + modOffset - tickSpacing * 0.5;
              const isMajor = (((Math.round(tickOffset / tickSpacing) - i) % 5) + 5) % 5 === 0;
              const distNorm = Math.min(1, Math.abs(y - 76) / 76);
              const opacity = Math.max(0.14, 1 - distNorm * 0.82);
              return (
                <div
                  key={i}
                  className="absolute left-1/2 -translate-x-1/2 rounded-full pointer-events-none"
                  style={{
                    top: `${(y / 152) * 100}%`,
                    width: isMajor ? '13px' : '7px',
                    height: isMajor ? '1.5px' : '1px',
                    backgroundColor: isMajor ? '#dd7f56' : '#c9c4b8',
                    opacity,
                  }}
                />
              );
            })}
          </div>

          {/* Center copper reference needle */}
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex items-center justify-between px-0.5 pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-[#dd7f56]" />
            <span className="flex-1 h-[1.5px] bg-[#dd7f56]/85 mx-0.5" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#dd7f56]" />
          </div>
        </div>
      </div>
    </div>
  );
}
