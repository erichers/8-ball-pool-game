interface UlricLogoProps {
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
}

export function UlricLogo({ size = 'md', subtitle }: UlricLogoProps) {
  if (size === 'lg') {
    return (
      <div className="flex flex-col items-start gap-2">
        <svg
          viewBox="0 0 380 86"
          className="h-16 sm:h-20 w-auto overflow-visible"
          role="img"
          aria-label="Ulric Eight-Ball"
        >
          {/* Signature tilted Ulric copper baton */}
          <g transform="translate(26 42) rotate(-21)">
            <rect x="-22" y="-5.5" width="44" height="11" rx="5.5" fill="#c96a42" />
            <rect x="-18" y="-3.5" width="36" height="3" rx="1.5" fill="#e59b78" opacity="0.45" />
          </g>
          {/* Editorial serif lockup matching ulric.studio */}
          <text
            x="66"
            y="53"
            fill="#faf9f5"
            fontFamily="'Fraunces', Georgia, serif"
            fontSize="48"
            fontWeight="500"
            letterSpacing="-0.02em"
          >
            Ulric
          </text>
          <text
            x="192"
            y="53"
            fill="#dd7f56"
            fontFamily="'Fraunces', Georgia, serif"
            fontStyle="italic"
            fontSize="46"
            fontWeight="400"
            letterSpacing="-0.015em"
          >
            Eight-Ball
          </text>
          {/* Thin architectural hairline rule */}
          <line x1="2" y1="74" x2="366" y2="74" stroke="rgba(250,249,245,0.16)" strokeWidth="1" />
        </svg>
        {subtitle && (
          <p className="text-sm text-[#c9c4b8] max-w-md leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <svg
        viewBox="0 0 36 22"
        className={size === 'sm' ? 'h-4 w-auto' : 'h-5 w-auto'}
        aria-hidden="true"
      >
        <g transform="translate(18 11) rotate(-21)">
          <rect x="-14" y="-3.8" width="28" height="7.6" rx="3.8" fill="#c96a42" />
        </g>
      </svg>
      <span
        className={`font-editorial font-medium tracking-tight text-[#faf9f5] whitespace-nowrap ${
          size === 'sm' ? 'text-base' : 'text-lg'
        }`}
      >
        Ulric
      </span>
    </div>
  );
}
