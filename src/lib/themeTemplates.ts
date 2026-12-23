export interface ThemePaletteTokens {
  canvas: string;
  sidebar: string;
  panel: string;
  elevated: string;
  border: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  diffAdd: string;
  diffDel: string;
  graphLanes: [string, string, string, string, string, string];
}

export interface AppearanceTemplate {
  id: string;
  name: string;
  description: string;
  author?: string;
  builtIn?: boolean;
  dark: ThemePaletteTokens;
  light: ThemePaletteTokens;
}

export const BUILT_IN_TEMPLATES: AppearanceTemplate[] = [
  {
    id: 'gitdrasil-nordic',
    name: 'Gitdrasil Nordic',
    description: 'Deep slate charcoal with seafoam teal accents and crisp daylight ice surfaces.',
    author: 'Gitdrasil',
    builtIn: true,
    dark: {
      canvas: '#13161E',
      sidebar: '#161A24',
      panel: '#191D28',
      elevated: '#202634',
      border: '#262D3D',
      textPrimary: '#E6EDF7',
      textMuted: '#8B97AD',
      accent: '#14B8A6',
      accentHover: '#0D9488',
      diffAdd: '#10B981',
      diffDel: '#F43F5E',
      graphLanes: ['#14B8A6', '#38BDF8', '#F59E0B', '#F43F5E', '#A78BFA', '#34D399'],
    },
    light: {
      canvas: '#F8FAFC',
      sidebar: '#F1F5F9',
      panel: '#FFFFFF',
      elevated: '#E2E8F0',
      border: '#CBD5E1',
      textPrimary: '#0F172A',
      textMuted: '#64748B',
      accent: '#0D9488',
      accentHover: '#0F766E',
      diffAdd: '#059669',
      diffDel: '#E11D48',
      graphLanes: ['#0D9488', '#0284C7', '#D97706', '#E11D48', '#7C3AED', '#059669'],
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin Mocha & Latte',
    description: 'Velvet indigo night tones paired with warm porcelain daylight surfaces.',
    author: 'Catppuccin Community',
    builtIn: true,
    dark: {
      canvas: '#1E1E2E',
      sidebar: '#181825',
      panel: '#24273A',
      elevated: '#313244',
      border: '#45475A',
      textPrimary: '#CDD6F4',
      textMuted: '#A6ADC8',
      accent: '#89B4FA',
      accentHover: '#74C7EC',
      diffAdd: '#A6E3A1',
      diffDel: '#F38BA8',
      graphLanes: ['#89B4FA', '#CBA6F7', '#F9E2AF', '#F38BA8', '#94E2D5', '#A6E3A1'],
    },
    light: {
      canvas: '#EFF1F5',
      sidebar: '#E6E9EF',
      panel: '#FFFFFF',
      elevated: '#DCE0E8',
      border: '#BCC0CC',
      textPrimary: '#4C4F69',
      textMuted: '#6C6F85',
      accent: '#1E66F5',
      accentHover: '#209FB5',
      diffAdd: '#40A02B',
      diffDel: '#D20F39',
      graphLanes: ['#1E66F5', '#8839EF', '#DF8E1D', '#D20F39', '#179299', '#40A02B'],
    },
  },
  {
    id: 'nord-frost',
    name: 'Nord Polar Frost',
    description: 'Arctic blue-gray calm inspired by northern twilight and snow storm clarity.',
    author: 'Arctic Studio',
    builtIn: true,
    dark: {
      canvas: '#242933',
      sidebar: '#2E3440',
      panel: '#323946',
      elevated: '#3B4252',
      border: '#434C5E',
      textPrimary: '#ECEFF4',
      textMuted: '#A5B1C2',
      accent: '#88C0D0',
      accentHover: '#81A1C1',
      diffAdd: '#A3BE8C',
      diffDel: '#BF616A',
      graphLanes: ['#88C0D0', '#81A1C1', '#EBCB8B', '#BF616A', '#B48EAD', '#A3BE8C'],
    },
    light: {
      canvas: '#ECEFF4',
      sidebar: '#E5E9F0',
      panel: '#F8FAFC',
      elevated: '#D8DEE9',
      border: '#C4CCD9',
      textPrimary: '#2E3440',
      textMuted: '#5B6577',
      accent: '#5E81AC',
      accentHover: '#4C6B91',
      diffAdd: '#5D8A55',
      diffDel: '#B54753',
      graphLanes: ['#5E81AC', '#4C8FA8', '#C68B3A', '#B54753', '#8E6B99', '#5D8A55'],
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night & Day',
    description: 'Midnight blue ink with electric cobalt rails and crisp architectural daylight.',
    author: 'Tokyo Studio',
    builtIn: true,
    dark: {
      canvas: '#1A1B26',
      sidebar: '#16161E',
      panel: '#1F2335',
      elevated: '#292E42',
      border: '#343B58',
      textPrimary: '#C0CAF5',
      textMuted: '#7AA2F7',
      accent: '#7AA2F7',
      accentHover: '#5D8BF4',
      diffAdd: '#9ECE6A',
      diffDel: '#F7768E',
      graphLanes: ['#7AA2F7', '#2AC3DE', '#E0AF68', '#F7768E', '#BB9AF7', '#9ECE6A'],
    },
    light: {
      canvas: '#E1E2E7',
      sidebar: '#D5D6DB',
      panel: '#F4F5F8',
      elevated: '#C8CAD4',
      border: '#B4B7C5',
      textPrimary: '#24283B',
      textMuted: '#565A6E',
      accent: '#2E7DE9',
      accentHover: '#1E64C8',
      diffAdd: '#485E30',
      diffDel: '#C64343',
      graphLanes: ['#2E7DE9', '#007197', '#8C6C3E', '#C64343', '#7847BD', '#587539'],
    },
  },
  {
    id: 'gruvbox-studio',
    name: 'Gruvbox Warm Studio',
    description: 'Retro warm espresso dark canvas and archival paper light canvas with amber highlights.',
    author: 'Gruvbox Community',
    builtIn: true,
    dark: {
      canvas: '#1D2021',
      sidebar: '#242424',
      panel: '#282828',
      elevated: '#3C3836',
      border: '#504945',
      textPrimary: '#EBDBB2',
      textMuted: '#A89984',
      accent: '#D79921',
      accentHover: '#FABD2F',
      diffAdd: '#98971A',
      diffDel: '#CC241D',
      graphLanes: ['#FABD2F', '#83A598', '#FE8019', '#FB4934', '#D3869B', '#B8BB26'],
    },
    light: {
      canvas: '#FBF1C7',
      sidebar: '#F2E5BC',
      panel: '#FFFDF5',
      elevated: '#EBDBB2',
      border: '#D5C4A1',
      textPrimary: '#282828',
      textMuted: '#665C54',
      accent: '#B57614',
      accentHover: '#9D620B',
      diffAdd: '#79740E',
      diffDel: '#9D0006',
      graphLanes: ['#B57614', '#076678', '#AF3A03', '#9D0006', '#8F3F71', '#79740E'],
    },
  },
  {
    id: 'solarized-precision',
    name: 'Solarized Precision',
    description: 'Scientifically balanced low-glare contrast for marathon code reviews.',
    author: 'Precision Palette',
    builtIn: true,
    dark: {
      canvas: '#002B36',
      sidebar: '#04252E',
      panel: '#073642',
      elevated: '#0F4452',
      border: '#1B5363',
      textPrimary: '#EEE8D5',
      textMuted: '#93A1A1',
      accent: '#2AA198',
      accentHover: '#268BD2',
      diffAdd: '#859900',
      diffDel: '#DC322F',
      graphLanes: ['#2AA198', '#268BD2', '#B58900', '#DC322F', '#6C71C4', '#859900'],
    },
    light: {
      canvas: '#FDF6E3',
      sidebar: '#EEE8D5',
      panel: '#FFFCF2',
      elevated: '#E4DEC9',
      border: '#D3CCB6',
      textPrimary: '#073642',
      textMuted: '#586E75',
      accent: '#268BD2',
      accentHover: '#1D6FA8',
      diffAdd: '#6B7B00',
      diffDel: '#CB2B28',
      graphLanes: ['#268BD2', '#2AA198', '#B58900', '#CB2B28', '#6C71C4', '#6B7B00'],
    },
  },
];

export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function normalizeHex(input: string, fallback: string): string {
  const cleaned = input.trim();
  if (HEX_COLOR_RE.test(cleaned)) return cleaned.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(cleaned)) {
    const [, r, g, b] = cleaned;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const safe = normalizeHex(hex, '#000000').slice(1);
  return {
    r: Number.parseInt(safe.slice(0, 2), 16),
    g: Number.parseInt(safe.slice(2, 4), 16),
    b: Number.parseInt(safe.slice(4, 6), 16),
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const r = Math.round(a.r * (1 - w) + b.r * w);
  const g = Math.round(a.g * (1 - w) + b.g * w);
  const bl = Math.round(a.b * (1 - w) + b.b * w);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`.toUpperCase();
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const transform = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * transform(r) + 0.7152 * transform(g) + 0.0722 * transform(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function getWcagRating(ratio: number): 'AAA' | 'AA' | 'Low' {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  return 'Low';
}

export function resolveActiveTemplate(
  templateId: string,
  customTemplates: AppearanceTemplate[]
): AppearanceTemplate {
  return (
    customTemplates.find((t) => t.id === templateId) ||
    BUILT_IN_TEMPLATES.find((t) => t.id === templateId) ||
    BUILT_IN_TEMPLATES[0]
  );
}

export function resolveEffectivePalette(
  template: AppearanceTemplate,
  mode: 'dark' | 'light',
  overrides?: Partial<ThemePaletteTokens>
): ThemePaletteTokens {
  const base = mode === 'dark' ? template.dark : template.light;
  if (!overrides) return base;
  return {
    ...base,
    ...overrides,
    graphLanes: overrides.graphLanes ?? base.graphLanes,
  };
}

/**
 * Applies the active Dark or Light palette cleanly onto documentElement CSS custom properties
 * including Tailwind v4 accent scale variables so every surface, border, diff, and accent updates live.
 */
export function applyThemePaletteToDocument(
  palette: ThemePaletteTokens,
  mode: 'dark' | 'light'
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isDark = mode === 'dark';

  root.style.setProperty('--surface-canvas', palette.canvas);
  root.style.setProperty('--surface-sidebar', palette.sidebar);
  root.style.setProperty('--surface-panel', palette.panel);
  root.style.setProperty('--surface-elevated', palette.elevated);
  root.style.setProperty('--surface-hover', palette.elevated);
  root.style.setProperty('--border-subtle', palette.border);
  root.style.setProperty(
    '--border-strong',
    mixHex(palette.border, palette.textPrimary, isDark ? 0.16 : 0.14)
  );
  root.style.setProperty('--text-primary', palette.textPrimary);
  root.style.setProperty(
    '--text-secondary',
    mixHex(palette.textPrimary, palette.textMuted, 0.45)
  );
  root.style.setProperty('--text-muted', palette.textMuted);
  root.style.setProperty('--accent-primary', palette.accent);
  root.style.setProperty('--accent-hover', palette.accentHover);

  // Sync Tailwind v4 teal-* utilities to the active template's brand accent dynamically
  const lightAccent = mixHex(palette.accent, '#FFFFFF', 0.32);
  const softAccent = mixHex(palette.accent, '#FFFFFF', 0.14);
  const deepAccent = mixHex(palette.accentHover, '#000000', 0.16);
  root.style.setProperty('--color-teal-300', lightAccent);
  root.style.setProperty('--color-teal-400', isDark ? softAccent : palette.accent);
  root.style.setProperty('--color-teal-500', palette.accent);
  root.style.setProperty('--color-teal-600', isDark ? palette.accentHover : palette.accent);
  root.style.setProperty('--color-teal-700', deepAccent);

  // Semantic diff highlights
  root.style.setProperty('--diff-add-bg', hexToRgba(palette.diffAdd, isDark ? 0.14 : 0.13));
  root.style.setProperty('--diff-add-gutter', hexToRgba(palette.diffAdd, 0.24));
  root.style.setProperty('--diff-del-bg', hexToRgba(palette.diffDel, isDark ? 0.15 : 0.13));
  root.style.setProperty('--diff-del-gutter', hexToRgba(palette.diffDel, 0.24));
  root.style.setProperty('--diff-hunk-bg', hexToRgba(palette.accent, 0.11));
}

function sanitizePaletteBlock(
  raw: unknown,
  fallback: ThemePaletteTokens
): ThemePaletteTokens {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lanesRaw = Array.isArray(obj.graphLanes) ? obj.graphLanes : [];
  const graphLanes: [string, string, string, string, string, string] = [
    normalizeHex(String(lanesRaw[0] ?? ''), fallback.graphLanes[0]),
    normalizeHex(String(lanesRaw[1] ?? ''), fallback.graphLanes[1]),
    normalizeHex(String(lanesRaw[2] ?? ''), fallback.graphLanes[2]),
    normalizeHex(String(lanesRaw[3] ?? ''), fallback.graphLanes[3]),
    normalizeHex(String(lanesRaw[4] ?? ''), fallback.graphLanes[4]),
    normalizeHex(String(lanesRaw[5] ?? ''), fallback.graphLanes[5]),
  ];

  return {
    canvas: normalizeHex(String(obj.canvas ?? ''), fallback.canvas),
    sidebar: normalizeHex(String(obj.sidebar ?? ''), fallback.sidebar),
    panel: normalizeHex(String(obj.panel ?? ''), fallback.panel),
    elevated: normalizeHex(String(obj.elevated ?? ''), fallback.elevated),
    border: normalizeHex(String(obj.border ?? ''), fallback.border),
    textPrimary: normalizeHex(String(obj.textPrimary ?? ''), fallback.textPrimary),
    textMuted: normalizeHex(String(obj.textMuted ?? ''), fallback.textMuted),
    accent: normalizeHex(String(obj.accent ?? ''), fallback.accent),
    accentHover: normalizeHex(String(obj.accentHover ?? ''), fallback.accentHover),
    diffAdd: normalizeHex(String(obj.diffAdd ?? ''), fallback.diffAdd),
    diffDel: normalizeHex(String(obj.diffDel ?? ''), fallback.diffDel),
    graphLanes,
  };
}

/**
 * Validates and parses a JSON theme template loaded from disk or clipboard.
 */
export function parseThemeTemplateJson(rawText: string): {
  ok: true;
  template: AppearanceTemplate;
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Please provide a valid Gitdrasil theme JSON file.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Theme file must contain a JSON object.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (!obj.dark && !obj.light) {
    return {
      ok: false,
      error: 'Theme template must include at least a "dark" or "light" color palette object.',
    };
  }

  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 48)
      : 'Imported Theme';
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim().slice(0, 140)
      : 'Loaded custom appearance template.';
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'custom';

  const baseFallback = BUILT_IN_TEMPLATES[0];

  return {
    ok: true,
    template: {
      id: `custom-${slug}-${Date.now()}`,
      name,
      description,
      author: typeof obj.author === 'string' ? obj.author.trim().slice(0, 40) : 'Custom',
      builtIn: false,
      dark: sanitizePaletteBlock(obj.dark, baseFallback.dark),
      light: sanitizePaletteBlock(obj.light, baseFallback.light),
    },
  };
}

export function exportThemeTemplateJson(template: AppearanceTemplate): string {
  const payload = {
    schemaVersion: 1,
    app: 'Gitdrasil',
    name: template.name,
    description: template.description,
    author: template.author || 'Custom',
    dark: template.dark,
    light: template.light,
  };
  return JSON.stringify(payload, null, 2);
}
