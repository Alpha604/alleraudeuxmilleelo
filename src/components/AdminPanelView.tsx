/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  Globe,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Monitor,
  PauseCircle,
  Play,
  Plus,
  Power,
  PowerOff,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Star,
  Tablet,
  Tag,
  Terminal,
  Trash2,
  Unlink,
  Unlock,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  AppSettings,
  BroadcastMessageRecord,
  GameMode,
  GoogleAccountRecord,
  ModerationAlertRecord,
  PersonalEloAccount,
  PlatformFeatureConfig,
  TrajectoryModel,
  TrustedIpTagRecord,
} from '../types/chess';
import {
  AccountStatus,
  addTrustedIp,
  DEFAULT_TOTP_SECRET,
  generateNewTotpSecret,
  generateQrCodeDataUrl,
  getClientIp,
  getPublicAuthorizedAccounts,
  getTotpSecret,
  getTotpUri,
  getTrustedIps,
  isTotpEnrolled,
  removeTrustedIp,
  resetTotpToDefaultSecret,
  setTotpEnrolled,
  syncTotpSecretToServer,
} from '../utils/security';
import {
  buildInitialJsonBinPayload,
  formatJsonBinTimestamp,
  getClientJsonBinCredentials,
  JSONBIN_TEMPORARILY_DISABLED,
} from '../utils/cloudSync';
import {
  buildAccountsRegistryPayload,
  getAccountsRegistryConfig,
  pullAccountsRegistryFromJsonBin,
  pushAccountsRegistryToJsonBin,
  saveAccountsRegistryConfig,
} from '../utils/accountsRegistryCloud';
import { getStoredSyncHistory } from '../utils/storage';
import { getLocalSiteActivityConfig, SiteActivityConfig } from '../utils/siteActivity';
import {
  deleteBroadcastMessageFromFirestore,
  publishBroadcastMessageToFirestore,
  subscribeBroadcastMessagesFirestore,
} from '../utils/firebaseMirror';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import {
  blockIpAddressDirect,
  blockVisitor,
  deleteTrustedIpTag,
  deleteVisitorRecord,
  fetchVisitorsList,
  getOrCreateVisitorId,
  ipToDocKey,
  mergeVisitorLists,
  saveTrustedIpTag,
  subscribeVisitorsFirestore,
  unblockIpAddressDirect,
  unblockVisitor,
  VisitorRecord,
} from '../utils/visitors';
import { NavTab } from './Navbar';
import { SiteActivityPanel } from './SiteActivityPanel';
import { ErrorConsolePanel } from './ErrorConsolePanel';
import { getUnresolvedConsoleErrorsCount } from '../utils/syncDiagnostics';
import { GoogleAccountAdminPatch } from '../utils/googleAccounts';
import {
  formatParisTimestamp,
  formatRelativeTimeFr,
  formatSuspensionRemaining,
  isGoogleAccountSuspendedNow,
  isGoogleAccountSuspensionExpired,
  resolveEffectiveAccountAvatar,
  resolveEffectiveAccountName,
  UserAvatar,
} from '../utils/avatarPresets';
import {
  DEFAULT_PLATFORM_CONFIG,
  isAccountCreationCurrentlyBlocked,
  PlatformConfigPatch,
  subscribeAllPersonalAccountsFirestore,
} from '../utils/personalAccounts';
import { GoogleAccountManageModal } from './GoogleAccountManageModal';

interface AdminPanelViewProps {
  currentUsername: string;
  isAdmin: boolean;
  onOpenSecurityModal: (title?: string, onGranted?: () => void) => void;
  onLockAdmin: () => void;
  onOpenCreateAccount?: () => void;
  onQuickSwitchAccount?: (targetUsername: string) => void;
  onSelectTab?: (tab: NavTab) => void;
  onShowMessage: (msg: string, type?: 'info' | 'success' | 'warning', title?: string) => void;
  siteActivityConfig?: SiteActivityConfig;
  clientIp?: string;
  onSiteActivityUpdated?: (updated: SiteActivityConfig) => void;
  googleAccounts?: GoogleAccountRecord[];
  currentGoogleUid?: string | null;
  a2fCooldownSeconds?: number;
  onGlobalDisconnectAllA2f?: () => Promise<void> | void;
  onUpdateGoogleAccountMeta?: (
    uid: string,
    patch: GoogleAccountAdminPatch
  ) => Promise<{ success: boolean; error?: string }>;
  onDeleteGoogleAccount?: (uid: string) => Promise<{ success: boolean; error?: string }>;
  platformConfig?: PlatformFeatureConfig;
  onSavePlatformConfig?: (patch: PlatformConfigPatch) => Promise<void>;
  isSavingPlatformConfig?: boolean;
  onOpenMessagesWithUser?: (uid: string) => void;
  trustedIpTags?: Record<string, TrustedIpTagRecord>;
  moderationAlerts?: ModerationAlertRecord[];
}

type AdminWorkspaceTab =
  | 'activity'
  | 'players'
  | 'visitors'
  | 'messages'
  | 'errors'
  | 'jsonbin'
  | 'security';

type GoogleFilterType = 'all' | 'online' | 'validated' | 'pending' | 'chat_pending' | 'restricted';
type GoogleSortType = 'online' | 'recent' | 'name' | 'connections' | 'status';

interface EnrichedAccount {
  username: string;
  status: AccountStatus;
  isMaster: boolean;
  binId: string;
  hasKey: boolean;
  syncCount: number;
  latestRating: number | null;
  latestDate: string | null;
  startElo: number;
  targetElo: number;
  targetDate: string;
  selectedMode: GameMode | 'auto';
  createdAt: string | null;
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUsername,
  isAdmin,
  onOpenSecurityModal,
  onLockAdmin,
  onShowMessage,
  siteActivityConfig,
  clientIp = '',
  onSiteActivityUpdated,
  googleAccounts = [],
  currentGoogleUid = null,
  a2fCooldownSeconds = 0,
  onGlobalDisconnectAllA2f,
  onUpdateGoogleAccountMeta,
  onDeleteGoogleAccount,
  platformConfig = DEFAULT_PLATFORM_CONFIG,
  onSavePlatformConfig,
  isSavingPlatformConfig = false,
  onOpenMessagesWithUser,
  trustedIpTags = {},
  moderationAlerts = [],
}) => {
  const [workspace, setWorkspace] = useState<AdminWorkspaceTab>('activity');
  const [accounts, setAccounts] = useState<{ username: string; status: AccountStatus; isMaster: boolean }[]>([]);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Security & 2FA state
  const [showInline2FaQr, setShowInline2FaQr] = useState(false);
  const [inline2FaSecret, setInline2FaSecret] = useState<string>(() => getTotpSecret());
  const [inline2FaQrUrl, setInline2FaQrUrl] = useState<string>('');
  const [copiedInlineSecret, setCopiedInlineSecret] = useState(false);
  const [confirmRegenerateSecret, setConfirmRegenerateSecret] = useState(false);

  // Trusted IPs state
  const [trustedIps, setTrustedIpsState] = useState<string[]>(() => getTrustedIps());
  const [newIpInput, setNewIpInput] = useState('');
  const [isDetectingIp, setIsDetectingIp] = useState(false);

  // Per-player JSONBin template generator state
  const [tplUser, setTplUser] = useState('nouveau_joueur');
  const [tplStartElo, setTplStartElo] = useState(1500);
  const [tplTargetElo, setTplTargetElo] = useState(2000);
  const [tplStartDate, setTplStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [tplTargetDate, setTplTargetDate] = useState('2027-12-31');
  const [tplMode, setTplMode] = useState<'auto' | GameMode>('auto');
  const [tplTrajectory, setTplTrajectory] = useState<TrajectoryModel>('linear');
  const [copiedTpl, setCopiedTpl] = useState(false);

  // Global Accounts Registry JSONBin state
  const [registryConfig, setRegistryConfig] = useState(() => getAccountsRegistryConfig());
  const [regBinIdInput, setRegBinIdInput] = useState(() => getAccountsRegistryConfig().binId);
  const [regApiKeyInput, setRegApiKeyInput] = useState(() => getAccountsRegistryConfig().apiKey);
  const [showRegApiKey, setShowRegApiKey] = useState(false);
  const [isTestingRegistry, setIsTestingRegistry] = useState(false);
  const [isSyncingRegistry, setIsSyncingRegistry] = useState(false);
  const [copiedRegistryJson, setCopiedRegistryJson] = useState(false);

  // Official Broadcast Letters state
  const [broadcastMessages, setBroadcastMessages] = useState<BroadcastMessageRecord[]>([]);
  const [msgTitle, setMsgTitle] = useState('');
  const [msgContent, setMsgContent] = useState('');
  const [msgPriority, setMsgPriority] = useState<'info' | 'important'>('info');
  const [msgSenderLabel, setMsgSenderLabel] = useState('Administration Road to 2000');
  const [isSendingMsg, setIsSendingMsg] = useState(false);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);

  // Visitor Tracking & Blocking state
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [visitorsCounts, setVisitorsCounts] = useState<{
    onlineCount: number;
    totalCount: number;
    blockedCount: number;
  }>({ onlineCount: 0, totalCount: 0, blockedCount: 0 });
  const [visitorsLoading, setVisitorsLoading] = useState<boolean>(false);
  const [visitorsError, setVisitorsError] = useState<string | null>(null);
  const [visitorsUnauthorized, setVisitorsUnauthorized] = useState<boolean>(false);
  const [visitorsFirestoreLive, setVisitorsFirestoreLive] = useState<boolean>(false);
  const [visitorFilter, setVisitorFilter] = useState<'all' | 'online' | 'habitual' | 'blocked'>('all');
  const [visitorSearch, setVisitorSearch] = useState<string>('');
  const [blockReasonDraft, setBlockReasonDraft] = useState<Record<string, string>>({});
  const [blockIpDraft, setBlockIpDraft] = useState<Record<string, boolean>>({});
  const [visitorActionBusyId, setVisitorActionBusyId] = useState<string | null>(null);
  const [copiedVisitorId, setCopiedVisitorId] = useState<string | null>(null);
  const [ipToHashMap, setIpToHashMap] = useState<Record<string, string>>({});
  const [expandedIpKeys, setExpandedIpKeys] = useState<Record<string, boolean>>({});
  const [editingIpTagKey, setEditingIpTagKey] = useState<string | null>(null);
  const [ipTagLabelDraft, setIpTagLabelDraft] = useState<Record<string, string>>({});
  const [busyIpKey, setBusyIpKey] = useState<string | null>(null);
  const currentAdminVisitorId = useMemo(() => getOrCreateVisitorId(), []);
  const latestExpressVisitorsRef = React.useRef<VisitorRecord[]>([]);

  // Live Error Console unresolved errors badge counter
  const [consoleErrorsCount, setConsoleErrorsCount] = useState<number>(() =>
    getUnresolvedConsoleErrorsCount()
  );

  // Global A2F Kill Switch confirmation & busy state
  const [confirmGlobalRevoke, setConfirmGlobalRevoke] = useState(false);
  const [isGlobalRevoking, setIsGlobalRevoking] = useState(false);

  // Google Accounts Directory: Filter, Sort, Quick Validate & Manage Modal
  const [googleSearch, setGoogleSearch] = useState('');
  const [googleFilter, setGoogleFilter] = useState<GoogleFilterType>('all');
  const [googleSort, setGoogleSort] = useState<GoogleSortType>('online');
  const [managingGoogleUid, setManagingGoogleUid] = useState<string | null>(null);
  const [busyGoogleUid, setBusyGoogleUid] = useState<string | null>(null);
  const [copiedGoogleKey, setCopiedGoogleKey] = useState<string | null>(null);
  const [isCleaningExpired, setIsCleaningExpired] = useState(false);

  // Linked Chess.com Personal Accounts & Account Creation Pause Controls
  const [personalAccountsByUid, setPersonalAccountsByUid] = useState<
    Record<string, PersonalEloAccount>
  >({});
  const [creationPauseMinutes, setCreationPauseMinutes] = useState<number>(60);
  const [creationPauseReasonDraft, setCreationPauseReasonDraft] = useState<string>(
    platformConfig?.accountCreationPauseReason || ''
  );

  useEffect(() => {
    setCreationPauseReasonDraft(platformConfig?.accountCreationPauseReason || '');
  }, [platformConfig?.accountCreationPauseReason]);

  useEffect(() => {
    if (!isAdmin) {
      setPersonalAccountsByUid({});
      return;
    }
    const unsub = subscribeAllPersonalAccountsFirestore(setPersonalAccountsByUid);
    return () => unsub();
  }, [isAdmin]);

  // Tick every 1s when timed suspensions or timed creation pause exist, otherwise 10s
  useEffect(() => {
    if (!isAdmin) return;
    const hasTimedSuspension = googleAccounts.some(
      (a) => a.status === 'suspended' && (a.suspendedUntil || 0) > Date.now()
    );
    const hasTimedCreationPause = Boolean(
      platformConfig?.accountCreationPaused &&
        platformConfig?.accountCreationPausedUntil > Date.now()
    );
    const interval = window.setInterval(
      () => setNowTick(Date.now()),
      (hasTimedSuspension || hasTimedCreationPause) && workspace === 'players' ? 1000 : 10000
    );
    return () => window.clearInterval(interval);
  }, [
    isAdmin,
    googleAccounts,
    workspace,
    platformConfig?.accountCreationPaused,
    platformConfig?.accountCreationPausedUntil,
  ]);

  useEffect(() => {
    const syncCount = () => setConsoleErrorsCount(getUnresolvedConsoleErrorsCount());
    window.addEventListener('roadto2000:error-console-updated', syncCount);
    return () => window.removeEventListener('roadto2000:error-console-updated', syncCount);
  }, []);

  const applyMergedVisitors = (merged: VisitorRecord[]) => {
    setVisitors(merged);
    setVisitorsCounts({
      onlineCount: merged.filter((v) => v.isOnline).length,
      totalCount: merged.length,
      blockedCount: merged.filter((v) => v.blocked).length,
    });
  };

  const loadVisitors = async (silent = false) => {
    if (!isAdmin) return;
    if (!silent) setVisitorsLoading(true);
    try {
      const res = await fetchVisitorsList();
      if (res.success) {
        if (res.expressAuthorized) {
          latestExpressVisitorsRef.current = res.visitors.filter(
            (v) => v.syncChannel === 'express' || v.syncChannel === 'hybrid'
          );
        }
        setVisitorsFirestoreLive(Boolean(res.firestoreConnected));
        setVisitorsUnauthorized(Boolean(!res.firestoreConnected && res.unauthorized));
        applyMergedVisitors(res.visitors || []);
        setVisitorsError(null);
      } else {
        setVisitorsFirestoreLive(false);
        setVisitorsUnauthorized(Boolean(res.unauthorized));
        setVisitorsError(res.error || 'Impossible de charger les connexions.');
      }
    } finally {
      if (!silent) setVisitorsLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    loadVisitors(false);

    let unsubFs: (() => void) | null = null;
    const attachFirestoreStream = () => {
      if (unsubFs) {
        unsubFs();
        unsubFs = null;
      }
      unsubFs = subscribeVisitorsFirestore({
        onUpdate: (fsVisitors) => {
          setVisitorsFirestoreLive(true);
          setVisitorsUnauthorized(false);
          setVisitorsError(null);
          const merged = mergeVisitorLists(fsVisitors, latestExpressVisitorsRef.current);
          applyMergedVisitors(merged);
        },
      });
    };

    attachFirestoreStream();
    const unsubAuth = onAuthStateChanged(auth, () => {
      attachFirestoreStream();
      loadVisitors(true);
    });

    const interval = setInterval(
      () => loadVisitors(true),
      workspace === 'visitors' ? 8000 : 25000
    );
    return () => {
      clearInterval(interval);
      if (unsubFs) unsubFs();
      unsubAuth();
    };
  }, [isAdmin, workspace]);

  const handleBlockVisitor = async (visitor: VisitorRecord) => {
    if (visitor.visitorId === currentAdminVisitorId) {
      onShowMessage('Impossible de bloquer votre propre appareil administrateur.', 'warning');
      return;
    }
    setVisitorActionBusyId(visitor.visitorId);
    try {
      const res = await blockVisitor({
        visitorId: visitor.visitorId,
        blockIp: Boolean(blockIpDraft[visitor.visitorId]),
        reason: (blockReasonDraft[visitor.visitorId] || '').trim() || undefined,
        visitor,
      });
      if (res.success) {
        onShowMessage(`Visiteur ${visitor.ip || visitor.visitorId} bloqué.`, 'warning', 'Accès Bloqué');
        await loadVisitors(true);
      } else {
        onShowMessage(res.error || 'Échec du blocage.', 'warning');
      }
    } finally {
      setVisitorActionBusyId(null);
    }
  };

  const handleUnblockVisitor = async (visitor: VisitorRecord) => {
    setVisitorActionBusyId(visitor.visitorId);
    try {
      const res = await unblockVisitor({
        visitorId: visitor.visitorId,
        unblockIp: true,
        visitor,
      });
      if (res.success) {
        onShowMessage(`Visiteur ${visitor.ip || visitor.visitorId} débloqué.`, 'success', 'Accès Rétabli');
        await loadVisitors(true);
      } else {
        onShowMessage(res.error || 'Échec du déblocage.', 'warning');
      }
    } finally {
      setVisitorActionBusyId(null);
    }
  };

  const handleDeleteVisitor = async (visitor: VisitorRecord) => {
    if (visitor.visitorId === currentAdminVisitorId) {
      onShowMessage('Impossible de supprimer votre session active.', 'warning');
      return;
    }
    setVisitorActionBusyId(visitor.visitorId);
    try {
      const res = await deleteVisitorRecord(visitor.visitorId, visitor);
      if (res.success) {
        onShowMessage('Entrée visiteur supprimée.', 'info');
        await loadVisitors(true);
      } else {
        onShowMessage(res.error || 'Échec de suppression.', 'warning');
      }
    } finally {
      setVisitorActionBusyId(null);
    }
  };

  const googleAccountsByUid = useMemo(() => {
    const map = new Map<string, GoogleAccountRecord>();
    for (const acc of googleAccounts) {
      map.set(acc.uid, acc);
    }
    return map;
  }, [googleAccounts]);

  const googleAccountsByEmail = useMemo(() => {
    const map = new Map<string, GoogleAccountRecord>();
    for (const acc of googleAccounts) {
      if (acc.email) map.set(acc.email.toLowerCase(), acc);
    }
    return map;
  }, [googleAccounts]);

  const googleSummary = useMemo(() => {
    const online = googleAccounts.filter((a) => a.isOnline).length;
    const validated = googleAccounts.filter(
      (a) => a.role === 'owner' || Boolean(a.canEditProfile)
    ).length;
    const pending = googleAccounts.filter(
      (a) => a.role !== 'owner' && !a.canEditProfile && !isGoogleAccountSuspendedNow(a, nowTick)
    ).length;
    const chatPending = googleAccounts.filter(
      (a) =>
        a.role !== 'owner' &&
        !a.chatVerified &&
        a.chatVerificationStatus === 'pending' &&
        !isGoogleAccountSuspendedNow(a, nowTick)
    ).length;
    const restricted = googleAccounts.filter((a) => isGoogleAccountSuspendedNow(a, nowTick)).length;
    const expiredCount = googleAccounts.filter((a) =>
      isGoogleAccountSuspensionExpired(a, nowTick)
    ).length;
    return {
      total: googleAccounts.length,
      online,
      validated,
      pending,
      chatPending,
      restricted,
      expiredCount,
    };
  }, [googleAccounts, nowTick]);

  const filteredAndSortedGoogleAccounts = useMemo(() => {
    const q = googleSearch.trim().toLowerCase();
    const filtered = googleAccounts.filter((acc) => {
      const isRestr = isGoogleAccountSuspendedNow(acc, nowTick);
      const isVal = acc.role === 'owner' || Boolean(acc.canEditProfile);
      const isChatPending =
        acc.role !== 'owner' && !acc.chatVerified && acc.chatVerificationStatus === 'pending';
      if (googleFilter === 'online' && !acc.isOnline) return false;
      if (googleFilter === 'validated' && !isVal) return false;
      if (googleFilter === 'pending' && (isVal || isRestr)) return false;
      if (googleFilter === 'chat_pending' && (!isChatPending || isRestr)) return false;
      if (googleFilter === 'restricted' && !isRestr) return false;
      if (!q) return true;
      const linkedChess = personalAccountsByUid[acc.uid]?.chessUsername || '';
      return (
        (acc.email || '').toLowerCase().includes(q) ||
        (acc.googleDisplayName || '').toLowerCase().includes(q) ||
        (acc.customName || '').toLowerCase().includes(q) ||
        (acc.customTag || '').toLowerCase().includes(q) ||
        linkedChess.toLowerCase().includes(q) ||
        (acc.lastIp || '').toLowerCase().includes(q) ||
        (acc.uid || '').toLowerCase().includes(q) ||
        (acc.lastOs || '').toLowerCase().includes(q) ||
        (acc.lastBrowser || '').toLowerCase().includes(q) ||
        (acc.ipHistory || []).some((ip) => ip.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (googleSort === 'name') {
        return resolveEffectiveAccountName(a).localeCompare(resolveEffectiveAccountName(b), 'fr');
      }
      if (googleSort === 'connections') {
        return (b.connectionCount || 0) - (a.connectionCount || 0);
      }
      if (googleSort === 'recent') {
        return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
      }
      if (googleSort === 'status') {
        const rank = (acc: GoogleAccountRecord) => {
          if (acc.role === 'owner') return 0;
          if (acc.status === 'blocked') return 4;
          if (isGoogleAccountSuspendedNow(acc, nowTick)) return 3;
          if (acc.canEditProfile) return 1;
          return 2;
        };
        const diff = rank(a) - rank(b);
        if (diff !== 0) return diff;
        return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
      }
      // Default: 'online'
      if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
      if (Boolean(a.isOnline) !== Boolean(b.isOnline)) return a.isOnline ? -1 : 1;
      return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
    });
  }, [googleAccounts, googleFilter, googleSearch, googleSort, nowTick, personalAccountsByUid]);

  const managingGoogleAccount = useMemo(
    () => (managingGoogleUid ? googleAccountsByUid.get(managingGoogleUid) || null : null),
    [managingGoogleUid, googleAccountsByUid]
  );

  const handleQuickToggleValidate = async (acc: GoogleAccountRecord) => {
    if (!onUpdateGoogleAccountMeta) return;
    if (acc.role === 'owner' || acc.uid === currentGoogleUid) return;
    setBusyGoogleUid(acc.uid);
    try {
      const nextVal = !acc.canEditProfile;
      const res = await onUpdateGoogleAccountMeta(acc.uid, { canEditProfile: nextVal });
      if (res.success) {
        onShowMessage(
          nextVal
            ? `${resolveEffectiveAccountName(acc)} peut maintenant personnaliser son profil.`
            : `Validation profil retirée pour ${resolveEffectiveAccountName(acc)}.`,
          nextVal ? 'success' : 'info',
          'Comptes Google'
        );
      } else {
        onShowMessage(res.error || 'Action impossible.', 'warning');
      }
    } finally {
      setBusyGoogleUid(null);
    }
  };

  const handleQuickChatVerify = async (acc: GoogleAccountRecord, approve: boolean) => {
    if (!onUpdateGoogleAccountMeta) return;
    if (acc.role === 'owner' || acc.uid === currentGoogleUid) return;
    setBusyGoogleUid(acc.uid);
    try {
      const res = await onUpdateGoogleAccountMeta(acc.uid, {
        chatVerified: approve,
        chatVerificationStatus: approve ? 'approved' : 'rejected',
      });
      if (res.success) {
        onShowMessage(
          approve
            ? `${resolveEffectiveAccountName(acc)} est vérifié pour chatter sur WhatsNews.`
            : `Demande WhatsNews refusée pour ${resolveEffectiveAccountName(acc)}.`,
          approve ? 'success' : 'info',
          'WhatsNews'
        );
      } else {
        onShowMessage(res.error || 'Action impossible.', 'warning');
      }
    } finally {
      setBusyGoogleUid(null);
    }
  };

  const handleCleanupExpiredSuspensions = async () => {
    if (!onUpdateGoogleAccountMeta || isCleaningExpired) return;
    const expired = googleAccounts.filter((a) => isGoogleAccountSuspensionExpired(a, nowTick));
    if (expired.length === 0) return;
    setIsCleaningExpired(true);
    try {
      for (const acc of expired) {
        await onUpdateGoogleAccountMeta(acc.uid, {
          status: 'active',
          suspendedUntil: 0,
          statusReason: '',
        });
      }
      onShowMessage(`${expired.length} suspension(s) expirée(s) clôturée(s).`, 'success');
    } finally {
      setIsCleaningExpired(false);
    }
  };

  const handleExportGoogleAccountsCsv = () => {
    const header = [
      'UID',
      'Email',
      'Nom Google',
      'Pseudo Perso',
      'Badge',
      'Statut',
      'Valide',
      'En ligne',
      'IP',
      'OS',
      'Navigateur',
      'Connexions',
      'Derniere Connexion',
    ];
    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredAndSortedGoogleAccounts.map((a) => [
      a.uid,
      a.email,
      a.googleDisplayName,
      a.customName,
      a.customTag,
      a.status,
      a.canEditProfile ? 'Oui' : 'Non',
      a.isOnline ? 'Oui' : 'Non',
      a.lastIp,
      a.lastOs,
      a.lastBrowser,
      a.connectionCount,
      formatParisTimestamp(a.lastSeenAt),
    ]);
    const csv = [header.map(escapeCsv).join(';'), ...rows.map((r) => r.map(escapeCsv).join(';'))].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roadto2000_comptes_google_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onShowMessage('Export CSV des comptes Google téléchargé.', 'success');
  };

  const handleTriggerGlobalA2fDisconnect = async () => {
    if (!onGlobalDisconnectAllA2f || isGlobalRevoking) return;
    setIsGlobalRevoking(true);
    try {
      await onGlobalDisconnectAllA2f();
      setConfirmGlobalRevoke(false);
    } finally {
      setIsGlobalRevoking(false);
    }
  };

  // Resolve SHA-256 IP hash keys for all distinct visitor IPs to lookup trustedIpTags
  useEffect(() => {
    let active = true;
    const uniqueIps = Array.from(
      new Set(visitors.map((v) => (v.ip || '').trim() || 'Inconnue'))
    );
    const missing = uniqueIps.filter((ip) => ip !== 'Inconnue' && !ipToHashMap[ip]);
    if (missing.length === 0) return;

    Promise.all(missing.map(async (ip) => [ip, await ipToDocKey(ip)] as const)).then((pairs) => {
      if (!active) return;
      setIpToHashMap((prev) => {
        const next = { ...prev };
        for (const [ip, hash] of pairs) {
          next[ip] = hash;
        }
        return next;
      });
    });

    return () => {
      active = false;
    };
  }, [visitors, ipToHashMap]);

  interface IpConnectionGroup {
    ipKey: string;
    ip: string;
    ipHash: string;
    isHabitual: boolean;
    label: string;
    devices: VisitorRecord[];
    onlineCount: number;
    blockedCount: number;
    totalConnections: number;
    latestSeen: number;
    containsSelf: boolean;
    linkedAccounts: GoogleAccountRecord[];
  }

  const allIpGroups = useMemo<IpConnectionGroup[]>(() => {
    const byIp = new Map<string, VisitorRecord[]>();
    for (const v of visitors) {
      const ipNorm = (v.ip || '').trim() || 'Inconnue';
      const list = byIp.get(ipNorm) || [];
      list.push(v);
      byIp.set(ipNorm, list);
    }

    const groups: IpConnectionGroup[] = [];
    for (const [ip, rawDevices] of byIp.entries()) {
      const devices = [...rawDevices].sort((a, b) => {
        if (Boolean(a.isOnline) !== Boolean(b.isOnline)) return a.isOnline ? -1 : 1;
        return (b.lastSeen || 0) - (a.lastSeen || 0);
      });
      const ipHash = ip !== 'Inconnue' ? ipToHashMap[ip] || '' : '';
      const tag = ipHash ? trustedIpTags[ipHash] : undefined;
      const isHabitual = Boolean(tag?.isHabitual);
      const label = tag?.label || '';

      const linkedMap = new Map<string, GoogleAccountRecord>();
      for (const d of devices) {
        const acc =
          (d.googleUid ? googleAccountsByUid.get(d.googleUid) : undefined) ||
          (d.googleEmail ? googleAccountsByEmail.get(d.googleEmail.toLowerCase()) : undefined);
        if (acc) linkedMap.set(acc.uid, acc);
      }

      groups.push({
        ipKey: ip,
        ip,
        ipHash,
        isHabitual,
        label,
        devices,
        onlineCount: devices.filter((d) => d.isOnline).length,
        blockedCount: devices.filter((d) => d.blocked).length,
        totalConnections: devices.reduce((sum, d) => sum + (d.connectionCount || 1), 0),
        latestSeen: Math.max(...devices.map((d) => d.lastSeen || 0), 0),
        containsSelf: devices.some((d) => d.visitorId === currentAdminVisitorId),
        linkedAccounts: Array.from(linkedMap.values()),
      });
    }

    // Strict priority: IP Habituée en haut -> En ligne -> Nb total de connexions -> Activité récente
    groups.sort((a, b) => {
      if (a.isHabitual !== b.isHabitual) return a.isHabitual ? -1 : 1;
      const aOnline = a.onlineCount > 0;
      const bOnline = b.onlineCount > 0;
      if (aOnline !== bOnline) return aOnline ? -1 : 1;
      if (b.totalConnections !== a.totalConnections) return b.totalConnections - a.totalConnections;
      return b.latestSeen - a.latestSeen;
    });

    return groups;
  }, [
    visitors,
    ipToHashMap,
    trustedIpTags,
    googleAccountsByUid,
    googleAccountsByEmail,
    currentAdminVisitorId,
  ]);

  const habitualIpCount = useMemo(
    () => allIpGroups.filter((g) => g.isHabitual).length,
    [allIpGroups]
  );

  const filteredIpGroups = useMemo(() => {
    const q = visitorSearch.trim().toLowerCase();
    return allIpGroups.filter((group) => {
      if (visitorFilter === 'online' && group.onlineCount === 0) return false;
      if (visitorFilter === 'habitual' && !group.isHabitual) return false;
      if (visitorFilter === 'blocked' && group.blockedCount === 0) return false;
      if (!q) return true;
      if (
        group.ip.toLowerCase().includes(q) ||
        group.label.toLowerCase().includes(q)
      ) {
        return true;
      }
      return group.devices.some((v) => {
        const linked =
          (v.googleUid ? googleAccountsByUid.get(v.googleUid) : undefined) ||
          (v.googleEmail ? googleAccountsByEmail.get(v.googleEmail.toLowerCase()) : undefined);
        return (
          (v.username || '').toLowerCase().includes(q) ||
          (v.browser || '').toLowerCase().includes(q) ||
          (v.os || '').toLowerCase().includes(q) ||
          (v.visitorId || '').toLowerCase().includes(q) ||
          (v.sourceOrigin || '').toLowerCase().includes(q) ||
          (v.googleEmail || '').toLowerCase().includes(q) ||
          (v.googleDisplayName || '').toLowerCase().includes(q) ||
          (linked?.customName || '').toLowerCase().includes(q) ||
          (linked?.customTag || '').toLowerCase().includes(q)
        );
      });
    });
  }, [allIpGroups, visitorFilter, visitorSearch, googleAccountsByUid, googleAccountsByEmail]);

  const handleToggleHabitualIp = async (ip: string, currentHabitual: boolean, existingLabel: string) => {
    if (!ip || ip === 'Inconnue') {
      onShowMessage('Impossible de classer une adresse IP inconnue.', 'warning');
      return;
    }
    setBusyIpKey(ip);
    try {
      const nextHabitual = !currentHabitual;
      const res = await saveTrustedIpTag({
        ip,
        isHabitual: nextHabitual,
        label: existingLabel,
      });
      if (res.success) {
        onShowMessage(
          nextHabitual
            ? `IP ${ip} classée en « IP Habituée ». Elle apparaîtra en haut.`
            : `IP ${ip} retirée des IPs habituées.`,
          nextHabitual ? 'success' : 'info',
          'Connexions IP'
        );
      } else {
        onShowMessage(res.error || 'Erreur lors de la classification IP.', 'warning');
      }
    } finally {
      setBusyIpKey(null);
    }
  };

  const handleSaveIpLabel = async (ip: string, currentHabitual: boolean) => {
    const label = (ipTagLabelDraft[ip] ?? '').trim();
    setBusyIpKey(ip);
    try {
      const res = await saveTrustedIpTag({
        ip,
        isHabitual: currentHabitual || Boolean(label),
        label,
      });
      if (res.success) {
        setEditingIpTagKey(null);
        onShowMessage(
          label ? `Libellé « ${label} » enregistré pour ${ip}.` : `Libellé retiré pour ${ip}.`,
          'success'
        );
      } else {
        onShowMessage(res.error || 'Erreur enregistrement libellé.', 'warning');
      }
    } finally {
      setBusyIpKey(null);
    }
  };

  const handleToggleBlockWholeIp = async (group: IpConnectionGroup, block: boolean) => {
    if (group.ip === 'Inconnue') return;
    if (block && group.containsSelf) {
      onShowMessage('Impossible de bloquer l’IP de votre propre appareil administrateur.', 'warning');
      return;
    }
    setBusyIpKey(group.ip);
    try {
      const targetDevice = group.devices[0];
      const res = block
        ? await blockIpAddressDirect({
            ip: group.ip,
            visitor: targetDevice,
          })
        : await unblockIpAddressDirect({
            ip: group.ip,
            visitor: targetDevice,
          });
      if (res.success) {
        onShowMessage(
          block ? `Adresse IP ${group.ip} bloquée.` : `Adresse IP ${group.ip} débloquée.`,
          block ? 'warning' : 'success',
          'Blocage IP'
        );
        await loadVisitors(true);
      } else {
        onShowMessage(res.error || 'Action IP impossible.', 'warning');
      }
    } finally {
      setBusyIpKey(null);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    const unsub = subscribeBroadcastMessagesFirestore({
      isAdmin: true,
      onUpdate: setBroadcastMessages,
    });
    return () => unsub();
  }, [isAdmin]);

  const handlePublishBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgTitle.trim() || !msgContent.trim()) {
      onShowMessage('Renseignez un titre et un message complet.', 'warning');
      return;
    }
    setIsSendingMsg(true);
    try {
      const res = await publishBroadcastMessageToFirestore({
        title: msgTitle,
        content: msgContent,
        priority: msgPriority,
        senderLabel: msgSenderLabel,
      });
      if (res.ok) {
        setMsgTitle('');
        setMsgContent('');
        onShowMessage('Lettre officielle envoyée aux utilisateurs dans Notifications → Messages.', 'success');
      } else {
        onShowMessage(res.error || 'Erreur lors de la publication du message.', 'warning');
      }
    } finally {
      setIsSendingMsg(false);
    }
  };

  const handleDeleteBroadcast = async (id: string) => {
    setDeletingMsgId(id);
    try {
      const res = await deleteBroadcastMessageFromFirestore(id);
      if (res.ok) {
        onShowMessage('Lettre officielle supprimée.', 'info');
      } else {
        onShowMessage(res.error || 'Suppression impossible.', 'warning');
      }
    } finally {
      setDeletingMsgId(null);
    }
  };

  const refreshAccounts = () => {
    setAccounts(getPublicAuthorizedAccounts());
    setRegistryConfig(getAccountsRegistryConfig());
  };

  useEffect(() => {
    refreshAccounts();
    const handler = () => refreshAccounts();
    window.addEventListener('roadto2000:accounts-updated', handler);
    return () => window.removeEventListener('roadto2000:accounts-updated', handler);
  }, []);

  const readPlayerMeta = (username: string): Omit<EnrichedAccount, 'username' | 'status' | 'isMaster'> => {
    const clean = username.trim().toLowerCase();
    const creds = getClientJsonBinCredentials(clean);
    const history = getStoredSyncHistory(clean);
    let parsedSettings: Partial<AppSettings> = {};
    let createdAt: string | null = null;
    try {
      const raw = localStorage.getItem(`roadto2000_settings_${clean}`);
      if (raw) parsedSettings = JSON.parse(raw);
      createdAt = localStorage.getItem(`roadto2000_acc_created_${clean}`);
    } catch {}
    const latestSync = history.length > 0 ? history[0] : null;
    return {
      binId: creds.binId,
      hasKey: Boolean(creds.apiKey),
      syncCount: history.length,
      latestRating: latestSync?.bestRating ?? null,
      latestDate: latestSync?.timestamp ?? null,
      startElo: parsedSettings.startElo ?? 1500,
      targetElo: parsedSettings.targetElo ?? 2000,
      targetDate: parsedSettings.targetDate ?? '2027-12-31',
      selectedMode: (parsedSettings.selectedMode as GameMode | 'auto') ?? 'auto',
      createdAt,
    };
  };

  const enrichedAccounts: EnrichedAccount[] = useMemo(() => {
    return accounts.map((acc) => ({
      ...acc,
      ...readPlayerMeta(acc.username),
    }));
  }, [accounts]);

  const handleExportPlatformBackup = () => {
    const allData = enrichedAccounts.map((acc) => ({
      ...acc,
      history: getStoredSyncHistory(acc.username),
    }));
    const blob = new Blob(
      [
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            platform: 'RoadTo2000Elo',
            accounts: allData,
            googleAccounts,
          },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roadto2000_platform_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onShowMessage('Archive globale téléchargée.', 'success');
  };

  const handleDetectCurrentIp = async () => {
    setIsDetectingIp(true);
    try {
      const ip = await getClientIp();
      if (ip) {
        setNewIpInput(ip);
        onShowMessage(`IP détectée : ${ip}`, 'info');
      } else {
        onShowMessage('Impossible de détecter votre IP publique.', 'warning');
      }
    } finally {
      setIsDetectingIp(false);
    }
  };

  const handleAddIp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIpInput.trim() || newIpInput.trim().length < 7) {
      onShowMessage('Veuillez saisir une adresse IP valide.', 'warning');
      return;
    }
    if (addTrustedIp(newIpInput.trim())) {
      setTrustedIpsState(getTrustedIps());
      setNewIpInput('');
      onShowMessage('Adresse IP ajoutée à la liste de confiance.', 'success');
    }
  };

  const handleRemoveIp = (ip: string) => {
    removeTrustedIp(ip);
    setTrustedIpsState(getTrustedIps());
    onShowMessage(`IP ${ip} retirée.`, 'info');
  };

  const generatedJsonString = useMemo(() => {
    return JSON.stringify(
      buildInitialJsonBinPayload({
        username: tplUser,
        startElo: tplStartElo,
        targetElo: tplTargetElo,
        startDate: tplStartDate,
        targetDate: tplTargetDate,
        selectedMode: tplMode,
        trajectoryModel: tplTrajectory,
      }),
      null,
      2
    );
  }, [tplUser, tplStartElo, tplTargetElo, tplStartDate, tplTargetDate, tplMode, tplTrajectory]);

  const handleCopyTemplate = () => {
    navigator.clipboard.writeText(generatedJsonString).then(() => {
      setCopiedTpl(true);
      setTimeout(() => setCopiedTpl(false), 2000);
      onShowMessage('JSON de base joueur copié.', 'success');
    });
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([generatedJsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jsonbin_init_${(tplUser || 'joueur').trim().toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const registryJsonString = useMemo(() => {
    return JSON.stringify(buildAccountsRegistryPayload(), null, 2);
  }, [accounts]);

  const handleCopyRegistryJson = () => {
    navigator.clipboard.writeText(registryJsonString).then(() => {
      setCopiedRegistryJson(true);
      setTimeout(() => setCopiedRegistryJson(false), 2000);
      onShowMessage('JSON du Registre copié.', 'success');
    });
  };

  const handleDownloadRegistryJson = () => {
    const blob = new Blob([registryJsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'roadto2000_accounts_registry_init.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveRegistryConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsTestingRegistry(true);
    try {
      const res = await saveAccountsRegistryConfig({
        binId: regBinIdInput.trim(),
        apiKey: regApiKeyInput.trim(),
        enabled: true,
      });
      setRegistryConfig(getAccountsRegistryConfig());
      if (res.success && res.status === 'synced') {
        onShowMessage('Registre Cloud JSONBin connecté et vérifié.', 'success', 'Registre Cloud');
      } else if (res.status === 'pending_keys') {
        onShowMessage('Bin ID retiré.', 'info');
      } else {
        onShowMessage(res.error || 'Bin ID ou clé invalide.', 'warning', 'Erreur JSONBin');
      }
    } finally {
      setIsTestingRegistry(false);
    }
  };

  const handleManualPushRegistry = async () => {
    setIsSyncingRegistry(true);
    try {
      const res = await pushAccountsRegistryToJsonBin();
      setRegistryConfig(getAccountsRegistryConfig());
      if (res.success) {
        onShowMessage(`${res.accountsCount} compte(s) poussé(s) sur JSONBin (${registryConfig.binId}).`, 'success');
      } else {
        onShowMessage(res.error || 'Échec de synchronisation vers JSONBin.', 'warning');
      }
    } finally {
      setIsSyncingRegistry(false);
    }
  };

  const handleManualPullRegistry = async () => {
    setIsSyncingRegistry(true);
    try {
      const res = await pullAccountsRegistryFromJsonBin(true);
      refreshAccounts();
      if (res.success) {
        onShowMessage(`${res.importedCount ?? 0} compte(s) synchronisé(s) depuis le registre cloud.`, 'success');
      } else {
        onShowMessage(res.error || 'Échec de lecture depuis JSONBin.', 'warning');
      }
    } finally {
      setIsSyncingRegistry(false);
    }
  };

  const siteIsPaused = Boolean(siteActivityConfig?.enabled);

  // Locked gate screen
  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-neutral-800 bg-[#0b0e14] p-8 sm:p-12 text-center space-y-5">
        <div className="mx-auto h-14 w-14 rounded-2xl border border-[#facc15]/30 bg-[#facc15]/10 flex items-center justify-center text-[#facc15]">
          <Lock className="h-6 w-6" />
        </div>
        <div className="space-y-2 max-w-md mx-auto">
          <h2 className="text-xl font-bold text-white font-display">Console d&apos;Administration verrouillée</h2>
          <p className="text-sm text-neutral-400 leading-relaxed">
            Validez votre code à 6 chiffres depuis votre application Authenticator pour ouvrir la console de gestion.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenSecurityModal('Console Administration')}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-bold transition-colors whitespace-nowrap min-h-[42px]"
        >
          <ShieldCheck className="h-4 w-4" />
          <span>Déverrouiller avec l&apos;A2F Principale</span>
        </button>
      </div>
    );
  }

  const workspaceTabs: {
    id: AdminWorkspaceTab;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeTone?: 'emerald' | 'red' | 'sky' | 'neutral';
    pulse?: boolean;
  }[] = [
    {
      id: 'activity',
      label: 'Activité du site',
      icon: <Power className="h-4 w-4" />,
      badge: siteIsPaused ? 'Pause' : undefined,
      badgeTone: siteIsPaused ? 'sky' : undefined,
    },
    {
      id: 'players',
      label: 'Comptes Google',
      icon: <ShieldCheck className="h-4 w-4" />,
      badge: googleSummary.chatPending > 0 ? `${googleAccounts.length} · ${googleSummary.chatPending} chat` : googleAccounts.length,
      badgeTone: googleSummary.chatPending > 0 ? 'sky' : 'neutral',
    },
    {
      id: 'visitors',
      label: 'Connexions & IPs',
      icon: <Users className="h-4 w-4" />,
      badge: `${allIpGroups.length} IPs (${visitorsCounts.onlineCount})`,
      badgeTone: visitorsCounts.onlineCount > 0 ? 'emerald' : 'neutral',
      pulse: visitorsCounts.onlineCount > 0,
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: <Mail className="h-4 w-4" />,
      badge: broadcastMessages.length,
      badgeTone: 'neutral',
    },
    {
      id: 'errors',
      label: 'Console Erreurs',
      icon: <Terminal className="h-4 w-4" />,
      badge: consoleErrorsCount > 0 ? (consoleErrorsCount > 99 ? '99+' : consoleErrorsCount) : undefined,
      badgeTone: 'red',
    },
    {
      id: 'jsonbin',
      label: 'Registre Cloud',
      icon: <Database className="h-4 w-4" />,
    },
    {
      id: 'security',
      label: 'Sécurité & A2F',
      icon: <KeyRound className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-5 sm:space-y-6 animate-in fade-in duration-150 overflow-x-hidden">
      {/* 1. CLEAN ENTERPRISE COMMAND HEADER (PC & Mobile Responsive) */}
      <header className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-400">
            <span className="font-semibold text-[#facc15]">Administration</span>
            <span aria-hidden="true">/</span>
            <span className="font-mono text-neutral-300">@{currentUsername}</span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-bold text-[#10b981]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
              <span>A2F Active</span>
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-white font-display tracking-tight">
            Console d&apos;Administration
          </h1>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportPlatformBackup}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-neutral-200 hover:text-white text-xs font-semibold transition-colors whitespace-nowrap min-h-[42px]"
          >
            <Download className="h-3.5 w-3.5 text-[#facc15]" />
            <span>Exporter archive</span>
          </button>

          <button
            type="button"
            onClick={onLockAdmin}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-neutral-200 hover:text-white text-xs font-semibold transition-colors whitespace-nowrap min-h-[42px]"
          >
            <Unlock className="h-3.5 w-3.5 text-[#10b981]" />
            <span>Verrouiller</span>
          </button>

          {!confirmGlobalRevoke ? (
            <button
              type="button"
              onClick={() => setConfirmGlobalRevoke(true)}
              disabled={a2fCooldownSeconds > 0 || !onGlobalDisconnectAllA2f}
              title="Déconnecter simultanément toutes les sessions A2F (y compris la vôtre) avec délai de 5 secondes"
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#ef4444] text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 min-h-[42px]"
            >
              <PowerOff className="h-3.5 w-3.5" />
              <span>
                {a2fCooldownSeconds > 0
                  ? `Pause A2F (${a2fCooldownSeconds}s)`
                  : 'Couper tous les A2F (5s)'}
              </span>
            </button>
          ) : (
            <div className="col-span-2 sm:col-span-1 inline-flex items-center justify-between gap-1.5 rounded-xl border border-[#ef4444]/50 bg-[#ef4444]/15 px-2.5 py-1.5 min-h-[42px]">
              <button
                type="button"
                onClick={handleTriggerGlobalA2fDisconnect}
                disabled={isGlobalRevoking}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#ef4444] hover:bg-red-600 text-white text-xs font-bold whitespace-nowrap"
              >
                {isGlobalRevoking ? 'Arrêt...' : 'Confirmer arrêt A2F'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmGlobalRevoke(false)}
                disabled={isGlobalRevoking}
                className="px-2.5 py-1.5 rounded-lg border border-neutral-700 bg-neutral-900 text-neutral-300 hover:text-white text-xs font-semibold"
              >
                Annuler
              </button>
            </div>
          )}
        </div>
      </header>

      {/* 2. CLEAN 4-CARD KPI STRIP */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setWorkspace('visitors')}
          className="text-left rounded-2xl border border-neutral-800/90 bg-[#0b0e14] hover:border-emerald-500/40 p-4 space-y-1.5 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-neutral-400">En ligne</span>
            <Wifi className="h-4 w-4 text-[#10b981]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#10b981]">
              {visitorsCounts.onlineCount}
            </span>
            <span className="text-[11px] text-neutral-400 font-mono tabular-nums truncate">
              {googleSummary.online} Google
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setWorkspace('players')}
          className="text-left rounded-2xl border border-neutral-800/90 bg-[#0b0e14] hover:border-[#facc15]/40 p-4 space-y-1.5 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-neutral-400">Comptes Google</span>
            <Users className="h-4 w-4 text-[#facc15]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-white">
              {googleSummary.total}
            </span>
            <span className="text-[11px] text-neutral-400 font-mono tabular-nums truncate">
              {googleSummary.validated} validés · {googleSummary.restricted} restreints
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setWorkspace('activity')}
          className="text-left rounded-2xl border border-neutral-800/90 bg-[#0b0e14] hover:border-sky-500/40 p-4 space-y-1.5 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-neutral-400">État du Site</span>
            <Power className={`h-4 w-4 ${siteIsPaused ? 'text-sky-400' : 'text-[#10b981]'}`} />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className={`text-base sm:text-lg font-bold ${siteIsPaused ? 'text-sky-300' : 'text-[#10b981]'}`}>
              {siteIsPaused ? 'En pause' : 'Ouvert'}
            </span>
            <span className="text-[11px] text-neutral-400 font-mono truncate">
              {siteIsPaused ? siteActivityConfig?.mode || 'Maintenance' : 'Temps réel'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setWorkspace(consoleErrorsCount > 0 ? 'errors' : 'security')}
          className="text-left rounded-2xl border border-neutral-800/90 bg-[#0b0e14] hover:border-neutral-700 p-4 space-y-1.5 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-neutral-400">Sécurité &amp; Console</span>
            <Terminal className={`h-4 w-4 ${consoleErrorsCount > 0 ? 'text-[#ef4444]' : 'text-sky-400'}`} />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className={`text-base sm:text-lg font-bold ${consoleErrorsCount > 0 ? 'text-[#ef4444]' : 'text-white'}`}>
              {consoleErrorsCount > 0 ? `${consoleErrorsCount} alerte(s)` : 'Système OK'}
            </span>
            <span className="text-[11px] text-neutral-400 font-mono tabular-nums truncate">
              {trustedIps.length} IP(s)
            </span>
          </div>
        </button>
      </section>

      {/* 3. WORKSPACE NAVIGATION BAR (Horizontal Scroll on Phone, Clean Wrap on Desktop) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="overflow-x-auto no-scrollbar pb-1 sm:pb-0 -mx-1 px-1">
          <div className="inline-flex items-center gap-1 p-1.5 rounded-2xl bg-[#0b0e14] border border-neutral-800/90 min-w-max">
            {workspaceTabs.map((tab) => {
              const active = workspace === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWorkspace(tab.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                    active
                      ? 'bg-[#facc15] text-black shadow-sm'
                      : 'text-neutral-400 hover:text-white hover:bg-[#101622]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.pulse && (
                    <span
                      className={`h-2 w-2 rounded-full ${
                        active ? 'bg-black' : 'bg-[#10b981] animate-pulse'
                      }`}
                    />
                  )}
                  {tab.badge !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none ${
                        active
                          ? 'bg-black/15 text-black'
                          : tab.badgeTone === 'red'
                          ? 'bg-[#ef4444] text-white'
                          : tab.badgeTone === 'emerald'
                          ? 'bg-emerald-500/20 text-[#10b981]'
                          : tab.badgeTone === 'sky'
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-neutral-800 text-neutral-300'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* WORKSPACE: SITE ACTIVITY & MAINTENANCE/PAUSE CONTROL                  */}
      {/* ===================================================================== */}
      {workspace === 'activity' && (
        <SiteActivityPanel
          currentConfig={siteActivityConfig || getLocalSiteActivityConfig()}
          currentClientIp={clientIp}
          onConfigUpdated={(updated) => {
            if (onSiteActivityUpdated) onSiteActivityUpdated(updated);
          }}
          onShowMessage={onShowMessage}
        />
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE: GOOGLE ACCOUNTS DIRECTORY (SORT, FILTER, VALIDATE & MANAGE) */}
      {/* ===================================================================== */}
      {workspace === 'players' && (() => {
        const creationPausedNow = isAccountCreationCurrentlyBlocked(platformConfig, nowTick);
        return (
        <div className="space-y-5">
          {/* Quick Creation Pause & Chess.com Uniqueness Control Card */}
          <section className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <PauseCircle
                    className={`h-4 w-4 ${
                      creationPausedNow ? 'text-amber-400' : 'text-[#10b981]'
                    }`}
                  />
                  <h3 className="text-sm font-bold text-white">
                    Contrôle des Créations &amp; Liaisons Chess.com
                  </h3>
                  {!platformConfig.allowUserOnboarding ? (
                    <span className="px-2 py-0.5 rounded-md bg-neutral-800 border border-neutral-700 text-neutral-300 text-[10px] font-bold">
                      Onboarding global désactivé
                    </span>
                  ) : creationPausedNow ? (
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                      Créations suspendues
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[#10b981] text-[10px] font-bold">
                      Créations ouvertes
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-400">
                  Bloque temporairement les nouvelles créations de comptes personnels (les espaces existants gardent leur accès). Chaque pseudo Chess.com reste lié à 1 seul compte Google sauf déliage ou remplacement via{' '}
                  <strong className="text-neutral-200">Gérer → Espace Elo &amp; Paramètres</strong>.
                </p>
              </div>

              {onSavePlatformConfig && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {creationPausedNow ? (
                    <button
                      type="button"
                      disabled={isSavingPlatformConfig}
                      onClick={() =>
                        onSavePlatformConfig({
                          accountCreationPaused: false,
                          accountCreationPausedUntil: 0,
                          accountCreationPauseReason: '',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-extrabold transition-colors disabled:opacity-50 min-h-[38px]"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Réactiver les créations</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSavingPlatformConfig || !platformConfig.allowUserOnboarding}
                      onClick={() =>
                        onSavePlatformConfig({
                          accountCreationPaused: true,
                          accountCreationPausedUntil:
                            creationPauseMinutes > 0
                              ? Date.now() + creationPauseMinutes * 60 * 1000
                              : 0,
                          accountCreationPauseReason: creationPauseReasonDraft.trim(),
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-extrabold transition-colors disabled:opacity-50 min-h-[38px]"
                    >
                      <PauseCircle className="h-3.5 w-3.5" />
                      <span>Bloquer les créations</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {creationPausedNow && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-200">
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {platformConfig.accountCreationPausedUntil > 0
                      ? `Pause active jusqu'au ${formatParisTimestamp(platformConfig.accountCreationPausedUntil)}`
                      : 'Pause active pour une durée indéterminée (jusqu’à réactivation manuelle)'}
                  </p>
                  {platformConfig.accountCreationPauseReason && (
                    <p className="text-[11px] text-amber-100/80">
                      Motif affiché : {platformConfig.accountCreationPauseReason}
                    </p>
                  )}
                </div>
                {platformConfig.accountCreationPausedUntil > 0 && (
                  <span className="font-mono font-bold text-amber-300 tabular-nums shrink-0">
                    {formatSuspensionRemaining(platformConfig.accountCreationPausedUntil, nowTick)}
                  </span>
                )}
              </div>
            )}

            {onSavePlatformConfig && !creationPausedNow && platformConfig.allowUserOnboarding && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end pt-1">
                <div className="lg:col-span-6 space-y-1.5">
                  <span className="text-[11px] font-semibold text-neutral-400 block">
                    Durée du blocage temporaire
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Illimité', mins: 0 },
                      { label: '15 min', mins: 15 },
                      { label: '1 heure', mins: 60 },
                      { label: '6 heures', mins: 360 },
                      { label: '24 heures', mins: 1440 },
                      { label: '7 jours', mins: 10080 },
                    ].map((opt) => (
                      <button
                        key={opt.mins}
                        type="button"
                        onClick={() => setCreationPauseMinutes(opt.mins)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors ${
                          creationPauseMinutes === opt.mins
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-neutral-800 bg-[#07090e] text-neutral-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-6 space-y-1.5">
                  <label className="text-[11px] font-semibold text-neutral-400 block">
                    Motif affiché aux nouveaux utilisateurs (optionnel)
                  </label>
                  <input
                    type="text"
                    value={creationPauseReasonDraft}
                    onChange={(e) => setCreationPauseReasonDraft(e.target.value)}
                    maxLength={240}
                    placeholder="Ex : Pause des inscriptions pendant la maintenance..."
                    className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-amber-400 focus:outline-none min-h-[36px]"
                  />
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-5">
            {/* Header + Utilities */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-neutral-800/80">
              <div className="space-y-1">
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 flex-wrap">
                  <ShieldCheck className="h-4 w-4 text-[#facc15]" />
                  <span>Comptes Google &amp; Profils Utilisateurs</span>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-bold text-[#10b981]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10b981] animate-pulse" />
                    <span>Firestore Temps Réel</span>
                  </span>
                </h2>
                <p className="text-xs text-neutral-400">
                  Validez les profils autorisés à changer leur pseudo/photo, gérez leurs badges et verrouillages, consultez leurs IPs ou appliquez des suspensions précises.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {googleSummary.expiredCount > 0 && (
                  <button
                    type="button"
                    onClick={handleCleanupExpiredSuspensions}
                    disabled={isCleaningExpired}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-[#10b981] text-xs font-bold whitespace-nowrap min-h-[38px]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Réactiver {googleSummary.expiredCount} expiré(s)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExportGoogleAccountsCsv}
                  disabled={filteredAndSortedGoogleAccounts.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-neutral-200 text-xs font-semibold transition-colors disabled:opacity-45 whitespace-nowrap min-h-[38px]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#facc15]" />
                  <span>Exporter CSV</span>
                </button>
              </div>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-neutral-800 bg-[#101622] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">Total comptes</span>
                  <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                    {googleSummary.total}
                  </span>
                </div>
                <Users className="h-5 w-5 text-[#facc15]" />
              </div>

              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">En ligne</span>
                  <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#10b981]">
                    {googleSummary.online}
                  </span>
                </div>
                <Wifi className="h-5 w-5 text-[#10b981]" />
              </div>

              <div className="rounded-xl border border-sky-500/30 bg-sky-500/[0.06] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">Profils validés</span>
                  <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-sky-400">
                    {googleSummary.validated}
                  </span>
                </div>
                <Sparkles className="h-5 w-5 text-sky-400" />
              </div>

              <div className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/[0.06] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">Restreints</span>
                  <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#ef4444]">
                    {googleSummary.restricted}
                  </span>
                </div>
                <Ban className="h-5 w-5 text-[#ef4444]" />
              </div>
            </div>

            {/* Filter Pills + Search + Sort */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="overflow-x-auto no-scrollbar -mx-1 px-1">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-neutral-800 bg-[#07090e] min-w-max">
                  {(
                    [
                      { id: 'all', label: `Tous (${googleSummary.total})` },
                      { id: 'online', label: `En ligne (${googleSummary.online})` },
                      { id: 'validated', label: `Validés (${googleSummary.validated})` },
                      { id: 'pending', label: `À valider (${googleSummary.pending})` },
                      { id: 'chat_pending', label: `Chat à valider (${googleSummary.chatPending})` },
                      { id: 'restricted', label: `Restreints (${googleSummary.restricted})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setGoogleFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[36px] ${
                        googleFilter === tab.id
                          ? 'bg-[#facc15] text-black'
                          : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 lg:max-w-lg justify-end">
                <div className="relative flex-1 min-w-0">
                  <Search className="h-3.5 w-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={googleSearch}
                    onChange={(e) => setGoogleSearch(e.target.value)}
                    placeholder="Rechercher pseudo, email, IP, badge..."
                    className="w-full rounded-xl border border-neutral-800 bg-[#07090e] pl-8 pr-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-[#facc15] focus:outline-none min-h-[40px]"
                  />
                </div>

                <div className="relative flex items-center shrink-0">
                  <ArrowUpDown className="h-3.5 w-3.5 text-[#facc15] absolute left-3 pointer-events-none" />
                  <select
                    value={googleSort}
                    onChange={(e) => setGoogleSort(e.target.value as GoogleSortType)}
                    aria-label="Trier les comptes Google"
                    className="w-full sm:w-auto rounded-xl border border-neutral-800 bg-[#07090e] pl-8 pr-3 py-2 text-xs font-semibold text-white focus:border-[#facc15] focus:outline-none min-h-[40px]"
                  >
                    <option value="online">En ligne d&apos;abord</option>
                    <option value="recent">Dernière connexion</option>
                    <option value="name">Nom / Pseudo (A → Z)</option>
                    <option value="connections">Nb de connexions</option>
                    <option value="status">Statut / Validation</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Accounts Responsive Grid */}
            {filteredAndSortedGoogleAccounts.length === 0 ? (
              <div className="py-12 text-center text-xs text-neutral-400 space-y-2 border border-dashed border-neutral-800 rounded-2xl bg-[#07090e]">
                <Users className="h-8 w-8 mx-auto text-neutral-600" />
                <p>Aucun compte Google trouvé pour ce filtre ou cette recherche.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
                {filteredAndSortedGoogleAccounts.map((acc) => {
                  const isOwnerAccount = acc.role === 'owner' || acc.uid === currentGoogleUid;
                  const isBusy = busyGoogleUid === acc.uid;
                  const effectiveName = resolveEffectiveAccountName(acc);
                  const effectiveAvatar = resolveEffectiveAccountAvatar(acc);
                  const linkedPersonal = personalAccountsByUid[acc.uid];
                  const suspendedNow = isGoogleAccountSuspendedNow(acc, nowTick);
                  const suspensionExpired = isGoogleAccountSuspensionExpired(acc, nowTick);
                  const DeviceIcon =
                    acc.lastDeviceType === 'mobile'
                      ? Smartphone
                      : acc.lastDeviceType === 'tablet'
                      ? Tablet
                      : Monitor;

                  const tagColorClass =
                    acc.tagColor === 'gold'
                      ? 'bg-[#facc15]/15 border-[#facc15]/40 text-[#facc15]'
                      : acc.tagColor === 'emerald'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-[#10b981]'
                      : acc.tagColor === 'sky'
                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                      : acc.tagColor === 'purple'
                      ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                      : acc.tagColor === 'rose'
                      ? 'bg-[#ef4444]/15 border-[#ef4444]/40 text-[#ef4444]'
                      : 'bg-neutral-800/80 border-neutral-700 text-neutral-300';

                  return (
                    <article
                      key={acc.uid}
                      className={`rounded-2xl border p-4 flex flex-col justify-between gap-3.5 transition-colors ${
                        acc.status === 'blocked'
                          ? 'border-[#ef4444]/45 bg-[#ef4444]/[0.05]'
                          : suspendedNow
                          ? 'border-sky-400/40 bg-sky-500/[0.05]'
                          : acc.isOnline
                          ? 'border-emerald-500/35 bg-emerald-500/[0.04]'
                          : 'border-neutral-800 bg-[#101622]'
                      }`}
                    >
                      {/* Top Row: Avatar, Name, Badges */}
                      <div className="flex items-start gap-3 min-w-0">
                        <UserAvatar
                          photoUrl={effectiveAvatar}
                          name={effectiveName}
                          size="md"
                          rounded="2xl"
                          borderClassName={
                            isOwnerAccount
                              ? 'border-2 border-[#facc15]/60'
                              : 'border border-neutral-700'
                          }
                        />

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-white truncate max-w-full">
                              {effectiveName}
                            </span>

                            {acc.customName &&
                              acc.googleDisplayName &&
                              acc.customName !== acc.googleDisplayName && (
                                <span className="text-[11px] text-neutral-400 truncate">
                                  ({acc.googleDisplayName})
                                </span>
                              )}

                            {acc.customTag && (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${tagColorClass}`}
                              >
                                <Tag className="h-2.5 w-2.5" />
                                <span>{acc.customTag}</span>
                              </span>
                            )}
                          </div>

                          {/* Status & Role Badges */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isOwnerAccount ? (
                              <span className="px-2 py-0.5 rounded-md bg-[#facc15]/15 border border-[#facc15]/40 text-[#facc15] text-[10px] font-bold">
                                Propriétaire Admin
                              </span>
                            ) : acc.canEditProfile ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[10px] font-bold">
                                <Sparkles className="h-2.5 w-2.5" />
                                <span>Profil validé</span>
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-neutral-900 border border-neutral-700 text-neutral-400 text-[10px] font-semibold">
                                Non validé
                              </span>
                            )}

                            {acc.isOnline ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-bold text-[#10b981]">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#10b981] animate-pulse" />
                                <span>En ligne</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#07090e] border border-neutral-800 text-[10px] font-semibold text-neutral-400">
                                <WifiOff className="h-2.5 w-2.5" />
                                <span>Hors ligne</span>
                              </span>
                            )}

                            {acc.nameLocked && !isOwnerAccount && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-900 border border-neutral-700 text-[10px] font-semibold text-neutral-300">
                                <Lock className="h-2.5 w-2.5 text-[#facc15]" />
                                <span>Pseudo</span>
                              </span>
                            )}

                            {acc.avatarLocked && !isOwnerAccount && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-900 border border-neutral-700 text-[10px] font-semibold text-neutral-300">
                                <Lock className="h-2.5 w-2.5 text-sky-400" />
                                <span>PDP</span>
                              </span>
                            )}

                            {acc.status === 'blocked' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ef4444]/20 border border-[#ef4444]/40 text-[#ef4444] text-[10px] font-bold">
                                <Ban className="h-2.5 w-2.5" />
                                <span>Banni déf.</span>
                              </span>
                            )}

                            {acc.status === 'suspended' && suspendedNow && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/45 text-sky-200 text-[10px] font-bold font-mono tabular-nums">
                                <PauseCircle className="h-2.5 w-2.5" />
                                <span>
                                  {acc.suspendedUntil && acc.suspendedUntil > 0
                                    ? formatSuspensionRemaining(acc.suspendedUntil, nowTick)
                                    : 'Suspendu'}
                                </span>
                              </span>
                            )}

                            {suspensionExpired && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                                <span>Suspension expirée</span>
                              </span>
                            )}

                            {!isOwnerAccount && acc.chatVerified && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[#10b981] text-[10px] font-bold">
                                <MessageSquare className="h-2.5 w-2.5" />
                                <span>WhatsNews vérifié</span>
                              </span>
                            )}

                            {!isOwnerAccount && !acc.chatVerified && acc.chatVerificationStatus === 'pending' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                                <MessageSquare className="h-2.5 w-2.5" />
                                <span>Chat à valider</span>
                              </span>
                            )}

                            {!isOwnerAccount && linkedPersonal?.chessUsername ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                                <span>@{linkedPersonal.chessUsername}</span>
                              </span>
                            ) : !isOwnerAccount && linkedPersonal && !linkedPersonal.chessUsername ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold">
                                <Unlink className="h-2.5 w-2.5" />
                                <span>Chess.com délié</span>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {/* Telemetry Box */}
                      <div className="rounded-xl border border-neutral-800/80 bg-[#07090e] p-3 space-y-1.5 text-[11px] font-mono">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-neutral-200 truncate select-all">{acc.email}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator?.clipboard?.writeText(acc.uid).catch(() => {});
                              setCopiedGoogleKey(acc.uid);
                              window.setTimeout(() => setCopiedGoogleKey(null), 1400);
                            }}
                            className="inline-flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white shrink-0"
                            title="Copier UID complet"
                          >
                            {copiedGoogleKey === acc.uid ? (
                              <>
                                <Check className="h-3 w-3 text-[#10b981]" />
                                <span className="text-[#10b981]">UID copié</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>{acc.uid.slice(0, 8)}…</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-neutral-400">
                          <span className="text-sky-300 select-all">
                            IP : {acc.lastIp || 'Inconnue'}
                          </span>
                          <span className="inline-flex items-center gap-1 text-neutral-300">
                            <DeviceIcon className="h-3 w-3 text-[#facc15]" />
                            <span>
                              {acc.lastOs} · {acc.lastBrowser}
                            </span>
                          </span>
                          <span>{acc.connectionCount} conn.</span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-neutral-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            <span>
                              {formatRelativeTimeFr(acc.lastSeenAt, nowTick)} (
                              {formatParisTimestamp(acc.lastSeenAt)})
                            </span>
                          </span>
                        </div>

                        {acc.adminNote && (
                          <div className="pt-1 text-neutral-300 font-sans text-[11px] border-t border-neutral-800/70">
                            Note : {acc.adminNote}
                          </div>
                        )}
                      </div>

                      {/* Card Footer Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        {!isOwnerAccount ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickToggleValidate(acc)}
                              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors disabled:opacity-45 min-h-[38px] ${
                                acc.canEditProfile
                                  ? 'border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-[#10b981]'
                                  : 'border-neutral-700 bg-[#07090e] hover:border-sky-400/50 text-neutral-200 hover:text-sky-300'
                              }`}
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>{acc.canEditProfile ? 'Validé' : 'Valider profil'}</span>
                            </button>

                            {acc.chatVerificationStatus === 'pending' && !acc.chatVerified && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleQuickChatVerify(acc, true)}
                                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-[#10b981] hover:bg-emerald-400 text-black text-xs font-extrabold transition-colors disabled:opacity-45 min-h-[38px]"
                                  title="Approuver l'accès au chat WhatsNews"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Approuver Chat</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleQuickChatVerify(acc, false)}
                                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#ef4444] text-xs font-bold transition-colors disabled:opacity-45 min-h-[38px]"
                                  title="Refuser l'accès au chat WhatsNews"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-neutral-500 font-mono">
                            Accès complet administrateur
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => setManagingGoogleUid(acc.uid)}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-extrabold transition-colors ml-auto min-h-[38px]"
                        >
                          <Sliders className="h-3.5 w-3.5" />
                          <span>Gérer</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
        );
      })()}

      {/* ===================================================================== */}
      {/* WORKSPACE: LIVE VISITORS, ONLINE STATUS & BLOCKING                    */}
      {/* ===================================================================== */}
      {workspace === 'visitors' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-800/80">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 flex-wrap">
                  <Users className="h-4 w-4 text-[#facc15]" />
                  <span>Visiteurs &amp; Appareils Connectés</span>
                  {visitorsFirestoreLive && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-bold text-[#10b981]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#10b981] animate-pulse" />
                      <span>Firebase Temps Réel</span>
                    </span>
                  )}
                </h2>
                <p className="text-xs text-neutral-400 mt-1">
                  Suivez en direct tous les appareils et adresses IP sur toutes les URLs et bloquez un accès instantanément.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadVisitors(false)}
                disabled={visitorsLoading}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-xs font-bold text-white transition-colors disabled:opacity-50 self-start sm:self-center min-h-[38px]"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#facc15] ${visitorsLoading ? 'animate-spin' : ''}`} />
                <span>Actualiser</span>
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">En ligne maintenant</span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#10b981]">
                    {visitorsCounts.onlineCount}
                  </span>
                </div>
                <Wifi className="h-5 w-5 text-[#10b981]" />
              </div>

              <div className="rounded-xl border border-[#facc15]/30 bg-[#facc15]/[0.05] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">IPs habituées</span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#facc15]">
                    {habitualIpCount}
                  </span>
                </div>
                <Star className="h-5 w-5 text-[#facc15]" />
              </div>

              <div className="rounded-xl border border-neutral-800 bg-[#101622] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">IPs / Appareils</span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-white">
                    {allIpGroups.length}{' '}
                    <span className="text-xs font-normal text-neutral-400">({visitorsCounts.totalCount})</span>
                  </span>
                </div>
                <Globe className="h-5 w-5 text-sky-400" />
              </div>

              <div className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/[0.06] p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-neutral-400 block">Appareils bloqués</span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#ef4444]">
                    {visitorsCounts.blockedCount}
                  </span>
                </div>
                <Ban className="h-5 w-5 text-[#ef4444]" />
              </div>
            </div>

            {visitorsUnauthorized && visitors.length === 0 ? (
              <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="text-sky-100">
                  <strong>Jeton Admin ou Google Admin requis :</strong> connectez votre compte Google Admin ou revalidez votre code A2F pour afficher tous les visiteurs en direct.
                </div>
                <button
                  type="button"
                  onClick={() => onOpenSecurityModal('Jeton Admin — Connexions Visiteurs', () => loadVisitors(false))}
                  className="px-4 py-2 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black font-bold shrink-0"
                >
                  Valider A2F
                </button>
              </div>
            ) : visitorsError && visitors.length === 0 ? (
              <div className="rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/10 p-3.5 text-xs text-[#ef4444]">
                {visitorsError}
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="overflow-x-auto no-scrollbar -mx-1 px-1">
                    <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-neutral-800 bg-[#07090e] min-w-max">
                      {(
                        [
                          { id: 'all', label: `Toutes IPs (${allIpGroups.length})` },
                          { id: 'online', label: `En ligne (${visitorsCounts.onlineCount})` },
                          { id: 'habitual', label: `Habituées (${habitualIpCount})` },
                          { id: 'blocked', label: `Bloqués (${visitorsCounts.blockedCount})` },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setVisitorFilter(f.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors min-h-[34px] whitespace-nowrap ${
                            visitorFilter === f.id
                              ? 'bg-[#facc15] text-black'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="h-3.5 w-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={visitorSearch}
                      onChange={(e) => setVisitorSearch(e.target.value)}
                      placeholder="Rechercher IP, libellé, ID, OS, Google..."
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] pl-8 pr-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-[#facc15] focus:outline-none min-h-[38px]"
                    />
                  </div>
                </div>

                {filteredIpGroups.length === 0 ? (
                  <div className="py-10 text-center text-xs text-neutral-400 space-y-2 border border-dashed border-neutral-800 rounded-xl bg-[#07090e]">
                    <Users className="h-7 w-7 mx-auto text-neutral-600" />
                    <p>Aucune IP ou connexion enregistrée pour ce filtre.</p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {filteredIpGroups.map((group) => {
                      const isExpanded = expandedIpKeys[group.ipKey] ?? (group.devices.length === 1 || group.onlineCount > 0);
                      const isIpBusy = busyIpKey === group.ip;
                      const isEditingTag = editingIpTagKey === group.ipKey;
                      const allBlocked = group.devices.every((d) => d.blocked);

                      return (
                        <section
                          key={group.ipKey}
                          className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                            group.isHabitual
                              ? 'border-[#facc15]/45 bg-[#facc15]/[0.04]'
                              : allBlocked
                              ? 'border-[#ef4444]/40 bg-[#ef4444]/[0.05]'
                              : group.onlineCount > 0
                              ? 'border-emerald-500/35 bg-emerald-500/[0.04]'
                              : 'border-neutral-800 bg-[#101622]'
                          }`}
                        >
                          {/* Grouped IP Header */}
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="space-y-2 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                {group.onlineCount > 0 ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-bold text-[#10b981]">
                                    <span className="h-1.5 w-1.5 rounded-full bg-[#10b981] animate-pulse" />
                                    <span>{group.onlineCount} en ligne</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#07090e] border border-neutral-800 text-[11px] font-semibold text-neutral-400">
                                    <WifiOff className="h-3 w-3" />
                                    <span>Hors ligne</span>
                                  </span>
                                )}

                                <span className="font-mono text-sm font-bold text-sky-300 bg-[#07090e] px-2.5 py-1 rounded-lg border border-neutral-800 select-all">
                                  {group.ip}
                                </span>

                                {group.isHabitual && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#facc15]/15 border border-[#facc15]/45 text-[11px] font-extrabold text-[#facc15]">
                                    <Star className="h-3 w-3 fill-[#facc15]" />
                                    <span>IP Habituée</span>
                                  </span>
                                )}

                                {group.label && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-[11px] font-bold text-sky-200">
                                    <Tag className="h-3 w-3" />
                                    <span>{group.label}</span>
                                  </span>
                                )}

                                <span className="px-2 py-0.5 rounded-md bg-[#07090e] border border-neutral-800 text-[11px] font-mono text-neutral-300">
                                  {group.devices.length} appareil{group.devices.length > 1 ? 's' : ''} ·{' '}
                                  <strong className="text-white">{group.totalConnections}</strong> conn.
                                </span>

                                {group.containsSelf && (
                                  <span className="px-2 py-0.5 rounded-md bg-[#facc15]/15 border border-[#facc15]/35 text-[#facc15] text-[10px] font-bold">
                                    Votre IP
                                  </span>
                                )}

                                {group.blockedCount > 0 && (
                                  <span className="px-2 py-0.5 rounded-md bg-[#ef4444]/20 border border-[#ef4444]/40 text-[#ef4444] text-[10px] font-bold">
                                    {group.blockedCount} bloqué(s)
                                  </span>
                                )}
                              </div>

                              {/* Linked Google Accounts + Latest Seen */}
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-400">
                                <span className="inline-flex items-center gap-1 font-mono">
                                  <Clock className="h-3 w-3" />
                                  <span>Dernière activité : {formatJsonBinTimestamp(group.latestSeen)}</span>
                                </span>
                                {group.linkedAccounts.map((acc) => (
                                  <button
                                    key={acc.uid}
                                    type="button"
                                    onClick={() => setManagingGoogleUid(acc.uid)}
                                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 text-[11px] font-semibold text-white transition-colors"
                                  >
                                    <UserAvatar
                                      photoUrl={resolveEffectiveAccountAvatar(acc)}
                                      name={resolveEffectiveAccountName(acc)}
                                      size="xs"
                                      rounded="full"
                                      className="!h-4 !w-4"
                                    />
                                    <span>{resolveEffectiveAccountName(acc)}</span>
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Group Actions: Habitual Star + Custom Label + IP Block + Expand */}
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {group.ip !== 'Inconnue' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isIpBusy}
                                    onClick={() =>
                                      handleToggleHabitualIp(group.ip, group.isHabitual, group.label)
                                    }
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors disabled:opacity-45 min-h-[36px] ${
                                      group.isHabitual
                                        ? 'border-[#facc15]/50 bg-[#facc15]/20 text-[#facc15] hover:bg-[#facc15]/30'
                                        : 'border-neutral-700 bg-[#07090e] text-neutral-300 hover:border-[#facc15]/40 hover:text-[#facc15]'
                                    }`}
                                    title="Classer cette IP comme habituée (affichée en priorité en haut)"
                                  >
                                    <Star
                                      className={`h-3.5 w-3.5 ${group.isHabitual ? 'fill-[#facc15]' : ''}`}
                                    />
                                    <span>{group.isHabitual ? 'Habituée' : 'Classer habituée'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIpTagLabelDraft((prev) => ({
                                        ...prev,
                                        [group.ip]: group.label || '',
                                      }));
                                      setEditingIpTagKey(isEditingTag ? null : group.ipKey);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-neutral-700 bg-[#07090e] hover:border-sky-400/50 text-xs font-semibold text-neutral-300 hover:text-sky-300 min-h-[36px]"
                                    title="Nommer cette adresse IP (ex: Domicile, 4G, Bureau)"
                                  >
                                    <Tag className="h-3.5 w-3.5" />
                                    <span>{group.label ? 'Renommer' : 'Nommer'}</span>
                                  </button>

                                  {!group.containsSelf && (
                                    <button
                                      type="button"
                                      disabled={isIpBusy}
                                      onClick={() => handleToggleBlockWholeIp(group, !allBlocked)}
                                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors disabled:opacity-45 min-h-[36px] ${
                                        allBlocked
                                          ? 'border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-[#10b981]'
                                          : 'border-[#ef4444]/40 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#ef4444]'
                                      }`}
                                    >
                                      {allBlocked ? (
                                        <>
                                          <CheckCircle2 className="h-3.5 w-3.5" />
                                          <span>Débloquer IP</span>
                                        </>
                                      ) : (
                                        <>
                                          <Ban className="h-3.5 w-3.5" />
                                          <span>Bloquer IP</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedIpKeys((prev) => ({
                                    ...prev,
                                    [group.ipKey]: !isExpanded,
                                  }))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-neutral-700 bg-[#07090e] hover:bg-neutral-800 text-xs font-semibold text-neutral-200 min-h-[36px]"
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp className="h-3.5 w-3.5" />
                                    <span>Appareils ({group.devices.length})</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3.5 w-3.5" />
                                    <span>Appareils ({group.devices.length})</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Optional Inline IP Label Editor */}
                          {isEditingTag && (
                            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-500/35 bg-[#07090e] p-2.5">
                              <input
                                type="text"
                                maxLength={48}
                                value={ipTagLabelDraft[group.ip] ?? ''}
                                onChange={(e) =>
                                  setIpTagLabelDraft((prev) => ({
                                    ...prev,
                                    [group.ip]: e.target.value,
                                  }))
                                }
                                placeholder="Ex : Domicile Paris, iPhone 4G, Bureau..."
                                className="flex-1 min-w-[180px] rounded-lg border border-neutral-800 bg-[#0b0e14] px-3 py-1.5 text-xs text-white focus:border-[#facc15] focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={isIpBusy}
                                onClick={() => handleSaveIpLabel(group.ip, group.isHabitual)}
                                className="px-3 py-1.5 rounded-lg bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-extrabold disabled:opacity-50"
                              >
                                Enregistrer
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingIpTagKey(null)}
                                className="px-2.5 py-1.5 rounded-lg border border-neutral-700 text-xs text-neutral-300 hover:text-white"
                              >
                                Annuler
                              </button>
                            </div>
                          )}

                          {/* Nested Devices under the same IP */}
                          {isExpanded && (
                            <div className="space-y-2 pt-2 border-t border-neutral-800/80">
                              {group.devices.map((v) => {
                                const isSelf = v.visitorId === currentAdminVisitorId;
                                const isBusy = visitorActionBusyId === v.visitorId;
                                const linkedAccount =
                                  (v.googleUid ? googleAccountsByUid.get(v.googleUid) : undefined) ||
                                  (v.googleEmail
                                    ? googleAccountsByEmail.get(v.googleEmail.toLowerCase())
                                    : undefined);
                                const DeviceIcon =
                                  v.deviceType === 'mobile'
                                    ? Smartphone
                                    : v.deviceType === 'tablet'
                                    ? Tablet
                                    : Monitor;

                                return (
                                  <div
                                    key={v.visitorId}
                                    className={`rounded-xl border p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                                      v.blocked
                                        ? 'border-[#ef4444]/40 bg-[#ef4444]/[0.06]'
                                        : v.isOnline
                                        ? 'border-emerald-500/30 bg-[#07090e]'
                                        : 'border-neutral-800/80 bg-[#07090e]/80'
                                    }`}
                                  >
                                    <div className="space-y-1.5 min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        {v.isOnline ? (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-bold text-[#10b981]">
                                            <span className="h-1.5 w-1.5 rounded-full bg-[#10b981] animate-pulse" />
                                            <span>En ligne</span>
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-900 border border-neutral-800 text-[10px] font-semibold text-neutral-400">
                                            <WifiOff className="h-3 w-3" />
                                            <span>Hors ligne</span>
                                          </span>
                                        )}

                                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                                          <DeviceIcon className="h-3.5 w-3.5 text-[#facc15]" />
                                          <span>
                                            {v.os} · {v.browser}
                                          </span>
                                        </span>

                                        {(linkedAccount || v.googleEmail || v.googleDisplayName) && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (linkedAccount) setManagingGoogleUid(linkedAccount.uid);
                                            }}
                                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 text-[11px] font-semibold text-white transition-colors"
                                          >
                                            <UserAvatar
                                              photoUrl={
                                                linkedAccount
                                                  ? resolveEffectiveAccountAvatar(linkedAccount)
                                                  : v.googlePhotoUrl
                                              }
                                              name={
                                                linkedAccount
                                                  ? resolveEffectiveAccountName(linkedAccount)
                                                  : v.googleDisplayName || v.googleEmail
                                              }
                                              size="xs"
                                              rounded="full"
                                              className="!h-4 !w-4"
                                            />
                                            <span>
                                              {linkedAccount
                                                ? resolveEffectiveAccountName(linkedAccount)
                                                : v.googleDisplayName || v.googleEmail}
                                            </span>
                                          </button>
                                        )}

                                        {isSelf && (
                                          <span className="px-2 py-0.5 rounded-md bg-[#facc15]/15 border border-[#facc15]/35 text-[#facc15] text-[10px] font-bold">
                                            Votre appareil
                                          </span>
                                        )}

                                        {v.isAdminActive && (
                                          <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[10px] font-bold">
                                            Admin
                                          </span>
                                        )}

                                        {v.blocked && (
                                          <span className="px-2 py-0.5 rounded-md bg-[#ef4444]/20 border border-[#ef4444]/40 text-[#ef4444] text-[10px] font-bold">
                                            Bloqué {v.blockedByIp ? '(ID + IP)' : ''}
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-400 font-mono">
                                        <span className="inline-flex items-center gap-1.5 text-neutral-300">
                                          <span>ID :</span>
                                          <code className="select-all text-[#facc15] bg-[#0b0e14] px-1.5 py-0.5 rounded border border-neutral-800 break-all">
                                            {v.visitorId}
                                          </code>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              navigator?.clipboard?.writeText(v.visitorId).catch(() => {});
                                              setCopiedVisitorId(v.visitorId);
                                              window.setTimeout(() => setCopiedVisitorId(null), 1500);
                                            }}
                                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-neutral-800 bg-[#0b0e14] hover:bg-neutral-800 text-[10px] text-neutral-300 hover:text-white"
                                            title="Copier l'ID complet"
                                          >
                                            {copiedVisitorId === v.visitorId ? (
                                              <Check className="h-3 w-3 text-[#10b981]" />
                                            ) : (
                                              <Copy className="h-3 w-3" />
                                            )}
                                          </button>
                                        </span>
                                        {v.screen && <span>Écran: {v.screen}</span>}
                                        <span>Onglet: {v.currentTab || 'dashboard'}</span>
                                        <span>Connexions: {v.connectionCount}</span>
                                        <span className="inline-flex items-center gap-1">
                                          <Clock className="h-3 w-3" />
                                          Vu : {formatJsonBinTimestamp(v.lastSeen)}
                                        </span>
                                      </div>

                                      {Array.isArray(v.ipHistory) && v.ipHistory.length > 1 && (
                                        <div className="text-[11px] text-neutral-400 font-mono break-all">
                                          Historique IP : {v.ipHistory.join(' · ')}
                                        </div>
                                      )}

                                      {v.blocked && v.blockReason && (
                                        <div className="text-[11px] text-[#ef4444]">
                                          Motif : {v.blockReason}
                                        </div>
                                      )}
                                    </div>

                                    <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
                                      {!v.blocked ? (
                                        !isSelf && (
                                          <div className="flex flex-wrap items-center gap-2">
                                            <input
                                              type="text"
                                              value={blockReasonDraft[v.visitorId] || ''}
                                              onChange={(e) =>
                                                setBlockReasonDraft((prev) => ({
                                                  ...prev,
                                                  [v.visitorId]: e.target.value,
                                                }))
                                              }
                                              placeholder="Motif (optionnel)"
                                              className="flex-1 sm:w-32 rounded-lg border border-neutral-800 bg-[#0b0e14] px-2.5 py-1.5 text-[11px] text-white placeholder-neutral-600 focus:border-[#facc15] focus:outline-none"
                                            />
                                            <label className="inline-flex items-center gap-1 text-[11px] text-neutral-300 cursor-pointer select-none px-1.5">
                                              <input
                                                type="checkbox"
                                                checked={Boolean(blockIpDraft[v.visitorId])}
                                                onChange={(e) =>
                                                  setBlockIpDraft((prev) => ({
                                                    ...prev,
                                                    [v.visitorId]: e.target.checked,
                                                  }))
                                                }
                                                className="h-3.5 w-3.5 accent-[#ef4444]"
                                              />
                                              <span>+ IP</span>
                                            </label>
                                            <button
                                              type="button"
                                              onClick={() => handleBlockVisitor(v)}
                                              disabled={isBusy}
                                              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#ef4444] text-xs font-bold disabled:opacity-45 min-h-[34px]"
                                            >
                                              <Ban className="h-3.5 w-3.5" />
                                              <span>{isBusy ? '...' : 'Bloquer'}</span>
                                            </button>
                                          </div>
                                        )
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handleUnblockVisitor(v)}
                                          disabled={isBusy}
                                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-[#10b981] text-xs font-bold disabled:opacity-45 min-h-[34px]"
                                        >
                                          <CheckCircle2 className="h-3.5 w-3.5" />
                                          <span>{isBusy ? '...' : 'Débloquer'}</span>
                                        </button>
                                      )}

                                      {!isSelf && (
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteVisitor(v)}
                                          disabled={isBusy}
                                          title="Supprimer cet historique visiteur"
                                          className="h-8 w-8 rounded-lg border border-neutral-800 bg-[#0b0e14] hover:border-[#ef4444]/40 text-neutral-400 hover:text-[#ef4444] flex items-center justify-center disabled:opacity-45 self-end sm:self-auto"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE: OFFICIAL ADMIN BROADCAST LETTERS                           */}
      {/* ===================================================================== */}
      {workspace === 'messages' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handlePublishBroadcast}
            className="lg:col-span-5 rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800/80">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#facc15]" />
                <h2 className="text-sm font-bold text-white">Envoyer une Lettre Officielle</h2>
              </div>
              <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-400">
                Filtre : Messages
              </span>
            </div>

            <p className="text-[11px] text-neutral-400 leading-relaxed">
              Ce message apparaît dans l&apos;onglet <strong>Notifications → Messages</strong> de chaque utilisateur.
            </p>

            <div>
              <label className="block font-semibold text-neutral-300 mb-1">Titre de la lettre</label>
              <input
                type="text"
                required
                maxLength={120}
                value={msgTitle}
                onChange={(e) => setMsgTitle(e.target.value)}
                placeholder="Ex : Nouvelle saison Road to 2000"
                className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3.5 py-2.5 text-white focus:border-[#facc15] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-neutral-300 mb-1">Priorité</label>
                <select
                  value={msgPriority}
                  onChange={(e) => setMsgPriority(e.target.value as 'info' | 'important')}
                  className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2.5 text-white focus:border-[#facc15] focus:outline-none"
                >
                  <option value="info">Information</option>
                  <option value="important">Important</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-neutral-300 mb-1">Expéditeur</label>
                <input
                  type="text"
                  maxLength={60}
                  value={msgSenderLabel}
                  onChange={(e) => setMsgSenderLabel(e.target.value)}
                  className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2.5 text-white focus:border-[#facc15] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-neutral-300 mb-1">Contenu complet de la lettre</label>
              <textarea
                required
                rows={5}
                maxLength={4000}
                value={msgContent}
                onChange={(e) => setMsgContent(e.target.value)}
                placeholder="Rédigez le texte complet..."
                className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3.5 py-2.5 text-white focus:border-[#facc15] focus:outline-none resize-y leading-relaxed"
              />
            </div>

            <button
              type="submit"
              disabled={isSendingMsg || !msgTitle.trim() || !msgContent.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black font-extrabold transition-colors disabled:opacity-45 min-h-[42px]"
            >
              <Send className="h-4 w-4" />
              <span>{isSendingMsg ? 'Envoi en cours...' : 'Publier la lettre aux utilisateurs'}</span>
            </button>
          </form>

          <section className="lg:col-span-7 rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800/80">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Mail className="h-4 w-4 text-sky-400" />
                <span>Lettres publiées ({broadcastMessages.length})</span>
              </h3>
              <span className="text-[11px] font-mono text-neutral-400">Synchronisé Firestore</span>
            </div>

            {broadcastMessages.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-400 space-y-2">
                <Mail className="h-7 w-7 mx-auto text-neutral-600" />
                <p>Aucune lettre officielle envoyée pour le moment.</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1 scrollbar-thin">
                {broadcastMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className="rounded-xl border border-neutral-800 bg-[#101622] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-white">{msg.title}</span>
                          {msg.priority === 'important' && (
                            <span className="px-1.5 py-0.5 rounded bg-[#ef4444]/20 border border-[#ef4444]/40 text-[#ef4444] text-[10px] font-bold uppercase">
                              Important
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-neutral-400 mt-0.5">
                          {msg.senderLabel || 'Administration'} ·{' '}
                          {new Date(msg.createdAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteBroadcast(msg.id)}
                        disabled={deletingMsgId === msg.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#ef4444]/35 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#ef4444] text-[11px] font-bold shrink-0 disabled:opacity-45"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{deletingMsgId === msg.id ? '...' : 'Supprimer'}</span>
                      </button>
                    </div>
                    <p className="text-xs text-neutral-300 whitespace-pre-line leading-relaxed">
                      {msg.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE: LIVE ERROR CONSOLE                                         */}
      {/* ===================================================================== */}
      {workspace === 'errors' && <ErrorConsolePanel onShowMessage={onShowMessage} />}

      {/* ===================================================================== */}
      {/* WORKSPACE: GLOBAL ACCOUNTS REGISTRY + PLAYER JSONBIN GENERATOR        */}
      {/* ===================================================================== */}
      {workspace === 'jsonbin' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-800/80">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Database className="h-4 w-4 text-[#facc15]" />
                  <span>Registre Global des Comptes (JSONBin Archive)</span>
                </h2>
                <p className="text-xs text-neutral-400 mt-1">
                  Archive secondaire conservée sans aucune suppression. Firebase Firestore assure la synchronisation principale en direct.
                </p>
              </div>
              <span
                className={`text-xs font-bold ${
                  JSONBIN_TEMPORARILY_DISABLED
                    ? 'text-sky-300'
                    : registryConfig.configured && registryConfig.lastStatus !== 'error'
                    ? 'text-[#10b981]'
                    : 'text-[#ef4444]'
                }`}
              >
                {JSONBIN_TEMPORARILY_DISABLED
                  ? 'Archivé (Firebase Actif)'
                  : registryConfig.configured
                  ? `Actif · ${accounts.length} comptes`
                  : 'En attente de configuration'}
              </span>
            </div>

            {JSONBIN_TEMPORARILY_DISABLED && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
                <strong>Relais Firebase activé :</strong> Firebase Firestore est désormais la base principale active. Vos données JSONBin restent conservées intactes.
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <form onSubmit={handleSaveRegistryConfig} className="lg:col-span-5 space-y-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-neutral-300 mb-1">Bin ID du Registre</label>
                  <input
                    type="text"
                    value={regBinIdInput}
                    onChange={(e) => setRegBinIdInput(e.target.value)}
                    placeholder="Ex : 6af9f1d7ffd5d16053c38f30"
                    className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3.5 py-2.5 text-white font-mono focus:border-[#facc15] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-neutral-300 mb-1">Clé API / Master Key JSONBin</label>
                  <div className="relative">
                    <input
                      type={showRegApiKey ? 'text' : 'password'}
                      value={regApiKeyInput}
                      onChange={(e) => setRegApiKeyInput(e.target.value)}
                      placeholder="$2a$10$..."
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] pl-3.5 pr-10 py-2.5 text-white font-mono focus:border-[#facc15] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegApiKey((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-white"
                    >
                      {showRegApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={isTestingRegistry}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black font-bold transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{isTestingRegistry ? 'Test...' : 'Tester & Enregistrer'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleManualPushRegistry}
                    disabled={JSONBIN_TEMPORARILY_DISABLED || isSyncingRegistry || !registryConfig.configured}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-neutral-800 bg-[#101622] text-white font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 text-[#facc15] ${isSyncingRegistry ? 'animate-spin' : ''}`} />
                    <span>{JSONBIN_TEMPORARILY_DISABLED ? 'Pause' : 'Push'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleManualPullRegistry}
                    disabled={JSONBIN_TEMPORARILY_DISABLED || isSyncingRegistry || !registryConfig.configured}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-neutral-800 bg-[#101622] text-sky-400 font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{JSONBIN_TEMPORARILY_DISABLED ? 'Pause' : 'Pull'}</span>
                  </button>
                </div>
              </form>

              <div className="lg:col-span-7 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-neutral-200">
                    <FileJson className="h-4 w-4 text-[#facc15]" />
                    <span>Payload JSON actuel du Registre</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadRegistryJson}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-800 bg-[#101622] text-neutral-200 text-xs font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>.json</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyRegistryJson}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-bold"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{copiedRegistryJson ? 'Copié' : 'Copier JSON'}</span>
                    </button>
                  </div>
                </div>
                <pre className="max-h-56 overflow-auto rounded-xl border border-neutral-800 bg-[#07090e] p-3.5 text-[11px] font-mono text-emerald-300 leading-relaxed scrollbar-thin select-all">
                  {registryJsonString}
                </pre>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-5">
            <div className="pb-4 border-b border-neutral-800/80">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[#facc15]" />
                <span>Générateur de Bin Initial (Par Joueur)</span>
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-neutral-300 mb-1">Pseudo Chess.com</label>
                  <input
                    type="text"
                    value={tplUser}
                    onChange={(e) => setTplUser(e.target.value)}
                    className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-white font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-neutral-300 mb-1">Elo départ</label>
                    <input
                      type="number"
                      value={tplStartElo}
                      onChange={(e) => setTplStartElo(Number(e.target.value))}
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-neutral-300 mb-1">Elo cible</label>
                    <input
                      type="number"
                      value={tplTargetElo}
                      onChange={(e) => setTplTargetElo(Number(e.target.value))}
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-white font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-neutral-300 mb-1">Date départ</label>
                    <input
                      type="date"
                      value={tplStartDate}
                      onChange={(e) => setTplStartDate(e.target.value)}
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-neutral-300 mb-1">Date échéance</label>
                    <input
                      type="date"
                      value={tplTargetDate}
                      onChange={(e) => setTplTargetDate(e.target.value)}
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-white font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-neutral-300 mb-1">Cadence</label>
                    <select
                      value={tplMode}
                      onChange={(e) => setTplMode(e.target.value as any)}
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-white"
                    >
                      <option value="auto">Auto</option>
                      <option value="blitz">Blitz</option>
                      <option value="rapid">Rapide</option>
                      <option value="bullet">Bullet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-neutral-300 mb-1">Modèle</label>
                    <select
                      value={tplTrajectory}
                      onChange={(e) => setTplTrajectory(e.target.value as any)}
                      className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-white"
                    >
                      <option value="linear">Linéaire</option>
                      <option value="milestones">Jalons mensuels</option>
                      <option value="custom">Personnalisé</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-neutral-200">JSON initial prêt à copier</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-800 bg-[#101622] text-neutral-200 text-xs font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>.json</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyTemplate}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-bold"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{copiedTpl ? 'Copié' : 'Copier JSON'}</span>
                    </button>
                  </div>
                </div>
                <pre className="max-h-72 overflow-auto rounded-xl border border-neutral-800 bg-[#07090e] p-3.5 text-[11px] font-mono text-emerald-300 leading-relaxed scrollbar-thin select-all">
                  {generatedJsonString}
                </pre>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE: PRINCIPAL 2FA & TRUSTED IPS                                */}
      {/* ===================================================================== */}
      {workspace === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Global Simultaneous A2F Disconnect */}
          <section className="lg:col-span-2 rounded-2xl border border-[#ef4444]/35 bg-[#0b0e14] p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-800/80">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#ef4444]" />
                  <span>Arrêt d&apos;urgence A2F global &amp; Durée de session (5h max)</span>
                </h2>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Déconnecte immédiatement <strong>toutes</strong> les sessions A2F actives sur tous les appareils (y compris la vôtre) et impose un délai de <strong>5 secondes</strong> avant toute reconnexion.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg border border-neutral-800 bg-[#07090e] text-[11px] font-mono text-neutral-300 shrink-0 self-start sm:self-center">
                Session max : 5 heures
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-neutral-400">
                {a2fCooldownSeconds > 0 ? (
                  <span className="text-[#ef4444] font-bold">
                    Blocage global A2F actif : reprise possible dans {a2fCooldownSeconds}s.
                  </span>
                ) : (
                  <span>
                    Aucune coupure en cours. Utilisez ce bouton si un appareil A2F reste ouvert sans surveillance.
                  </span>
                )}
              </div>

              {!confirmGlobalRevoke ? (
                <button
                  type="button"
                  onClick={() => setConfirmGlobalRevoke(true)}
                  disabled={a2fCooldownSeconds > 0 || !onGlobalDisconnectAllA2f}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#ef4444]/45 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#ef4444] text-xs font-bold transition-colors disabled:opacity-50 min-h-[40px]"
                >
                  <PowerOff className="h-4 w-4" />
                  <span>
                    {a2fCooldownSeconds > 0
                      ? `Reprise dans ${a2fCooldownSeconds}s`
                      : 'Déconnecter tous les A2F (5s)'}
                  </span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#ef4444]">
                    Confirmer la déconnexion ?
                  </span>
                  <button
                    type="button"
                    onClick={handleTriggerGlobalA2fDisconnect}
                    disabled={isGlobalRevoking}
                    className="px-3.5 py-2 rounded-xl bg-[#ef4444] hover:bg-red-600 text-white text-xs font-bold"
                  >
                    {isGlobalRevoking ? 'Déconnexion...' : 'Oui, tout déconnecter'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmGlobalRevoke(false)}
                    disabled={isGlobalRevoking}
                    className="px-3 py-2 rounded-xl border border-neutral-700 text-neutral-300 text-xs font-semibold"
                  >
                    Annuler
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Principal 2FA Card */}
          <section className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800/80">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <QrCode className="h-4 w-4 text-[#facc15]" />
                <span>A2F Principale Unique</span>
              </h2>
              <span className="text-xs font-bold text-[#10b981]">
                {isTotpEnrolled() ? 'Active · RFC 6238' : 'À configurer'}
              </span>
            </div>

            <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
              Une seule clé TOTP Authenticator sécurise le Panel Admin et le déverrouillage d&apos;urgence.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={async () => {
                  const next = !showInline2FaQr;
                  setShowInline2FaQr(next);
                  if (next) {
                    const current = getTotpSecret();
                    setInline2FaSecret(current);
                    const url = await generateQrCodeDataUrl(getTotpUri('Romeo', 'RoadTo2000Elo', current));
                    setInline2FaQrUrl(url);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#101622] hover:bg-neutral-800 border border-neutral-700 text-white text-xs font-bold transition-colors"
              >
                <QrCode className="h-3.5 w-3.5 text-[#facc15]" />
                <span>{showInline2FaQr ? 'Masquer QR & Clé A2F' : 'Afficher QR / Clé secrète A2F'}</span>
              </button>

              <button
                type="button"
                onClick={onLockAdmin}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-neutral-800 bg-[#07090e] hover:bg-neutral-900 text-neutral-300 text-xs font-semibold transition-colors"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Verrouiller Session</span>
              </button>
            </div>

            {showInline2FaQr && (
              <div className="p-4 rounded-xl border border-neutral-800 bg-[#07090e] space-y-3 text-xs">
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  {inline2FaQrUrl && (
                    <div className="p-2 bg-white rounded-xl border-2 border-[#facc15] shrink-0">
                      <img src={inline2FaQrUrl} alt="QR Code A2F" className="h-36 w-36" />
                    </div>
                  )}
                  <div className="space-y-2 flex-1 min-w-0 text-center sm:text-left">
                    <div className="font-bold text-white">Compte : RoadTo2000Elo (Romeo)</div>
                    <p className="text-[11px] text-neutral-400">
                      Scannez ce QR Code dans votre application Authenticator pour associer un appareil.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 justify-center sm:justify-start">
                      <code className="px-2.5 py-1 rounded-lg bg-[#0b0e14] border border-neutral-800 font-mono text-[#facc15] tracking-wider select-all break-all">
                        {inline2FaSecret}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(inline2FaSecret);
                          setCopiedInlineSecret(true);
                          setTimeout(() => setCopiedInlineSecret(false), 2000);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-neutral-800 bg-[#101622] text-neutral-200 hover:text-white inline-flex items-center gap-1"
                      >
                        {copiedInlineSecret ? <Check className="h-3 w-3 text-[#10b981]" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedInlineSecret ? 'Copié' : 'Copier'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-neutral-800/80 flex flex-wrap items-center gap-2">
                  {inline2FaSecret !== DEFAULT_TOTP_SECRET && (
                    <button
                      type="button"
                      onClick={async () => {
                        const def = resetTotpToDefaultSecret();
                        setTotpEnrolled(true);
                        await syncTotpSecretToServer(def, true);
                        setInline2FaSecret(def);
                        const url = await generateQrCodeDataUrl(getTotpUri('Romeo', 'RoadTo2000Elo', def));
                        setInline2FaQrUrl(url);
                        onShowMessage('Clé A2F restaurée sur la clé par défaut.', 'success', 'A2F Synchronisée');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-300 font-semibold hover:bg-sky-500/20"
                    >
                      Restaurer clé par défaut
                    </button>
                  )}

                  {!confirmRegenerateSecret ? (
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerateSecret(true)}
                      className="px-3 py-1.5 rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/10 text-[#ef4444] font-semibold hover:bg-[#ef4444]/20"
                    >
                      Générer une nouvelle clé A2F
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[#ef4444] font-semibold">Confirmer ?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const fresh = generateNewTotpSecret();
                          setTotpEnrolled(true);
                          await syncTotpSecretToServer(fresh, true);
                          setInline2FaSecret(fresh);
                          const url = await generateQrCodeDataUrl(getTotpUri('Romeo', 'RoadTo2000Elo', fresh));
                          setInline2FaQrUrl(url);
                          setConfirmRegenerateSecret(false);
                          onShowMessage('Nouvelle clé A2F générée. Scannez le nouveau QR code.', 'warning', 'Nouvelle Clé A2F');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#ef4444] text-white font-bold"
                      >
                        Oui, régénérer
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRegenerateSecret(false)}
                        className="px-2.5 py-1 rounded-lg border border-neutral-700 text-neutral-300"
                      >
                        Annuler
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Trusted IPs Management */}
          <section className="rounded-2xl border border-neutral-800/90 bg-[#0b0e14] p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800/80">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Globe className="h-4 w-4 text-[#facc15]" />
                <span>Adresses IP de confiance</span>
              </h2>
              <span className="text-xs font-mono tabular-nums text-neutral-400">
                {trustedIps.length} enregistrée(s)
              </span>
            </div>

            <form onSubmit={handleAddIp} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newIpInput}
                onChange={(e) => setNewIpInput(e.target.value)}
                placeholder="Ex : 82.64.12.34"
                className="flex-1 rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2.5 text-xs text-white font-mono focus:border-[#facc15] focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleDetectCurrentIp}
                  disabled={isDetectingIp}
                  className="flex-1 sm:flex-none px-3 py-2.5 rounded-xl border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-xs font-semibold text-neutral-200 shrink-0"
                >
                  {isDetectingIp ? '...' : 'Détecter'}
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-bold shrink-0 inline-flex items-center justify-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Ajouter</span>
                </button>
              </div>
            </form>

            <div className="divide-y divide-neutral-800/70 rounded-xl border border-neutral-800/80 bg-[#07090e] max-h-48 overflow-y-auto scrollbar-thin">
              {trustedIps.length === 0 ? (
                <p className="p-4 text-xs text-neutral-500 font-mono text-center">
                  Aucune IP de confiance configurée.
                </p>
              ) : (
                trustedIps.map((ip) => (
                  <div
                    key={ip}
                    className="flex items-center justify-between px-3.5 py-2.5 text-xs font-mono"
                  >
                    <span className="text-neutral-200">{ip}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveIp(ip)}
                      className="text-neutral-500 hover:text-[#ef4444] transition-colors"
                      title="Supprimer cette IP"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* LARGE GOOGLE ACCOUNT MANAGEMENT MODAL */}
      <GoogleAccountManageModal
        isOpen={Boolean(managingGoogleAccount)}
        account={managingGoogleAccount}
        isOwnerAccount={Boolean(
          managingGoogleAccount &&
            (managingGoogleAccount.role === 'owner' ||
              managingGoogleAccount.uid === currentGoogleUid)
        )}
        visitors={visitors}
        onClose={() => setManagingGoogleUid(null)}
        onSaveMeta={async (uid, patch) => {
          if (!onUpdateGoogleAccountMeta) {
            return { success: false, error: 'Gestionnaire indisponible.' };
          }
          return onUpdateGoogleAccountMeta(uid, patch);
        }}
        onDeleteAccount={onDeleteGoogleAccount}
        onNavigateToVisitors={(q) => {
          if (q) setVisitorSearch(q);
          setWorkspace('visitors');
        }}
        onOpenMessages={onOpenMessagesWithUser}
        onShowMessage={onShowMessage}
      />
    </div>
  );
};
