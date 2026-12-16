import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { characterById, courtById, type PublicPlayer, type PublicRoomState } from '@swing/shared';
import { Logo } from '../ui/Logo';
import { Portrait } from '../ui/Portrait';
import { useT, type MsgKey } from '../i18n';

export function Lobby({ room, motion }: { room: PublicRoomState; motion: Record<string, number> }) {
  const { t } = useT();
  const [qr, setQr] = useState<string>('');
  useEffect(() => {
    QRCode.toDataURL(room.joinUrl, { margin: 1, width: 512, errorCorrectionLevel: 'M', color: { dark: '#040713', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(''));
  }, [room.joinUrl]);

  const approved = room.players.filter((p) => p.status === 'approved').sort((a, b) => (a.slot ?? 9) - (b.slot ?? 9));
  const pending = room.players.filter((p) => p.status === 'pending');
  const s = room.settings;
  const court = courtById(s.court);
  const hasPlayers = approved.length > 0;
  const host = room.players.find((p) => p.isHost);
  const urlShort = room.joinUrl.replace(/^https?:\/\//, '').replace(/\/p\/[A-Z0-9]+$/, '');

  return (
    <div className="absolute inset-0" data-testid="tv-lobby">
      <div className="pointer-events-none absolute inset-0" style={{ background: hasPlayers ? 'linear-gradient(90deg, rgba(4,7,19,0.96) 0%, rgba(4,7,19,0.88) 42%, rgba(4,7,19,0.15) 62%, rgba(4,7,19,0) 100%)' : 'linear-gradient(90deg, rgba(4,7,19,0.95) 0%, rgba(4,7,19,0.75) 45%, rgba(4,7,19,0.1) 75%)' }} />
      <div className="tv-safe flex flex-col">
        <Logo height={Math.round(window.innerHeight / 20)} tagline />
        <div className="mt-[3.2em] flex items-start gap-[2em]">
          <div className="cut shrink-0 bg-white p-[0.7em] rise" style={{ width: '15.5em', height: '15.5em' }}>
            {qr ? <img src={qr} alt="QR code" className="h-full w-full" style={{ imageRendering: 'pixelated' }} data-testid="tv-qr" /> : null}
          </div>
          <div className="flex flex-col pt-[0.4em]">
            <div className="font-display text-[1.5em] font-semibold uppercase tracking-[0.3em] text-lime">{t('scanToPlay')}</div>
            <div className="mt-[0.4em] text-[1.15em] text-night-300">
              {t('orVisit')} <span className="font-semibold text-chalk">{urlShort}</span> {t('andEnter')}
            </div>
            <div className="mt-[0.3em] flex gap-[0.25em]" data-testid="tv-code">
              {room.code.split('').map((c, i) => (
                <div key={i} className="flex h-[2.6em] w-[2.1em] items-center justify-center bg-night-800 font-display text-[2.3em] font-bold italic plate">
                  {c}
                </div>
              ))}
            </div>
            <div className="mt-[1em] max-w-[24em] text-[1.05em] text-night-300">{host ? t('hostSetsUp') : t('firstIsHost')}</div>
          </div>
        </div>

        <div className="mt-[2.4em] flex max-w-[42em] flex-col gap-[0.7em]">
          {[0, 1].map((slot) => {
            const p = approved[slot];
            return <PlayerRow key={slot} slot={slot as 0 | 1} p={p} motion={p ? motion[p.id] : undefined} single={s.playerMode === 'single'} />;
          })}
          {pending.map((p) => (
            <div key={p.id} className="flex items-center gap-[0.8em] bg-night-800/80 px-[1em] py-[0.5em] plate rise">
              <div className="h-[0.7em] w-[0.7em] animate-pulse rounded-full bg-lime" />
              <div className="text-[1.15em]">
                <b>{p.nickname || '…'}</b> — {t('awaitingApproval')}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-auto flex items-end justify-between gap-[2em]">
          <div className="flex flex-wrap gap-[0.5em]">
            <Tag>{t(`mode_${s.mode}` as MsgKey)}</Tag>
            <Tag>{court.name}</Tag>
            <Tag>{s.playerMode === 'single' ? `${t('vsComputer')} · ${t(`diff_${s.aiDifficulty}` as MsgKey)}` : t('twoPlayers')}</Tag>
          </div>
          <div className="max-w-[30em] text-right text-[0.95em] leading-snug text-night-300">{t('safety')}</div>
        </div>
      </div>
      {hasPlayers && (
        <div className="absolute bottom-[12vh] right-[5vw] flex w-[46vw] justify-around">
          {approved.map((p) => (
            <div key={p.id} className="text-center">
              <div className="font-display text-[1.1em] font-semibold uppercase tracking-[0.3em]" style={{ color: p.slot === 1 ? 'var(--color-p2)' : 'var(--color-p1)' }}>
                {characterById(p.characterId).nation}
              </div>
              <div className="font-display text-[2.4em] font-extrabold uppercase italic leading-none drop-shadow-lg">{characterById(p.characterId).name}</div>
              <div className="mt-[0.2em] text-[1em] italic text-night-300">{characterById(p.characterId).tagline}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return <div className="bg-night-800/90 px-[0.9em] py-[0.3em] font-display text-[1.2em] font-semibold uppercase italic tracking-wide plate">{children}</div>;
}

function PlayerRow({ slot, p, motion, single }: { slot: 0 | 1; p: PublicPlayer | undefined; motion: number | undefined; single: boolean }) {
  const { t } = useT();
  const color = slot === 0 ? 'var(--color-p1)' : 'var(--color-p2)';
  if (!p) {
    return (
      <div className="flex h-[4.6em] items-center gap-[1em] border border-dashed border-night-600 px-[1em] text-night-400 plate">
        <div className="font-display text-[1.6em] font-bold italic" style={{ color }}>
          P{slot + 1}
        </div>
        <div className="text-[1.15em]">{slot === 1 && single ? t('vsComputer') : t('joinToPlay')}</div>
      </div>
    );
  }
  const c = characterById(p.characterId);
  let status: string;
  if (!p.connected) status = t('disconnected');
  else if (p.ready) status = t('ready');
  else if (p.calibrated || p.controller === 'touch') status = t('notReady');
  else if (p.permission === 'granted') status = t('calibrating');
  else status = t('choosingCharacter');
  return (
    <div className="flex h-[4.6em] items-center gap-[1em] bg-night-800/90 pr-[1.2em] plate rise" data-testid={`tv-player-${slot}`}>
      <div className="h-full w-[0.45em]" style={{ background: color }} />
      <div className="h-[4.6em] w-[4.6em] overflow-hidden">
        <Portrait c={c} size="100%" accent={slot === 0 ? '#3d8bff' : '#ff8a2b'} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-[0.5em]">
          <div className="truncate font-display text-[1.8em] font-bold uppercase italic leading-none">{p.nickname}</div>
          {p.isHost && <div className="bg-lime px-[0.5em] font-display text-[0.9em] font-bold uppercase italic text-night-950">{t('host')}</div>}
        </div>
        <div className="mt-[0.2em] flex items-center gap-[0.8em] text-[1em] text-night-300">
          <span>{p.controller === 'touch' ? t('touchControls') : t('motion')}</span>
          <span>·</span>
          <span>{p.hand === 'left' ? t('leftHanded') : t('rightHanded')}</span>
        </div>
      </div>
      {motion !== undefined && (
        <div className="h-[2.4em] w-[0.5em] overflow-hidden bg-night-700">
          <div className="w-full bg-lime transition-all" style={{ height: `${Math.min(100, motion * 6)}%`, marginTop: 'auto' }} />
        </div>
      )}
      <div className={`font-display text-[1.25em] font-bold uppercase italic ${p.ready ? 'text-lime' : p.connected ? 'text-night-300' : 'text-danger'}`}>{status}</div>
    </div>
  );
}
