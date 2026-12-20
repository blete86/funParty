import { useEffect, useState } from 'react';

export type LogoId =
  | 'logo-0'
  | 'logo-1'
  | 'logo-2'
  | 'logo-3'
  | 'logo-4'
  | 'logo-5'
  | 'logo-6'
  | 'logo-7'
  | 'logo-8'
  | 'logo-9'
  | 'logo-10';

export type ThemeId =
  | 'nova-pro'
  | 'classic-neon'
  | 'royal-indigo'
  | 'plum-silver'
  | 'navy-ice'
  | 'obsidian-gold'
  | 'ivory-teal'
  | 'crimson-crest'
  | 'emerald-crown'
  | 'amethyst-meeple'
  | 'cyber-d20'
  | 'blazing-dice';

export type DesignSystemMode = 'nova' | 'classic';
export type ColorSchemeMode = 'dark' | 'light';

export interface ThemePalette {
  page: string;
  navBg: string;
  surface: string;
  surface2: string;
  surface3: string;
  line: string;
  lineStrong: string;
  textMain: string;
  textSecondary: string;
  textMuted: string;
  textSubtle: string;
  accent200: string;
  accent300: string;
  accent400: string;
  accent500: string;
  accent600: string;
  accent950: string;
  glow1: string;
  glow2: string;
}

export interface AppThemeSpec {
  id: ThemeId;
  pairedLogo: LogoId;
  name: string;
  subtitle: string;
  isFlagshipNova?: boolean;
  dark: ThemePalette;
  light: ThemePalette;
}

export interface AppLogoSpec {
  id: LogoId;
  pairedTheme: ThemeId;
  name: string;
  tag: string;
}

function makeLightFromAccent(
  accent600: string,
  accent500: string,
  accent400: string,
  tintPage = '#f4f6fb',
  tintSurface = '#ffffff',
  tintSurface2 = '#eef1f8',
  tintSurface3 = '#e3e8f3',
  line = '#d5dceb',
  lineStrong = '#b6c2da',
  glow1 = 'rgba(99, 102, 241, 0.12)',
  glow2 = 'rgba(6, 182, 212, 0.08)',
): ThemePalette {
  return {
    page: tintPage,
    navBg: tintSurface,
    surface: tintSurface,
    surface2: tintSurface2,
    surface3: tintSurface3,
    line,
    lineStrong,
    textMain: '#0f172a',
    textSecondary: '#1e293b',
    textMuted: '#475569',
    textSubtle: '#64748b',
    accent200: accent600,
    accent300: accent600,
    accent400: accent500,
    accent500,
    accent600,
    accent950: tintSurface2,
    glow1,
    glow2,
  };
}

function makeDarkPalette(p: Omit<ThemePalette, 'textMain' | 'textSecondary' | 'textMuted' | 'textSubtle' | 'accent200'>): ThemePalette {
  return {
    ...p,
    textMain: '#f8fafc',
    textSecondary: '#e2e8f0',
    textMuted: '#94a3b8',
    textSubtle: '#64748b',
    accent200: p.accent300,
  };
}

export const APP_LOGOS: readonly AppLogoSpec[] = [
  { id: 'logo-1', pairedTheme: 'royal-indigo', name: 'Logo 1 · Púrpura Eléctrico', tag: 'Tu Pack #1' },
  { id: 'logo-2', pairedTheme: 'plum-silver', name: 'Logo 2 · Ciruela & Plata', tag: 'Tu Pack #2' },
  { id: 'logo-3', pairedTheme: 'navy-ice', name: 'Logo 3 · Marino & Hielo', tag: 'Tu Pack #3' },
  { id: 'logo-4', pairedTheme: 'obsidian-gold', name: 'Logo 4 · Obsidiana & Oro', tag: 'Tu Pack #4' },
  { id: 'logo-5', pairedTheme: 'ivory-teal', name: 'Logo 5 · Escudo Aguamarina', tag: 'Tu Pack #5' },
  { id: 'logo-6', pairedTheme: 'crimson-crest', name: 'Logo 6 · Blasón Real', tag: 'Tu Pack #6' },
  { id: 'logo-7', pairedTheme: 'emerald-crown', name: 'Logo 7 · Corona Esmeralda', tag: 'Club IA #7' },
  { id: 'logo-8', pairedTheme: 'amethyst-meeple', name: 'Logo 8 · Meeple Campeón', tag: 'Club IA #8' },
  { id: 'logo-9', pairedTheme: 'nova-pro', name: 'Logo 9 · Cyber D20 & Cartas', tag: 'Predeterminado' },
  { id: 'logo-10', pairedTheme: 'blazing-dice', name: 'Logo 10 · Dados en Llamas', tag: 'Club IA #10' },
  { id: 'logo-0', pairedTheme: 'classic-neon', name: 'Icono Clásico Original', tag: 'Heredado' },
] as const;

export const APP_THEMES: readonly AppThemeSpec[] = [
  {
    id: 'nova-pro',
    pairedLogo: 'logo-9',
    name: '★ Nova · Mesa Pro (Rediseño)',
    subtitle: 'Nuevo diseño táctil y TV con soporte Oscuro / Claro de alto contraste',
    isFlagshipNova: true,
    dark: makeDarkPalette({
      page: '#070b14',
      navBg: '#0b1120',
      surface: '#101829',
      surface2: '#162138',
      surface3: '#1e2c4a',
      line: '#213252',
      lineStrong: '#344f80',
      accent300: '#67e8f9',
      accent400: '#38bdf8',
      accent500: '#6366f1',
      accent600: '#4f46e5',
      accent950: '#1e1b4b',
      glow1: 'rgba(34, 211, 238, 0.17)',
      glow2: 'rgba(139, 92, 246, 0.15)',
    }),
    light: makeLightFromAccent(
      '#4338ca',
      '#4f46e5',
      '#6366f1',
      '#f1f5fb',
      '#ffffff',
      '#e8eef9',
      '#dbe5f5',
      '#cbd7ec',
      '#a4b8db',
      'rgba(79, 70, 229, 0.11)',
      'rgba(6, 182, 212, 0.10)',
    ),
  },
  {
    id: 'royal-indigo',
    pairedLogo: 'logo-1',
    name: '1 · Púrpura Eléctrico',
    subtitle: 'Acorde al Logo 1 (#1e0033 · Azul real y magenta)',
    dark: makeDarkPalette({
      page: '#110221',
      navBg: '#17042b',
      surface: '#1f0738',
      surface2: '#2a0c4a',
      surface3: '#37125e',
      line: '#3e166b',
      lineStrong: '#5b2299',
      accent300: '#93c5fd',
      accent400: '#60a5fa',
      accent500: '#4574e5',
      accent600: '#8e2eb1',
      accent950: '#2e054e',
      glow1: 'rgba(69, 116, 229, 0.20)',
      glow2: 'rgba(182, 43, 196, 0.15)',
    }),
    light: makeLightFromAccent('#6d28d9', '#7c3aed', '#8b5cf6', '#f6f3fc', '#ffffff', '#ede7fa', '#dfd5f6', '#d0c2f0', '#b29ce4'),
  },
  {
    id: 'plum-silver',
    pairedLogo: 'logo-2',
    name: '2 · Ciruela & Plata',
    subtitle: 'Acorde al Logo 2 (#30202e · Ciruela oscuro y acero claro)',
    dark: makeDarkPalette({
      page: '#171017',
      navBg: '#20161f',
      surface: '#291c28',
      surface2: '#352534',
      surface3: '#422e41',
      line: '#4a3448',
      lineStrong: '#6b4c69',
      accent300: '#e2e8f0',
      accent400: '#93c5fd',
      accent500: '#7aa0cd',
      accent600: '#5b82b0',
      accent950: '#30202e',
      glow1: 'rgba(122, 160, 205, 0.18)',
      glow2: 'rgba(216, 180, 254, 0.10)',
    }),
    light: makeLightFromAccent('#5b4258', '#73536f', '#8f698a', '#f8f5f8', '#ffffff', '#f0eaf0', '#e5dbe5', '#d6c8d6', '#bba6bb'),
  },
  {
    id: 'navy-ice',
    pairedLogo: 'logo-3',
    name: '3 · Marino & Hielo',
    subtitle: 'Acorde al Logo 3 (#172647 · Azul marino profundo y cian hielo)',
    dark: makeDarkPalette({
      page: '#0c1528',
      navBg: '#101c36',
      surface: '#162647',
      surface2: '#1e325c',
      surface3: '#273f73',
      line: '#2b467d',
      lineStrong: '#4065ad',
      accent300: '#bae6fd',
      accent400: '#7ab3c3',
      accent500: '#47aac1',
      accent600: '#0284c7',
      accent950: '#0f2645',
      glow1: 'rgba(71, 170, 193, 0.20)',
      glow2: 'rgba(141, 183, 196, 0.11)',
    }),
    light: makeLightFromAccent('#0369a1', '#0284c7', '#38bdf8', '#f1f7fb', '#ffffff', '#e4eff7', '#d4e5f2', '#bfd7ea', '#99bedb'),
  },
  {
    id: 'obsidian-gold',
    pairedLogo: 'logo-4',
    name: '4 · Obsidiana & Oro',
    subtitle: 'Acorde al Logo 4 (#1a1a1a · Carbón mate y champán dorado)',
    dark: makeDarkPalette({
      page: '#111111',
      navBg: '#171717',
      surface: '#1e1e1c',
      surface2: '#282723',
      surface3: '#33312b',
      line: '#3b3930',
      lineStrong: '#595545',
      accent300: '#f5eba9',
      accent400: '#f0e291',
      accent500: '#d4af37',
      accent600: '#b59021',
      accent950: '#362f18',
      glow1: 'rgba(240, 226, 145, 0.17)',
      glow2: 'rgba(212, 175, 55, 0.10)',
    }),
    light: makeLightFromAccent('#926c00', '#b48608', '#d4af37', '#faf8f2', '#ffffff', '#f3efe2', '#e8e1cc', '#dad0b4', '#bfb18a'),
  },
  {
    id: 'ivory-teal',
    pairedLogo: 'logo-5',
    name: '5 · Escudo Aguamarina',
    subtitle: 'Acorde al Logo 5 (Verde mar, petróleo y crema cálido)',
    dark: makeDarkPalette({
      page: '#09181d',
      navBg: '#0d2128',
      surface: '#122b34',
      surface2: '#183742',
      surface3: '#204552',
      line: '#244e5c',
      lineStrong: '#356f82',
      accent300: '#99f6e4',
      accent400: '#78b6b4',
      accent500: '#469a9a',
      accent600: '#0d9488',
      accent950: '#083344',
      glow1: 'rgba(70, 154, 154, 0.20)',
      glow2: 'rgba(232, 200, 149, 0.11)',
    }),
    light: makeLightFromAccent('#0f766e', '#0d9488', '#14b8a6', '#f2f9f8', '#ffffff', '#e5f3f1', '#d3eae7', '#bce0db', '#94cbc3'),
  },
  {
    id: 'crimson-crest',
    pairedLogo: 'logo-6',
    name: '6 · Blasón Real',
    subtitle: 'Acorde al Logo 6 (Carmesí heráldico y azul petróleo)',
    dark: makeDarkPalette({
      page: '#0c161c',
      navBg: '#101e26',
      surface: '#152732',
      surface2: '#1c3340',
      surface3: '#244050',
      line: '#2a4a5c',
      lineStrong: '#3e6a82',
      accent300: '#fda4af',
      accent400: '#f87171',
      accent500: '#d42431',
      accent600: '#b91c1c',
      accent950: '#450a0a',
      glow1: 'rgba(212, 36, 49, 0.19)',
      glow2: 'rgba(52, 166, 172, 0.14)',
    }),
    light: makeLightFromAccent('#be123c', '#d42431', '#f43f5e', '#f8f5f6', '#ffffff', '#f1e9ec', '#e7dae0', '#d8c5cd', '#bfa3af'),
  },
  {
    id: 'emerald-crown',
    pairedLogo: 'logo-7',
    name: '7 · Corona Esmeralda',
    subtitle: 'Acorde al Logo 7 (#0b241c · Tapete esmeralda y corona de oro)',
    dark: makeDarkPalette({
      page: '#061611',
      navBg: '#091f18',
      surface: '#0d2920',
      surface2: '#13362b',
      surface3: '#194537',
      line: '#1e5040',
      lineStrong: '#2d735c',
      accent300: '#6ee7b7',
      accent400: '#34d399',
      accent500: '#10b981',
      accent600: '#059669',
      accent950: '#022c22',
      glow1: 'rgba(16, 185, 129, 0.20)',
      glow2: 'rgba(251, 191, 36, 0.12)',
    }),
    light: makeLightFromAccent('#047857', '#059669', '#10b981', '#f1f9f5', '#ffffff', '#e3f3ec', '#d1ebe0', '#b8dfd0', '#8ec9b2'),
  },
  {
    id: 'amethyst-meeple',
    pairedLogo: 'logo-8',
    name: '8 · Meeple Campeón',
    subtitle: 'Acorde al Logo 8 (#1a1033 · Amatista real, fucsia y oro)',
    dark: makeDarkPalette({
      page: '#120a24',
      navBg: '#180e2f',
      surface: '#20133d',
      surface2: '#2a1a4f',
      surface3: '#362263',
      line: '#3e2770',
      lineStrong: '#5b3a9e',
      accent300: '#f0abfc',
      accent400: '#e879f9',
      accent500: '#c084fc',
      accent600: '#a855f7',
      accent950: '#3b0764',
      glow1: 'rgba(192, 132, 252, 0.20)',
      glow2: 'rgba(244, 114, 182, 0.13)',
    }),
    light: makeLightFromAccent('#7e22ce', '#9333ea', '#a855f7', '#f8f3fc', '#ffffff', '#f0e6fa', '#e4d4f5', '#d3bced', '#b996e0'),
  },
  {
    id: 'cyber-d20',
    pairedLogo: 'logo-9',
    name: '9 · Cyber D20 & Cartas',
    subtitle: 'Acorde al Logo 9 (#0f172a · Cian eléctrico y cristal violeta)',
    dark: makeDarkPalette({
      page: '#080e1c',
      navBg: '#0c1528',
      surface: '#111d35',
      surface2: '#172746',
      surface3: '#1f335a',
      line: '#243c69',
      lineStrong: '#365896',
      accent300: '#67e8f9',
      accent400: '#22d3ee',
      accent500: '#06b6d4',
      accent600: '#0891b2',
      accent950: '#083344',
      glow1: 'rgba(34, 211, 238, 0.20)',
      glow2: 'rgba(139, 92, 246, 0.14)',
    }),
    light: makeLightFromAccent('#0e7490', '#0891b2', '#06b6d4', '#f0f9fb', '#ffffff', '#e1f2f7', '#cee9f1', '#b3dce8', '#86c6d9'),
  },
  {
    id: 'blazing-dice',
    pairedLogo: 'logo-10',
    name: '10 · Dados en Llamas',
    subtitle: 'Acorde al Logo 10 (#181111 · Fuego naranja, ámbar y carmesí)',
    dark: makeDarkPalette({
      page: '#130b09',
      navBg: '#1a0f0c',
      surface: '#241511',
      surface2: '#301c16',
      surface3: '#3d241c',
      line: '#472a20',
      lineStrong: '#6b3f30',
      accent300: '#fde047',
      accent400: '#fb923c',
      accent500: '#f97316',
      accent600: '#ea580c',
      accent950: '#431407',
      glow1: 'rgba(249, 115, 22, 0.21)',
      glow2: 'rgba(239, 68, 68, 0.13)',
    }),
    light: makeLightFromAccent('#c2410c', '#ea580c', '#f97316', '#fcf6f2', '#ffffff', '#f7ebe3', '#f0dccf', '#e5c6b3', '#d1a386'),
  },
  {
    id: 'classic-neon',
    pairedLogo: 'logo-0',
    name: 'Original · Violeta Neón',
    subtitle: 'El diseño y colores originales heredados de la v1',
    dark: makeDarkPalette({
      page: '#090a10',
      navBg: '#0c0d14',
      surface: '#13131f',
      surface2: '#191b2a',
      surface3: '#1f2233',
      line: '#1e2235',
      lineStrong: '#2e3650',
      accent300: '#c4b5fd',
      accent400: '#a78bfa',
      accent500: '#8b5cf6',
      accent600: '#7c3aed',
      accent950: '#2e1065',
      glow1: 'rgba(139, 92, 246, 0.16)',
      glow2: 'rgba(6, 182, 212, 0.09)',
    }),
    light: makeLightFromAccent('#6d28d9', '#7c3aed', '#8b5cf6'),
  },
] as const;

export interface BrandAppearanceState {
  logoId: LogoId;
  themeId: ThemeId;
  designSystem: DesignSystemMode;
  colorScheme: ColorSchemeMode;
  syncThemeWithLogo: boolean;
}

const STORAGE_KEY = 'funparty.appearance.v2';
export const APPEARANCE_EVENT = 'funparty:appearance';

/** Predeterminado: Rediseño Nova · Mesa Pro con Logo 9 sorpresa (Cyber D20 & Cartas) en modo oscuro. */
export const DEFAULT_APPEARANCE: BrandAppearanceState = {
  logoId: 'logo-9',
  themeId: 'nova-pro',
  designSystem: 'nova',
  colorScheme: 'dark',
  syncThemeWithLogo: true,
};

export function loadAppearance(): BrandAppearanceState {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const p = JSON.parse(raw) as Partial<BrandAppearanceState>;
    const validLogo = APP_LOGOS.some((l) => l.id === p.logoId) ? (p.logoId as LogoId) : DEFAULT_APPEARANCE.logoId;
    const validTheme = APP_THEMES.some((t) => t.id === p.themeId) ? (p.themeId as ThemeId) : DEFAULT_APPEARANCE.themeId;
    const designSystem: DesignSystemMode = p.designSystem === 'classic' ? 'classic' : 'nova';
    const colorScheme: ColorSchemeMode = p.colorScheme === 'light' ? 'light' : 'dark';
    return {
      logoId: validLogo,
      themeId: validTheme,
      designSystem,
      colorScheme,
      syncThemeWithLogo: p.syncThemeWithLogo !== false,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

let activeManifestBlobUrl: string | null = null;

export function applyAppearanceToDom(state: BrandAppearanceState = loadAppearance()) {
  if (typeof document === 'undefined') return;
  const theme = APP_THEMES.find((t) => t.id === state.themeId) ?? APP_THEMES[0];
  const pal = state.colorScheme === 'light' ? theme.light : theme.dark;
  const root = document.documentElement;

  root.dataset.design = state.designSystem;
  root.dataset.scheme = state.colorScheme;
  root.classList.toggle('dark', state.colorScheme === 'dark');
  root.classList.toggle('light', state.colorScheme === 'light');
  root.style.colorScheme = state.colorScheme;

  root.style.setProperty('--color-page', pal.page);
  root.style.setProperty('--color-nav', pal.navBg);
  root.style.setProperty('--color-surface', pal.surface);
  root.style.setProperty('--color-surface-2', pal.surface2);
  root.style.setProperty('--color-surface-3', pal.surface3);
  root.style.setProperty('--color-line', pal.line);
  root.style.setProperty('--color-line-strong', pal.lineStrong);

  // Remapeo dinámico de escala zinc para que Modo Claro y Modo Oscuro tengan contraste impecable en toda la app
  if (state.colorScheme === 'light') {
    root.style.setProperty('--color-zinc-50', '#0f172a');
    root.style.setProperty('--color-zinc-100', '#0f172a');
    root.style.setProperty('--color-zinc-200', '#1e293b');
    root.style.setProperty('--color-zinc-300', '#334155');
    root.style.setProperty('--color-zinc-400', '#475569');
    root.style.setProperty('--color-zinc-500', '#64748b');
    root.style.setProperty('--color-zinc-600', '#94a3b8');
  } else {
    root.style.setProperty('--color-zinc-50', '#fafafa');
    root.style.setProperty('--color-zinc-100', '#f4f4f5');
    root.style.setProperty('--color-zinc-200', '#e4e4e7');
    root.style.setProperty('--color-zinc-300', '#d4d4d8');
    root.style.setProperty('--color-zinc-400', '#a1a1aa');
    root.style.setProperty('--color-zinc-500', '#71717a');
    root.style.setProperty('--color-zinc-600', '#52525b');
  }

  root.style.setProperty('--color-violet-100', state.colorScheme === 'light' ? pal.accent600 : '#ede9fe');
  root.style.setProperty('--color-violet-200', pal.accent200);
  root.style.setProperty('--color-violet-300', pal.accent300);
  root.style.setProperty('--color-violet-400', pal.accent400);
  root.style.setProperty('--color-violet-500', pal.accent500);
  root.style.setProperty('--color-violet-600', pal.accent600);
  root.style.setProperty('--color-violet-950', pal.accent950);
  root.style.setProperty('--theme-glow-1', pal.glow1);
  root.style.setProperty('--theme-glow-2', pal.glow2);
  root.style.setProperty('--radius-card', state.designSystem === 'nova' ? '22px' : '18px');

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', pal.page);

  const baseUrl = new URL(import.meta.env.BASE_URL || './', window.location.origin).href.replace(/\/?$/, '/');
  const icon192 = `${baseUrl}logos/${state.logoId}-192.png`;
  const icon512 = `${baseUrl}logos/${state.logoId}-512.png`;

  const fav = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (fav) {
    fav.type = 'image/png';
    fav.href = icon192;
  }
  const apple = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
  if (apple) {
    apple.href = icon192;
  }

  const manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (manifestLink && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const dynamicManifest = {
      name: 'Fun Party · Puntuaciones de Juegos',
      short_name: 'Fun Party',
      description: 'Reúnete con amigos y familia, coge tus juegos favoritos y comienza la diversión...',
      lang: 'es',
      start_url: baseUrl,
      scope: baseUrl,
      display: 'standalone',
      orientation: 'any',
      background_color: pal.page,
      theme_color: pal.page,
      categories: ['games', 'utilities', 'entertainment'],
      icons: [
        { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    };
    try {
      if (activeManifestBlobUrl) URL.revokeObjectURL(activeManifestBlobUrl);
      activeManifestBlobUrl = URL.createObjectURL(
        new Blob([JSON.stringify(dynamicManifest)], { type: 'application/manifest+json' }),
      );
      manifestLink.href = activeManifestBlobUrl;
    } catch {
      // ignore
    }
  }
}

export function saveAppearance(patch: Partial<BrandAppearanceState>): BrandAppearanceState {
  const cur = loadAppearance();
  const next: BrandAppearanceState = { ...cur, ...patch };

  if (patch.logoId && next.syncThemeWithLogo && !patch.themeId) {
    const spec = APP_LOGOS.find((l) => l.id === patch.logoId);
    if (spec) next.themeId = spec.pairedTheme;
  }
  if (patch.themeId === 'nova-pro' && !patch.designSystem) {
    next.designSystem = 'nova';
  } else if (patch.themeId === 'classic-neon' && !patch.designSystem) {
    next.designSystem = 'classic';
  }

  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  applyAppearanceToDom(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(APPEARANCE_EVENT));
  }
  return next;
}

export function useAppearance(): BrandAppearanceState {
  const [st, setSt] = useState<BrandAppearanceState>(() => loadAppearance());
  useEffect(() => {
    const update = () => setSt(loadAppearance());
    window.addEventListener(APPEARANCE_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(APPEARANCE_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return st;
}
