import { useState, type ReactNode } from 'react';
import { COURTS, type AiDifficulty, type AiPersonality, type AssistLevel, type BallSpeed, type CameraPreset, type GameMode, type HostCommand, type MatchSettings, type PracticeDrill, type PublicRoomState } from '@swing/shared';
import { Button, Chip, SectionLabel } from '../ui/Button';
import { useT, type MsgKey } from '../i18n';

const MODES: GameMode[] = ['quick', 'standard', 'full', 'tiebreak', 'arcade', 'rally', 'practice'];
const PERS: AiPersonality[] = ['allCourt', 'defensive', 'aggressive', 'serveVolley', 'counterpuncher'];
const DRILLS: PracticeDrill[] = ['mixed', 'forehand', 'backhand', 'serve', 'volley', 'target', 'timing'];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-5">
      <SectionLabel>{label}</SectionLabel>
      <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Slider({ label, value, onChange, min = 0, max = 1, step = 0.05 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <label className="mt-3 flex items-center gap-3">
      <span className="w-32 shrink-0 text-sm text-night-300">{label}</span>
      <input type="range" className="h-10 flex-1 accent-[#c6ff3d]" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** Pending approvals: shown to the host on every screen. */
export function Approvals({ room, command }: { room: PublicRoomState; command: (c: HostCommand) => void }) {
  const { t } = useT();
  const pending = room.players.filter((p) => p.status === 'pending');
  if (!pending.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {pending.map((p) => (
        <div key={p.id} className="flex items-center gap-3 bg-night-700 p-3 plate rise" data-testid="approval">
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-2xl font-bold uppercase italic">{p.nickname || '…'}</div>
            <div className="text-sm text-night-300">{t('wantsToJoin')}</div>
          </div>
          <Button onClick={() => command({ type: 'approve', playerId: p.id, accept: true })} data-testid="approve">
            {t('approve')}
          </Button>
          <Button variant="ghost" onClick={() => command({ type: 'approve', playerId: p.id, accept: false })}>
            {t('decline')}
          </Button>
        </div>
      ))}
    </div>
  );
}

export function HostPanel({ room, me, command }: { room: PublicRoomState; me: string; command: (c: HostCommand) => Promise<{ ok: boolean; error?: string }> }) {
  const { t } = useT();
  const s = room.settings;
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<MatchSettings>) => void command({ type: 'settings', settings: p });
  const others = room.players.filter((p) => p.status === 'approved' && p.id !== me);
  const approved = room.players.filter((p) => p.status === 'approved');
  const twoReady = approved.length >= 2;
  const allReady = approved.filter((p) => (s.playerMode === 'versus' ? true : p.id === me)).every((p) => p.ready && p.connected);
  const canStart = (s.playerMode === 'single' || twoReady) && allReady;

  return (
    <div className="flex flex-col" data-testid="host-panel">
      <Approvals room={room} command={(c) => void command(c)} />
      <Row label={t('players')}>
        <Chip active={s.playerMode === 'single'} onClick={() => set({ playerMode: 'single' })}>
          {t('singlePlayer')}
        </Chip>
        <Chip active={s.playerMode === 'versus'} onClick={() => set({ playerMode: 'versus' })}>
          {t('twoPlayers')}
        </Chip>
      </Row>
      {others.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {others.map((p) => (
            <div key={p.id} className="flex items-center gap-3 bg-night-800 px-3 py-2 plate">
              <div className="h-3 w-3" style={{ background: p.slot === 1 ? 'var(--color-p2)' : 'var(--color-p1)' }} />
              <div className="flex-1 truncate font-display text-xl font-bold uppercase italic">{p.nickname}</div>
              <div className={`text-sm ${p.ready ? 'text-lime' : 'text-night-300'}`}>{p.ready ? t('ready') : p.connected ? t('notReady') : t('disconnected')}</div>
              <Button variant="ghost" onClick={() => void command({ type: 'kick', playerId: p.id })}>
                {t('remove')}
              </Button>
            </div>
          ))}
        </div>
      )}
      <Row label={t('mode')}>
        {MODES.map((m) => (
          <Chip key={m} active={s.mode === m} onClick={() => set({ mode: m })}>
            {t(`mode_${m}` as MsgKey)}
          </Chip>
        ))}
      </Row>
      <div className="mt-2 text-sm text-night-300">{t(`mode_${s.mode}_d` as MsgKey)}</div>
      <Row label={t('court')}>
        {COURTS.map((c) => (
          <Chip key={c.id} active={s.court === c.id} onClick={() => set({ court: c.id })} color={c.palette.surface}>
            {c.surfaceLabel}
          </Chip>
        ))}
      </Row>
      {s.playerMode === 'single' && s.mode !== 'practice' && (
        <>
          <Row label={t('difficulty')}>
            {([1, 2, 3, 4, 5] as AiDifficulty[]).map((d) => (
              <Chip key={d} active={s.aiDifficulty === d} onClick={() => set({ aiDifficulty: d })}>
                {t(`diff_${d}` as MsgKey)}
              </Chip>
            ))}
          </Row>
          <Row label={t('personality')}>
            {PERS.map((p) => (
              <Chip key={p} active={s.aiPersonality === p} onClick={() => set({ aiPersonality: p })}>
                {t(`pers_${p}` as MsgKey)}
              </Chip>
            ))}
          </Row>
        </>
      )}
      {s.mode === 'practice' && (
        <>
          <Row label={t('drill')}>
            {DRILLS.map((d) => (
              <Chip key={d} active={s.practiceDrill === d} onClick={() => set({ practiceDrill: d })}>
                {t(`drill_${d}` as MsgKey)}
              </Chip>
            ))}
          </Row>
          <Slider label={t('machineSpeed')} value={s.practiceSpeed} min={0.5} max={1.5} step={0.1} onChange={(v) => set({ practiceSpeed: v })} />
          <Slider label={t('direction')} value={s.practiceDirection} min={-1} max={1} step={0.5} onChange={(v) => set({ practiceDirection: v })} />
        </>
      )}
      <Row label={t('assistance')}>
        {(['casual', 'standard', 'expert'] as AssistLevel[]).map((a) => (
          <Chip key={a} active={s.assist[0] === a} onClick={() => set({ assist: [a, s.equalAssist ? a : s.assist[1]] })}>
            {t(`assist_${a}` as MsgKey)}
          </Chip>
        ))}
      </Row>
      {s.playerMode === 'versus' && (
        <label className="mt-3 flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-6 w-6 accent-[#c6ff3d]" checked={s.equalAssist} onChange={(e) => set({ equalAssist: e.target.checked })} />
          {t('equalAssist')}
        </label>
      )}
      {s.playerMode === 'versus' && !s.equalAssist && (
        <Row label={`${t('assistance')} · ${t('player2')}`}>
          {(['casual', 'standard', 'expert'] as AssistLevel[]).map((a) => (
            <Chip key={a} active={s.assist[1] === a} onClick={() => set({ assist: [s.assist[0], a] })}>
              {t(`assist_${a}` as MsgKey)}
            </Chip>
          ))}
        </Row>
      )}

      <button className="mt-6 text-left font-display text-lg font-semibold uppercase italic tracking-wide text-night-300" onClick={() => setMore((m) => !m)}>
        {more ? '▾' : '▸'} {t('options')}
      </button>
      {more && (
        <div className="flex flex-col">
          <Row label={t('ballSpeed')}>
            {(['slow', 'normal', 'fast'] as BallSpeed[]).map((b) => (
              <Chip key={b} active={s.ballSpeed === b} onClick={() => set({ ballSpeed: b })}>
                {t(`speed_${b}` as MsgKey)}
              </Chip>
            ))}
          </Row>
          <Row label={t('camera')}>
            {(['standard', 'high', 'close', 'beginner'] as CameraPreset[]).map((c) => (
              <Chip key={c} active={s.camera === c} onClick={() => set({ camera: c })}>
                {t(`cam_${c}` as MsgKey)}
              </Chip>
            ))}
          </Row>
          {s.mode === 'quick' && (
            <label className="mt-4 flex items-center gap-3 text-sm">
              <input type="checkbox" className="h-6 w-6 accent-[#c6ff3d]" checked={s.quickNoAd} onChange={(e) => set({ quickNoAd: e.target.checked })} />
              {t('noAd')}
            </label>
          )}
          {s.mode === 'full' && (
            <>
              <Row label={t('bestOf')}>
                {([3, 5] as const).map((n) => (
                  <Chip key={n} active={s.fullBestOf === n} onClick={() => set({ fullBestOf: n })}>
                    {n}
                  </Chip>
                ))}
              </Row>
              <Row label={t('finalSet')}>
                {(['tiebreak', 'advantage', 'matchTiebreak'] as const).map((f) => (
                  <Chip key={f} active={s.finalSet === f} onClick={() => set({ finalSet: f })}>
                    {t(`final_${f}` as MsgKey)}
                  </Chip>
                ))}
              </Row>
            </>
          )}
          {s.mode === 'tiebreak' && (
            <Row label={t('targetPoints')}>
              {([7, 10] as const).map((n) => (
                <Chip key={n} active={s.tiebreakTarget === n} onClick={() => set({ tiebreakTarget: n })}>
                  {n}
                </Chip>
              ))}
            </Row>
          )}
          {s.mode === 'arcade' && (
            <Row label={t('targetPoints')}>
              {[7, 11, 15, 21].map((n) => (
                <Chip key={n} active={s.arcadeTarget === n} onClick={() => set({ arcadeTarget: n })}>
                  {n}
                </Chip>
              ))}
            </Row>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
            {(
              [
                ['showSpeed', 'showSpeed'],
                ['showBounceMarker', 'bounceMarker'],
                ['ballTrail', 'ballTrail'],
                ['cinematics', 'cinematics'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" className="h-6 w-6 accent-[#c6ff3d]" checked={s[k]} onChange={(e) => set({ [k]: e.target.checked })} />
                {t(label)}
              </label>
            ))}
          </div>
          <Slider label={`${t('tvLag')} (${s.displayLatencyMs} ms)`} value={s.displayLatencyMs} min={0} max={200} step={10} onChange={(v) => set({ displayLatencyMs: v })} />
          <AudioControls room={room} set={set} />
          <Button variant="danger" className="mt-6" onClick={() => void command({ type: 'endSession' })}>
            {t('endSession')}
          </Button>
        </div>
      )}
      <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-night-950 via-night-950 to-transparent px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6">
        {err && <div className="mb-2 text-sm text-danger">{err}</div>}
        <Button
          big
          className="w-full"
          disabled={!canStart}
          data-testid="start-match"
          onClick={() => {
            void command({ type: 'start' }).then((r) => setErr(r.ok ? null : r.error === 'needTwoPlayers' ? t('needTwo') : (r.error ?? null)));
          }}
        >
          {canStart ? t('startMatch') : s.playerMode === 'versus' && !twoReady ? t('needTwo') : t('waitingForPlayers')}
        </Button>
      </div>
    </div>
  );
}

export function AudioControls({ room, set }: { room: PublicRoomState; set: (p: Partial<MatchSettings>) => void }) {
  const { t } = useT();
  const a = room.settings.audio;
  const upd = (p: Partial<MatchSettings['audio']>) => set({ audio: { ...a, ...p } });
  return (
    <div className="mt-4">
      <SectionLabel>{t('volume')}</SectionLabel>
      <Slider label={t('volume')} value={a.master} onChange={(v) => upd({ master: v })} />
      <Slider label={t('music')} value={a.music} onChange={(v) => upd({ music: v })} />
      <Slider label={t('sfx')} value={a.sfx} onChange={(v) => upd({ sfx: v })} />
      <Slider label={t('crowd')} value={a.crowd} onChange={(v) => upd({ crowd: v })} />
      <Slider label={t('commentary')} value={a.commentary} onChange={(v) => upd({ commentary: v })} />
      <div className="mt-2 flex gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-6 w-6 accent-[#c6ff3d]" checked={a.musicEnabled} onChange={(e) => upd({ musicEnabled: e.target.checked })} />
          {t('music')}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-6 w-6 accent-[#c6ff3d]" checked={a.commentaryEnabled} onChange={(e) => upd({ commentaryEnabled: e.target.checked })} />
          {t('commentary')}
        </label>
      </div>
    </div>
  );
}
