/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  CornerUpLeft,
  Crown,
  Info,
  Loader2,
  LogIn,
  MessageSquare,
  MoreVertical,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smile,
  Trash2,
  UserCheck,
  VolumeX,
  X,
} from 'lucide-react';
import { ChatConversationRecord, ChatMessageRecord, GoogleAccountRecord } from '../types/chess';
import {
  CHAT_MAX_MESSAGE_LENGTH,
  deleteChatMessage,
  getUserChatCooldownRemainingMs,
  markConversationRead,
  ReplyQuoteRef,
  sendChatMessage,
  setConversationChatBlocked,
  setConversationSpamMute,
  subscribeConversationMessages,
  toggleMessageReaction,
} from '../utils/messaging';
import { resolveEffectiveAccountAvatar, resolveEffectiveAccountName, UserAvatar } from '../utils/avatarPresets';
import { CONTEXT_ACTION_EVENT, ContextActionDetail } from '../utils/contextActions';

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
  lastSenderRole: 'admin' | 'user';
  unreadByAdmin: number;
  chatBlocked: boolean;
  spamMutedUntilMs: number;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EMOJI_PALETTE = [
  '😀', '😂', '🥹', '😎', '🤔', '🔥',
  '❤️', '👍', '👏', '🙌', '🙏', '💯',
  '♟️', '👑', '🏆', '⚡', '🎯', '🚀',
  '😮', '😢', '🤝', '✅', '🎉', '♟',
];

const WHATSAPP_WALLPAPER_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140" fill="none"><g stroke="#ffffff" stroke-opacity="0.045" stroke-width="1.2"><circle cx="24" cy="24" r="7"/><path d="M98 16l7 14H91l7-14z"/><rect x="58" y="54" width="12" height="12" rx="3" transform="rotate(15 64 60)"/><path d="M18 98c4-6 12-6 16 0"/><path d="M104 94l10 10M114 94l-10 10"/><circle cx="72" cy="118" r="5"/><path d="M116 44c0 4-4 7-7 7s-7-3-7-7 7-11 7-11 7 7 7 11z"/><path d="M40 42l8-4-2 9-6-5z"/></g></svg>`
);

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
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return formatChatTime(ms);
  }
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return 'Hier';
  }
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}

function formatPresenceStatus(account: GoogleAccountRecord | null, lastMsgMs: number): string {
  if (account?.isOnline) return 'en ligne';
  const ts = account?.lastSeenAt || lastMsgMs;
  if (!ts || ts <= 0) return 'hors ligne';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 2) return 'en ligne';
  const d = new Date(ts);
  const today = new Date();
  const timeStr = formatChatTime(ts);
  if (d.toDateString() === today.toDateString()) {
    return `vu(e) aujourd'hui à ${timeStr}`;
  }
  return `vu(e) le ${d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} à ${timeStr}`;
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

  // WhatsApp interactive state
  const [replyingTo, setReplyingTo] = useState<ReplyQuoteRef | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [showContactInfo, setShowContactInfo] = useState(false);
  const [showHeaderActionsMenu, setShowHeaderActionsMenu] = useState(false);
  const [activeReactionBarMsgId, setActiveReactionBarMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);

  // Admin inline block confirmation
  const [blockReasonPromptOpen, setBlockReasonPromptOpen] = useState(false);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [busyModeration, setBusyModeration] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Sync external initial selection
  useEffect(() => {
    if (initialSelectedUserId) {
      setSelectedUserId(initialSelectedUserId);
      onClearInitialSelectedUser?.();
    }
  }, [initialSelectedUserId, onClearInitialSelectedUser]);

  // 1-second timer for anti-spam countdowns & online status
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
        lastMessagePreview: 'Cliquez pour démarrer une discussion',
        lastMessageAtMs: 0,
        lastSenderRole: 'admin',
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
        lastMessagePreview: conv.lastMessagePreview || 'Discussion ouverte',
        lastMessageAtMs: conv.lastMessageAtMs || 0,
        lastSenderRole: conv.lastSenderRole,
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
    setReplyingTo(null);
    setEmojiPickerOpen(false);
    setInChatSearchOpen(false);
    setInChatSearchQuery('');
    setShowHeaderActionsMenu(false);
    setActiveReactionBarMsgId(null);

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

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
  }, []);

  // Auto scroll to bottom when new messages arrive
  useEffect(() => {
    scrollToBottom(true);
  }, [messages.length, activeThreadId, scrollToBottom]);

  const jumpToMessage = useCallback((messageId: string) => {
    const el = messageRefs.current[messageId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
    }, 1600);
  }, []);

  const handleToggleReaction = useCallback(
    async (msg: ChatMessageRecord, emoji: string) => {
      if (!activeThreadId) return;
      const role = isOwnerAdmin ? 'admin' : 'user';
      const currentEmoji = role === 'admin' ? msg.reactionAdmin : msg.reactionUser;
      setActiveReactionBarMsgId(null);
      await toggleMessageReaction({
        conversationUserId: activeThreadId,
        messageId: msg.messageId,
        role,
        emoji,
        currentEmoji,
      });
    },
    [activeThreadId, isOwnerAdmin]
  );

  // Listen for right-click context actions targeting WhatsApp messages
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ContextActionDetail>).detail;
      if (!detail) return;
      if (detail.type === 'whatsapp:toggle-search') {
        setInChatSearchOpen((prev) => !prev);
        return;
      }
      if (detail.type === 'whatsapp:reply') {
        const targetMsg = messages.find((m) => m.messageId === detail.messageId);
        if (targetMsg) {
          setReplyingTo({
            messageId: targetMsg.messageId,
            senderName:
              targetMsg.senderRole === 'admin' ? 'Administration' : targetMsg.senderName,
            text: targetMsg.text,
          });
          textareaRef.current?.focus();
        }
      } else if (detail.type === 'whatsapp:react') {
        const targetMsg = messages.find((m) => m.messageId === detail.messageId);
        if (targetMsg) {
          handleToggleReaction(targetMsg, detail.emoji);
        }
      } else if (detail.type === 'whatsapp:delete' && isOwnerAdmin && activeThreadId) {
        deleteChatMessage(activeThreadId, detail.messageId)
          .then(() => onNotify('Message supprimé.', 'info'))
          .catch(() => {});
      }
    };
    window.addEventListener(CONTEXT_ACTION_EVENT, handler);
    return () => window.removeEventListener(CONTEXT_ACTION_EVENT, handler);
  }, [activeThreadId, handleToggleReaction, isOwnerAdmin, messages, onNotify]);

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
    setEmojiPickerOpen(false);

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
        replyTo: replyingTo,
        existingConversation: activeConversation,
      });

      if (!res.success) {
        setSendError(res.error || "Impossible d'envoyer le message.");
        return;
      }

      setDraftText('');
      setReplyingTo(null);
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
        setShowHeaderActionsMenu(false);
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
        setShowHeaderActionsMenu(false);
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
        <div className="rounded-3xl border border-white/[0.08] bg-[#111b21] p-7 text-center space-y-5 shadow-2xl">
          <div className="mx-auto h-14 w-14 rounded-2xl border border-[#00a884]/35 bg-[#00a884]/15 flex items-center justify-center text-[#00a884]">
            <MessageSquare className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-black text-white">Messagerie Directe</h2>
            <p className="text-sm text-[#8696a0] leading-relaxed">
              Connectez-vous avec votre compte Google pour discuter en direct avec l&apos;administration du site.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoogleLogin}
            className="inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] text-sm font-extrabold transition-colors min-h-[44px] cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            <span>Se connecter avec Google</span>
          </button>
        </div>
      </div>
    );
  }

  // Visible messages filtered by optional in-chat search
  const displayedMessages = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q)
    );
  }, [inChatSearchQuery, messages]);

  // Group messages by day label
  const groupedMessages: { day: string; items: ChatMessageRecord[] }[] = [];
  for (const m of displayedMessages) {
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

  // Determine read watermark for outgoing ticks
  const peerReadWatermarkMs = isOwnerAdmin
    ? activeConversation?.lastReadByUserAtMs ??
      (activeConversation && activeConversation.unreadByUser === 0
        ? activeConversation.lastMessageAtMs
        : 0)
    : activeConversation?.lastReadByAdminAtMs ??
      (activeConversation && activeConversation.unreadByAdmin === 0
        ? activeConversation.lastMessageAtMs
        : 0);

  const renderReadReceipt = (msg: ChatMessageRecord) => {
    const isMine = isOwnerAdmin
      ? msg.senderRole === 'admin'
      : msg.senderRole === 'user';
    if (!isMine) return null;
    const isRead = Boolean(peerReadWatermarkMs && msg.createdAtMs <= peerReadWatermarkMs);
    return (
      <span
        className={`inline-flex items-center ml-1 ${
          isRead ? 'text-[#53bdeb]' : 'text-[#8696a0]'
        }`}
        title={isRead ? 'Lu' : 'Remis'}
      >
        <CheckCheck className="h-3.5 w-3.5" />
      </span>
    );
  };

  const renderMessageThread = () => {
    if (isOwnerAdmin && !selectedThread) {
      return (
        <div
          className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4 bg-[#222e35] relative overflow-hidden"
          style={{
            backgroundImage: `url("data:image/svg+xml,${WHATSAPP_WALLPAPER_SVG}")`,
          }}
        >
          <div className="h-20 w-20 rounded-full border border-[#00a884]/35 bg-[#00a884]/12 flex items-center justify-center text-[#00a884] shadow-lg">
            <MessageSquare className="h-9 w-9" />
          </div>
          <div className="space-y-1.5 max-w-md">
            <h3 className="text-xl font-bold text-[#e9edef]">Messagerie Road to 2000</h3>
            <p className="text-xs text-[#8696a0] leading-relaxed">
              Sélectionnez une discussion à gauche pour échanger en temps réel avec vos utilisateurs, répondre aux messages, réagir ou modérer le spam.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 text-[11px] text-[#8696a0] pt-2">
            <ShieldCheck className="h-3.5 w-3.5 text-[#00a884]" />
            <span>Messages chiffrés Firestore · Anti-spam actif</span>
          </div>
        </div>
      );
    }

    const subtitleStatus =
      isOwnerAdmin && selectedThread
        ? selectedThread.chatBlocked
          ? 'Bloqué de la messagerie'
          : formatPresenceStatus(selectedThread.account, selectedThread.lastMessageAtMs)
        : 'en ligne · Support Administration';

    return (
      <div
        className="flex-1 flex flex-col min-h-0 relative"
        data-ctx-zone="whatsapp-thread"
      >
        {/* Authentic WhatsApp Top Bar (#202c33) */}
        <div className="px-3 sm:px-4 py-2.5 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0 z-20">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {isOwnerAdmin && (
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                className="lg:hidden h-9 w-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#aebac1] hover:text-white shrink-0 cursor-pointer"
                aria-label="Retour aux discussions"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => isOwnerAdmin && setShowContactInfo((prev) => !prev)}
              className="flex items-center gap-2.5 sm:gap-3 min-w-0 text-left cursor-pointer group"
            >
              <div className="relative shrink-0">
                {isOwnerAdmin && selectedThread ? (
                  <UserAvatar
                    photoUrl={selectedThread.photoUrl}
                    name={selectedThread.displayName}
                    size="sm"
                    rounded="full"
                  />
                ) : (
                  <div className="h-10 w-10 rounded-full border border-[#00a884]/40 bg-[#005c4b] flex items-center justify-center text-[#e9edef]">
                    <Crown className="h-5 w-5 text-[#facc15]" />
                  </div>
                )}
                {(!isOwnerAdmin || selectedThread?.account?.isOnline) && (
                  <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#00a884] ring-2 ring-[#202c33]" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-[#e9edef] truncate group-hover:underline">
                    {isOwnerAdmin && selectedThread
                      ? selectedThread.displayName
                      : 'Administration Road to 2000'}
                  </h2>
                  {isOwnerAdmin && selectedThread?.chatBlocked && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                      Bloqué
                    </span>
                  )}
                  {isOwnerAdmin && adminSelectedUserSpamMutedSec > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold tabular-nums">
                      Mute {adminSelectedUserSpamMutedSec}s
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#8696a0] truncate">
                  {subtitleStatus}
                </p>
              </div>
            </button>
          </div>

          {/* WhatsApp Header Action Icons */}
          <div className="flex items-center gap-1 shrink-0 relative">
            <button
              type="button"
              onClick={() => {
                setInChatSearchOpen((prev) => !prev);
                setInChatSearchQuery('');
              }}
              title="Rechercher dans la discussion"
              className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                inChatSearchOpen
                  ? 'bg-[#00a884]/20 text-[#00a884]'
                  : 'text-[#aebac1] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Search className="h-4.5 w-4.5" />
            </button>

            {isOwnerAdmin && selectedThread && (
              <>
                <button
                  type="button"
                  onClick={() => setShowContactInfo((prev) => !prev)}
                  title="Infos du contact"
                  className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
                    showContactInfo
                      ? 'bg-[#00a884]/20 text-[#00a884]'
                      : 'text-[#aebac1] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Info className="h-4.5 w-4.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowHeaderActionsMenu((prev) => !prev)}
                  title="Options de modération"
                  className="h-9 w-9 rounded-full flex items-center justify-center text-[#aebac1] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                >
                  <MoreVertical className="h-4.5 w-4.5" />
                </button>

                {showHeaderActionsMenu && (
                  <div className="absolute right-0 top-11 w-56 rounded-xl bg-[#233138] border border-white/10 shadow-2xl py-1.5 z-40 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setShowContactInfo(true);
                        setShowHeaderActionsMenu(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[#e9edef] hover:bg-[#182229] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Info className="h-4 w-4 text-[#00a884]" />
                      <span>Infos du contact</span>
                    </button>

                    {adminSelectedUserSpamMutedSec > 0 ? (
                      <button
                        type="button"
                        disabled={busyModeration === 'mute'}
                        onClick={() => handleSpamMute(0)}
                        className="w-full px-3.5 py-2.5 text-left text-emerald-300 hover:bg-[#182229] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Check className="h-4 w-4" />
                        <span>Lever mute anti-spam</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyModeration === 'mute'}
                        onClick={() => handleSpamMute(5)}
                        className="w-full px-3.5 py-2.5 text-left text-amber-300 hover:bg-[#182229] flex items-center gap-2.5 cursor-pointer"
                      >
                        <VolumeX className="h-4 w-4" />
                        <span>Mute anti-spam (5 min)</span>
                      </button>
                    )}

                    {selectedThread.chatBlocked ? (
                      <button
                        type="button"
                        disabled={busyModeration === 'block'}
                        onClick={() => handleToggleBlock(false)}
                        className="w-full px-3.5 py-2.5 text-left text-emerald-300 hover:bg-[#182229] flex items-center gap-2.5 cursor-pointer"
                      >
                        <UserCheck className="h-4 w-4" />
                        <span>Débloquer ce contact</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyModeration === 'block'}
                        onClick={() => {
                          setBlockReasonPromptOpen(true);
                          setShowHeaderActionsMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-rose-300 hover:bg-[#182229] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Ban className="h-4 w-4" />
                        <span>Bloquer ce contact</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* In-Chat Search Bar */}
        {inChatSearchOpen && (
          <div className="px-4 py-2 bg-[#111b21] border-b border-white/[0.06] flex items-center gap-2.5 shrink-0">
            <Search className="h-4 w-4 text-[#00a884] shrink-0" />
            <input
              type="text"
              autoFocus
              value={inChatSearchQuery}
              onChange={(e) => setInChatSearchQuery(e.target.value)}
              placeholder="Rechercher un mot dans les messages..."
              className="flex-1 bg-[#202c33] rounded-lg px-3 py-1.5 text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none"
            />
            {inChatSearchQuery && (
              <span className="text-[11px] font-mono text-[#8696a0] tabular-nums">
                {displayedMessages.length} résultat(s)
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setInChatSearchOpen(false);
                setInChatSearchQuery('');
              }}
              className="p-1 rounded-full text-[#8696a0] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Admin Block Reason Inline Bar */}
        {isOwnerAdmin && selectedThread && blockReasonPromptOpen && !selectedThread.chatBlocked && (
          <div className="px-4 py-2.5 border-b border-rose-500/25 bg-[#2a151b] flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
            <input
              type="text"
              maxLength={200}
              value={blockReasonInput}
              onChange={(e) => setBlockReasonInput(e.target.value)}
              placeholder="Motif du blocage (optionnel, ex : Spam répété)..."
              className="flex-1 rounded-lg border border-rose-500/35 bg-[#111b21] px-3 py-1.5 text-xs text-white placeholder-[#8696a0] focus:border-rose-400 focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyModeration === 'block'}
                onClick={() => handleToggleBlock(true)}
                className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                Confirmer blocage
              </button>
              <button
                type="button"
                onClick={() => {
                  setBlockReasonPromptOpen(false);
                  setBlockReasonInput('');
                }}
                className="px-2.5 py-1.5 rounded-lg border border-white/10 text-xs text-[#aebac1] hover:text-white cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        {/* WhatsApp Doodle Wallpaper Feed (#0b141a) */}
        <div
          ref={feedRef}
          data-ctx-zone="whatsapp-thread"
          onScroll={(e) => {
            const target = e.currentTarget;
            const distanceFromBottom = target.scrollHeight - target.scrollTop - target.clientHeight;
            setShowScrollBottomBtn(distanceFromBottom > 180);
          }}
          style={{
            backgroundColor: '#0b141a',
            backgroundImage: `url("data:image/svg+xml,${WHATSAPP_WALLPAPER_SVG}")`,
          }}
          className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-8 lg:px-12 py-4 space-y-3 relative"
        >
          {loadingMessages ? (
            <div className="h-full flex items-center justify-center gap-2 text-xs text-[#8696a0] py-12">
              <Loader2 className="h-4 w-4 animate-spin text-[#00a884]" />
              <span>Chargement de la discussion...</span>
            </div>
          ) : groupedMessages.length === 0 ? (
            <div className="py-10 flex flex-col items-center justify-center text-center max-w-sm mx-auto">
              <div className="rounded-xl bg-[#182229]/95 border border-white/[0.06] px-4 py-3 space-y-1.5 shadow-lg">
                <p className="text-xs font-semibold text-[#e9edef]">
                  {inChatSearchQuery
                    ? 'Aucun message ne correspond à votre recherche.'
                    : 'Aucun message pour le moment'}
                </p>
                {!inChatSearchQuery && (
                  <p className="text-[11px] text-[#8696a0] leading-relaxed">
                    {isOwnerAdmin
                      ? `Écrivez votre premier message à ${selectedThread?.displayName || 'cet utilisateur'}.`
                      : "Les échanges avec l'administration sont synchronisés en temps réel."}
                  </p>
                )}
              </div>
            </div>
          ) : (
            groupedMessages.map((group) => (
              <div key={group.day} className="space-y-1.5">
                {/* Sticky WhatsApp Date Chip */}
                <div className="sticky top-1 z-10 flex items-center justify-center py-1 pointer-events-none">
                  <span className="px-3 py-1 rounded-lg bg-[#182229]/95 border border-white/[0.05] text-[11px] font-medium text-[#8696a0] shadow">
                    {group.day}
                  </span>
                </div>

                <div className="space-y-1">
                  {group.items.map((msg, idx) => {
                    const prev = idx > 0 ? group.items[idx - 1] : null;
                    const isFirstInBurst =
                      !prev ||
                      prev.senderRole !== msg.senderRole ||
                      msg.createdAtMs - prev.createdAtMs > 180000;

                    const isMine = isOwnerAdmin
                      ? msg.senderRole === 'admin'
                      : msg.senderRole === 'user';

                    const myReaction = isOwnerAdmin ? msg.reactionAdmin : msg.reactionUser;
                    const reactionList = [msg.reactionAdmin, msg.reactionUser].filter(
                      (r): r is string => Boolean(r && r.trim())
                    );
                    const hasReactions = reactionList.length > 0;
                    const isHighlighted = highlightedMsgId === msg.messageId;

                    return (
                      <div
                        key={msg.messageId}
                        ref={(el) => {
                          messageRefs.current[msg.messageId] = el;
                        }}
                        data-ctx-zone="whatsapp-message"
                        data-ctx-message-id={msg.messageId}
                        data-ctx-message-mine={isMine ? 'true' : 'false'}
                        data-copy-value={msg.text}
                        data-ctx-label="Message"
                        className={`flex items-end gap-1.5 group relative ${
                          isFirstInBurst ? 'mt-2.5' : 'mt-0.5'
                        } ${hasReactions ? 'mb-3.5' : ''} ${
                          isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {/* Left-side hover quick controls for outgoing messages */}
                        {isMine && (
                          <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity mr-1 self-center">
                            {isOwnerAdmin && (
                              confirmDeleteMsgId === msg.messageId ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!activeThreadId) return;
                                    await deleteChatMessage(activeThreadId, msg.messageId);
                                    setConfirmDeleteMsgId(null);
                                    onNotify('Message supprimé.', 'info');
                                  }}
                                  className="px-2 py-1 rounded-md bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Supprimer ?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMsgId(msg.messageId)}
                                  title="Supprimer"
                                  className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setReplyingTo({
                                  messageId: msg.messageId,
                                  senderName:
                                    msg.senderRole === 'admin' ? 'Administration' : msg.senderName,
                                  text: msg.text,
                                });
                                textareaRef.current?.focus();
                              }}
                              title="Répondre"
                              className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <CornerUpLeft className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveReactionBarMsgId((cur) =>
                                  cur === msg.messageId ? null : msg.messageId
                                )
                              }
                              title="Réagir"
                              className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <Smile className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        {/* WhatsApp Bubble */}
                        <div
                          className={`relative max-w-[84%] sm:max-w-[68%] px-3 pt-1.5 pb-1.5 shadow-sm transition-all ${
                            isMine
                              ? `bg-[#005c4b] text-[#e9edef] rounded-lg ${
                                  isFirstInBurst ? 'rounded-tr-none' : ''
                                }`
                              : `bg-[#202c33] text-[#e9edef] rounded-lg ${
                                  isFirstInBurst ? 'rounded-tl-none' : ''
                                }`
                          } ${isHighlighted ? 'ring-2 ring-[#00a884]' : ''}`}
                        >
                          {/* Classic WhatsApp Top-Corner Tail Notch on Group Start */}
                          {isFirstInBurst && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-0 w-2.5 h-3 overflow-hidden pointer-events-none ${
                                isMine ? '-right-2' : '-left-2'
                              }`}
                            >
                              <svg viewBox="0 0 10 12" className="w-full h-full">
                                {isMine ? (
                                  <path d="M0,0 L10,0 L0,12 Z" fill="#005c4b" />
                                ) : (
                                  <path d="M10,0 L0,0 L10,12 Z" fill="#202c33" />
                                )}
                              </svg>
                            </span>
                          )}

                          {/* Optional Sender Name Label for Incoming Group Start */}
                          {!isMine && isFirstInBurst && (
                            <div
                              className={`text-[11px] font-bold mb-0.5 leading-tight ${
                                msg.senderRole === 'admin' ? 'text-[#00a884]' : 'text-[#53bdeb]'
                              }`}
                            >
                              {msg.senderRole === 'admin' ? 'Administration' : msg.senderName}
                            </div>
                          )}

                          {/* Quoted Reply Block Inside Bubble */}
                          {msg.replyToId && msg.replyToText && (
                            <button
                              type="button"
                              onClick={() => jumpToMessage(msg.replyToId!)}
                              className={`w-full text-left mb-1.5 rounded-md px-2.5 py-1.5 border-l-4 transition-colors cursor-pointer block ${
                                isMine
                                  ? 'bg-[#025143] border-[#06cf9c] hover:bg-[#02493d]'
                                  : 'bg-[#182229] border-[#53bdeb] hover:bg-[#141d23]'
                              }`}
                            >
                              <div
                                className={`text-[10px] font-bold truncate ${
                                  isMine ? 'text-[#06cf9c]' : 'text-[#53bdeb]'
                                }`}
                              >
                                {msg.replyToSender || 'Message'}
                              </div>
                              <div className="text-[11px] text-[#aebac1] line-clamp-2 break-words">
                                {msg.replyToText}
                              </div>
                            </button>
                          )}

                          {/* Message Body + Inline WhatsApp Bottom-Right Timestamp & Ticks */}
                          <div className="text-[13.5px] leading-[1.42] break-words whitespace-pre-wrap">
                            <span>{msg.text}</span>
                            <span className="inline-flex items-center gap-0.5 float-right ml-3 mt-1.5 text-[10px] font-mono text-[#ffffff99] select-none tabular-nums">
                              <span>{formatChatTime(msg.createdAtMs)}</span>
                              {renderReadReceipt(msg)}
                            </span>
                          </div>

                          {/* Floating Quick Reaction Tray */}
                          {activeReactionBarMsgId === msg.messageId && (
                            <div
                              className={`absolute -top-11 z-30 flex items-center gap-1 px-2 py-1 rounded-full bg-[#233138] border border-white/10 shadow-xl ${
                                isMine ? 'right-0' : 'left-0'
                              }`}
                            >
                              {QUICK_REACTIONS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => handleToggleReaction(msg, emoji)}
                                  className={`h-7 w-7 rounded-full flex items-center justify-center text-base hover:scale-125 transition-transform cursor-pointer ${
                                    myReaction === emoji ? 'bg-white/15' : ''
                                  }`}
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Pinned Reaction Pill(s) */}
                          {hasReactions && (
                            <button
                              type="button"
                              onClick={() =>
                                setActiveReactionBarMsgId((cur) =>
                                  cur === msg.messageId ? null : msg.messageId
                                )
                              }
                              className={`absolute -bottom-3 ${
                                isMine ? 'right-2' : 'left-2'
                              } inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#233138] border border-[#0b141a] text-xs shadow cursor-pointer`}
                            >
                              {reactionList.map((r, rIdx) => (
                                <span key={`${r}-${rIdx}`}>{r}</span>
                              ))}
                              {reactionList.length > 1 && (
                                <span className="text-[10px] text-[#aebac1] font-mono">
                                  {reactionList.length}
                                </span>
                              )}
                            </button>
                          )}
                        </div>

                        {/* Right-side hover quick controls for incoming messages */}
                        {!isMine && (
                          <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity ml-1 self-center">
                            <button
                              type="button"
                              onClick={() =>
                                setActiveReactionBarMsgId((cur) =>
                                  cur === msg.messageId ? null : msg.messageId
                                )
                              }
                              title="Réagir"
                              className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <Smile className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReplyingTo({
                                  messageId: msg.messageId,
                                  senderName:
                                    msg.senderRole === 'admin' ? 'Administration' : msg.senderName,
                                  text: msg.text,
                                });
                                textareaRef.current?.focus();
                              }}
                              title="Répondre"
                              className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <CornerUpLeft className="h-3.5 w-3.5" />
                            </button>
                            {isOwnerAdmin && (
                              confirmDeleteMsgId === msg.messageId ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!activeThreadId) return;
                                    await deleteChatMessage(activeThreadId, msg.messageId);
                                    setConfirmDeleteMsgId(null);
                                    onNotify('Message supprimé.', 'info');
                                  }}
                                  className="px-2 py-1 rounded-md bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Supprimer ?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMsgId(msg.messageId)}
                                  title="Supprimer"
                                  className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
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

          {/* Floating Scroll-to-Bottom Button */}
          {showScrollBottomBtn && (
            <button
              type="button"
              onClick={() => scrollToBottom(true)}
              aria-label="Aller en bas de la conversation"
              className="sticky bottom-3 left-[calc(100%-3rem)] z-20 h-10 w-10 rounded-full bg-[#202c33] hover:bg-[#2a3942] border border-white/10 text-[#aebac1] hover:text-white shadow-xl flex items-center justify-center cursor-pointer"
            >
              <ChevronDown className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* WhatsApp Reply Quote Banner + Emoji Picker + Bottom Composer (#202c33) */}
        <div className="bg-[#202c33] border-t border-white/[0.06] shrink-0 relative">
          {/* Quoted Reply Bar */}
          {replyingTo && !isChatBlockedForUser && (
            <div className="px-3 sm:px-4 pt-2.5 pb-1 flex items-center gap-2">
              <div className="flex-1 rounded-lg bg-[#182229] border-l-4 border-[#00a884] px-3 py-1.5 min-w-0">
                <div className="text-[11px] font-bold text-[#00a884] truncate">
                  Réponse à {replyingTo.senderName}
                </div>
                <div className="text-xs text-[#aebac1] truncate">{replyingTo.text}</div>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                aria-label="Annuler la réponse"
                className="h-8 w-8 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Emoji Picker Popover */}
          {emojiPickerOpen && !isChatBlockedForUser && (
            <div className="absolute bottom-full left-3 mb-2 w-64 rounded-2xl bg-[#233138] border border-white/10 shadow-2xl p-2.5 grid grid-cols-6 gap-1.5 z-30">
              {EMOJI_PALETTE.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setDraftText((prev) => `${prev}${em}`);
                    textareaRef.current?.focus();
                  }}
                  className="h-9 w-9 rounded-lg hover:bg-white/10 text-lg flex items-center justify-center cursor-pointer"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          <div className="px-3 sm:px-4 py-2.5 space-y-2">
            {isChatBlockedForUser ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 flex items-start gap-3">
                <ShieldOff className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs">
                  <p className="font-bold text-rose-200">
                    Vous avez été bloqué(e) de la messagerie par l&apos;administrateur.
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
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 flex items-center gap-2 text-xs text-amber-200">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>{sendError}</span>
                  </div>
                )}

                {!isOwnerAdmin && userCooldownRemainingSec > 0 && !sendError && (
                  <div className="rounded-xl border border-[#00a884]/30 bg-[#00a884]/10 px-3 py-1 flex items-center gap-2 text-[11px] text-[#aebac1] tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-[#00a884] shrink-0" />
                    <span>
                      Protection anti-spam : prochain message possible dans {userCooldownRemainingSec}s.
                    </span>
                  </div>
                )}

                <form onSubmit={handleSend} className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEmojiPickerOpen((prev) => !prev)}
                    aria-label="Choisir un emoji"
                    className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      emojiPickerOpen
                        ? 'bg-[#00a884]/20 text-[#00a884]'
                        : 'text-[#8696a0] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Smile className="h-5 w-5" />
                  </button>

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
                          ? `Écrire un message à ${selectedThread?.displayName || 'cet utilisateur'}`
                          : 'Écrivez un message'
                      }
                      className="w-full rounded-xl bg-[#2a3942] px-4 py-2.5 text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none resize-none max-h-32 leading-snug"
                    />
                    {draftText.length > 750 && (
                      <span className="absolute right-3 bottom-1.5 text-[10px] font-mono text-[#8696a0] tabular-nums">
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
                    aria-label="Envoyer le message"
                    className="h-11 w-11 rounded-full bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    {sending ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Send className="h-4.5 w-4.5" />
                    )}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ==============================================================
  // STANDARD USER CHAT WORKSPACE (1-TO-1 WHATSAPP WITH ADMIN)
  // ==============================================================
  if (!isOwnerAdmin) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="rounded-3xl border border-white/[0.08] bg-[#111b21] shadow-2xl overflow-hidden flex flex-col h-[calc(100vh-11.5rem)] min-h-[480px] max-h-[820px]">
          {renderMessageThread()}
        </div>
      </div>
    );
  }

  // ==============================================================
  // ADMIN WHATSAPP WEB SPLIT-PANE WORKSPACE
  // ==============================================================
  return (
    <div className="rounded-3xl border border-white/[0.08] bg-[#111b21] shadow-2xl overflow-hidden flex flex-col lg:grid lg:grid-cols-12 h-[calc(100vh-11rem)] min-h-[520px] max-h-[840px]">
      {/* Left WhatsApp Chats Sidebar (#111b21) */}
      <div
        className={`lg:col-span-4 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-white/[0.07] flex flex-col min-h-0 bg-[#111b21] ${
          selectedThread ? 'hidden lg:flex' : 'flex flex-1'
        }`}
      >
        {/* Top WhatsApp Left Header (#202c33) */}
        <div className="px-4 py-3 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-[#005c4b] border border-[#00a884]/40 flex items-center justify-center text-[#facc15]">
              <Crown className="h-4.5 w-4.5" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-[#e9edef] leading-tight">Discussions</h1>
              <p className="text-[11px] text-[#8696a0] tabular-nums">
                {unifiedThreads.length} contact(s)
                {totalUnreadForAdmin > 0 ? ` · ${totalUnreadForAdmin} non lu(s)` : ''}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#00a884]/15 text-[10px] font-bold text-[#00a884]">
            <ShieldCheck className="h-3 w-3" />
            <span>Anti-spam</span>
          </span>
        </div>

        {/* Search & Filter Chips */}
        <div className="px-3 py-2.5 space-y-2 border-b border-white/[0.06] shrink-0">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#8696a0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher ou démarrer une discussion"
              className="w-full rounded-lg bg-[#202c33] pl-9 pr-3 py-2 text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {[
              { id: 'all' as const, label: `Toutes (${unifiedThreads.length})` },
              { id: 'unread' as const, label: `Non lues (${totalUnreadForAdmin})` },
              { id: 'blocked' as const, label: `Bloqués (${totalBlockedForAdmin})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  filterMode === tab.id
                    ? 'bg-[#00a884]/20 text-[#00a884]'
                    : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Contact Rows */}
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
          {filteredThreads.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#8696a0]">
              Aucune discussion trouvée.
            </div>
          ) : (
            filteredThreads.map((item) => {
              const isSelected = selectedUserId === item.userId;
              const isMuted = item.spamMutedUntilMs > nowTick;
              const isReadByUser = Boolean(
                item.conversation?.lastReadByUserAtMs &&
                  item.lastMessageAtMs <= item.conversation.lastReadByUserAtMs
              );

              return (
                <button
                  key={item.userId}
                  type="button"
                  onClick={() => setSelectedUserId(item.userId)}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#2a3942]' : 'hover:bg-[#202c33]'
                  }`}
                >
                  <div className="relative shrink-0">
                    <UserAvatar
                      photoUrl={item.photoUrl}
                      name={item.displayName}
                      size="md"
                      rounded="full"
                    />
                    {item.account?.isOnline && (
                      <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#00a884] ring-2 ring-[#111b21]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[#e9edef] truncate">
                        {item.displayName}
                      </span>
                      <span
                        className={`text-[11px] font-mono shrink-0 tabular-nums ${
                          item.unreadByAdmin > 0 ? 'text-[#00a884] font-bold' : 'text-[#8696a0]'
                        }`}
                      >
                        {item.lastMessageAtMs > 0 ? formatShortRelative(item.lastMessageAtMs) : ''}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-[#8696a0] truncate flex items-center gap-1">
                        {item.lastMessageAtMs > 0 && item.lastSenderRole === 'admin' && (
                          <CheckCheck
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isReadByUser ? 'text-[#53bdeb]' : 'text-[#8696a0]'
                            }`}
                          />
                        )}
                        <span className="truncate">{item.lastMessagePreview}</span>
                      </p>

                      <div className="flex items-center gap-1 shrink-0">
                        {item.chatBlocked && (
                          <span title="Bloqué">
                            <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                          </span>
                        )}
                        {isMuted && (
                          <span title="Anti-spam actif">
                            <VolumeX className="h-3.5 w-3.5 text-amber-400" />
                          </span>
                        )}
                        {item.unreadByAdmin > 0 && (
                          <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#00a884] text-[#0b141a] text-[10px] font-black flex items-center justify-center tabular-nums">
                            {item.unreadByAdmin > 99 ? '99+' : item.unreadByAdmin}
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

      {/* Right Chat Canvas + Optional Contact Info Panel */}
      <div
        className={`lg:col-span-8 xl:col-span-8 flex min-h-0 ${
          selectedThread ? 'flex flex-1' : 'hidden lg:flex'
        }`}
      >
        {renderMessageThread()}

        {/* Optional WhatsApp Contact Info Drawer (Desktop) */}
        {showContactInfo && selectedThread && (
          <div className="hidden xl:flex w-72 border-l border-white/[0.07] bg-[#111b21] flex-col shrink-0">
            <div className="px-4 py-3 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between">
              <span className="text-xs font-bold text-[#e9edef]">Infos du contact</span>
              <button
                type="button"
                onClick={() => setShowContactInfo(false)}
                className="p-1 rounded-full text-[#8696a0] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-5 overflow-y-auto text-center">
              <div className="flex flex-col items-center gap-2.5">
                <UserAvatar
                  photoUrl={selectedThread.photoUrl}
                  name={selectedThread.displayName}
                  size="lg"
                  rounded="full"
                />
                <div>
                  <div className="text-sm font-bold text-[#e9edef]">
                    {selectedThread.displayName}
                  </div>
                  <div className="text-xs text-[#8696a0] break-all">{selectedThread.email}</div>
                </div>
              </div>

              <div className="rounded-xl bg-[#202c33] p-3 text-left space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#8696a0]">Statut chat</span>
                  <span
                    className={`font-bold ${
                      selectedThread.chatBlocked ? 'text-rose-400' : 'text-[#00a884]'
                    }`}
                  >
                    {selectedThread.chatBlocked ? 'Bloqué' : 'Autorisé'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8696a0]">Avertissements spam</span>
                  <span className="font-mono text-[#e9edef] tabular-nums">
                    {selectedThread.conversation?.spamStrikeCount || 0}
                  </span>
                </div>
                {selectedThread.account?.lastIp && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#8696a0]">Dernière IP</span>
                    <span className="font-mono text-[#e9edef]">{selectedThread.account.lastIp}</span>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                {adminSelectedUserSpamMutedSec > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleSpamMute(0)}
                    className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 cursor-pointer"
                  >
                    Lever mute anti-spam ({adminSelectedUserSpamMutedSec}s)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSpamMute(5)}
                    className="w-full py-2 px-3 rounded-xl bg-amber-500/15 text-amber-300 text-xs font-bold hover:bg-amber-500/25 cursor-pointer"
                  >
                    Mute anti-spam 5 min
                  </button>
                )}

                {selectedThread.chatBlocked ? (
                  <button
                    type="button"
                    onClick={() => handleToggleBlock(false)}
                    className="w-full py-2 px-3 rounded-xl bg-[#00a884] text-[#0b141a] text-xs font-extrabold hover:bg-[#06cf9c] cursor-pointer"
                  >
                    Débloquer utilisateur
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setBlockReasonPromptOpen(true)}
                    className="w-full py-2 px-3 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-bold hover:bg-rose-500/25 cursor-pointer"
                  >
                    Bloquer cet utilisateur
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
