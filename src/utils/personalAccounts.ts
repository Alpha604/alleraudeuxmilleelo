/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AppSettings,
  AppTheme,
  BannedWordsPolicyMode,
  ChessComProfileResponse,
  ChessComStatsResponse,
  ChessPlatform,
  GameMode,
  PersonalEloAccount,
  PlatformFeatureConfig,
  SyncRecord,
  TrajectoryModel,
} from '../types/chess';
import { fetchChessComData } from './chessApi';
import { sanitizeMilestoneStep } from './eloEngine';
import { normalizeParisDayKey } from './storage';

const PLATFORM_CONFIG_CACHE_KEY = 'roadto2000_platform_config_v1';
const PERSONAL_ACCOUNT_CACHE_PREFIX = 'roadto2000_personal_profile_';
const PERSONAL_HISTORY_CACHE_PREFIX = 'roadto2000_personal_history_';
const RESERVED_ADMIN_CHESS_USERNAME = 'alpharomeo1500';

function normalizeBannedWordsMode(raw: unknown): BannedWordsPolicyMode {
  return raw === 'block' || raw === 'none' || raw === 'warn' ? raw : 'warn';
}

export const MAX_BANNED_WORDS_COUNT = 500;

export function normalizeBannedWordsList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .slice(0, 60);
    if (clean.length >= 1 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= MAX_BANNED_WORDS_COUNT) break;
    }
  }
  return out;
}

export interface BannedWordsImportResult {
  words: string[];
  format: 'json' | 'text';
  filterName?: string;
  suggestedMode?: BannedWordsPolicyMode;
  breakdown: {
    blockedWords: number;
    abbreviations: number;
    obfuscations: number;
    totalUnique: number;
  };
  error?: string;
}

export function parseBannedWordsImportPayload(rawInput: string): BannedWordsImportResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      words: [],
      format: 'text',
      breakdown: { blockedWords: 0, abbreviations: 0, obfuscations: 0, totalUnique: 0 },
      error: 'Le contenu importé est vide.',
    };
  }

  // 1. Try JSON import first (supports Ultra Anti-Insultes JSON, arrays, or { bannedWords / words })
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      let blockedArr: unknown[] = [];
      let abbrArr: unknown[] = [];
      let obfArr: unknown[] = [];
      let extraArr: unknown[] = [];
      let filterName: string | undefined;
      let suggestedMode: BannedWordsPolicyMode | undefined;

      if (Array.isArray(parsed)) {
        blockedArr = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (typeof obj.filter_name === 'string' && obj.filter_name.trim()) {
          filterName = obj.filter_name.trim();
        }
        if (Array.isArray(obj.blocked_words)) blockedArr = obj.blocked_words;
        if (Array.isArray(obj.blocked_abbreviations)) abbrArr = obj.blocked_abbreviations;
        if (Array.isArray(obj.obfuscation_variants)) obfArr = obj.obfuscation_variants;
        if (Array.isArray(obj.bannedWords)) extraArr = extraArr.concat(obj.bannedWords);
        if (Array.isArray(obj.words)) extraArr = extraArr.concat(obj.words);

        if (obj.enabled === false) {
          suggestedMode = 'none';
        } else if (
          obj.actions &&
          typeof obj.actions === 'object' &&
          (obj.actions as Record<string, unknown>).on_match
        ) {
          const act = String((obj.actions as Record<string, unknown>).on_match).toLowerCase();
          if (act.includes('block') || act.includes('spam') || act.includes('move')) {
            suggestedMode = 'block';
          } else if (act.includes('warn') || act.includes('flag') || act.includes('notify')) {
            suggestedMode = 'warn';
          }
        }
      }

      const normBlocked = normalizeBannedWordsList([...blockedArr, ...extraArr]);
      const normAbbr = normalizeBannedWordsList(abbrArr);
      const normObf = normalizeBannedWordsList(obfArr);
      const merged = normalizeBannedWordsList([...normBlocked, ...normAbbr, ...normObf]);

      if (merged.length === 0) {
        return {
          words: [],
          format: 'json',
          breakdown: { blockedWords: 0, abbreviations: 0, obfuscations: 0, totalUnique: 0 },
          error: 'Aucun mot trouvé dans ce JSON (attendu : blocked_words, blocked_abbreviations, obfuscation_variants ou tableau).',
        };
      }

      return {
        words: merged,
        format: 'json',
        filterName,
        suggestedMode,
        breakdown: {
          blockedWords: normBlocked.length,
          abbreviations: normAbbr.length,
          obfuscations: normObf.length,
          totalUnique: merged.length,
        },
      };
    } catch {
      return {
        words: [],
        format: 'json',
        breakdown: { blockedWords: 0, abbreviations: 0, obfuscations: 0, totalUnique: 0 },
        error: 'JSON invalide : vérifiez la syntaxe (accolades, virgules, guillemets).',
      };
    }
  }

  // 2. Fallback: plain text / CSV / newline separated list
  const tokens = trimmed
    .split(/[\n,;]+/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
  const words = normalizeBannedWordsList(tokens);
  if (words.length === 0) {
    return {
      words: [],
      format: 'text',
      breakdown: { blockedWords: 0, abbreviations: 0, obfuscations: 0, totalUnique: 0 },
      error: 'Aucun mot valide détecté.',
    };
  }
  return {
    words,
    format: 'text',
    breakdown: {
      blockedWords: words.length,
      abbreviations: 0,
      obfuscations: 0,
      totalUnique: words.length,
    },
  };
}

export const DEFAULT_PLATFORM_CONFIG: PlatformFeatureConfig = {
  configId: 'global',
  allowUserOnboarding: true,
  accountCreationPaused: false,
  accountCreationPausedUntil: 0,
  accountCreationPauseReason: '',
  bannedWordsMode: 'warn',
  bannedWords: [],
  updatedAtMs: 0,
  updatedBy: 'Système',
  updatedByUid: 'system',
};

export function isAccountCreationCurrentlyBlocked(
  cfg: PlatformFeatureConfig,
  now = Date.now()
): boolean {
  if (!cfg.allowUserOnboarding || !cfg.accountCreationPaused) return false;
  if (cfg.accountCreationPausedUntil && cfg.accountCreationPausedUntil > 0) {
    return cfg.accountCreationPausedUntil > now;
  }
  return true;
}

export function getCachedPlatformConfig(): PlatformFeatureConfig {
  try {
    const raw = localStorage.getItem(PLATFORM_CONFIG_CACHE_KEY);
    if (!raw) return DEFAULT_PLATFORM_CONFIG;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.allowUserOnboarding === 'boolean') {
      return {
        configId: 'global',
        allowUserOnboarding: parsed.allowUserOnboarding,
        accountCreationPaused: Boolean(parsed.accountCreationPaused),
        accountCreationPausedUntil: Math.max(0, Number(parsed.accountCreationPausedUntil) || 0),
        accountCreationPauseReason:
          typeof parsed.accountCreationPauseReason === 'string'
            ? parsed.accountCreationPauseReason.slice(0, 240)
            : '',
        bannedWordsMode: normalizeBannedWordsMode(parsed.bannedWordsMode),
        bannedWords: normalizeBannedWordsList(parsed.bannedWords),
        updatedAtMs: Number(parsed.updatedAtMs) || 0,
        updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : 'Admin',
        updatedByUid: typeof parsed.updatedByUid === 'string' ? parsed.updatedByUid : 'system',
      };
    }
  } catch {}
  return DEFAULT_PLATFORM_CONFIG;
}

export function saveCachedPlatformConfig(cfg: PlatformFeatureConfig): void {
  try {
    localStorage.setItem(PLATFORM_CONFIG_CACHE_KEY, JSON.stringify(cfg));
  } catch {}
}

export function getCachedPersonalAccount(uid: string): PersonalEloAccount | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${PERSONAL_ACCOUNT_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.uid === uid && typeof parsed.chessUsername === 'string') {
      return parsed as PersonalEloAccount;
    }
  } catch {}
  return null;
}

export function saveCachedPersonalAccount(uid: string, account: PersonalEloAccount | null): void {
  if (!uid) return;
  try {
    if (!account) {
      localStorage.removeItem(`${PERSONAL_ACCOUNT_CACHE_PREFIX}${uid}`);
    } else {
      localStorage.setItem(`${PERSONAL_ACCOUNT_CACHE_PREFIX}${uid}`, JSON.stringify(account));
    }
  } catch {}
}

export function getCachedPersonalHistory(uid: string): SyncRecord[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${PERSONAL_HISTORY_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SyncRecord[]) : [];
  } catch {}
  return [];
}

export function saveCachedPersonalHistory(uid: string, records: SyncRecord[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${PERSONAL_HISTORY_CACHE_PREFIX}${uid}`, JSON.stringify(records));
  } catch {}
}

export function sanitizeChessUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

export function sanitizeAvatarForFirestore(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('https://') && trimmed.length <= 500) return trimmed;
  if (/^preset:[a-z0-9-]+$/.test(trimmed) && trimmed.length <= 64) return trimmed;
  return '';
}

function resolveParisDayKey(timestamp?: string): string {
  const iso = timestamp || new Date().toISOString();
  return normalizeParisDayKey(iso) || iso.slice(0, 10);
}

export function resolveBestFromRatings(
  ratings: {
    bullet?: number | null;
    blitz?: number | null;
    rapid?: number | null;
  },
  selectedMode: 'auto' | GameMode = 'auto'
): { bestRating: number; bestMode: GameMode } {
  const b = typeof ratings.bullet === 'number' && ratings.bullet > 0 ? Math.round(ratings.bullet) : 0;
  const z = typeof ratings.blitz === 'number' && ratings.blitz > 0 ? Math.round(ratings.blitz) : 0;
  const r = typeof ratings.rapid === 'number' && ratings.rapid > 0 ? Math.round(ratings.rapid) : 0;

  if (selectedMode === 'bullet' && b > 0) return { bestRating: b, bestMode: 'bullet' };
  if (selectedMode === 'blitz' && z > 0) return { bestRating: z, bestMode: 'blitz' };
  if (selectedMode === 'rapid' && r > 0) return { bestRating: r, bestMode: 'rapid' };

  const candidates: Array<{ mode: GameMode; val: number }> = [
    { mode: 'rapid' as GameMode, val: r },
    { mode: 'blitz' as GameMode, val: z },
    { mode: 'bullet' as GameMode, val: b },
  ].sort((x, y) => y.val - x.val);

  if (candidates[0].val > 0) {
    return { bestRating: candidates[0].val, bestMode: candidates[0].mode };
  }
  const fallbackMode: GameMode = selectedMode === 'auto' ? 'blitz' : selectedMode;
  return { bestRating: 0, bestMode: fallbackMode };
}

function normalizePersonalAccountDoc(data: Record<string, any>): PersonalEloAccount {
  return {
    uid: String(data.uid || ''),
    email: String(data.email || ''),
    platform: data.platform === 'lichess' ? 'lichess' : 'chesscom',
    chessUsername: String(data.chessUsername || ''),
    chessAvatarUrl: String(data.chessAvatarUrl || ''),
    selectedMode:
      data.selectedMode === 'bullet' ||
      data.selectedMode === 'blitz' ||
      data.selectedMode === 'rapid'
        ? data.selectedMode
        : 'auto',
    startElo: Number(data.startElo) || 0,
    targetElo: Number(data.targetElo) || 2000,
    startDate: String(data.startDate || resolveParisDayKey()),
    targetDate: String(data.targetDate || `${new Date().getFullYear() + 1}-12-31T23:59:59`),
    milestoneStep: sanitizeMilestoneStep(data.milestoneStep),
    trajectoryModel:
      data.trajectoryModel === 'milestones' || data.trajectoryModel === 'custom'
        ? data.trajectoryModel
        : 'linear',
    autoSyncMinutes: Number(data.autoSyncMinutes) >= 0 ? Number(data.autoSyncMinutes) : 10,
    bullet: typeof data.bullet === 'number' ? data.bullet : undefined,
    blitz: typeof data.blitz === 'number' ? data.blitz : undefined,
    rapid: typeof data.rapid === 'number' ? data.rapid : undefined,
    puzzles: typeof data.puzzles === 'number' ? data.puzzles : undefined,
    bestRating: Number(data.bestRating) || 0,
    bestMode:
      data.bestMode === 'bullet' || data.bestMode === 'rapid' ? data.bestMode : 'blitz',
    recordsCount: Number(data.recordsCount) || 0,
    onboardingCompleted: Boolean(data.onboardingCompleted),
    onboardingCompletedAt: Number(data.onboardingCompletedAt) || 0,
    lastSyncedAt: typeof data.lastSyncedAt === 'string' ? data.lastSyncedAt : undefined,
  };
}

function normalizePersonalDailyRecordDoc(data: Record<string, any>): SyncRecord {
  return {
    id: String(data.recordId || data.dayKey || `rec_${Date.now()}`),
    username: typeof data.username === 'string' ? data.username : undefined,
    timestamp: String(data.timestamp || `${data.dayKey}T12:00:00.000Z`),
    bullet: typeof data.bullet === 'number' ? data.bullet : null,
    blitz: typeof data.blitz === 'number' ? data.blitz : null,
    rapid: typeof data.rapid === 'number' ? data.rapid : null,
    puzzles: typeof data.puzzles === 'number' ? data.puzzles : null,
    puzzlesConfirmed: typeof data.puzzlesConfirmed === 'boolean' ? data.puzzlesConfirmed : undefined,
    puzzlesUpdatedAt:
      typeof data.puzzlesUpdatedAt === 'string' ? data.puzzlesUpdatedAt : null,
    bestRating: Number(data.bestRating) || 0,
    bestMode:
      data.bestMode === 'bullet' || data.bestMode === 'rapid' ? data.bestMode : 'blitz',
    source:
      data.source === 'Proxy API' ||
      data.source === 'Import fichier' ||
      data.source === 'Saisie manuelle'
        ? data.source
        : 'API Chess.com directe',
    note: typeof data.note === 'string' ? data.note : undefined,
  };
}

export function personalAccountToAppSettings(
  account: PersonalEloAccount,
  theme: AppTheme
): AppSettings {
  return {
    username: account.chessUsername,
    startElo: account.startElo,
    targetElo: account.targetElo,
    startDate: account.startDate,
    targetDate: account.targetDate,
    milestoneStep: sanitizeMilestoneStep(account.milestoneStep),
    timezone: 'Europe/Paris',
    selectedMode: account.selectedMode,
    trajectoryModel: account.trajectoryModel,
    autoSyncMinutes: account.autoSyncMinutes,
    theme,
    notifications: {
      newPeak: true,
      milestoneReached: true,
      goalReached: true,
      syncErrors: true,
      significantDelay: true,
    },
    customMilestones: [],
  };
}

export function subscribePlatformConfigFirestore(
  onUpdate: (config: PlatformFeatureConfig) => void
): Unsubscribe {
  const ref = doc(db, 'platformConfig', 'global');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_PLATFORM_CONFIG);
        return;
      }
      const d = snap.data() as Record<string, any>;
      const cfg: PlatformFeatureConfig = {
        configId: 'global',
        allowUserOnboarding:
          typeof d.allowUserOnboarding === 'boolean' ? d.allowUserOnboarding : true,
        accountCreationPaused: Boolean(d.accountCreationPaused),
        accountCreationPausedUntil: Math.max(0, Number(d.accountCreationPausedUntil) || 0),
        accountCreationPauseReason:
          typeof d.accountCreationPauseReason === 'string'
            ? d.accountCreationPauseReason.slice(0, 240)
            : '',
        bannedWordsMode: normalizeBannedWordsMode(d.bannedWordsMode),
        bannedWords: normalizeBannedWordsList(d.bannedWords),
        updatedAtMs: Number(d.updatedAtMs) || 0,
        updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : 'Admin',
        updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : 'system',
      };
      saveCachedPlatformConfig(cfg);
      onUpdate(cfg);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'platformConfig/global');
      } catch {
        onUpdate(getCachedPlatformConfig());
      }
    }
  );
}

export type PlatformConfigPatch = Partial<
  Pick<
    PlatformFeatureConfig,
    | 'allowUserOnboarding'
    | 'accountCreationPaused'
    | 'accountCreationPausedUntil'
    | 'accountCreationPauseReason'
    | 'bannedWordsMode'
    | 'bannedWords'
  >
>;

export async function savePlatformConfigFirestore(
  patch: PlatformConfigPatch | boolean,
  actorName: string
): Promise<PlatformFeatureConfig> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentification Firebase requise pour modifier les paramètres globaux.');
  }
  const ref = doc(db, 'platformConfig', 'global');
  const nowMs = Date.now();
  const normalizedPatch: PlatformConfigPatch =
    typeof patch === 'boolean' ? { allowUserOnboarding: patch } : patch;

  try {
    const existing = await getDoc(ref);
    const existingData = existing.exists() ? (existing.data() as Record<string, any>) : {};
    const nextAllowOnboarding =
      typeof normalizedPatch.allowUserOnboarding === 'boolean'
        ? normalizedPatch.allowUserOnboarding
        : typeof existingData.allowUserOnboarding === 'boolean'
          ? existingData.allowUserOnboarding
          : true;
    const nextPaused =
      typeof normalizedPatch.accountCreationPaused === 'boolean'
        ? normalizedPatch.accountCreationPaused
        : Boolean(existingData.accountCreationPaused);
    const nextPausedUntil =
      normalizedPatch.accountCreationPausedUntil !== undefined
        ? Math.max(0, Number(normalizedPatch.accountCreationPausedUntil) || 0)
        : Math.max(0, Number(existingData.accountCreationPausedUntil) || 0);
    const nextPauseReason =
      normalizedPatch.accountCreationPauseReason !== undefined
        ? String(normalizedPatch.accountCreationPauseReason || '').trim().slice(0, 240)
        : typeof existingData.accountCreationPauseReason === 'string'
          ? existingData.accountCreationPauseReason.slice(0, 240)
          : '';
    const nextBannedWordsMode =
      normalizedPatch.bannedWordsMode !== undefined
        ? normalizeBannedWordsMode(normalizedPatch.bannedWordsMode)
        : normalizeBannedWordsMode(existingData.bannedWordsMode);
    const nextBannedWords =
      normalizedPatch.bannedWords !== undefined
        ? normalizeBannedWordsList(normalizedPatch.bannedWords)
        : normalizeBannedWordsList(existingData.bannedWords);

    const payloadBase: PlatformFeatureConfig = {
      configId: 'global',
      allowUserOnboarding: nextAllowOnboarding,
      accountCreationPaused: nextPaused,
      accountCreationPausedUntil: nextPaused ? nextPausedUntil : 0,
      accountCreationPauseReason: nextPaused ? nextPauseReason : '',
      bannedWordsMode: nextBannedWordsMode,
      bannedWords: nextBannedWords,
      updatedAtMs: nowMs,
      updatedBy: (actorName || 'Admin').slice(0, 80),
      updatedByUid: currentUser.uid,
    };

    const createdAtValue =
      existing.exists() && existingData?.createdAt
        ? existingData.createdAt
        : serverTimestamp();
    await setDoc(ref, {
      ...payloadBase,
      createdAt: createdAtValue,
      updatedAt: serverTimestamp(),
    });
    saveCachedPlatformConfig(payloadBase);
    return payloadBase;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformConfig/global');
  }
}

export function subscribeAllPersonalAccountsFirestore(
  onUpdate: (accountsByUid: Record<string, PersonalEloAccount>) => void
): Unsubscribe {
  const colRef = collection(db, 'personalAccounts');
  return onSnapshot(
    colRef,
    (snap) => {
      const map: Record<string, PersonalEloAccount> = {};
      snap.docs.forEach((d) => {
        const acc = normalizePersonalAccountDoc(d.data() as Record<string, any>);
        if (acc.uid) {
          map[acc.uid] = acc;
        }
      });
      onUpdate(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'personalAccounts');
      } catch {
        onUpdate({});
      }
    }
  );
}

export async function checkChessUsernameAvailability(
  chessUsername: string,
  currentUid?: string
): Promise<{ available: boolean; reason?: string; ownerUid?: string }> {
  const clean = sanitizeChessUsername(chessUsername);
  if (!clean || clean.length < 2) {
    return {
      available: false,
      reason: 'Pseudo Chess.com invalide (2 caractères minimum).',
    };
  }
  if (clean === RESERVED_ADMIN_CHESS_USERNAME) {
    return {
      available: false,
      reason:
        'Le compte Chess.com @alpharomeo1500 est réservé exclusivement à l’administrateur.',
    };
  }

  try {
    const claimSnap = await getDoc(doc(db, 'chessUsernames', clean));
    if (claimSnap.exists()) {
      const data = claimSnap.data() as Record<string, any>;
      const ownerUid = String(data.ownerUid || '');
      if (ownerUid && ownerUid !== currentUid) {
        return {
          available: false,
          ownerUid,
          reason: `Ce compte Chess.com (@${clean}) est déjà associé à un autre utilisateur. Demandez à l’administrateur de le délier pour pouvoir l’utiliser.`,
        };
      }
    }
    return { available: true };
  } catch (error: any) {
    return {
      available: false,
      reason:
        error?.message ||
        'Impossible de vérifier la disponibilité de ce compte Chess.com pour le moment.',
    };
  }
}

export function subscribePersonalAccountFirestore(
  uid: string,
  onUpdate: (account: PersonalEloAccount | null, loaded: boolean) => void
): Unsubscribe {
  if (!uid) {
    onUpdate(null, true);
    return () => {};
  }
  const ref = doc(db, 'personalAccounts', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        saveCachedPersonalAccount(uid, null);
        onUpdate(null, true);
        return;
      }
      const acc = normalizePersonalAccountDoc(snap.data() as Record<string, any>);
      saveCachedPersonalAccount(uid, acc);
      onUpdate(acc, true);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `personalAccounts/${uid}`);
      } catch {
        onUpdate(getCachedPersonalAccount(uid), true);
      }
    }
  );
}

export function subscribePersonalDailyRecordsFirestore(
  uid: string,
  onUpdate: (records: SyncRecord[]) => void
): Unsubscribe {
  if (!uid) {
    onUpdate([]);
    return () => {};
  }
  const colRef = collection(db, 'personalAccounts', uid, 'dailyRecords');
  const q = query(colRef, orderBy('dayKey', 'asc'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizePersonalDailyRecordDoc(d.data() as Record<string, any>)
      );
      list.sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      saveCachedPersonalHistory(uid, list);
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `personalAccounts/${uid}/dailyRecords`
        );
      } catch {
        onUpdate(getCachedPersonalHistory(uid));
      }
    }
  );
}

export async function createPersonalAccountWithInitialSync(params: {
  uid: string;
  email: string;
  platform?: ChessPlatform;
  chessUsername: string;
  chessAvatarUrl?: string;
  stats?: ChessComStatsResponse | null;
  selectedMode: 'auto' | GameMode;
  startElo: number;
  targetElo: number;
  startDate?: string;
  targetDate: string;
  milestoneStep?: number;
  trajectoryModel?: TrajectoryModel;
  autoSyncMinutes?: number;
  isAdminOverride?: boolean;
}): Promise<{ account: PersonalEloAccount; initialHistory: SyncRecord[] }> {
  const cleanUsername = sanitizeChessUsername(params.chessUsername);
  if (!cleanUsername || cleanUsername.length < 2) {
    throw new Error('Pseudo Chess.com invalide.');
  }
  if (cleanUsername === RESERVED_ADMIN_CHESS_USERNAME) {
    throw new Error(
      'Le compte Chess.com @alpharomeo1500 est réservé exclusivement à l’administrateur.'
    );
  }

  const nowIso = new Date().toISOString();
  const todayKey = resolveParisDayKey(nowIso);
  const bullet = params.stats?.chess_bullet?.last?.rating ?? null;
  const blitz = params.stats?.chess_blitz?.last?.rating ?? null;
  const rapid = params.stats?.chess_rapid?.last?.rating ?? null;
  const puzzles = params.stats?.tactics?.highest?.rating ?? null;

  const { bestRating, bestMode } = resolveBestFromRatings(
    { bullet, blitz, rapid },
    params.selectedMode
  );

  const safeStartElo = Math.max(
    0,
    Math.min(4000, Math.round(params.startElo || bestRating || 800))
  );
  const safeTargetElo = Math.max(100, Math.min(4000, Math.round(params.targetElo || 2000)));
  const cleanAvatar = sanitizeAvatarForFirestore(params.chessAvatarUrl);

  const accountRef = doc(db, 'personalAccounts', params.uid);
  const recordRef = doc(db, 'personalAccounts', params.uid, 'dailyRecords', todayKey);
  const claimRef = doc(db, 'chessUsernames', cleanUsername);

  const [existingAcc, existingClaimSnap] = await Promise.all([
    getDoc(accountRef),
    getDoc(claimRef),
  ]);

  if (existingClaimSnap.exists()) {
    const claimOwnerUid = String(existingClaimSnap.data()?.ownerUid || '');
    if (claimOwnerUid && claimOwnerUid !== params.uid) {
      throw new Error(
        `Le compte Chess.com @${cleanUsername} est déjà associé à un autre compte. Demandez à l’administrateur de le délier d’abord.`
      );
    }
  }

  const existingData = existingAcc.exists() ? (existingAcc.data() as Record<string, any>) : null;
  const oldUsername = existingData?.chessUsername
    ? sanitizeChessUsername(String(existingData.chessUsername))
    : '';
  if (oldUsername && oldUsername !== cleanUsername && !params.isAdminOverride) {
    throw new Error(
      `Votre compte Google est déjà lié à @${oldUsername}. Seul l’administrateur peut délier ce compte.`
    );
  }

  const existingRecordsCount = Number(existingData?.recordsCount) || 0;
  const effectiveStartDate =
    params.startDate && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate)
      ? params.startDate
      : existingData?.startDate && typeof existingData.startDate === 'string' && existingData.startDate.length === 10
        ? existingData.startDate
        : todayKey;

  const effectiveMilestoneStep = sanitizeMilestoneStep(
    params.milestoneStep ?? existingData?.milestoneStep
  );
  const effectiveTrajectoryModel: TrajectoryModel =
    params.trajectoryModel === 'milestones' || params.trajectoryModel === 'custom'
      ? params.trajectoryModel
      : params.trajectoryModel === 'linear'
        ? 'linear'
        : existingData?.trajectoryModel === 'milestones' || existingData?.trajectoryModel === 'custom'
          ? existingData.trajectoryModel
          : 'linear';
  const effectiveAutoSyncMinutes =
    typeof params.autoSyncMinutes === 'number' && params.autoSyncMinutes >= 0
      ? Math.min(1440, Math.round(params.autoSyncMinutes))
      : typeof existingData?.autoSyncMinutes === 'number'
        ? existingData.autoSyncMinutes
        : 10;

  const initialRecord: SyncRecord = {
    id: `pers_${todayKey}_${Date.now()}`,
    username: cleanUsername,
    timestamp: nowIso,
    bullet,
    blitz,
    rapid,
    puzzles,
    puzzlesConfirmed: typeof puzzles === 'number' && puzzles > 0,
    puzzlesUpdatedAt: typeof puzzles === 'number' && puzzles > 0 ? nowIso : null,
    bestRating: bestRating || safeStartElo,
    bestMode,
    source: 'API Chess.com directe',
    note: 'Initialisation du profil personnel',
  };

  const account: PersonalEloAccount = {
    uid: params.uid,
    email: params.email.trim().slice(0, 160),
    platform: params.platform === 'lichess' ? 'lichess' : 'chesscom',
    chessUsername: cleanUsername,
    chessAvatarUrl: cleanAvatar,
    selectedMode: params.selectedMode,
    startElo: safeStartElo,
    targetElo: safeTargetElo,
    startDate: effectiveStartDate,
    targetDate: params.targetDate,
    milestoneStep: effectiveMilestoneStep,
    trajectoryModel: effectiveTrajectoryModel,
    autoSyncMinutes: effectiveAutoSyncMinutes,
    ...(typeof bullet === 'number' ? { bullet } : {}),
    ...(typeof blitz === 'number' ? { blitz } : {}),
    ...(typeof rapid === 'number' ? { rapid } : {}),
    ...(typeof puzzles === 'number' ? { puzzles } : {}),
    bestRating: bestRating || safeStartElo,
    bestMode,
    recordsCount: Math.max(1, existingRecordsCount),
    onboardingCompleted: true,
    onboardingCompletedAt: Date.now(),
    lastSyncedAt: nowIso,
  };

  try {
    const accCreatedAt = existingData?.createdAt ? existingData.createdAt : serverTimestamp();
    const batch = writeBatch(db);

    batch.set(accountRef, {
      ...account,
      createdAt: accCreatedAt,
      updatedAt: serverTimestamp(),
    });

    if (oldUsername && oldUsername !== cleanUsername && params.isAdminOverride) {
      batch.delete(doc(db, 'chessUsernames', oldUsername));
    }

    if (!existingClaimSnap.exists() || params.isAdminOverride) {
      const claimCreatedAt =
        existingClaimSnap.exists() && existingClaimSnap.data()?.createdAt
          ? existingClaimSnap.data().createdAt
          : serverTimestamp();
      batch.set(claimRef, {
        chessUsername: cleanUsername,
        platform: 'chesscom',
        ownerUid: params.uid,
        linkedAtMs: Date.now(),
        createdAt: claimCreatedAt,
        updatedAt: serverTimestamp(),
      });
    }

    const recordPayload: Record<string, any> = {
      ownerUid: params.uid,
      recordId: initialRecord.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80),
      username: cleanUsername,
      dayKey: todayKey,
      timestamp: nowIso,
      bestRating: initialRecord.bestRating,
      bestMode: initialRecord.bestMode,
      source: initialRecord.source,
      note: initialRecord.note || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof bullet === 'number') recordPayload.bullet = bullet;
    if (typeof blitz === 'number') recordPayload.blitz = blitz;
    if (typeof rapid === 'number') recordPayload.rapid = rapid;
    if (typeof puzzles === 'number') {
      recordPayload.puzzles = puzzles;
      recordPayload.puzzlesConfirmed = true;
      recordPayload.puzzlesUpdatedAt = nowIso;
    }

    batch.set(recordRef, recordPayload);
    await batch.commit();

    saveCachedPersonalAccount(params.uid, account);
    saveCachedPersonalHistory(params.uid, [initialRecord]);
    return { account, initialHistory: [initialRecord] };
  } catch (error: any) {
    if (
      error?.code === 'permission-denied' ||
      String(error?.message || '').toLowerCase().includes('permission')
    ) {
      throw new Error(
        "Impossible de créer ou lier cet espace : la création de comptes est temporairement suspendue ou ce pseudo Chess.com est déjà utilisé."
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `personalAccounts/${params.uid}`);
  }
}

export async function updatePersonalAccountSettings(
  targetUid: string,
  currentAccount: PersonalEloAccount,
  patch: Partial<
    Pick<
      PersonalEloAccount,
      | 'platform'
      | 'chessUsername'
      | 'chessAvatarUrl'
      | 'selectedMode'
      | 'startElo'
      | 'targetElo'
      | 'startDate'
      | 'targetDate'
      | 'milestoneStep'
      | 'trajectoryModel'
      | 'autoSyncMinutes'
      | 'onboardingCompleted'
    >
  >
): Promise<PersonalEloAccount> {
  const cleanUsername = patch.chessUsername
    ? sanitizeChessUsername(patch.chessUsername)
    : currentAccount.chessUsername;
  const merged: PersonalEloAccount = {
    ...currentAccount,
    ...patch,
    platform: patch.platform === 'lichess' ? 'lichess' : patch.platform === 'chesscom' ? 'chesscom' : currentAccount.platform,
    chessUsername: cleanUsername || currentAccount.chessUsername,
    chessAvatarUrl:
      patch.chessAvatarUrl !== undefined
        ? sanitizeAvatarForFirestore(patch.chessAvatarUrl)
        : currentAccount.chessAvatarUrl,
    startElo:
      patch.startElo !== undefined
        ? Math.max(0, Math.min(4000, Math.round(Number(patch.startElo) || 0)))
        : currentAccount.startElo,
    targetElo:
      patch.targetElo !== undefined
        ? Math.max(100, Math.min(4000, Math.round(Number(patch.targetElo) || 2000)))
        : currentAccount.targetElo,
    milestoneStep: sanitizeMilestoneStep(patch.milestoneStep ?? currentAccount.milestoneStep),
    autoSyncMinutes:
      patch.autoSyncMinutes !== undefined
        ? Math.max(0, Math.min(1440, Math.round(Number(patch.autoSyncMinutes) || 0)))
        : currentAccount.autoSyncMinutes,
    onboardingCompleted:
      patch.onboardingCompleted !== undefined
        ? Boolean(patch.onboardingCompleted)
        : currentAccount.onboardingCompleted,
  };

  const ref = doc(db, 'personalAccounts', targetUid);
  try {
    const snap = await getDoc(ref);
    const createdAtValue =
      snap.exists() && snap.data()?.createdAt ? snap.data().createdAt : serverTimestamp();
    await setDoc(ref, {
      ...merged,
      createdAt: createdAtValue,
      updatedAt: serverTimestamp(),
    });
    saveCachedPersonalAccount(targetUid, merged);
    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `personalAccounts/${targetUid}`);
  }
}

export async function savePersonalSyncHistoryExact(
  targetUid: string,
  account: PersonalEloAccount,
  nextHistory: SyncRecord[],
  extraPatch?: Partial<Pick<PersonalEloAccount, 'chessAvatarUrl' | 'lastSyncedAt'>>
): Promise<{ account: PersonalEloAccount; history: SyncRecord[] }> {
  const byDay = new Map<string, SyncRecord>();
  for (const rec of nextHistory) {
    const dayKey = resolveParisDayKey(rec.timestamp);
    byDay.set(dayKey, {
      ...rec,
      username: rec.username || account.chessUsername,
    });
  }

  const normalizedHistory = Array.from(byDay.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([, rec]) => rec);

  const latest = normalizedHistory[0];
  const latestSummary = latest
    ? resolveBestFromRatings(
        {
          bullet: latest.bullet ?? null,
          blitz: latest.blitz ?? null,
          rapid: latest.rapid ?? null,
        },
        account.selectedMode
      )
    : { bestRating: account.bestRating, bestMode: account.bestMode };

  const updatedAccount: PersonalEloAccount = {
    ...account,
    ...(extraPatch || {}),
    bullet: typeof latest?.bullet === 'number' ? latest.bullet : undefined,
    blitz: typeof latest?.blitz === 'number' ? latest.blitz : undefined,
    rapid: typeof latest?.rapid === 'number' ? latest.rapid : undefined,
    puzzles: typeof latest?.puzzles === 'number' ? latest.puzzles : undefined,
    bestRating: latestSummary.bestRating || latest?.bestRating || account.bestRating,
    bestMode: latestSummary.bestMode || account.bestMode,
    recordsCount: normalizedHistory.length,
  };

  const accountRef = doc(db, 'personalAccounts', targetUid);
  const colRef = collection(db, 'personalAccounts', targetUid, 'dailyRecords');

  try {
    const [accSnap, existingSnap] = await Promise.all([
      getDoc(accountRef),
      getDocs(colRef),
    ]);
    const existingCreatedMap = new Map<string, Timestamp>();
    existingSnap.docs.forEach((d) => {
      const c = d.data()?.createdAt;
      if (c) existingCreatedMap.set(d.id, c);
    });

    const keepKeys = new Set(Array.from(byDay.keys()));
    let batch = writeBatch(db);
    let opCount = 0;

    const flushIfNeeded = async () => {
      if (opCount >= 420) {
        await batch.commit();
        batch = writeBatch(db);
        opCount = 0;
      }
    };

    const accCreatedAt =
      accSnap.exists() && accSnap.data()?.createdAt
        ? accSnap.data().createdAt
        : serverTimestamp();

    const accountDocPayload: Record<string, any> = {
      uid: updatedAccount.uid,
      email: updatedAccount.email,
      platform: updatedAccount.platform,
      chessUsername: updatedAccount.chessUsername,
      chessAvatarUrl: sanitizeAvatarForFirestore(updatedAccount.chessAvatarUrl),
      selectedMode: updatedAccount.selectedMode,
      startElo: updatedAccount.startElo,
      targetElo: updatedAccount.targetElo,
      startDate: updatedAccount.startDate,
      targetDate: updatedAccount.targetDate,
      milestoneStep: sanitizeMilestoneStep(updatedAccount.milestoneStep),
      trajectoryModel: updatedAccount.trajectoryModel,
      autoSyncMinutes: updatedAccount.autoSyncMinutes,
      bestRating: updatedAccount.bestRating,
      bestMode: updatedAccount.bestMode,
      recordsCount: updatedAccount.recordsCount,
      onboardingCompleted: updatedAccount.onboardingCompleted,
      onboardingCompletedAt: updatedAccount.onboardingCompletedAt,
      createdAt: accCreatedAt,
      updatedAt: serverTimestamp(),
    };
    if (typeof updatedAccount.bullet === 'number') accountDocPayload.bullet = updatedAccount.bullet;
    if (typeof updatedAccount.blitz === 'number') accountDocPayload.blitz = updatedAccount.blitz;
    if (typeof updatedAccount.rapid === 'number') accountDocPayload.rapid = updatedAccount.rapid;
    if (typeof updatedAccount.puzzles === 'number') accountDocPayload.puzzles = updatedAccount.puzzles;
    if (updatedAccount.lastSyncedAt) accountDocPayload.lastSyncedAt = updatedAccount.lastSyncedAt;

    batch.set(accountRef, accountDocPayload);
    opCount += 1;

    // Delete removed days
    for (const d of existingSnap.docs) {
      if (!keepKeys.has(d.id)) {
        batch.delete(d.ref);
        opCount += 1;
        await flushIfNeeded();
      }
    }

    // Upsert kept/edited days
    for (const [dayKey, rec] of byDay.entries()) {
      const recRef = doc(db, 'personalAccounts', targetUid, 'dailyRecords', dayKey);
      const best = resolveBestFromRatings(
        { bullet: rec.bullet, blitz: rec.blitz, rapid: rec.rapid },
        account.selectedMode
      );
      const recPayload: Record<string, any> = {
        ownerUid: targetUid,
        recordId: (rec.id || `rec_${dayKey}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80),
        username: account.chessUsername,
        dayKey,
        timestamp: rec.timestamp,
        bestRating: rec.bestRating || best.bestRating,
        bestMode: rec.bestMode || best.bestMode,
        source: (rec.source || 'Saisie manuelle').slice(0, 64),
        createdAt: existingCreatedMap.get(dayKey) || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (typeof rec.bullet === 'number') recPayload.bullet = rec.bullet;
      if (typeof rec.blitz === 'number') recPayload.blitz = rec.blitz;
      if (typeof rec.rapid === 'number') recPayload.rapid = rec.rapid;
      if (typeof rec.puzzles === 'number') recPayload.puzzles = rec.puzzles;
      if (typeof rec.puzzlesConfirmed === 'boolean') recPayload.puzzlesConfirmed = rec.puzzlesConfirmed;
      if (typeof rec.puzzlesUpdatedAt === 'string') recPayload.puzzlesUpdatedAt = rec.puzzlesUpdatedAt;
      if (typeof rec.note === 'string' && rec.note.trim()) recPayload.note = rec.note.trim().slice(0, 240);

      batch.set(recRef, recPayload);
      opCount += 1;
      await flushIfNeeded();
    }

    if (opCount > 0) {
      await batch.commit();
    }

    saveCachedPersonalAccount(targetUid, updatedAccount);
    saveCachedPersonalHistory(targetUid, normalizedHistory);
    return { account: updatedAccount, history: normalizedHistory };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `personalAccounts/${targetUid}/dailyRecords`
    );
  }
}

export async function syncPersonalAccountFromChessCom(
  account: PersonalEloAccount,
  existingHistory: SyncRecord[]
): Promise<{
  success: boolean;
  error?: string;
  account?: PersonalEloAccount;
  history?: SyncRecord[];
  stats?: ChessComStatsResponse;
  profile?: ChessComProfileResponse;
}> {
  const res = await fetchChessComData(account.chessUsername);
  if (!res.success || !res.stats) {
    return {
      success: false,
      error: res.error || 'Impossible de récupérer le profil Chess.com.',
    };
  }

  const nowIso = res.timestamp || new Date().toISOString();
  const todayKey = resolveParisDayKey(nowIso);
  const bullet = res.stats.chess_bullet?.last?.rating ?? null;
  const blitz = res.stats.chess_blitz?.last?.rating ?? null;
  const rapid = res.stats.chess_rapid?.last?.rating ?? null;
  const { bestRating, bestMode } = resolveBestFromRatings(
    { bullet, blitz, rapid },
    account.selectedMode
  );

  const existingToday = existingHistory.find(
    (r) => normalizeParisDayKey(r.timestamp) === todayKey
  );
  const newToday: SyncRecord = {
    id: existingToday?.id || `pers_${todayKey}_${Date.now()}`,
    username: account.chessUsername,
    timestamp: nowIso,
    bullet,
    blitz,
    rapid,
    puzzles: existingToday?.puzzles ?? res.stats.tactics?.highest?.rating ?? null,
    puzzlesConfirmed: existingToday?.puzzlesConfirmed ?? Boolean(res.stats.tactics?.highest?.rating),
    puzzlesUpdatedAt: existingToday?.puzzlesUpdatedAt ?? nowIso,
    bestRating: bestRating || existingToday?.bestRating || account.startElo,
    bestMode,
    source: res.source,
    note: existingToday?.note,
  };

  const mergedHistory = [
    ...existingHistory.filter((r) => normalizeParisDayKey(r.timestamp) !== todayKey),
    newToday,
  ].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const cleanAvatar = res.profile?.avatar
    ? sanitizeAvatarForFirestore(res.profile.avatar)
    : account.chessAvatarUrl;

  const saved = await savePersonalSyncHistoryExact(account.uid, account, mergedHistory, {
    chessAvatarUrl: cleanAvatar,
    lastSyncedAt: nowIso,
  });

  return {
    success: true,
    account: saved.account,
    history: saved.history,
    stats: res.stats,
    profile: res.profile,
  };
}

export async function unlinkChessUsernameFromAccount(
  targetUid: string,
  currentAccount: PersonalEloAccount
): Promise<PersonalEloAccount> {
  if (!targetUid) {
    throw new Error('UID utilisateur manquant.');
  }

  const accountRef = doc(db, 'personalAccounts', targetUid);
  const unlinkedAccount: PersonalEloAccount = {
    ...currentAccount,
    chessUsername: '',
    chessAvatarUrl: '',
    onboardingCompleted: false,
  };

  try {
    const [accSnap, claimsSnap] = await Promise.all([
      getDoc(accountRef),
      getDocs(query(collection(db, 'chessUsernames'), where('ownerUid', '==', targetUid))).catch(
        () => null
      ),
    ]);

    const batch = writeBatch(db);
    const oldClean = sanitizeChessUsername(currentAccount.chessUsername || '');
    if (oldClean) {
      batch.delete(doc(db, 'chessUsernames', oldClean));
    }
    if (claimsSnap) {
      claimsSnap.docs.forEach((d) => {
        if (d.id !== oldClean) {
          batch.delete(d.ref);
        }
      });
    }

    const createdAtValue =
      accSnap.exists() && accSnap.data()?.createdAt ? accSnap.data().createdAt : serverTimestamp();
    const accountPayload: Record<string, any> = {
      uid: unlinkedAccount.uid,
      email: unlinkedAccount.email,
      platform: unlinkedAccount.platform,
      chessUsername: '',
      chessAvatarUrl: '',
      selectedMode: unlinkedAccount.selectedMode,
      startElo: unlinkedAccount.startElo,
      targetElo: unlinkedAccount.targetElo,
      startDate: unlinkedAccount.startDate,
      targetDate: unlinkedAccount.targetDate,
      milestoneStep: sanitizeMilestoneStep(unlinkedAccount.milestoneStep),
      trajectoryModel: unlinkedAccount.trajectoryModel,
      autoSyncMinutes: unlinkedAccount.autoSyncMinutes,
      bestRating: unlinkedAccount.bestRating,
      bestMode: unlinkedAccount.bestMode,
      recordsCount: unlinkedAccount.recordsCount,
      onboardingCompleted: false,
      onboardingCompletedAt: unlinkedAccount.onboardingCompletedAt,
      createdAt: createdAtValue,
      updatedAt: serverTimestamp(),
    };
    if (typeof unlinkedAccount.bullet === 'number') accountPayload.bullet = unlinkedAccount.bullet;
    if (typeof unlinkedAccount.blitz === 'number') accountPayload.blitz = unlinkedAccount.blitz;
    if (typeof unlinkedAccount.rapid === 'number') accountPayload.rapid = unlinkedAccount.rapid;
    if (typeof unlinkedAccount.puzzles === 'number') accountPayload.puzzles = unlinkedAccount.puzzles;
    if (unlinkedAccount.lastSyncedAt) accountPayload.lastSyncedAt = unlinkedAccount.lastSyncedAt;

    batch.set(accountRef, accountPayload);
    await batch.commit();

    saveCachedPersonalAccount(targetUid, unlinkedAccount);
    return unlinkedAccount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `personalAccounts/${targetUid}`);
  }
}

export async function adminSwitchPersonalChessAccount(params: {
  targetUid: string;
  currentAccount: PersonalEloAccount;
  newChessUsername: string;
  syncRatingsToGoals?: boolean;
}): Promise<{
  account: PersonalEloAccount;
  stats: ChessComStatsResponse;
  profile?: ChessComProfileResponse;
}> {
  if (!params.targetUid) {
    throw new Error('UID utilisateur manquant.');
  }
  const cleanNew = sanitizeChessUsername(params.newChessUsername);
  if (!cleanNew || cleanNew.length < 2) {
    throw new Error('Pseudo Chess.com invalide (2 caractères minimum).');
  }
  if (cleanNew === RESERVED_ADMIN_CHESS_USERNAME) {
    throw new Error(
      'Le compte Chess.com @alpharomeo1500 est réservé exclusivement à l’administrateur.'
    );
  }

  const res = await fetchChessComData(cleanNew);
  if (!res.success || !res.stats) {
    throw new Error(res.error || `Profil Chess.com "${cleanNew}" introuvable.`);
  }

  const resolvedUsername = sanitizeChessUsername(res.profile?.username || cleanNew) || cleanNew;
  const avail = await checkChessUsernameAvailability(resolvedUsername, params.targetUid);
  if (!avail.available) {
    throw new Error(
      avail.reason || `@${resolvedUsername} est déjà associé à un autre compte.`
    );
  }

  const nowIso = res.timestamp || new Date().toISOString();
  const todayKey = resolveParisDayKey(nowIso);
  const bullet = res.stats.chess_bullet?.last?.rating ?? null;
  const blitz = res.stats.chess_blitz?.last?.rating ?? null;
  const rapid = res.stats.chess_rapid?.last?.rating ?? null;
  const puzzles = res.stats.tactics?.highest?.rating ?? null;
  const { bestRating, bestMode } = resolveBestFromRatings(
    { bullet, blitz, rapid },
    params.currentAccount.selectedMode
  );

  const cleanAvatar = res.profile?.avatar
    ? sanitizeAvatarForFirestore(res.profile.avatar)
    : params.currentAccount.chessAvatarUrl;

  const accountRef = doc(db, 'personalAccounts', params.targetUid);
  const claimRef = doc(db, 'chessUsernames', resolvedUsername);
  const todayRecordRef = doc(db, 'personalAccounts', params.targetUid, 'dailyRecords', todayKey);

  try {
    const [accSnap, claimSnap, claimsSnap] = await Promise.all([
      getDoc(accountRef),
      getDoc(claimRef),
      getDocs(
        query(collection(db, 'chessUsernames'), where('ownerUid', '==', params.targetUid))
      ).catch(() => null),
    ]);

    const batch = writeBatch(db);
    const oldClean = sanitizeChessUsername(params.currentAccount.chessUsername || '');
    if (oldClean && oldClean !== resolvedUsername) {
      batch.delete(doc(db, 'chessUsernames', oldClean));
    }
    if (claimsSnap) {
      claimsSnap.docs.forEach((d) => {
        if (d.id !== resolvedUsername) {
          batch.delete(d.ref);
        }
      });
    }

    const claimCreatedAt =
      claimSnap.exists() && claimSnap.data()?.createdAt
        ? claimSnap.data().createdAt
        : serverTimestamp();
    batch.set(claimRef, {
      chessUsername: resolvedUsername,
      platform: 'chesscom',
      ownerUid: params.targetUid,
      linkedAtMs: Date.now(),
      createdAt: claimCreatedAt,
      updatedAt: serverTimestamp(),
    });

    const nextStartElo =
      params.syncRatingsToGoals && bestRating > 0 ? bestRating : params.currentAccount.startElo;

    const updatedAccount: PersonalEloAccount = {
      ...params.currentAccount,
      platform: 'chesscom',
      chessUsername: resolvedUsername,
      chessAvatarUrl: cleanAvatar,
      startElo: nextStartElo,
      milestoneStep: sanitizeMilestoneStep(params.currentAccount.milestoneStep),
      ...(typeof bullet === 'number' ? { bullet } : {}),
      ...(typeof blitz === 'number' ? { blitz } : {}),
      ...(typeof rapid === 'number' ? { rapid } : {}),
      ...(typeof puzzles === 'number' ? { puzzles } : {}),
      bestRating: bestRating || nextStartElo || params.currentAccount.bestRating,
      bestMode,
      recordsCount: Math.max(1, params.currentAccount.recordsCount || 0),
      onboardingCompleted: true,
      lastSyncedAt: nowIso,
    };

    const accCreatedAt =
      accSnap.exists() && accSnap.data()?.createdAt ? accSnap.data().createdAt : serverTimestamp();
    const accountPayload: Record<string, any> = {
      uid: updatedAccount.uid,
      email: updatedAccount.email,
      platform: updatedAccount.platform,
      chessUsername: updatedAccount.chessUsername,
      chessAvatarUrl: updatedAccount.chessAvatarUrl,
      selectedMode: updatedAccount.selectedMode,
      startElo: updatedAccount.startElo,
      targetElo: updatedAccount.targetElo,
      startDate: updatedAccount.startDate,
      targetDate: updatedAccount.targetDate,
      milestoneStep: updatedAccount.milestoneStep,
      trajectoryModel: updatedAccount.trajectoryModel,
      autoSyncMinutes: updatedAccount.autoSyncMinutes,
      bestRating: updatedAccount.bestRating,
      bestMode: updatedAccount.bestMode,
      recordsCount: updatedAccount.recordsCount,
      onboardingCompleted: true,
      onboardingCompletedAt: updatedAccount.onboardingCompletedAt || Date.now(),
      lastSyncedAt: nowIso,
      createdAt: accCreatedAt,
      updatedAt: serverTimestamp(),
    };
    if (typeof bullet === 'number') accountPayload.bullet = bullet;
    if (typeof blitz === 'number') accountPayload.blitz = blitz;
    if (typeof rapid === 'number') accountPayload.rapid = rapid;
    if (typeof puzzles === 'number') accountPayload.puzzles = puzzles;

    batch.set(accountRef, accountPayload);

    const recPayload: Record<string, any> = {
      ownerUid: params.targetUid,
      recordId: `pers_${todayKey}_${Date.now()}`.slice(0, 80),
      username: resolvedUsername,
      dayKey: todayKey,
      timestamp: nowIso,
      bestRating: updatedAccount.bestRating,
      bestMode,
      source: res.source || 'API Chess.com directe',
      note: `Remplacement compte Chess.com → @${resolvedUsername}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof bullet === 'number') recPayload.bullet = bullet;
    if (typeof blitz === 'number') recPayload.blitz = blitz;
    if (typeof rapid === 'number') recPayload.rapid = rapid;
    if (typeof puzzles === 'number') {
      recPayload.puzzles = puzzles;
      recPayload.puzzlesConfirmed = true;
      recPayload.puzzlesUpdatedAt = nowIso;
    }

    batch.set(todayRecordRef, recPayload);
    await batch.commit();

    saveCachedPersonalAccount(params.targetUid, updatedAccount);
    return { account: updatedAccount, stats: res.stats, profile: res.profile };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `personalAccounts/${params.targetUid}`);
  }
}

export async function resetPersonalAccountFirestore(targetUid: string): Promise<void> {
  if (!targetUid) return;
  try {
    const accountRef = doc(db, 'personalAccounts', targetUid);
    const colRef = collection(db, 'personalAccounts', targetUid, 'dailyRecords');
    const [accSnap, docsSnap, claimsSnap] = await Promise.all([
      getDoc(accountRef).catch(() => null),
      getDocs(colRef),
      getDocs(query(collection(db, 'chessUsernames'), where('ownerUid', '==', targetUid))).catch(
        () => null
      ),
    ]);

    let batch = writeBatch(db);
    let count = 0;
    for (const d of docsSnap.docs) {
      batch.delete(d.ref);
      count += 1;
      if (count >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    }

    const linkedUsername = accSnap?.exists()
      ? sanitizeChessUsername(String(accSnap.data()?.chessUsername || ''))
      : '';
    if (linkedUsername) {
      batch.delete(doc(db, 'chessUsernames', linkedUsername));
      count += 1;
    }
    if (claimsSnap) {
      for (const c of claimsSnap.docs) {
        if (c.id !== linkedUsername) {
          batch.delete(c.ref);
          count += 1;
        }
      }
    }

    batch.delete(accountRef);
    await batch.commit();

    saveCachedPersonalAccount(targetUid, null);
    saveCachedPersonalHistory(targetUid, []);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `personalAccounts/${targetUid}`);
  }
}
