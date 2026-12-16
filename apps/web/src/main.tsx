import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Lang } from '@swing/shared';
import { LangContext, detectLang, makeT } from './i18n';
import { persist } from './net/socket';
import './styles.css';

const TvApp = lazy(() => import('./tv/TvApp').then((m) => ({ default: m.TvApp })));
const PhoneApp = lazy(() => import('./phone/PhoneApp').then((m) => ({ default: m.PhoneApp })));
const DevDemo = lazy(() => import('./dev/DevDemo').then((m) => ({ default: m.DevDemo })));
const MotionLab = lazy(() => import('./dev/MotionLab').then((m) => ({ default: m.MotionLab })));

function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'en' || q === 'sl' || q === 'it') return q;
    return persist.get<Lang>('lang') ?? detectLang();
  });
  const value = useMemo(
    () => ({
      lang,
      t: makeT(lang),
      setLang: (l: Lang) => {
        persist.set('lang', l);
        document.documentElement.lang = l;
        setLangState(l);
      },
    }),
    [lang],
  );
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

/** Tiny path router: "/" TV, "/p/CODE" phone, "/join" phone code entry, "/dev" demo, "/dev/motion" diagnostics. */
function route(): ReactNode {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const m = /^\/p\/([A-Za-z0-9]{0,8})$/.exec(path);
  if (m) return <PhoneApp code={m[1]!.toUpperCase()} />;
  if (path === '/join' || path === '/p') return <PhoneApp code="" />;
  if (path === '/dev/motion') return <MotionLab />;
  if (path === '/dev' || path === '/demo') return <DevDemo />;
  return <TvApp />;
}

createRoot(document.getElementById('root')!).render(
  <LangProvider>
    <Suspense fallback={<div className="flex h-full items-center justify-center font-display text-2xl italic text-night-400">SWING TENNIS</div>}>{route()}</Suspense>
  </LangProvider>,
);
