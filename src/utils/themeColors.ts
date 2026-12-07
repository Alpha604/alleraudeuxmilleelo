/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SiteColorPreferences } from '../types/chess';

export interface ColorThemePreset {
  id: string;
  name: string;
  description: string;
  colors: SiteColorPreferences;
}

export const DEFAULT_SITE_COLORS: SiteColorPreferences = {
  presetId: 'obsidian_cobalt',
  bgPrimary: '#07090e',
  bgCard: '#0e131d',
  accentColor: '#38bdf8',
  chartRealColor: '#38bdf8',
  chartTargetColor: '#f8fafc',
  chartPuzzlesColor: '#818cf8',
  chartAheadColor: '#10b981',
  chartBehindColor: '#ef4444',
  chartGridColor: '#1a2232',
};

export const SITE_COLOR_PRESETS: ColorThemePreset[] = [
  {
    id: 'obsidian_cobalt',
    name: 'Obsidian & Cobalt',
    description: 'Thème original sombre avec bleu cobalt et blanc pur',
    colors: DEFAULT_SITE_COLORS,
  },
  {
    id: 'gold_carbon',
    name: 'Or & Carbone',
    description: 'Or échiquéen intense sur fond carbone profond',
    colors: {
      presetId: 'gold_carbon',
      bgPrimary: '#08090c',
      bgCard: '#111319',
      accentColor: '#facc15',
      chartRealColor: '#facc15',
      chartTargetColor: '#f8fafc',
      chartPuzzlesColor: '#38bdf8',
      chartAheadColor: '#22c55e',
      chartBehindColor: '#f43f5e',
      chartGridColor: '#1f232d',
    },
  },
  {
    id: 'emerald_pro',
    name: 'Émeraude Tactique',
    description: 'Vert émeraude haute lisibilité et cyan clair',
    colors: {
      presetId: 'emerald_pro',
      bgPrimary: '#050b09',
      bgCard: '#0b1613',
      accentColor: '#10b981',
      chartRealColor: '#34d399',
      chartTargetColor: '#e2e8f0',
      chartPuzzlesColor: '#38bdf8',
      chartAheadColor: '#4ade80',
      chartBehindColor: '#fb7185',
      chartGridColor: '#162b23',
    },
  },
  {
    id: 'crimson_ruby',
    name: 'Rubis & Acier',
    description: 'Accent rouge rubis dynamique et gris acier',
    colors: {
      presetId: 'crimson_ruby',
      bgPrimary: '#0a0709',
      bgCard: '#150e13',
      accentColor: '#f43f5e',
      chartRealColor: '#fb7185',
      chartTargetColor: '#f1f5f9',
      chartPuzzlesColor: '#f59e0b',
      chartAheadColor: '#10b981',
      chartBehindColor: '#ef4444',
      chartGridColor: '#2a1821',
    },
  },
  {
    id: 'royal_amethyst',
    name: 'Améthyste Royale',
    description: 'Violet profond et doré sur nuit bleutée',
    colors: {
      presetId: 'royal_amethyst',
      bgPrimary: '#08070f',
      bgCard: '#120f1e',
      accentColor: '#a855f7',
      chartRealColor: '#c084fc',
      chartTargetColor: '#f8fafc',
      chartPuzzlesColor: '#facc15',
      chartAheadColor: '#10b981',
      chartBehindColor: '#f43f5e',
      chartGridColor: '#231d36',
    },
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function normalizeSiteColorPreferences(raw?: Partial<SiteColorPreferences> | null): SiteColorPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SITE_COLORS };
  }
  const presetId =
    typeof raw.presetId === 'string' && raw.presetId.trim()
      ? raw.presetId.trim().slice(0, 40)
      : 'obsidian_cobalt';

  return {
    presetId,
    bgPrimary: sanitizeHexColor(raw.bgPrimary, DEFAULT_SITE_COLORS.bgPrimary),
    bgCard: sanitizeHexColor(raw.bgCard, DEFAULT_SITE_COLORS.bgCard),
    accentColor: sanitizeHexColor(raw.accentColor, DEFAULT_SITE_COLORS.accentColor),
    chartRealColor: sanitizeHexColor(raw.chartRealColor, DEFAULT_SITE_COLORS.chartRealColor),
    chartTargetColor: sanitizeHexColor(raw.chartTargetColor, DEFAULT_SITE_COLORS.chartTargetColor),
    chartPuzzlesColor: sanitizeHexColor(raw.chartPuzzlesColor, DEFAULT_SITE_COLORS.chartPuzzlesColor),
    chartAheadColor: sanitizeHexColor(raw.chartAheadColor, DEFAULT_SITE_COLORS.chartAheadColor),
    chartBehindColor: sanitizeHexColor(raw.chartBehindColor, DEFAULT_SITE_COLORS.chartBehindColor),
    chartGridColor: sanitizeHexColor(raw.chartGridColor, DEFAULT_SITE_COLORS.chartGridColor),
  };
}

function hexToRgbTuple(hex: string): string {
  const clean = sanitizeHexColor(hex, '#38bdf8').slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

export function applySiteColorPreferences(raw?: Partial<SiteColorPreferences> | null): SiteColorPreferences {
  const normalized = normalizeSiteColorPreferences(raw);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.style.setProperty('--app-bg-primary', normalized.bgPrimary);
    root.style.setProperty('--app-bg-card', normalized.bgCard);
    root.style.setProperty('--app-accent', normalized.accentColor);
    root.style.setProperty('--app-accent-rgb', hexToRgbTuple(normalized.accentColor));
    root.style.setProperty('--app-bg-rgb', hexToRgbTuple(normalized.bgPrimary));
    root.style.setProperty('--app-card-rgb', hexToRgbTuple(normalized.bgCard));
    root.style.setProperty('--chart-real', normalized.chartRealColor);
    root.style.setProperty('--chart-target', normalized.chartTargetColor);
    root.style.setProperty('--chart-puzzles', normalized.chartPuzzlesColor);
    root.style.setProperty('--chart-ahead', normalized.chartAheadColor);
    root.style.setProperty('--chart-behind', normalized.chartBehindColor);
    root.style.setProperty('--chart-grid', normalized.chartGridColor);
  }
  return normalized;
}

const CUSTOM_COLORS_LOCAL_KEY = 'roadto2000_site_colors_v1';

export function getCachedSiteColors(): SiteColorPreferences {
  try {
    const raw = localStorage.getItem(CUSTOM_COLORS_LOCAL_KEY);
    if (raw) {
      return normalizeSiteColorPreferences(JSON.parse(raw));
    }
  } catch {}
  return { ...DEFAULT_SITE_COLORS };
}

export function saveCachedSiteColors(colors: SiteColorPreferences): void {
  try {
    localStorage.setItem(CUSTOM_COLORS_LOCAL_KEY, JSON.stringify(normalizeSiteColorPreferences(colors)));
  } catch {}
}
