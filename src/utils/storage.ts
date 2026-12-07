/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AppSettings,
  GameMode,
  NotificationItem,
  ReleaseCategory,
  SiteReleaseEntry,
  SyncRecord,
} from '../types/chess';
import {
  DEFAULT_MILESTONE_STEP,
  DEFAULT_START_DATE,
  DEFAULT_START_ELO,
  DEFAULT_TARGET_DATE,
  DEFAULT_TARGET_ELO,
  generateDefaultMilestones,
  sanitizeMilestoneStep,
} from './eloEngine';
import {
  DEFAULT_SITE_COLORS,
  getCachedSiteColors,
  normalizeSiteColorPreferences,
  saveCachedSiteColors,
} from './themeColors';

const SETTINGS_KEY = 'roadto2000_settings_v2';
const LEGACY_SETTINGS_KEY = 'roadto2000_settings_v1';
const LEGACY_HISTORY_KEY = 'roadto2000_sync_history_v1';
const NOTIFICATIONS_KEY = 'roadto2000_notifications_v2';
const LAST_SYNCED_USER_KEY = 'roadto2000_synced_user_v2';

// In-memory fallback if localStorage is blocked in sandboxed iframes
const memoryStore: Record<string, string> = {};

function safeGetItem(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch (e) {
    console.warn('localStorage not accessible, using memory fallback:', e);
  }
  return memoryStore[key] ?? null;
}

function safeSetItem(key: string, value: string): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return true;
    }
  } catch (e) {
    console.warn('localStorage set failed, using memory fallback:', e);
  }
  memoryStore[key] = value;
  return true;
}

function safeRemoveItem(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch (e) {
    console.warn('localStorage remove failed:', e);
  }
  delete memoryStore[key];
}

/**
 * Generates an isolated storage key per Chess.com username
 * This guarantees that changing accounts NEVER leaks or displays data from a previous account.
 */
function getUserHistoryKey(username: string): string {
  const clean = (username || 'default').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return `roadto2000_history_v2_${clean}`;
}

export function getLastSyncedUser(): string | null {
  return safeGetItem(LAST_SYNCED_USER_KEY);
}

export function setLastSyncedUser(username: string): void {
  safeSetItem(LAST_SYNCED_USER_KEY, username.trim().toLowerCase());
}

/**
 * Automatic cleanup: runs on initialization to purge poisoned legacy data
 * (specifically any stale "1938" rating records or cross-account contamination).
 */
export function purgeLegacyAndStaleData(activeUsername: string): void {
  const targetUser = activeUsername.trim().toLowerCase();

  // 1. Remove obsolete legacy history keys completely
  safeRemoveItem(LEGACY_HISTORY_KEY);
  safeRemoveItem('roadto2000_sync_history');

  // 2. Inspect active user history and remove any record with invalid ratings or wrong username
  const userKey = getUserHistoryKey(targetUser);
  const raw = safeGetItem(userKey);
  if (raw) {
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        // Keep only records strictly belonging to active user and without anomalous 1938
        const sanitized = list.filter((r: SyncRecord) => {
          if (!r || typeof r.bestRating !== 'number') return false;
          // If the user is alpharomeo1500, they never had 1938 (their peak is ~1513)
          if (targetUser === 'alpharomeo1500' && r.bestRating === 1938) return false;
          if (r.username && r.username.toLowerCase() !== targetUser) return false;
          return true;
        });
        safeSetItem(userKey, JSON.stringify(sanitized));
      }
    } catch {
      safeRemoveItem(userKey);
    }
  }
}

/**
 * Completely purges previous account data when switching to a new Chess.com username.
 */
export function handleAccountSwitch(newUsername: string): void {
  const cleanUser = newUsername.trim().toLowerCase();
  setLastSyncedUser(cleanUser);
  // Also clean up any lingering old keys
  safeRemoveItem(LEGACY_HISTORY_KEY);
}

/**
 * Hard reset for the current user or entire app storage
 */
export function purgeAllUserData(username: string): void {
  const cleanUser = username.trim().toLowerCase();
  safeRemoveItem(getUserHistoryKey(cleanUser));
  safeRemoveItem(LEGACY_HISTORY_KEY);
  safeRemoveItem('roadto2000_sync_history');
}

export function normalizeSiteVersion(version?: string | null): string {
  const raw = String(version || '').trim().replace(/^v+/i, '').slice(0, 22);
  return raw || '1.0.0';
}

const VALID_RELEASE_CATEGORIES: ReleaseCategory[] = [
  'major',
  'feature',
  'improvement',
  'fix',
  'security',
];

export function normalizeReleaseCategory(cat?: unknown): ReleaseCategory {
  return VALID_RELEASE_CATEGORIES.includes(cat as ReleaseCategory)
    ? (cat as ReleaseCategory)
    : 'feature';
}

export function normalizeSiteReleaseHistory(raw: unknown): SiteReleaseEntry[] {
  if (!Array.isArray(raw)) return [];
  const list: SiteReleaseEntry[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length && list.length < 25; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, any>;
    const version = normalizeSiteVersion(typeof r.version === 'string' ? r.version : '');
    const id =
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim().slice(0, 64)
        : `rel_${version}_${i}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const changes = Array.isArray(r.changes)
      ? r.changes
          .map((c: unknown) => String(c || '').trim().slice(0, 220))
          .filter(Boolean)
          .slice(0, 20)
      : [];

    list.push({
      id,
      version,
      title:
        typeof r.title === 'string' && r.title.trim()
          ? r.title.trim().slice(0, 120)
          : `Version v${version}`,
      category: normalizeReleaseCategory(r.category),
      summary: typeof r.summary === 'string' ? r.summary.trim().slice(0, 600) : '',
      changes,
      publishedAt:
        typeof r.publishedAt === 'string' && r.publishedAt.trim()
          ? r.publishedAt.trim().slice(0, 64)
          : new Date().toISOString(),
      forcePopup: r.forcePopup !== false,
    });
  }

  return list.sort((a, b) => {
    const ta = new Date(b.publishedAt).getTime();
    const tb = new Date(a.publishedAt).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });
}

export function getEffectiveReleaseHistory(settings?: Partial<AppSettings> | null): SiteReleaseEntry[] {
  const normalized = normalizeSiteReleaseHistory(settings?.siteVersionHistory);
  if (normalized.length > 0) return normalized;

  const currentVersion = normalizeSiteVersion(settings?.siteVersion);
  const fallbackNote =
    typeof settings?.siteVersionNote === 'string' && settings.siteVersionNote.trim()
      ? settings.siteVersionNote.trim().slice(0, 600)
      : 'Tableau de bord de suivi Chess.com, synchronisation cloud Firebase & JSONBin et protection A2F.';

  return [
    {
      id: `rel_${currentVersion}_init`,
      version: currentVersion,
      title:
        typeof settings?.siteVersionTitle === 'string' && settings.siteVersionTitle.trim()
          ? settings.siteVersionTitle.trim().slice(0, 120)
          : `Lancement Road to 2000 Elo · v${currentVersion}`,
      category: normalizeReleaseCategory(settings?.siteVersionCategory),
      summary: fallbackNote,
      changes:
        Array.isArray(settings?.siteVersionChanges) && settings.siteVersionChanges.length > 0
          ? settings.siteVersionChanges.slice(0, 20)
          : [
              'Suivi temps réel de la progression Elo vers 2000 Elo.',
              'Synchronisation temps réel principale via Firebase Firestore (archive JSONBin préservée).',
              'Accès administrateur protégé par authentification Google & A2F.',
            ],
      publishedAt:
        typeof settings?.siteVersionUpdatedAt === 'string' && settings.siteVersionUpdatedAt.trim()
          ? settings.siteVersionUpdatedAt
          : '2026-11-10T12:00:00.000Z',
      forcePopup: true,
    },
  ];
}

const DEVICE_RELEASE_STATE_KEY = 'roadto2000_device_release_state_v1';

export interface DeviceReleaseState {
  isFirstVisit: boolean;
  firstVisitedAt: string | null;
  lastSeenVersion: string | null;
  lastSeenPublishedAt: string | null;
}

export function getDeviceReleaseState(): DeviceReleaseState {
  const raw = safeGetItem(DEVICE_RELEASE_STATE_KEY);
  if (!raw) {
    return {
      isFirstVisit: true,
      firstVisitedAt: null,
      lastSeenVersion: null,
      lastSeenPublishedAt: null,
    };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      isFirstVisit: false,
      firstVisitedAt: typeof parsed.firstVisitedAt === 'string' ? parsed.firstVisitedAt : null,
      lastSeenVersion:
        typeof parsed.lastSeenVersion === 'string' && parsed.lastSeenVersion.trim()
          ? normalizeSiteVersion(parsed.lastSeenVersion)
          : null,
      lastSeenPublishedAt:
        typeof parsed.lastSeenPublishedAt === 'string' ? parsed.lastSeenPublishedAt : null,
    };
  } catch {
    return {
      isFirstVisit: true,
      firstVisitedAt: null,
      lastSeenVersion: null,
      lastSeenPublishedAt: null,
    };
  }
}

export function markDeviceReleaseSeen(version: string, publishedAt?: string | null): void {
  const existing = getDeviceReleaseState();
  const payload = {
    firstVisitedAt: existing.firstVisitedAt || new Date().toISOString(),
    lastSeenVersion: normalizeSiteVersion(version),
    lastSeenPublishedAt: publishedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  safeSetItem(DEVICE_RELEASE_STATE_KEY, JSON.stringify(payload));
}

export const DEFAULT_SETTINGS: AppSettings = {
  username: 'alpharomeo1500',
  startElo: DEFAULT_START_ELO,
  targetElo: DEFAULT_TARGET_ELO,
  startDate: DEFAULT_START_DATE.split('T')[0],
  targetDate: DEFAULT_TARGET_DATE,
  timezone: 'Europe/Paris',
  selectedMode: 'auto',
  trajectoryModel: 'linear',
  autoSyncMinutes: 15,
  milestoneStep: DEFAULT_MILESTONE_STEP,
  theme: 'dark',
  customColors: DEFAULT_SITE_COLORS,
  enableContextMenu: true,
  siteVersion: '1.0.0',
  siteVersionUpdatedAt: '',
  siteVersionNote: '',
  siteVersionTitle: '',
  siteVersionCategory: 'feature',
  siteVersionChanges: [],
  siteVersionHistory: [],
  notifications: {
    newPeak: true,
    milestoneReached: true,
    goalReached: true,
    syncErrors: true,
    significantDelay: true,
  },
  customMilestones: generateDefaultMilestones(),
};

export function getUserSettingsStorageKey(username: string): string {
  const clean = (username || 'default').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return `roadto2000_settings_${clean}`;
}

export function getStoredSettings(username?: string): AppSettings {
  const cleanTarget = username ? username.trim().toLowerCase() : '';
  let raw = cleanTarget ? safeGetItem(getUserSettingsStorageKey(cleanTarget)) : null;
  if (!raw) {
    raw = safeGetItem(SETTINGS_KEY);
  }
  if (!raw) {
    // Check legacy key for migration
    raw = safeGetItem(LEGACY_SETTINGS_KEY);
  }
  if (!raw) {
    return cleanTarget
      ? { ...DEFAULT_SETTINGS, username: cleanTarget, customColors: getCachedSiteColors() }
      : { ...DEFAULT_SETTINGS, customColors: getCachedSiteColors() };
  }
  try {
    const parsed = JSON.parse(raw);
    const sanitizedUser = (cleanTarget || parsed.username || DEFAULT_SETTINGS.username).trim().toLowerCase();
    const resolvedColors = parsed.customColors
      ? normalizeSiteColorPreferences(parsed.customColors)
      : getCachedSiteColors();
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      theme: 'dark',
      customColors: resolvedColors,
      enableContextMenu: parsed.enableContextMenu !== false,
      username: sanitizedUser,
      milestoneStep: sanitizeMilestoneStep(parsed.milestoneStep),
      siteVersion: normalizeSiteVersion(parsed.siteVersion),
      siteVersionCategory: normalizeReleaseCategory(parsed.siteVersionCategory),
      siteVersionChanges: Array.isArray(parsed.siteVersionChanges)
        ? parsed.siteVersionChanges.map((c: unknown) => String(c || '').trim()).filter(Boolean).slice(0, 20)
        : [],
      siteVersionHistory: normalizeSiteReleaseHistory(parsed.siteVersionHistory),
      notifications: {
        ...DEFAULT_SETTINGS.notifications,
        ...(parsed.notifications || {}),
      },
      customMilestones:
        Array.isArray(parsed.customMilestones) && parsed.customMilestones.length > 0
          ? parsed.customMilestones
          : DEFAULT_SETTINGS.customMilestones,
    };
  } catch (e) {
    console.error('Failed to parse stored settings:', e);
    return cleanTarget
      ? { ...DEFAULT_SETTINGS, username: cleanTarget, customColors: getCachedSiteColors() }
      : { ...DEFAULT_SETTINGS, customColors: getCachedSiteColors() };
  }
}

export function saveStoredSettings(settings: AppSettings): boolean {
  const cleanUser = settings.username.trim().toLowerCase();
  const normalizedColors = normalizeSiteColorPreferences(settings.customColors || getCachedSiteColors());
  saveCachedSiteColors(normalizedColors);
  const clean: AppSettings = {
    ...settings,
    theme: 'dark',
    customColors: normalizedColors,
    enableContextMenu: settings.enableContextMenu !== false,
    username: cleanUser,
  };
  const serialized = JSON.stringify(clean);
  safeSetItem(getUserSettingsStorageKey(cleanUser), serialized);
  return safeSetItem(SETTINGS_KEY, serialized);
}

export function normalizeParisDayKey(timestamp: string): string | null {
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
    if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) return parts;
  } catch {}
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function mergeSyncHistories(
  primary: SyncRecord[],
  secondary: SyncRecord[],
  username: string
): SyncRecord[] {
  const cleanUser = username.trim().toLowerCase();
  const byDay = new Map<string, SyncRecord>();

  const insertList = (list: SyncRecord[], overwrite: boolean) => {
    for (const r of list) {
      if (!r || typeof r.bestRating !== 'number' || r.bestRating <= 0) continue;
      if (cleanUser === 'alpharomeo1500' && r.bestRating === 1938) continue;
      if (r.username && r.username.toLowerCase() !== cleanUser) continue;

      const dayKey = normalizeParisDayKey(r.timestamp);
      if (!dayKey) continue;

      const existing = byDay.get(dayKey);
      if (!existing) {
        byDay.set(dayKey, { ...r, username: cleanUser });
      } else if (overwrite) {
        byDay.set(dayKey, {
          ...existing,
          ...r,
          username: cleanUser,
          puzzles: r.puzzles ?? existing.puzzles ?? null,
          puzzlesConfirmed:
            typeof r.puzzlesConfirmed === 'boolean'
              ? r.puzzlesConfirmed
              : existing.puzzlesConfirmed,
          puzzlesUpdatedAt: r.puzzlesUpdatedAt ?? existing.puzzlesUpdatedAt ?? null,
          note: r.note ?? existing.note,
        });
      } else {
        byDay.set(dayKey, {
          ...r,
          ...existing,
          username: cleanUser,
          puzzles: existing.puzzles ?? r.puzzles ?? null,
          puzzlesConfirmed:
            typeof existing.puzzlesConfirmed === 'boolean'
              ? existing.puzzlesConfirmed
              : r.puzzlesConfirmed,
          puzzlesUpdatedAt: existing.puzzlesUpdatedAt ?? r.puzzlesUpdatedAt ?? null,
          note: existing.note ?? r.note,
        });
      }
    }
  };

  insertList(Array.isArray(secondary) ? secondary : [], false);
  insertList(Array.isArray(primary) ? primary : [], true);

  return Array.from(byDay.values())
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 500);
}

export const OFFICIAL_DAILY_RECORDS: SyncRecord[] = [
  {
    timestamp: '2026-11-10T17:24:45.922Z',
    username: 'alpharomeo1500',
    bullet: 1605,
    blitz: 1504,
    rapid: 1300,
    bestRating: 1605,
    bestMode: 'bullet',
    source: 'API Chess.com directe',
    id: 'sync_1794331486338_pfphq',
  },
  {
    timestamp: '2026-11-09T19:40:08.913Z',
    username: 'alpharomeo1500',
    bullet: 1605,
    blitz: 1504,
    rapid: 1300,
    bestRating: 1605,
    bestMode: 'bullet',
    source: 'API Chess.com directe',
    id: 'sync_1794253209385_972kv',
  },
  {
    timestamp: '2026-11-08T18:51:41.620Z',
    username: 'alpharomeo1500',
    bullet: 1533,
    blitz: 1504,
    rapid: 1300,
    bestRating: 1533,
    bestMode: 'bullet',
    source: 'API Chess.com directe',
    id: 'sync_1794163902789_s8f9x',
  },
  {
    timestamp: '2026-11-07T11:52:48.268Z',
    username: 'alpharomeo1500',
    bullet: 1533,
    blitz: 1504,
    rapid: 1278,
    bestRating: 1533,
    bestMode: 'bullet',
    source: 'API Chess.com directe',
    id: 'sync_1794052368563_6nb0h',
  },
  {
    timestamp: '2026-11-06T14:53:53.491Z',
    username: 'alpharomeo1500',
    bullet: 1533,
    blitz: 1504,
    rapid: 1289,
    bestRating: 1533,
    bestMode: 'bullet',
    source: 'API Chess.com directe',
    id: 'sync_1793976833877_wqwqy',
  },
  {
    timestamp: '2026-11-05T17:37:23.531Z',
    username: 'alpharomeo1500',
    bullet: 1533,
    blitz: 1504,
    rapid: 1289,
    bestRating: 1533,
    bestMode: 'bullet',
    source: 'API Chess.com directe',
    id: 'sync_1793900244303_1mipg',
  },
  {
    id: 'sync_1793819905222_fjot6',
    username: 'alpharomeo1500',
    timestamp: '2026-11-04T19:18:20.064Z',
    bullet: 1517,
    blitz: 1504,
    rapid: 1277,
    bestRating: 1517,
    bestMode: 'bullet',
    source: 'Import fichier',
  },
  {
    id: 'sync_1793738071765_ne021',
    username: 'alpharomeo1500',
    timestamp: '2026-11-03T20:34:30.854Z',
    bullet: 1509,
    blitz: 1504,
    rapid: 1289,
    bestRating: 1509,
    bestMode: 'bullet',
    source: 'Import fichier',
  },
  {
    id: 'sync_1793652444978_gh17m',
    username: 'alpharomeo1500',
    timestamp: '2026-11-02T20:47:24.663Z',
    bullet: 1509,
    blitz: 1458,
    rapid: 1289,
    bestRating: 1509,
    bestMode: 'bullet',
    source: 'Import fichier',
  },
];

/**
 * Reads sync history strictly isolated by username.
 * Guarantees that records from another account or corrupted entries (e.g. 1938) are never returned.
 */
export function getStoredSyncHistory(username?: string): SyncRecord[] {
  const targetUser = (username || getStoredSettings().username).trim().toLowerCase();
  const userKey = getUserHistoryKey(targetUser);
  const raw = safeGetItem(userKey);

  if (!raw) {
    if (targetUser === 'alpharomeo1500') {
      safeSetItem(userKey, JSON.stringify(OFFICIAL_DAILY_RECORDS));
      return OFFICIAL_DAILY_RECORDS;
    }
    return [];
  }
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) {
      if (targetUser === 'alpharomeo1500') {
        safeSetItem(userKey, JSON.stringify(OFFICIAL_DAILY_RECORDS));
        return OFFICIAL_DAILY_RECORDS;
      }
      return [];
    }

    const filtered = list.filter((r: SyncRecord) => {
      if (!r || typeof r.bestRating !== 'number') return false;
      // Filter out stale 1938 test/old account anomalies
      if (targetUser === 'alpharomeo1500' && r.bestRating === 1938) return false;
      // Strictly match current username
      if (r.username && r.username.toLowerCase() !== targetUser) return false;
      return true;
    });

    const sorted = filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    // Strictly 1 sync per calendar day: keep newest sync of each day
    const seenDays = new Set<string>();
    const onePerDay: SyncRecord[] = [];
    for (const r of sorted) {
      const d = new Date(r.timestamp);
      const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!seenDays.has(dayKey)) {
        seenDays.add(dayKey);
        onePerDay.push(r);
      }
    }

    return onePerDay;
  } catch (e) {
    console.error('Failed to parse history:', e);
    return [];
  }
}

export function saveStoredSyncHistory(history: SyncRecord[], username?: string): boolean {
  const targetUser = (username || getStoredSettings().username).trim().toLowerCase();
  const userKey = getUserHistoryKey(targetUser);
  return safeSetItem(userKey, JSON.stringify(history));
}

/**
 * Adds a new sync record with single-record-per-day enforcement.
 * When resyncing on the same day, the older sync of today is automatically replaced.
 */
export function addSyncRecord(
  data: Omit<SyncRecord, 'id'>,
  force: boolean = false,
  username?: string
): { record: SyncRecord; isDuplicate: boolean; history: SyncRecord[] } {
  const targetUser = (username || data.username || getStoredSettings().username).trim().toLowerCase();
  const history = getStoredSyncHistory(targetUser);

  const syncDate = new Date(data.timestamp);
  const dayKey = `${syncDate.getFullYear()}-${String(syncDate.getMonth() + 1).padStart(2, '0')}-${String(syncDate.getDate()).padStart(2, '0')}`;

  // Find any existing sync from the same calendar day
  const existingSameDay = history.find((r) => {
    const d = new Date(r.timestamp);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === dayKey;
  });

  const resolvedPuzzles =
    typeof data.puzzles === 'number' && data.puzzles > 0
      ? data.puzzles
      : existingSameDay?.puzzles ?? null;

  const resolvedPuzzlesConfirmed =
    typeof data.puzzlesConfirmed === 'boolean'
      ? data.puzzlesConfirmed
      : existingSameDay?.puzzlesConfirmed;

  const resolvedPuzzlesUpdatedAt =
    data.puzzlesUpdatedAt ?? existingSameDay?.puzzlesUpdatedAt ?? null;

  const nowMs = syncDate.getTime();
  const TEN_MINUTES_MS = 10 * 60 * 1000;

  // Duplicate detection if ratings haven't changed within 10 minutes
  if (
    !force &&
    existingSameDay &&
    existingSameDay.bullet === data.bullet &&
    existingSameDay.blitz === data.blitz &&
    existingSameDay.rapid === data.rapid &&
    (existingSameDay.puzzles ?? null) === resolvedPuzzles &&
    existingSameDay.bestRating === data.bestRating &&
    nowMs - new Date(existingSameDay.timestamp).getTime() < TEN_MINUTES_MS
  ) {
    return {
      record: existingSameDay,
      isDuplicate: true,
      history,
    };
  }

  const newRecord: SyncRecord = {
    ...data,
    puzzles: resolvedPuzzles,
    ...(typeof resolvedPuzzlesConfirmed === 'boolean'
      ? { puzzlesConfirmed: resolvedPuzzlesConfirmed }
      : {}),
    ...(resolvedPuzzlesUpdatedAt ? { puzzlesUpdatedAt: resolvedPuzzlesUpdatedAt } : {}),
    username: targetUser,
    id: `sync_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
  };

  setLastSyncedUser(targetUser);

  // Remove any earlier sync of the exact same day (prevents cluttering and keeps max 1 per day)
  const historyWithoutToday = history.filter((r) => {
    const d = new Date(r.timestamp);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` !== dayKey;
  });

  const updated = [newRecord, ...historyWithoutToday].slice(0, 500); // Keep max 500 records
  saveStoredSyncHistory(updated, targetUser);

  return {
    record: newRecord,
    isDuplicate: false,
    history: updated,
  };
}

export function deleteSyncRecord(id: string, username?: string): SyncRecord[] {
  const targetUser = (username || getStoredSettings().username).trim().toLowerCase();
  const history = getStoredSyncHistory(targetUser);
  const updated = history.filter((r) => r.id !== id);
  saveStoredSyncHistory(updated, targetUser);
  return updated;
}

export function clearSyncHistory(username?: string): boolean {
  const targetUser = (username || getStoredSettings().username).trim().toLowerCase();
  safeRemoveItem(getUserHistoryKey(targetUser));
  safeRemoveItem(LEGACY_HISTORY_KEY);
  return true;
}

export function exportSyncHistoryJSON(username?: string): string {
  const targetUser = (username || getStoredSettings().username).trim().toLowerCase();
  const history = getStoredSyncHistory(targetUser);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      project: 'Road to 2000 Elo',
      username: targetUser,
      version: '2.0',
      recordsCount: history.length,
      records: history,
    },
    null,
    2
  );
}

export function exportSyncHistoryCSV(username?: string): string {
  const targetUser = (username || getStoredSettings().username).trim().toLowerCase();
  const history = getStoredSyncHistory(targetUser);
  const headers = ['id', 'username', 'timestamp', 'date_iso', 'bullet', 'blitz', 'rapid', 'best_rating', 'best_mode', 'source', 'note', 'puzzles'];
  const rows = history.map((r) => [
    `"${r.id}"`,
    `"${r.username || targetUser}"`,
    `"${r.timestamp}"`,
    `"${new Date(r.timestamp).toLocaleString('fr-FR')}"`,
    r.bullet ?? '',
    r.blitz ?? '',
    r.rapid ?? '',
    r.bestRating,
    `"${r.bestMode}"`,
    `"${r.source}"`,
    `"${(r.note || '').replace(/"/g, '""')}"`,
    r.puzzles ?? '',
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Validates and imports sync history from JSON or CSV for the target account.
 */
export function importSyncHistory(
  rawContent: string,
  format: 'json' | 'csv',
  username?: string
): { success: boolean; importedCount: number; errors: string[]; history: SyncRecord[] } {
  const targetUser = (username || getStoredSettings().username).trim().toLowerCase();
  const errors: string[] = [];
  const currentHistory = getStoredSyncHistory(targetUser);
  const existingIds = new Set(currentHistory.map((h) => h.id));
  const newRecords: SyncRecord[] = [];

  if (format === 'json') {
    try {
      const parsed = JSON.parse(rawContent);
      const list = Array.isArray(parsed) ? parsed : parsed.records;
      if (!Array.isArray(list)) {
        return { success: false, importedCount: 0, errors: ['Format JSON invalide: aucune liste de records trouvée.'], history: currentHistory };
      }

      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item.timestamp || isNaN(new Date(item.timestamp).getTime())) {
          errors.push(`Ligne ${i + 1}: Date/timestamp manquant ou invalide.`);
          continue;
        }
        if (typeof item.bestRating !== 'number' || item.bestRating <= 0) {
          errors.push(`Ligne ${i + 1}: Classement bestRating manquant ou invalide.`);
          continue;
        }

        const mode = ['bullet', 'blitz', 'rapid'].includes(item.bestMode) ? item.bestMode : 'blitz';
        const id = item.id && !existingIds.has(item.id) ? item.id : `sync_import_${Date.now()}_${i}`;

        newRecords.push({
          id,
          username: targetUser,
          timestamp: new Date(item.timestamp).toISOString(),
          bullet: typeof item.bullet === 'number' ? item.bullet : null,
          blitz: typeof item.blitz === 'number' ? item.blitz : null,
          rapid: typeof item.rapid === 'number' ? item.rapid : null,
          puzzles: typeof item.puzzles === 'number' ? item.puzzles : null,
          bestRating: item.bestRating,
          bestMode: mode as GameMode,
          source: 'Import fichier',
          note: item.note ? String(item.note) : undefined,
        });
      }
    } catch (e) {
      return { success: false, importedCount: 0, errors: [`Erreur de parsing JSON: ${(e as Error).message}`], history: currentHistory };
    }
  } else {
    // CSV parsing
    const lines = rawContent.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      return { success: false, importedCount: 0, errors: ['Fichier CSV vide ou sans données.'], history: currentHistory };
    }

    // Skip header line
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      if (cols.length < 5) {
        errors.push(`Ligne ${i + 1}: Nombre de colonnes insuffisant.`);
        continue;
      }

      const timestamp = cols[2] || cols[1] || cols[0];
      if (isNaN(new Date(timestamp).getTime())) {
        errors.push(`Ligne ${i + 1}: Timestamp invalide (${timestamp}).`);
        continue;
      }

      const bullet = cols[4] && !isNaN(Number(cols[4])) ? Number(cols[4]) : null;
      const blitz = cols[5] && !isNaN(Number(cols[5])) ? Number(cols[5]) : null;
      const rapid = cols[6] && !isNaN(Number(cols[6])) ? Number(cols[6]) : null;
      const puzzles = cols[11] && !isNaN(Number(cols[11])) ? Number(cols[11]) : null;
      const bestRating = cols[7] && !isNaN(Number(cols[7])) ? Number(cols[7]) : Math.max(bullet ?? 0, blitz ?? 0, rapid ?? 0);
      const bestMode = (['bullet', 'blitz', 'rapid'].includes(cols[8]) ? cols[8] : 'blitz') as GameMode;

      newRecords.push({
        id: `sync_csv_${Date.now()}_${i}`,
        username: targetUser,
        timestamp: new Date(timestamp).toISOString(),
        bullet,
        blitz,
        rapid,
        puzzles,
        bestRating: bestRating > 0 ? bestRating : DEFAULT_START_ELO,
        bestMode,
        source: 'Import fichier',
        note: cols[10] || undefined,
      });
    }
  }

  if (newRecords.length === 0) {
    return { success: false, importedCount: 0, errors: errors.length ? errors : ['Aucune entrée valide importée.'], history: currentHistory };
  }

  // Merge and sort
  const combined = [...newRecords, ...currentHistory].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  saveStoredSyncHistory(combined, targetUser);
  return {
    success: true,
    importedCount: newRecords.length,
    errors,
    history: combined,
  };
}

// Notifications storage
export function getStoredNotifications(): NotificationItem[] {
  const raw = safeGetItem(NOTIFICATIONS_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function addNotification(item: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>): NotificationItem[] {
  const current = getStoredNotifications();
  const newItem: NotificationItem = {
    ...item,
    id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString(),
    read: false,
  };
  const updated = [newItem, ...current].slice(0, 30);
  safeSetItem(NOTIFICATIONS_KEY, JSON.stringify(updated));
  return updated;
}

export function markNotificationRead(id: string): NotificationItem[] {
  const current = getStoredNotifications();
  const updated = current.map((n) => (n.id === id ? { ...n, read: true } : n));
  safeSetItem(NOTIFICATIONS_KEY, JSON.stringify(updated));
  return updated;
}

export function clearNotifications(): boolean {
  return safeSetItem(NOTIFICATIONS_KEY, JSON.stringify([]));
}
