import type { ReactElement } from 'react';
import type { CharacterDef } from '@swing/shared';

/**
 * Flat vector portrait generated from the same character definition the 3D rig uses, so phones get a
 * light-weight character picker without loading WebGL. Original stylised art, no external assets.
 */
export function Portrait({ c, size = 120, accent }: { c: CharacterDef; size?: number | string; accent?: string }) {
  const hair = c.hair.color;
  const skin = c.skin;
  const id = `pg-${c.id}`;
  const hairBack: Record<string, ReactElement | null> = {
    ponytail: <path d="M70 34 C 92 40, 94 70, 80 84 C 84 66, 80 50, 66 44 Z" fill={hair} />,
    braids: (
      <g fill={hair}>
        <path d="M34 44 C 26 62, 28 82, 32 94 L 38 92 C 36 78, 36 62, 40 48 Z" />
        <path d="M66 44 C 74 62, 72 82, 68 94 L 62 92 C 64 78, 64 62, 60 48 Z" />
      </g>
    ),
    bob: <path d="M28 46 C 26 24, 74 24, 72 46 L 72 66 C 66 70, 62 60, 64 50 L 36 50 C 38 60, 34 70, 28 66 Z" fill={hair} />,
    bun: <circle cx="50" cy="15" r="9" fill={hair} />,
  };
  const hairTop: Record<string, ReactElement> = {
    crop: <path d="M31 40 C 30 22, 70 22, 69 40 C 62 31, 40 30, 31 40 Z" fill={hair} />,
    buzz: <path d="M32 38 C 32 24, 68 24, 68 38 C 60 32, 40 32, 32 38 Z" fill={hair} opacity="0.9" />,
    curls: (
      <g fill={hair}>
        {[30, 38, 46, 54, 62, 70].map((x, i) => (
          <circle key={x} cx={x} cy={30 + (i % 2) * 3} r="8" />
        ))}
      </g>
    ),
    swept: <path d="M30 42 C 26 18, 64 14, 72 34 C 64 28, 52 30, 44 26 C 40 32, 34 34, 30 42 Z" fill={hair} />,
    ponytail: <path d="M31 42 C 28 20, 72 20, 69 42 C 60 32, 42 30, 31 42 Z" fill={hair} />,
    bun: <path d="M31 42 C 28 20, 72 20, 69 42 C 60 32, 42 30, 31 42 Z" fill={hair} />,
    bob: <path d="M30 44 C 28 20, 72 20, 70 44 C 62 30, 40 30, 30 44 Z" fill={hair} />,
    braids: <path d="M31 42 C 28 20, 72 20, 69 42 C 60 32, 42 30, 31 42 Z" fill={hair} />,
  };
  const shoulders = c.build === 'strong' ? 20 : c.build === 'lean' ? 26 : 23;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ display: 'block' }} aria-label={c.name} role="img">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent ?? c.outfit.topAccent} stopOpacity="0.55" />
          <stop offset="1" stopColor="#040713" stopOpacity="0.1" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${id})`} />
      {hairBack[c.hair.style] ?? null}
      {/* torso */}
      <path d={`M${shoulders} 100 C ${shoulders} 80, 36 72, 50 72 C 64 72, ${100 - shoulders} 80, ${100 - shoulders} 100 Z`} fill={c.outfit.top} />
      <path d="M42 72 L 50 84 L 58 72" fill="none" stroke={c.outfit.topAccent} strokeWidth="3" />
      <path d={`M${shoulders + 2} 92 L ${100 - shoulders - 2} 92`} stroke={c.outfit.topAccent} strokeWidth="2.5" />
      {/* neck + head */}
      <rect x="44" y="58" width="12" height="16" rx="5" fill={skin} />
      <ellipse cx="50" cy="44" rx="18" ry="21" fill={skin} />
      <ellipse cx="32.5" cy="46" rx="3" ry="5" fill={skin} />
      <ellipse cx="67.5" cy="46" rx="3" ry="5" fill={skin} />
      {hairTop[c.hair.style]}
      {c.outfit.band && <rect x="31" y="33" width="38" height="5" rx="2" fill={c.outfit.band} />}
      {/* face */}
      <ellipse cx="43" cy="46" rx="2" ry="2.4" fill="#1b1410" />
      <ellipse cx="57" cy="46" rx="2" ry="2.4" fill="#1b1410" />
      <path d="M39 41 L 46 40 M54 40 L 61 41" stroke={hair} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M45 56 C 48 58.5, 52 58.5, 55 56" stroke="#7a3d2c" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </svg>
  );
}
