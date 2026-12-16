import type { ComponentProps, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({ variant = 'primary', className = '', children, big, ...rest }: ComponentProps<'button'> & { variant?: Variant; big?: boolean; children: ReactNode }) {
  const base = 'relative inline-flex items-center justify-center gap-2 font-display uppercase tracking-wider transition active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100 no-select';
  const size = big ? 'min-h-16 px-7 text-2xl font-bold italic' : 'min-h-12 px-5 text-lg font-semibold italic';
  const v: Record<Variant, string> = {
    primary: 'bg-lime text-night-950 plate hover:brightness-110',
    secondary: 'bg-night-700 text-chalk plate hover:bg-night-600',
    ghost: 'bg-transparent text-night-300 hover:text-chalk',
    danger: 'bg-danger text-white plate',
  };
  return (
    <button className={`${base} ${size} ${v[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Chip({ active, onClick, children, color }: { active?: boolean; onClick?: () => void; children: ReactNode; color?: string }) {
  return (
    <button
      onClick={onClick}
      className={`min-h-12 px-4 font-display text-lg font-semibold uppercase italic tracking-wide plate transition no-select ${active ? 'bg-chalk text-night-950' : 'bg-night-800 text-night-300 hover:text-chalk'}`}
      style={active && color ? { background: color, color: '#040713' } : undefined}
    >
      {children}
    </button>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="font-display text-sm font-semibold uppercase tracking-[0.3em] text-night-300">{children}</div>;
}
