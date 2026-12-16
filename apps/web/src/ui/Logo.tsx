/** Original SWING TENNIS wordmark: condensed italic type with a ball mark cutting through a swing arc. */
export function BallMark({ size = 48 }: { size?: number | string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <radialGradient id="bm-g" cx="38%" cy="32%" r="70%">
          <stop offset="0" stopColor="#eaff9e" />
          <stop offset="0.55" stopColor="#c6ff3d" />
          <stop offset="1" stopColor="#8fc21a" />
        </radialGradient>
      </defs>
      <path d="M4 46 C 18 58, 44 58, 60 40" stroke="#c6ff3d" strokeOpacity="0.35" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M2 38 C 14 50, 34 52, 50 44" stroke="#c6ff3d" strokeOpacity="0.18" strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="36" cy="28" r="20" fill="url(#bm-g)" />
      <path d="M17.5 22.5 C 27 26, 40 25, 52 15" stroke="#f7ffe0" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M20 40 C 31 33, 44 33, 55 38" stroke="#f7ffe0" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ height = 64, tagline = false }: { height?: number; tagline?: boolean }) {
  return (
    <div className="flex items-center select-none" style={{ height, gap: height * 0.18 }}>
      <BallMark size={height * 1.05} />
      <div className="leading-none">
        <div className="font-display font-extrabold italic uppercase" style={{ fontSize: height * 0.66, letterSpacing: '0.02em', lineHeight: 0.86 }}>
          <span className="text-chalk">Swing</span>
          <span className="text-lime" style={{ marginLeft: height * 0.12 }}>Tennis</span>
        </div>
        {tagline && (
          <div className="font-display font-semibold uppercase text-night-300" style={{ fontSize: height * 0.2, letterSpacing: '0.34em', marginTop: height * 0.08 }}>
            Your phone is the racket
          </div>
        )}
      </div>
    </div>
  );
}
