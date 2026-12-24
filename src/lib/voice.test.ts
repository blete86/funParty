import { describe, expect, it } from 'vitest';
import type { Game } from './types';
import { matchName, parseCommand, parseNumberWords } from './voice';
import { createCustomVoiceRule } from './voiceConfig';

const g = (id: string, name: string, aliases: string[] = []) => ({ id, name, aliases }) as unknown as Game;
const games = [
  g('skyjo', 'Skyjo', ['sky jo', 'esquiyo']),
  g('la-cuenta', 'La Cuenta'),
  g('uno', 'UNO'),
  g('virus', 'Virus!'),
  g('flip-7', 'Flip 7'),
  g('cubilete', 'Dados', ['cubilete', 'dados']),
];

describe('parseCommand (comandos originales + nuevos)', () => {
  it('anota con juego, jugador y puntos (incluyendo verbo apunta y palabras)', () => {
    expect(parseCommand('La Cuenta, Pablo, 100 puntos', games)).toMatchObject({
      type: 'score',
      game: { id: 'la-cuenta' },
      playerText: 'pablo',
      value: 100,
    });
    expect(parseCommand('Skyjo, Mariló, menos 3 puntos', games)).toMatchObject({
      type: 'score',
      game: { id: 'skyjo' },
      playerText: 'marilo',
      value: -3,
    });
    expect(parseCommand('esquiyo alejandro cincuenta puntos', games)).toMatchObject({
      type: 'score',
      game: { id: 'skyjo' },
      playerText: 'alejandro',
      value: 50,
    });
    expect(parseCommand('Apunta a Diego 12 puntos', games)).toMatchObject({
      type: 'score',
      game: null,
      playerText: 'diego',
      value: 12,
    });
    expect(parseCommand('Flip 7, Ana, 35 puntos', games)).toMatchObject({
      type: 'score',
      game: { id: 'flip-7' },
      playerText: 'ana',
      value: 35,
    });
  });

  it('NUEVO: quita / resta X puntos a un jugador, varios jugadores o todos', () => {
    expect(parseCommand('quita 15 puntos a Pablo', games)).toMatchObject({
      type: 'score',
      playerText: 'pablo',
      value: -15,
    });
    expect(parseCommand('quita diez puntos a Ana y a Luis', games)).toMatchObject({
      type: 'score_multi',
      playerTexts: ['ana', 'luis'],
      value: -10,
    });
    expect(parseCommand('resta 5 puntos a todos los jugadores', games)).toMatchObject({
      type: 'score_all',
      value: -5,
    });
  });

  it('NUEVO: apunta X puntos a todos los jugadores', () => {
    expect(parseCommand('apunta 15 puntos a todos los jugadores', games)).toMatchObject({
      type: 'score_all',
      value: 15,
    });
    expect(parseCommand('apunta menos 5 puntos a todos', games)).toMatchObject({
      type: 'score_all',
      value: -5,
    });
    expect(parseCommand('apunta cero puntos a todos los jugadores', games)).toMatchObject({
      type: 'score_all',
      value: 0,
    });
  });

  it('NUEVO: apunta a múltiples jugadores N puntos a la vez', () => {
    expect(
      parseCommand('apunta al jugador Ana y al jugador Luis, y asl jugador T 250 puntos', games),
    ).toMatchObject({
      type: 'score_multi',
      playerTexts: ['ana', 'luis', 't'],
      value: 250,
    });
    expect(parseCommand('apunta a Mariló, Fran y Alejandro menos 10 puntos', games)).toMatchObject({
      type: 'score_multi',
      playerTexts: ['marilo', 'fran', 'alejandro'],
      value: -10,
    });
  });

  it('NUEVO: ¿cuántos puntos faltan para ganar? y comandos extra de mesa', () => {
    expect(parseCommand('¿Cuántos puntos faltan para ganar?', games)).toMatchObject({
      type: 'points_to_win',
      game: null,
      playerText: null,
    });
    expect(parseCommand('UNO, ¿cuántos puntos faltan para ganar?', games)).toMatchObject({
      type: 'points_to_win',
      game: { id: 'uno' },
      playerText: null,
    });
    expect(parseCommand('¿Cuánto le falta a Ana para ganar?', games)).toMatchObject({ type: 'points_to_win', playerText: 'ana' });
    expect(parseCommand('¿Cuántos puntos le faltan a Pablo para ganar?', games)).toMatchObject({
      type: 'points_to_win',
      playerText: 'pablo',
    });
    expect(parseCommand('¿Cuántos puntos lleva Mariló?', games)).toMatchObject({
      type: 'player_score',
      playerText: 'marilo',
    });
    expect(parseCommand('¿De cuánto gana el primero?', games).type).toBe('leader_gap');
    expect(parseCommand('¿A quién le toca?', games).type).toBe('round_info');
    expect(parseCommand('Revancha', games).type).toBe('rematch');
    expect(parseCommand('Abre el temporizador', games).type).toBe('open_timer');
    expect(parseCommand('¿Cómo se juega a Skyjo?', games)).toMatchObject({
      type: 'how_to_play',
      game: expect.objectContaining({ id: 'skyjo' }),
    });
    expect(parseCommand('¿Cuántas cartas se reparten en el juego UNO?', games)).toMatchObject({
      type: 'cards_dealt',
      game: expect.objectContaining({ id: 'uno' }),
    });
    expect(
      parseCommand('¿Qué hace la carta "Transplante Alienígena" del juego Virus Halloween?', games),
    ).toMatchObject({
      type: 'card_effect',
      cardText: 'Transplante Alienígena',
      gameHint: 'Virus Halloween',
    });
    expect(parseCommand('¿Para qué sirve la carta Comodín +4 en UNO?', games)).toMatchObject({
      type: 'card_effect',
      cardText: 'Comodín +4',
      game: expect.objectContaining({ id: 'uno' }),
    });
    expect(parseCommand('Explícame cómo funciona la carta Bloqueo de UNO', games)).toMatchObject({
      type: 'card_effect',
      cardText: 'Bloqueo',
      game: expect.objectContaining({ id: 'uno' }),
    });
    expect(parseCommand('Léeme las reglas de UNO', games)).toMatchObject({
      type: 'read_rules',
      game: expect.objectContaining({ id: 'uno' }),
    });
    expect(parseCommand('Duda: ¿qué pasa si robo y no quiero la carta?', games)).toMatchObject({
      type: 'rule_question',
      question: '¿qué pasa si robo y no quiero la carta?',
    });
    expect(parseCommand('En el juego UNO, ¿puedo tirar un +4 si tengo el mismo color?', games)).toMatchObject({
      type: 'rule_question',
      game: expect.objectContaining({ id: 'uno' }),
    });
    expect(parseCommand('Sortea quién empieza', games).type).toBe('draw_starter');
    expect(parseCommand('Pablo, 4 damas', games)).toMatchObject({
      type: 'dice_score',
      playerText: 'pablo',
      face: 'q',
      count: 4,
    });
    expect(parseCommand('Apunta 5 reyes a Ana', games)).toMatchObject({
      type: 'dice_score',
      playerText: 'ana',
      face: 'k',
      count: 5,
    });
    expect(parseCommand('Mariló, cero jotas', games)).toMatchObject({
      type: 'dice_score',
      playerText: 'marilo',
      face: 'j',
      count: 0,
    });
    expect(parseCommand('Borra las damas de Pablo', games)).toMatchObject({
      type: 'dice_score',
      playerText: 'pablo',
      face: 'q',
      count: null,
    });
  });

  it('NUEVO: ¿quién va perdiendo? y dime la puntuación de todos los jugadores', () => {
    expect(parseCommand('¿Quién va perdiendo?', games).type).toBe('losing');
    expect(parseCommand('quien va ultimo', games).type).toBe('losing');
    expect(parseCommand('dime la puntuación de todos los jugadores', games).type).toBe('all_scores');
    expect(parseCommand('lee las puntuaciones de todos', games).type).toBe('all_scores');
  });

  it('crea partidas y órdenes simples', () => {
    expect(parseCommand('Créame una partida de Skyjo con los jugadores habituales', games)).toMatchObject({
      type: 'create',
      game: { id: 'skyjo' },
      favorites: true,
      count: null,
    });
    expect(parseCommand('Finalizar partida', games).type).toBe('finish');
    expect(parseCommand('Deshacer', games).type).toBe('undo');
    expect(parseCommand('Siguiente jugador', games).type).toBe('skip');
    expect(parseCommand('¿Quién va ganando?', games).type).toBe('who');
    expect(parseCommand('Resumen', games).type).toBe('summary');
    expect(parseCommand('Normas', games).type).toBe('rules');
  });

  it('soporta comandos personalizados del usuario y desactivación de comandos integrados', () => {
    const r1 = createCustomVoiceRule({ phrase: 'enchufa {puntos} a {jugador}', action: 'score_player' });
    const r2 = createCustomVoiceRule({ phrase: 'quien es el farolillo', action: 'losing' });
    const r3 = createCustomVoiceRule({ phrase: 'chupito para {jugador}', action: 'score_player', fixedPoints: -5 });

    const cfg = { customRules: [r1, r2, r3], disabledBuiltins: ['undo' as const] };

    expect(parseCommand('enchufa 40 a Pablo', games, cfg)).toMatchObject({
      type: 'score',
      playerText: 'pablo',
      value: 40,
    });
    expect(parseCommand('quien es el farolillo', games, cfg).type).toBe('losing');
    expect(parseCommand('chupito para Mariló', games, cfg)).toMatchObject({
      type: 'score',
      playerText: 'marilo',
      value: -5,
    });
    expect(parseCommand('Deshacer', games, cfg).type).toBe('unknown');
  });
});

describe('números en palabras', () => {
  it.each([
    ['treinta y cinco', 35],
    ['ciento veinte', 120],
    ['menos quince', -15],
    ['mil', 1000],
    ['dos mil quinientos', 2500],
    ['1.000', 1000],
  ])('%s → %d', (t, n) => expect(parseNumberWords(t)).toBe(n));
});

describe('matchName', () => {
  it('ignora tildes y mayúsculas', () => {
    expect(matchName('marilo', [{ name: 'Mariló' }, { name: 'Pablo' }])?.name).toBe('Mariló');
  });
});
