import { useState, type ReactNode } from 'react';
import { CHARACTERS, LANGS, LANG_NAMES, characterById, sanitizeNickname, type Handedness, type Lang } from '@swing/shared';
import { motionSupport } from '@swing/motion-engine';
import { Button, Chip, SectionLabel } from '../ui/Button';
import { Portrait } from '../ui/Portrait';
import { useT } from '../i18n';

export function Screen({ title, sub, children, footer, step }: { title: string; sub?: ReactNode; children?: ReactNode; footer?: ReactNode; step?: [number, number] }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
      {step && (
        <div className="mb-4 flex gap-1.5">
          {Array.from({ length: step[1] }, (_, i) => (
            <div key={i} className={`h-1 flex-1 ${i < step[0] ? 'bg-lime' : 'bg-night-700'}`} />
          ))}
        </div>
      )}
      <h1 className="font-display text-4xl font-extrabold uppercase italic leading-none">{title}</h1>
      {sub && <div className="mt-2 text-base text-night-300">{sub}</div>}
      <div className="mt-6 flex flex-1 flex-col">{children}</div>
      {footer && <div className="mt-6 flex flex-col gap-3">{footer}</div>}
    </div>
  );
}

export function NameStep({ initial, onNext }: { initial: string; onNext: (name: string) => void }) {
  const { t, lang, setLang } = useT();
  const [name, setName] = useState(initial);
  const clean = sanitizeNickname(name);
  return (
    <Screen
      title={t('yourName')}
      step={[1, 5]}
      footer={
        <Button big disabled={!clean} onClick={() => onNext(clean)} data-testid="name-next">
          {t('next')}
        </Button>
      }
    >
      <input
        className="h-16 w-full bg-night-800 px-4 font-display text-3xl font-bold uppercase italic text-chalk outline-none plate placeholder:text-night-600"
        maxLength={16}
        autoFocus
        autoComplete="nickname"
        enterKeyHint="next"
        placeholder={t('namePlaceholder')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && clean) onNext(clean);
        }}
        data-testid="name-input"
      />
      <div className="mt-8">
        <SectionLabel>{t('language')}</SectionLabel>
        <div className="mt-2 flex flex-wrap gap-2">
          {LANGS.map((l: Lang) => (
            <Chip key={l} active={l === lang} onClick={() => setLang(l)}>
              {LANG_NAMES[l]}
            </Chip>
          ))}
        </div>
      </div>
    </Screen>
  );
}

export function CharacterStep({ initial, taken, onNext, onBack }: { initial: string; taken: string[]; onNext: (id: string) => void; onBack: () => void }) {
  const { t } = useT();
  const [sel, setSel] = useState(initial);
  const c = characterById(sel);
  return (
    <Screen
      title={t('chooseCharacter')}
      sub={t('balancedNote')}
      step={[2, 5]}
      footer={
        <>
          <Button big onClick={() => onNext(sel)} disabled={taken.includes(sel)} data-testid="char-next">
            {t('next')}
          </Button>
          <Button variant="ghost" onClick={onBack}>
            {t('back')}
          </Button>
        </>
      }
    >
      <div className="flex items-center gap-4">
        <div className="h-28 w-28 shrink-0 overflow-hidden plate">
          <Portrait c={c} size={112} />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-[0.3em] text-lime">{c.nation}</div>
          <div className="font-display text-3xl font-extrabold uppercase italic leading-none">{c.name}</div>
          <div className="mt-1 text-sm italic text-night-300">{c.tagline}</div>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-4 gap-2">
        {CHARACTERS.map((ch) => {
          const isTaken = taken.includes(ch.id);
          return (
            <button
              key={ch.id}
              disabled={isTaken}
              onClick={() => setSel(ch.id)}
              className={`relative aspect-square overflow-hidden transition ${sel === ch.id ? 'ring-4 ring-lime' : 'ring-1 ring-night-700'} ${isTaken ? 'opacity-30' : ''}`}
              aria-label={ch.name}
              data-testid={`char-${ch.id}`}
            >
              <Portrait c={ch} size="100%" />
            </button>
          );
        })}
      </div>
    </Screen>
  );
}

export function HandStep({ initial, onNext, onBack }: { initial: Handedness; onNext: (h: Handedness) => void; onBack: () => void }) {
  const { t } = useT();
  return (
    <Screen title={t('whichHand')} step={[3, 5]} footer={<Button variant="ghost" onClick={onBack}>{t('back')}</Button>}>
      <div className="grid grid-cols-2 gap-3">
        {(['left', 'right'] as const).map((h) => (
          <button
            key={h}
            onClick={() => onNext(h)}
            className={`flex aspect-[3/4] flex-col items-center justify-center gap-3 plate ${initial === h ? 'bg-night-700' : 'bg-night-800'}`}
            data-testid={`hand-${h}`}
          >
            <svg width="72" height="96" viewBox="0 0 72 96" style={{ transform: h === 'left' ? 'scaleX(-1)' : undefined }} aria-hidden>
              <rect x="30" y="40" width="18" height="50" rx="6" fill="#24357a" />
              <rect x="31" y="6" width="16" height="30" rx="3" fill="#c6ff3d" />
              <path d="M18 60 C 18 46, 30 40, 34 44 L 34 70 C 26 72, 18 68, 18 60 Z" fill="#e3bf99" />
            </svg>
            <div className="font-display text-2xl font-bold uppercase italic">{h === 'left' ? t('leftHanded') : t('rightHanded')}</div>
          </button>
        ))}
      </div>
    </Screen>
  );
}

export function MotionStep({ onMotion, onTouch, simulated }: { onMotion: () => Promise<'granted' | 'denied' | 'unsupported' | 'insecure'>; onTouch: () => void; simulated: boolean }) {
  const { t } = useT();
  const [state, setState] = useState<'idle' | 'asking' | 'denied' | 'unsupported' | 'insecure'>(() => {
    if (simulated) return 'idle';
    const s = motionSupport();
    if (!s.secure) return 'insecure';
    if (!s.motion) return 'unsupported';
    return 'idle';
  });
  const msg = state === 'denied' ? t('motionDenied') : state === 'unsupported' ? t('motionUnsupported') : state === 'insecure' ? t('motionInsecure') : null;
  return (
    <Screen
      title={t('motionTitle')}
      sub={t('motionBody')}
      step={[4, 5]}
      footer={
        <>
          {(state === 'idle' || state === 'asking' || state === 'denied') && (
            <Button
              big
              disabled={state === 'asking'}
              onClick={() => {
                setState('asking');
                // Called synchronously inside the tap so iOS shows the permission prompt.
                void onMotion().then((r) => setState(r === 'granted' ? 'idle' : r));
              }}
              data-testid="enable-motion"
            >
              {t('enableMotion')}
            </Button>
          )}
          <Button variant="secondary" onClick={onTouch} data-testid="use-touch">
            {t('useTouch')}
          </Button>
        </>
      }
    >
      <div className="flex flex-1 items-center justify-center">
        <div className="relative h-48 w-48">
          <div className="absolute inset-0 rounded-full border-2 border-night-700" />
          <div className="absolute left-1/2 top-1/2 h-32 w-16 -translate-x-1/2 -translate-y-1/2 rounded-xl border-4 border-chalk bg-night-800" style={{ animation: 'swing-demo 1.8s ease-in-out infinite', transformOrigin: '50% 120%' }} />
        </div>
      </div>
      {msg && <div className="bg-danger/15 p-4 text-sm text-chalk plate" data-testid="motion-error">{msg}</div>}
    </Screen>
  );
}
