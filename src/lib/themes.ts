// Pure theme data shared by the client ThemeProvider and server-safe helpers.

export interface AppTheme {
  id: string;
  name: string;
  description: string;
  preview: string;
  mode: 'light' | 'dark';
  colors: {
    bgBase: string;
    bgSecondary: string;
    bgCard: string;
    bgElevated: string;
    bgSurfaceHover: string;
    borderSubtle: string;
    borderLight: string;
    borderAccent: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    accent: string;
    accentLight: string;
    accentGlow: string;
    gold: string;
    goldGlow: string;
    glass: string;
    navGlass: string;
    shadowCard: string;
    shadowElevated: string;
  };
}

export const APP_THEMES: AppTheme[] = [
  {
    id: 'ilmify-light',
    name: 'Ilmify clair',
    description: 'Blanc propre, vert profond et dorure discrete.',
    mode: 'light',
    preview: 'linear-gradient(135deg, #ffffff 0%, #f6f8f7 46%, #0b7a6d 100%)',
    colors: {
      bgBase: '#f6f8f7',
      bgSecondary: '#eef4f2',
      bgCard: '#ffffff',
      bgElevated: '#f9fbfa',
      bgSurfaceHover: 'rgba(6, 95, 85, 0.055)',
      borderSubtle: 'rgba(16, 24, 40, 0.08)',
      borderLight: 'rgba(16, 24, 40, 0.12)',
      borderAccent: 'rgba(196, 154, 61, 0.24)',
      textPrimary: '#111827',
      textSecondary: '#344054',
      textMuted: 'rgba(52, 64, 84, 0.64)',
      accent: '#00796b',
      accentLight: 'rgba(0, 121, 107, 0.10)',
      accentGlow: 'rgba(0, 121, 107, 0.12)',
      gold: '#c49a3d',
      goldGlow: 'rgba(196, 154, 61, 0.14)',
      glass: 'rgba(255, 255, 255, 0.82)',
      navGlass: 'rgba(255, 255, 255, 0.88)',
      shadowCard: '0 1px 2px rgba(16,24,40,0.05), 0 12px 32px rgba(16,24,40,0.07)',
      shadowElevated: '0 8px 24px rgba(16,24,40,0.09), 0 24px 70px rgba(16,24,40,0.12)',
    },
  },
  {
    id: 'ilmify-dark',
    name: 'Ilmify sombre',
    description: 'Vert nocturne calme, proche de la connexion.',
    mode: 'dark',
    preview: 'linear-gradient(135deg, #041311 0%, #0b3a34 55%, #d4ad4a 100%)',
    colors: {
      bgBase: '#06120f',
      bgSecondary: '#091a17',
      bgCard: '#0c2420',
      bgElevated: '#0f2e29',
      bgSurfaceHover: 'rgba(255, 255, 255, 0.035)',
      borderSubtle: 'rgba(255, 255, 255, 0.07)',
      borderLight: 'rgba(255, 255, 255, 0.11)',
      borderAccent: 'rgba(196, 154, 61, 0.18)',
      textPrimary: '#efe9dd',
      textSecondary: '#c8bca5',
      textMuted: 'rgba(200, 188, 165, 0.58)',
      accent: '#2e9e8c',
      accentLight: 'rgba(46, 158, 140, 0.16)',
      accentGlow: 'rgba(46, 158, 140, 0.12)',
      gold: '#d4ad4a',
      goldGlow: 'rgba(212, 173, 74, 0.12)',
      glass: 'rgba(9, 26, 23, 0.86)',
      navGlass: 'rgba(6, 18, 15, 0.92)',
      shadowCard: '0 1px 3px rgba(0,0,0,0.26), 0 12px 32px rgba(0,0,0,0.18)',
      shadowElevated: '0 12px 34px rgba(0,0,0,0.30), 0 28px 80px rgba(0,0,0,0.24)',
    },
  },
];

export function themeToCssVars(theme: AppTheme): Record<string, string> {
  const c = theme.colors;
  return {
    '--bg-base': c.bgBase,
    '--bg-secondary': c.bgSecondary,
    '--bg-card': c.bgCard,
    '--bg-elevated': c.bgElevated,
    '--bg-surface-hover': c.bgSurfaceHover,
    '--border-subtle': c.borderSubtle,
    '--border-light': c.borderLight,
    '--border-accent': c.borderAccent,
    '--text-primary': c.textPrimary,
    '--text-secondary': c.textSecondary,
    '--text-muted': c.textMuted,
    '--accent': c.accent,
    '--accent-light': c.accentLight,
    '--gold': c.gold,
    '--glass': c.glass,
    '--nav-glass': c.navGlass,
    '--glow-green': c.accentGlow,
    '--glow-gold': c.goldGlow,
    '--shadow-card': c.shadowCard,
    '--shadow-elevated': c.shadowElevated,
    '--shadow-glow-green': `0 0 22px ${c.accentGlow}`,
    '--shadow-glow-gold': `0 0 22px ${c.goldGlow}`,
  };
}
