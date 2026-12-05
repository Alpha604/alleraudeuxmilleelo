/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  isAuthorizedOwnerUser,
  waitForFirebaseAuthReady,
} from '../firebase';
import {
  GoogleAccountRecord,
  GoogleAccountRole,
  GoogleAccountStatus,
  GoogleAccountTagColor,
  SecurityControlState,
} from '../types/chess';
import {
  A2F_REVOKE_COOLDOWN_MS,
  applyGlobalA2fState,
} from './security';
import { detectDeviceCategory } from './siteActivity';
import { detectBrowserAndOs, getOrCreateVisitorId } from './visitors';

const GOOGLE_ONLINE_TTL_MS = 45 * 1000;
const VALID_TAG_COLORS: GoogleAccountTagColor[] = [
  'gold',
  'emerald',
  'sky',
  'purple',
  'rose',
  'neutral',
];

function isUsefulIp(ip?: string | null): boolean {
  if (!ip) return false;
  const clean = ip.trim();
  return (
    clean.length >= 7 &&
    clean !== 'Inconnue' &&
    clean !== '::1' &&
    clean !== '127.0.0.1' &&
    clean !== '::ffff:127.0.0.1'
  );
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function normalizeTagColor(val: unknown): GoogleAccountTagColor {
  if (typeof val === 'string' && (VALID_TAG_COLORS as string[]).includes(val)) {
    return val as GoogleAccountTagColor;
  }
  return 'neutral';
}

function normalizeStatus(val: unknown): GoogleAccountStatus {
  if (val === 'suspended' || val === 'blocked') return val;
  return 'active';
}

function normalizeRole(val: unknown): GoogleAccountRole {
  return val === 'owner' ? 'owner' : 'viewer';
}

function mapFirestoreGoogleAccount(id: string, d: Record<string, any>): GoogleAccountRecord {
  const now = Date.now();
  const lastSeenAt = typeof d.lastSeenAt === 'number' ? d.lastSeenAt : 0;
  const firstSeenAt = typeof d.firstSeenAt === 'number' ? d.firstSeenAt : lastSeenAt;
  return {
    uid: typeof d.uid === 'string' && d.uid ? d.uid : id,
    email: typeof d.email === 'string' ? d.email : '',
    googleDisplayName: typeof d.googleDisplayName === 'string' ? d.googleDisplayName : '',
    photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : '',
    role: normalizeRole(d.role),
    status: normalizeStatus(d.status),
    statusReason: typeof d.statusReason === 'string' ? d.statusReason : '',
    customName: typeof d.customName === 'string' ? d.customName : '',
    customTag: typeof d.customTag === 'string' ? d.customTag : '',
    tagColor: normalizeTagColor(d.tagColor),
    adminNote: typeof d.adminNote === 'string' ? d.adminNote : '',
    firstSeenAt,
    lastSeenAt,
    connectionCount: typeof d.connectionCount === 'number' ? d.connectionCount : 1,
    lastIp: typeof d.lastIp === 'string' && d.lastIp ? d.lastIp : 'Inconnue',
    ipHistory: Array.isArray(d.ipHistory) ? d.ipHistory.map((x) => String(x)).slice(-10) : [],
    lastDeviceType:
      d.lastDeviceType === 'mobile' || d.lastDeviceType === 'tablet' ? d.lastDeviceType : 'desktop',
    lastBrowser: typeof d.lastBrowser === 'string' && d.lastBrowser ? d.lastBrowser : 'Navigateur',
    lastOs: typeof d.lastOs === 'string' && d.lastOs ? d.lastOs : 'Inconnu',
    lastVisitorId: typeof d.lastVisitorId === 'string' ? d.lastVisitorId : '',
    lastOrigin: typeof d.lastOrigin === 'string' ? d.lastOrigin : '',
    isOnline: now - lastSeenAt <= GOOGLE_ONLINE_TTL_MS,
  };
}

export async function recordGoogleAccountConnection(params: {
  user: User;
  isOwner: boolean;
  ip?: string;
  countAsNewConnection?: boolean;
}): Promise<GoogleAccountRecord | null> {
  const { user, isOwner } = params;
  if (!user || !user.uid || !user.emailVerified || !user.email) return null;

  const now = Date.now();
  const deviceType = detectDeviceCategory();
  const { browser, os } = detectBrowserAndOs();
  const visitorId = getOrCreateVisitorId().slice(0, 64);
  const origin =
    typeof window !== 'undefined' && window.location?.host
      ? window.location.host.slice(0, 120)
      : '';
  const cleanIp = sanitizeText(params.ip || '', 64) || 'Inconnue';
  const cleanEmail = sanitizeText(user.email.toLowerCase(), 160);
  const cleanDisplayName = sanitizeText(user.displayName || cleanEmail.split('@')[0] || 'Utilisateur', 80);
  const cleanPhotoUrl = sanitizeText(user.photoURL || '', 320);

  const ref = doc(db, 'googleAccounts', user.uid);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const ipHistory = isUsefulIp(cleanIp) ? [cleanIp] : [];
      const payload = {
        uid: user.uid,
        email: cleanEmail,
        googleDisplayName: cleanDisplayName,
        photoUrl: cleanPhotoUrl,
        role: (isOwner ? 'owner' : 'viewer') as GoogleAccountRole,
        status: 'active' as GoogleAccountStatus,
        statusReason: '',
        customName: isOwner ? 'Propriétaire Admin' : '',
        customTag: isOwner ? 'Admin' : '',
        tagColor: (isOwner ? 'gold' : 'neutral') as GoogleAccountTagColor,
        adminNote: '',
        firstSeenAt: now,
        lastSeenAt: now,
        connectionCount: 1,
        lastIp: cleanIp,
        ipHistory,
        lastDeviceType: deviceType,
        lastBrowser: sanitizeText(browser, 40) || 'Navigateur',
        lastOs: sanitizeText(os, 40) || 'Inconnu',
        lastVisitorId: visitorId,
        lastOrigin: origin,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      // Non-owner creation rules require empty custom fields
      if (!isOwner) {
        payload.customName = '';
        payload.customTag = '';
        payload.tagColor = 'neutral';
      }
      await setDoc(ref, payload);
      return mapFirestoreGoogleAccount(user.uid, payload);
    }

    const existing = snap.data() || {};
    const prevLastSeen = typeof existing.lastSeenAt === 'number' ? existing.lastSeenAt : now;
    const returnedAfterGap = Boolean(params.countAsNewConnection) || now - prevLastSeen > 5 * 60 * 1000;
    const prevCount =
      typeof existing.connectionCount === 'number' && existing.connectionCount >= 1
        ? existing.connectionCount
        : 1;
    const ipSet = new Set<string>(
      Array.isArray(existing.ipHistory) ? existing.ipHistory.map((x: unknown) => String(x)) : []
    );
    if (isUsefulIp(cleanIp)) ipSet.add(cleanIp);
    const nextIpHistory = Array.from(ipSet).slice(-10);

    const bestIp =
      isUsefulIp(cleanIp)
        ? cleanIp
        : typeof existing.lastIp === 'string' && existing.lastIp
        ? existing.lastIp
        : 'Inconnue';

    const updatePayload: Record<string, any> = {
      googleDisplayName: cleanDisplayName,
      photoUrl: cleanPhotoUrl,
      lastSeenAt: now,
      connectionCount: Math.min(1000000, prevCount + (returnedAfterGap ? 1 : 0)),
      lastIp: bestIp,
      ipHistory: nextIpHistory,
      lastDeviceType: deviceType,
      lastBrowser: sanitizeText(browser, 40) || 'Navigateur',
      lastOs: sanitizeText(os, 40) || 'Inconnu',
      lastVisitorId: visitorId,
      lastOrigin: origin,
      updatedAt: serverTimestamp(),
    };
    if (isOwner && existing.role !== 'owner') {
      updatePayload.role = 'owner';
    }

    await updateDoc(ref, updatePayload);
    return mapFirestoreGoogleAccount(user.uid, { ...existing, ...updatePayload });
  } catch {
    return null;
  }
}

export function subscribeCurrentGoogleAccount(
  uid: string,
  onUpdate: (account: GoogleAccountRecord | null) => void
): Unsubscribe {
  if (!uid) return () => {};
  const ref = doc(db, 'googleAccounts', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapFirestoreGoogleAccount(snap.id, snap.data() || {}));
    },
    () => {}
  );
}

export function subscribeAllGoogleAccountsFirestore(params: {
  onUpdate: (accounts: GoogleAccountRecord[]) => void;
  onError?: (err: Error) => void;
}): () => void {
  let active = true;
  let unsub: Unsubscribe | null = null;

  waitForFirebaseAuthReady().then(async () => {
    if (!active) return;
    const isOwner = await isAuthorizedOwnerUser(auth.currentUser);
    if (!isOwner || !active) return;

    try {
      unsub = onSnapshot(
        collection(db, 'googleAccounts'),
        (snap) => {
          if (!active) return;
          const list: GoogleAccountRecord[] = [];
          snap.forEach((docSnap) => {
            list.push(mapFirestoreGoogleAccount(docSnap.id, docSnap.data() || {}));
          });
          list.sort((a, b) => {
            if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
            if (Boolean(a.isOnline) !== Boolean(b.isOnline)) return a.isOnline ? -1 : 1;
            return b.lastSeenAt - a.lastSeenAt;
          });
          params.onUpdate(list);
        },
        (err) => {
          if (active && params.onError) {
            params.onError(err instanceof Error ? err : new Error(String(err)));
          }
        }
      );
    } catch (err: any) {
      if (active && params.onError) {
        params.onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });

  return () => {
    active = false;
    if (unsub) unsub();
  };
}

export async function updateGoogleAccountAdminMeta(
  uid: string,
  patch: {
    customName?: string;
    customTag?: string;
    tagColor?: GoogleAccountTagColor;
    adminNote?: string;
    status?: GoogleAccountStatus;
    statusReason?: string;
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    await waitForFirebaseAuthReady();
    const isOwner = await isAuthorizedOwnerUser(auth.currentUser);
    if (!isOwner) {
      return { success: false, error: 'Authentification Google Propriétaire requise.' };
    }

    const ref = doc(db, 'googleAccounts', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return { success: false, error: 'Compte Google introuvable.' };
    }

    const existing = snap.data() || {};
    const isTargetOwner = existing.role === 'owner' || uid === auth.currentUser?.uid;

    const updatePayload: Record<string, any> = {
      updatedAt: serverTimestamp(),
    };

    if (patch.customName !== undefined) {
      updatePayload.customName = sanitizeText(patch.customName, 80);
    }
    if (patch.customTag !== undefined) {
      updatePayload.customTag = sanitizeText(patch.customTag, 40);
    }
    if (patch.tagColor !== undefined) {
      updatePayload.tagColor = normalizeTagColor(patch.tagColor);
    }
    if (patch.adminNote !== undefined) {
      updatePayload.adminNote = sanitizeText(patch.adminNote, 400);
    }
    if (patch.status !== undefined) {
      if (isTargetOwner && patch.status !== 'active') {
        return { success: false, error: 'Impossible de suspendre ou bloquer le compte Propriétaire.' };
      }
      updatePayload.status = normalizeStatus(patch.status);
    }
    if (patch.statusReason !== undefined) {
      updatePayload.statusReason = sanitizeText(patch.statusReason, 200);
    }

    await updateDoc(ref, updatePayload);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur lors de la mise à jour du compte Google.' };
  }
}

export async function deleteGoogleAccountRecord(uid: string): Promise<{ success: boolean; error?: string }> {
  try {
    await waitForFirebaseAuthReady();
    const isOwner = await isAuthorizedOwnerUser(auth.currentUser);
    if (!isOwner) {
      return { success: false, error: 'Authentification Google Propriétaire requise.' };
    }
    if (uid === auth.currentUser?.uid) {
      return { success: false, error: 'Impossible de supprimer votre propre compte Propriétaire.' };
    }
    const ref = doc(db, 'googleAccounts', uid);
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.role === 'owner') {
      return { success: false, error: 'Le compte Propriétaire est protégé.' };
    }
    await deleteDoc(ref);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur lors de la suppression.' };
  }
}

export async function triggerGlobalA2fRevocationFirestore(
  revokedAtMs: number,
  cooldownUntilMs: number,
  revocationCountHint?: number
): Promise<boolean> {
  try {
    await waitForFirebaseAuthReady();
    const user = auth.currentUser;
    const isOwner = await isAuthorizedOwnerUser(user);
    if (!isOwner || !user) return false;

    const ref = doc(db, 'securityControl', 'global');
    const snap = await getDoc(ref);
    const prevCount =
      snap.exists() && typeof snap.data()?.revocationCount === 'number'
        ? snap.data()!.revocationCount
        : 0;
    const nextCount = Math.max(prevCount + 1, revocationCountHint || 1);

    const commonPayload = {
      configId: 'global' as const,
      revokedAtMs,
      cooldownUntilMs: Math.max(cooldownUntilMs, revokedAtMs + A2F_REVOKE_COOLDOWN_MS),
      revocationCount: nextCount,
      updatedAtMs: Date.now(),
      updatedBy: sanitizeText(user.displayName || 'Admin', 80) || 'Admin',
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    };

    if (!snap.exists()) {
      await setDoc(ref, {
        ...commonPayload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, commonPayload);
    }
    return true;
  } catch {
    return false;
  }
}

export function subscribeSecurityControlFirestore(
  onUpdate?: (state: SecurityControlState) => void
): Unsubscribe {
  const ref = doc(db, 'securityControl', 'global');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() || {};
      const state: SecurityControlState = {
        configId: 'global',
        revokedAtMs: typeof d.revokedAtMs === 'number' ? d.revokedAtMs : 0,
        cooldownUntilMs: typeof d.cooldownUntilMs === 'number' ? d.cooldownUntilMs : 0,
        revocationCount: typeof d.revocationCount === 'number' ? d.revocationCount : 0,
        updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
        updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : 'Admin',
        updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : '',
      };
      applyGlobalA2fState({
        revokedAtMs: state.revokedAtMs,
        cooldownUntilMs: state.cooldownUntilMs,
        revocationCount: state.revocationCount,
        updatedBy: state.updatedBy,
      });
      if (onUpdate) onUpdate(state);
    },
    () => {}
  );
}
