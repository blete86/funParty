import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Crown,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { keys, useInvalidate, usePlayers } from '../../hooks/queries';
import { api } from '../../lib/api';
import {
  ARCADE_GAMES,
  clearArcadeSession,
  getEffectiveArcadeRules,
  type ArcadeGameId,
  type SavedArcadeSessionSummary,
} from '../../lib/arcadeStore';
import { PLAYER_COLORS } from '../../lib/constants';
import { useViewOnlyMode } from '../../lib/editLock';
import { alpha, cn } from '../../lib/utils';
import { ArcadeGameHeroArt } from '../ArcadeVisuals3D';
import { PlayerAvatar } from '../PlayerAvatar';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { ArcadeGameSettingsDialog, ArcadeRulesSheet } from './ArcadeRulesAndSettingsModal';

export interface ArcadeSeat {
  id: string;
  name: string;
  avatar: string;
  color: string;
  isCpu: boolean;
  cpuLevel?: 'normal' | 'expert';
}

const CPU_PROFILES = [
  { name: 'CPU Crupier', avatar: '🤖', color: '#06B6D4' },
  { name: 'CPU Tahúr', avatar: '🦊', color: '#F59E0B' },
  { name: 'CPU Reina', avatar: '👑', color: '#EC4899' },
  { name: 'CPU Audaz', avatar: '🐺', color: '#10B981' },
  { name: 'CPU As', avatar: '🎯', color: '#8B5CF6' },
];

export function playSoftDiceOrCardSound(enabled: boolean, kind: 'dice' | 'card' = 'dice') {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AC =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const steps = kind === 'dice' ? [0, 0.055, 0.11] : [0, 0.04];
    steps.forEach((delay, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'dice' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime((kind === 'dice' ? 200 : 420) + idx * 75 + Math.random() * 35, ctx.currentTime + delay);
      gain.gain.setValueAtTime(0.055, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.05);
    });
    setTimeout(() => void ctx.close().catch(() => {}), 320);
  } catch {
    // ignore
  }
}

export async function recordArcadeResultInStats(opts: {
  catalogGameId: string;
  gameTitleOverride?: string;
  winCondition: 'high' | 'low';
  seats: ArcadeSeat[];
  finalTotals: Record<string, number>;
}): Promise<string | null> {
  try {
    const m = await api.matches.create({
      game_id: opts.catalogGameId,
      match_origin: 'arcade',
      players: opts.seats.map((s) => ({
        id: s.id,
        name: s.name,
        avatar: s.avatar,
        color: s.color,
        is_cpu: s.isCpu,
        cpu_level: s.cpuLevel,
      })),
      settings: {
        mode: 'points',
        win_condition: opts.winCondition,
        end_type: 'manual',
        target_score: null,
        rounds_count: null,
        start_score: 0,
      },
    });

    await api.matches.addRound(
      m.id,
      opts.seats.map((s) => ({
        player_id: s.id,
        value: Math.round((opts.finalTotals[s.id] ?? 0) * 100) / 100,
      })),
    );
    await api.matches.finish(m.id);
    return m.id;
  } catch {
    return null;
  }
}

export function ArcadeMatchSetupCard({
  gameId,
  customCover,
  savedSummary,
  maxPlayers = 6,
  rulesHighlight,
  onBackToLobby,
  onResumeSaved,
  onDiscardSaved,
  onStartNew,
}: {
  gameId: ArcadeGameId;
  customCover?: string | null;
  savedSummary?: SavedArcadeSessionSummary | null;
  maxPlayers?: number;
  rulesHighlight?: React.ReactNode;
  onBackToLobby: () => void;
  onResumeSaved?: () => void;
  onDiscardSaved?: () => void;
  onStartNew: (cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) => void;
}) {
  const meta = ARCADE_GAMES.find((g) => g.id === gameId)!;
  const [viewOnly] = useViewOnlyMode();
  const { data: savedPlayers = [] } = usePlayers();

  // Ningún jugador habitual marcado por defecto al entrar (tal como pidió el usuario)
  const [selectedHumanIds, setSelectedHumanIds] = useState<string[]>([]);
  const [guestName, setGuestName] = useState('');
  const [guests, setGuests] = useState<{ id: string; name: string; avatar: string; color: string }[]>([]);
  const [cpuCount, setCpuCount] = useState<number>(1);
  const [cpuLevel, setCpuLevel] = useState<'normal' | 'expert'>('expert');
  const [recordInStats, setRecordInStats] = useState<boolean>(true);
  const [soundOn, setSoundOn] = useState<boolean>(true);

  const [viewOnly] = useViewOnlyMode();
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'options' | 'rules' | 'cards'>('options');

  const effRules = getEffectiveArcadeRules(gameId);

  function toggleHuman(pid: string) {
    setSelectedHumanIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));
  }

  function addGuest(e: React.FormEvent) {
    e.preventDefault();
    const clean = guestName.trim();
    if (!clean) return;
    const idx = guests.length + selectedHumanIds.length;
    setGuests((prev) => [
      ...prev,
      {
        id: `guest-${Date.now().toString(36)}`,
        name: clean,
        avatar: ['🎲', '😎', '🔥', '🌟', '🦁', '🚀'][idx % 6],
        color: PLAYER_COLORS[idx % PLAYER_COLORS.length].hex,
      },
    ]);
    setGuestName('');
  }

  function handleLaunch() {
    const built: ArcadeSeat[] = [];
    for (const pid of selectedHumanIds) {
      const p = savedPlayers.find((x) => x.id === pid);
      if (p) built.push({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, isCpu: false });
    }
    for (const g of guests) built.push({ ...g, isCpu: false });

    if (built.length === 0) {
      return toast.error('Toca al menos un jugador humano (o escribe un invitado) para empezar a jugar.');
    }

    const usedColors = new Set(built.map((b) => b.color.toUpperCase()));
    const allowedCpu = Math.max(0, Math.min(cpuCount, maxPlayers - built.length));
    for (let i = 0; i < allowedCpu; i++) {
      const prof = CPU_PROFILES[i % CPU_PROFILES.length];
      let col = prof.color.toUpperCase();
      if (usedColors.has(col)) {
        col = (PLAYER_COLORS.find((c) => !usedColors.has(c.hex.toUpperCase())) ?? PLAYER_COLORS[i % PLAYER_COLORS.length]).hex;
      }
      usedColors.add(col);
      built.push({
        id: `cpu-bot-${i + 1}`,
        name: allowedCpu === 1 ? 'CPU Rival' : prof.name,
        avatar: prof.avatar,
        color: col,
        isCpu: true,
        cpuLevel,
      });
    }

    if (built.length > maxPlayers) {
      return toast.error(`Máximo ${maxPlayers} jugadores en total para ${meta.title}.`);
    }

    clearArcadeSession(gameId);
    onStartNew({ seats: built, recordInStats, soundOn });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToLobby}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-bold text-zinc-200 hover:bg-surface-2"
          >
            <ArrowLeft className="size-4" /> Salón
          </button>
          <span className="rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[11px] font-bold text-zinc-300">
            {meta.badge} · {meta.playersLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-bold text-zinc-200 hover:bg-surface-2"
          >
            <BookOpen className="size-4 text-violet-400" /> Cómo se juega
          </button>
          {!viewOnly && (
            <button
              type="button"
              onClick={() => {
                setSettingsTab('options');
                setSettingsOpen(true);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-bold text-zinc-200 hover:bg-surface-2"
            >
              <SlidersHorizontal className="size-4 text-amber-400" /> Ajustes{meta.isCardGame ? ' y Cartas' : ''}
            </button>
          )}
        </div>
      </div>

      {savedSummary && onResumeSaved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-emerald-500/50 bg-emerald-500/12 p-4 shadow-md">
          <div>
            <p className="text-[11px] font-extrabold tracking-wider text-emerald-300 uppercase">
              Partida en curso guardada automáticamente
            </p>
            <p className="mt-0.5 text-sm font-extrabold text-zinc-50">{savedSummary.label}</p>
            <p className="text-xs text-zinc-300">Jugadores: {savedSummary.playersText}</p>
          </div>
          <div className="flex items-center gap-2">
            {onDiscardSaved && (
              <Button variant="outline" size="sm" onClick={onDiscardSaved}>
                <Trash2 className="size-3.5 text-rose-400" /> Descartar
              </Button>
            )}
            <Button className="bg-emerald-600 hover:bg-emerald-500" onClick={onResumeSaved}>
              <Play className="size-4 fill-current" /> Continuar partida
            </Button>
          </div>
        </div>
      )}

      <div className="card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-4">
          <ArcadeGameHeroArt gameId={gameId} customSrc={customCover} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-black tracking-tight text-zinc-50">{meta.title}</h1>
            <p className="mt-1 text-xs leading-relaxed text-zinc-300">{meta.subtitle}</p>
          </div>
        </div>
        {!viewOnly && meta.isCardGame && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setSettingsTab('cards');
              setSettingsOpen(true);
            }}
          >
            🃏 Personalizar imágenes de cartas
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="card space-y-3 p-4 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-violet-400" />
              <h2 className="text-sm font-extrabold text-zinc-100">
                1. Elige quién juega ({selectedHumanIds.length + guests.length} seleccionados)
              </h2>
            </div>
            <span className="text-[11px] text-zinc-400">Máx. {maxPlayers} asientos</span>
          </div>

          {savedPlayers.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {savedPlayers.map((p) => {
                const active = selectedHumanIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleHuman(p.id)}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-bold transition-all active:scale-95',
                      active
                        ? 'border-2 text-zinc-50 shadow-md'
                        : 'border-line bg-surface-2/40 text-zinc-400 hover:bg-surface-2',
                    )}
                    style={active ? { borderColor: p.color, background: alpha(p.color, 0.18) } : undefined}
                  >
                    <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                    <span>{p.name}</span>
                    {active && <Check className="size-3.5 text-emerald-400" />}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-zinc-400">
              No tienes jugadores habituales guardados todavía. Escribe un nombre abajo para añadirte.
            </p>
          )}

          {guests.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {guests.map((g) => (
                <span
                  key={g.id}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-2.5 py-1 text-xs font-bold text-zinc-100"
                >
                  <span>{g.avatar}</span>
                  <span>{g.name}</span>
                  <button
                    type="button"
                    onClick={() => setGuests((prev) => prev.filter((x) => x.id !== g.id))}
                    className="ml-1 text-zinc-400 hover:text-rose-300"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}

          <form onSubmit={addGuest} className="flex gap-2 pt-1">
            <input
              className="field h-10 flex-1 text-xs"
              placeholder="O escribe el nombre de un jugador invitado..."
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
            />
            <Button type="submit" variant="secondary" className="h-10 shrink-0 text-xs" disabled={!guestName.trim()}>
              <UserPlus className="size-3.5" /> Añadir
            </Button>
          </form>
        </div>

        <div className="card space-y-3.5 p-4 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Bot className="size-4 text-cyan-400" />
            <h2 className="text-sm font-extrabold text-zinc-100">2. Rivales CPU (locales, sin gastar IA)</h2>
          </div>

          <div>
            <label className="label text-xs">Número de jugadores CPU</label>
            <div className="grid grid-cols-5 gap-1.5">
              {[0, 1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCpuCount(n)}
                  className={cn(
                    'flex h-10 items-center justify-center rounded-xl border font-mono text-sm font-extrabold transition-all',
                    cpuCount === n
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-sm'
                      : 'border-line bg-surface-2/50 text-zinc-400 hover:bg-surface-2',
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          {cpuCount > 0 && (
            <div>
              <label className="label text-xs">Nivel de la CPU</label>
              <Segmented
                value={cpuLevel}
                onChange={(v) => setCpuLevel(v)}
                options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'expert', label: 'Experto' },
                ]}
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/40 px-3 py-2 text-xs">
            <label className="flex flex-1 cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={recordInStats}
                onChange={(e) => setRecordInStats(e.target.checked)}
                className="size-4 accent-violet-500"
              />
              <span>Guardar en Stats › Salón</span>
            </label>
            <button
              type="button"
              onClick={() => setSoundOn((s) => !s)}
              className="rounded-lg border border-line bg-surface p-1.5 text-zinc-300"
              title="Sonido"
            >
              {soundOn ? <Volume2 className="size-4 text-violet-400" /> : <VolumeX className="size-4" />}
            </button>
          </div>

          <Button className="h-12 w-full text-base" style={{ background: meta.color }} onClick={handleLaunch}>
            <Play className="size-5 fill-current" /> ¡Empezar nueva partida!
          </Button>
        </div>
      </div>

      {/* Resumen de reglas siempre visible con botón de abrir reglamento completo */}
      <div className="card space-y-2.5 p-4 text-xs leading-relaxed text-zinc-300">
        <div className="flex items-center justify-between gap-2">
          <p className="font-extrabold text-zinc-100">📖 Resumen rápido y reglas de {meta.title}</p>
          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="text-xs font-bold text-violet-400 hover:underline"
          >
            Ver reglas completas paso a paso →
          </button>
        </div>
        <p className="text-zinc-300">
          <b>Objetivo:</b> {effRules.objective}
        </p>
        {rulesHighlight}
      </div>

      <ArcadeRulesSheet
        gameId={gameId}
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        onOpenSettings={
          viewOnly
            ? undefined
            : () => {
                setSettingsTab('options');
                setSettingsOpen(true);
              }
        }
      />

      <ArcadeGameSettingsDialog
        gameId={gameId}
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}

export function ArcadeTopBar({
  gameId,
  title,
  eyebrow,
  soundOn,
  onToggleSound,
  onBackToLobby,
  onRestartSetup,
}: {
  gameId?: ArcadeGameId;
  title: string;
  eyebrow: string;
  soundOn: boolean;
  onToggleSound: () => void;
  onBackToLobby: () => void;
  onRestartSetup: () => void;
}) {
  const [viewOnly] = useViewOnlyMode();
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line-strong bg-surface/90 px-3.5 py-2.5 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBackToLobby}
            title="Volver al Salón (tu partida queda guardada automáticamente)"
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-line-strong bg-surface-2 px-2.5 text-xs font-bold text-zinc-200 hover:bg-surface-3"
          >
            <ArrowLeft className="size-4" /> Salón
          </button>
          <div>
            <p className="text-[10px] font-extrabold tracking-[0.15em] text-violet-400 uppercase">{eyebrow}</p>
            <h1 className="text-sm font-extrabold text-zinc-50 sm:text-base">{title}</h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {gameId && (
            <>
              <button
                type="button"
                onClick={() => setRulesOpen(true)}
                title="Ver reglas del juego"
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-surface-2 px-2.5 text-xs font-bold text-zinc-200 hover:bg-surface-3"
              >
                <BookOpen className="size-3.5 text-violet-400" />
                <span className="hidden sm:inline">Reglas</span>
              </button>
              {!viewOnly && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  title="Ajustes del juego e imágenes de cartas"
                  className="flex size-9 items-center justify-center rounded-xl border border-line bg-surface-2 text-zinc-200 hover:bg-surface-3"
                >
                  <SlidersHorizontal className="size-4 text-amber-400" />
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            aria-label="Sonido"
            className="flex size-9 items-center justify-center rounded-xl border border-line bg-surface-2 text-zinc-300 hover:bg-surface-3"
          >
            {soundOn ? <Volume2 className="size-4 text-violet-400" /> : <VolumeX className="size-4" />}
          </button>
          <Button variant="outline" size="sm" onClick={onRestartSetup}>
            <RotateCcw className="size-3.5" /> Mesa
          </Button>
        </div>
      </div>

      {gameId && (
        <>
          <ArcadeRulesSheet
            gameId={gameId}
            open={rulesOpen}
            onClose={() => setRulesOpen(false)}
            onOpenSettings={viewOnly ? undefined : () => setSettingsOpen(true)}
          />
          <ArcadeGameSettingsDialog
            gameId={gameId}
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
          />
        </>
      )}
    </>
  );
}

export function ArcadeVictoryBanner({
  ranking,
  unitLabel = 'pts',
  savedToStats,
  onRematch,
  onChangeSetup,
  onBackToLobby,
}: {
  ranking: { seat: ArcadeSeat; total: number }[];
  unitLabel?: string;
  savedToStats: boolean;
  onRematch: () => void;
  onChangeSetup: () => void;
  onBackToLobby: () => void;
}) {
  const invalidate = useInvalidate();
  useEffect(() => {
    if (savedToStats) {
      void invalidate(keys.matches, keys.stats);
    }
  }, [savedToStats, invalidate]);

  const winner = ranking[0];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className="card space-y-3 border-amber-500/40 bg-gradient-to-br from-amber-500/15 via-surface to-violet-500/10 p-5 text-center"
    >
      <Crown className="mx-auto size-10 text-amber-400" />
      <h2 className="text-2xl font-black text-zinc-50">
        ¡{winner?.seat.name} gana con {winner?.total} {unitLabel}!
      </h2>
      <div className="mx-auto flex max-w-xl flex-wrap justify-center gap-2 pt-1">
        {ranking.map((r, i) => (
          <div
            key={r.seat.id}
            className={cn(
              'flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-sm',
              i === 0 ? 'border-amber-400 bg-amber-500/20 font-extrabold text-white' : 'border-line bg-surface-2/70',
            )}
          >
            <span className="font-mono text-xs text-zinc-400">{i + 1}º</span>
            <span>{r.seat.avatar}</span>
            <span>{r.seat.name}</span>
            <span className="font-mono font-black" style={{ color: r.seat.color }}>
              {r.total} {unitLabel}
            </span>
          </div>
        ))}
      </div>
      {savedToStats && (
        <p className="text-xs text-emerald-300">
          ✓ Resultado registrado en{' '}
          <Link to="/dashboard" className="font-bold underline">
            Stats › Salón · Partidas individuales
          </Link>
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2 pt-2">
        <Button onClick={onRematch}>
          <RotateCcw className="size-4" /> Jugar revancha
        </Button>
        <Button variant="secondary" onClick={onChangeSetup}>
          Cambiar jugadores
        </Button>
        <Button variant="outline" onClick={onBackToLobby}>
          Volver al Salón
        </Button>
      </div>
    </motion.div>
  );
}
