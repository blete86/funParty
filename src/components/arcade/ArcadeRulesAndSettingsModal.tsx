import { BookOpen, ImagePlus, RotateCcw, Save, SlidersHorizontal, Sparkles, Star, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ARCADE_GAMES,
  ARCADE_UNIQUE_CARDS,
  getEffectiveArcadeRules,
  loadArcadeGameConfig,
  loadGameCardImages,
  resetArcadeGameConfig,
  saveArcadeGameConfig,
  saveGameCardImage,
  type ArcadeGameConfig,
  type ArcadeGameId,
  type ArcadeUniqueCardSlot,
} from '../../lib/arcadeStore';
import { alpha, cn } from '../../lib/utils';
import { ResilientGameImg } from '../ResilientGameImg';
import { fitCardImageToShape } from '../SpecialCardsSection';
import { Button } from '../ui/Button';
import { useConfirm } from '../ui/Confirm';
import { Dialog, Sheet } from '../ui/Dialog';
import { Segmented, Tabs } from '../ui/Segmented';

export function ArcadeRulesSheet({
  gameId,
  open,
  onClose,
  onOpenSettings,
}: {
  gameId: ArcadeGameId | null;
  open: boolean;
  onClose: () => void;
  onOpenSettings?: (id: ArcadeGameId) => void;
}) {
  if (!gameId) return null;
  const meta = ARCADE_GAMES.find((g) => g.id === gameId)!;
  const rules = getEffectiveArcadeRules(gameId);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Reglas · ${meta.title}`}
      description={`${meta.badge} · ${meta.playersLabel}`}
    >
      <div className="space-y-5 pb-4">
        <div
          className="rounded-2xl border px-4 py-3"
          style={{ borderColor: alpha(meta.color, 0.45), background: alpha(meta.color, 0.1) }}
        >
          <p className="text-[11px] font-extrabold tracking-[0.18em] uppercase" style={{ color: meta.color }}>
            Objetivo del juego
          </p>
          <p className="mt-1 text-sm leading-relaxed text-zinc-100">{rules.objective}</p>
        </div>

        {rules.setup.length > 0 && (
          <section>
            <h3 className="mb-2.5 text-base font-extrabold text-zinc-50">Preparación</h3>
            <ol className="space-y-2.5">
              {rules.setup.map((step, i) => (
                <li key={i} className="flex gap-2.5 text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  <span
                    className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold"
                    style={{ background: alpha(meta.color, 0.2), color: meta.color }}
                  >
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {rules.howToPlay.length > 0 && (
          <section>
            <h3 className="mb-2.5 text-base font-extrabold text-zinc-50">Cómo se juega, paso a paso</h3>
            <ol className="space-y-2.5">
              {rules.howToPlay.map((step, i) => (
                <li key={i} className="flex gap-2.5 text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  <span
                    className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold"
                    style={{ background: alpha(meta.color, 0.2), color: meta.color }}
                  >
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {rules.scoring.length > 0 && (
          <section>
            <h3 className="mb-2.5 text-base font-extrabold text-zinc-50">Puntuación</h3>
            <ul className="space-y-2">
              {rules.scoring.map((note, i) => (
                <li key={i} className="flex gap-2 text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  <Star className="mt-0.5 size-4 shrink-0" style={{ color: meta.color }} />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {onOpenSettings && (
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              onClose();
              onOpenSettings(gameId);
            }}
          >
            <SlidersHorizontal className="size-4" /> Configurar opciones, reglas{meta.isCardGame ? ' e imágenes de cartas' : ''}
          </Button>
        )}
      </div>
    </Sheet>
  );
}

const toLines = (arr: string[]) => arr.join('\n');
const fromLines = (txt: string) =>
  txt
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export function ArcadeGameSettingsDialog({
  gameId,
  open,
  initialTab = 'options',
  onClose,
}: {
  gameId: ArcadeGameId | null;
  open: boolean;
  initialTab?: 'options' | 'rules' | 'cards';
  onClose: () => void;
}) {
  if (!gameId) return null;
  const meta = ARCADE_GAMES.find((g) => g.id === gameId)!;
  const isCardGame = Boolean(meta.isCardGame) && (gameId === 'flip7' || gameId === 'skyjo' || gameId === 'siete_media');

  const [tab, setTab] = useState<'options' | 'rules' | 'cards'>(
    initialTab === 'cards' && !isCardGame ? 'options' : initialTab,
  );
  const [cfg, setCfg] = useState<ArcadeGameConfig>(() => loadArcadeGameConfig(gameId));

  const effRules = getEffectiveArcadeRules(gameId);
  const [objText, setObjText] = useState(effRules.objective);
  const [setupText, setSetupText] = useState(toLines(effRules.setup));
  const [howText, setHowText] = useState(toLines(effRules.howToPlay));
  const [scoreText, setScoreText] = useState(toLines(effRules.scoring));

  const [cardImages, setCardImages] = useState<Record<string, string>>(() => loadGameCardImages(gameId));
  const [selectedCardGroup, setSelectedCardGroup] = useState<string>('ALL');
  const [editingSlot, setEditingSlot] = useState<ArcadeUniqueCardSlot | null>(null);
  const confirm = useConfirm();

  useEffect(() => {
    if (!open) return;
    setTab(initialTab === 'cards' && !isCardGame ? 'options' : initialTab);
    const loaded = loadArcadeGameConfig(gameId);
    setCfg(loaded);
    const r = getEffectiveArcadeRules(gameId);
    setObjText(r.objective);
    setSetupText(toLines(r.setup));
    setHowText(toLines(r.howToPlay));
    setScoreText(toLines(r.scoring));
    setCardImages(loadGameCardImages(gameId));
    setSelectedCardGroup('ALL');
  }, [open, gameId, initialTab, isCardGame]);

  async function handleSaveAll() {
    await saveArcadeGameConfig(gameId!, {
      ...cfg,
      customRules: {
        objective: objText.trim() || meta.defaultRules.objective,
        setup: fromLines(setupText),
        howToPlay: fromLines(howText),
        scoring: fromLines(scoreText),
      },
    });
    toast.success(`Ajustes y reglas guardados en «${meta.title}»`);
    onClose();
  }

  async function handleResetDefaults() {
    const fresh = await resetArcadeGameConfig(gameId!);
    setCfg(fresh);
    setObjText(meta.defaultRules.objective);
    setSetupText(toLines(meta.defaultRules.setup));
    setHowText(toLines(meta.defaultRules.howToPlay));
    setScoreText(toLines(meta.defaultRules.scoring));
    toast.success('Opciones y reglas oficiales restablecidas');
  }

  const uniqueCards: ArcadeUniqueCardSlot[] = isCardGame
    ? ARCADE_UNIQUE_CARDS[gameId as 'flip7' | 'skyjo' | 'siete_media']
    : [];
  const cardGroups = Array.from(new Set(uniqueCards.map((c) => c.group)));
  const filteredSlots =
    selectedCardGroup === 'ALL' ? uniqueCards : uniqueCards.filter((c) => c.group === selectedCardGroup);

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={`Ajustes · ${meta.title}`}
        description="Personaliza las opciones de partida, edita sus reglas o asigna imágenes reales a cada carta única."
        className="max-w-2xl"
      >
        <div className="space-y-4 pt-2">
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'options', label: 'Opciones de juego' },
              { value: 'rules', label: 'Editar reglas' },
              ...(isCardGame
                ? [{ value: 'cards' as const, label: `Cartas (${Object.keys(cardImages).length}/${uniqueCards.length})` }]
                : []),
            ]}
          />

          {/* PESTAÑA 1: OPCIONES DE PARTIDA */}
          {tab === 'options' && (
            <div className="space-y-3.5">
              {(gameId === 'poker_dice' || gameId === 'yahtzee') && (
                <div>
                  <label className="label text-xs">Máximo de tiradas por turno</label>
                  <Segmented
                    value={String(cfg.rollsPerTurn ?? 3)}
                    onChange={(v) => setCfg((c) => ({ ...c, rollsPerTurn: Number(v) }))}
                    options={[
                      { value: '2', label: '2 tiradas (Rápido)' },
                      { value: '3', label: '3 tiradas (Oficial)' },
                    ]}
                  />
                </div>
              )}

              {gameId === 'poker_dice' && (
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-xs">
                  <span className="pr-2 text-zinc-200">
                    Permitir <b>Plenos acumulables (Dados calientes)</b> al sacar los 5 dados iguales antes de la última tirada
                  </span>
                  <input
                    type="checkbox"
                    checked={cfg.allowHotDicePleno !== false}
                    onChange={(e) => setCfg((c) => ({ ...c, allowHotDicePleno: e.target.checked }))}
                    className="size-4 accent-violet-500"
                  />
                </label>
              )}

              {gameId === 'yahtzee' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="label text-xs">Meta Bono Superior (Unos..Seises)</label>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      className="field h-10 font-mono text-sm"
                      value={cfg.upperBonusThreshold ?? 63}
                      onChange={(e) => setCfg((c) => ({ ...c, upperBonusThreshold: Number(e.target.value) || 63 }))}
                    />
                  </div>
                  <div>
                    <label className="label text-xs">Puntos del Bono Superior</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      className="field h-10 font-mono text-sm"
                      value={cfg.upperBonusPoints ?? 35}
                      onChange={(e) => setCfg((c) => ({ ...c, upperBonusPoints: Number(e.target.value) || 0 }))}
                    />
                  </div>
                </div>
              )}

              {gameId === 'farkle' && (
                <div>
                  <label className="label text-xs">Puntuación objetivo para ganar</label>
                  <Segmented
                    value={String(cfg.targetScore ?? 5000)}
                    onChange={(v) => setCfg((c) => ({ ...c, targetScore: Number(v) }))}
                    options={[
                      { value: '2500', label: '2.500 (Corta)' },
                      { value: '5000', label: '5.000 (Estándar)' },
                      { value: '10000', label: '10.000 (Clásica)' },
                    ]}
                  />
                </div>
              )}

              {gameId === 'martinetti' && (
                <div>
                  <label className="label text-xs">Recorrido de la escalera</label>
                  <Segmented
                    value={cfg.roundTrip !== false ? 'round' : 'oneway'}
                    onChange={(v) => setCfg((c) => ({ ...c, roundTrip: v === 'round' }))}
                    options={[
                      { value: 'round', label: 'Ida y vuelta (1 → 12 → 1)' },
                      { value: 'oneway', label: 'Solo ida rápida (1 → 12)' },
                    ]}
                  />
                </div>
              )}

              {gameId === 'flip7' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="label text-xs">Puntuación objetivo</label>
                      <input
                        type="number"
                        min={50}
                        max={1000}
                        step={25}
                        className="field h-10 font-mono text-sm"
                        value={cfg.targetScore ?? 200}
                        onChange={(e) => setCfg((c) => ({ ...c, targetScore: Math.max(50, Number(e.target.value) || 200) }))}
                      />
                    </div>
                    <div>
                      <label className="label text-xs">Bono por lograr 7 cartas</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="field h-10 font-mono text-sm"
                        value={cfg.flip7Bonus ?? 15}
                        onChange={(e) => setCfg((c) => ({ ...c, flip7Bonus: Math.max(0, Number(e.target.value) || 0) }))}
                      />
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-xs">
                    <span className="pr-2 text-zinc-200">
                      Incluir cartas especiales y modificadores (Escudo 🛡️, Freeze ❄️, Levanta 3, ×2 y bonos +2..+10)
                    </span>
                    <input
                      type="checkbox"
                      checked={cfg.includeActionCards !== false}
                      onChange={(e) => setCfg((c) => ({ ...c, includeActionCards: e.target.checked }))}
                      className="size-4 accent-violet-500"
                    />
                  </label>
                </div>
              )}

              {gameId === 'skyjo' && (
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-xs">
                    <span className="pr-2 text-zinc-200">
                      Eliminar automáticamente columnas verticales de <b>3 números iguales</b> (0 puntos)
                    </span>
                    <input
                      type="checkbox"
                      checked={cfg.eliminateColumnsOf3 !== false}
                      onChange={(e) => setCfg((c) => ({ ...c, eliminateColumnsOf3: e.target.checked }))}
                      className="size-4 accent-violet-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-xs">
                    <span className="pr-2 text-zinc-200">
                      Aplicar <b>penalización ×2</b> a quien cierra la matriz si otro jugador empata o tiene menos puntos
                    </span>
                    <input
                      type="checkbox"
                      checked={cfg.doublePenaltyOnFailClose !== false}
                      onChange={(e) => setCfg((c) => ({ ...c, doublePenaltyOnFailClose: e.target.checked }))}
                      className="size-4 accent-violet-500"
                    />
                  </label>
                </div>
              )}

              {gameId === 'siete_media' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="label text-xs">Manos por partida</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      className="field h-10 font-mono text-sm"
                      value={cfg.totalHands ?? 5}
                      onChange={(e) => setCfg((c) => ({ ...c, totalHands: Math.max(1, Number(e.target.value) || 5) }))}
                    />
                  </div>
                  <div>
                    <label className="label text-xs">Puntos clavar 7½</label>
                    <input
                      type="number"
                      min={5}
                      max={50}
                      className="field h-10 font-mono text-sm"
                      value={cfg.exactBonusPoints ?? 20}
                      onChange={(e) => setCfg((c) => ({ ...c, exactBonusPoints: Math.max(1, Number(e.target.value) || 20) }))}
                    />
                  </div>
                  <div>
                    <label className="label text-xs">Mejor mano ronda</label>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      className="field h-10 font-mono text-sm"
                      value={cfg.winHandPoints ?? 12}
                      onChange={(e) => setCfg((c) => ({ ...c, winHandPoints: Math.max(1, Number(e.target.value) || 12) }))}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => void handleResetDefaults()}>
                  <RotateCcw className="size-3.5" /> Restablecer valores oficiales
                </Button>
                <Button type="button" onClick={() => void handleSaveAll()}>
                  <Save className="size-4" /> Guardar ajustes
                </Button>
              </div>
            </div>
          )}

          {/* PESTAÑA 2: EDITAR REGLAS DEL JUEGO */}
          {tab === 'rules' && (
            <div className="max-h-[60dvh] space-y-3 overflow-y-auto pr-1">
              <div>
                <label className="label text-xs">Objetivo (1 frase clara)</label>
                <textarea
                  rows={2}
                  className="textarea text-xs"
                  value={objText}
                  onChange={(e) => setObjText(e.target.value)}
                />
              </div>
              <div>
                <label className="label text-xs">Preparación (un paso por línea)</label>
                <textarea
                  rows={3}
                  className="textarea text-xs"
                  value={setupText}
                  onChange={(e) => setSetupText(e.target.value)}
                />
              </div>
              <div>
                <label className="label text-xs">Cómo se juega, paso a paso (un paso por línea)</label>
                <textarea
                  rows={5}
                  className="textarea text-xs"
                  value={howText}
                  onChange={(e) => setHowText(e.target.value)}
                />
              </div>
              <div>
                <label className="label text-xs">Puntuación (una nota por línea)</label>
                <textarea
                  rows={3}
                  className="textarea text-xs"
                  value={scoreText}
                  onChange={(e) => setScoreText(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button type="button" variant="outline" size="sm" onClick={() => void handleResetDefaults()}>
                  <RotateCcw className="size-3.5" /> Reglas oficiales
                </Button>
                <Button type="button" onClick={() => void handleSaveAll()}>
                  <Save className="size-4" /> Guardar reglas
                </Button>
              </div>
            </div>
          )}

          {/* PESTAÑA 3: IMÁGENES DE CARTAS ÚNICAS (SOLO 1 POR TIPO DE CARTA, CON DRAG & DROP / SUBIR / URL) */}
          {tab === 'cards' && isCardGame && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3 py-2 text-xs text-violet-100">
                <Sparkles className="mt-0.5 size-4 shrink-0 text-violet-300" />
                <p>
                  Cada carta aparece <b>una sola vez</b> aunque se repita varias veces en el mazo (p. ej. si subes la
                  imagen del <b>6</b> en Flip 7, las seis copias del 6 usarán automáticamente tu imagen durante la
                  partida). Toca cualquier carta o arrástrale una imagen encima.
                </p>
              </div>

              {cardGroups.length > 1 && (
                <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCardGroup('ALL')}
                    className={cn(
                      'shrink-0 rounded-xl border px-2.5 py-1 text-xs font-bold transition-colors',
                      selectedCardGroup === 'ALL'
                        ? 'border-violet-500 bg-violet-600 text-white'
                        : 'border-line bg-surface-2 text-zinc-400 hover:text-zinc-200',
                    )}
                  >
                    Todas ({uniqueCards.length})
                  </button>
                  {cardGroups.map((grp) => (
                    <button
                      key={grp}
                      type="button"
                      onClick={() => setSelectedCardGroup(grp)}
                      className={cn(
                        'shrink-0 rounded-xl border px-2.5 py-1 text-xs font-bold transition-colors',
                        selectedCardGroup === grp
                          ? 'border-violet-500 bg-violet-600 text-white'
                          : 'border-line bg-surface-2 text-zinc-400 hover:text-zinc-200',
                      )}
                    >
                      {grp}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid max-h-[50dvh] grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4">
                {filteredSlots.map((slot) => {
                  const customSrc = cardImages[slot.key];
                  return (
                    <UniqueCardSlotTile
                      key={slot.key}
                      slot={slot}
                      customSrc={customSrc}
                      onOpenEdit={() => setEditingSlot(slot)}
                      onQuickDropFile={async (file) => {
                        try {
                          const dataUrl = await fitCardImageToShape(file, 'rect');
                          const updated = await saveGameCardImage(gameId!, slot.key, dataUrl);
                          setCardImages(updated);
                          toast.success(`Imagen asignada a «${slot.label}»`);
                        } catch (err) {
                          toast.error((err as Error).message);
                        }
                      }}
                      onClear={async () => {
                        const ok = await confirm({
                          title: `¿Eliminar la imagen de «${slot.label}»?`,
                          description: 'Esta carta volverá a usar su diseño ilustrado por defecto (puedes revertirlo en Ajustes › Deshacer cambios).',
                          confirmLabel: 'Eliminar imagen',
                          danger: true,
                        });
                        if (!ok) return;
                        const updated = await saveGameCardImage(gameId!, slot.key, null);
                        setCardImages(updated);
                        toast(`Imagen restaurada en «${slot.label}»`);
                      }}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {editingSlot && (
        <SingleCardImageModal
          gameId={gameId}
          slot={editingSlot}
          currentSrc={cardImages[editingSlot.key] ?? ''}
          onClose={() => setEditingSlot(null)}
          onSaved={(updatedMap) => {
            setCardImages(updatedMap);
            setEditingSlot(null);
          }}
        />
      )}
    </>
  );
}

function UniqueCardSlotTile({
  slot,
  customSrc,
  onOpenEdit,
  onQuickDropFile,
  onClear,
}: {
  slot: ArcadeUniqueCardSlot;
  customSrc?: string;
  onOpenEdit: () => void;
  onQuickDropFile: (file: File) => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f && f.type.startsWith('image/')) void onQuickDropFile(f);
      }}
      className={cn(
        'relative flex flex-col items-center rounded-2xl border p-2.5 text-center transition-all',
        dragging
          ? 'border-2 border-violet-400 bg-violet-500/20'
          : customSrc
            ? 'border-emerald-500/45 bg-emerald-500/5'
            : 'border-line bg-surface-2/40 hover:border-line-strong',
      )}
    >
      {customSrc && (
        <button
          type="button"
          title="Quitar imagen personalizada"
          onClick={(e) => {
            e.stopPropagation();
            void onClear();
          }}
          className="absolute top-1.5 right-1.5 z-10 flex size-6 items-center justify-center rounded-full bg-black/75 text-rose-300 hover:bg-black"
        >
          <X className="size-3.5" />
        </button>
      )}

      <button
        type="button"
        onClick={onOpenEdit}
        className="group flex flex-col items-center gap-1.5 focus:outline-none"
      >
        {customSrc ? (
          <div className="h-[86px] w-[62px] overflow-hidden rounded-xl border-2 border-white/80 bg-surface shadow-md">
            <ResilientGameImg src={customSrc} alt={slot.label} className="block h-full w-full object-fill" />
          </div>
        ) : (
          <div
            style={{
              background: `linear-gradient(155deg, ${slot.defaultColor}, color-mix(in srgb, ${slot.defaultColor} 58%, #090a10))`,
            }}
            className="flex h-[86px] w-[62px] flex-col items-center justify-between rounded-xl border-2 border-white/85 p-1.5 text-white shadow-md transition-transform group-hover:scale-105"
          >
            <span className="self-start font-mono text-[8px] leading-none font-black">{slot.badgeText}</span>
            <span className="font-mono text-lg leading-none font-black">{slot.badgeText}</span>
            <span className="self-end font-mono text-[8px] leading-none font-black">{slot.badgeText}</span>
          </div>
        )}
        <span className="line-clamp-1 text-[11px] font-bold text-zinc-100">{slot.label}</span>
        <span className="text-[10px] font-semibold text-violet-300 group-hover:underline">
          {customSrc ? 'Cambiar foto' : '+ Subir / URL'}
        </span>
      </button>
    </div>
  );
}

function SingleCardImageModal({
  gameId,
  slot,
  currentSrc,
  onClose,
  onSaved,
}: {
  gameId: ArcadeGameId;
  slot: ArcadeUniqueCardSlot;
  currentSrc: string;
  onClose: () => void;
  onSaved: (map: Record<string, string>) => void;
}) {
  const [img, setImg] = useState(currentSrc);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function processFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Selecciona una imagen (.jpg, .png, .webp)');
    setBusy(true);
    try {
      const dataUrl = await fitCardImageToShape(file, 'rect');
      setImg(dataUrl);
      toast.success('Imagen ajustada al formato de carta sin recortes');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Imagen para «${slot.label}»`}
      description="Arrastra una imagen, súbela desde tu dispositivo o pega su enlace URL. El juego la usará automáticamente en todas las copias de esta carta."
      className="max-w-md"
    >
      <div className="space-y-3.5 pt-2">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void processFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            'flex items-center gap-4 rounded-2xl border-2 border-dashed p-3.5 transition-colors',
            dragging ? 'border-violet-400 bg-violet-500/15' : 'border-line bg-surface-2/40',
          )}
        >
          {img.trim() ? (
            <div className="h-32 w-24 shrink-0 overflow-hidden rounded-2xl border-2 border-white/85 bg-surface shadow-lg">
              <ResilientGameImg src={img.trim()} alt={slot.label} className="block h-full w-full object-fill" />
            </div>
          ) : (
            <div
              style={{
                background: `linear-gradient(155deg, ${slot.defaultColor}, color-mix(in srgb, ${slot.defaultColor} 58%, #090a10))`,
              }}
              className="flex h-32 w-24 shrink-0 flex-col items-center justify-between rounded-2xl border-2 border-white/85 p-2 text-white shadow-lg"
            >
              <span className="self-start font-mono text-xs font-black">{slot.badgeText}</span>
              <span className="font-mono text-2xl font-black">{slot.badgeText}</span>
              <span className="self-end font-mono text-xs font-black">{slot.badgeText}</span>
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-bold text-zinc-100">{slot.label}</p>
            <p className="text-[11px] text-zinc-400">Pincha y arrastra la imagen de la carta aquí o súbela.</p>
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
                <ImagePlus className="size-3.5" /> Subir foto
              </Button>
              {img && (
                <Button type="button" size="sm" variant="outline" onClick={() => setImg('')}>
                  <X className="size-3.5" /> Naipe por defecto
                </Button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void processFile(e.target.files?.[0])}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Upload className="size-4 shrink-0 text-zinc-500" />
          <input
            className="field h-9 flex-1 text-xs"
            placeholder="O pega URL directa de la imagen (https://...)"
            value={img.startsWith('data:') ? '' : img}
            onChange={(e) => setImg(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={async () => {
              const updated = await saveGameCardImage(gameId, slot.key, img.trim() || null);
              toast.success(img.trim() ? `Carta «${slot.label}» actualizada` : `Carta «${slot.label}» restaurada`);
              onSaved(updated);
            }}
          >
            Guardar carta
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function QuickRulesButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Consultar reglas de cómo se juega"
      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-surface-2 px-2.5 text-xs font-bold text-zinc-200 hover:bg-surface-3"
    >
      <BookOpen className="size-3.5 text-violet-400" /> <span className="hidden sm:inline">Reglas</span>
    </button>
  );
}
