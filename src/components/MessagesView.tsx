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
  ChevronRight,
  Clock,
  Copy,
  CornerUpLeft,
  Crown,
  Edit3,
  Globe,
  Hash,
  Info,
  Layers,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MessageSquare,
  MoreVertical,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smile,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ChatConversationRecord,
  ChatGroupKind,
  ChatGroupMessageRecord,
  ChatGroupRecord,
  ChatMessageRecord,
  GoogleAccountRecord,
  ModerationAlertRecord,
  PlatformFeatureConfig,
} from '../types/chess';
import {
  CHAT_MAX_MESSAGE_LENGTH,
  createChatGroup,
  createModerationAlert,
  deleteChatGroup,
  deleteChatGroupMessage,
  deleteChatMessage,
  deleteModerationAlert,
  findBannedWordsInText,
  getUserChatCooldownRemainingMs,
  joinPublicChatGroup,
  leaveChatGroup,
  markConversationRead,
  ReplyQuoteRef,
  resolveModerationAlert,
  sendChatGroupMessage,
  sendChatMessage,
  setConversationChatBlocked,
  setConversationSpamMute,
  subscribeChatGroupMessages,
  subscribeConversationMessages,
  toggleChatGroupMessageReaction,
  toggleMessageReaction,
  updateChatGroup,
} from '../utils/messaging';
import { requestChatVerification, updateGoogleAccountAdminMeta } from '../utils/googleAccounts';
import { DEFAULT_PLATFORM_CONFIG } from '../utils/personalAccounts';
import {
  formatRelativeTimeFr,
  resolveEffectiveAccountAvatar,
  resolveEffectiveAccountName,
  UserAvatar,
} from '../utils/avatarPresets';
import { CONTEXT_ACTION_EVENT, ContextActionDetail } from '../utils/contextActions';

interface MessagesViewProps {
  isSignedIn: boolean;
  isOwnerAdmin: boolean;
  currentUid: string | null;
  currentEmail: string | null;
  currentDisplayName: string;
  currentPhotoUrl: string;
  currentGoogleAccount?: GoogleAccountRecord | null;
  userConversation: ChatConversationRecord | null;
  adminConversations: ChatConversationRecord[];
  googleAccounts: GoogleAccountRecord[];
  chatGroups?: ChatGroupRecord[];
  moderationAlerts?: ModerationAlertRecord[];
  platformConfig?: PlatformFeatureConfig;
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

type LeftSection = 'dm' | 'groups' | 'communities';
type ActiveRoomSelection =
  | { kind: 'dm'; userId: string }
  | { kind: 'group'; groupId: string }
  | null;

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
  if (diffMin < 2 && account?.isOnline !== false) return 'en ligne';
  const d = new Date(ts);
  const today = new Date();
  const timeStr = formatChatTime(ts);
  if (d.toDateString() === today.toDateString()) {
    return `vu(e) aujourd'hui à ${timeStr}`;
  }
  return `vu(e) le ${d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} à ${timeStr}`;
}

function buildSyntheticAccount(
  userId: string,
  email: string,
  displayName: string,
  photoUrl: string,
  existingAccount: GoogleAccountRecord | null
): GoogleAccountRecord {
  return (
    existingAccount ?? {
      uid: userId,
      email,
      googleDisplayName: displayName,
      photoUrl,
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
    }
  );
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  isSignedIn,
  isOwnerAdmin,
  currentUid,
  currentEmail,
  currentDisplayName,
  currentPhotoUrl,
  currentGoogleAccount = null,
  userConversation,
  adminConversations,
  googleAccounts,
  chatGroups = [],
  moderationAlerts = [],
  platformConfig = DEFAULT_PLATFORM_CONFIG,
  initialSelectedUserId = null,
  onClearInitialSelectedUser,
  onGoogleLogin,
  onNotify,
}) => {
  const [leftSection, setLeftSection] = useState<LeftSection>('dm');
  const [activeSelection, setActiveSelection] = useState<ActiveRoomSelection>(() => {
    if (initialSelectedUserId) return { kind: 'dm', userId: initialSelectedUserId };
    if (!isOwnerAdmin && currentUid) return { kind: 'dm', userId: currentUid };
    return null;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [dmFilterMode, setDmFilterMode] = useState<'all' | 'unread' | 'blocked'>('all');
  const [adminQueueDrawer, setAdminQueueDrawer] = useState<'none' | 'validations' | 'alerts'>('none');

  // Messages states (DM + Group)
  const [dmMessages, setDmMessages] = useState<ChatMessageRecord[]>([]);
  const [groupMessages, setGroupMessages] = useState<ChatGroupMessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Composer & interactive states
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [replyingTo, setReplyingTo] = useState<ReplyQuoteRef | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [showContactInfo, setShowContactInfo] = useState(false);
  const [showRoomInfo, setShowRoomInfo] = useState(false);
  const [roomInfoMemberSearch, setRoomInfoMemberSearch] = useState('');
  const [busyRoomMemberUid, setBusyRoomMemberUid] = useState<string | null>(null);
  const [showHeaderActionsMenu, setShowHeaderActionsMenu] = useState(false);
  const [activeReactionBarMsgId, setActiveReactionBarMsgId] = useState<string | null>(null);
  const [mobileActionMsg, setMobileActionMsg] = useState<{
    kind: 'dm' | 'group';
    msgId: string;
    senderName: string;
    text: string;
    isMine: boolean;
  } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);

  // User Chat Verification Request state
  const [verificationNoteDraft, setVerificationNoteDraft] = useState('');
  const [submittingVerification, setSubmittingVerification] = useState(false);

  // Moderation states
  const [blockReasonPromptOpen, setBlockReasonPromptOpen] = useState(false);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [busyModeration, setBusyModeration] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);

  // Group / Community Create or Edit compact modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ChatGroupRecord | null>(null);
  const [grpKind, setGrpKind] = useState<ChatGroupKind>('group');
  const [grpName, setGrpName] = useState('');
  const [grpDescription, setGrpDescription] = useState('');
  const [grpCommunityId, setGrpCommunityId] = useState('');
  const [grpIsPublic, setGrpIsPublic] = useState(true);
  const [grpAllowMemberMessages, setGrpAllowMemberMessages] = useState(true);
  const [grpMemberUids, setGrpMemberUids] = useState<string[]>([]);
  const [savingGroup, setSavingGroup] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Sync external initial selection
  useEffect(() => {
    if (initialSelectedUserId) {
      setLeftSection('dm');
      setActiveSelection({ kind: 'dm', userId: initialSelectedUserId });
      setAdminQueueDrawer('none');
      onClearInitialSelectedUser?.();
    }
  }, [initialSelectedUserId, onClearInitialSelectedUser]);

  // Ensure standard users default to Administration DM when nothing is selected
  useEffect(() => {
    if (!isOwnerAdmin && currentUid && !activeSelection) {
      setActiveSelection({ kind: 'dm', userId: currentUid });
    }
  }, [isOwnerAdmin, currentUid, activeSelection]);

  // 1-second timer for anti-spam countdowns & online status
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const isChatVerified = useMemo(() => {
    if (isOwnerAdmin) return true;
    return Boolean(currentGoogleAccount?.chatVerified);
  }, [isOwnerAdmin, currentGoogleAccount?.chatVerified]);

  const chatVerificationStatus = useMemo(() => {
    if (isOwnerAdmin) return 'approved' as const;
    return currentGoogleAccount?.chatVerificationStatus || (currentGoogleAccount?.chatVerified ? 'approved' : 'none');
  }, [isOwnerAdmin, currentGoogleAccount?.chatVerificationStatus, currentGoogleAccount?.chatVerified]);

  const pendingVerificationAccounts = useMemo(() => {
    if (!isOwnerAdmin) return [];
    return googleAccounts
      .filter((a) => a.role !== 'owner' && !a.chatVerified && a.chatVerificationStatus === 'pending')
      .sort((a, b) => (b.chatVerificationRequestedAt || 0) - (a.chatVerificationRequestedAt || 0));
  }, [googleAccounts, isOwnerAdmin]);

  const openAlerts = useMemo(() => {
    if (!isOwnerAdmin) return [];
    return moderationAlerts.filter((a) => a.status === 'open');
  }, [moderationAlerts, isOwnerAdmin]);

  // Build unified DM thread list for Admin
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
        lastMessagePreview: acc.chatVerified ? 'Cliquez pour démarrer une discussion' : 'Chat non vérifié',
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
      return (b.account?.lastSeenAt || 0) - (a.account?.lastSeenAt || 0);
    });
  }, [adminConversations, currentUid, googleAccounts, isOwnerAdmin]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedThreads.filter((item) => {
      if (dmFilterMode === 'unread' && item.unreadByAdmin <= 0) return false;
      if (dmFilterMode === 'blocked' && !item.chatBlocked) return false;
      if (!q) return true;
      return (
        item.displayName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [dmFilterMode, searchQuery, unifiedThreads]);

  const groupsList = useMemo(
    () => chatGroups.filter((g) => g.kind === 'group'),
    [chatGroups]
  );
  const communitiesList = useMemo(
    () => chatGroups.filter((g) => g.kind === 'community'),
    [chatGroups]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groupsList.filter((g) => {
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [groupsList, searchQuery]);

  const filteredCommunities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return communitiesList.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [communitiesList, searchQuery]);

  const activeDmUserId =
    activeSelection?.kind === 'dm'
      ? isOwnerAdmin
        ? activeSelection.userId
        : currentUid
      : null;

  const activeGroupId = activeSelection?.kind === 'group' ? activeSelection.groupId : null;

  const selectedThread = useMemo(() => {
    if (!isOwnerAdmin || !activeDmUserId) return null;
    return unifiedThreads.find((t) => t.userId === activeDmUserId) || null;
  }, [activeDmUserId, isOwnerAdmin, unifiedThreads]);

  const selectedGroup = useMemo(() => {
    if (!activeGroupId) return null;
    return chatGroups.find((g) => g.groupId === activeGroupId) || null;
  }, [activeGroupId, chatGroups]);

  const selectedGroupChildGroups = useMemo(() => {
    if (!selectedGroup || selectedGroup.kind !== 'community') return [];
    return chatGroups.filter(
      (g) => g.kind === 'group' && g.communityId === selectedGroup.groupId
    );
  }, [chatGroups, selectedGroup]);

  const selectedGroupParentCommunity = useMemo(() => {
    if (!selectedGroup || selectedGroup.kind !== 'group' || !selectedGroup.communityId) {
      return null;
    }
    return chatGroups.find((c) => c.groupId === selectedGroup.communityId) || null;
  }, [chatGroups, selectedGroup]);

  const activeConversation = isOwnerAdmin
    ? selectedThread?.conversation ?? null
    : userConversation;

  // Subscribe to DM messages when a DM is selected
  useEffect(() => {
    if (!isSignedIn || !activeDmUserId) {
      setDmMessages([]);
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
    setShowRoomInfo(false);
    setActiveReactionBarMsgId(null);
    setMobileActionMsg(null);

    const unsub = subscribeConversationMessages(
      activeDmUserId,
      (list) => {
        setDmMessages(list);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      }
    );

    return () => unsub();
  }, [activeDmUserId, isSignedIn]);

  // Subscribe to Group / Community messages when a Group is selected
  useEffect(() => {
    if (!isSignedIn || !activeGroupId) {
      setGroupMessages([]);
      return;
    }

    setLoadingMessages(true);
    setConfirmDeleteMsgId(null);
    setSendError(null);
    setReplyingTo(null);
    setEmojiPickerOpen(false);
    setInChatSearchOpen(false);
    setInChatSearchQuery('');
    setShowHeaderActionsMenu(false);
    setShowContactInfo(false);
    setActiveReactionBarMsgId(null);
    setMobileActionMsg(null);

    const unsub = subscribeChatGroupMessages(
      activeGroupId,
      (list) => {
        setGroupMessages(list);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      }
    );

    return () => unsub();
  }, [activeGroupId, isSignedIn]);

  // Mark DM conversation read
  useEffect(() => {
    if (!isSignedIn || !activeDmUserId || !activeConversation) return;
    if (isOwnerAdmin && activeConversation.unreadByAdmin > 0) {
      markConversationRead(activeDmUserId, 'admin');
    } else if (!isOwnerAdmin && activeConversation.unreadByUser > 0) {
      markConversationRead(activeDmUserId, 'user');
    }
  }, [activeConversation, activeDmUserId, isOwnerAdmin, isSignedIn, dmMessages.length]);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
  }, []);

  useEffect(() => {
    scrollToBottom(true);
  }, [dmMessages.length, groupMessages.length, activeDmUserId, activeGroupId, scrollToBottom]);

  const jumpToMessage = useCallback((messageId: string) => {
    const el = messageRefs.current[messageId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
    }, 1600);
  }, []);

  const handleToggleDmReaction = useCallback(
    async (msg: ChatMessageRecord, emoji: string) => {
      if (!activeDmUserId || !isChatVerified) return;
      const role = isOwnerAdmin ? 'admin' : 'user';
      const currentEmoji = role === 'admin' ? msg.reactionAdmin : msg.reactionUser;
      setActiveReactionBarMsgId(null);
      await toggleMessageReaction({
        conversationUserId: activeDmUserId,
        messageId: msg.messageId,
        role,
        emoji,
        currentEmoji,
      });
    },
    [activeDmUserId, isChatVerified, isOwnerAdmin]
  );

  const handleToggleGroupReaction = useCallback(
    async (msg: ChatGroupMessageRecord, emoji: string) => {
      if (!activeGroupId || !currentUid || !isChatVerified) return;
      setActiveReactionBarMsgId(null);
      await toggleChatGroupMessageReaction({
        groupId: activeGroupId,
        messageId: msg.messageId,
        uid: currentUid,
        emoji,
        currentReactions: msg.reactions,
      });
    },
    [activeGroupId, currentUid, isChatVerified]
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
      if (
        detail.type !== 'whatsapp:reply' &&
        detail.type !== 'whatsapp:react' &&
        detail.type !== 'whatsapp:delete'
      ) {
        return;
      }

      if (activeSelection?.kind === 'group' && activeGroupId) {
        const targetGrpMsg = groupMessages.find((m) => m.messageId === detail.messageId);
        if (detail.type === 'whatsapp:reply' && targetGrpMsg && !targetGrpMsg.deleted) {
          setReplyingTo({
            messageId: targetGrpMsg.messageId,
            senderName:
              targetGrpMsg.senderRole === 'admin' ? 'Administration' : targetGrpMsg.senderName,
            text: targetGrpMsg.text,
          });
          textareaRef.current?.focus();
        } else if (detail.type === 'whatsapp:react' && targetGrpMsg && !targetGrpMsg.deleted) {
          handleToggleGroupReaction(targetGrpMsg, detail.emoji);
        } else if (detail.type === 'whatsapp:delete' && isOwnerAdmin) {
          deleteChatGroupMessage(activeGroupId, detail.messageId, true)
            .then(() => onNotify('Message supprimé.', 'info'))
            .catch(() => {});
        }
        return;
      }

      if (activeDmUserId) {
        const targetMsg = dmMessages.find((m) => m.messageId === detail.messageId);
        if (detail.type === 'whatsapp:reply' && targetMsg) {
          setReplyingTo({
            messageId: targetMsg.messageId,
            senderName:
              targetMsg.senderRole === 'admin' ? 'Administration' : targetMsg.senderName,
            text: targetMsg.text,
          });
          textareaRef.current?.focus();
        } else if (detail.type === 'whatsapp:react' && targetMsg) {
          handleToggleDmReaction(targetMsg, detail.emoji);
        } else if (detail.type === 'whatsapp:delete' && isOwnerAdmin) {
          deleteChatMessage(activeDmUserId, detail.messageId)
            .then(() => onNotify('Message supprimé.', 'info'))
            .catch(() => {});
        }
      }
    };
    window.addEventListener(CONTEXT_ACTION_EVENT, handler);
    return () => window.removeEventListener(CONTEXT_ACTION_EVENT, handler);
  }, [
    activeDmUserId,
    activeGroupId,
    activeSelection?.kind,
    dmMessages,
    groupMessages,
    handleToggleDmReaction,
    handleToggleGroupReaction,
    isOwnerAdmin,
    onNotify,
  ]);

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

  const isMemberOfSelectedGroup = useMemo(() => {
    if (!selectedGroup) return false;
    if (isOwnerAdmin) return true;
    return Boolean(currentUid && selectedGroup.memberUids.includes(currentUid));
  }, [currentUid, isOwnerAdmin, selectedGroup]);

  const runBannedWordsModerationCheck = async (
    text: string,
    threadType: 'dm' | 'group',
    threadId: string,
    threadName: string
  ): Promise<{ allowSend: boolean; matchedWords: string[] }> => {
    if (isOwnerAdmin) return { allowSend: true, matchedWords: [] };
    const mode = platformConfig?.bannedWordsMode || 'warn';
    const list = platformConfig?.bannedWords || [];
    if (mode === 'none' || list.length === 0) {
      return { allowSend: true, matchedWords: [] };
    }
    const matchedWords = findBannedWordsInText(text, list);
    if (matchedWords.length === 0) {
      return { allowSend: true, matchedWords: [] };
    }

    if (mode === 'block') {
      if (currentUid && currentEmail) {
        await createModerationAlert({
          uid: currentUid,
          email: currentEmail,
          displayName: currentDisplayName,
          photoUrl: currentPhotoUrl,
          threadType,
          threadId,
          threadName,
          messagePreview: text,
          matchedWords,
          actionTaken: 'blocked',
          modeAtTime: 'block',
        });
      }
      return { allowSend: false, matchedWords };
    }

    return { allowSend: true, matchedWords };
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (sending) return;

    const clean = draftText.trim();
    if (!clean) return;

    if (!currentUid || !currentEmail) {
      setSendError('Connexion Google requise.');
      return;
    }

    if (!isOwnerAdmin && !isChatVerified) {
      setSendError("Votre compte doit être validé par l'administrateur avant de pouvoir chatter.");
      return;
    }

    // CASE 1: GROUP / COMMUNITY MESSAGE
    if (activeSelection?.kind === 'group' && selectedGroup) {
      if (!isMemberOfSelectedGroup) {
        setSendError('Rejoignez ce salon avant d’envoyer un message.');
        return;
      }

      setSending(true);
      setSendError(null);
      setEmojiPickerOpen(false);

      try {
        const modCheck = await runBannedWordsModerationCheck(
          clean,
          'group',
          selectedGroup.groupId,
          selectedGroup.name
        );

        if (!modCheck.allowSend) {
          setSendError(
            `Envoi bloqué : terme interdit détecté (${modCheck.matchedWords.join(', ')}). L'administrateur a été averti.`
          );
          return;
        }

        const res = await sendChatGroupMessage({
          group: selectedGroup,
          senderUid: currentUid,
          senderRole: isOwnerAdmin ? 'admin' : 'user',
          senderName: isOwnerAdmin ? 'Administration' : currentDisplayName,
          senderPhotoUrl: currentPhotoUrl,
          text: clean,
          replyTo: replyingTo,
        });

        if (!res.success) {
          setSendError(res.error || "Impossible d'envoyer le message.");
          return;
        }

        if (modCheck.matchedWords.length > 0 && !isOwnerAdmin) {
          void createModerationAlert({
            uid: currentUid,
            email: currentEmail,
            displayName: currentDisplayName,
            photoUrl: currentPhotoUrl,
            threadType: 'group',
            threadId: selectedGroup.groupId,
            threadName: selectedGroup.name,
            messagePreview: clean,
            matchedWords: modCheck.matchedWords,
            actionTaken: 'flagged',
            modeAtTime: 'warn',
          });
        }

        setDraftText('');
        setReplyingTo(null);
        textareaRef.current?.focus();
      } catch (err: any) {
        setSendError(err instanceof Error ? err.message : 'Erreur réseau lors de l’envoi.');
      } finally {
        setSending(false);
      }
      return;
    }

    // CASE 2: DIRECT 1-TO-1 MESSAGE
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
      const modCheck = await runBannedWordsModerationCheck(
        clean,
        'dm',
        targetUid,
        'Discussion Directe'
      );

      if (!modCheck.allowSend) {
        setSendError(
          `Envoi bloqué : terme interdit détecté (${modCheck.matchedWords.join(', ')}). L'administrateur a été averti.`
        );
        return;
      }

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

      if (modCheck.matchedWords.length > 0 && !isOwnerAdmin) {
        void createModerationAlert({
          uid: currentUid,
          email: currentEmail,
          displayName: currentDisplayName,
          photoUrl: currentPhotoUrl,
          threadType: 'dm',
          threadId: targetUid,
          threadName: 'Discussion Directe',
          messagePreview: clean,
          matchedWords: modCheck.matchedWords,
          actionTaken: 'flagged',
          modeAtTime: 'warn',
        });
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

  const handleRequestVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid || submittingVerification) return;
    setSubmittingVerification(true);
    try {
      const res = await requestChatVerification(currentUid, verificationNoteDraft.trim());
      if (res.success) {
        onNotify(
          "Demande de validation WhatsNews envoyée à l'administrateur.",
          'success',
          'Demande envoyée'
        );
        setVerificationNoteDraft('');
      } else {
        onNotify(res.error || "Impossible d'envoyer la demande.", 'warning');
      }
    } finally {
      setSubmittingVerification(false);
    }
  };

  const handleDecisionChatVerification = async (
    acc: GoogleAccountRecord,
    approved: boolean
  ) => {
    setBusyModeration(`verify_${acc.uid}`);
    try {
      const res = await updateGoogleAccountAdminMeta(acc.uid, {
        chatVerified: approved,
        chatVerificationStatus: approved ? 'approved' : 'rejected',
      });
      if (res.success) {
        onNotify(
          approved
            ? `${resolveEffectiveAccountName(acc)} est maintenant vérifié(e) et peut discuter sur WhatsNews.`
            : `Demande refusée pour ${resolveEffectiveAccountName(acc)}.`,
          approved ? 'success' : 'info',
          'Vérification WhatsNews'
        );
      } else {
        onNotify(res.error || 'Action impossible.', 'warning');
      }
    } finally {
      setBusyModeration(null);
    }
  };

  const handleToggleBlock = async (block: boolean, targetUser?: UnifiedThreadItem) => {
    const thread = targetUser || selectedThread;
    if (!thread) return;
    const syntheticAccount = buildSyntheticAccount(
      thread.userId,
      thread.email,
      thread.displayName,
      thread.photoUrl,
      thread.account
    );

    setBusyModeration('block');
    try {
      const res = await setConversationChatBlocked(
        syntheticAccount,
        block,
        block ? blockReasonInput.trim() || 'Bloqué par modération WhatsNews' : ''
      );
      if (res.success) {
        setBlockReasonPromptOpen(false);
        setBlockReasonInput('');
        setShowHeaderActionsMenu(false);
        onNotify(
          block
            ? `${thread.displayName} est maintenant bloqué(e) de la messagerie.`
            : `${thread.displayName} peut de nouveau envoyer des messages.`,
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

  const handleSpamMute = async (minutes: number, targetUser?: UnifiedThreadItem) => {
    const thread = targetUser || selectedThread;
    if (!thread) return;
    const syntheticAccount = buildSyntheticAccount(
      thread.userId,
      thread.email,
      thread.displayName,
      thread.photoUrl,
      thread.account
    );

    setBusyModeration('mute');
    try {
      const res = await setConversationSpamMute(syntheticAccount, minutes);
      if (res.success) {
        setShowHeaderActionsMenu(false);
        onNotify(
          minutes > 0
            ? `Mute anti-spam de ${minutes} min appliqué à ${thread.displayName}.`
            : `Mute anti-spam levé pour ${thread.displayName}.`,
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

  // Group modal open helpers
  const openCreateGroupModal = (kind: ChatGroupKind, defaultCommunityId = '') => {
    setEditingGroup(null);
    setGrpKind(kind);
    setGrpName('');
    setGrpDescription('');
    setGrpCommunityId(kind === 'group' ? defaultCommunityId : '');
    setGrpIsPublic(true);
    setGrpAllowMemberMessages(true);
    setGrpMemberUids(currentUid ? [currentUid] : []);
    setConfirmDeleteGroup(false);
    setGroupModalOpen(true);
  };

  const openEditGroupModal = (group: ChatGroupRecord) => {
    setEditingGroup(group);
    setGrpKind(group.kind);
    setGrpName(group.name);
    setGrpDescription(group.description);
    setGrpCommunityId(group.communityId || '');
    setGrpIsPublic(group.isPublic);
    setGrpAllowMemberMessages(group.allowMemberMessages);
    setGrpMemberUids(group.memberUids || []);
    setConfirmDeleteGroup(false);
    setGroupModalOpen(true);
  };

  const handleSaveGroupModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingGroup) return;
    setSavingGroup(true);
    try {
      if (editingGroup) {
        const res = await updateChatGroup(editingGroup.groupId, {
          name: grpName,
          description: grpDescription,
          communityId: editingGroup.kind === 'group' ? grpCommunityId : '',
          isPublic: grpIsPublic,
          allowMemberMessages: grpAllowMemberMessages,
          memberUids: currentUid
            ? Array.from(new Set([currentUid, ...grpMemberUids]))
            : grpMemberUids,
        });
        if (res.success) {
          onNotify(
            `${editingGroup.kind === 'community' ? 'Communauté' : 'Groupe'} mis à jour.`,
            'success'
          );
          setGroupModalOpen(false);
        } else {
          onNotify(res.error || 'Erreur lors de la sauvegarde.', 'warning');
        }
      } else {
        const res = await createChatGroup({
          kind: grpKind,
          name: grpName,
          description: grpDescription,
          communityId: grpKind === 'group' ? grpCommunityId : '',
          isPublic: grpIsPublic,
          allowMemberMessages: grpAllowMemberMessages,
          memberUids: grpMemberUids,
          createdByName: currentDisplayName,
        });
        if (res.success && res.group) {
          onNotify(
            `${grpKind === 'community' ? 'Communauté' : 'Groupe'} « ${res.group.name} » créé.`,
            'success'
          );
          setLeftSection(grpKind === 'community' ? 'communities' : 'groups');
          setActiveSelection({ kind: 'group', groupId: res.group.groupId });
          setGroupModalOpen(false);
        } else {
          onNotify(res.error || 'Création impossible.', 'warning');
        }
      }
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteCurrentGroup = async () => {
    if (!editingGroup || savingGroup) return;
    setSavingGroup(true);
    try {
      const targetId = editingGroup.groupId;
      const res = await deleteChatGroup(targetId);
      if (res.success) {
        onNotify('Salon supprimé.', 'info');
        if (activeGroupId === targetId) {
          setActiveSelection(null);
        }
        setGroupModalOpen(false);
      } else {
        onNotify(res.error || 'Suppression impossible.', 'warning');
      }
    } finally {
      setSavingGroup(false);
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
            <h2 className="text-xl font-black text-white">Messagerie WhatsNews</h2>
            <p className="text-sm text-[#8696a0] leading-relaxed">
              Connectez-vous avec votre compte Google pour accéder aux discussions, groupes et communautés.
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

  // Visible DM messages filtered by search
  const displayedDmMessages = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!q) return dmMessages;
    return dmMessages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q)
    );
  }, [dmMessages, inChatSearchQuery]);

  // Visible Group messages filtered by search
  const displayedGroupMessages = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!q) return groupMessages;
    return groupMessages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q)
    );
  }, [groupMessages, inChatSearchQuery]);

  const groupedDmMessages: { day: string; items: ChatMessageRecord[] }[] = [];
  for (const m of displayedDmMessages) {
    const day = formatChatDayLabel(m.createdAtMs);
    const last = groupedDmMessages[groupedDmMessages.length - 1];
    if (!last || last.day !== day) groupedDmMessages.push({ day, items: [m] });
    else last.items.push(m);
  }

  const groupedRoomMessages: { day: string; items: ChatGroupMessageRecord[] }[] = [];
  for (const m of displayedGroupMessages) {
    const day = formatChatDayLabel(m.createdAt);
    const last = groupedRoomMessages[groupedRoomMessages.length - 1];
    if (!last || last.day !== day) groupedRoomMessages.push({ day, items: [m] });
    else last.items.push(m);
  }

  const totalUnreadForAdmin = unifiedThreads.reduce((sum, t) => sum + t.unreadByAdmin, 0);
  const totalBlockedForAdmin = unifiedThreads.filter((t) => t.chatBlocked).length;

  const peerReadWatermarkMs = isOwnerAdmin
    ? activeConversation?.lastReadByUserAtMs ??
      (activeConversation && activeConversation.unreadByUser === 0
        ? activeConversation.lastMessageAtMs
        : 0)
    : activeConversation?.lastReadByAdminAtMs ??
      (activeConversation && activeConversation.unreadByAdmin === 0
        ? activeConversation.lastMessageAtMs
        : 0);

  const renderDmReadReceipt = (msg: ChatMessageRecord) => {
    const isMine = isOwnerAdmin ? msg.senderRole === 'admin' : msg.senderRole === 'user';
    if (!isMine) return null;
    const isRead = Boolean(peerReadWatermarkMs && msg.createdAtMs <= peerReadWatermarkMs);
    return (
      <span
        className={`inline-flex items-center ml-1 ${isRead ? 'text-[#53bdeb]' : 'text-[#8696a0]'}`}
        title={isRead ? 'Lu' : 'Remis'}
      >
        <CheckCheck className="h-3.5 w-3.5" />
      </span>
    );
  };

  // Shared Verification Gate Card (for unverified non-owner users)
  const renderVerificationLockGate = (compact = false) => {
    return (
      <div
        className={`${
          compact
            ? 'rounded-2xl border border-amber-500/35 bg-[#182229] p-4 space-y-3'
            : 'flex-1 flex items-center justify-center p-6 bg-[#0b141a]'
        }`}
      >
        <div
          className={
            compact
              ? 'space-y-3'
              : 'max-w-md w-full rounded-2xl border border-white/[0.08] bg-[#182229] p-6 space-y-4 shadow-2xl text-center'
          }
        >
          <div className={`flex items-center gap-3 ${compact ? '' : 'flex-col text-center'}`}>
            <div className="h-11 w-11 rounded-2xl border border-[#facc15]/40 bg-[#facc15]/15 flex items-center justify-center text-[#facc15] shrink-0">
              {chatVerificationStatus === 'pending' ? (
                <Clock className="h-5 w-5" />
              ) : chatVerificationStatus === 'rejected' ? (
                <ShieldAlert className="h-5 w-5 text-rose-400" />
              ) : (
                <Lock className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white">
                {chatVerificationStatus === 'pending'
                  ? 'Validation WhatsNews en attente'
                  : chatVerificationStatus === 'rejected'
                  ? 'Demande WhatsNews non approuvée'
                  : 'Vérification requise avant de chatter'}
              </h3>
              <p className="text-xs text-[#aebac1] leading-relaxed">
                {chatVerificationStatus === 'pending'
                  ? "Votre demande a bien été transmise à l'administrateur. Vous pourrez envoyer des messages dès qu'elle sera approuvée."
                  : chatVerificationStatus === 'rejected'
                  ? "L'administrateur n'a pas encore validé votre accès. Vous pouvez envoyer une nouvelle demande avec une courte précision."
                  : "Pour protéger WhatsNews contre le spam, chaque utilisateur doit d'abord demander sa validation à l'administrateur."}
              </p>
            </div>
          </div>

          {chatVerificationStatus === 'pending' ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-200 flex items-center justify-between gap-2">
              <span className="font-semibold">
                Statut : En cours de vérification par l&apos;admin
              </span>
              {currentGoogleAccount?.chatVerificationRequestedAt ? (
                <span className="font-mono text-amber-300/90 shrink-0">
                  {formatRelativeTimeFr(currentGoogleAccount.chatVerificationRequestedAt, nowTick)}
                </span>
              ) : null}
            </div>
          ) : (
            <form onSubmit={handleRequestVerification} className="space-y-2.5 text-left">
              <input
                type="text"
                maxLength={200}
                value={verificationNoteDraft}
                onChange={(e) => setVerificationNoteDraft(e.target.value)}
                placeholder="Motif ou pseudo Chess.com (optionnel)..."
                className="w-full rounded-xl bg-[#2a3942] border border-white/10 px-3.5 py-2 text-xs text-white placeholder-[#8696a0] focus:border-[#00a884] focus:outline-none"
              />
              <button
                type="submit"
                disabled={submittingVerification}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] text-xs font-extrabold transition-colors disabled:opacity-50 cursor-pointer min-h-[40px]"
              >
                {submittingVerification ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserCheck className="h-4 w-4" />
                )}
                <span>
                  {chatVerificationStatus === 'rejected'
                    ? 'Renvoyer une demande de validation'
                    : 'Demander la validation à l’administrateur'}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    );
  };

  // ==============================================================
  // ADMIN PANEL: PENDING VERIFICATIONS OR BANNED-WORD ALERTS
  // ==============================================================
  const renderAdminModerationDrawer = () => {
    if (!isOwnerAdmin || adminQueueDrawer === 'none') return null;

    if (adminQueueDrawer === 'validations') {
      return (
        <div className="flex-1 flex flex-col min-h-0 bg-[#0b141a]">
          <div className="px-4 py-3 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setAdminQueueDrawer('none')}
                className="h-8 w-8 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#aebac1] hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <h2 className="text-sm font-bold text-white">Demandes de validation WhatsNews</h2>
                <p className="text-[11px] text-[#8696a0]">
                  Approuvez ou refusez les comptes autorisés à discuter sur WhatsNews.
                </p>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3">
            {pendingVerificationAccounts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#111b21] p-10 text-center space-y-2">
                <CheckCircleIcon />
                <p className="text-xs text-[#aebac1] font-semibold">
                  Aucune demande de validation en attente.
                </p>
              </div>
            ) : (
              pendingVerificationAccounts.map((acc) => {
                const name = resolveEffectiveAccountName(acc);
                const avatar = resolveEffectiveAccountAvatar(acc);
                const busy = busyModeration === `verify_${acc.uid}`;
                return (
                  <div
                    key={acc.uid}
                    className="rounded-2xl border border-white/[0.08] bg-[#182229] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <UserAvatar photoUrl={avatar} name={name} size="md" rounded="full" />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white truncate">{name}</span>
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold">
                            En attente
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-[#8696a0] truncate">{acc.email}</p>
                        {acc.chatVerificationNote && (
                          <p className="text-xs text-[#e9edef] bg-[#111b21] rounded-lg px-2.5 py-1.5 border border-white/[0.06]">
                            « {acc.chatVerificationNote} »
                          </p>
                        )}
                        {acc.chatVerificationRequestedAt ? (
                          <p className="text-[10px] text-[#8696a0]">
                            Demandé {formatRelativeTimeFr(acc.chatVerificationRequestedAt, nowTick)}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecisionChatVerification(acc, true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Approuver</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecisionChatVerification(acc, false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <UserX className="h-3.5 w-3.5" />
                        <span>Refuser</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    }

    // Alerts drawer
    return (
      <div className="flex-1 flex flex-col min-h-0 bg-[#0b141a]">
        <div className="px-4 py-3 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAdminQueueDrawer('none')}
              className="h-8 w-8 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#aebac1] hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h2 className="text-sm font-bold text-white">Alertes Mots &amp; Abréviations Interdits</h2>
              <p className="text-[11px] text-[#8696a0]">
                Mode actuel :{' '}
                <strong className="text-[#facc15]">
                  {platformConfig.bannedWordsMode === 'block'
                    ? 'Bloquer automatiquement'
                    : platformConfig.bannedWordsMode === 'warn'
                    ? 'Autoriser et signaler à l’admin'
                    : 'Désactivé (ne rien faire)'}
                </strong>
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3">
          {moderationAlerts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#111b21] p-10 text-center space-y-2">
              <ShieldCheck className="h-8 w-8 mx-auto text-[#00a884]" />
              <p className="text-xs text-[#aebac1] font-semibold">
                Aucune alerte de mot interdit enregistrée.
              </p>
            </div>
          ) : (
            moderationAlerts.map((alert) => {
              const matchedThread = unifiedThreads.find((t) => t.userId === alert.uid);
              return (
                <div
                  key={alert.alertId}
                  className={`rounded-2xl border p-4 space-y-3 ${
                    alert.status === 'open'
                      ? 'border-amber-500/40 bg-[#1b1914]'
                      : 'border-white/[0.06] bg-[#111b21] opacity-75'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        photoUrl={alert.photoUrl}
                        name={alert.displayName}
                        size="sm"
                        rounded="full"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-white">{alert.displayName}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              alert.actionTaken === 'blocked'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {alert.actionTaken === 'blocked' ? 'Message bloqué' : 'Signalement'}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[#aebac1] text-[10px]">
                            {alert.threadType === 'group' ? `Salon : ${alert.threadName}` : 'Message privé'}
                          </span>
                        </div>
                        <p className="text-[10px] font-mono text-[#8696a0]">
                          {alert.email} · {formatRelativeTimeFr(alert.createdAt, nowTick)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {alert.matchedWords.map((w) => (
                        <span
                          key={w}
                          className="px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/40 text-rose-200 text-[10px] font-mono font-bold"
                        >
                          {w}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0b141a] border border-white/[0.06] px-3 py-2 text-xs text-[#e9edef] break-words">
                    « {alert.messagePreview} »
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAdminQueueDrawer('none');
                        if (alert.threadType === 'group' && alert.threadId) {
                          setLeftSection('groups');
                          setActiveSelection({ kind: 'group', groupId: alert.threadId });
                        } else {
                          setLeftSection('dm');
                          setActiveSelection({ kind: 'dm', userId: alert.uid });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-xs font-semibold text-white cursor-pointer"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-[#00a884]" />
                      <span>Voir discussion</span>
                    </button>

                    {matchedThread && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSpamMute(5, matchedThread)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-bold cursor-pointer"
                        >
                          <VolumeX className="h-3.5 w-3.5" />
                          <span>Mute 5 min</span>
                        </button>

                        {!matchedThread.chatBlocked && (
                          <button
                            type="button"
                            onClick={() => handleToggleBlock(true, matchedThread)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Bloquer chat</span>
                          </button>
                        )}
                      </>
                    )}

                    {alert.status === 'open' ? (
                      <button
                        type="button"
                        onClick={() =>
                          resolveModerationAlert(alert.alertId, currentDisplayName).then(() =>
                            onNotify('Alerte marquée comme traitée.', 'info')
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00a884]/20 hover:bg-[#00a884]/30 text-[#00a884] text-xs font-bold ml-auto cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Marquer traité</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => deleteModerationAlert(alert.alertId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-neutral-400 hover:text-rose-300 text-xs font-semibold ml-auto cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Supprimer</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  // ==============================================================
  // RIGHT THREAD RENDERER (GROUP / COMMUNITY OR 1-TO-1 DM)
  // ==============================================================
  const renderMessageThread = () => {
    if (isOwnerAdmin && adminQueueDrawer !== 'none') {
      return renderAdminModerationDrawer();
    }

    // 1. GROUP / COMMUNITY ROOM SELECTED
    if (activeSelection?.kind === 'group') {
      if (!selectedGroup) {
        return (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 bg-[#222e35]">
            <Users className="h-10 w-10 text-[#00a884]" />
            <p className="text-sm font-bold text-white">Salon introuvable ou supprimé</p>
            <button
              type="button"
              onClick={() => setActiveSelection(null)}
              className="px-4 py-2 rounded-xl bg-[#00a884] text-[#0b141a] text-xs font-extrabold cursor-pointer"
            >
              Retour aux salons
            </button>
          </div>
        );
      }

      const isCommunity = selectedGroup.kind === 'community';
      const canPostInRoom =
        isChatVerified &&
        isMemberOfSelectedGroup &&
        (isOwnerAdmin || selectedGroup.allowMemberMessages);

      return (
        <div className="flex-1 flex flex-col min-h-0 relative" data-ctx-zone="whatsapp-thread">
          {/* Group / Community Header */}
          <div className="px-2.5 sm:px-4 py-2 sm:py-2.5 min-h-[56px] bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0 z-20">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  setShowRoomInfo(false);
                  setActiveSelection(null);
                }}
                className="lg:hidden h-11 w-11 -ml-1 rounded-full hover:bg-white/[0.08] active:bg-white/[0.12] flex items-center justify-center text-[#aebac1] hover:text-white shrink-0 cursor-pointer"
                aria-label="Retour aux salons"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => setShowRoomInfo((p) => !p)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
              >
                <div
                  className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border ${
                    isCommunity
                      ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                      : 'bg-[#00a884]/15 border-[#00a884]/35 text-[#00a884]'
                  }`}
                >
                  {isCommunity ? <Layers className="h-5 w-5" /> : <Users className="h-5 w-5" />}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="text-sm font-semibold text-[#e9edef] truncate group-hover:underline">
                      {selectedGroup.name}
                    </h2>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        isCommunity
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'bg-[#00a884]/15 text-[#00a884]'
                      }`}
                    >
                      {isCommunity ? 'Communauté' : 'Groupe'}
                    </span>
                    {!selectedGroup.allowMemberMessages && (
                      <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-bold shrink-0">
                        Annonces
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#8696a0] truncate">
                    {selectedGroup.memberUids.length} membre(s) ·{' '}
                    {selectedGroup.isPublic ? 'Public' : 'Privé'}
                    {selectedGroupParentCommunity
                      ? ` · ${selectedGroupParentCommunity.name}`
                      : selectedGroup.description
                      ? ` · ${selectedGroup.description}`
                      : ' · Toucher pour infos'}
                  </p>
                </div>
              </button>
            </div>

            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 relative">
              <button
                type="button"
                onClick={() => {
                  setInChatSearchOpen((p) => !p);
                  setInChatSearchQuery('');
                }}
                title="Rechercher dans ce salon"
                className={`h-10 w-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  inChatSearchOpen
                    ? 'bg-[#00a884]/20 text-[#00a884]'
                    : 'text-[#aebac1] hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Search className="h-4.5 w-4.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowRoomInfo((p) => !p)}
                title="Infos et membres du salon"
                className={`h-10 w-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  showRoomInfo
                    ? 'bg-[#00a884]/20 text-[#00a884]'
                    : 'text-[#aebac1] hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Info className="h-4.5 w-4.5" />
              </button>

              {isOwnerAdmin && (
                <button
                  type="button"
                  onClick={() => openEditGroupModal(selectedGroup)}
                  title="Modifier ce salon"
                  className="h-10 w-10 rounded-full flex items-center justify-center text-[#aebac1] hover:bg-white/[0.06] hover:text-white cursor-pointer"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Upgraded Community Hub & Interactive Sub-Groups Card Strip */}
          {isCommunity && (
            <div className="px-3 sm:px-4 py-3 bg-[#152028] border-b border-white/[0.07] space-y-2.5 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-300">
                    <Hash className="h-3.5 w-3.5 shrink-0" />
                    <span>Groupes de la communauté ({selectedGroupChildGroups.length})</span>
                  </span>
                  {selectedGroupParentCommunity === null && selectedGroup.description && (
                    <span className="hidden md:inline text-[11px] text-[#8696a0] truncate max-w-xs">
                      · {selectedGroup.description}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowRoomInfo(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#e9edef] text-[11px] font-semibold cursor-pointer"
                  >
                    <Users className="h-3 w-3 text-sky-300" />
                    <span>{selectedGroup.memberUids.length} membres</span>
                  </button>
                  {isOwnerAdmin && (
                    <button
                      type="button"
                      onClick={() => openCreateGroupModal('group', selectedGroup.groupId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00a884]/15 hover:bg-[#00a884]/25 text-[#00a884] text-[11px] font-bold cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Sous-groupe</span>
                    </button>
                  )}
                </div>
              </div>

              {selectedGroupChildGroups.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#111b21]/70 px-3 py-2 text-[11px] text-[#8696a0] flex items-center justify-between gap-2">
                  <span>Aucun groupe rattaché à cette communauté pour l&apos;instant.</span>
                  {isOwnerAdmin && (
                    <button
                      type="button"
                      onClick={() => openCreateGroupModal('group', selectedGroup.groupId)}
                      className="text-[#00a884] font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      + Créer le premier
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-3 gap-2 overflow-x-auto scrollbar-none pb-0.5">
                  {selectedGroupChildGroups.map((child) => {
                    const isChildMember =
                      isOwnerAdmin || Boolean(currentUid && child.memberUids.includes(currentUid));
                    return (
                      <button
                        key={child.groupId}
                        type="button"
                        onClick={async () => {
                          if (!isChildMember && child.isPublic && currentUid && isChatVerified) {
                            await joinPublicChatGroup(child.groupId, currentUid);
                          }
                          setLeftSection('groups');
                          setActiveSelection({ kind: 'group', groupId: child.groupId });
                        }}
                        className="min-w-[210px] sm:min-w-0 flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-white/[0.08] bg-[#1e2a32] hover:bg-[#26353e] active:scale-[0.99] transition-all text-left cursor-pointer shrink-0"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-9 w-9 rounded-xl bg-[#00a884]/15 border border-[#00a884]/35 flex items-center justify-center text-[#00a884] shrink-0">
                            <Users className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {child.name}
                            </div>
                            <div className="text-[10px] text-[#8696a0] truncate">
                              {child.memberUids.length} membre(s)
                              {child.lastMessageText ? ` · ${child.lastMessageText}` : ''}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 text-[#8696a0] shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* In-chat Search Bar */}
          {inChatSearchOpen && (
            <div className="px-4 py-2 bg-[#111b21] border-b border-white/[0.06] flex items-center gap-2.5 shrink-0">
              <Search className="h-4 w-4 text-[#00a884] shrink-0" />
              <input
                type="text"
                autoFocus
                value={inChatSearchQuery}
                onChange={(e) => setInChatSearchQuery(e.target.value)}
                placeholder="Rechercher dans ce salon..."
                className="flex-1 bg-[#202c33] rounded-lg px-3 py-1.5 text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none"
              />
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

          {/* Group Messages Feed */}
          <div
            ref={feedRef}
            data-ctx-zone="whatsapp-thread"
            onScroll={(e) => {
              const target = e.currentTarget;
              const distanceFromBottom =
                target.scrollHeight - target.scrollTop - target.clientHeight;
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
                <span>Chargement du salon...</span>
              </div>
            ) : groupedRoomMessages.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center max-w-sm mx-auto">
                <div className="rounded-xl bg-[#182229]/95 border border-white/[0.06] px-4 py-3 space-y-1.5 shadow-lg">
                  <p className="text-xs font-semibold text-[#e9edef]">
                    Aucun message dans « {selectedGroup.name} »
                  </p>
                  <p className="text-[11px] text-[#8696a0]">
                    Lancez la discussion avec les membres vérifiés.
                  </p>
                </div>
              </div>
            ) : (
              groupedRoomMessages.map((group) => (
                <div key={group.day} className="space-y-1.5">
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
                        prev.senderUid !== msg.senderUid ||
                        msg.createdAt - prev.createdAt > 180000;
                      const isMine = msg.senderUid === currentUid;
                      const reactionEntries = Object.entries(msg.reactions || {}).filter(
                        ([, uids]) => uids.length > 0
                      );
                      const hasReactions = reactionEntries.length > 0;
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
                          {isMine && !msg.deleted && (
                            <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity mr-1 self-center">
                              {isOwnerAdmin && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    deleteChatGroupMessage(selectedGroup.groupId, msg.messageId, true)
                                  }
                                  title="Supprimer"
                                  className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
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
                                  setActiveReactionBarMsgId((c) =>
                                    c === msg.messageId ? null : msg.messageId
                                  )
                                }
                                title="Réagir"
                                className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
                              >
                                <Smile className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}

                          <div
                            onClick={(e) => {
                              if (
                                typeof window !== 'undefined' &&
                                window.innerWidth < 640 &&
                                !msg.deleted &&
                                !(e.target as HTMLElement).closest('button')
                              ) {
                                setMobileActionMsg({
                                  kind: 'group',
                                  msgId: msg.messageId,
                                  senderName:
                                    msg.senderRole === 'admin' ? 'Administration' : msg.senderName,
                                  text: msg.text,
                                  isMine,
                                });
                              }
                            }}
                            className={`relative max-w-[86%] sm:max-w-[68%] px-3 pt-1.5 pb-1.5 shadow-sm transition-all ${
                              isMine
                                ? `bg-[#005c4b] text-[#e9edef] rounded-lg ${
                                    isFirstInBurst ? 'rounded-tr-none' : ''
                                  }`
                                : `bg-[#202c33] text-[#e9edef] rounded-lg ${
                                    isFirstInBurst ? 'rounded-tl-none' : ''
                                  }`
                            } ${isHighlighted ? 'ring-2 ring-[#00a884]' : ''}`}
                          >
                            {!isMine && isFirstInBurst && (
                              <div
                                className={`text-[11px] font-bold mb-0.5 leading-tight ${
                                  msg.senderRole === 'admin' ? 'text-[#00a884]' : 'text-[#53bdeb]'
                                }`}
                              >
                                {msg.senderRole === 'admin' ? 'Administration' : msg.senderName}
                              </div>
                            )}

                            {msg.replyToId && msg.replyToPreview && (
                              <button
                                type="button"
                                onClick={() => jumpToMessage(msg.replyToId!)}
                                className={`w-full text-left mb-1.5 rounded-md px-2.5 py-1.5 border-l-4 transition-colors cursor-pointer block ${
                                  isMine
                                    ? 'bg-[#025143] border-[#06cf9c]'
                                    : 'bg-[#182229] border-[#53bdeb]'
                                }`}
                              >
                                <div className="text-[10px] font-bold truncate text-[#06cf9c]">
                                  {msg.replyToSenderName || 'Message'}
                                </div>
                                <div className="text-[11px] text-[#aebac1] line-clamp-2 break-words">
                                  {msg.replyToPreview}
                                </div>
                              </button>
                            )}

                            <div className="text-[13.5px] leading-[1.42] break-words whitespace-pre-wrap">
                              <span className={msg.deleted ? 'italic text-[#8696a0]' : ''}>
                                {msg.text}
                              </span>
                              <span className="inline-flex items-center gap-0.5 float-right ml-3 mt-1.5 text-[10px] font-mono text-[#ffffff99] select-none tabular-nums">
                                <span>{formatChatTime(msg.createdAt)}</span>
                              </span>
                            </div>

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
                                    onClick={() => handleToggleGroupReaction(msg, emoji)}
                                    className="h-7 w-7 rounded-full flex items-center justify-center text-base hover:scale-125 transition-transform cursor-pointer"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                            )}

                            {hasReactions && (
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveReactionBarMsgId((c) =>
                                    c === msg.messageId ? null : msg.messageId
                                  )
                                }
                                className={`absolute -bottom-3 ${
                                  isMine ? 'right-2' : 'left-2'
                                } inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#233138] border border-[#0b141a] text-xs shadow cursor-pointer`}
                              >
                                {reactionEntries.map(([emoji, uids]) => (
                                  <span key={emoji} className="inline-flex items-center gap-0.5">
                                    <span>{emoji}</span>
                                    {uids.length > 1 && (
                                      <span className="text-[10px] text-[#aebac1] font-mono">
                                        {uids.length}
                                      </span>
                                    )}
                                  </span>
                                ))}
                              </button>
                            )}
                          </div>

                          {!isMine && !msg.deleted && (
                            <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity ml-1 self-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveReactionBarMsgId((c) =>
                                    c === msg.messageId ? null : msg.messageId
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
                                <button
                                  type="button"
                                  onClick={() =>
                                    deleteChatGroupMessage(selectedGroup.groupId, msg.messageId, true)
                                  }
                                  title="Supprimer"
                                  className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-rose-400 flex items-center justify-center cursor-pointer"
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

            {showScrollBottomBtn && (
              <button
                type="button"
                onClick={() => scrollToBottom(true)}
                aria-label="Aller en bas"
                className="sticky bottom-3 left-[calc(100%-3rem)] z-20 h-10 w-10 rounded-full bg-[#202c33] hover:bg-[#2a3942] border border-white/10 text-[#aebac1] hover:text-white shadow-xl flex items-center justify-center cursor-pointer"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            )}
          </div>

          {/* Group Bottom Bar */}
          <div className="bg-[#202c33] border-t border-white/[0.06] shrink-0 relative px-2.5 sm:px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] space-y-2">
            {!isOwnerAdmin && !isChatVerified ? (
              renderVerificationLockGate(true)
            ) : !isMemberOfSelectedGroup ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl bg-[#182229] border border-white/10 p-3">
                <span className="text-xs text-[#aebac1]">
                  Rejoignez « <strong className="text-white">{selectedGroup.name}</strong> » pour participer à la discussion.
                </span>
                <button
                  type="button"
                  disabled={joiningGroupId === selectedGroup.groupId || !currentUid}
                  onClick={async () => {
                    if (!currentUid) return;
                    setJoiningGroupId(selectedGroup.groupId);
                    try {
                      const res = await joinPublicChatGroup(selectedGroup.groupId, currentUid);
                      if (res.success) {
                        onNotify(`Vous avez rejoint « ${selectedGroup.name} ».`, 'success');
                      } else {
                        onNotify(res.error || 'Action impossible.', 'warning');
                      }
                    } finally {
                      setJoiningGroupId(null);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] text-xs font-extrabold cursor-pointer shrink-0 min-h-[44px]"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>
                    {joiningGroupId === selectedGroup.groupId ? 'Adhésion...' : 'Rejoindre'}
                  </span>
                </button>
              </div>
            ) : !canPostInRoom ? (
              <div className="rounded-xl bg-[#182229] border border-white/10 p-3 text-center text-xs text-[#8696a0]">
                Seule l&apos;administration peut publier des messages dans ce salon.
              </div>
            ) : (
              <>
                {replyingTo && (
                  <div className="pb-1 flex items-center gap-2">
                    <div className="flex-1 rounded-lg bg-[#182229] border-l-4 border-[#00a884] px-3 py-1.5 min-w-0">
                      <div className="text-[11px] font-bold text-[#00a884] truncate">
                        Réponse à {replyingTo.senderName}
                      </div>
                      <div className="text-xs text-[#aebac1] truncate">{replyingTo.text}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      className="h-9 w-9 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {emojiPickerOpen && (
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

                {sendError && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 flex items-center gap-2 text-xs text-amber-200">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>{sendError}</span>
                  </div>
                )}

                <form onSubmit={handleSend} className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEmojiPickerOpen((p) => !p)}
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
                      placeholder={`Écrire dans ${selectedGroup.name}...`}
                      className="w-full rounded-xl bg-[#2a3942] px-3.5 sm:px-4 py-2.5 text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none resize-none max-h-32 leading-snug"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sending || !draftText.trim()}
                    aria-label="Envoyer"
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
      );
    }

    // 2. EMPTY SELECTION FOR ADMIN (OR GROUP LIST)
    if (isOwnerAdmin && (!activeDmUserId || !selectedThread)) {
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
            <h3 className="text-xl font-bold text-[#e9edef]">WhatsNews Road to 2000</h3>
            <p className="text-xs text-[#8696a0] leading-relaxed">
              Sélectionnez une discussion privée, un groupe ou une communauté à gauche pour échanger en temps réel.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => openCreateGroupModal('group')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] text-xs font-extrabold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Nouveau Groupe</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateGroupModal('community')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/15 bg-[#182229] hover:bg-[#202c33] text-white text-xs font-bold cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              <span>Nouvelle Communauté</span>
            </button>
          </div>
        </div>
      );
    }

    // 3. STANDARD 1-TO-1 DM CONVERSATION
    const subtitleStatus =
      isOwnerAdmin && selectedThread
        ? selectedThread.chatBlocked
          ? 'Bloqué de la messagerie'
          : formatPresenceStatus(selectedThread.account, selectedThread.lastMessageAtMs)
        : 'en ligne · Support Administration';

    return (
      <div className="flex-1 flex flex-col min-h-0 relative" data-ctx-zone="whatsapp-thread">
          {/* Top Bar */}
          <div className="px-2.5 sm:px-4 py-2 sm:py-2.5 min-h-[56px] bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0 z-20">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setShowContactInfo(false);
                  setActiveSelection(null);
                }}
                className="lg:hidden h-11 w-11 -ml-1 rounded-full hover:bg-white/[0.08] active:bg-white/[0.12] flex items-center justify-center text-[#aebac1] hover:text-white shrink-0 cursor-pointer"
                aria-label="Retour aux discussions"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>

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
                  {isOwnerAdmin && selectedThread?.account && !selectedThread.account.chatVerified && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                      Non vérifié
                    </span>
                  )}
                  {isOwnerAdmin && adminSelectedUserSpamMutedSec > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold tabular-nums">
                      Mute {adminSelectedUserSpamMutedSec}s
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#8696a0] truncate">{subtitleStatus}</p>
              </div>
            </button>
          </div>

          {/* Header Icons */}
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
                  <div className="absolute right-0 top-11 w-60 rounded-xl bg-[#233138] border border-white/10 shadow-2xl py-1.5 z-40 text-xs">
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

                    {selectedThread.account && (
                      <button
                        type="button"
                        onClick={() => {
                          handleDecisionChatVerification(
                            selectedThread.account!,
                            !selectedThread.account!.chatVerified
                          );
                          setShowHeaderActionsMenu(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-sky-300 hover:bg-[#182229] flex items-center gap-2.5 cursor-pointer"
                      >
                        <UserCheck className="h-4 w-4" />
                        <span>
                          {selectedThread.account.chatVerified
                            ? 'Retirer validation chat'
                            : 'Valider pour WhatsNews'}
                        </span>
                      </button>
                    )}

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
                {displayedDmMessages.length} résultat(s)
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

        {/* Feed */}
        <div
          ref={feedRef}
          data-ctx-zone="whatsapp-thread"
          onScroll={(e) => {
            const target = e.currentTarget;
            const distanceFromBottom =
              target.scrollHeight - target.scrollTop - target.clientHeight;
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
          ) : groupedDmMessages.length === 0 ? (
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
            groupedDmMessages.map((group) => (
              <div key={group.day} className="space-y-1.5">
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
                        {isMine && (
                          <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity mr-1 self-center">
                            {isOwnerAdmin &&
                              (confirmDeleteMsgId === msg.messageId ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!activeDmUserId) return;
                                    await deleteChatMessage(activeDmUserId, msg.messageId);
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
                              ))}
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

                        <div
                          onClick={(e) => {
                            if (
                              typeof window !== 'undefined' &&
                              window.innerWidth < 640 &&
                              !(e.target as HTMLElement).closest('button')
                            ) {
                              setMobileActionMsg({
                                kind: 'dm',
                                msgId: msg.messageId,
                                senderName:
                                  msg.senderRole === 'admin' ? 'Administration' : msg.senderName,
                                text: msg.text,
                                isMine,
                              });
                            }
                          }}
                          className={`relative max-w-[86%] sm:max-w-[68%] px-3 pt-1.5 pb-1.5 shadow-sm transition-all ${
                            isMine
                              ? `bg-[#005c4b] text-[#e9edef] rounded-lg ${
                                  isFirstInBurst ? 'rounded-tr-none' : ''
                                }`
                              : `bg-[#202c33] text-[#e9edef] rounded-lg ${
                                  isFirstInBurst ? 'rounded-tl-none' : ''
                                }`
                          } ${isHighlighted ? 'ring-2 ring-[#00a884]' : ''}`}
                        >
                          {!isMine && isFirstInBurst && (
                            <div
                              className={`text-[11px] font-bold mb-0.5 leading-tight ${
                                msg.senderRole === 'admin' ? 'text-[#00a884]' : 'text-[#53bdeb]'
                              }`}
                            >
                              {msg.senderRole === 'admin' ? 'Administration' : msg.senderName}
                            </div>
                          )}

                          {msg.replyToId && msg.replyToText && (
                            <button
                              type="button"
                              onClick={() => jumpToMessage(msg.replyToId!)}
                              className={`w-full text-left mb-1.5 rounded-md px-2.5 py-1.5 border-l-4 transition-colors cursor-pointer block ${
                                isMine
                                  ? 'bg-[#025143] border-[#06cf9c]'
                                  : 'bg-[#182229] border-[#53bdeb]'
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

                          <div className="text-[13.5px] leading-[1.42] break-words whitespace-pre-wrap">
                            <span>{msg.text}</span>
                            <span className="inline-flex items-center gap-0.5 float-right ml-3 mt-1.5 text-[10px] font-mono text-[#ffffff99] select-none tabular-nums">
                              <span>{formatChatTime(msg.createdAtMs)}</span>
                              {renderDmReadReceipt(msg)}
                            </span>
                          </div>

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
                                  onClick={() => handleToggleDmReaction(msg, emoji)}
                                  className={`h-7 w-7 rounded-full flex items-center justify-center text-base hover:scale-125 transition-transform cursor-pointer ${
                                    myReaction === emoji ? 'bg-white/15' : ''
                                  }`}
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          )}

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
                              <button
                                type="button"
                                onClick={() => deleteChatMessage(activeDmUserId!, msg.messageId)}
                                title="Supprimer"
                                className="h-7 w-7 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-rose-400 flex items-center justify-center cursor-pointer"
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

          {showScrollBottomBtn && (
            <button
              type="button"
              onClick={() => scrollToBottom(true)}
              aria-label="Aller en bas"
              className="sticky bottom-3 left-[calc(100%-3rem)] z-20 h-10 w-10 rounded-full bg-[#202c33] hover:bg-[#2a3942] border border-white/10 text-[#aebac1] hover:text-white shadow-xl flex items-center justify-center cursor-pointer"
            >
              <ChevronDown className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Bottom Composer */}
        <div className="bg-[#202c33] border-t border-white/[0.06] shrink-0 relative px-2.5 sm:px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] space-y-2">
          {!isOwnerAdmin && !isChatVerified ? (
            renderVerificationLockGate(true)
          ) : isChatBlockedForUser ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 flex items-start gap-3">
              <ShieldOff className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <p className="font-bold text-rose-200">
                  Vous avez été bloqué(e) de la messagerie par l&apos;administrateur.
                </p>
                {userConversation?.chatBlockReason && (
                  <p className="text-rose-300/90">Motif : {userConversation.chatBlockReason}</p>
                )}
              </div>
            </div>
          ) : (
            <>
              {replyingTo && (
                <div className="pb-1 flex items-center gap-2">
                  <div className="flex-1 rounded-lg bg-[#182229] border-l-4 border-[#00a884] px-3 py-1.5 min-w-0">
                    <div className="text-[11px] font-bold text-[#00a884] truncate">
                      Réponse à {replyingTo.senderName}
                    </div>
                    <div className="text-xs text-[#aebac1] truncate">{replyingTo.text}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="h-9 w-9 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {emojiPickerOpen && (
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
                    className="w-full rounded-xl bg-[#2a3942] px-3.5 sm:px-4 py-2.5 text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none resize-none max-h-32 leading-snug"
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
    );
  };

  // ==============================================================
  // LEFT SIDEBAR LISTS (DISCUSSIONS, GROUPES, COMMUNAUTÉS)
  // ==============================================================
  const renderRoomItem = (room: ChatGroupRecord) => {
    const isSelected = activeSelection?.kind === 'group' && activeSelection.groupId === room.groupId;
    const isMember = isOwnerAdmin || Boolean(currentUid && room.memberUids.includes(currentUid));
    const parentComm =
      room.kind === 'group' && room.communityId
        ? communitiesList.find((c) => c.groupId === room.communityId)
        : null;
    const childGroupsCount =
      room.kind === 'community'
        ? groupsList.filter((g) => g.communityId === room.groupId).length
        : 0;

    return (
      <button
        key={room.groupId}
        type="button"
        onClick={() => {
          setAdminQueueDrawer('none');
          setActiveSelection({ kind: 'group', groupId: room.groupId });
        }}
        className={`w-full flex items-center gap-3 px-3.5 py-3.5 sm:py-3 text-left transition-colors cursor-pointer min-h-[64px] ${
          isSelected ? 'bg-[#2a3942]' : 'hover:bg-[#202c33] active:bg-[#202c33]'
        }`}
      >
        <div
          className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 border ${
            room.kind === 'community'
              ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
              : 'bg-[#00a884]/15 border-[#00a884]/35 text-[#00a884]'
          }`}
        >
          {room.kind === 'community' ? <Layers className="h-5 w-5" /> : <Users className="h-5 w-5" />}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] sm:text-[13.5px] font-semibold text-[#e9edef] truncate flex items-center gap-1.5">
              <span className="truncate">{room.name}</span>
              {!room.isPublic && <Lock className="h-3 w-3 text-[#8696a0] shrink-0" />}
            </span>
            <span className="text-[11px] font-mono text-[#8696a0] shrink-0 tabular-nums">
              {room.lastMessageAt > 0 ? formatShortRelative(room.lastMessageAt) : ''}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 mt-0.5">
            <p className="text-xs text-[#8696a0] truncate">
              {room.lastMessageText
                ? `${room.lastSenderName ? `${room.lastSenderName}: ` : ''}${room.lastMessageText}`
                : room.description || 'Salon prêt'}
            </p>
            <div className="flex items-center gap-1 shrink-0">
              {room.kind === 'community' && childGroupsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[9px] font-bold">
                  {childGroupsCount} grp
                </span>
              )}
              {parentComm && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[9px] font-bold max-w-[90px] truncate">
                  {parentComm.name}
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[#aebac1] text-[9px] font-mono tabular-nums">
                {room.memberUids.length}
              </span>
              {!isMember && room.isPublic && (
                <span className="px-1.5 py-0.5 rounded bg-[#00a884]/20 text-[#00a884] text-[9px] font-bold">
                  Public
                </span>
              )}
            </div>
          </div>
        </div>
      </button>
    );
  };

  const hasActiveRightPane =
    Boolean(activeSelection) || (isOwnerAdmin && adminQueueDrawer !== 'none');

  return (
    <>
      <div className="rounded-2xl sm:rounded-3xl border border-white/[0.08] bg-[#111b21] shadow-2xl overflow-hidden flex flex-col lg:grid lg:grid-cols-12 h-[calc(100dvh-7.5rem)] sm:h-[calc(100vh-11rem)] min-h-[480px] sm:min-h-[520px] max-h-[880px]">
        {/* Left WhatsApp Chats Sidebar */}
        <div
          className={`lg:col-span-4 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-white/[0.07] flex flex-col min-h-0 bg-[#111b21] ${
            hasActiveRightPane ? 'hidden lg:flex' : 'flex flex-1'
          }`}
        >
          {/* Top Header */}
          <div className="px-3.5 sm:px-4 py-3 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0 min-h-[56px]">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-full bg-[#005c4b] border border-[#00a884]/40 flex items-center justify-center text-[#facc15]">
                {isOwnerAdmin ? (
                  <Crown className="h-4.5 w-4.5" />
                ) : (
                  <MessageSquare className="h-4.5 w-4.5 text-[#00a884]" />
                )}
              </div>
              <div>
                <h1 className="text-sm font-bold text-[#e9edef] leading-tight">WhatsNews</h1>
                <p className="text-[11px] text-[#8696a0] tabular-nums">
                  {isOwnerAdmin
                    ? `${unifiedThreads.length} contact(s) · ${chatGroups.length} salon(s)`
                    : isChatVerified
                    ? 'Compte vérifié · Temps réel'
                    : 'Validation requise'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {isOwnerAdmin && (
                <button
                  type="button"
                  onClick={() =>
                    openCreateGroupModal(leftSection === 'communities' ? 'community' : 'group')
                  }
                  title="Créer un Groupe ou une Communauté"
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] text-xs font-extrabold cursor-pointer min-h-[38px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Créer</span>
                </button>
              )}
            </div>
          </div>

          {/* Primary Category Tabs: Discussions | Groupes | Communautés */}
          <div className="px-3 pt-2.5 pb-1.5 border-b border-white/[0.06] space-y-2 shrink-0">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#202c33]">
              {(
                [
                  {
                    id: 'dm' as const,
                    label: 'Discussions',
                    count: isOwnerAdmin ? totalUnreadForAdmin : userConversation?.unreadByUser || 0,
                  },
                  { id: 'groups' as const, label: 'Groupes', count: groupsList.length },
                  { id: 'communities' as const, label: 'Communautés', count: communitiesList.length },
                ] as const
              ).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    setLeftSection(sec.id);
                    setAdminQueueDrawer('none');
                  }}
                  className={`px-2 py-2 sm:py-1.5 min-h-[40px] sm:min-h-[34px] rounded-lg text-[11px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                    leftSection === sec.id
                      ? 'bg-[#00a884] text-[#0b141a]'
                      : 'text-[#aebac1] hover:text-white'
                  }`}
                >
                  <span className="truncate">{sec.label}</span>
                  {sec.count > 0 && (
                    <span
                      className={`px-1 rounded text-[9px] font-extrabold tabular-nums ${
                        leftSection === sec.id
                          ? 'bg-black/20 text-[#0b141a]'
                          : 'bg-white/10 text-white'
                      }`}
                    >
                      {sec.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Admin Quick Moderation Pills (Validations + Banned-word Alerts) */}
            {isOwnerAdmin &&
              (pendingVerificationAccounts.length > 0 || openAlerts.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {pendingVerificationAccounts.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAdminQueueDrawer((c) => (c === 'validations' ? 'none' : 'validations'))
                      }
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        adminQueueDrawer === 'validations'
                          ? 'bg-amber-400 text-black'
                          : 'bg-amber-500/15 border border-amber-500/35 text-amber-300 hover:bg-amber-500/25'
                      }`}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>Validations ({pendingVerificationAccounts.length})</span>
                    </button>
                  )}

                  {openAlerts.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAdminQueueDrawer((c) => (c === 'alerts' ? 'none' : 'alerts'))
                      }
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        adminQueueDrawer === 'alerts'
                          ? 'bg-rose-500 text-white'
                          : 'bg-rose-500/15 border border-rose-500/35 text-rose-300 hover:bg-rose-500/25'
                      }`}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>Alertes mots ({openAlerts.length})</span>
                    </button>
                  )}
                </div>
              )}

            {/* Search Input */}
            {(isOwnerAdmin || leftSection !== 'dm') && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#8696a0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    leftSection === 'dm'
                      ? 'Rechercher une discussion...'
                      : leftSection === 'groups'
                      ? 'Rechercher un groupe...'
                      : 'Rechercher une communauté...'
                  }
                  className="w-full rounded-lg bg-[#202c33] pl-9 pr-3 py-1.5 text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none"
                />
              </div>
            )}

            {/* Admin DM Filter Chips */}
            {isOwnerAdmin && leftSection === 'dm' && (
              <div className="flex items-center gap-1.5 pb-0.5">
                {[
                  { id: 'all' as const, label: `Toutes (${unifiedThreads.length})` },
                  { id: 'unread' as const, label: `Non lues (${totalUnreadForAdmin})` },
                  { id: 'blocked' as const, label: `Bloqués (${totalBlockedForAdmin})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDmFilterMode(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      dmFilterMode === tab.id
                        ? 'bg-[#00a884]/20 text-[#00a884]'
                        : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* List Body */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
            {leftSection === 'dm' ? (
              !isOwnerAdmin ? (
                <button
                  type="button"
                  onClick={() => {
                    if (currentUid) setActiveSelection({ kind: 'dm', userId: currentUid });
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 text-left transition-colors cursor-pointer ${
                    activeSelection?.kind === 'dm' ? 'bg-[#2a3942]' : 'hover:bg-[#202c33]'
                  }`}
                >
                  <div className="h-11 w-11 rounded-full border border-[#00a884]/40 bg-[#005c4b] flex items-center justify-center text-[#facc15] shrink-0">
                    <Crown className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[#e9edef] truncate">
                        Administration Road to 2000
                      </span>
                      {(userConversation?.lastMessageAtMs || 0) > 0 && (
                        <span className="text-[11px] font-mono text-[#8696a0]">
                          {formatShortRelative(userConversation!.lastMessageAtMs)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-[#8696a0] truncate">
                        {userConversation?.lastMessagePreview || 'Support direct en temps réel'}
                      </p>
                      {(userConversation?.unreadByUser || 0) > 0 && (
                        <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#00a884] text-[#0b141a] text-[10px] font-black flex items-center justify-center tabular-nums">
                          {userConversation!.unreadByUser}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ) : filteredThreads.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-[#8696a0]">
                  Aucune discussion trouvée.
                </div>
              ) : (
                filteredThreads.map((item) => {
                  const isSelected =
                    activeSelection?.kind === 'dm' && activeSelection.userId === item.userId;
                  const isMuted = item.spamMutedUntilMs > nowTick;
                  const isReadByUser = Boolean(
                    item.conversation?.lastReadByUserAtMs &&
                      item.lastMessageAtMs <= item.conversation.lastReadByUserAtMs
                  );

                  return (
                    <button
                      key={item.userId}
                      type="button"
                      onClick={() => {
                        setAdminQueueDrawer('none');
                        setActiveSelection({ kind: 'dm', userId: item.userId });
                      }}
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
                            {item.account && !item.account.chatVerified && (
                              <span
                                title="Non vérifié pour le chat"
                                className="h-2 w-2 rounded-full bg-amber-400"
                              />
                            )}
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
              )
            ) : leftSection === 'groups' ? (
              filteredGroups.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-[#8696a0] space-y-2">
                  <p>Aucun groupe disponible pour le moment.</p>
                  {isOwnerAdmin && (
                    <button
                      type="button"
                      onClick={() => openCreateGroupModal('group')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#00a884] text-[#0b141a] text-xs font-extrabold cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Créer un groupe</span>
                    </button>
                  )}
                </div>
              ) : (
                filteredGroups.map(renderRoomItem)
              )
            ) : filteredCommunities.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-[#8696a0] space-y-2">
                <p>Aucune communauté créée pour le moment.</p>
                {isOwnerAdmin && (
                  <button
                    type="button"
                    onClick={() => openCreateGroupModal('community')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#00a884] text-[#0b141a] text-xs font-extrabold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Créer une communauté</span>
                  </button>
                )}
              </div>
            ) : (
              filteredCommunities.map(renderRoomItem)
            )}
          </div>
        </div>

        {/* Right Chat Canvas + Optional Slide-Over Panels */}
        <div
          className={`lg:col-span-8 xl:col-span-8 flex min-h-0 relative ${
            hasActiveRightPane ? 'flex flex-1' : 'hidden lg:flex'
          }`}
        >
          {renderMessageThread()}

          {/* Room Info & Members Slide-Over Panel (Groups & Communities — Mobile + Desktop) */}
          {showRoomInfo &&
            activeSelection?.kind === 'group' &&
            selectedGroup &&
            adminQueueDrawer === 'none' && (
              <div className="absolute inset-0 xl:static xl:w-80 z-40 border-l border-white/[0.07] bg-[#111b21] flex flex-col shrink-0">
                <div className="px-4 py-3 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between min-h-[56px]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRoomInfo(false)}
                      className="xl:hidden h-9 w-9 -ml-1 rounded-full hover:bg-white/10 text-[#aebac1] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <span className="text-sm font-bold text-[#e9edef]">
                      {selectedGroup.kind === 'community' ? 'Infos Communauté' : 'Infos Groupe'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRoomInfo(false)}
                    className="hidden xl:flex p-1.5 rounded-full text-[#8696a0] hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                  {/* Room Summary */}
                  <div className="flex flex-col items-center text-center gap-2.5 pt-2">
                    <div
                      className={`h-16 w-16 rounded-2xl flex items-center justify-center border ${
                        selectedGroup.kind === 'community'
                          ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                          : 'bg-[#00a884]/15 border-[#00a884]/35 text-[#00a884]'
                      }`}
                    >
                      {selectedGroup.kind === 'community' ? (
                        <Layers className="h-8 w-8" />
                      ) : (
                        <Users className="h-8 w-8" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white">{selectedGroup.name}</h3>
                      <p className="text-[11px] text-[#8696a0] mt-0.5">
                        {selectedGroup.kind === 'community' ? 'Communauté' : 'Groupe'} ·{' '}
                        {selectedGroup.isPublic ? 'Public' : 'Privé'} ·{' '}
                        {selectedGroup.memberUids.length} membre(s)
                      </p>
                    </div>
                    {selectedGroup.description && (
                      <p className="text-xs text-[#aebac1] bg-[#182229] border border-white/[0.06] rounded-xl p-3 w-full text-left leading-relaxed">
                        {selectedGroup.description}
                      </p>
                    )}
                  </div>

                  {/* Quick Actions */}
                  <div className="space-y-2">
                    {isOwnerAdmin && (
                      <button
                        type="button"
                        onClick={() => openEditGroupModal(selectedGroup)}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#202c33] hover:bg-[#2a3942] border border-white/10 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-[#00a884]" />
                        <span>Modifier les paramètres du salon</span>
                      </button>
                    )}

                    {!isOwnerAdmin && isMemberOfSelectedGroup && currentUid && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await leaveChatGroup(selectedGroup.groupId, currentUid);
                          if (res.success) {
                            setShowRoomInfo(false);
                            onNotify(`Vous avez quitté « ${selectedGroup.name} ».`, 'info');
                          }
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Quitter ce salon</span>
                      </button>
                    )}

                    {!isOwnerAdmin && !isMemberOfSelectedGroup && selectedGroup.isPublic && currentUid && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await joinPublicChatGroup(selectedGroup.groupId, currentUid);
                          if (res.success) {
                            onNotify(`Vous avez rejoint « ${selectedGroup.name} ».`, 'success');
                          }
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Rejoindre ce salon</span>
                      </button>
                    )}
                  </div>

                  {/* Members List + Admin Instant Add/Remove */}
                  <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">
                        Membres ({selectedGroup.memberUids.length})
                      </span>
                      {!selectedGroup.allowMemberMessages && (
                        <span className="text-[10px] text-amber-300 font-semibold">
                          Annonces Admin
                        </span>
                      )}
                    </div>

                    {isOwnerAdmin && (
                      <div className="relative">
                        <Search className="h-3.5 w-3.5 text-[#8696a0] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={roomInfoMemberSearch}
                          onChange={(e) => setRoomInfoMemberSearch(e.target.value)}
                          placeholder="Ajouter ou retirer un membre..."
                          className="w-full rounded-lg bg-[#202c33] pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#8696a0] focus:outline-none"
                        />
                      </div>
                    )}

                    <div className="space-y-1 max-h-64 overflow-y-auto pr-0.5">
                      {(isOwnerAdmin
                        ? googleAccounts.filter((acc) => {
                            const q = roomInfoMemberSearch.trim().toLowerCase();
                            if (!q) {
                              return (
                                acc.uid === currentUid ||
                                selectedGroup.memberUids.includes(acc.uid)
                              );
                            }
                            return (
                              resolveEffectiveAccountName(acc).toLowerCase().includes(q) ||
                              acc.email.toLowerCase().includes(q)
                            );
                          })
                        : googleAccounts.filter((acc) => selectedGroup.memberUids.includes(acc.uid))
                      ).map((acc) => {
                        const isMember = selectedGroup.memberUids.includes(acc.uid);
                        const isSelfOwner = acc.role === 'owner';
                        const name = resolveEffectiveAccountName(acc);
                        const avatar = resolveEffectiveAccountAvatar(acc);

                        return (
                          <div
                            key={acc.uid}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#182229] border border-white/[0.05]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="relative shrink-0">
                                <UserAvatar
                                  photoUrl={avatar}
                                  name={name}
                                  size="xs"
                                  rounded="full"
                                />
                                {acc.isOnline && (
                                  <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#00a884] ring-1 ring-[#182229]" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                                  <span className="truncate">{name}</span>
                                  {isSelfOwner && (
                                    <Crown className="h-3 w-3 text-[#facc15] shrink-0" />
                                  )}
                                </div>
                                <div className="text-[10px] text-[#8696a0] truncate">
                                  {acc.isOnline ? 'En ligne' : 'Hors ligne'}
                                </div>
                              </div>
                            </div>

                            {isOwnerAdmin && !isSelfOwner && (
                              <button
                                type="button"
                                disabled={busyRoomMemberUid === acc.uid}
                                onClick={async () => {
                                  setBusyRoomMemberUid(acc.uid);
                                  try {
                                    const nextUids = isMember
                                      ? selectedGroup.memberUids.filter((u) => u !== acc.uid)
                                      : Array.from(
                                          new Set([...selectedGroup.memberUids, acc.uid])
                                        ).slice(0, 200);
                                    const res = await updateChatGroup(selectedGroup.groupId, {
                                      name: selectedGroup.name,
                                      description: selectedGroup.description,
                                      communityId: selectedGroup.communityId,
                                      isPublic: selectedGroup.isPublic,
                                      allowMemberMessages: selectedGroup.allowMemberMessages,
                                      memberUids: nextUids,
                                    });
                                    if (res.success) {
                                      onNotify(
                                        isMember
                                          ? `${name} retiré(e) du salon.`
                                          : `${name} ajouté(e) au salon.`,
                                        'info'
                                      );
                                    }
                                  } finally {
                                    setBusyRoomMemberUid(null);
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer disabled:opacity-50 ${
                                  isMember
                                    ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                                    : 'bg-[#00a884]/20 text-[#00a884] hover:bg-[#00a884]/30'
                                }`}
                              >
                                {busyRoomMemberUid === acc.uid
                                  ? '...'
                                  : isMember
                                  ? 'Retirer'
                                  : 'Ajouter'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

          {/* Optional Contact Info Drawer (Admin DM — Mobile + Desktop) */}
          {showContactInfo &&
            isOwnerAdmin &&
            activeSelection?.kind === 'dm' &&
            selectedThread &&
            adminQueueDrawer === 'none' && (
              <div className="absolute inset-0 xl:static xl:w-72 z-40 border-l border-white/[0.07] bg-[#111b21] flex flex-col shrink-0">
                <div className="px-4 py-3 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between min-h-[56px]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowContactInfo(false)}
                      className="xl:hidden h-9 w-9 -ml-1 rounded-full hover:bg-white/10 text-[#aebac1] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <span className="text-sm font-bold text-[#e9edef]">Infos du contact</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowContactInfo(false)}
                    className="hidden xl:flex p-1 rounded-full text-[#8696a0] hover:text-white cursor-pointer"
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
                      <span className="text-[#8696a0]">Vérification WhatsNews</span>
                      <span
                        className={`font-bold ${
                          selectedThread.account?.chatVerified ? 'text-[#00a884]' : 'text-amber-300'
                        }`}
                      >
                        {selectedThread.account?.chatVerified ? 'Vérifié' : 'Non vérifié'}
                      </span>
                    </div>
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
                    {selectedThread.account && (
                      <button
                        type="button"
                        onClick={() =>
                          handleDecisionChatVerification(
                            selectedThread.account!,
                            !selectedThread.account!.chatVerified
                          )
                        }
                        className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold cursor-pointer ${
                          selectedThread.account.chatVerified
                            ? 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                            : 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/30'
                        }`}
                      >
                        {selectedThread.account.chatVerified
                          ? 'Retirer validation chat'
                          : 'Valider pour WhatsNews'}
                      </button>
                    )}

                    {adminSelectedUserSpamMutedSec > 0 ? (
                      <button
                        type="button"
                        onClick={() => handleSpamMute(0)}
                        className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/15 text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 cursor-pointer"
                      >
                        Lever mute anti-spam ({adminSelectedUserSpamMutedSec}s)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSpamMute(5)}
                        className="w-full py-2.5 px-3 rounded-xl bg-amber-500/15 text-amber-300 text-xs font-bold hover:bg-amber-500/25 cursor-pointer"
                      >
                        Mute anti-spam 5 min
                      </button>
                    )}

                    {selectedThread.chatBlocked ? (
                      <button
                        type="button"
                        onClick={() => handleToggleBlock(false)}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#00a884] text-[#0b141a] text-xs font-extrabold hover:bg-[#06cf9c] cursor-pointer"
                      >
                        Débloquer utilisateur
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setShowContactInfo(false);
                          setBlockReasonPromptOpen(true);
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-bold hover:bg-rose-500/25 cursor-pointer"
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

      {/* MOBILE TAP MESSAGE ACTION SHEET (Reply / React / Copy / Delete) */}
      {mobileActionMsg && (
        <div
          className="fixed inset-0 z-[120] sm:hidden flex items-end justify-center bg-black/70 backdrop-blur-xs"
          onClick={() => setMobileActionMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl border-t border-white/15 bg-[#182229] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 shadow-2xl"
          >
            <div className="mx-auto h-1 w-10 rounded-full bg-white/20" />
            <div className="rounded-xl bg-[#111b21] border border-white/[0.06] px-3 py-2 text-xs text-[#aebac1] line-clamp-2">
              <span className="font-bold text-[#00a884] mr-1">{mobileActionMsg.senderName}:</span>
              {mobileActionMsg.text}
            </div>

            <div className="flex items-center justify-between gap-1 rounded-2xl bg-[#202c33] p-2">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={async () => {
                    if (mobileActionMsg.kind === 'dm') {
                      const target = dmMessages.find((m) => m.messageId === mobileActionMsg.msgId);
                      if (target) await handleToggleDmReaction(target, emoji);
                    } else {
                      const target = groupMessages.find((m) => m.messageId === mobileActionMsg.msgId);
                      if (target) await handleToggleGroupReaction(target, emoji);
                    }
                    setMobileActionMsg(null);
                  }}
                  className="h-11 w-11 rounded-full hover:bg-white/10 active:scale-110 flex items-center justify-center text-xl cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setReplyingTo({
                    messageId: mobileActionMsg.msgId,
                    senderName: mobileActionMsg.senderName,
                    text: mobileActionMsg.text,
                  });
                  setMobileActionMsg(null);
                  textareaRef.current?.focus();
                }}
                className="flex items-center justify-center gap-2 py-3 rounded-xl bg-[#202c33] text-white text-xs font-bold min-h-[46px] cursor-pointer"
              >
                <CornerUpLeft className="h-4 w-4 text-[#00a884]" />
                <span>Répondre</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(mobileActionMsg.text);
                    onNotify('Message copié.', 'info');
                  } catch {
                    // ignore
                  }
                  setMobileActionMsg(null);
                }}
                className="flex items-center justify-center gap-2 py-3 rounded-xl bg-[#202c33] text-white text-xs font-bold min-h-[46px] cursor-pointer"
              >
                <Copy className="h-4 w-4 text-sky-400" />
                <span>Copier</span>
              </button>
            </div>

            {isOwnerAdmin && (
              <button
                type="button"
                onClick={async () => {
                  if (mobileActionMsg.kind === 'dm' && activeDmUserId) {
                    await deleteChatMessage(activeDmUserId, mobileActionMsg.msgId);
                  } else if (mobileActionMsg.kind === 'group' && activeGroupId) {
                    await deleteChatGroupMessage(activeGroupId, mobileActionMsg.msgId, true);
                  }
                  setMobileActionMsg(null);
                  onNotify('Message supprimé.', 'info');
                }}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-bold min-h-[46px] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Supprimer ce message</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* COMPACT ADMIN GROUP / COMMUNITY MODAL */}
      {isOwnerAdmin && groupModalOpen && (
        <div
          className="fixed inset-0 z-[115] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 modal-backdrop-enter"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGroupModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveGroupModal}
            className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#111b21] shadow-2xl overflow-hidden flex flex-col max-h-[90vh] modal-panel-enter text-xs"
          >
            <div className="px-5 py-4 bg-[#202c33] border-b border-white/[0.06] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {grpKind === 'community' ? (
                  <Layers className="h-4 w-4 text-sky-400" />
                ) : (
                  <Users className="h-4 w-4 text-[#00a884]" />
                )}
                <h3 className="text-sm font-bold text-white">
                  {editingGroup
                    ? `Modifier « ${editingGroup.name} »`
                    : grpKind === 'community'
                    ? 'Créer une Communauté WhatsNews'
                    : 'Créer un Groupe WhatsNews'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="h-8 w-8 rounded-full hover:bg-white/10 text-[#aebac1] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {!editingGroup && (
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'group' as const, label: 'Groupe', icon: Users },
                      { id: 'community' as const, label: 'Communauté', icon: Layers },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGrpKind(opt.id)}
                        className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border font-bold transition-colors cursor-pointer ${
                          grpKind === opt.id
                            ? 'border-[#00a884] bg-[#00a884]/15 text-[#00a884]'
                            : 'border-white/10 bg-[#182229] text-[#aebac1]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div>
                <label className="block font-bold text-white mb-1">Nom</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={grpName}
                  onChange={(e) => setGrpName(e.target.value)}
                  placeholder={
                    grpKind === 'community' ? 'Ex : Club Échecs 2000 Elo' : 'Ex : Analyse Ouvertures'
                  }
                  className="w-full rounded-xl bg-[#202c33] border border-white/10 px-3.5 py-2.5 text-white placeholder-[#8696a0] focus:border-[#00a884] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-white mb-1">Description (optionnel)</label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={grpDescription}
                  onChange={(e) => setGrpDescription(e.target.value)}
                  placeholder="Objectif ou règles de ce salon..."
                  className="w-full rounded-xl bg-[#202c33] border border-white/10 px-3.5 py-2 text-white placeholder-[#8696a0] focus:border-[#00a884] focus:outline-none resize-none"
                />
              </div>

              {grpKind === 'group' && communitiesList.length > 0 && (
                <div>
                  <label className="block font-bold text-white mb-1">
                    Rattacher à une Communauté (optionnel)
                  </label>
                  <select
                    value={grpCommunityId}
                    onChange={(e) => setGrpCommunityId(e.target.value)}
                    className="w-full rounded-xl bg-[#202c33] border border-white/10 px-3 py-2 text-white focus:border-[#00a884] focus:outline-none"
                  >
                    <option value="">Aucune communauté (Groupe indépendant)</option>
                    {communitiesList.map((comm) => (
                      <option key={comm.groupId} value={comm.groupId}>
                        {comm.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2 rounded-xl bg-[#182229] border border-white/[0.06] p-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="font-bold text-white block">Salon public</span>
                    <span className="text-[11px] text-[#8696a0]">
                      Visible et rejoignable par tous les comptes vérifiés.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={grpIsPublic}
                    onChange={(e) => setGrpIsPublic(e.target.checked)}
                    className="h-4 w-4 accent-[#00a884]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer pt-2 border-t border-white/[0.06]">
                  <div>
                    <span className="font-bold text-white block">
                      Autoriser les messages des membres
                    </span>
                    <span className="text-[11px] text-[#8696a0]">
                      Désactiver pour un salon d&apos;annonces Admin uniquement.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={grpAllowMemberMessages}
                    onChange={(e) => setGrpAllowMemberMessages(e.target.checked)}
                    className="h-4 w-4 accent-[#00a884]"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <span className="font-bold text-white block">
                  Membres assignés ({grpMemberUids.length})
                </span>
                <div className="max-h-36 overflow-y-auto rounded-xl border border-white/10 bg-[#182229] divide-y divide-white/[0.05]">
                  {googleAccounts
                    .filter((a) => a.uid !== currentUid)
                    .map((acc) => {
                      const checked = grpMemberUids.includes(acc.uid);
                      return (
                        <label
                          key={acc.uid}
                          className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer hover:bg-white/[0.03]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <UserAvatar
                              photoUrl={resolveEffectiveAccountAvatar(acc)}
                              name={resolveEffectiveAccountName(acc)}
                              size="xs"
                              rounded="full"
                            />
                            <span className="text-white font-semibold truncate">
                              {resolveEffectiveAccountName(acc)}
                            </span>
                            {!acc.chatVerified && (
                              <span className="text-[10px] text-amber-300">(non vérifié)</span>
                            )}
                          </div>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setGrpMemberUids((prev) => Array.from(new Set([...prev, acc.uid])));
                              } else {
                                setGrpMemberUids((prev) => prev.filter((u) => u !== acc.uid));
                              }
                            }}
                            className="h-4 w-4 accent-[#00a884]"
                          />
                        </label>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#202c33] border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
              {editingGroup ? (
                !confirmDeleteGroup ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGroup(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 font-bold cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Supprimer</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={savingGroup}
                      onClick={handleDeleteCurrentGroup}
                      className="px-3 py-2 rounded-xl bg-rose-500 text-white font-bold cursor-pointer"
                    >
                      Confirmer
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteGroup(false)}
                      className="px-2.5 py-2 rounded-xl border border-white/15 text-[#aebac1] cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                )
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGroupModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-white/10 text-[#aebac1] hover:text-white font-semibold cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingGroup || grpName.trim().length < 2}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00a884] hover:bg-[#06cf9c] text-[#0b141a] font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{savingGroup ? 'Enregistrement...' : 'Enregistrer'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
};

const CheckCircleIcon: React.FC = () => (
  <div className="mx-auto h-10 w-10 rounded-full bg-[#00a884]/15 border border-[#00a884]/35 flex items-center justify-center text-[#00a884]">
    <UserCheck className="h-5 w-5" />
  </div>
);
