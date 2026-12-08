/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  BannedWordsPolicyMode,
  ChatConversationRecord,
  ChatGroupKind,
  ChatGroupMessageRecord,
  ChatGroupRecord,
  ChatMessageRecord,
  ChatSenderRole,
  GoogleAccountRecord,
  ModerationAlertRecord,
} from '../types/chess';

export const CHAT_MAX_MESSAGE_LENGTH = 1000;
export const CHAT_USER_COOLDOWN_MS = 2600;
export const CHAT_BURST_WINDOW_MS = 15000;
export const CHAT_BURST_LIMIT = 5;

const SPAM_STATE_STORAGE_PREFIX = 'roadto2000_chat_spam_';

interface LocalSpamTracker {
  recentTimestamps: number[];
  lastMessageText: string;
  lastMessageAt: number;
  mutedUntilMs: number;
  strikes: number;
}

function readLocalSpamTracker(uid: string): LocalSpamTracker {
  try {
    const raw = localStorage.getItem(`${SPAM_STATE_STORAGE_PREFIX}${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        recentTimestamps: Array.isArray(parsed.recentTimestamps)
          ? parsed.recentTimestamps.filter((t: unknown) => typeof t === 'number')
          : [],
        lastMessageText: typeof parsed.lastMessageText === 'string' ? parsed.lastMessageText : '',
        lastMessageAt: typeof parsed.lastMessageAt === 'number' ? parsed.lastMessageAt : 0,
        mutedUntilMs: typeof parsed.mutedUntilMs === 'number' ? parsed.mutedUntilMs : 0,
        strikes: typeof parsed.strikes === 'number' ? parsed.strikes : 0,
      };
    }
  } catch {}
  return {
    recentTimestamps: [],
    lastMessageText: '',
    lastMessageAt: 0,
    mutedUntilMs: 0,
    strikes: 0,
  };
}

function writeLocalSpamTracker(uid: string, state: LocalSpamTracker): void {
  try {
    localStorage.setItem(`${SPAM_STATE_STORAGE_PREFIX}${uid}`, JSON.stringify(state));
  } catch {}
}

export function clearLocalSpamMute(uid: string): void {
  try {
    const current = readLocalSpamTracker(uid);
    writeLocalSpamTracker(uid, {
      ...current,
      mutedUntilMs: 0,
      recentTimestamps: [],
    });
  } catch {}
}

export function sanitizeAvatarForRule(url: string | null | undefined): string {
  const clean = (url || '').trim();
  if (!clean || clean.length > 500) return '';
  if (clean.startsWith('https://') || clean.startsWith('data:image/')) {
    return clean;
  }
  return '';
}

function sanitizeDisplayNameForRule(name: string | null | undefined, fallback: string): string {
  const clean = (name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  return clean.length >= 1 ? clean : fallback;
}

function sanitizePreviewForRule(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, 220);
}

function generateMessageId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `msg_${Date.now()}_${rand}`;
}

function timestampToMs(ts: unknown): number | undefined {
  if (!ts) return undefined;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    try {
      return (ts as { toMillis: () => number }).toMillis();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function parseConversationDoc(raw: Record<string, any>): ChatConversationRecord {
  return {
    userId: String(raw.userId || ''),
    userEmail: String(raw.userEmail || ''),
    userDisplayName: String(raw.userDisplayName || 'Utilisateur'),
    userPhotoUrl: String(raw.userPhotoUrl || ''),
    lastMessagePreview: String(raw.lastMessagePreview || ''),
    lastMessageAtMs: typeof raw.lastMessageAtMs === 'number' ? raw.lastMessageAtMs : 0,
    lastSenderRole: raw.lastSenderRole === 'admin' ? 'admin' : 'user',
    unreadByAdmin: typeof raw.unreadByAdmin === 'number' ? raw.unreadByAdmin : 0,
    unreadByUser: typeof raw.unreadByUser === 'number' ? raw.unreadByUser : 0,
    lastReadByAdminAtMs:
      typeof raw.lastReadByAdminAtMs === 'number' ? raw.lastReadByAdminAtMs : undefined,
    lastReadByUserAtMs:
      typeof raw.lastReadByUserAtMs === 'number' ? raw.lastReadByUserAtMs : undefined,
    chatBlocked: Boolean(raw.chatBlocked),
    chatBlockedAt: typeof raw.chatBlockedAt === 'number' ? raw.chatBlockedAt : 0,
    chatBlockReason: String(raw.chatBlockReason || ''),
    spamMutedUntilMs: typeof raw.spamMutedUntilMs === 'number' ? raw.spamMutedUntilMs : 0,
    spamStrikeCount: typeof raw.spamStrikeCount === 'number' ? raw.spamStrikeCount : 0,
    lastUserMessageAtMs: timestampToMs(raw.lastUserMessageAt),
  };
}

function parseMessageDoc(raw: Record<string, any>): ChatMessageRecord {
  return {
    messageId: String(raw.messageId || ''),
    conversationId: String(raw.conversationId || ''),
    senderUid: String(raw.senderUid || ''),
    senderRole: raw.senderRole === 'admin' ? 'admin' : 'user',
    senderName: String(raw.senderName || 'Utilisateur'),
    senderAvatar: String(raw.senderAvatar || ''),
    text: String(raw.text || ''),
    createdAtMs: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : 0,
    replyToId: typeof raw.replyToId === 'string' && raw.replyToId ? raw.replyToId : undefined,
    replyToSender:
      typeof raw.replyToSender === 'string' && raw.replyToSender ? raw.replyToSender : undefined,
    replyToText:
      typeof raw.replyToText === 'string' && raw.replyToText ? raw.replyToText : undefined,
    reactionAdmin:
      typeof raw.reactionAdmin === 'string' && raw.reactionAdmin ? raw.reactionAdmin : undefined,
    reactionUser:
      typeof raw.reactionUser === 'string' && raw.reactionUser ? raw.reactionUser : undefined,
  };
}

export interface AntiSpamEvaluation {
  allowed: boolean;
  reason?: string;
  retryAfterSec?: number;
  triggeredAutoMute?: boolean;
}

export function getUserChatCooldownRemainingMs(
  uid: string,
  conversation: ChatConversationRecord | null
): number {
  const now = Date.now();
  const tracker = readLocalSpamTracker(uid);
  const serverMuteRemaining =
    conversation && conversation.spamMutedUntilMs > now
      ? conversation.spamMutedUntilMs - now
      : 0;
  const localMuteRemaining = tracker.mutedUntilMs > now ? tracker.mutedUntilMs - now : 0;
  const lastSendMs = Math.max(tracker.lastMessageAt, conversation?.lastUserMessageAtMs || 0);
  const cooldownRemaining = lastSendMs > 0 ? Math.max(0, lastSendMs + CHAT_USER_COOLDOWN_MS - now) : 0;
  return Math.max(serverMuteRemaining, localMuteRemaining, cooldownRemaining);
}

export function evaluateAntiSpamBeforeSend(
  uid: string,
  rawText: string,
  senderRole: ChatSenderRole,
  conversation: ChatConversationRecord | null
): AntiSpamEvaluation {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Le message ne peut pas être vide.' };
  }
  if (trimmed.length > CHAT_MAX_MESSAGE_LENGTH) {
    return {
      allowed: false,
      reason: `Message trop long (${trimmed.length}/${CHAT_MAX_MESSAGE_LENGTH} caractères max).`,
    };
  }

  // Admin replies are exempt from user rate limits
  if (senderRole === 'admin') {
    return { allowed: true };
  }

  if (conversation?.chatBlocked) {
    return {
      allowed: false,
      reason: conversation.chatBlockReason
        ? `Messagerie bloquée par l'administrateur : ${conversation.chatBlockReason}`
        : "L'administrateur vous a bloqué de la messagerie.",
    };
  }

  const now = Date.now();
  const tracker = readLocalSpamTracker(uid);

  // 1. Check active server or local spam mute
  const serverMuteRemaining =
    conversation && conversation.spamMutedUntilMs > now
      ? conversation.spamMutedUntilMs - now
      : 0;
  const localMuteRemaining = tracker.mutedUntilMs > now ? tracker.mutedUntilMs - now : 0;
  const muteRemaining = Math.max(serverMuteRemaining, localMuteRemaining);
  if (muteRemaining > 0) {
    const retryAfterSec = Math.ceil(muteRemaining / 1000);
    return {
      allowed: false,
      reason: `Anti-spam actif : patientez encore ${retryAfterSec}s avant d'envoyer un message.`,
      retryAfterSec,
    };
  }

  // 2. Minimum cooldown check
  const lastSendMs = Math.max(tracker.lastMessageAt, conversation?.lastUserMessageAtMs || 0);
  const cooldownRemaining = lastSendMs > 0 ? lastSendMs + CHAT_USER_COOLDOWN_MS - now : 0;
  if (cooldownRemaining > 0) {
    const retryAfterSec = Math.ceil(cooldownRemaining / 1000);
    return {
      allowed: false,
      reason: `Envoi trop rapide. Patientez ${retryAfterSec}s.`,
      retryAfterSec,
    };
  }

  // 3. Duplicate consecutive message guard (within 30s)
  const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (
    tracker.lastMessageText &&
    tracker.lastMessageText === normalized &&
    now - tracker.lastMessageAt < 30000
  ) {
    return {
      allowed: false,
      reason: 'Message identique envoyé trop récemment (anti-spam).',
    };
  }

  // 4. Excessive repeated character flood (e.g., "aaaaaaaaaaaaaaa...")
  if (/(.)\1{17,}/.test(trimmed)) {
    return {
      allowed: false,
      reason: 'Répétition excessive de caractères bloquée par l’anti-spam.',
    };
  }

  // 5. Link flood guard (> 3 URLs in a single message)
  const urlMatches = trimmed.match(/https?:\/\/[^\s]+/gi);
  if (urlMatches && urlMatches.length > 3) {
    return {
      allowed: false,
      reason: 'Trop de liens dans un seul message (maximum 3).',
    };
  }

  // 6. Burst rate detection (>= 5 messages in 15s) -> escalating temporary mute
  const recentWindow = tracker.recentTimestamps.filter((t) => now - t < CHAT_BURST_WINDOW_MS);
  if (recentWindow.length >= CHAT_BURST_LIMIT) {
    const nextStrikes = tracker.strikes + 1;
    const muteSec = nextStrikes === 1 ? 30 : nextStrikes === 2 ? 60 : 180;
    const mutedUntilMs = now + muteSec * 1000;
    writeLocalSpamTracker(uid, {
      ...tracker,
      recentTimestamps: recentWindow,
      mutedUntilMs,
      strikes: nextStrikes,
    });
    return {
      allowed: false,
      reason: `Trop de messages envoyés en rafale. Anti-spam activé pour ${muteSec}s.`,
      retryAfterSec: muteSec,
      triggeredAutoMute: true,
    };
  }

  return { allowed: true };
}

function recordUserSendForSpamTracker(uid: string, text: string): void {
  const now = Date.now();
  const tracker = readLocalSpamTracker(uid);
  const recentWindow = tracker.recentTimestamps
    .filter((t) => now - t < CHAT_BURST_WINDOW_MS)
    .concat(now);
  writeLocalSpamTracker(uid, {
    ...tracker,
    recentTimestamps: recentWindow,
    lastMessageText: text.trim().toLowerCase().replace(/\s+/g, ' '),
    lastMessageAt: now,
  });
}

/**
 * Subscribe to the signed-in user's single conversation doc with Admin.
 */
export function subscribeUserConversation(
  userId: string,
  onUpdate: (conversation: ChatConversationRecord | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `conversations/${userId}`;
  const docRef = doc(db, 'conversations', userId);
  return onSnapshot(
    docRef,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parseConversationDoc(snap.data() as Record<string, any>));
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

/**
 * Admin-only: Subscribe to all conversations sorted by latest activity (bounded to 150).
 */
export function subscribeAllConversationsAdmin(
  onUpdate: (conversations: ChatConversationRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'conversations';
  const q = query(
    collection(db, 'conversations'),
    orderBy('lastMessageAtMs', 'desc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => parseConversationDoc(d.data() as Record<string, any>));
      onUpdate(items);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

/**
 * Subscribe to messages inside a specific conversation (bounded to last 120 messages).
 */
export function subscribeConversationMessages(
  userId: string,
  onUpdate: (messages: ChatMessageRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `conversations/${userId}/messages`;
  const q = query(
    collection(db, 'conversations', userId, 'messages'),
    orderBy('createdAtMs', 'asc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => parseMessageDoc(d.data() as Record<string, any>));
      onUpdate(items);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export interface ReplyQuoteRef {
  messageId: string;
  senderName: string;
  text: string;
}

export interface SendMessageParams {
  conversationUserId: string;
  conversationUserEmail: string;
  conversationUserDisplayName: string;
  conversationUserPhotoUrl: string;
  senderRole: ChatSenderRole;
  senderName: string;
  senderAvatar: string;
  text: string;
  replyTo?: ReplyQuoteRef | null;
  existingConversation: ChatConversationRecord | null;
}

export async function sendChatMessage(
  params: SendMessageParams
): Promise<{ success: boolean; error?: string; retryAfterSec?: number }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { success: false, error: 'Connexion Google requise pour envoyer un message.' };
  }

  const trimmedText = params.text.trim();
  const evalRes = evaluateAntiSpamBeforeSend(
    params.conversationUserId,
    trimmedText,
    params.senderRole,
    params.existingConversation
  );
  if (!evalRes.allowed) {
    return {
      success: false,
      error: evalRes.reason || "Message bloqué par l'anti-spam.",
      retryAfterSec: evalRes.retryAfterSec,
    };
  }

  const convRef = doc(db, 'conversations', params.conversationUserId);
  const messageId = generateMessageId();
  const msgRef = doc(db, 'conversations', params.conversationUserId, 'messages', messageId);

  const nowMs = Date.now();
  const cleanUserDisplayName = sanitizeDisplayNameForRule(
    params.conversationUserDisplayName,
    params.conversationUserEmail.split('@')[0] || 'Utilisateur'
  );
  const cleanUserPhoto = sanitizeAvatarForRule(params.conversationUserPhotoUrl);
  const cleanSenderName = sanitizeDisplayNameForRule(
    params.senderName,
    params.senderRole === 'admin' ? 'Administration' : cleanUserDisplayName
  );
  const cleanSenderAvatar = sanitizeAvatarForRule(params.senderAvatar);
  const preview = sanitizePreviewForRule(trimmedText);

  try {
    // Check live doc existence so create vs update follows exact Firestore security rules
    let convExists = Boolean(params.existingConversation);
    let currentUnreadByAdmin = params.existingConversation?.unreadByAdmin ?? 0;
    let currentUnreadByUser = params.existingConversation?.unreadByUser ?? 0;
    let currentSpamMutedUntilMs = params.existingConversation?.spamMutedUntilMs ?? 0;
    let currentSpamStrikeCount = params.existingConversation?.spamStrikeCount ?? 0;

    if (!convExists) {
      const snap = await getDoc(convRef);
      if (snap.exists()) {
        convExists = true;
        const d = parseConversationDoc(snap.data() as Record<string, any>);
        currentUnreadByAdmin = d.unreadByAdmin;
        currentUnreadByUser = d.unreadByUser;
        currentSpamMutedUntilMs = d.spamMutedUntilMs;
        currentSpamStrikeCount = d.spamStrikeCount;
      }
    }

    const batch = writeBatch(db);

    if (!convExists) {
      const baseConv: Record<string, any> = {
        userId: params.conversationUserId,
        userEmail: params.conversationUserEmail.slice(0, 160),
        userDisplayName: cleanUserDisplayName,
        userPhotoUrl: cleanUserPhoto,
        lastMessagePreview: preview,
        lastMessageAtMs: nowMs,
        lastSenderRole: params.senderRole,
        unreadByAdmin: params.senderRole === 'user' ? 1 : 0,
        unreadByUser: params.senderRole === 'admin' ? 1 : 0,
        chatBlocked: false,
        chatBlockedAt: 0,
        chatBlockReason: '',
        spamMutedUntilMs: 0,
        spamStrikeCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.senderRole === 'user') {
        baseConv.lastUserMessageAt = serverTimestamp();
      }
      batch.set(convRef, baseConv);
    } else if (params.senderRole === 'user') {
      batch.update(convRef, {
        userEmail: params.conversationUserEmail.slice(0, 160),
        userDisplayName: cleanUserDisplayName,
        userPhotoUrl: cleanUserPhoto,
        lastMessagePreview: preview,
        lastMessageAtMs: nowMs,
        lastSenderRole: 'user',
        lastUserMessageAt: serverTimestamp(),
        unreadByAdmin: Math.min(9999, currentUnreadByAdmin + 1),
        spamMutedUntilMs: currentSpamMutedUntilMs,
        spamStrikeCount: currentSpamStrikeCount,
        updatedAt: serverTimestamp(),
      });
    } else {
      // Admin sending message
      batch.update(convRef, {
        userEmail: params.conversationUserEmail.slice(0, 160),
        userDisplayName: cleanUserDisplayName,
        userPhotoUrl: cleanUserPhoto,
        lastMessagePreview: preview,
        lastMessageAtMs: nowMs,
        lastSenderRole: 'admin',
        unreadByAdmin: 0,
        unreadByUser: Math.min(9999, currentUnreadByUser + 1),
        updatedAt: serverTimestamp(),
      });
    }

    const messagePayload: Record<string, any> = {
      messageId,
      conversationId: params.conversationUserId,
      senderUid: currentUser.uid,
      senderRole: params.senderRole,
      senderName: cleanSenderName,
      senderAvatar: cleanSenderAvatar,
      text: trimmedText,
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    };

    if (params.replyTo && params.replyTo.messageId) {
      messagePayload.replyToId = params.replyTo.messageId.slice(0, 80);
      messagePayload.replyToSender = (params.replyTo.senderName || 'Message').slice(0, 80);
      messagePayload.replyToText = (params.replyTo.text || '').replace(/\s+/g, ' ').slice(0, 240);
    }

    batch.set(msgRef, messagePayload);

    await batch.commit();

    if (params.senderRole === 'user') {
      recordUserSendForSpamTracker(params.conversationUserId, trimmedText);
    }

    return { success: true };
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      return {
        success: false,
        error:
          params.senderRole === 'user'
            ? "Message bloqué (anti-spam ou restriction active). Patientez quelques secondes."
            : 'Droits administrateur Firestore requis.',
      };
    }
    handleFirestoreError(err, OperationType.WRITE, `conversations/${params.conversationUserId}`);
  }
}

export async function markConversationRead(
  userId: string,
  viewerRole: ChatSenderRole
): Promise<void> {
  const convRef = doc(db, 'conversations', userId);
  const nowMs = Date.now();
  try {
    if (viewerRole === 'admin') {
      await updateDoc(convRef, {
        unreadByAdmin: 0,
        lastReadByAdminAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(convRef, {
        unreadByUser: 0,
        lastReadByUserAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Ignore benign race if conversation doc doesn't exist yet
  }
}

export async function toggleMessageReaction(params: {
  conversationUserId: string;
  messageId: string;
  role: ChatSenderRole;
  emoji: string;
  currentEmoji?: string;
}): Promise<void> {
  const msgRef = doc(
    db,
    'conversations',
    params.conversationUserId,
    'messages',
    params.messageId
  );
  const nextVal = params.currentEmoji === params.emoji ? '' : params.emoji.slice(0, 16);
  try {
    if (params.role === 'admin') {
      await updateDoc(msgRef, { reactionAdmin: nextVal });
    } else {
      await updateDoc(msgRef, { reactionUser: nextVal });
    }
  } catch {
    // Ignore benign permission/offline error silently
  }
}

export async function ensureConversationForUser(
  account: GoogleAccountRecord
): Promise<ChatConversationRecord> {
  const convRef = doc(db, 'conversations', account.uid);
  const snap = await getDoc(convRef);
  if (snap.exists()) {
    return parseConversationDoc(snap.data() as Record<string, any>);
  }
  const displayName = sanitizeDisplayNameForRule(
    account.customName || account.googleDisplayName,
    account.email.split('@')[0] || 'Utilisateur'
  );
  const photoUrl = sanitizeAvatarForRule(account.customPhotoUrl || account.photoUrl);
  const nowMs = Date.now();
  const payload = {
    userId: account.uid,
    userEmail: account.email.slice(0, 160),
    userDisplayName: displayName,
    userPhotoUrl: photoUrl,
    lastMessagePreview: '',
    lastMessageAtMs: nowMs,
    lastSenderRole: 'admin' as const,
    unreadByAdmin: 0,
    unreadByUser: 0,
    chatBlocked: false,
    chatBlockedAt: 0,
    chatBlockReason: '',
    spamMutedUntilMs: 0,
    spamStrikeCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(convRef, payload);
  return {
    userId: account.uid,
    userEmail: account.email.slice(0, 160),
    userDisplayName: displayName,
    userPhotoUrl: photoUrl,
    lastMessagePreview: '',
    lastMessageAtMs: nowMs,
    lastSenderRole: 'admin',
    unreadByAdmin: 0,
    unreadByUser: 0,
    chatBlocked: false,
    chatBlockedAt: 0,
    chatBlockReason: '',
    spamMutedUntilMs: 0,
    spamStrikeCount: 0,
  };
}

export async function setConversationChatBlocked(
  account: GoogleAccountRecord,
  blocked: boolean,
  reason = ''
): Promise<{ success: boolean; error?: string }> {
  try {
    await ensureConversationForUser(account);
    const convRef = doc(db, 'conversations', account.uid);
    await updateDoc(convRef, {
      chatBlocked: blocked,
      chatBlockedAt: blocked ? Date.now() : 0,
      chatBlockReason: blocked ? reason.trim().slice(0, 200) : '',
      updatedAt: serverTimestamp(),
    });
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Erreur lors de la mise à jour du blocage.',
    };
  }
}

export async function setConversationSpamMute(
  account: GoogleAccountRecord,
  durationMinutes: number
): Promise<{ success: boolean; error?: string }> {
  try {
    await ensureConversationForUser(account);
    const convRef = doc(db, 'conversations', account.uid);
    const mutedUntil = durationMinutes > 0 ? Date.now() + durationMinutes * 60 * 1000 : 0;
    await updateDoc(convRef, {
      spamMutedUntilMs: mutedUntil,
      ...(durationMinutes <= 0 ? { spamStrikeCount: 0 } : {}),
      updatedAt: serverTimestamp(),
    });
    if (durationMinutes <= 0) {
      clearLocalSpamMute(account.uid);
    }
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Erreur lors de la mise à jour du mute anti-spam.',
    };
  }
}

export async function deleteChatMessage(userId: string, messageId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'conversations', userId, 'messages', messageId));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `conversations/${userId}/messages/${messageId}`
    );
  }
}

// =====================================================================
// Banned Words / Abbreviations Filter & Moderation Alerts
// =====================================================================

export function normalizeModerationText(text: string): string {
  return (text || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeLeetChars(text: string): string {
  return text
    .replace(/[@]/g, 'a')
    .replace(/[!1]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/0/g, 'o')
    .replace(/5|\$/g, 's')
    .replace(/7/g, 't');
}

function stripSeparators(text: string): string {
  return text.replace(/[^a-z0-9]/g, '');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findBannedWordsInText(
  text: string,
  bannedWords: string[] | undefined
): string[] {
  if (!text || !Array.isArray(bannedWords) || bannedWords.length === 0) return [];
  const normText = normalizeModerationText(text);
  if (!normText) return [];

  // Standard space/punctuation-separated tokens (also support l' / j' / d' apostrophe stripping)
  const rawTokens = normText.split(/[^a-z0-9*!@$._-]+/).filter(Boolean);
  const tokens = normText.split(/[^a-z0-9]+/).filter(Boolean);
  const tokenSet = new Set(tokens);
  const leetTokens = tokens.map((t) => normalizeLeetChars(t));
  const leetText = normalizeLeetChars(normText);

  // Detect spelled-out or dotted/spaced obfuscations like "p.u.t.a.i.n" or "f d p"
  const compactNoSep = stripSeparators(normText);
  const compactLeetNoSep = stripSeparators(leetText);

  // Collapsed single-letter runs e.g. "f d p" -> "fdp", "p u t a i n" -> "putain"
  const spacedLetterRuns: string[] = [];
  const singleLetterChunks = normText.match(/(?:^|\s)([a-z0-9](?:[\s._*-]+[a-z0-9]){1,})(?=\s|$)/g);
  if (singleLetterChunks) {
    for (const chunk of singleLetterChunks) {
      const joined = stripSeparators(chunk);
      if (joined.length >= 2) {
        spacedLetterRuns.push(joined);
        spacedLetterRuns.push(normalizeLeetChars(joined));
      }
    }
  }

  const matched: string[] = [];

  for (const rawTerm of bannedWords) {
    const cleanOrig = String(rawTerm || '').trim();
    const normTerm = normalizeModerationText(cleanOrig);
    if (!normTerm) continue;

    let hit = false;
    const isPlainWord = /^[a-z0-9]+$/.test(normTerm);

    if (isPlainWord) {
      // 1. Exact word token match anywhere in sentence ("Connard!", "tu es un fdp.", "SALOPE")
      if (tokenSet.has(normTerm)) {
        hit = true;
      }
      // 2. Spelled-out obfuscated runs ("f d p", "p u t a i n")
      if (!hit && spacedLetterRuns.includes(normTerm)) {
        hit = true;
      }
      // 3. Token leet-normalized match ("put1" -> "puti", "m3rd3" -> "merde") or symbol-masked token ("enc*le")
      if (!hit) {
        const leetTerm = normalizeLeetChars(normTerm);
        if (leetTokens.includes(leetTerm)) {
          hit = true;
        }
      }
      // 4. Explicit obfuscation check without false positives on short normal substrings (only terms >= 5 chars inside joined separators like p.u.t.a.i.n -> putain)
      if (!hit && rawTokens.some((rt) => /[*@$!._-]/.test(rt) && stripSeparators(normalizeLeetChars(rt)) === normalizeLeetChars(normTerm))) {
        hit = true;
      }
    } else {
      // Multi-word phrase ("ta gueule", "fils de pute", "casse-toi") or explicit obfuscation variant ("p.u.t.a.i.n", "enc*lé", "f.d.p")
      const startsAlnum = /^[a-z0-9]/.test(normTerm);
      const endsAlnum = /[a-z0-9]$/.test(normTerm);
      const flexiblePattern = normTerm
        .split(/\s+/)
        .map((part) => escapeRegExp(part))
        .join('[\\s\\-\'’.,!?:;*]+');
      const boundaryRegex = new RegExp(
        `${startsAlnum ? '(?:^|[^a-z0-9])' : ''}${flexiblePattern}${endsAlnum ? '(?:$|[^a-z0-9])' : ''}`
      );
      if (boundaryRegex.test(normText) || boundaryRegex.test(leetText)) {
        hit = true;
      }

      // Check stripped separators for obfuscation variants (e.g., "p.u.t.a.i.n" -> "putain", "f.d.p" -> "fdp")
      if (!hit) {
        const compactTerm = stripSeparators(normalizeLeetChars(normTerm));
        if (compactTerm.length >= 2) {
          if (spacedLetterRuns.includes(compactTerm)) {
            hit = true;
          } else if (compactTerm.length >= 5 && (compactNoSep.includes(compactTerm) || compactLeetNoSep.includes(compactTerm))) {
            hit = true;
          } else if (
            rawTokens.some((rt) => {
              const strippedRt = stripSeparators(normalizeLeetChars(rt));
              return strippedRt === compactTerm || (compactTerm.length >= 4 && strippedRt.includes(compactTerm));
            })
          ) {
            hit = true;
          }
        }
      }
    }

    if (hit && !matched.includes(cleanOrig)) {
      matched.push(cleanOrig);
      if (matched.length >= 10) break;
    }
  }

  return matched;
}

function parseModerationAlertDoc(id: string, raw: Record<string, any>): ModerationAlertRecord {
  return {
    id,
    alertId: typeof raw.alertId === 'string' && raw.alertId ? raw.alertId : id,
    uid: String(raw.uid || ''),
    email: String(raw.email || ''),
    displayName: String(raw.displayName || 'Utilisateur'),
    photoUrl: String(raw.photoUrl || ''),
    threadType: raw.threadType === 'group' ? 'group' : 'dm',
    threadId: String(raw.threadId || ''),
    threadName: String(raw.threadName || ''),
    messagePreview: String(raw.messagePreview || ''),
    matchedWords: Array.isArray(raw.matchedWords)
      ? raw.matchedWords.map((w: unknown) => String(w)).slice(0, 12)
      : [],
    actionTaken: raw.actionTaken === 'blocked' ? 'blocked' : 'flagged',
    modeAtTime: raw.modeAtTime === 'block' ? 'block' : 'warn',
    status: raw.status === 'resolved' ? 'resolved' : 'open',
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    resolvedAt: typeof raw.resolvedAt === 'number' ? raw.resolvedAt : undefined,
    resolvedBy: typeof raw.resolvedBy === 'string' ? raw.resolvedBy : undefined,
  };
}

export async function createModerationAlert(params: {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  threadType: 'dm' | 'group';
  threadId: string;
  threadName: string;
  messagePreview: string;
  matchedWords: string[];
  actionTaken: 'blocked' | 'flagged';
  modeAtTime: Exclude<BannedWordsPolicyMode, 'none'>;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.uid) return;

  const alertId = `mod_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ref = doc(db, 'moderationAlerts', alertId);
  try {
    await setDoc(ref, {
      alertId,
      uid: params.uid,
      email: params.email.slice(0, 160),
      displayName: sanitizeDisplayNameForRule(params.displayName, 'Utilisateur'),
      photoUrl: sanitizeAvatarForRule(params.photoUrl),
      threadType: params.threadType,
      threadId: params.threadId.slice(0, 128),
      threadName: params.threadName.slice(0, 100),
      messagePreview: sanitizePreviewForRule(params.messagePreview),
      matchedWords: params.matchedWords.map((w) => String(w).slice(0, 60)).slice(0, 10),
      actionTaken: params.actionTaken,
      modeAtTime: params.modeAtTime,
      status: 'open',
      createdAt: Date.now(),
    });
  } catch {
    // Non-blocking safeguard so chat UX doesn't crash on race
  }
}

export function subscribeModerationAlertsAdmin(
  onUpdate: (alerts: ModerationAlertRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'moderationAlerts';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        parseModerationAlertDoc(d.id, d.data() as Record<string, any>)
      );
      onUpdate(items);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function resolveModerationAlert(
  alertId: string,
  resolvedBy: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'moderationAlerts', alertId), {
      status: 'resolved',
      resolvedAt: Date.now(),
      resolvedBy: resolvedBy.slice(0, 80),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `moderationAlerts/${alertId}`);
  }
}

export async function deleteModerationAlert(alertId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'moderationAlerts', alertId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `moderationAlerts/${alertId}`);
  }
}

// =====================================================================
// WhatsNews Groupes & Communautés
// =====================================================================

function parseChatGroupDoc(id: string, raw: Record<string, any>): ChatGroupRecord {
  return {
    id,
    groupId: typeof raw.groupId === 'string' && raw.groupId ? raw.groupId : id,
    kind: raw.kind === 'community' ? 'community' : 'group',
    name: String(raw.name || 'Groupe'),
    description: String(raw.description || ''),
    avatarUrl: String(raw.avatarUrl || ''),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    createdByUid: String(raw.createdByUid || ''),
    createdByName: String(raw.createdByName || 'Administration'),
    isPublic: raw.isPublic !== false,
    allowMemberMessages: raw.allowMemberMessages !== false,
    memberUids: Array.isArray(raw.memberUids)
      ? raw.memberUids.map((u: unknown) => String(u)).filter(Boolean)
      : [],
    lastMessageText: String(raw.lastMessageText || ''),
    lastMessageAt: typeof raw.lastMessageAt === 'number' ? raw.lastMessageAt : 0,
    lastSenderName: String(raw.lastSenderName || ''),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

function parseChatGroupMessageDoc(id: string, raw: Record<string, any>): ChatGroupMessageRecord {
  const reactions: Record<string, string[]> = {};
  if (raw.reactions && typeof raw.reactions === 'object') {
    for (const [emoji, uids] of Object.entries(raw.reactions as Record<string, unknown>)) {
      if (Array.isArray(uids)) {
        const clean = uids.map((u) => String(u)).filter(Boolean);
        if (clean.length > 0) reactions[emoji] = clean;
      }
    }
  }
  return {
    id,
    messageId: typeof raw.messageId === 'string' && raw.messageId ? raw.messageId : id,
    groupId: String(raw.groupId || ''),
    senderUid: String(raw.senderUid || ''),
    senderName: String(raw.senderName || 'Membre'),
    senderPhotoUrl: String(raw.senderPhotoUrl || ''),
    senderRole: raw.senderRole === 'admin' ? 'admin' : 'user',
    text: String(raw.text || ''),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    deleted: Boolean(raw.deleted),
    replyToId: typeof raw.replyToId === 'string' && raw.replyToId ? raw.replyToId : undefined,
    replyToPreview:
      typeof raw.replyToPreview === 'string' && raw.replyToPreview ? raw.replyToPreview : undefined,
    replyToSenderName:
      typeof raw.replyToSenderName === 'string' && raw.replyToSenderName
        ? raw.replyToSenderName
        : undefined,
    reactions,
  };
}

export function subscribeChatGroups({
  isOwnerAdmin,
  currentUid,
  onUpdate,
  onError,
}: {
  isOwnerAdmin: boolean;
  currentUid: string | null;
  onUpdate: (groups: ChatGroupRecord[]) => void;
  onError?: (err: unknown) => void;
}): () => void {
  if (!currentUid) {
    onUpdate([]);
    return () => {};
  }

  if (isOwnerAdmin) {
    const q = query(collection(db, 'chatGroups'), orderBy('updatedAt', 'desc'), limit(120));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) =>
          parseChatGroupDoc(d.id, d.data() as Record<string, any>)
        );
        onUpdate(list);
      },
      (err) => {
        if (onError) onError(err);
        else handleFirestoreError(err, OperationType.LIST, 'chatGroups');
      }
    );
  }

  // Non-admin: merge public groups + private groups where user is a member so Firestore list rules succeed
  const publicMap = new Map<string, ChatGroupRecord>();
  const memberMap = new Map<string, ChatGroupRecord>();

  const emitMerged = () => {
    const merged = new Map<string, ChatGroupRecord>();
    publicMap.forEach((v, k) => merged.set(k, v));
    memberMap.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    onUpdate(list);
  };

  const qPublic = query(
    collection(db, 'chatGroups'),
    where('isPublic', '==', true),
    limit(80)
  );
  const qMember = query(
    collection(db, 'chatGroups'),
    where('memberUids', 'array-contains', currentUid),
    limit(80)
  );

  const unsubPublic = onSnapshot(
    qPublic,
    (snap) => {
      publicMap.clear();
      snap.docs.forEach((d) => {
        publicMap.set(d.id, parseChatGroupDoc(d.id, d.data() as Record<string, any>));
      });
      emitMerged();
    },
    (err) => {
      if (onError) onError(err);
    }
  );

  const unsubMember = onSnapshot(
    qMember,
    (snap) => {
      memberMap.clear();
      snap.docs.forEach((d) => {
        memberMap.set(d.id, parseChatGroupDoc(d.id, d.data() as Record<string, any>));
      });
      emitMerged();
    },
    (err) => {
      if (onError) onError(err);
    }
  );

  return () => {
    unsubPublic();
    unsubMember();
  };
}

export async function createChatGroup(params: {
  kind: ChatGroupKind;
  name: string;
  description?: string;
  avatarUrl?: string;
  communityId?: string;
  isPublic?: boolean;
  allowMemberMessages?: boolean;
  memberUids?: string[];
  createdByName?: string;
}): Promise<{ success: boolean; group?: ChatGroupRecord; error?: string }> {
  const user = auth.currentUser;
  if (!user) {
    return { success: false, error: 'Connexion Google requise.' };
  }
  const cleanName = sanitizeDisplayNameForRule(params.name, '');
  if (cleanName.length < 2) {
    return { success: false, error: 'Le nom doit contenir au moins 2 caractères.' };
  }
  const now = Date.now();
  const prefix = params.kind === 'community' ? 'com' : 'grp';
  const groupId = `${prefix}_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const uniqueMembers = Array.from(
    new Set([user.uid, ...(params.memberUids || []).filter(Boolean)])
  ).slice(0, 200);

  const payload = {
    groupId,
    kind: params.kind,
    name: cleanName.slice(0, 80),
    description: (params.description || '').trim().slice(0, 300),
    avatarUrl: sanitizeAvatarForRule(params.avatarUrl),
    communityId: params.kind === 'group' ? (params.communityId || '').trim().slice(0, 80) : '',
    createdByUid: user.uid,
    createdByName: sanitizeDisplayNameForRule(params.createdByName, 'Administration'),
    isPublic: params.isPublic !== false,
    allowMemberMessages: params.allowMemberMessages !== false,
    memberUids: uniqueMembers,
    lastMessageText: '',
    lastMessageAt: now,
    lastSenderName: '',
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'chatGroups', groupId), payload);
    return { success: true, group: parseChatGroupDoc(groupId, payload) };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Impossible de créer le groupe ou la communauté.',
    };
  }
}

export async function updateChatGroup(
  groupId: string,
  patch: Partial<{
    name: string;
    description: string;
    avatarUrl: string;
    communityId: string;
    isPublic: boolean;
    allowMemberMessages: boolean;
    memberUids: string[];
  }>
): Promise<{ success: boolean; error?: string }> {
  try {
    const updatePayload: Record<string, any> = {
      updatedAt: Date.now(),
    };
    if (patch.name !== undefined) {
      const cleanName = sanitizeDisplayNameForRule(patch.name, '');
      if (cleanName.length < 2) {
        return { success: false, error: 'Le nom doit contenir au moins 2 caractères.' };
      }
      updatePayload.name = cleanName.slice(0, 80);
    }
    if (patch.description !== undefined) {
      updatePayload.description = patch.description.trim().slice(0, 300);
    }
    if (patch.avatarUrl !== undefined) {
      updatePayload.avatarUrl = sanitizeAvatarForRule(patch.avatarUrl);
    }
    if (patch.communityId !== undefined) {
      updatePayload.communityId = patch.communityId.trim().slice(0, 80);
    }
    if (patch.isPublic !== undefined) {
      updatePayload.isPublic = Boolean(patch.isPublic);
    }
    if (patch.allowMemberMessages !== undefined) {
      updatePayload.allowMemberMessages = Boolean(patch.allowMemberMessages);
    }
    if (patch.memberUids !== undefined) {
      updatePayload.memberUids = Array.from(new Set(patch.memberUids.filter(Boolean))).slice(0, 200);
    }
    await updateDoc(doc(db, 'chatGroups', groupId), updatePayload);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Impossible de modifier ce groupe.' };
  }
}

export async function deleteChatGroup(groupId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const msgsSnap = await getDocs(collection(db, 'chatGroups', groupId, 'messages'));
    let batch = writeBatch(db);
    let count = 0;
    for (const d of msgsSnap.docs) {
      batch.delete(d.ref);
      count++;
      if (count >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    }
    batch.delete(doc(db, 'chatGroups', groupId));
    await batch.commit();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Impossible de supprimer ce groupe.' };
  }
}

export async function joinPublicChatGroup(
  groupId: string,
  uid: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await updateDoc(doc(db, 'chatGroups', groupId), {
      memberUids: arrayUnion(uid),
      updatedAt: Date.now(),
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Impossible de rejoindre ce salon.' };
  }
}

export async function leaveChatGroup(
  groupId: string,
  uid: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await updateDoc(doc(db, 'chatGroups', groupId), {
      memberUids: arrayRemove(uid),
      updatedAt: Date.now(),
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Impossible de quitter ce salon.' };
  }
}

export function subscribeChatGroupMessages(
  groupId: string,
  onUpdate: (messages: ChatGroupMessageRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `chatGroups/${groupId}/messages`;
  const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        parseChatGroupMessageDoc(d.id, d.data() as Record<string, any>)
      );
      onUpdate(items);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function sendChatGroupMessage(params: {
  group: ChatGroupRecord;
  senderUid: string;
  senderRole: ChatSenderRole;
  senderName: string;
  senderPhotoUrl: string;
  text: string;
  replyTo?: ReplyQuoteRef | null;
}): Promise<{ success: boolean; error?: string; retryAfterSec?: number }> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.senderUid) {
    return { success: false, error: 'Connexion Google requise.' };
  }

  const trimmedText = params.text.trim();
  const evalRes = evaluateAntiSpamBeforeSend(
    params.senderUid,
    trimmedText,
    params.senderRole,
    null
  );
  if (!evalRes.allowed) {
    return {
      success: false,
      error: evalRes.reason || "Message bloqué par l'anti-spam.",
      retryAfterSec: evalRes.retryAfterSec,
    };
  }

  if (params.senderRole !== 'admin' && !params.group.allowMemberMessages) {
    return {
      success: false,
      error: 'Seule l’administration peut publier dans ce salon.',
    };
  }

  const now = Date.now();
  const messageId = generateMessageId();
  const groupRef = doc(db, 'chatGroups', params.group.groupId);
  const msgRef = doc(db, 'chatGroups', params.group.groupId, 'messages', messageId);

  const cleanSenderName = sanitizeDisplayNameForRule(
    params.senderName,
    params.senderRole === 'admin' ? 'Administration' : 'Membre'
  );
  const cleanSenderPhoto = sanitizeAvatarForRule(params.senderPhotoUrl);
  const preview = sanitizePreviewForRule(trimmedText);

  const messagePayload: Record<string, any> = {
    messageId,
    groupId: params.group.groupId,
    senderUid: params.senderUid,
    senderName: cleanSenderName,
    senderPhotoUrl: cleanSenderPhoto,
    senderRole: params.senderRole,
    text: trimmedText,
    createdAt: now,
    deleted: false,
    reactions: {},
  };

  if (params.replyTo && params.replyTo.messageId) {
    messagePayload.replyToId = params.replyTo.messageId.slice(0, 80);
    messagePayload.replyToSenderName = (params.replyTo.senderName || 'Message').slice(0, 80);
    messagePayload.replyToPreview = (params.replyTo.text || '').replace(/\s+/g, ' ').slice(0, 240);
  }

  try {
    const batch = writeBatch(db);
    batch.set(msgRef, messagePayload);
    batch.update(groupRef, {
      lastMessageText: preview,
      lastMessageAt: now,
      lastSenderName: cleanSenderName,
      updatedAt: now,
    });
    await batch.commit();

    if (params.senderRole === 'user') {
      recordUserSendForSpamTracker(params.senderUid, trimmedText);
    }
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error:
        err?.message ||
        'Impossible d’envoyer ce message (vérifiez votre adhésion et validation WhatsNews).',
    };
  }
}

export async function deleteChatGroupMessage(
  groupId: string,
  messageId: string,
  hardDelete = false
): Promise<void> {
  const ref = doc(db, 'chatGroups', groupId, 'messages', messageId);
  try {
    if (hardDelete) {
      await deleteDoc(ref);
    } else {
      await updateDoc(ref, {
        deleted: true,
        text: 'Message supprimé',
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chatGroups/${groupId}/messages/${messageId}`);
  }
}

export async function toggleChatGroupMessageReaction(params: {
  groupId: string;
  messageId: string;
  uid: string;
  emoji: string;
  currentReactions?: Record<string, string[]>;
}): Promise<void> {
  const msgRef = doc(db, 'chatGroups', params.groupId, 'messages', params.messageId);
  const nextReactions: Record<string, string[]> = { ...(params.currentReactions || {}) };
  const list = Array.isArray(nextReactions[params.emoji]) ? [...nextReactions[params.emoji]] : [];
  if (list.includes(params.uid)) {
    const filtered = list.filter((u) => u !== params.uid);
    if (filtered.length > 0) nextReactions[params.emoji] = filtered;
    else delete nextReactions[params.emoji];
  } else {
    nextReactions[params.emoji] = [...list, params.uid].slice(0, 100);
  }
  try {
    await updateDoc(msgRef, { reactions: nextReactions });
  } catch {}
}
