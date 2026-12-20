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
  | 'classic-neon'
  | 'casino-royale'
  | 'emerald-club'
  | 'cyber-arcade'
  | 'fire-table'
  | 'silver-emblem'
  | 'golden-cup'
  | 'arctic-ocean'
  | 'amethyst-pop'
  | 'mystic-forest'
  | 'crimson-night';

export interface AppThemeSpec {
  id: ThemeId;
  pairedLogo: LogoId;
  name: string;
  subtitle: string;
  page: string;
  navBg: string;
  surface: string;
  surface2: string;
  surface3: string;
  line: string;
  lineStrong: string;
  accent300: string;
  accent400: string;
  accent500: string;
  accent600: string;
  accent950: string;
  glow1: string;
  glow2: string;
}

export interface AppLogoSpec {
  id: LogoId;
  pairedTheme: ThemeId;
  name: string;
  tag: string;
}

export const APP_LOGOS: readonly AppLogoSpec[] = [
  { id: 'logo-1', pairedTheme: 'casino-royale', name: 'Ficha Casino Royale', tag: 'Póker & Oro' },
  { id: 'logo-2', pairedTheme: 'emerald-club', name: 'Tapete Esmeralda', tag: 'Club Clásico' },
  { id: 'logo-3', pairedTheme: 'cyber-arcade', name: 'Dado D20 Cyber', tag: 'Neón Futurista' },
  { id: 'logo-4', pairedTheme: 'fire-table', name: 'Dados en Llamas', tag: 'Fuego & Ámbar' },
  { id: 'logo-5', pairedTheme: 'silver-emblem', name: 'Emblema Plata (Pack)', tag: 'Acero & Azul' },
  { id: 'logo-6', pairedTheme: 'golden-cup', name: 'Corona Campeón', tag: 'Oro Imperial' },
  { id: 'logo-7', pairedTheme: 'arctic-ocean', name: 'Estrella Ártica', tag: 'Cian & Hielo' },
  { id: 'logo-8', pairedTheme: 'amethyst-pop', name: 'Meeple Amatista', tag: 'Eurogame Pop' },
  { id: 'logo-9', pairedTheme: 'mystic-forest', name: 'Trébol de la Suerte', tag: 'Bosque Místico' },
  { id: 'logo-10', pairedTheme: 'crimson-night', name: 'Escudo Carmesí', tag: 'Duelo Nocturno' },
  { id: 'logo-0', pairedTheme: 'classic-neon', name: 'Cartas & Dado Original', tag: 'Actual' },
] as const;

export const APP_THEMES: readonly AppThemeSpec[] = [
  {
    id: 'classic-neon',
    pairedLogo: 'logo-0',
    name: 'Original · Violeta Neón',
    subtitle: 'El estilo oscuro original de Fun Party',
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
  },
  {
    id: 'casino-royale',
    pairedLogo: 'logo-1',
    name: '1 · Casino Royale',
    subtitle: 'Terciopelo rubí y destellos dorados de mesa VIP',
    page: '#11070b',
    navBg: '#16090e',
    surface: '#1c0e14',
    surface2: '#27131b',
    surface3: '#321923',
    line: '#381b26',
    lineStrong: '#542838',
    accent300: '#fda4af',
    accent400: '#fb7185',
    accent500: '#f43f5e',
    accent600: '#e11d48',
    accent950: '#4c0519',
    glow1: 'rgba(225, 29, 72, 0.18)',
    glow2: 'rgba(245, 158, 11, 0.11)',
  },
  {
    id: 'emerald-club',
    pairedLogo: 'logo-2',
    name: '2 · Tapete Esmeralda',
    subtitle: 'Inspirado en el fieltro verde de los clubes de cartas',
    page: '#06110d',
    navBg: '#081611',
    surface: '#0d1e17',
    surface2: '#132a21',
    surface3: '#19362b',
    line: '#1a382c',
    lineStrong: '#285443',
    accent300: '#6ee7b7',
    accent400: '#34d399',
    accent500: '#10b981',
    accent600: '#059669',
    accent950: '#022c22',
    glow1: 'rgba(16, 185, 129, 0.17)',
    glow2: 'rgba(234, 179, 8, 0.09)',
  },
  {
    id: 'cyber-arcade',
    pairedLogo: 'logo-3',
    name: '3 · Cyber Arcade',
    subtitle: 'Azul eléctrico y magenta de salón recreativo moderno',
    page: '#060c18',
    navBg: '#081020',
    surface: '#0d172a',
    surface2: '#132038',
    surface3: '#1a2b49',
    line: '#1d2f50',
    lineStrong: '#2c4775',
    accent300: '#7dd3fc',
    accent400: '#38bdf8',
    accent500: '#0ea5e9',
    accent600: '#0284c7',
    accent950: '#082f49',
    glow1: 'rgba(14, 165, 233, 0.19)',
    glow2: 'rgba(236, 72, 153, 0.11)',
  },
  {
    id: 'fire-table',
    pairedLogo: 'logo-4',
    name: '4 · Fuego de Mesa',
    subtitle: 'Cálido, intenso y competitivo en tonos brasa y ámbar',
    page: '#120906',
    navBg: '#170c08',
    surface: '#21120c',
    surface2: '#2c1810',
    surface3: '#382015',
    line: '#3d2216',
    lineStrong: '#5c3422',
    accent300: '#fdba74',
    accent400: '#fb923c',
    accent500: '#f97316',
    accent600: '#ea580c',
    accent950: '#431407',
    glow1: 'rgba(249, 115, 22, 0.18)',
    glow2: 'rgba(239, 68, 68, 0.11)',
  },
  {
    id: 'silver-emblem',
    pairedLogo: 'logo-5',
    name: '5 · Acero & Zafiro',
    subtitle: 'Elegante pizarra metálica a juego con el Emblema Plata',
    page: '#0a0e14',
    navBg: '#0d131b',
    surface: '#131a24',
    surface2: '#1a2432',
    surface3: '#222f40',
    line: '#233143',
    lineStrong: '#364b66',
    accent300: '#93c5fd',
    accent400: '#60a5fa',
    accent500: '#3b82f6',
    accent600: '#2563eb',
    accent950: '#172554',
    glow1: 'rgba(59, 130, 246, 0.17)',
    glow2: 'rgba(148, 163, 184, 0.11)',
  },
  {
    id: 'golden-cup',
    pairedLogo: 'logo-6',
    name: '6 · Copa Dorada',
    subtitle: 'Noche de torneo con acentos oro y bronce de campeón',
    page: '#100d06',
    navBg: '#151108',
    surface: '#1e180c',
    surface2: '#282010',
    surface3: '#332915',
    line: '#382d17',
    lineStrong: '#574523',
    accent300: '#fcd34d',
    accent400: '#fbbf24',
    accent500: '#f59e0b',
    accent600: '#d97706',
    accent950: '#451a03',
    glow1: 'rgba(245, 158, 11, 0.18)',
    glow2: 'rgba(217, 119, 6, 0.10)',
  },
  {
    id: 'arctic-ocean',
    pairedLogo: 'logo-7',
    name: '7 · Océano Ártico',
    subtitle: 'Profundidad marina con turquesa y cian cristalino',
    page: '#051017',
    navBg: '#07141d',
    surface: '#0c1d29',
    surface2: '#112736',
    surface3: '#173245',
    line: '#18364a',
    lineStrong: '#255270',
    accent300: '#67e8f9',
    accent400: '#22d3ee',
    accent500: '#06b6d4',
    accent600: '#0891b2',
    accent950: '#083344',
    glow1: 'rgba(6, 182, 212, 0.18)',
    glow2: 'rgba(59, 130, 246, 0.10)',
  },
  {
    id: 'amethyst-pop',
    pairedLogo: 'logo-8',
    name: '8 · Amatista Pop',
    subtitle: 'Vibrante fucsia y orquídea para fiestas y party games',
    page: '#110718',
    navBg: '#16091f',
    surface: '#1f0e2b',
    surface2: '#2a133a',
    surface3: '#36194a',
    line: '#3a1b50',
    lineStrong: '#59297a',
    accent300: '#f0abfc',
    accent400: '#e879f9',
    accent500: '#d946ef',
    accent600: '#c026d3',
    accent950: '#4a044e',
    glow1: 'rgba(217, 70, 239, 0.18)',
    glow2: 'rgba(124, 58, 237, 0.12)',
  },
  {
    id: 'mystic-forest',
    pairedLogo: 'logo-9',
    name: '9 · Bosque Místico',
    subtitle: 'Verde hoja suave y menta relajante para sesiones largas',
    page: '#071109',
    navBg: '#09160c',
    surface: '#0f1f13',
    surface2: '#152b1b',
    surface3: '#1c3823',
    line: '#1e3c26',
    lineStrong: '#2e5c3a',
    accent300: '#86efac',
    accent400: '#4ade80',
    accent500: '#22c55e',
    accent600: '#16a34a',
    accent950: '#052e16',
    glow1: 'rgba(34, 197, 94, 0.16)',
    glow2: 'rgba(20, 184, 166, 0.10)',
  },
  {
    id: 'crimson-night',
    pairedLogo: 'logo-10',
    name: '10 · Noche Carmesí',
    subtitle: 'Contraste dramático carmesí e índigo oscuro',
    page: '#10060c',
    navBg: '#150810',
    surface: '#1e0d18',
    surface2: '#291221',
    surface3: '#35182b',
    line: '#3a1a30',
    lineStrong: '#592849',
    accent300: '#fda4af',
    accent400: '#fb7185',
    accent500: '#e11d48',
    accent600: '#be123c',
    accent950: '#4c0519',
    glow1: 'rgba(190, 18, 60, 0.20)',
    glow2: 'rgba(139, 92, 246, 0.12)',
  },
] as const;

export interface BrandAppearanceState {
  logoId: LogoId;
  themeId: ThemeId;
  syncThemeWithLogo: boolean;
}

const STORAGE_KEY = 'funparty.appearance.v1';
export const APPEARANCE_EVENT = 'funparty:appearance';

const DEFAULT_APPEARANCE: BrandAppearanceState = {
  logoId: 'logo-1',
  themeId: 'casino-royale',
  syncThemeWithLogo: true,
};

export function loadAppearance(): BrandAppearanceState {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const p = JSON.parse(raw) as Partial<BrandAppearanceState>;
    const validLogo = APP_LOGOS.some((l) => l.id === p.logoId) ? (p.logoId as LogoId) : DEFAULT_APPEARANCE.logoId;
    const validTheme = APP_THEMES.some((t) => t.id === p.themeId) ? (p.themeId as ThemeId) : DEFAULT_APPEARANCE.themeId;
    return {
      logoId: validLogo,
      themeId: validTheme,
      syncThemeWithLogo: p.syncThemeWithLogo !== false,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

let activeManifestBlobUrl: string | null = null;

/**
 * Aplica en tiempo real el Tema y el Logo elegidos a TODA la aplicación:
 * - Variables CSS de Tailwind v4 (fondos, tarjetas, bordes, acentos y resplandores)
 * - Favicon del navegador, Apple Touch Icon y Web App Manifest dinámico para que al instalar la PWA use el icono elegido
 */
export function applyAppearanceToDom(state: BrandAppearanceState = loadAppearance()) {
  if (typeof document === 'undefined') return;
  const theme = APP_THEMES.find((t) => t.id === state.themeId) ?? APP_THEMES[0];
  const root = document.documentElement;

  root.style.setProperty('--color-page', theme.page);
  root.style.setProperty('--color-nav', theme.navBg);
  root.style.setProperty('--color-surface', theme.surface);
  root.style.setProperty('--color-surface-2', theme.surface2);
  root.style.setProperty('--color-surface-3', theme.surface3);
  root.style.setProperty('--color-line', theme.line);
  root.style.setProperty('--color-line-strong', theme.lineStrong);
  // Redirigir toda la escala `violet-*` usada en botones, pestañas y anillos hacia el color del tema activo
  root.style.setProperty('--color-violet-200', theme.accent300);
  root.style.setProperty('--color-violet-300', theme.accent300);
  root.style.setProperty('--color-violet-400', theme.accent400);
  root.style.setProperty('--color-violet-500', theme.accent500);
  root.style.setProperty('--color-violet-600', theme.accent600);
  root.style.setProperty('--color-violet-950', theme.accent950);
  root.style.setProperty('--theme-glow-1', theme.glow1);
  root.style.setProperty('--theme-glow-2', theme.glow2);

  // Meta theme-color de la barra de estado PWA
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', theme.page);

  // Actualizar iconos del navegador e instalación PWA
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

  // Manifest dinámico con URLs absolutas para que Chrome/Edge/Android instalen la PWA con el logo y color seleccionados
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
      background_color: theme.page,
      theme_color: theme.page,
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
