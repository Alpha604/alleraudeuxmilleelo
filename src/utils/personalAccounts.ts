/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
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
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AppSettings,
  AppTheme,
  ChessComProfileResponse,
  ChessComStatsResponse,
  GameMode,
  PersonalEloAccount,
  PlatformFeatureConfig,
  SyncRecord,
} from '../types/chess';
import { fetchChessComData } from './chessApi';
import { normalizeParisDayKey } from './storage';

const PLATFORM_CONFIG_CACHE_KEY = 'roadto2000_platform_config_v1';
const PERSONAL_ACCOUNT_CACHE_PREFIX = 'roadto2000_personal_profile_';
const PERSONAL_HISTORY_CACHE_PREFIX = 'roadto2000_personal_history_';

export const DEFAULT_PLATFORM_CONFIG: PlatformFeatureConfig = {
  configId: 'global',
  allowUserOnboarding: true,
  updatedAtMs: 0,
  updatedBy: 'Système',
  updatedByUid: 'system',
};

export function getCachedPlatformConfig(): PlatformFeatureConfig {
  try {
    const raw = localStorage.getItem(PLATFORM_CONFIG_CACHE_KEY);
    if (!raw) return DEFAULT_PLATFORM_CONFIG;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.allowUserOnboarding === 'boolean') {
      return {
        configId: 'global',
        allowUserOnboarding: parsed.allowUserOnboarding,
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
    if (parsed && parsed.uid === uid && parsed.chessUsername) {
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

export async function savePlatformConfigFirestore(
  allowUserOnboarding: boolean,
  actorName: string
): Promise<PlatformFeatureConfig> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentification Firebase requise pour modifier les paramètres globaux.');
  }
  const ref = doc(db, 'platformConfig', 'global');
  const nowMs = Date.now();
  const payloadBase: PlatformFeatureConfig = {
    configId: 'global',
    allowUserOnboarding: Boolean(allowUserOnboarding),
    updatedAtMs: nowMs,
    updatedBy: (actorName || 'Admin').slice(0, 80),
    updatedByUid: currentUser.uid,
  };

  try {
    const existing = await getDoc(ref);
    const createdAtValue =
      existing.exists() && existing.data()?.createdAt
        ? existing.data().createdAt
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
  chessUsername: string;
  chessAvatarUrl?: string;
  stats?: ChessComStatsResponse | null;
  selectedMode: 'auto' | GameMode;
  startElo: number;
  targetElo: number;
  targetDate: string;
}): Promise<{ account: PersonalEloAccount; initialHistory: SyncRecord[] }> {
  const cleanUsername = sanitizeChessUsername(params.chessUsername);
  if (!cleanUsername || cleanUsername.length < 2) {
    throw new Error('Pseudo Chess.com invalide.');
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
    platform: 'chesscom',
    chessUsername: cleanUsername,
    chessAvatarUrl: cleanAvatar,
    selectedMode: params.selectedMode,
    startElo: safeStartElo,
    targetElo: safeTargetElo,
    startDate: todayKey,
    targetDate: params.targetDate,
    trajectoryModel: 'linear',
    autoSyncMinutes: 10,
    ...(typeof bullet === 'number' ? { bullet } : {}),
    ...(typeof blitz === 'number' ? { blitz } : {}),
    ...(typeof rapid === 'number' ? { rapid } : {}),
    ...(typeof puzzles === 'number' ? { puzzles } : {}),
    bestRating: bestRating || safeStartElo,
    bestMode,
    recordsCount: 1,
    onboardingCompleted: true,
    onboardingCompletedAt: Date.now(),
    lastSyncedAt: nowIso,
  };

  const accountRef = doc(db, 'personalAccounts', params.uid);
  const recordRef = doc(db, 'personalAccounts', params.uid, 'dailyRecords', todayKey);

  try {
    const existingAcc = await getDoc(accountRef);
    const accCreatedAt =
      existingAcc.exists() && existingAcc.data()?.createdAt
        ? existingAcc.data().createdAt
        : serverTimestamp();

    const batch = writeBatch(db);
    batch.set(accountRef, {
      ...account,
      createdAt: accCreatedAt,
      updatedAt: serverTimestamp(),
    });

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
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `personalAccounts/${params.uid}`);
  }
}

export async function updatePersonalAccountSettings(
  targetUid: string,
  currentAccount: PersonalEloAccount,
  patch: Partial<
    Pick<
      PersonalEloAccount,
      | 'chessUsername'
      | 'chessAvatarUrl'
      | 'selectedMode'
      | 'startElo'
      | 'targetElo'
      | 'startDate'
      | 'targetDate'
      | 'trajectoryModel'
      | 'autoSyncMinutes'
    >
  >
): Promise<PersonalEloAccount> {
  const cleanUsername = patch.chessUsername
    ? sanitizeChessUsername(patch.chessUsername)
    : currentAccount.chessUsername;
  const merged: PersonalEloAccount = {
    ...currentAccount,
    ...patch,
    chessUsername: cleanUsername || currentAccount.chessUsername,
    chessAvatarUrl:
      patch.chessAvatarUrl !== undefined
        ? sanitizeAvatarForFirestore(patch.chessAvatarUrl)
        : currentAccount.chessAvatarUrl,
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

export async function resetPersonalAccountFirestore(targetUid: string): Promise<void> {
  if (!targetUid) return;
  try {
    const colRef = collection(db, 'personalAccounts', targetUid, 'dailyRecords');
    const docsSnap = await getDocs(colRef);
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
    if (count > 0) {
      await batch.commit();
    }
    await deleteDoc(doc(db, 'personalAccounts', targetUid)).catch(() => {});
    saveCachedPersonalAccount(targetUid, null);
    saveCachedPersonalHistory(targetUid, []);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `personalAccounts/${targetUid}`);
  }
}
