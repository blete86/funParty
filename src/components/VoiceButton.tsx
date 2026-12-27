import { useQueryClient } from '@tanstack/react-query';
import { Mic, Send, Volume2, VolumeX, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { keys } from '../hooks/queries';
import { AI_PROVIDERS, answerCardsDealtSmart, answerGameRuleQuestionSmart, explainCardEffectSmart, explainHowToPlaySimpleSmart } from '../lib/ai';
import { SpecialCardThumbnail } from './SpecialCardsSection';
import { api } from '../lib/api';
import {
  emitPanel,
  getRecognition,
  isSpeechRecognitionSupported,
  speak,
  stopSpeaking,
  translateMicError,
  unlockAudioOutput,
} from '../lib/speech';
import type { Game, Match, MatchPlayer, Player, SpecialCard } from '../lib/types';
import { DICE_FACE_BY_KEY } from '../engine/dice';
import { useAppearance } from '../lib/themes';
import { TV_VOICE_TRIGGER_EVENT } from '../lib/tvRemote';
import { cn, fmt, gameRule, joinNames, norm } from '../lib/utils';
import { findSpecialCardInGame, matchName, parseCommand } from '../lib/voice';
import {
  DEFAULT_VOICE_CONFIG,
  loadVoiceConfig,
  saveVoiceConfig,
  VOICE_CONFIG_EVENT,
  type VoiceUserConfig,
} from '../lib/voiceConfig';

const ORDINALS = ['Primero', 'Segundo', 'Tercero', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo'];

function buildSheetRulesReadout(g: Game): { speechText: string; displayText: string } {
  const speechBlocks: string[] = [`Reglas de ${g.name}.`];
  const displayBlocks: string[] = [];

  if (g.setup?.length) {
    speechBlocks.push(`Preparación: ${g.setup.map((s, i) => `Paso ${i + 1}: ${s.replace(/\.$/, '')}.`).join(' ')}`);
    displayBlocks.push(`PREPARACIÓN:\n${g.setup.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  }
  if (g.rules?.length) {
    speechBlocks.push(
      `Cómo se juega, paso a paso: ${g.rules.map((s, i) => `Paso ${i + 1}: ${s.replace(/\.$/, '')}.`).join(' ')}`,
    );
    displayBlocks.push(`CÓMO SE JUEGA, PASO A PASO:\n${g.rules.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  }
  if (g.scoring_notes?.length) {
    speechBlocks.push(`Puntuación: ${g.scoring_notes.map((s) => `${s.replace(/\.$/, '')}.`).join(' ')} En Fun Party: ${gameRule(g)}`);
    displayBlocks.push(`PUNTUACIÓN:\n${g.scoring_notes.map((s) => `• ${s}`).join('\n')}\n• En Fun Party: ${gameRule(g)}`);
  } else {
    speechBlocks.push(`Puntuación en Fun Party: ${gameRule(g)}`);
    displayBlocks.push(`PUNTUACIÓN:\n• ${gameRule(g)}`);
  }

  return {
    speechText: speechBlocks.join(' '),
    displayText: displayBlocks.join('\n\n'),
  };
}

function findSeatByText(playerText: string, players: MatchPlayer[]): MatchPlayer | null {
  return (
    matchName(playerText, players) ??
    players.find((p) => p.member_names.some((n) => matchName(playerText, [{ name: n }]))) ??
    null
  );
}

/** Calcula y redacta cuántos puntos/rondas faltan para ganar o cerrar según las reglas del juego. */
export function buildPointsToWinMessage(m: Match, specificPlayerText?: string | null): string {
  const s = m.settings;
  const label = s.entry_label;

  if (specificPlayerText) {
    const seat = findSeatByText(specificPlayerText, m.players);
    if (!seat) throw new Error(`No encuentro a «${specificPlayerText}» en la partida de ${m.game_name}`);
    const total = m.totals[seat.id] ?? 0;

    if (s.end_type === 'target' && s.target_score != null) {
      const left = Math.max(0, s.target_score - total);
      if (s.win_condition === 'high') {
        return left === 0
          ? `${seat.name} ya ha alcanzado el objetivo de ${fmt(s.target_score)} ${label}.`
          : `A ${seat.name} le faltan ${fmt(left)} ${label} para ganar (lleva ${fmt(total)} de ${fmt(s.target_score)}).`;
      }
      return left === 0
        ? `${seat.name} ya ha superado el límite de ${fmt(s.target_score)} ${label}.`
        : `${seat.name} lleva ${fmt(total)} ${label}; está a ${fmt(left)} del límite de ${fmt(s.target_score)} que cierra la partida.`;
    }

    if (s.end_type === 'zero' || s.mode === 'countdown') {
      return `A ${seat.name} le quedan ${fmt(Math.max(0, total))} ${label} de saldo.`;
    }

    if (s.end_type === 'rounds' && s.rounds_count != null) {
      const done = m.round_complete ? m.rounds.length : Math.max(0, m.rounds.length - 1);
      const leftRounds = Math.max(0, s.rounds_count - done);
      return `${seat.name} lleva ${fmt(total)} ${label}. Quedan ${leftRounds} rondas de ${s.rounds_count} para terminar.`;
    }

    const bestTotal = m.ranking[0]?.total ?? 0;
    if (m.ranking.find((r) => r.player_id === seat.id)?.position === 1) {
      return `${seat.name} ya va en primera posición con ${fmt(total)} ${label} (partida sin límite fijo).`;
    }
    const diff = Math.abs(bestTotal - total);
    return `${seat.name} está a ${fmt(diff)} ${label} del líder (partida sin puntuación límite fija).`;
  }

  if (s.end_type === 'target' && s.target_score != null) {
    if (s.win_condition === 'high') {
      const leaders = m.ranking.filter((r) => r.position === 1);
      const leaderNames = joinNames(leaders.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? ''));
      const leaderTotal = leaders[0]?.total ?? 0;
      const leaderLeft = Math.max(0, s.target_score - leaderTotal);

      const others = m.ranking
        .filter((r) => r.position > 1)
        .map((r) => {
          const p = m.players.find((x) => x.id === r.player_id);
          return p ? `a ${p.name} ${fmt(Math.max(0, s.target_score! - r.total))}` : '';
        })
        .filter(Boolean);

      return others.length
        ? `En ${m.game_name} se gana con ${fmt(s.target_score)} ${label}. A ${leaderNames} le faltan ${fmt(leaderLeft)} ${label} (${others.join(', ')}).`
        : `A todos les faltan ${fmt(leaderLeft)} ${label} para llegar a ${fmt(s.target_score)} y ganar.`;
    }

    const highest = [...m.ranking].sort((a, b) => b.total - a.total)[0];
    const dangerPlayer = m.players.find((p) => p.id === highest?.player_id);
    const leftToClose = Math.max(0, s.target_score - (highest?.total ?? 0));
    const leaders = m.ranking.filter((r) => r.position === 1);
    const leaderNames = joinNames(leaders.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? ''));
    const leaderTotal = leaders[0]?.total ?? 0;
    return `En ${m.game_name} gana quien tenga menos ${label} cuando alguien llegue a ${fmt(s.target_score)}. Ahora gana ${leaderNames} con ${fmt(leaderTotal)}, y ${dangerPlayer?.name ?? 'el último'} está a ${fmt(leftToClose)} ${label} de cerrar la partida.`;
  }

  if (s.end_type === 'zero' || s.mode === 'countdown') {
    const lowest = [...m.players].sort((a, b) => (m.totals[a.id] ?? 0) - (m.totals[b.id] ?? 0))[0];
    const lowVal = Math.max(0, m.totals[lowest?.id ?? ''] ?? 0);
    const leaders = m.ranking.filter((r) => r.position === 1);
    const leaderNames = joinNames(leaders.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? ''));
    return `En ${m.game_name} termina cuando alguien llega a 0 ${label}. A ${lowest?.name ?? '—'} le quedan solo ${fmt(lowVal)} ${label}, y lidera ${leaderNames} con ${fmt(leaders[0]?.total ?? 0)}.`;
  }

  if (s.end_type === 'rounds' && s.rounds_count != null) {
    const done = m.round_complete ? m.rounds.length : Math.max(0, m.rounds.length - 1);
    const leftRounds = Math.max(0, s.rounds_count - done);
    const leaders = m.ranking.filter((r) => r.position === 1);
    const leaderNames = joinNames(leaders.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? ''));
    return `En ${m.game_name} se juega a ${s.rounds_count} rondas: faltan ${leftRounds} rondas para terminar y va ganando ${leaderNames} con ${fmt(leaders[0]?.total ?? 0)} ${label}.`;
  }

  const leaders = m.ranking.filter((r) => r.position === 1);
  const leaderNames = joinNames(leaders.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? ''));
  return `${m.game_name} no tiene límite fijo de puntos: termina cuando decidáis. Ahora va ganando ${leaderNames} con ${fmt(leaders[0]?.total ?? 0)} ${label}.`;
}

export function VoiceButton({ sideRailActive = false }: { sideRailActive?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiRuleAnswer, setAiRuleAnswer] = useState<{ gameName: string; question: string; answer: string; providerLabel: string; card?: SpecialCard | null; cardShape?: 'rect' | 'square' } | null>(null);
  const [voiceCfg, setVoiceCfg] = useState<VoiceUserConfig>(DEFAULT_VOICE_CONFIG);

  const recRef = useRef<ReturnType<typeof getRecognition>>(null);
  const latestHeardRef = useRef('');
  const executedRef = useRef(false);

  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const supported = isSpeechRecognitionSupported();
  const { designSystem } = useAppearance();
  const isPrisma = designSystem === 'prisma';

  const routeMatchId = location.pathname.match(/^\/partida\/([^/]+)/)?.[1] ?? null;
  const routeGameId = location.pathname.match(/^\/juegos\/([^/]+)/)?.[1] ?? null;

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
      matches.find((m) => m.id === routeMatchId) ??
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
      const needMatch = (gameFilter?: Game | null, allowFinished = false) => {
        const target = gameFilter
          ? matches.find((m) => (allowFinished || m.status === 'active') && m.game_id === gameFilter.id)
          : current && (allowFinished || current.status === 'active')
            ? current
            : null;
        if (!target) {
          throw new Error(
            gameFilter ? `No hay ninguna partida de ${gameFilter.name} en curso` : 'No hay ninguna partida en curso',
          );
        }
        return target;
      };

      switch (cmd.type) {
        case 'card_effect': {
          const fallbackGame =
            (routeGameId ? games.find((g) => g.id === routeGameId) : null) ??
            (current ? games.find((g) => g.id === current.game_id) : null) ??
            null;

          const globalCardOwner =
            !cmd.game && !cmd.gameHint && !fallbackGame
              ? games.find((g) => Boolean(findSpecialCardInGame(cmd.cardText, g))) ?? null
              : null;

          const candidateGame = cmd.game ?? fallbackGame ?? globalCardOwner;

          const hintNorm = cmd.gameHint ? norm(cmd.gameHint) : '';
          const isExactGameMatch =
            !hintNorm ||
            (candidateGame
              ? norm(candidateGame.name) === hintNorm ||
                (candidateGame.aliases ?? []).some((a) => norm(a) === hintNorm)
              : false);

          const matchedCard = candidateGame ? findSpecialCardInGame(cmd.cardText, candidateGame) : null;
          const cardExactEnoughForExpansion =
            matchedCard &&
            (isExactGameMatch ||
              norm(matchedCard.name).includes(norm(cmd.cardText)) ||
              norm(cmd.cardText).includes(norm(matchedCard.name)));

          if (candidateGame && matchedCard && cardExactEnoughForExpansion) {
            const detailPart = matchedCard.detail_example?.trim();
            const speechMsg = detailPart
              ? `${matchedCard.name}, de ${candidateGame.name}. ${matchedCard.short_effect.replace(/\.$/, '')}. ${detailPart}`
              : `${matchedCard.name}, de ${candidateGame.name}. ${matchedCard.short_effect}`;
            const displayMsg = detailPart
              ? `Uso rápido: ${matchedCard.short_effect}\n\nAmpliación / ejemplo: ${detailPart}`
              : `Uso rápido: ${matchedCard.short_effect}`;

            setAiRuleAnswer({
              gameName: candidateGame.name,
              question: `Carta «${matchedCard.name}»${matchedCard.badge ? ` · ${matchedCard.badge}` : ''}`,
              answer: displayMsg,
              providerLabel: 'Ficha del juego',
              card: matchedCard,
              cardShape: candidateGame.special_cards_shape ?? 'rect',
            });
            setOpen(true);
            setText('');
            setHeard('');
            say(speechMsg);
            return;
          }

          const displayGameTitle =
            !isExactGameMatch && cmd.gameHint ? cmd.gameHint : candidateGame?.name || cmd.gameHint || '';
          if (!candidateGame && !displayGameTitle) {
            throw new Error('Indica de qué juego es la carta (ej. «¿Qué hace la carta Sirena del juego Skull King?»).');
          }

          setAiRuleAnswer(null);
          const { answer, providerLabel } = await explainCardEffectSmart(
            cmd.cardText,
            isExactGameMatch ? candidateGame : null,
            displayGameTitle,
          );
          setAiRuleAnswer({
            gameName: displayGameTitle,
            question: `Carta «${cmd.cardText}»`,
            answer,
            providerLabel,
            card: null,
          });
          setOpen(true);
          setText('');
          setHeard('');
          say(answer);
          return;
        }

        case 'how_to_play': {
          const fallbackGame =
            (routeGameId ? games.find((g) => g.id === routeGameId) : null) ??
            (current ? games.find((g) => g.id === current.game_id) : null) ??
            null;
          const targetGame = cmd.game ?? fallbackGame;
          if (!targetGame) {
            throw new Error(
              cmd.gameHint
                ? `No encuentro el juego «${cmd.gameHint}» en tu catálogo.`
                : 'Dime el nombre del juego (ej. «¿Cómo se juega a Jungo?»).',
            );
          }
          setAiRuleAnswer(null);
          const { answer, providerLabel } = await explainHowToPlaySimpleSmart(targetGame);
          setAiRuleAnswer({
            gameName: targetGame.name,
            question: `¿Cómo se juega a ${targetGame.name}?`,
            answer,
            providerLabel,
          });
          setOpen(true);
          setText('');
          setHeard('');
          say(answer);
          return;
        }

        case 'cards_dealt': {
          const fallbackGame =
            (routeGameId ? games.find((g) => g.id === routeGameId) : null) ??
            (current ? games.find((g) => g.id === current.game_id) : null) ??
            null;
          const targetGame = cmd.game ?? fallbackGame;
          if (!targetGame) {
            throw new Error(
              cmd.gameHint
                ? `No encuentro el juego «${cmd.gameHint}» en tu catálogo.`
                : 'Dime el nombre del juego (ej. «¿Cuántas cartas se reparten en el juego UNO?»).',
            );
          }
          setAiRuleAnswer(null);
          const { answer, providerLabel } = await answerCardsDealtSmart(targetGame);
          setAiRuleAnswer({
            gameName: targetGame.name,
            question: `¿Cuántas cartas se reparten en ${targetGame.name}?`,
            answer,
            providerLabel,
          });
          setOpen(true);
          setText('');
          setHeard('');
          say(answer);
          return;
        }

        case 'read_rules': {
          const fallbackGame =
            (routeGameId ? games.find((g) => g.id === routeGameId) : null) ??
            (current ? games.find((g) => g.id === current.game_id) : null) ??
            null;
          const targetGame = cmd.game ?? fallbackGame;
          if (!targetGame) {
            throw new Error(
              cmd.gameHint
                ? `No encuentro el juego «${cmd.gameHint}» en tu catálogo.`
                : 'Dime el nombre del juego (ej. «Léeme las reglas de Virus»).',
            );
          }
          if (!targetGame.setup?.length && !targetGame.rules?.length && !targetGame.scoring_notes?.length) {
            throw new Error(`La ficha de ${targetGame.name} aún no tiene reglas escritas.`);
          }
          const { speechText, displayText } = buildSheetRulesReadout(targetGame);
          setAiRuleAnswer({
            gameName: targetGame.name,
            question: `Lectura completa de la ficha de ${targetGame.name}`,
            answer: displayText,
            providerLabel: 'Lectura de ficha',
          });
          setOpen(true);
          setText('');
          setHeard('');
          // Al pedir expresamente "Léeme las reglas...", forzamos lectura por voz aunque el TTS rápido estuviera silenciado
          speak(speechText, { enabled: true, rate: voiceCfg.ttsRate });
          return;
        }

        case 'rule_question': {
          const fallbackGame =
            (routeGameId ? games.find((g) => g.id === routeGameId) : null) ??
            (current ? games.find((g) => g.id === current.game_id) : null) ??
            null;
          const targetGame = cmd.game ?? fallbackGame;
          if (!targetGame) {
            throw new Error(
              cmd.gameHint
                ? `No encuentro el juego «${cmd.gameHint}» en tu catálogo.`
                : 'Indica de qué juego es la duda (ej. «En el juego UNO: ¿...?») o ábrela desde una partida en curso.',
            );
          }
          setAiRuleAnswer(null);
          const { answer, usedProvider } = await answerGameRuleQuestionSmart(targetGame, cmd.question);
          setAiRuleAnswer({
            gameName: targetGame.name,
            question: cmd.question,
            answer,
            providerLabel: AI_PROVIDERS[usedProvider].label,
          });
          setOpen(true);
          setText('');
          setHeard('');
          say(answer);
          return;
        }

        case 'open_timer': {
          navigate('/reloj');
          toast.success('Temporizador abierto');
          say('Temporizador listo');
          break;
        }

        case 'draw_starter': {
          const m = needMatch();
          const chosen = m.players[Math.floor(Math.random() * m.players.length)];
          const updated = await api.matches.setStarter(m.id, chosen.id);
          refresh(updated);
          const msg = `Por sorteo empieza ${chosen.name}`;
          toast.success(`🎲 ${msg}`);
          say(msg);
          if (m.id !== routeMatchId) navigate(`/partida/${m.id}`);
          break;
        }

        case 'dice_score': {
          const diceMatch =
            (cmd.game ? matches.find((m) => m.status === 'active' && m.game_id === cmd.game!.id) : null) ??
            (current?.settings.mode === 'dice_matrix' ? current : null) ??
            matches.find((m) => m.status === 'active' && m.settings.mode === 'dice_matrix') ??
            null;
          if (!diceMatch) {
            throw new Error('No hay ninguna partida de Dados en curso');
          }
          const seat = findSeatByText(cmd.playerText, diceMatch.players);
          if (!seat) throw new Error(`No encuentro a «${cmd.playerText}» en la partida de ${diceMatch.game_name}`);
          const spec = DICE_FACE_BY_KEY[cmd.face];
          const m = await api.matches.setDiceCell(diceMatch.id, seat.id, cmd.face, cmd.count);
          refresh(m);
          if (cmd.count === null) {
            const msg = `Casilla ${spec.shortName} de ${seat.name} vaciada. Total ${fmt(m.totals[seat.id])} puntos`;
            toast.success(msg);
            say(msg);
          } else {
            const msg = `${seat.name}: ${cmd.count} en ${spec.shortName} (total ${fmt(m.totals[seat.id])} puntos)`;
            toast.success(msg);
            say(`${seat.name}, ${cmd.count} en ${spec.shortName}. Total ${fmt(m.totals[seat.id])}`);
          }
          if (diceMatch.id !== routeMatchId) navigate(`/partida/${m.id}`);
          break;
        }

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
          say(
            cmd.value < 0
              ? `Quitados ${fmt(Math.abs(cmd.value))} ${updatedMatch.settings.entry_label} a ${namesStr}`
              : `Anotados ${fmt(cmd.value)} ${updatedMatch.settings.entry_label} a ${namesStr}`,
          );
          if (target.id !== routeMatchId) navigate(`/partida/${updatedMatch.id}`);
          break;
        }

        case 'score_all': {
          const target = needMatch(cmd.game);
          let updatedMatch: Match;
          if (target.settings.entry_mode === 'round' && target.round_complete) {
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
          say(
            cmd.value < 0
              ? `Quitados ${fmt(Math.abs(cmd.value))} ${updatedMatch.settings.entry_label} a todos los jugadores`
              : `Anotados ${fmt(cmd.value)} ${updatedMatch.settings.entry_label} a todos los jugadores`,
          );
          if (target.id !== routeMatchId) navigate(`/partida/${updatedMatch.id}`);
          break;
        }

        case 'points_to_win': {
          if (cmd.game) {
            const activeForGame = matches.find((m) => m.status === 'active' && m.game_id === cmd.game!.id);
            if (!activeForGame) {
              const g = cmd.game;
              const infoMsg =
                g.mode === 'countdown' || g.end_type === 'zero'
                  ? `En ${g.name} se empieza con ${g.start_score_default} ${g.entry_label} y termina cuando alguien llega a cero.`
                  : g.end_type === 'target' && g.target_score != null
                    ? `En ${g.name} la meta es ${g.target_score} ${g.entry_label} y gana quien tenga ${g.win_condition === 'high' ? 'más' : 'menos'}.`
                    : g.end_type === 'rounds' && g.rounds_count != null
                      ? `En ${g.name} se juegan ${g.rounds_count} rondas.`
                      : `${g.name} no tiene puntuación límite fija.`;
              toast.success(infoMsg);
              say(infoMsg);
              break;
            }
          }
          const m = needMatch(cmd.game);
          const msg = buildPointsToWinMessage(m, cmd.playerText);
          toast.success(msg);
          say(msg);
          break;
        }

        case 'player_score': {
          const m = needMatch(cmd.game, true);
          const seat = findSeatByText(cmd.playerText, m.players);
          if (!seat) throw new Error(`No encuentro a «${cmd.playerText}» en la partida de ${m.game_name}`);
          const rankRow = m.ranking.find((r) => r.player_id === seat.id);
          const msg = `${seat.name} lleva ${fmt(m.totals[seat.id] ?? 0)} ${m.settings.entry_label} y va en ${rankRow?.position ?? 1}ª posición.`;
          toast.success(msg);
          say(msg);
          break;
        }

        case 'leader_gap': {
          const m = needMatch(cmd.game, true);
          const leaders = m.ranking.filter((r) => r.position === 1);
          const leaderNames = joinNames(leaders.map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? ''));
          if (leaders.length > 1) {
            const msg = `Hay empate en cabeza entre ${leaderNames} a ${fmt(leaders[0]?.total ?? 0)} ${m.settings.entry_label}.`;
            toast.success(msg);
            say(msg);
            break;
          }
          const second = m.ranking.find((r) => r.position > 1);
          if (!second) {
            const msg = `${leaderNames} lidera con ${fmt(leaders[0]?.total ?? 0)} ${m.settings.entry_label}.`;
            toast.success(msg);
            say(msg);
            break;
          }
          const secondNames = joinNames(
            m.ranking
              .filter((r) => r.position === second.position)
              .map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? ''),
          );
          const diff = fmt(Math.abs((leaders[0]?.total ?? 0) - second.total));
          const msg = `${leaderNames} saca ${diff} ${m.settings.entry_label} de ventaja a ${secondNames}.`;
          toast.success(msg);
          say(msg);
          break;
        }

        case 'round_info': {
          const m = needMatch(cmd.game);
          const turnP = m.players.find((p) => p.id === m.current_player_id);
          const msg = `Vamos por la ronda ${m.current_round} de ${m.game_name} y el turno sugerido es de ${turnP?.name ?? 'cualquiera'}.`;
          toast.success(msg);
          say(msg);
          break;
        }

        case 'rematch': {
          const m = needMatch(null, true);
          const r = await api.matches.rematch(m.id);
          refresh(r);
          const msg = `Revancha de ${r.game_name} lista. ¡A jugar!`;
          toast.success(msg);
          say(msg);
          navigate(`/partida/${r.id}`);
          break;
        }

        case 'all_scores': {
          const m = needMatch(null, true);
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
          const m = needMatch(null, true);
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
          const m = needMatch(null, true);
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
          const m = needMatch(null, true);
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
    stopSpeaking();
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    setListening(false);
    setHeard('');
    setMicError(null);
    setAiRuleAnswer(null);
    setOpen(false);
  }

  async function toggleTtsQuick() {
    unlockAudioOutput();
    const next = { ...voiceCfg, ttsEnabled: !voiceCfg.ttsEnabled };
    await saveVoiceConfig(next);
    setVoiceCfg(next);
    if (next.ttsEnabled) {
      speak('Respuestas por voz activadas', { enabled: true, rate: next.ttsRate });
    } else {
      stopSpeaking();
    }
  }

  // Activación directa desde el botón de micrófono / búsqueda del mando a distancia de la TV
  useEffect(() => {
    const onRemoteMic = () => {
      if (open && listening) {
        recRef.current?.stop();
      } else {
        openModalAndListen();
      }
    };
    window.addEventListener(TV_VOICE_TRIGGER_EVENT, onRemoteMic);
    return () => window.removeEventListener(TV_VOICE_TRIGGER_EVENT, onRemoteMic);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, listening, supported]);

  return (
    <>
      <button
        type="button"
        aria-label="Comando de voz (o pulsa el botón de micro del mando TV)"
        title="Comando de voz (también con el botón de micrófono / F2 del mando de TV)"
        onClick={openModalAndListen}
        style={
          isPrisma
            ? {
                background:
                  'linear-gradient(135deg, var(--color-violet-600) 0%, color-mix(in srgb, var(--color-violet-500) 50%, var(--color-secondary-500)) 100%)',
              }
            : undefined
        }
        className={cn(
          'fixed right-4 z-[60] flex size-15 items-center justify-center rounded-full bg-violet-600 text-white shadow-[0_12px_38px_-6px_var(--color-violet-500)] ring-2 ring-white/25 transition-all duration-150 hover:scale-105 hover:bg-violet-500 active:scale-90 sm:size-16',
          sideRailActive ? 'bottom-5 right-5' : 'bottom-[88px]',
        )}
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
                className="relative w-full max-w-md rounded-3xl border border-line-strong bg-surface p-5 text-zinc-100 shadow-2xl"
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

                {aiRuleAnswer && (
                  <div className="mb-4 rounded-2xl border border-violet-500/40 bg-violet-500/10 p-3.5 text-left">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-extrabold tracking-wider text-violet-300 uppercase">
                        {aiRuleAnswer.card ? '🃏' : '⚖️'} {aiRuleAnswer.gameName}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => stopSpeaking()}
                          className="rounded-md border border-line bg-surface/80 px-2 py-0.5 text-[10px] font-bold text-zinc-300 hover:bg-surface-2"
                        >
                          Callar voz
                        </button>
                        <span className="text-zinc-400">{aiRuleAnswer.providerLabel}</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-start gap-3">
                      {aiRuleAnswer.card && <SpecialCardThumbnail card={aiRuleAnswer.card} shape={aiRuleAnswer.cardShape ?? 'rect'} />}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-violet-200">{aiRuleAnswer.question}</p>
                        <p className="mt-1.5 max-h-56 overflow-y-auto pr-1 text-sm leading-relaxed whitespace-pre-line text-zinc-100">
                          {aiRuleAnswer.answer}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void execute(text);
                  }}
                >
                  <input
                    className="field h-11 flex-1"
                    placeholder="Ej: ¿Qué hace la carta Comodín +4 de UNO?"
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
                  Ejemplos: «¿Qué hace la carta "Transplante Alienígena" del juego Virus Halloween?» · «¿Cómo se juega a Jungo?» · «Léeme las reglas de Virus» ·{' '}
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
