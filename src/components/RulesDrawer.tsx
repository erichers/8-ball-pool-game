import { X } from 'lucide-react';

interface RulesDrawerProps {
  onClose: () => void;
}

const RULES_SECTIONS = [
  {
    num: '01.',
    title: 'Break & Kitchen',
    body: 'Before breaking, drag the cue ball anywhere behind the head string (the dashed kitchen zone). A legal break pockets an object ball or drives at least four balls to cushions. The table stays open after the break.',
  },
  {
    num: '02.',
    title: 'Solids & Stripes',
    body: 'On an open table after the break, the first legally pocketed group claims Solids (1–7) or Stripes (9–15) for the rest of the rack. The 8-ball is never a legal first contact on an open table.',
  },
  {
    num: '03.',
    title: 'Scratches & Fouls',
    body: 'Strike your own group first, then pocket a ball or drive any ball to a cushion. Scratches, wrong-group hits, or missing a rail award Ball-in-Hand (behind the kitchen on a break scratch; anywhere on table otherwise). Scratching while shooting at the 8-ball without sinking it awards Ball-in-Hand — not an automatic loss.',
  },
  {
    num: '04.',
    title: 'Calling the 8-Ball Pocket',
    body: 'Once all seven balls of your group are cleared, tap any of the six pockets on the table to call your 8-ball pocket before shooting. Sinking the 8-ball cleanly in your called pocket wins; sinking it early, into an uncalled pocket, or scratching as it drops forfeits the rack.',
  },
  {
    num: '05.',
    title: 'Precision Aim, Spin & Hints',
    body: 'Drag slowly on the felt or slide the right-edge Vernier dial for micro-degree cut accuracy, and tap the cue ball control for Follow, Draw, or English. Each player has 2 Full-Path Hints per game to reveal the complete multi-rail physics travel of both balls.',
  },
];

export function RulesDrawer({ onClose }: RulesDrawerProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center sm:p-6"
      style={{ backgroundColor: 'rgba(6, 12, 22, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md max-h-[82dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#131c2b] border-t sm:border border-[#faf9f5]/14 shadow-2xl overflow-hidden pb-safe">
        {/* iOS grab handle on mobile */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#faf9f5]/25" />
        </div>

        {/* Header */}
        <div className="px-5 pt-3 sm:pt-5 pb-3.5 flex items-center justify-between border-b border-[#faf9f5]/10 shrink-0">
          <div>
            <h2
              id="rules-drawer-title"
              className="font-editorial text-xl sm:text-2xl font-medium text-[#faf9f5]"
            >
              Rules & Regulations
            </h2>
            <p className="text-xs text-[#939085] mt-0.5">
              Regulation 8-Ball · Ulric Studio Edition
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules drawer"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#1b273a] hover:bg-[#24344d] text-[#faf9f5] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable rules content */}
        <div className="px-5 py-4 overflow-y-auto flex-1 space-y-4">
          {RULES_SECTIONS.map((sec) => (
            <div
              key={sec.num}
              className="pb-4 border-b border-[#faf9f5]/8 last:border-b-0 last:pb-0"
            >
              <h3 className="text-sm font-semibold text-[#faf9f5] flex items-baseline gap-2">
                <span className="font-mono-tabular text-xs text-[#dd7f56]">{sec.num}</span>
                <span>{sec.title}</span>
              </h3>
              <p className="text-xs sm:text-[13px] text-[#c9c4b8] leading-relaxed mt-1.5">
                {sec.body}
              </p>
            </div>
          ))}
        </div>

        {/* Sticky bottom Done CTA */}
        <div className="px-5 py-3.5 border-t border-[#faf9f5]/10 bg-[#101825] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-11 rounded-xl bg-[#c96a42] hover:bg-[#dd7f56] active:scale-[0.99] text-[#faf9f5] text-sm font-semibold transition-all cursor-pointer"
          >
            Back to Table
          </button>
        </div>
      </div>
    </div>
  );
}
