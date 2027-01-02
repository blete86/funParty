import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Palette,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { gameContext, useAiAvailability } from '../hooks/useAi';
import { AI_PROVIDERS, generateGameSheetSmart } from '../lib/ai';
import { api } from '../lib/api';
import { GAME_EMOJIS, PLAYER_COLORS } from '../lib/constants';
import type {
  CustomGameSection,
  CustomGameSectionStyle,
  EndType,
  EntryMode,
  Game,
  ScoreMode,
  SpecialCardShape,
  WinCondition,
} from '../lib/types';
import { alpha, cn, ensureVibrantGameColor } from '../lib/utils';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';
import { Dialog } from './ui/Dialog';
import { Segmented } from './ui/Segmented';

interface DraftCustomSection {
  id: string;
  title: string;
  style: CustomGameSectionStyle;
  color: string; // '' = usar color principal del juego
  rawText: string;
}

interface FormState {
  name: string;
  entry_label: string;
  emoji: string;
  color: string;
  mode: ScoreMode;
  special_cards_shape: SpecialCardShape;
  win_condition: WinCondition;
  end_type: EndType;
  target_score: string;
  rounds_count: string;
  start_scores: Record<string, string>;
  start_score_default: string;
  entry_mode: EntryMode;
  min_players: string;
  max_players: string;
  alert_margin: string;
  default_entry: string;
  teams: boolean;
  manufacturer: string;
  duration_text: string;
  components_text: string;
  rules_url: string;
  description: string;
  objective: string;
  setup: string;
  rules: string;
  scoring_notes: string;
  custom_sections: DraftCustomSection[];
  aliases: string;
}

const SECTION_STYLE_OPTIONS: { value: CustomGameSectionStyle; label: string; hint: string }[] = [
  { value: 'numbered', label: '1, 2, 3… Cuadraditos', hint: 'Igual que Preparación / Cómo se juega' },
  { value: 'stars', label: '☆ Estrellitas', hint: 'Igual que Puntuación' },
  { value: 'callout', label: 'Recuadro tipo Objetivo', hint: 'Caja destacada con título arriba en color' },
  { value: 'inline_box', label: 'Recuadro tipo En Fun Party', hint: 'Caja compacta con etiqueta en línea' },
  { value: 'bullets', label: '• Viñetas de color', hint: 'Lista limpia con puntos del color elegido' },
];

const QUICK_SECTION_COLORS = [
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
];

const toForm = (g?: Partial<Game>, name = ''): FormState => ({
  name: g?.name ?? name,
  entry_label: g?.entry_label ?? 'puntos',
  emoji: g?.emoji ?? '🎴',
  color: g?.color ?? '#8B5CF6',
  mode: g?.mode ?? 'points',
  special_cards_shape: g?.special_cards_shape ?? 'rect',
  win_condition: g?.win_condition ?? 'high',
  end_type: g?.end_type === 'zero' ? 'target' : (g?.end_type ?? 'target'),
  target_score: g?.target_score != null ? String(g.target_score) : g ? '' : '100',
  rounds_count: g?.rounds_count != null ? String(g.rounds_count) : '',
  start_scores: Object.fromEntries(Object.entries(g?.start_scores ?? {}).map(([k, v]) => [k, String(v)])),
  start_score_default: String(g?.start_score_default ?? 0),
  entry_mode: g?.entry_mode ?? 'round',
  min_players: String(g?.min_players ?? 2),
  max_players: String(g?.max_players ?? 8),
  alert_margin: String(g?.alert_margin ?? 10),
  default_entry: g?.default_entry != null ? String(g.default_entry) : '',
  teams: g?.teams ?? false,
  manufacturer: g?.manufacturer ?? '',
  duration_text: g?.duration_text ?? '20 min',
  components_text: g?.components_text ?? '',
  rules_url: g?.rules_url ?? '',
  description: g?.description ?? '',
  objective: g?.objective ?? '',
  setup: (g?.setup ?? []).join('\n'),
  rules: (g?.rules ?? []).join('\n'),
  scoring_notes: (g?.scoring_notes ?? []).join('\n'),
  custom_sections: (g?.custom_sections ?? []).map((sec) => ({
    id: sec.id,
    title: sec.title,
    style: sec.style,
    color: sec.color ?? '',
    rawText: (sec.items ?? []).join('\n'),
  })),
  aliases: (g?.aliases ?? []).join(', '),
});

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
const num = (s: string) => (s.trim() === '' ? null : Number(s));

function toPayload(f: FormState): Partial<Game> {
  const builtCustomSections: CustomGameSection[] = f.custom_sections
    .map((sec) => ({
      id: sec.id,
      title: sec.title.trim(),
      style: sec.style,
      ...(sec.color.trim() ? { color: sec.color.trim() } : {}),
      items: lines(sec.rawText),
    }))
    .filter((sec) => sec.title.length > 0 || sec.items.length > 0);

  return {
    name: f.name.trim(),
    entry_label: f.entry_label.trim() || 'puntos',
    emoji: f.emoji.trim() || '🎴',
    color: f.color,
    mode: f.mode,
    special_cards_shape: f.special_cards_shape,
    win_condition: f.mode === 'trick_bid' ? 'low' : f.win_condition,
    end_type: f.mode === 'countdown' ? 'zero' : f.mode === 'dice_matrix' ? 'rounds' : f.end_type,
    target_score: num(f.target_score),
    rounds_count: f.mode === 'dice_matrix' ? 6 : num(f.rounds_count),
    start_scores: Object.fromEntries(
      Object.entries(f.start_scores)
        .filter(([, v]) => v.trim() !== '')
        .map(([k, v]) => [k, Number(v)]),
    ),
    start_score_default: num(f.start_score_default) ?? 0,
    entry_mode: f.mode === 'trick_bid' ? 'round' : f.entry_mode,
    min_players: num(f.min_players) ?? 2,
    max_players: num(f.max_players) ?? 8,
    alert_margin: num(f.alert_margin) ?? 0,
    default_entry: num(f.default_entry),
    teams: f.teams,
    manufacturer: f.manufacturer.trim(),
    duration_text: f.duration_text.trim(),
    components_text: f.components_text.trim(),
    rules_url: f.rules_url.trim(),
    description: f.description.trim(),
    objective: f.objective.trim(),
    setup: lines(f.setup),
    rules: lines(f.rules),
    scoring_notes: lines(f.scoring_notes),
    custom_sections: builtCustomSections,
    aliases: f.aliases
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean),
  };
}

/** "Configurar <juego>" / "Nuevo juego": adaptable al ancho de pantalla (móvil, tablet y escritorio). */
export function GameFormDialog({
  open,
  onClose,
  game,
  initialName = '',
}: {
  open: boolean;
  onClose: () => void;
  game?: Game;
  initialName?: string;
}) {
  const [f, setF] = useState<FormState>(() => toForm(game, initialName));
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [showAllIcons, setShowAllIcons] = useState(false);
  const [touched, setTouched] = useState<Set<keyof FormState>>(new Set());
  const ai = useAiAvailability();
  const latest = useRef(f);
  latest.current = f;
  const touchedRef = useRef(touched);
  touchedRef.current = touched;
  const colorInputRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();
  const navigate = useNavigate();
  const confirm = useConfirm();

  useEffect(() => {
    if (open) {
      setF(toForm(game, initialName));
      setTouched(new Set());
    }
  }, [open, game, initialName]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((s) => ({ ...s, [k]: v }));
    setTouched((t) => new Set(t).add(k));
  };

  async function completeWithAi() {
    if (!f.name.trim()) return toast.error('Escribe primero el nombre del juego');
    setAiBusy(true);
    try {
      const current = toPayload(f);
      const context = gameContext({ ...current, category: game?.category });
      const { sheet, usedProvider } = await generateGameSheetSmart(f.name.trim(), context);
      const proposed = toForm({ ...sheet, name: f.name } as Partial<Game>);
      const textFields: (keyof FormState)[] = [
        'description',
        'objective',
        'setup',
        'rules',
        'scoring_notes',
        'aliases',
        'manufacturer',
        'duration_text',
        'components_text',
      ];
      const configFields: (keyof FormState)[] = game
        ? []
        : [
            'emoji',
            'entry_label',
            'mode',
            'win_condition',
            'end_type',
            'target_score',
            'rounds_count',
            'start_score_default',
            'entry_mode',
            'min_players',
            'max_players',
            'alert_margin',
            'default_entry',
            'teams',
          ];
      const base = latest.current;
      const next = { ...base };
      let filled = 0;
      for (const k of textFields)
        if (!String(base[k] ?? '').trim() && String(proposed[k] ?? '').trim()) {
          (next as Record<string, unknown>)[k] = proposed[k];
          filled++;
        }
      for (const k of configFields)
        if (!touchedRef.current.has(k) && base[k] !== proposed[k]) {
          (next as Record<string, unknown>)[k] = proposed[k];
          filled++;
        }
      setF(next);
      toast.success(
        filled
          ? `Ficha completada con ${AI_PROVIDERS[usedProvider].label}. Revísala antes de guardar.`
          : 'No había campos vacíos que completar',
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAiBusy(false);
    }
  }

  async function save() {
    if (!f.name.trim()) return toast.error('El nombre es obligatorio');
    if ((f.mode === 'points' || f.mode === 'trick_bid') && f.end_type === 'target' && !(Number(f.target_score) > 0))
      return toast.error('Indica la puntuación objetivo');
    if ((f.mode === 'points' || f.mode === 'trick_bid') && f.end_type === 'rounds' && !(Number(f.rounds_count) > 0))
      return toast.error('Indica el número de rondas');
    setSaving(true);
    try {
      const saved = game ? await api.games.update(game.id, toPayload(f)) : await api.games.create(toPayload(f));
      await invalidate(keys.games, keys.game(saved.id));
      toast.success(game ? 'Parámetros guardados' : 'Juego creado');
      onClose();
      if (!game) navigate(`/juegos/${saved.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!game) return;
    const g = await api.games.reset(game.id);
    await invalidate(keys.games, keys.game(g.id));
    setF(toForm(g));
    toast.success('Valores oficiales restablecidos');
  }

  async function remove() {
    if (!game) return;
    const ok = await confirm({
      title: `¿Eliminar ${game.name}?`,
      description:
        'El juego desaparecerá de tu catálogo (las partidas ya jugadas se conservan y puedes revertirlo desde Ajustes › Deshacer cambios).',
      confirmLabel: 'Eliminar juego',
      danger: true,
    });
    if (!ok) return;
    await api.games.remove(game.id);
    await invalidate(keys.games);
    toast.success(`«${game.name}» eliminado del catálogo`);
    onClose();
    navigate('/juegos');
  }

  function addCustomSection() {
    const newSec: DraftCustomSection = {
      id: `sec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: '',
      style: 'numbered',
      color: '',
      rawText: '',
    };
    set('custom_sections', [...f.custom_sections, newSec]);
  }

  function patchCustomSection(id: string, patch: Partial<DraftCustomSection>) {
    set(
      'custom_sections',
      f.custom_sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    );
  }

  function moveCustomSection(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= f.custom_sections.length) return;
    const copy = [...f.custom_sections];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    set('custom_sections', copy);
  }

  async function deleteCustomSection(sec: DraftCustomSection) {
    if (sec.title.trim() || sec.rawText.trim()) {
      const ok = await confirm({
        title: `¿Eliminar el apartado «${sec.title.trim() || 'Sin título'}»?`,
        description: 'Se quitará de los apartados adicionales de esta ficha.',
        confirmLabel: 'Eliminar apartado',
        danger: true,
      });
      if (!ok) return;
    }
    set(
      'custom_sections',
      f.custom_sections.filter((s) => s.id !== sec.id),
    );
  }

  const counts = [2, 3, 4, 5, 6, 7, 8];
  const isCustomHexColor = !PLAYER_COLORS.some((c) => c.hex.toLowerCase() === f.color.toLowerCase());
  const visibleIcons = showAllIcons ? GAME_EMOJIS : GAME_EMOJIS.slice(0, 36);
  const gameAccent = ensureVibrantGameColor(f.color, f.name || 'Juego');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={game ? `Configurar ${game.name}` : 'Nuevo juego'}
      className="max-w-lg sm:max-w-2xl lg:max-w-4xl"
    >
      <div className="space-y-5 pt-1">
        {/* Fila superior: Nombre, Unidad/Etiqueta, Duración y Nº de cartas/dados */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label className="label">Nombre del juego</label>
            <input
              className="field"
              placeholder="Ej. UNO: Show 'Em No Mercy"
              value={f.name}
              onChange={(e) => set('name', e.target.value)}
              autoFocus
            />
          </div>
          <div className="grid grid-cols-3 gap-2 sm:col-span-7">
            <div>
              <label className="label">Etiqueta pts</label>
              <input
                className="field"
                placeholder="puntos"
                value={f.entry_label}
                onChange={(e) => set('entry_label', e.target.value)}
              />
            </div>
            <div>
              <label className="label">Duración</label>
              <input
                className="field"
                placeholder="15–30 min"
                value={f.duration_text}
                onChange={(e) => set('duration_text', e.target.value)}
              />
            </div>
            <div>
              <label className="label">Cartas / Dados</label>
              <input
                className="field"
                placeholder="Ej. 168 cartas o 5 dados"
                value={f.components_text}
                onChange={(e) => set('components_text', e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Icono ampliado + Paleta de colores con selector libre de color */}
        <div className="rounded-2xl border border-line bg-surface-2/30 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label className="label mb-0">Icono ({GAME_EMOJIS.length} disponibles o escribe cualquiera)</label>
            <div className="flex items-center gap-2">
              <input
                aria-label="Emoji personalizado"
                title="Escribe o pega cualquier emoji del teclado"
                value={f.emoji}
                onChange={(e) => set('emoji', e.target.value.slice(0, 8))}
                className="field h-8 w-16 px-2 text-center text-base"
              />
              <button
                type="button"
                onClick={() => setShowAllIcons((v) => !v)}
                className="text-xs font-bold text-violet-300 hover:underline"
              >
                {showAllIcons ? 'Ver menos iconos' : `Ver los ${GAME_EMOJIS.length} iconos`}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {visibleIcons.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={e}
                onClick={() => set('emoji', e)}
                className={cn(
                  'size-8 rounded-lg text-lg transition-transform active:scale-95',
                  f.emoji === e ? 'bg-violet-500/30 ring-2 ring-violet-400' : 'bg-surface-2 hover:bg-surface-3',
                )}
              >
                {e}
              </button>
            ))}
          </div>

          <div className="mt-3.5 border-t border-line/70 pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-300">Color de acento de la ficha</span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-zinc-200">
                <span className="size-3 rounded-full" style={{ background: f.color }} />
                {f.color.toUpperCase()}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PLAYER_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  aria-label={c.name}
                  onClick={() => set('color', c.hex)}
                  className={cn(
                    'size-7 rounded-full transition-transform hover:scale-110',
                    f.color.toLowerCase() === c.hex.toLowerCase() &&
                      'ring-2 ring-white ring-offset-2 ring-offset-[#11131d]',
                  )}
                  style={{ background: c.hex }}
                />
              ))}

              {/* Botón de paleta completa RGB para elegir CUALQUIER color */}
              <button
                type="button"
                onClick={() => colorInputRef.current?.click()}
                title="Elegir cualquier color personalizado de la paleta completa"
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-extrabold text-white shadow transition-transform hover:scale-105',
                  isCustomHexColor
                    ? 'border-white ring-2 ring-white ring-offset-2 ring-offset-[#11131d]'
                    : 'border-white/40',
                )}
                style={{
                  background: isCustomHexColor
                    ? f.color
                    : 'conic-gradient(from 90deg, #ef4444, #f59e0b, #10b981, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                }}
              >
                <Palette className="size-3.5 drop-shadow" />
                <span className="drop-shadow">Paleta libre</span>
              </button>
              <input
                ref={colorInputRef}
                type="color"
                aria-label="Selector libre de la paleta de colores"
                value={/^#[0-9a-fA-F]{6}$/.test(f.color) ? f.color : '#8B5CF6'}
                onChange={(e) => set('color', e.target.value.toUpperCase())}
                className="sr-only"
              />
            </div>
          </div>
        </div>

        {/* Reglas del marcador en 2 columnas en pantallas anchas */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3.5 rounded-2xl border border-line bg-surface-2/25 p-3.5">
            <div>
              <label className="label">Tipo de marcador</label>
              <Segmented
                value={f.mode}
                onChange={(v) => {
                  set('mode', v);
                  if (v === 'trick_bid') {
                    set('win_condition', 'low');
                    set('entry_mode', 'round');
                    if (!f.entry_label || f.entry_label === 'puntos') set('entry_label', 'Pilis');
                    if (!f.target_score || Number(f.target_score) > 25) set('target_score', '8');
                  }
                }}
                options={[
                  { value: 'points', label: 'Puntos' },
                  { value: 'trick_bid', label: 'Apuestas/Pili' },
                  { value: 'countdown', label: 'Presupuesto' },
                  { value: 'dice_matrix', label: 'Dados' },
                ]}
              />
            </div>

            <div>
              <label className="label">¿Quién gana?</label>
              <Segmented
                value={f.win_condition}
                onChange={(v) => set('win_condition', v)}
                options={[
                  { value: 'high', label: 'Más puntos' },
                  { value: 'low', label: 'Menos puntos' },
                ]}
              />
            </div>

            {f.mode === 'countdown' ? (
              <div>
                <label className="label">Presupuesto inicial por nº de jugadores</label>
                <div className="grid grid-cols-3 gap-2">
                  {counts.map((n) => (
                    <div key={n} className="flex items-center gap-1 rounded-xl border border-line bg-surface-2/50 pl-2">
                      <span className="text-xs text-zinc-500">{n}j</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        aria-label={`Presupuesto con ${n} jugadores`}
                        className="h-9 w-full rounded-lg bg-transparent px-2 text-sm outline-none"
                        value={f.start_scores[String(n)] ?? ''}
                        onChange={(e) => set('start_scores', { ...f.start_scores, [String(n)]: e.target.value })}
                      />
                    </div>
                  ))}
                </div>
                <input
                  type="number"
                  inputMode="numeric"
                  aria-label="Presupuesto por defecto"
                  className="field mt-2"
                  value={f.start_score_default}
                  onChange={(e) => set('start_score_default', e.target.value)}
                />
              </div>
            ) : (
              <div>
                <label className="label">Fin de la partida</label>
                <Segmented
                  value={f.end_type}
                  onChange={(v) => set('end_type', v)}
                  options={[
                    { value: 'target', label: 'Puntuación' },
                    { value: 'rounds', label: 'Nº rondas' },
                    { value: 'manual', label: 'Manual' },
                  ]}
                />
                {f.end_type === 'target' && (
                  <input
                    type="number"
                    inputMode="numeric"
                    className="field mt-2"
                    placeholder="Puntuación objetivo"
                    aria-label="Puntuación objetivo"
                    value={f.target_score}
                    onChange={(e) => set('target_score', e.target.value)}
                  />
                )}
                {f.end_type === 'rounds' && (
                  <input
                    type="number"
                    inputMode="numeric"
                    className="field mt-2"
                    placeholder="Número de rondas"
                    aria-label="Número de rondas"
                    value={f.rounds_count}
                    onChange={(e) => set('rounds_count', e.target.value)}
                  />
                )}
              </div>
            )}
          </div>

          <div className="space-y-3.5 rounded-2xl border border-line bg-surface-2/25 p-3.5">
            <div>
              <label className="label">Cómo se anota</label>
              <Segmented
                value={f.entry_mode}
                onChange={(v) => set('entry_mode', v)}
                options={[
                  { value: 'round', label: 'Todos puntúan cada ronda' },
                  { value: 'free', label: 'Solo uno por anotación' },
                ]}
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['min_players', 'Mín. jug.'],
                  ['max_players', 'Máx. jug.'],
                  ['alert_margin', 'Margen alerta'],
                ] as const
              ).map(([k, l]) => (
                <div key={k}>
                  <label className="label text-xs">{l}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="field"
                    aria-label={l}
                    value={f[k]}
                    onChange={(e) => set(k, e.target.value)}
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="label text-xs">Valor rápido (ej. 1 victoria)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  className="field"
                  placeholder="Vacío = teclado"
                  value={f.default_entry}
                  onChange={(e) => set('default_entry', e.target.value)}
                />
              </div>
              <div>
                <label className="label text-xs">Parejas / Equipos</label>
                <button
                  type="button"
                  onClick={() => set('teams', !f.teams)}
                  className="flex h-11 w-full items-center justify-between rounded-xl border border-line bg-surface px-3 text-xs"
                  aria-pressed={f.teams}
                >
                  <span>Por parejas</span>
                  <span className={cn('font-bold', f.teams ? 'text-violet-300' : 'text-zinc-400')}>
                    {f.teams ? 'Sí' : 'No'}
                  </span>
                </button>
              </div>
            </div>

            <div>
              <label className="label text-xs">Formato de cartas especiales</label>
              <Segmented
                value={f.special_cards_shape}
                onChange={(v) => set('special_cards_shape', v)}
                options={[
                  { value: 'rect', label: 'Rectangulares (Naipe)' },
                  { value: 'square', label: 'Cuadradas (1:1)' },
                ]}
              />
            </div>
          </div>
        </div>

        {/* Metadatos editoriales y enlaces */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="label">Fabricante / Editorial</label>
            <input className="field" value={f.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} />
          </div>
          <div>
            <label className="label">Reglamento (enlace web)</label>
            <input
              className="field"
              placeholder="https://…"
              value={f.rules_url}
              onChange={(e) => set('rules_url', e.target.value)}
            />
          </div>
          <div>
            <label className="label">Nombres para voz (comas)</label>
            <input
              className="field"
              placeholder="uno mercy, no mercy..."
              value={f.aliases}
              onChange={(e) => set('aliases', e.target.value)}
            />
          </div>
        </div>

        {/* Textos principales de la ficha (2 columnas en escritorio para ver todo cómodo) */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div>
            <label className="label">Descripción</label>
            <textarea
              className="textarea"
              rows={2}
              value={f.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </div>
          <div>
            <label className="label">Objetivo</label>
            <textarea
              className="textarea"
              rows={2}
              value={f.objective}
              onChange={(e) => set('objective', e.target.value)}
            />
          </div>
          <div>
            <label className="label">Preparación (un paso por línea)</label>
            <textarea className="textarea" rows={4} value={f.setup} onChange={(e) => set('setup', e.target.value)} />
          </div>
          <div>
            <label className="label">Cómo se juega, paso a paso (un paso por línea)</label>
            <textarea className="textarea" rows={4} value={f.rules} onChange={(e) => set('rules', e.target.value)} />
          </div>
          <div className="lg:col-span-2">
            <label className="label">Puntuación (una nota por línea)</label>
            <textarea
              className="textarea"
              rows={3}
              value={f.scoring_notes}
              onChange={(e) => set('scoring_notes', e.target.value)}
            />
          </div>
        </div>

        {/* NUEVO: APARTADOS ADICIONALES MANUALES (aparecen tras "En Fun Party" al pulsar «Ver más») */}
        <div className="space-y-3 rounded-2xl border border-violet-500/35 bg-violet-500/8 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-extrabold text-zinc-100">
                Apartados adicionales manuales ({f.custom_sections.length})
              </p>
              <p className="text-xs text-zinc-400">
                Se mostrarán debajo de «En Fun Party» al pulsar el desplegable <b>Ver más</b>, con el estilo y color que
                elijas.
              </p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={addCustomSection}>
              <Plus className="size-3.5 text-violet-400" /> Añadir apartado
            </Button>
          </div>

          {f.custom_sections.length > 0 && (
            <div className="space-y-3">
              {f.custom_sections.map((sec, idx) => {
                const secColor = sec.color.trim() || gameAccent;
                const previewLines = lines(sec.rawText);

                return (
                  <div key={sec.id} className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-violet-300">Apartado extra #{idx + 1}</span>
                      <div className="flex items-center gap-1">
                        {f.custom_sections.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              title="Subir apartado"
                              onClick={() => moveCustomSection(idx, -1)}
                              className="rounded-lg p-1 text-zinc-400 hover:bg-surface-2 disabled:opacity-25"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === f.custom_sections.length - 1}
                              title="Bajar apartado"
                              onClick={() => moveCustomSection(idx, 1)}
                              className="rounded-lg p-1 text-zinc-400 hover:bg-surface-2 disabled:opacity-25"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          title="Eliminar apartado"
                          onClick={() => void deleteCustomSection(sec)}
                          className="rounded-lg p-1 text-rose-400 hover:bg-surface-2"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <label className="label text-xs">Título del apartado</label>
                        <input
                          className="field h-9 text-xs"
                          placeholder="Ej. Regla de Eliminación, Variantes, Desempate…"
                          value={sec.title}
                          onChange={(e) => patchCustomSection(sec.id, { title: e.target.value })}
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="label text-xs">Formato / Estilo visual</label>
                        <select
                          className="field h-9 px-2.5 text-xs"
                          value={sec.style}
                          onChange={(e) =>
                            patchCustomSection(sec.id, { style: e.target.value as CustomGameSectionStyle })
                          }
                        >
                          {SECTION_STYLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="label text-xs">Color del apartado</label>
                        <div className="flex h-9 items-center gap-1 rounded-xl border border-line bg-surface-2 px-2">
                          <button
                            type="button"
                            title="Usar automáticamente el color principal del juego"
                            onClick={() => patchCustomSection(sec.id, { color: '' })}
                            className={cn(
                              'rounded px-1.5 py-0.5 text-[10px] font-bold',
                              !sec.color ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200',
                            )}
                          >
                            Auto
                          </button>
                          {QUICK_SECTION_COLORS.slice(0, 4).map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => patchCustomSection(sec.id, { color: hex })}
                              className={cn(
                                'size-4 shrink-0 rounded-full',
                                sec.color.toLowerCase() === hex.toLowerCase() && 'ring-2 ring-white',
                              )}
                              style={{ background: hex }}
                            />
                          ))}
                          <input
                            type="color"
                            title="Elegir cualquier color para este apartado"
                            value={/^#[0-9a-fA-F]{6}$/.test(secColor) ? secColor : '#8B5CF6'}
                            onChange={(e) => patchCustomSection(sec.id, { color: e.target.value.toUpperCase() })}
                            className="ml-auto size-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="label text-xs">
                        Contenido ({sec.style === 'callout' || sec.style === 'inline_box' ? 'texto del recuadro' : 'un elemento por línea'})
                      </label>
                      <textarea
                        rows={3}
                        className="textarea text-xs"
                        placeholder={
                          sec.style === 'numbered'
                            ? 'Paso 1...\nPaso 2...'
                            : sec.style === 'stars'
                              ? 'Nota importante 1...\nNota importante 2...'
                              : 'Escribe el texto de este apartado...'
                        }
                        value={sec.rawText}
                        onChange={(e) => patchCustomSection(sec.id, { rawText: e.target.value })}
                      />
                    </div>

                    {/* Mini vista previa en vivo para ver exactamente cómo lucirá en la ficha */}
                    {(sec.title.trim() || previewLines.length > 0) && (
                      <div className="rounded-xl border border-dashed border-line-strong/70 bg-page/55 p-2.5">
                        <p className="mb-1.5 text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
                          Vista previa:
                        </p>
                        <CustomGameSectionRenderer
                          section={{
                            id: sec.id,
                            title: sec.title.trim() || 'Título del apartado',
                            style: sec.style,
                            color: secColor,
                            items: previewLines.length ? previewLines : ['Texto de ejemplo del apartado'],
                          }}
                          fallbackColor={gameAccent}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Botones finales */}
        <div className="space-y-2 pt-1">
          {ai.available && (
            <Button variant="secondary" className="w-full" onClick={completeWithAi} disabled={aiBusy || !f.name.trim()}>
              {aiBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Completar campos
              vacíos con IA
            </Button>
          )}
          <Button className="w-full" size="lg" onClick={save} disabled={saving}>
            {game ? 'Guardar parámetros' : 'Crear juego'}
          </Button>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {game && !game.is_custom && (
              <Button variant="ghost" className="w-full" onClick={reset}>
                Restablecer valores oficiales
              </Button>
            )}
            {game && (
              <Button
                variant="danger"
                className={cn('w-full', game.is_custom && 'sm:col-span-2')}
                onClick={remove}
              >
                <Trash2 className="size-4" /> Eliminar juego
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** Renderizador reutilizable de un apartado manual personalizado con la estética exacta de la ficha de Fun Party. */
export function CustomGameSectionRenderer({
  section,
  fallbackColor,
}: {
  section: CustomGameSection;
  fallbackColor: string;
}) {
  const c = section.color?.trim() || fallbackColor;
  const items = section.items ?? [];
  if (!section.title && !items.length) return null;

  if (section.style === 'callout') {
    return (
      <div
        className="rounded-2xl border px-4 py-3"
        style={{ borderColor: alpha(c, 0.44), background: alpha(c, 0.1) }}
      >
        {section.title && (
          <p className="text-[11px] font-bold tracking-[0.2em] uppercase" style={{ color: c }}>
            {section.title}
          </p>
        )}
        <div className="mt-1 space-y-1.5 text-[15px] leading-relaxed text-zinc-100">
          {items.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      </div>
    );
  }

  if (section.style === 'inline_box') {
    return (
      <div
        className="rounded-xl border bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-zinc-200"
        style={{ borderColor: alpha(c, 0.4) }}
      >
        {section.title && (
          <>
            <span className="text-[11px] font-bold tracking-wider uppercase" style={{ color: c }}>
              {section.title}
            </span>
            {items.length > 0 && ' · '}
          </>
        )}
        <span>{items.join(' · ')}</span>
      </div>
    );
  }

  if (section.style === 'stars') {
    return (
      <section>
        {section.title && <h3 className="mb-3 text-lg font-bold text-zinc-50">{section.title}</h3>}
        <ul className="space-y-2">
          {items.map((line, i) => (
            <li key={i} className="flex gap-2 text-sm leading-relaxed text-zinc-300">
              <Star className="mt-0.5 size-4 shrink-0" style={{ color: c }} />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  if (section.style === 'bullets') {
    return (
      <section>
        {section.title && <h3 className="mb-3 text-lg font-bold text-zinc-50">{section.title}</h3>}
        <ul className="space-y-2">
          {items.map((line, i) => (
            <li key={i} className="flex items-start gap-2.5 text-sm leading-relaxed text-zinc-300">
              <span className="mt-2 size-2 shrink-0 rounded-full" style={{ background: c }} />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  // Por defecto: 'numbered' -> Cuadraditos numerados 1, 2, 3... idéntico a Preparación y Cómo se juega
  return (
    <section>
      {section.title && <h3 className="mb-3 text-lg font-bold text-zinc-50">{section.title}</h3>}
      <ol className="space-y-3">
        {items.map((line, i) => (
          <li key={i} className="flex gap-3 text-sm leading-relaxed text-zinc-300">
            <span
              className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold"
              style={{ background: alpha(c, 0.18), color: c }}
            >
              {i + 1}
            </span>
            <span>{line}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
