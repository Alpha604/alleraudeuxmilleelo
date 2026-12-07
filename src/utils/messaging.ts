/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  ChatConversationRecord,
  ChatMessageRecord,
  ChatSenderRole,
  GoogleAccountRecord,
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
