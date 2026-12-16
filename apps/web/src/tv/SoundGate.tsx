import { useEffect, useRef } from 'react';
import { audio } from '../audio/engine';
import { useT } from '../i18n';
import { Button } from '../ui/Button';

/**
 * TV browsers block audio until the user interacts. The TV shows one focused button that works with a
 * remote's OK key; any key press also unlocks. "Continue muted" keeps the visual calls only.
 */
export function SoundGate({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    btn.current?.focus();
    const any = () => {
      void audio.unlock().then(() => {
        audio.startMusic();
        onDone();
      });
    };
    window.addEventListener('keydown', any, { once: true });
    window.addEventListener('pointerdown', any, { once: true });
    // Some browsers (and automated tests) allow audio without a gesture.
    const ctx = new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'running') {
      void ctx.close();
      any();
    } else void ctx.close();
    return () => {
      window.removeEventListener('keydown', any);
      window.removeEventListener('pointerdown', any);
    };
  }, [onDone]);
  return (
    <div className="absolute bottom-[5vh] right-[5vw] flex items-center gap-[1em] bg-night-900/95 p-[0.8em] plate rise" data-testid="sound-gate">
      <Button
        ref={btn}
        onClick={() => {
          void audio.unlock().then(() => {
            audio.ui('ready');
            audio.startMusic();
            onDone();
          });
        }}
      >
        🔊 {t('enableSound')}
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          audio.muted = true;
          onDone();
        }}
      >
        {t('continueMuted')}
      </Button>
    </div>
  );
}
