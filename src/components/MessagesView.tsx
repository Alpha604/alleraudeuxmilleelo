/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  LogIn,
  MessageSquare,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserCheck,
  VolumeX,
} from 'lucide-react';
import { ChatConversationRecord, ChatMessageRecord, GoogleAccountRecord } from '../types/chess';
import {
  CHAT_MAX_MESSAGE_LENGTH,
  deleteChatMessage,
  getUserChatCooldownRemainingMs,
  markConversationRead,
  sendChatMessage,
  setConversationChatBlocked,
  setConversationSpamMute,
  subscribeConversationMessages,
} from '../utils/messaging';
import { resolveEffectiveAccountAvatar, resolveEffectiveAccountName, UserAvatar } from '../utils/avatarPresets';

interface MessagesViewProps {
  isSignedIn: boolean;
  isOwnerAdmin: boolean;
  currentUid: string | null;
  currentEmail: string | null;
  currentDisplayName: string;
  currentPhotoUrl: string;
  userConversation: ChatConversationRecord | null;
  adminConversations: ChatConversationRecord[];
  googleAccounts: GoogleAccountRecord[];
  initialSelectedUserId?: string | null;
  onClearInitialSelectedUser?: () => void;
  onGoogleLogin: () => void;
  onNotify: (message: string, type?: 'success' | 'warning' | 'info', title?: string) => void;
}

interface UnifiedThreadItem {
  userId: string;
  email: string;
  displayName: string;
  photoUrl: string;
  conversation: ChatConversationRecord | null;
  account: GoogleAccountRecord | null;
  lastMessagePreview: string;
  lastMessageAtMs: number;
  unreadByAdmin: number;
  chatBlocked: boolean;
  spamMutedUntilMs: number;
}

function formatChatTime(ms: number): string {
  if (!ms || ms <= 0) return '';
  try {
    return new Date(ms).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatChatDayLabel(ms: number): string {
  if (!ms || ms <= 0) return 'Conversation';
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === yesterday.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  });
}

function formatShortRelative(ms: number): string {
  if (!ms || ms <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "à l'instant";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} j`;
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  isSignedIn,
  isOwnerAdmin,
  currentUid,
  currentEmail,
  currentDisplayName,
  currentPhotoUrl,
  userConversation,
  adminConversations,
  googleAccounts,
  initialSelectedUserId = null,
  onClearInitialSelectedUser,
  onGoogleLogin,
  onNotify,
}) => {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(initialSelectedUserId);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'blocked'>('all');
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Admin inline block confirmation
  const [blockReasonPromptOpen, setBlockReasonPromptOpen] = useState(false);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [busyModeration, setBusyModeration] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Sync external initial selection
  useEffect(() => {
    if (initialSelectedUserId) {
      setSelectedUserId(initialSelectedUserId);
      onClearInitialSelectedUser?.();
    }
  }, [initialSelectedUserId, onClearInitialSelectedUser]);

  // 1-second timer for anti-spam countdowns & timestamps
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Build unified thread list for Admin (merges active conversations + all non-owner Google accounts)
  const unifiedThreads: UnifiedThreadItem[] = useMemo(() => {
    if (!isOwnerAdmin) return [];
    const byUid = new Map<string, UnifiedThreadItem>();

    for (const acc of googleAccounts) {
      if (acc.role === 'owner' || acc.uid === currentUid) continue;
      byUid.set(acc.uid, {
        userId: acc.uid,
        email: acc.email,
        displayName: resolveEffectiveAccountName(acc),
        photoUrl: resolveEffectiveAccountAvatar(acc),
        conversation: null,
        account: acc,
        lastMessagePreview: 'Aucun message pour le moment',
        lastMessageAtMs: 0,
        unreadByAdmin: 0,
        chatBlocked: false,
        spamMutedUntilMs: 0,
      });
    }

    for (const conv of adminConversations) {
      if (conv.userId === currentUid) continue;
      const existing = byUid.get(conv.userId);
      const account = existing?.account ?? null;
      byUid.set(conv.userId, {
        userId: conv.userId,
        email: conv.userEmail || account?.email || '',
        displayName: account ? resolveEffectiveAccountName(account) : conv.userDisplayName,
        photoUrl: account ? resolveEffectiveAccountAvatar(account) : conv.userPhotoUrl,
        conversation: conv,
        account,
        lastMessagePreview: conv.lastMessagePreview || 'Conversation ouverte',
        lastMessageAtMs: conv.lastMessageAtMs || 0,
        unreadByAdmin: conv.unreadByAdmin || 0,
        chatBlocked: conv.chatBlocked,
        spamMutedUntilMs: conv.spamMutedUntilMs || 0,
      });
    }

    return Array.from(byUid.values()).sort((a, b) => {
      if (a.unreadByAdmin !== b.unreadByAdmin) return b.unreadByAdmin - a.unreadByAdmin;
      if (a.lastMessageAtMs !== b.lastMessageAtMs) return b.lastMessageAtMs - a.lastMessageAtMs;
      const aSeen = a.account?.lastSeenAt || 0;
      const bSeen = b.account?.lastSeenAt || 0;
      return bSeen - aSeen;
    });
  }, [adminConversations, currentUid, googleAccounts, isOwnerAdmin]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedThreads.filter((item) => {
      if (filterMode === 'unread' && item.unreadByAdmin <= 0) return false;
      if (filterMode === 'blocked' && !item.chatBlocked) return false;
      if (!q) return true;
      return (
        item.displayName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [filterMode, searchQuery, unifiedThreads]);

  const activeThreadId = isOwnerAdmin ? selectedUserId : currentUid;

  const selectedThread = useMemo(() => {
    if (!isOwnerAdmin || !activeThreadId) return null;
    return unifiedThreads.find((t) => t.userId === activeThreadId) || null;
  }, [activeThreadId, isOwnerAdmin, unifiedThreads]);

  const activeConversation = isOwnerAdmin
    ? selectedThread?.conversation ?? null
    : userConversation;

  // Subscribe to messages for the active thread
  useEffect(() => {
    if (!isSignedIn || !activeThreadId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    setConfirmDeleteMsgId(null);
    setBlockReasonPromptOpen(false);
    setSendError(null);

    const unsub = subscribeConversationMessages(
      activeThreadId,
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      }
    );

    return () => unsub();
  }, [activeThreadId, isSignedIn]);

  // Mark conversation as read whenever active messages update
  useEffect(() => {
    if (!isSignedIn || !activeThreadId || !activeConversation) return;
    if (isOwnerAdmin && activeConversation.unreadByAdmin > 0) {
      markConversationRead(activeThreadId, 'admin');
    } else if (!isOwnerAdmin && activeConversation.unreadByUser > 0) {
      markConversationRead(activeThreadId, 'user');
    }
  }, [activeConversation, activeThreadId, isOwnerAdmin, isSignedIn, messages.length]);

  // Smooth scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeThreadId]);

  const userCooldownRemainingSec = useMemo(() => {
    if (isOwnerAdmin || !currentUid) return 0;
    const ms = getUserChatCooldownRemainingMs(currentUid, userConversation);
    return ms > 0 ? Math.ceil(ms / 1000) : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwnerAdmin, currentUid, userConversation, nowTick]);

  const isChatBlockedForUser = !isOwnerAdmin && Boolean(userConversation?.chatBlocked);
  const adminSelectedUserSpamMutedSec =
    isOwnerAdmin && activeConversation && activeConversation.spamMutedUntilMs > nowTick
      ? Math.ceil((activeConversation.spamMutedUntilMs - nowTick) / 1000)
      : 0;

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (sending) return;

    const clean = draftText.trim();
    if (!clean) return;

    if (!currentUid || !currentEmail) {
      setSendError('Connexion Google requise.');
      return;
    }

    const targetUid = isOwnerAdmin ? selectedThread?.userId : currentUid;
    if (!targetUid) return;

    const targetEmail = isOwnerAdmin
      ? selectedThread?.email || activeConversation?.userEmail || ''
      : currentEmail;
    const targetName = isOwnerAdmin
      ? selectedThread?.displayName || activeConversation?.userDisplayName || 'Utilisateur'
      : currentDisplayName;
    const targetAvatar = isOwnerAdmin
      ? selectedThread?.photoUrl || activeConversation?.userPhotoUrl || ''
      : currentPhotoUrl;

    setSending(true);
    setSendError(null);

    try {
      const res = await sendChatMessage({
        conversationUserId: targetUid,
        conversationUserEmail: targetEmail || 'utilisateur@google.com',
        conversationUserDisplayName: targetName || 'Utilisateur',
        conversationUserPhotoUrl: targetAvatar || '',
        senderRole: isOwnerAdmin ? 'admin' : 'user',
        senderName: isOwnerAdmin ? 'Administration' : currentDisplayName,
        senderAvatar: currentPhotoUrl,
        text: clean,
        existingConversation: activeConversation,
      });

      if (!res.success) {
        setSendError(res.error || "Impossible d'envoyer le message.");
        return;
      }

      setDraftText('');
      textareaRef.current?.focus();
    } catch (err: any) {
      setSendError(err instanceof Error ? err.message : 'Erreur réseau lors de l’envoi.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleBlock = async (block: boolean) => {
    if (!selectedThread) return;
    const syntheticAccount: GoogleAccountRecord = selectedThread.account ?? {
      uid: selectedThread.userId,
      email: selectedThread.email,
      googleDisplayName: selectedThread.displayName,
      photoUrl: selectedThread.photoUrl,
      customPhotoUrl: '',
      role: 'viewer',
      status: 'active',
      statusReason: '',
      suspendedUntil: 0,
      canEditProfile: true,
      nameLocked: false,
      avatarLocked: false,
      forceDisconnectAt: 0,
      customName: '',
      customTag: '',
      tagColor: 'neutral',
      adminNote: '',
      firstSeenAt: Date.now(),
      lastSeenAt: Date.now(),
      connectionCount: 1,
      lastIp: '',
      ipHistory: [],
      lastDeviceType: 'desktop',
      lastBrowser: '',
      lastOs: '',
      lastVisitorId: '',
      lastOrigin: '',
    };

    setBusyModeration('block');
    try {
      const res = await setConversationChatBlocked(
        syntheticAccount,
        block,
        block ? blockReasonInput.trim() : ''
      );
      if (res.success) {
        setBlockReasonPromptOpen(false);
        setBlockReasonInput('');
        onNotify(
          block
            ? `${selectedThread.displayName} est maintenant bloqué(e) de la messagerie.`
            : `${selectedThread.displayName} peut de nouveau envoyer des messages.`,
          block ? 'warning' : 'success',
          'Modération Messagerie'
        );
      } else {
        onNotify(res.error || 'Action impossible.', 'warning');
      }
    } finally {
      setBusyModeration(null);
    }
  };

  const handleSpamMute = async (minutes: number) => {
    if (!selectedThread) return;
    const syntheticAccount: GoogleAccountRecord = selectedThread.account ?? {
      uid: selectedThread.userId,
      email: selectedThread.email,
      googleDisplayName: selectedThread.displayName,
      photoUrl: selectedThread.photoUrl,
      customPhotoUrl: '',
      role: 'viewer',
      status: 'active',
      statusReason: '',
      suspendedUntil: 0,
      canEditProfile: true,
      nameLocked: false,
      avatarLocked: false,
      forceDisconnectAt: 0,
      customName: '',
      customTag: '',
      tagColor: 'neutral',
      adminNote: '',
      firstSeenAt: Date.now(),
      lastSeenAt: Date.now(),
      connectionCount: 1,
      lastIp: '',
      ipHistory: [],
      lastDeviceType: 'desktop',
      lastBrowser: '',
      lastOs: '',
      lastVisitorId: '',
      lastOrigin: '',
    };

    setBusyModeration('mute');
    try {
      const res = await setConversationSpamMute(syntheticAccount, minutes);
      if (res.success) {
        onNotify(
          minutes > 0
            ? `Mute anti-spam de ${minutes} min appliqué à ${selectedThread.displayName}.`
            : `Mute anti-spam levé pour ${selectedThread.displayName}.`,
          minutes > 0 ? 'warning' : 'success',
          'Anti-Spam'
        );
      } else {
        onNotify(res.error || 'Action impossible.', 'warning');
      }
    } finally {
      setBusyModeration(null);
    }
  };

  // ==============================================================
  // NOT SIGNED IN VIEW
  // ==============================================================
  if (!isSignedIn) {
    return (
      <div className="max-w-xl mx-auto py-10 px-4">
        <div className="rounded-3xl border border-white/[0.08] bg-[#0e131d] p-7 text-center space-y-5 shadow-2xl">
          <div className="mx-auto h-14 w-14 rounded-2xl border border-[#facc15]/30 bg-[#facc15]/10 flex items-center justify-center text-[#facc15]">
            <MessageSquare className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-black text-white">Messagerie Directe</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Connectez-vous avec votre compte Google pour discuter directement avec l&apos;administration du site.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoogleLogin}
            className="inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-sm font-extrabold transition-colors min-h-[44px] cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            <span>Se connecter avec Google</span>
          </button>
        </div>
      </div>
    );
  }

  // Group messages by day label
  const groupedMessages: { day: string; items: ChatMessageRecord[] }[] = [];
  for (const m of messages) {
    const day = formatChatDayLabel(m.createdAtMs);
    const last = groupedMessages[groupedMessages.length - 1];
    if (!last || last.day !== day) {
      groupedMessages.push({ day, items: [m] });
    } else {
      last.items.push(m);
    }
  }

  const totalUnreadForAdmin = unifiedThreads.reduce((sum, t) => sum + t.unreadByAdmin, 0);
  const totalBlockedForAdmin = unifiedThreads.filter((t) => t.chatBlocked).length;

  const renderMessageThread = () => {
    if (isOwnerAdmin && !selectedThread) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
          <div className="h-14 w-14 rounded-2xl border border-white/[0.08] bg-[#0a0f17] flex items-center justify-center text-[#facc15]">
            <MessageSquare className="h-6 w-6" />
          </div>
          <div className="space-y-1 max-w-sm">
            <h3 className="text-base font-bold text-white">Sélectionnez une conversation</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Choisissez un utilisateur dans la liste à gauche pour lire ses messages, répondre en temps réel ou gérer son accès à la messagerie.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 flex flex-col min-h-0">
        {/* Thread Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] bg-[#0c1018] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {isOwnerAdmin && (
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                className="lg:hidden h-9 w-9 rounded-xl border border-white/[0.08] bg-[#080b11] flex items-center justify-center text-slate-300 hover:text-white shrink-0 cursor-pointer"
                aria-label="Retour aux conversations"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}

            {isOwnerAdmin && selectedThread ? (
              <UserAvatar
                photoUrl={selectedThread.photoUrl}
                name={selectedThread.displayName}
                size="md"
                rounded="xl"
              />
            ) : (
              <div className="h-10 w-10 rounded-xl border border-[#facc15]/35 bg-[#facc15]/10 flex items-center justify-center text-[#facc15] shrink-0">
                <Crown className="h-5 w-5" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white truncate">
                  {isOwnerAdmin && selectedThread
                    ? selectedThread.displayName
                    : 'Administration · Propriétaire'}
                </h2>
                {isOwnerAdmin && selectedThread?.chatBlocked && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[10px] font-bold">
                    Bloqué du chat
                  </span>
                )}
                {isOwnerAdmin && adminSelectedUserSpamMutedSec > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold tabular-nums">
                    Anti-spam ({adminSelectedUserSpamMutedSec}s)
                  </span>
                )}
                {!isOwnerAdmin && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[10px] font-semibold">
                    Support Direct
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {isOwnerAdmin && selectedThread
                  ? selectedThread.email
                  : 'Échange sécurisé en temps réel · Protection anti-spam active'}
              </p>
            </div>
          </div>

          {/* Admin Moderation Toolbar */}
          {isOwnerAdmin && selectedThread && (
            <div className="flex flex-wrap items-center gap-2">
              {adminSelectedUserSpamMutedSec > 0 ? (
                <button
                  type="button"
                  disabled={busyModeration === 'mute'}
                  onClick={() => handleSpamMute(0)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-bold transition-colors min-h-[36px] cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Lever mute</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyModeration === 'mute'}
                  onClick={() => handleSpamMute(5)}
                  title="Appliquer un mute anti-spam de 5 minutes"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-xs font-semibold transition-colors min-h-[36px] cursor-pointer disabled:opacity-50"
                >
                  <VolumeX className="h-3.5 w-3.5" />
                  <span>Mute 5 min</span>
                </button>
              )}

              {selectedThread.chatBlocked ? (
                <button
                  type="button"
                  disabled={busyModeration === 'block'}
                  onClick={() => handleToggleBlock(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-extrabold transition-colors min-h-[36px] cursor-pointer disabled:opacity-50"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Débloquer</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyModeration === 'block'}
                  onClick={() => setBlockReasonPromptOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/12 hover:bg-rose-500/22 text-rose-300 text-xs font-bold transition-colors min-h-[36px] cursor-pointer disabled:opacity-50"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>Bloquer utilisateur</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Admin Block Reason Inline Bar */}
        {isOwnerAdmin && selectedThread && blockReasonPromptOpen && !selectedThread.chatBlocked && (
          <div className="px-4 sm:px-5 py-3 border-b border-rose-500/25 bg-rose-500/[0.06] flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
            <input
              type="text"
              maxLength={200}
              value={blockReasonInput}
              onChange={(e) => setBlockReasonInput(e.target.value)}
              placeholder="Motif du blocage (optionnel, ex : Spam répété)..."
              className="flex-1 rounded-xl border border-rose-500/35 bg-[#080b11] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-rose-400 focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyModeration === 'block'}
                onClick={() => handleToggleBlock(true)}
                className="px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-50"
              >
                Confirmer blocage
              </button>
              <button
                type="button"
                onClick={() => {
                  setBlockReasonPromptOpen(false);
                  setBlockReasonInput('');
                }}
                className="px-3 py-2 rounded-xl border border-white/10 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 bg-[#090d14]">
          {loadingMessages ? (
            <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400 py-12">
              <Loader2 className="h-4 w-4 animate-spin text-[#facc15]" />
              <span>Chargement des messages...</span>
            </div>
          ) : groupedMessages.length === 0 ? (
            <div className="py-12 text-center space-y-2.5 max-w-sm mx-auto">
              <div className="mx-auto h-11 w-11 rounded-2xl border border-white/[0.08] bg-[#0e131d] flex items-center justify-center text-slate-400">
                <MessageSquare className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-white">Aucun message pour le moment</p>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isOwnerAdmin
                  ? `Démarrez une discussion directe avec ${selectedThread?.displayName || 'cet utilisateur'}.`
                  : "Envoyez un message ci-dessous pour contacter directement l'administrateur."}
              </p>
            </div>
          ) : (
            groupedMessages.map((group) => (
              <div key={group.day} className="space-y-3">
                <div className="flex items-center justify-center">
                  <span className="px-3 py-1 rounded-full bg-[#111824] border border-white/[0.06] text-[10px] font-semibold text-slate-400">
                    {group.day}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {group.items.map((msg) => {
                    const isMine = isOwnerAdmin
                      ? msg.senderRole === 'admin'
                      : msg.senderRole === 'user';

                    return (
                      <div
                        key={msg.messageId}
                        data-ctx-action="copy-message"
                        data-copy-value={msg.text}
                        data-ctx-label="Message"
                        className={`flex items-end gap-2.5 group ${
                          isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {!isMine && (
                          <div className="shrink-0 mb-0.5">
                            {msg.senderRole === 'admin' ? (
                              <div className="h-7 w-7 rounded-lg bg-[#facc15]/15 border border-[#facc15]/35 flex items-center justify-center text-[#facc15]">
                                <Crown className="h-3.5 w-3.5" />
                              </div>
                            ) : (
                              <UserAvatar
                                photoUrl={msg.senderAvatar || selectedThread?.photoUrl}
                                name={msg.senderName}
                                size="xs"
                                rounded="xl"
                              />
                            )}
                          </div>
                        )}

                        <div
                          className={`relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 border text-sm leading-relaxed break-words whitespace-pre-wrap ${
                            isMine
                              ? 'bg-[#132033] border-sky-400/25 text-slate-100 rounded-br-md'
                              : msg.senderRole === 'admin'
                              ? 'bg-[#1a1811] border-[#facc15]/30 text-amber-50 rounded-bl-md'
                              : 'bg-[#111723] border-white/[0.08] text-slate-100 rounded-bl-md'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 mb-1">
                            <span
                              className={`text-[10px] font-bold ${
                                msg.senderRole === 'admin' ? 'text-[#facc15]' : 'text-sky-300'
                              }`}
                            >
                              {msg.senderRole === 'admin' ? 'Administration' : msg.senderName}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                              {formatChatTime(msg.createdAtMs)}
                            </span>
                          </div>
                          <p className="text-[13px] text-slate-100">{msg.text}</p>
                        </div>

                        {isOwnerAdmin && (
                          <div className="shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                            {confirmDeleteMsgId === msg.messageId ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!activeThreadId) return;
                                  await deleteChatMessage(activeThreadId, msg.messageId);
                                  setConfirmDeleteMsgId(null);
                                  onNotify('Message supprimé.', 'info');
                                }}
                                className="px-2 py-1 rounded-lg bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Supprimer ?
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMsgId(msg.messageId)}
                                title="Supprimer ce message"
                                className="h-7 w-7 rounded-lg border border-white/[0.08] bg-[#0e131d] hover:border-rose-500/40 text-slate-400 hover:text-rose-400 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Blocked / Anti-Spam Alert & Message Composer */}
        <div className="border-t border-white/[0.08] bg-[#0c1018] p-3.5 sm:p-4 space-y-2.5 shrink-0">
          {isChatBlockedForUser ? (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex items-start gap-3">
              <ShieldOff className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <p className="font-bold text-rose-200">
                  Vous avez été bloqué de la messagerie par l&apos;administrateur.
                </p>
                {userConversation?.chatBlockReason && (
                  <p className="text-rose-300/90">
                    Motif : {userConversation.chatBlockReason}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <>
              {sendError && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 flex items-center gap-2 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>{sendError}</span>
                </div>
              )}

              {!isOwnerAdmin && userCooldownRemainingSec > 0 && !sendError && (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 flex items-center gap-2 text-[11px] text-sky-200 tabular-nums">
                  <Clock className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span>
                    Protection anti-spam : prochain envoi disponible dans {userCooldownRemainingSec}s.
                  </span>
                </div>
              )}

              <form onSubmit={handleSend} className="flex items-end gap-2.5">
                <div className="flex-1 relative">
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    maxLength={CHAT_MAX_MESSAGE_LENGTH}
                    value={draftText}
                    onChange={(e) => {
                      setDraftText(e.target.value);
                      if (sendError) setSendError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={
                      isOwnerAdmin
                        ? `Répondre à ${selectedThread?.displayName || 'cet utilisateur'}...`
                        : "Écrivez votre message à l'administration..."
                    }
                    className="w-full rounded-2xl border border-white/[0.1] bg-[#080b11] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-[#facc15] focus:outline-none resize-none max-h-32 leading-snug"
                  />
                  {draftText.length > 750 && (
                    <span className="absolute right-3 bottom-1.5 text-[10px] font-mono text-slate-400 tabular-nums">
                      {draftText.length}/{CHAT_MAX_MESSAGE_LENGTH}
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={
                    sending ||
                    !draftText.trim() ||
                    (!isOwnerAdmin && userCooldownRemainingSec > 0)
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 rounded-2xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs sm:text-sm font-extrabold transition-colors min-h-[46px] shrink-0 cursor-pointer disabled:opacity-45"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">Envoyer</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  };

  // ==============================================================
  // STANDARD USER CHAT WORKSPACE (1-TO-1 WITH ADMIN)
  // ==============================================================
  if (!isOwnerAdmin) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="rounded-3xl border border-white/[0.08] bg-[#0c1018] shadow-2xl overflow-hidden flex flex-col h-[calc(100vh-12rem)] min-h-[460px] max-h-[760px]">
          {renderMessageThread()}
        </div>
      </div>
    );
  }

  // ==============================================================
  // ADMIN SPLIT-PANE MESSAGERIE WORKSPACE
  // ==============================================================
  return (
    <div className="rounded-3xl border border-white/[0.08] bg-[#0c1018] shadow-2xl overflow-hidden flex flex-col lg:grid lg:grid-cols-12 h-[calc(100vh-11.5rem)] min-h-[500px] max-h-[820px]">
      {/* Left Conversation Directory */}
      <div
        className={`lg:col-span-4 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col min-h-0 bg-[#0b0f17] ${
          selectedThread ? 'hidden lg:flex' : 'flex flex-1'
        }`}
      >
        <div className="p-4 border-b border-white/[0.08] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-[#facc15]/15 border border-[#facc15]/30 flex items-center justify-center text-[#facc15]">
                <MessageSquare className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-black text-white leading-tight">Messagerie Admin</h1>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  {unifiedThreads.length} utilisateur(s)
                  {totalUnreadForAdmin > 0 ? ` · ${totalUnreadForAdmin} non lu(s)` : ''}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-bold text-emerald-300">
              <ShieldCheck className="h-3 w-3" />
              <span>Anti-spam</span>
            </span>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un utilisateur..."
              className="w-full rounded-xl border border-white/[0.08] bg-[#070a10] pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-[#facc15] focus:outline-none"
            />
          </div>

          {/* Filters */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#070a10] p-1 border border-white/[0.06]">
            {[
              { id: 'all' as const, label: `Tous (${unifiedThreads.length})` },
              { id: 'unread' as const, label: `Non lus (${totalUnreadForAdmin})` },
              { id: 'blocked' as const, label: `Bloqués (${totalBlockedForAdmin})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-colors truncate cursor-pointer ${
                  filterMode === tab.id
                    ? 'bg-[#facc15] text-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Thread Items */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
          {filteredThreads.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-500">
              Aucun utilisateur trouvé pour ce filtre.
            </div>
          ) : (
            filteredThreads.map((item) => {
              const isSelected = selectedUserId === item.userId;
              const isMuted = item.spamMutedUntilMs > nowTick;
              return (
                <button
                  key={item.userId}
                  type="button"
                  onClick={() => setSelectedUserId(item.userId)}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#facc15]/45 bg-[#facc15]/10'
                      : 'border-transparent hover:border-white/[0.08] hover:bg-white/[0.03]'
                  }`}
                >
                  <UserAvatar
                    photoUrl={item.photoUrl}
                    name={item.displayName}
                    size="sm"
                    rounded="xl"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">
                        {item.displayName}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                        {item.lastMessageAtMs > 0 ? formatShortRelative(item.lastMessageAtMs) : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.lastMessagePreview}
                      </p>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.chatBlocked && (
                          <span title="Bloqué" className="inline-flex">
                            <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                          </span>
                        )}
                        {isMuted && (
                          <span title="Mute anti-spam" className="inline-flex">
                            <VolumeX className="h-3.5 w-3.5 text-amber-400" />
                          </span>
                        )}
                        {item.unreadByAdmin > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#facc15] text-black text-[10px] font-black flex items-center justify-center tabular-nums">
                            {item.unreadByAdmin > 9 ? '9+' : item.unreadByAdmin}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Conversation Thread */}
      <div
        className={`lg:col-span-8 xl:col-span-8 flex flex-col min-h-0 ${
          selectedThread ? 'flex flex-1' : 'hidden lg:flex'
        }`}
      >
        {renderMessageThread()}
      </div>
    </div>
  );
};
