import { useQueryClient } from '@tanstack/react-query';
import { Mic, Send, Volume2, VolumeX, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { keys } from '../hooks/queries';
import { api } from '../lib/api';
import {
  emitPanel,
  getRecognition,
  isSpeechRecognitionSupported,
  speak,
  translateMicError,
  unlockAudioOutput,
} from '../lib/speech';
import type { Game, Match, MatchPlayer, Player } from '../lib/types';
import { fmt, joinNames } from '../lib/utils';
import { matchName, parseCommand } from '../lib/voice';
import {
  DEFAULT_VOICE_CONFIG,
  loadVoiceConfig,
  saveVoiceConfig,
  VOICE_CONFIG_EVENT,
  type VoiceUserConfig,
} from '../lib/voiceConfig';

const ORDINALS = ['Primero', 'Segundo', 'Tercero', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo'];

function findSeatByText(playerText: string, players: MatchPlayer[]): MatchPlayer | null {
  return (
    matchName(playerText, players) ??
    players.find((p) => p.member_names.some((n) => matchName(playerText, [{ name: n }]))) ??
    null
  );
}

/** Botón flotante del micrófono + panel "Comando de voz" (admite voz y texto). */
export function VoiceButton() {
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceCfg, setVoiceCfg] = useState<VoiceUserConfig>(DEFAULT_VOICE_CONFIG);

  const recRef = useRef<ReturnType<typeof getRecognition>>(null);
  const latestHeardRef = useRef('');
  const executedRef = useRef(false);

  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const supported = isSpeechRecognitionSupported();

  const routeMatchId = location.pathname.match(/^\/partida\/([^/]+)/)?.[1] ?? null;

  useEffect(() => {
    const reload = () => void loadVoiceConfig().then(setVoiceCfg);
    reload();
    window.addEventListener(VOICE_CONFIG_EVENT, reload);
    return () => window.removeEventListener(VOICE_CONFIG_EVENT, reload);
  }, []);

  const say = (msg: string) => {
    speak(msg, { enabled: voiceCfg.ttsEnabled, rate: voiceCfg.ttsRate });
  };

  const refresh = (m?: Match) => {
    if (m) qc.setQueryData(keys.match(m.id), m);
    qc.invalidateQueries({ queryKey: keys.matches, exact: true });
    qc.invalidateQueries({ queryKey: keys.stats });
  };

  async function load() {
    const [games, players, matches, cfg] = await Promise.all([
      qc.fetchQuery({ queryKey: keys.games, queryFn: api.games.list, staleTime: 30_000 }),
      qc.fetchQuery({ queryKey: keys.players, queryFn: api.players.list, staleTime: 30_000 }),
      qc.fetchQuery({ queryKey: keys.matches, queryFn: api.matches.list, staleTime: 0 }),
      loadVoiceConfig(),
    ]);
    setVoiceCfg(cfg);
    return { games: games as Game[], players: players as Player[], matches: matches as Match[], cfg };
  }

  function openMatch(matches: Match[]) {
    return (
      matches.find((m) => m.id === routeMatchId && m.status === 'active') ??
      matches.find((m) => m.status === 'active') ??
      null
    );
  }

  async function execute(raw: string) {
    const input = raw.trim();
    if (!input) return;
    unlockAudioOutput();
    setBusy(true);
    try {
      const { games, players, matches, cfg } = await load();
      const cmd = parseCommand(input, games, cfg);
      const current = openMatch(matches);
      const needMatch = (gameFilter?: Game | null) => {
        const target = gameFilter
          ? matches.find((m) => m.status === 'active' && m.game_id === gameFilter.id)
          : current;
        if (!target) {
          throw new Error(
            gameFilter ? `No hay ninguna partida de ${gameFilter.name} en curso` : 'No hay ninguna partida en curso',
          );
        }
        return target;
      };

      switch (cmd.type) {
        case 'score': {
          const target = needMatch(cmd.game);
          const seat = findSeatByText(cmd.playerText, target.players);
          if (!seat) throw new Error(`No encuentro a «${cmd.playerText}» en la partida de ${target.game_name}`);
          const m = await api.matches.score(target.id, seat.id, cmd.value);
          refresh(m);
          const msg = `${m.game_name}: ${seat.name} ${cmd.value > 0 ? '+' : ''}${fmt(cmd.value)} ${m.settings.entry_label} (total ${fmt(m.totals[seat.id])})`;
          toast.success(msg);
          say(`${seat.name}, ${fmt(cmd.value)}. Total ${fmt(m.totals[seat.id])}`);
          if (target.id !== routeMatchId) navigate(`/partida/${m.id}`);
          break;
        }

        case 'score_multi': {
          const target = needMatch(cmd.game);
          const seats: MatchPlayer[] = [];
          const missing: string[] = [];
          for (const pTxt of cmd.playerTexts) {
            const seat = findSeatByText(pTxt, target.players);
            if (!seat) missing.push(pTxt);
            else if (!seats.some((s) => s.id === seat.id)) seats.push(seat);
          }
          if (missing.length) {
            throw new Error(`No encuentro a «${missing.join(', ')}» en la partida de ${target.game_name}`);
          }
          if (!seats.length) {
            throw new Error('No se ha identificado ningún jugador de la partida.');
          }
          let updatedMatch = target;
          for (const seat of seats) {
            updatedMatch = await api.matches.score(target.id, seat.id, cmd.value);
          }
          refresh(updatedMatch);
          const namesStr = joinNames(seats.map((s) => s.name));
          const signVal = `${cmd.value > 0 ? '+' : ''}${fmt(cmd.value)}`;
          toast.success(`${updatedMatch.game_name}: ${signVal} ${updatedMatch.settings.entry_label} a ${namesStr}`);
          say(`Anotados ${fmt(cmd.value)} ${updatedMatch.settings.entry_label} a ${namesStr}`);
          if (target.id !== routeMatchId) navigate(`/partida/${updatedMatch.id}`);
          break;
        }

        case 'score_all': {
          const target = needMatch(cmd.game);
          let updatedMatch: Match;
          if (target.settings.entry_mode === 'round' && target.round_complete) {
            // Si estamos al inicio de una ronda limpia, anotamos la ronda entera de golpe
            updatedMatch = await api.matches.addRound(
              target.id,
              target.players.map((p) => ({ player_id: p.id, value: cmd.value })),
            );
          } else {
            updatedMatch = target;
            for (const seat of target.players) {
              updatedMatch = await api.matches.score(target.id, seat.id, cmd.value);
            }
          }
          refresh(updatedMatch);
          const signVal = `${cmd.value > 0 ? '+' : ''}${fmt(cmd.value)}`;
          toast.success(
            `${updatedMatch.game_name}: ${signVal} ${updatedMatch.settings.entry_label} a todos los jugadores`,
          );
          say(`Anotados ${fmt(cmd.value)} ${updatedMatch.settings.entry_label} a todos los jugadores`);
          if (target.id !== routeMatchId) navigate(`/partida/${updatedMatch.id}`);
          break;
        }

        case 'all_scores': {
          const m = needMatch();
          const lines: string[] = [];
          const speechParts: string[] = [];
          m.ranking.forEach((r, idx) => {
            const p = m.players.find((x) => x.id === r.player_id);
            if (!p) return;
            const ord = ORDINALS[r.position - 1] ?? `Puesto ${r.position}`;
            lines.push(`${r.position}º ${p.name}: ${fmt(r.total)}`);
            speechParts.push(
              idx === 0 || m.ranking[idx - 1]?.position !== r.position
                ? `${ord}, ${p.name} con ${fmt(r.total)}`
                : `empatado con ${p.name}, ${fmt(r.total)}`,
            );
          });
          const speechMsg = `${speechParts.join('. ')} ${m.settings.entry_label}.`;
          toast.success(`Clasificación · ${m.game_name}`, { description: lines.join(' · ') });
          say(speechMsg);
          break;
        }

        case 'who': {
          const m = needMatch();
          const leaders = m.ranking.filter((r) => r.position === 1);
          const names = leaders.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? '');
          const total = fmt(leaders[0]?.total ?? 0);
          const msg =
            names.length > 1
              ? `Van empatados en cabeza ${joinNames(names)} con ${total} ${m.settings.entry_label}`
              : `Va ganando ${names[0]} con ${total} ${m.settings.entry_label}`;
          toast.success(msg);
          say(msg);
          break;
        }

        case 'losing': {
          const m = needMatch();
          const maxPos = Math.max(...m.ranking.map((r) => r.position));
          const losers = m.ranking.filter((r) => r.position === maxPos);
          const names = losers.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? '');
          const total = fmt(losers[0]?.total ?? 0);
          const allTied = maxPos === 1 && m.players.length > 1;
          const msg = allTied
            ? `Todos van empatados a ${total} ${m.settings.entry_label}`
            : names.length > 1
              ? `Van perdiendo empatados ${joinNames(names)} con ${total} ${m.settings.entry_label}`
              : `Va perdiendo ${names[0]} con ${total} ${m.settings.entry_label}`;
          toast.success(msg);
          say(msg);
          break;
        }

        case 'create': {
          if (!cmd.game) throw new Error(`No conozco el juego «${cmd.gameText}»`);
          const g = cmd.game;
          const favs = players.filter((p) => p.favorite);
          const wanted = cmd.count ?? Math.min(favs.length, g.max_players);
          const chosen = favs.slice(0, wanted);
          if (g.teams || chosen.length < Math.max(g.min_players, wanted)) {
            toast.message(`Elige los jugadores para ${g.name}`);
            navigate(`/nueva?juego=${encodeURIComponent(g.id)}`);
            break;
          }
          const m = await api.matches.create({ game_id: g.id, players: chosen.map((p) => ({ id: p.id })) });
          refresh(m);
          toast.success(`Partida de ${g.name} creada con ${chosen.map((p) => p.name).join(', ')}`);
          say(`Partida de ${g.name} creada`);
          navigate(`/partida/${m.id}`);
          break;
        }

        case 'finish': {
          const m = await api.matches.finish(needMatch().id);
          refresh(m);
          const winners = m.players.filter((p) => m.winner_ids.includes(p.id)).map((p) => p.name);
          const msg = winners.length > 1 ? `Empate: ganan ${joinNames(winners)}` : `¡Gana ${winners[0] ?? 'nadie'}!`;
          toast.success(msg);
          say(msg);
          navigate(`/partida/${m.id}`);
          break;
        }

        case 'undo': {
          const m = await api.matches.undo(needMatch().id);
          refresh(m);
          toast('Deshecho');
          say('Última anotación deshecha');
          break;
        }

        case 'skip': {
          const m = await api.matches.skip(needMatch().id);
          refresh(m);
          const next = m.players.find((p) => p.id === m.current_player_id);
          const msg = `Turno de ${next?.name ?? '—'}`;
          toast(msg);
          say(msg);
          break;
        }

        case 'summary':
        case 'rules': {
          const m = needMatch();
          if (m.id !== routeMatchId) navigate(`/partida/${m.id}?ver=${cmd.type === 'summary' ? 'resumen' : 'normas'}`);
          else emitPanel(cmd.type);
          break;
        }

        default:
          throw new Error(`No he entendido «${input}». Puedes añadir esa frase en Ajustes › Voz.`);
      }
      setOpen(false);
      setText('');
      setHeard('');
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      toast.error(errMsg);
      say(errMsg);
    } finally {
      setBusy(false);
    }
  }

  /**
   * Inicia el reconocimiento DIRECTAMENTE dentro del evento de clic del usuario
   * (imprescindible en Safari iOS, PWAs instaladas y Chrome móvil para que no se bloquee en silencio).
   */
  function startListeningFromGesture() {
    unlockAudioOutput();
    setMicError(null);
    const rec = getRecognition();
    if (!rec) {
      setMicError('Este navegador no soporta reconocimiento de voz por micrófono. Escribe el comando abajo.');
      return;
    }

    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }

    recRef.current = rec;
    latestHeardRef.current = '';
    executedRef.current = false;
    setHeard('');

    rec.onstart = () => {
      setListening(true);
      setMicError(null);
    };

    rec.onresult = (e) => {
      let finalTxt = '';
      let interimTxt = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalTxt += r[0].transcript;
        else interimTxt += r[0].transcript;
      }
      const combined = (finalTxt + ' ' + interimTxt).replace(/\s+/g, ' ').trim();
      latestHeardRef.current = combined;
      setHeard(combined);

      // Si el motor ya marcó frase final, paramos y ejecutamos sin esperar varios segundos de silencio extra
      if (finalTxt.trim() && !executedRef.current) {
        executedRef.current = true;
        try {
          rec.stop();
        } catch {
          // ignore
        }
        setListening(false);
        void execute(finalTxt.trim());
      }
    };

    rec.onerror = (e) => {
      setListening(false);
      const msg = translateMicError(e.error);
      if (msg) {
        setMicError(msg);
        toast.error(msg);
      }
    };

    rec.onend = () => {
      setListening(false);
      // En móviles/Safari a veces corta con texto provisional sin llegar a disparar isFinal=true
      if (!executedRef.current && latestHeardRef.current.trim()) {
        executedRef.current = true;
        void execute(latestHeardRef.current.trim());
      }
    };

    try {
      setListening(true);
      rec.start();
    } catch (err) {
      setListening(false);
      setMicError((err as Error)?.message || 'No se pudo iniciar el micrófono. Pulsa el botón central para reintentar.');
    }
  }

  function openModalAndListen() {
    setOpen(true);
    if (supported) {
      startListeningFromGesture();
    } else {
      unlockAudioOutput();
    }
  }

  function closeModal() {
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    setListening(false);
    setHeard('');
    setMicError(null);
    setOpen(false);
  }

  async function toggleTtsQuick() {
    unlockAudioOutput();
    const next = { ...voiceCfg, ttsEnabled: !voiceCfg.ttsEnabled };
    await saveVoiceConfig(next);
    setVoiceCfg(next);
    if (next.ttsEnabled) {
      speak('Respuestas por voz activadas', { enabled: true, rate: next.ttsRate });
    }
  }

  return (
    <>
      <button
        aria-label="Comando de voz"
        onClick={openModalAndListen}
        className="fixed right-4 bottom-[84px] z-50 flex size-16 items-center justify-center rounded-full bg-violet-600 text-white shadow-[0_10px_40px_-8px_rgba(139,92,246,0.8)] transition-transform duration-150 hover:bg-violet-500 active:scale-90"
      >
        <Mic className="size-6" />
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
              <motion.div
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={closeModal}
              />
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                className="relative w-full max-w-md rounded-2xl border border-line bg-[#0e0f18] p-5 shadow-2xl"
                role="dialog"
                aria-label="Comando de voz"
              >
                <div className="flex items-center justify-between">
                  <p className="eyebrow text-[11px]">Comando de voz</p>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleTtsQuick}
                      title={voiceCfg.ttsEnabled ? 'Silenciar respuesta por voz' : 'Activar respuesta por voz'}
                      aria-label={voiceCfg.ttsEnabled ? 'Silenciar respuesta por voz' : 'Activar respuesta por voz'}
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-surface-2 hover:text-zinc-100"
                    >
                      {voiceCfg.ttsEnabled ? <Volume2 className="size-4 text-violet-300" /> : <VolumeX className="size-4" />}
                    </button>
                    <button
                      type="button"
                      aria-label="Cerrar"
                      onClick={closeModal}
                      className="rounded-lg p-1 text-zinc-400 hover:text-zinc-100"
                    >
                      <X className="size-5" />
                    </button>
                  </div>
                </div>

                <div className="my-4 flex flex-col items-center gap-3">
                  <button
                    type="button"
                    onClick={() => (listening ? recRef.current?.stop() : startListeningFromGesture())}
                    disabled={!supported}
                    aria-label={listening ? 'Detener y procesar' : 'Escuchar'}
                    className="relative flex size-20 items-center justify-center rounded-full bg-violet-600 text-white disabled:opacity-40"
                  >
                    {listening && <span className="absolute inset-0 animate-ping rounded-full bg-violet-500/40" />}
                    <Mic className="relative size-8" />
                  </button>
                  <p className="min-h-6 text-center text-lg font-semibold text-zinc-100">
                    {busy
                      ? 'Procesando…'
                      : heard ||
                        (supported
                          ? listening
                            ? 'Te escucho… (pulsa para terminar)'
                            : 'Pulsa el micro para hablar'
                          : 'Escribe el comando abajo')}
                  </p>
                  {micError && <p className="text-center text-xs text-rose-300">{micError}</p>}
                  {!supported && !micError && (
                    <p className="text-center text-xs text-zinc-500">
                      Este navegador no admite reconocimiento por micrófono (usa Chrome, Edge o Safari).
                    </p>
                  )}
                </div>

                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void execute(text);
                  }}
                >
                  <input
                    className="field h-11 flex-1"
                    placeholder="O escríbelo: Apunta 10 puntos a todos"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    aria-label="Escribe un comando"
                  />
                  <button
                    type="submit"
                    disabled={busy || !text.trim()}
                    aria-label="Enviar"
                    className="flex size-11 items-center justify-center rounded-xl bg-violet-600 text-white disabled:opacity-50"
                  >
                    <Send className="size-4" />
                  </button>
                </form>
                <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">
                  Ejemplos: «Apunta 10 puntos a todos los jugadores» · «Apunta a Ana y Luis 25 puntos» · «¿Quién va
                  perdiendo?» · «Dime la puntuación de todos los jugadores» ·{' '}
                  <Link to="/ajustes?tab=voz" onClick={closeModal} className="text-violet-300 underline">
                    Personalizar comandos
                  </Link>
                </p>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
