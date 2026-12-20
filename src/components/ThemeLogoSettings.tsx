import { Check, Link2, Palette, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { APP_LOGOS, APP_THEMES, saveAppearance, useAppearance } from '../lib/themes';
import { cn } from '../lib/utils';
import { BrandLogo } from './BrandLogo';

export function ThemeLogoSettings() {
  const appearance = useAppearance();

  return (
    <div className="space-y-5">
      <div className="flex gap-3 rounded-[18px] border border-violet-500/35 bg-violet-500/10 p-4 text-sm text-violet-100">
        <Palette className="mt-0.5 size-4 shrink-0" />
        <p>
          Elige entre <b>10 nuevos iconos</b> y <b>11 temas visuales</b> (los 10 nuevos acordes a cada icono + el
          original). El cambio se aplica al instante a toda la app, pestaña del navegador e icono de instalación PWA.
        </p>
      </div>

      {/* Interruptor para vincular Tema automáticamente al Logo elegido */}
      <label className="card flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm">
        <span className="flex items-center gap-2 font-medium text-zinc-200">
          <Link2 className="size-4 text-violet-400" />
          Aplicar automáticamente el tema a juego al cambiar de logo
        </span>
        <input
          type="checkbox"
          checked={appearance.syncThemeWithLogo}
          onChange={(e) => saveAppearance({ syncThemeWithLogo: e.target.checked })}
          className="size-4 accent-violet-500"
        />
      </label>

      {/* Selector de 10 Logos (+ original) */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <p className="font-bold">1. Icono / Logo de la aplicación</p>
          <span className="text-xs text-zinc-400">Se aplica en la app y en la PWA</span>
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
                      ? `Logo «${logo.name}» y tema «${th.name}» aplicados`
                      : `Logo «${logo.name}» aplicado`,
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

      {/* Selector de 11 Temas (10 nuevos + el actual) */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <p className="font-bold">2. Tema visual de la interfaz (10 temas + original)</p>
          <Sparkles className="size-4 text-violet-400" />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {APP_THEMES.map((th) => {
            const active = appearance.themeId === th.id;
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
                style={{ background: th.surface }}
              >
                {/* Muestra visual de paleta + miniatura de su logo asociado */}
                <div className="relative shrink-0">
                  <BrandLogo logoId={th.pairedLogo} size="sm" />
                  <span
                    className="absolute -right-1 -bottom-1 size-3.5 rounded-full ring-2"
                    style={{ background: th.accent500, borderColor: th.page }}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-zinc-100">{th.name}</p>
                  <p className="line-clamp-1 text-[11px] text-zinc-400">{th.subtitle}</p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <span className="size-3.5 rounded-full border border-white/15" style={{ background: th.page }} />
                  <span className="size-3.5 rounded-full border border-white/15" style={{ background: th.surface3 }} />
                  <span className="size-3.5 rounded-full border border-white/15" style={{ background: th.accent500 }} />
                </div>

                {active && (
                  <span
                    className="ml-1 flex size-5 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ background: th.accent600 }}
                  >
                    <Check className="size-3 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-500">
          Nota PWA: si ya tenías la app instalada en la pantalla de inicio del móvil/PC y cambias el icono, desinstala y
          vuelve a pulsar «Instalar aplicación» para que el sistema operativo actualice el acceso directo con tu nuevo logo.
        </p>
      </div>
    </div>
  );
}
