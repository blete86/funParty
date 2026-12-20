import { Monitor, Moon, Smartphone, Tablet, Vibrate, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  applyLayoutModeOrientation,
  OLED_TIMEOUT_OPTIONS,
  saveDisplayPrefs,
  useDisplayPrefs,
  type LayoutMode,
} from '../lib/displayPrefs';
import { playVictorySound } from '../lib/sound';
import { cn } from '../lib/utils';
import { Button } from './ui/Button';

const MODES: { id: LayoutMode; label: string; desc: string; icon: typeof Smartphone }[] = [
  {
    id: 'mobile',
    label: 'Móvil (Vertical)',
    desc: 'Diseño compacto a una mano con barra inferior.',
    icon: Smartphone,
  },
  {
    id: 'tablet',
    label: 'Tablet (Horizontal)',
    desc: 'Fuerza vista apaisada a 2 columnas con menú lateral izquierdo.',
    icon: Tablet,
  },
  {
    id: 'tv',
    label: 'TV / Salón (Horizontal XL)',
    desc: 'Formato panorámico ampliado a pantalla completa para ver desde el sofá.',
    icon: Monitor,
  },
];

export function DisplaySettings() {
  const prefs = useDisplayPrefs();

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <p className="font-bold">Formato de pantalla (Móvil · Tablet · TV)</p>
        <p className="text-xs text-zinc-400">
          Elige cómo se adapta la PWA. También puedes alternarlo en cualquier momento desde el icono superior derecho de
          Inicio o de la Partida.
        </p>

        <div className="grid gap-2 sm:grid-cols-3">
          {MODES.map(({ id, label, desc, icon: Icon }) => {
            const active = prefs.layoutMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  void applyLayoutModeOrientation(id);
                  toast.success(`Formato cambiado a ${label}`);
                }}
                className={cn(
                  'flex flex-col items-start gap-1.5 rounded-2xl border p-3.5 text-left transition-all',
                  active
                    ? 'border-cyan-500 bg-cyan-500/15 text-white'
                    : 'border-line bg-surface-2/50 text-zinc-300 hover:bg-surface-2',
                )}
              >
                <Icon className={cn('size-5', active ? 'text-cyan-300' : 'text-zinc-400')} />
                <p className="text-sm font-bold">{label}</p>
                <p className="text-[11px] leading-snug text-zinc-400">{desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card space-y-3 p-4">
        <div className="flex items-center gap-2">
          <Moon className="size-4 text-amber-300" />
          <p className="font-bold">Pantalla sin bloqueo + Ahorro negro en partida</p>
        </div>
        <p className="text-xs text-zinc-400">
          Evita que el móvil o tablet se bloquee con PIN/huella mientras jugáis, y cubre la pantalla de{' '}
          <b>negro puro</b> pasados los segundos que elijas sin tocarla. Basta un toque en la pantalla para volver a ver
          la partida al instante.
        </p>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5 text-sm">
          <span>Mantener pantalla activa por defecto al entrar en partida</span>
          <input
            type="checkbox"
            checked={prefs.wakeLockDefault}
            onChange={(e) => saveDisplayPrefs({ wakeLockDefault: e.target.checked })}
            className="size-4 accent-violet-500"
          />
        </label>

        <div>
          <label htmlFor="oled-timeout" className="label">
            Poner pantalla en negro tras inactividad
          </label>
          <select
            id="oled-timeout"
            className="field text-sm"
            value={prefs.oledDimSeconds}
            onChange={(e) => {
              saveDisplayPrefs({ oledDimSeconds: Number(e.target.value) });
              toast.success('Tiempo de pantalla negra actualizado');
            }}
          >
            {OLED_TIMEOUT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold">Sonidos cortos y vibración táctil</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              saveDisplayPrefs({ soundEffectsEnabled: true });
              playVictorySound();
            }}
          >
            <Volume2 className="size-3.5" /> Probar fanfarria
          </Button>
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5 text-sm">
          <span className="flex items-center gap-2">
            <Volume2 className="size-4 text-violet-300" /> Sonido al terminar partida y en sorteo inicial
          </span>
          <input
            type="checkbox"
            checked={prefs.soundEffectsEnabled}
            onChange={(e) => saveDisplayPrefs({ soundEffectsEnabled: e.target.checked })}
            className="size-4 accent-violet-500"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5 text-sm">
          <span className="flex items-center gap-2">
            <Vibrate className="size-4 text-violet-300" /> Vibración suave al pulsar el marcador (móvil)
          </span>
          <input
            type="checkbox"
            checked={prefs.hapticsEnabled}
            onChange={(e) => saveDisplayPrefs({ hapticsEnabled: e.target.checked })}
            className="size-4 accent-violet-500"
          />
        </label>
      </div>
    </div>
  );
}
