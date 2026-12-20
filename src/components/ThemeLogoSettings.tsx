import { Check, Layers, Link2, Moon, Palette, Sparkles, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { APP_LOGOS, APP_THEMES, saveAppearance, useAppearance } from '../lib/themes';
import { cn } from '../lib/utils';
import { BrandLogo } from './BrandLogo';
import { Segmented } from './ui/Segmented';

export function ThemeLogoSettings() {
  const appearance = useAppearance();
  const isLight = appearance.colorScheme === 'light';

  return (
    <div className="space-y-5">
      <div className="flex gap-3 rounded-[20px] border border-violet-500/35 bg-violet-500/10 p-4 text-sm text-zinc-100">
        <Palette className="mt-0.5 size-4 shrink-0 text-violet-400" />
        <p>
          El nuevo rediseño <b>Nova · Mesa Pro</b> viene activo por defecto con soporte completo para{' '}
          <b>Modo Oscuro y Modo Claro</b>, pantalla táctil y mando a distancia en TV. Puedes combinar libremente
          cualquiera de tus <b>10 iconos</b> con cualquiera de las paletas de color.
        </p>
      </div>

      {/* 1. Estilo de Interfaz (Nova Rediseño vs Clásico) + Modo Oscuro / Claro */}
      <div className="card space-y-4 p-4">
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Layers className="size-4 text-violet-400" /> Diseño de la aplicación
          </p>
          <Segmented
            value={appearance.designSystem}
            onChange={(v) => {
              saveAppearance({ designSystem: v });
              toast.success(v === 'nova' ? 'Rediseño Nova · Mesa Pro activado' : 'Estilo Clásico activado');
            }}
            options={[
              { value: 'nova', label: '★ Nova · Mesa Pro (Moderno)' },
              { value: 'classic', label: 'Clásico Original' },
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

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5 text-xs sm:text-sm">
          <span className="flex items-center gap-2 font-medium text-zinc-200">
            <Link2 className="size-4 text-violet-400" />
            Cambiar automáticamente la paleta de color al elegir un icono
          </span>
          <input
            type="checkbox"
            checked={appearance.syncThemeWithLogo}
            onChange={(e) => saveAppearance({ syncThemeWithLogo: e.target.checked })}
            className="size-4 accent-violet-500"
          />
        </label>
      </div>

      {/* 2. Selector de los 10 Logos reales (+ original) */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <p className="font-bold text-zinc-100">Icono / Logo de la app (tus 6 diseños + 4 nuevos)</p>
          <span className="text-xs text-zinc-400">App + Instalación PWA</span>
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
                    appearance.syncThemeWithLogo && th
                      ? `Icono «${logo.name}» y paleta «${th.name}» aplicados`
                      : `Icono «${logo.name}» aplicado`,
                  );
                }}
                className={cn(
                  'relative flex items-center gap-3 rounded-2xl border p-2.5 text-left transition-all active:scale-[0.98]',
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

      {/* 3. Selector de Temas / Paletas (Nova Pro + 10 temas de los iconos + Original) */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <p className="font-bold text-zinc-100">Paletas de Tema (Nova Pro + 10 temas acordes + Original)</p>
          <Sparkles className="size-4 text-violet-400" />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {APP_THEMES.map((th) => {
            const active = appearance.themeId === th.id;
            const pal = isLight ? th.light : th.dark;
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
                  <BrandLogo logoId={th.pairedLogo} size="sm" />
                  <span
                    className="absolute -right-1 -bottom-1 size-3.5 rounded-full ring-2"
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
                  <span className="size-3.5 rounded-full border border-black/20" style={{ background: pal.surface3 }} />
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
        <p className="text-[11px] text-zinc-500">
          Consejo PWA: para que el acceso directo del escritorio/móvil cambie al nuevo icono elegido, desinstala el
          acceso directo anterior y vuelve a pulsar «Instalar aplicación».
        </p>
      </div>
    </div>
  );
}
