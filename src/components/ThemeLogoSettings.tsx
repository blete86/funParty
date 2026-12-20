import { Check, Layers, Link2, Moon, Palette, RotateCcw, Sliders, Sparkles, Sun } from 'lucide-react';
import { toast } from 'sonner';
import {
  APP_LOGOS,
  APP_THEMES,
  buildCustomThemePalettes,
  DEFAULT_CUSTOM_COLORS,
  saveAppearance,
  useAppearance,
  type CustomNovaColors,
} from '../lib/themes';
import { cn } from '../lib/utils';
import { BrandLogo } from './BrandLogo';
import { ElasticSwitch, Segmented } from './ui/Segmented';

export function ThemeLogoSettings() {
  const appearance = useAppearance();
  const isLight = appearance.colorScheme === 'light';
  const cc = appearance.customColors;

  function updateCustomColor(key: keyof CustomNovaColors, val: string) {
    saveAppearance({
      themeId: 'nova-custom',
      customColors: { ...cc, [key]: val },
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex gap-3 rounded-[22px] border border-violet-500/35 bg-violet-500/10 p-4 text-sm text-zinc-100">
        <Palette className="mt-0.5 size-4 shrink-0 text-violet-400" />
        <p>
          Elige entre <b>Prisma · Aurora Studio</b> (arquitectura creada desde cero con degradados, pestañas
          deslizantes, botón magnético e isla de cristal), <b>Nova · Mesa Pro</b> (incluyendo el nuevo tema{' '}
          <b>Nova Personalizable</b> a tu medida) o el diseño <b>Clásico</b>, todos en <b>Modo Oscuro y Claro</b>.
        </p>
      </div>

      {/* 1. Arquitectura visual + Modo Oscuro / Claro + Interruptor Elástico */}
      <div className="card space-y-4 p-4">
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Layers className="size-4 text-violet-400" /> Arquitectura de diseño
          </p>
          <Segmented
            value={appearance.designSystem}
            onChange={(v) => {
              saveAppearance({ designSystem: v });
              toast.success(
                v === 'prisma'
                  ? 'Diseño Prisma · Aurora Studio activado'
                  : v === 'nova'
                    ? 'Diseño Nova · Mesa Pro activado'
                    : 'Diseño Clásico activado',
              );
            }}
            options={[
              { value: 'prisma', label: '✦ Prisma Aurora' },
              { value: 'nova', label: '★ Nova Pro' },
              { value: 'classic', label: 'Clásico' },
            ]}
          />
        </div>

        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-bold text-zinc-100">
            {isLight ? <Sun className="size-4 text-amber-500" /> : <Moon className="size-4 text-violet-400" />}
            Luminosidad (Oscuro / Claro)
          </p>
          <Segmented
            value={appearance.colorScheme}
            onChange={(v) => {
              saveAppearance({ colorScheme: v });
              toast.success(v === 'light' ? 'Modo Claro activado' : 'Modo Oscuro activado');
            }}
            options={[
              { value: 'dark', label: '🌙 Modo Oscuro' },
              { value: 'light', label: '☀️ Modo Claro' },
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2/50 px-3.5 py-2.5 text-xs sm:text-sm">
          <span className="flex items-center gap-2 font-medium text-zinc-200">
            <Link2 className="size-4 text-violet-400" />
            Vincular paleta de tema automáticamente al elegir un icono
          </span>
          <ElasticSwitch
            checked={appearance.syncThemeWithLogo}
            onChange={(checked) => saveAppearance({ syncThemeWithLogo: checked })}
            label="Vincular paleta al icono"
          />
        </div>
      </div>

      {/* 2. Panel Editor de Colores de Nova Personalizable */}
      <div className="card space-y-3.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="size-4 text-violet-400" />
            <div>
              <p className="font-bold text-zinc-100">Tema Nova · Personalizable</p>
              <p className="text-xs text-zinc-400">
                Crea tu propia combinación de colores y combínala con cualquiera de los iconos de abajo.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {appearance.themeId !== 'nova-custom' ? (
              <button
                type="button"
                onClick={() => {
                  saveAppearance({ themeId: 'nova-custom' });
                  toast.success('Tema Nova Personalizable activado');
                }}
                className="rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-500"
              >
                Activar mi tema
              </button>
            ) : (
              <span className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-400">
                ✓ Activo
              </span>
            )}
            <button
              type="button"
              title="Restablecer colores personalizados"
              onClick={() => {
                saveAppearance({ themeId: 'nova-custom', customColors: { ...DEFAULT_CUSTOM_COLORS } });
                toast('Colores personalizados restablecidos');
              }}
              className="flex size-8 items-center justify-center rounded-xl border border-line bg-surface-2 text-zinc-300 hover:bg-surface-3"
            >
              <RotateCcw className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {(
            [
              ['primaryHex', 'Acento principal'],
              ['secondaryHex', 'Destello secundario'],
              ['darkBgHex', 'Fondo (Oscuro)'],
              ['darkSurfaceHex', 'Tarjetas (Oscuro)'],
              ['lightBgHex', 'Fondo (Claro)'],
              ['lightSurfaceHex', 'Tarjetas (Claro)'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-surface-2/60 px-2.5 py-2 hover:border-line-strong"
            >
              <input
                type="color"
                value={cc[key]}
                onChange={(e) => updateCustomColor(key, e.target.value)}
                className="size-7 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0"
              />
              <div className="min-w-0">
                <p className="truncate text-[11px] font-bold text-zinc-200">{label}</p>
                <p className="font-mono text-[10px] text-zinc-400 uppercase">{cc[key]}</p>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* 3. Selector de los 10 Logos con contornos redondeados y sombras (+ original) */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <p className="font-bold text-zinc-100">Icono / Logo de la app y PWA (bordes redondeados + sombra)</p>
          <span className="text-xs text-zinc-400">11 iconos</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {APP_LOGOS.map((logo) => {
            const active = appearance.logoId === logo.id;
            return (
              <button
                key={logo.id}
                type="button"
                onClick={() => {
                  const next = saveAppearance({ logoId: logo.id });
                  const th = APP_THEMES.find((t) => t.id === next.themeId);
                  toast.success(
                    appearance.syncThemeWithLogo && appearance.themeId !== 'nova-custom' && th
                      ? `Icono «${logo.name}» y tema «${th.name}» aplicados`
                      : `Icono «${logo.name}» aplicado`,
                  );
                }}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all active:scale-[0.98]',
                  active
                    ? 'border-2 border-violet-500 bg-violet-500/15 shadow-md'
                    : 'border-line bg-surface-2/50 hover:border-line-strong hover:bg-surface-2',
                )}
              >
                <BrandLogo logoId={logo.id} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-extrabold text-zinc-100">{logo.name}</p>
                  <p className="truncate text-[10px] text-zinc-400">{logo.tag}</p>
                </div>
                {active && (
                  <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-violet-600 text-white">
                    <Check className="size-2.5 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Selector de todas las Paletas de Tema (Prisma Aurora + Nova Pro + Nova Personalizable + 10 temas + Original) */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <p className="font-bold text-zinc-100">Catálogo completo de Temas</p>
          <Sparkles className="size-4 text-violet-400" />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {APP_THEMES.map((th) => {
            const active = appearance.themeId === th.id;
            const customBuilt = th.isCustom ? buildCustomThemePalettes(cc) : null;
            const pal = customBuilt ? (isLight ? customBuilt.light : customBuilt.dark) : isLight ? th.light : th.dark;
            const previewLogo = th.isCustom ? appearance.logoId : th.pairedLogo;

            return (
              <button
                key={th.id}
                type="button"
                onClick={() => {
                  saveAppearance({ themeId: th.id });
                  toast.success(`Tema «${th.name}» activado`);
                }}
                className={cn(
                  'relative flex items-center gap-3 rounded-2xl border p-3 text-left transition-all active:scale-[0.99]',
                  active ? 'border-2 border-violet-500 shadow-lg' : 'border-line hover:border-line-strong',
                )}
                style={{ background: pal.surface }}
              >
                <div className="relative shrink-0">
                  <BrandLogo logoId={previewLogo} size="sm" />
                  <span
                    className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-2"
                    style={{ background: pal.accent500, borderColor: pal.page }}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold" style={{ color: pal.textMain }}>
                    {th.name}
                  </p>
                  <p className="line-clamp-1 text-[11px]" style={{ color: pal.textMuted }}>
                    {th.subtitle}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <span className="size-3.5 rounded-full border border-black/20" style={{ background: pal.page }} />
                  <span className="size-3.5 rounded-full border border-black/20" style={{ background: pal.secondary500 }} />
                  <span className="size-3.5 rounded-full border border-black/20" style={{ background: pal.accent500 }} />
                </div>

                {active && (
                  <span
                    className="ml-1 flex size-5 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ background: pal.accent600 }}
                  >
                    <Check className="size-3 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
