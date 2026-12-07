/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Milestone,
  Monitor,
  PauseCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Tablet,
  Tag,
  Target,
  Trash2,
  Unlink,
  Unlock,
  UserCheck,
  UserX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ChessPlatform,
  GameMode,
  GoogleAccountRecord,
  GoogleAccountTagColor,
  PersonalEloAccount,
  SyncRecord,
  TrajectoryModel,
} from '../types/chess';
import { GoogleAccountAdminPatch } from '../utils/googleAccounts';
import {
  CHESS_AVATAR_PRESETS,
  formatParisTimestamp,
  formatRelativeTimeFr,
  formatSuspensionRemaining,
  isGoogleAccountSuspendedNow,
  isGoogleAccountSuspensionExpired,
  resolveEffectiveAccountAvatar,
  resolveEffectiveAccountName,
  UserAvatar,
  validateAvatarInput,
} from '../utils/avatarPresets';
import {
  blockIpAddressDirect,
  unblockIpAddressDirect,
  VisitorRecord,
} from '../utils/visitors';
import {
  adminSwitchPersonalChessAccount,
  checkChessUsernameAvailability,
  createPersonalAccountWithInitialSync,
  resetPersonalAccountFirestore,
  sanitizeChessUsername,
  savePersonalSyncHistoryExact,
  subscribePersonalAccountFirestore,
  subscribePersonalDailyRecordsFirestore,
  syncPersonalAccountFromChessCom,
  unlinkChessUsernameFromAccount,
  updatePersonalAccountSettings,
} from '../utils/personalAccounts';
import { DEFAULT_MILESTONE_STEP, sanitizeMilestoneStep } from '../utils/eloEngine';
import { fetchChessComData } from '../utils/chessApi';
import { SyncLog } from './SyncLog';

type ManageModalTab = 'profil' | 'synclog' | 'activity' | 'sanctions' | 'notes';

interface GoogleAccountManageModalProps {
  isOpen: boolean;
  account: GoogleAccountRecord | null;
  isOwnerAccount: boolean;
  visitors?: VisitorRecord[];
  onClose: () => void;
  onSaveMeta: (
    uid: string,
    patch: GoogleAccountAdminPatch
  ) => Promise<{ success: boolean; error?: string }>;
  onDeleteAccount?: (uid: string) => Promise<{ success: boolean; error?: string }>;
  onNavigateToVisitors?: (searchQuery?: string) => void;
  onOpenMessages?: (uid: string) => void;
  onShowMessage: (msg: string, type?: 'info' | 'success' | 'warning', title?: string) => void;
}

function toDatetimeLocalValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const TAG_COLOR_OPTIONS: { id: GoogleAccountTagColor; label: string; dot: string; badge: string }[] = [
  {
    id: 'neutral',
    label: 'Neutre',
    dot: 'bg-slate-400',
    badge: 'bg-slate-800/80 border-slate-700 text-slate-200',
  },
  {
    id: 'gold',
    label: 'Or',
    dot: 'bg-[#facc15]',
    badge: 'bg-[#facc15]/15 border-[#facc15]/40 text-[#facc15]',
  },
  {
    id: 'emerald',
    label: 'Émeraude',
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
  },
  {
    id: 'sky',
    label: 'Azur',
    dot: 'bg-sky-400',
    badge: 'bg-sky-500/15 border-sky-500/40 text-sky-300',
  },
  {
    id: 'purple',
    label: 'Violet',
    dot: 'bg-violet-400',
    badge: 'bg-violet-500/15 border-violet-500/40 text-violet-300',
  },
  {
    id: 'rose',
    label: 'Rouge',
    dot: 'bg-rose-400',
    badge: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
  },
];

export const GoogleAccountManageModal: React.FC<GoogleAccountManageModalProps> = ({
  isOpen,
  account,
  isOwnerAccount,
  visitors = [],
  onClose,
  onSaveMeta,
  onDeleteAccount,
  onNavigateToVisitors,
  onOpenMessages,
  onShowMessage,
}) => {
  const [activeTab, setActiveTab] = useState<ManageModalTab>('profil');
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Tab 1: Personalization drafts
  const [draftCustomName, setDraftCustomName] = useState('');
  const [draftCustomPhotoUrl, setDraftCustomPhotoUrl] = useState('');
  const [draftCustomTag, setDraftCustomTag] = useState('');
  const [draftTagColor, setDraftTagColor] = useState<GoogleAccountTagColor>('neutral');

  // Tab 3: Sanctions drafts
  const [draftStatusReason, setDraftStatusReason] = useState('');
  const [suspendUntilInput, setSuspendUntilInput] = useState<string>(() =>
    toDatetimeLocalValue(Date.now() + 60 * 60 * 1000)
  );
  const [confirmPermanentBan, setConfirmPermanentBan] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Tab 4: Admin note draft
  const [draftAdminNote, setDraftAdminNote] = useState('');

  // Tab 5: Personal Road-to-2000 Account & Journal Sync (Admin Full Edit)
  const [personalAcc, setPersonalAcc] = useState<PersonalEloAccount | null>(null);
  const [personalAccLoaded, setPersonalAccLoaded] = useState(false);
  const [personalHistory, setPersonalHistory] = useState<SyncRecord[]>([]);
  const [draftPlatform, setDraftPlatform] = useState<ChessPlatform>('chesscom');
  const [draftGoalMode, setDraftGoalMode] = useState<'auto' | GameMode>('rapid');
  const [draftStartElo, setDraftStartElo] = useState<number>(800);
  const [draftTargetElo, setDraftTargetElo] = useState<number>(2000);
  const [draftStartDate, setDraftStartDate] = useState<string>('');
  const [draftTargetDate, setDraftTargetDate] = useState<string>('');
  const [draftMilestoneStep, setDraftMilestoneStep] = useState<number>(DEFAULT_MILESTONE_STEP);
  const [draftTrajectoryModel, setDraftTrajectoryModel] = useState<TrajectoryModel>('linear');
  const [draftAutoSyncMinutes, setDraftAutoSyncMinutes] = useState<number>(10);
  const [draftOnboardingCompleted, setDraftOnboardingCompleted] = useState<boolean>(true);
  const [initChessInput, setInitChessInput] = useState('');
  const [isEditingChessLink, setIsEditingChessLink] = useState(false);
  const [newChessLinkInput, setNewChessLinkInput] = useState('');
  const [syncStartEloOnSwitch, setSyncStartEloOnSwitch] = useState(true);
  const [confirmResetPersonal, setConfirmResetPersonal] = useState(false);
  const [confirmUnlinkChess, setConfirmUnlinkChess] = useState(false);

  // Reset form drafts whenever opening a different account
  useEffect(() => {
    if (!account) return;
    setDraftCustomName(account.customName || '');
    setDraftCustomPhotoUrl(account.customPhotoUrl || '');
    setDraftCustomTag(account.customTag || '');
    setDraftTagColor(account.tagColor || 'neutral');
    setDraftStatusReason(account.statusReason || '');
    setDraftAdminNote(account.adminNote || '');
    setConfirmPermanentBan(false);
    setConfirmDelete(false);
    setConfirmResetPersonal(false);
    setConfirmUnlinkChess(false);
    setIsEditingChessLink(false);
    setNewChessLinkInput('');
    setSyncStartEloOnSwitch(true);
    setInitChessInput('');
    setSuspendUntilInput(
      account.suspendedUntil && account.suspendedUntil > Date.now()
        ? toDatetimeLocalValue(account.suspendedUntil)
        : toDatetimeLocalValue(Date.now() + 60 * 60 * 1000)
    );
  }, [account?.uid, isOpen]);

  // Subscribe to target user's Personal Account + Daily Records when modal is open
  useEffect(() => {
    if (!isOpen || !account || isOwnerAccount) {
      setPersonalAcc(null);
      setPersonalHistory([]);
      setPersonalAccLoaded(true);
      return;
    }
    setPersonalAccLoaded(false);
    const unsubAcc = subscribePersonalAccountFirestore(account.uid, (acc, loaded) => {
      setPersonalAcc(acc);
      setPersonalAccLoaded(loaded);
      if (acc) {
        setDraftPlatform(acc.platform || 'chesscom');
        setDraftGoalMode(acc.selectedMode);
        setDraftStartElo(acc.startElo);
        setDraftTargetElo(acc.targetElo);
        setDraftStartDate(acc.startDate);
        setDraftTargetDate(acc.targetDate.slice(0, 10));
        setDraftMilestoneStep(sanitizeMilestoneStep(acc.milestoneStep));
        setDraftTrajectoryModel(acc.trajectoryModel || 'linear');
        setDraftAutoSyncMinutes(
          typeof acc.autoSyncMinutes === 'number' ? acc.autoSyncMinutes : 10
        );
        setDraftOnboardingCompleted(Boolean(acc.onboardingCompleted));
      }
    });
    const unsubHist = subscribePersonalDailyRecordsFirestore(account.uid, (recs) => {
      setPersonalHistory(recs);
    });
    return () => {
      unsubAcc();
      unsubHist();
    };
  }, [isOpen, account?.uid, isOwnerAccount]);

  // Reset tab when opening modal
  useEffect(() => {
    if (isOpen) {
      setActiveTab('profil');
    }
  }, [isOpen, account?.uid]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Live 1s countdown clock for active temporary suspensions
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const linkedVisitors = useMemo(() => {
    if (!account) return [];
    return visitors.filter(
      (v) =>
        v.googleUid === account.uid ||
        v.visitorId === account.lastVisitorId ||
        (account.lastIp &&
          account.lastIp !== 'Inconnue' &&
          (v.ip === account.lastIp || (v.ipHistory || []).includes(account.lastIp)))
    );
  }, [visitors, account]);

  if (!isOpen || !account) return null;

  const effectiveName = resolveEffectiveAccountName(account);
  const effectiveAvatar = resolveEffectiveAccountAvatar(account);
  const suspendedNow = isGoogleAccountSuspendedNow(account, nowTick);
  const suspensionExpired = isGoogleAccountSuspensionExpired(account, nowTick);
  const photoValidation = validateAvatarInput(draftCustomPhotoUrl);
  const previewAvatar =
    photoValidation.valid && photoValidation.cleaned
      ? photoValidation.cleaned
      : account.photoUrl || '';

  const copyValue = (key: string, value: string, label: string) => {
    if (!value) return;
    navigator?.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
    onShowMessage(`${label} copié.`, 'info');
  };

  const runMetaPatch = async (
    actionId: string,
    patch: GoogleAccountAdminPatch,
    successMsg: string,
    msgType: 'info' | 'success' | 'warning' = 'success'
  ) => {
    setBusyAction(actionId);
    try {
      const res = await onSaveMeta(account.uid, patch);
      if (res.success) {
        onShowMessage(successMsg, msgType, 'Comptes Google');
      } else {
        onShowMessage(res.error || 'Action impossible.', 'warning');
      }
      return res.success;
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePersonalization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoValidation.valid) {
      onShowMessage(photoValidation.error || 'Photo invalide.', 'warning');
      return;
    }
    await runMetaPatch(
      'save_profile',
      {
        customName: draftCustomName,
        customPhotoUrl: photoValidation.cleaned,
        customTag: draftCustomTag,
        tagColor: draftTagColor,
      },
      `Personnalisation enregistrée pour ${draftCustomName.trim() || effectiveName}.`
    );
  };

  const handleApplyTimedSuspension = async () => {
    const targetMs = new Date(suspendUntilInput).getTime();
    if (!Number.isFinite(targetMs) || targetMs <= Date.now() + 10_000) {
      onShowMessage(
        'Choisissez une date et heure future (au moins 1 minute après maintenant).',
        'warning'
      );
      return;
    }
    await runMetaPatch(
      'suspend_timed',
      {
        status: 'suspended',
        suspendedUntil: targetMs,
        statusReason: draftStatusReason.trim(),
      },
      `Compte suspendu jusqu'au ${formatParisTimestamp(targetMs)}.`,
      'warning'
    );
  };

  const handleQuickDurationSelect = (minutes: number) => {
    setSuspendUntilInput(toDatetimeLocalValue(Date.now() + minutes * 60 * 1000));
  };

  const handleBlockIp = async (ip: string) => {
    if (isOwnerAccount) {
      onShowMessage('Impossible de bloquer l’IP du compte Propriétaire.', 'warning');
      return;
    }
    const matchingVisitor = linkedVisitors.find((v) => v.ip === ip);
    setBusyAction(`block_ip_${ip}`);
    try {
      const res = await blockIpAddressDirect({
        ip,
        reason:
          draftStatusReason.trim() ||
          `IP bloquée via fiche compte Google (${account.email})`,
        visitor: matchingVisitor,
      });
      if (res.success) {
        onShowMessage(`Adresse IP ${ip} bloquée sur toute la plateforme.`, 'warning', 'Sécurité IP');
      } else {
        onShowMessage(res.error || 'Impossible de bloquer cette IP.', 'warning');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnblockIp = async (ip: string) => {
    const matchingVisitor = linkedVisitors.find((v) => v.ip === ip);
    setBusyAction(`unblock_ip_${ip}`);
    try {
      const res = await unblockIpAddressDirect({
        ip,
        visitor: matchingVisitor,
      });
      if (res.success) {
        onShowMessage(`Adresse IP ${ip} débloquée.`, 'success', 'Sécurité IP');
      } else {
        onShowMessage(res.error || 'Impossible de débloquer cette IP.', 'warning');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportAccountJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      account,
      linkedVisitorsCount: linkedVisitors.length,
      linkedVisitors,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `compte_google_${(account.email || account.uid).replace(/[^a-z0-9._-]/gi, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onShowMessage('Fiche du compte téléchargée en JSON.', 'info');
  };

  const DeviceIcon =
    account.lastDeviceType === 'mobile'
      ? Smartphone
      : account.lastDeviceType === 'tablet'
      ? Tablet
      : Monitor;

  const parsedSuspendPreviewMs = new Date(suspendUntilInput).getTime();
  const isSuspendPreviewFuture =
    Number.isFinite(parsedSuspendPreviewMs) && parsedSuspendPreviewMs > nowTick;

  const navItems: { id: ManageModalTab; label: string; icon: React.ReactNode; badge?: string }[] = [
    {
      id: 'profil',
      label: 'Personnalisation',
      icon: <Sliders className="h-4 w-4" />,
      badge: account.canEditProfile ? 'Validé' : undefined,
    },
    ...(!isOwnerAccount
      ? [
          {
            id: 'synclog' as ManageModalTab,
            label: 'Espace Elo & Paramètres',
            icon: <History className="h-4 w-4" />,
            badge: personalAcc?.chessUsername
              ? `@${personalAcc.chessUsername}`
              : personalAcc
                ? 'Délié'
                : undefined,
          },
        ]
      : []),
    {
      id: 'activity',
      label: 'Activité & IP',
      icon: <Activity className="h-4 w-4" />,
      badge: account.isOnline ? 'En ligne' : undefined,
    },
    {
      id: 'sanctions',
      label: 'Sanctions & Accès',
      icon: <ShieldAlert className="h-4 w-4" />,
      badge: suspendedNow ? (account.status === 'blocked' ? 'Banni' : 'Suspendu') : undefined,
    },
    {
      id: 'notes',
      label: 'Notes & Outils',
      icon: <FileText className="h-4 w-4" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-stretch justify-center bg-black/85 backdrop-blur-sm p-0 modal-backdrop-enter"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full h-full max-w-none max-h-none flex flex-col rounded-none border-0 bg-[#0b0e14] shadow-none overflow-hidden modal-fullscreen-enter">
        {/* TOP HEADER */}
        <header className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-neutral-800/90 bg-[#07090e] shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <UserAvatar
              photoUrl={effectiveAvatar}
              name={effectiveName}
              size="lg"
              rounded="2xl"
              borderClassName={
                isOwnerAccount ? 'border-2 border-[#facc15]/60' : 'border border-neutral-700'
              }
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white truncate">
                  {effectiveName}
                </h2>
                {account.customName &&
                  account.googleDisplayName &&
                  account.customName !== account.googleDisplayName && (
                    <span className="text-xs text-neutral-400 truncate">
                      ({account.googleDisplayName})
                    </span>
                  )}
                {isOwnerAccount ? (
                  <span className="px-2 py-0.5 rounded-md bg-[#facc15]/15 border border-[#facc15]/40 text-[#facc15] text-[10px] font-bold">
                    Propriétaire Admin
                  </span>
                ) : account.canEditProfile ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[10px] font-bold">
                    <Sparkles className="h-2.5 w-2.5" />
                    <span>Profil validé</span>
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-neutral-900 border border-neutral-700 text-neutral-400 text-[10px] font-semibold">
                    Non validé · Lecture seule
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-neutral-300 truncate">{account.email}</span>
                <span className="text-neutral-600">·</span>
                {account.isOnline ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#10b981]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10b981] animate-pulse" />
                    <span>En ligne</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400">
                    <WifiOff className="h-3 w-3" />
                    <span>Vu {formatRelativeTimeFr(account.lastSeenAt, nowTick)}</span>
                  </span>
                )}

                {account.status === 'blocked' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ef4444]/20 border border-[#ef4444]/40 text-[#ef4444] text-[10px] font-bold">
                    <Ban className="h-3 w-3" />
                    <span>Banni déf.</span>
                  </span>
                )}
                {account.status === 'suspended' && suspendedNow && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[10px] font-bold font-mono tabular-nums">
                    <PauseCircle className="h-3 w-3 text-sky-300" />
                    <span>
                      Suspendu · {formatSuspensionRemaining(account.suspendedUntil || 0, nowTick)}
                    </span>
                  </span>
                )}
                {suspensionExpired && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                    <span>Suspension expirée</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenMessages && !isOwnerAccount && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMessages(account.uid);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-bold transition-colors min-h-[40px] cursor-pointer"
                title="Ouvrir la messagerie directe avec cet utilisateur"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Messagerie</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la gestion du compte"
              className="h-10 w-10 rounded-xl border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-neutral-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* BODY: SIDEBAR (MD+) OR HORIZONTAL TABS (MOBILE) + SCROLLABLE CONTENT */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Navigation Menu */}
          <aside className="md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-neutral-800/90 bg-[#080b11] p-2.5 md:p-3.5 overflow-x-auto md:overflow-y-auto scrollbar-thin">
            <nav className="flex md:flex-col gap-1.5 min-w-max md:min-w-0">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap min-h-[42px] ${
                      active
                        ? 'bg-[#facc15] text-black shadow-sm'
                        : 'text-neutral-300 hover:bg-[#101622] hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                          active
                            ? 'bg-black/15 text-black'
                            : item.id === 'sanctions'
                            ? 'bg-[#ef4444]/20 text-[#ef4444]'
                            : item.id === 'activity'
                            ? 'bg-emerald-500/20 text-[#10b981]'
                            : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Tab Content */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5 scrollbar-thin">
            {/* ============================================================== */}
            {/* TAB 1: PERSONNALISATION & VALIDATION                           */}
            {/* ============================================================== */}
            {activeTab === 'profil' && (
              <div className="space-y-5">
                {/* Validation Switch */}
                <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ShieldCheck
                        className={`h-4 w-4 ${
                          account.canEditProfile ? 'text-[#10b981]' : 'text-neutral-400'
                        }`}
                      />
                      <span className="text-sm font-bold text-white">
                        Validation du profil utilisateur
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400 leading-relaxed">
                      Autorise cet utilisateur à modifier son pseudo et sa photo de profil depuis son espace Profil (les champs bloqués ci-dessous restent protégés).
                    </p>
                  </div>

                  {isOwnerAccount ? (
                    <span className="px-3 py-1.5 rounded-xl bg-[#facc15]/15 border border-[#facc15]/40 text-[#facc15] text-xs font-bold shrink-0">
                      Toujours validé (Admin)
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction === 'toggle_validate'}
                      onClick={() =>
                        runMetaPatch(
                          'toggle_validate',
                          { canEditProfile: !account.canEditProfile },
                          !account.canEditProfile
                            ? `${effectiveName} peut désormais personnaliser son profil.`
                            : `Validation retirée pour ${effectiveName}.`,
                          !account.canEditProfile ? 'success' : 'info'
                        )
                      }
                      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors shrink-0 min-h-[42px] disabled:opacity-50 ${
                        account.canEditProfile
                          ? 'bg-emerald-500/20 border border-emerald-500/45 text-[#10b981] hover:bg-emerald-500/30'
                          : 'bg-[#facc15] hover:bg-[#eab308] text-black'
                      }`}
                    >
                      {account.canEditProfile ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Profil validé (Retirer)</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-4 w-4" />
                          <span>Valider ce profil</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* WhatsNews Chat Verification Switch */}
                <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <MessageSquare
                        className={`h-4 w-4 ${
                          isOwnerAccount || account.chatVerified
                            ? 'text-[#10b981]'
                            : account.chatVerificationStatus === 'pending'
                            ? 'text-amber-400'
                            : account.chatVerificationStatus === 'rejected'
                            ? 'text-[#ef4444]'
                            : 'text-neutral-400'
                        }`}
                      />
                      <span className="text-sm font-bold text-white">
                        Accès Messagerie WhatsNews (Vérifié)
                      </span>
                      {!isOwnerAccount && account.chatVerificationStatus === 'pending' && !account.chatVerified && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                          Demande en attente
                        </span>
                      )}
                      {!isOwnerAccount && account.chatVerificationStatus === 'rejected' && !account.chatVerified && (
                        <span className="px-2 py-0.5 rounded-md bg-[#ef4444]/15 border border-[#ef4444]/40 text-[#ef4444] text-[10px] font-bold">
                          Refusé
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-400 leading-relaxed">
                      Autorise cet utilisateur à envoyer des messages privés, rejoindre des groupes et participer aux communautés sur WhatsNews.
                    </p>
                    {!isOwnerAccount && account.chatVerificationNote && (
                      <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5 mt-1">
                        Message de demande : « {account.chatVerificationNote} »
                      </p>
                    )}
                  </div>

                  {isOwnerAccount ? (
                    <span className="px-3 py-1.5 rounded-xl bg-[#facc15]/15 border border-[#facc15]/40 text-[#facc15] text-xs font-bold shrink-0">
                      Toujours vérifié (Admin)
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!account.chatVerified && (
                        <button
                          type="button"
                          disabled={busyAction === 'toggle_chat_verify'}
                          onClick={() =>
                            runMetaPatch(
                              'toggle_chat_verify',
                              {
                                chatVerified: true,
                                chatVerificationStatus: 'approved',
                              },
                              `${effectiveName} est maintenant vérifié sur WhatsNews.`,
                              'success'
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#10b981] hover:bg-emerald-400 text-black text-xs font-extrabold transition-colors min-h-[42px] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Approuver WhatsNews</span>
                        </button>
                      )}

                      {account.chatVerified ? (
                        <button
                          type="button"
                          disabled={busyAction === 'toggle_chat_verify'}
                          onClick={() =>
                            runMetaPatch(
                              'toggle_chat_verify',
                              {
                                chatVerified: false,
                                chatVerificationStatus: 'rejected',
                              },
                              `Accès WhatsNews retiré pour ${effectiveName}.`,
                              'info'
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/45 text-[#10b981] hover:bg-red-500/15 hover:border-red-500/40 hover:text-red-300 text-xs font-bold transition-colors min-h-[42px] disabled:opacity-50"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          <span>Chat vérifié (Retirer)</span>
                        </button>
                      ) : (
                        account.chatVerificationStatus !== 'rejected' && (
                          <button
                            type="button"
                            disabled={busyAction === 'toggle_chat_verify'}
                            onClick={() =>
                              runMetaPatch(
                                'toggle_chat_verify',
                                {
                                  chatVerified: false,
                                  chatVerificationStatus: 'rejected',
                                },
                                `Demande WhatsNews refusée pour ${effectiveName}.`,
                                'warning'
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#ef4444] text-xs font-bold transition-colors min-h-[42px] disabled:opacity-50"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Refuser</span>
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>

                {/* Form: Pseudo, PDP, Locks, Badge */}
                <form onSubmit={handleSavePersonalization} className="space-y-5 text-xs">
                  {/* Pseudo + Lock */}
                  <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-sm font-bold text-white">
                        Pseudo affiché sur le site
                      </label>
                      {!isOwnerAccount && (
                        <button
                          type="button"
                          disabled={busyAction === 'toggle_name_lock'}
                          onClick={() =>
                            runMetaPatch(
                              'toggle_name_lock',
                              { nameLocked: !account.nameLocked },
                              !account.nameLocked
                                ? 'Pseudo verrouillé : l’utilisateur ne peut plus le modifier.'
                                : 'Pseudo déverrouillé pour cet utilisateur.',
                              !account.nameLocked ? 'warning' : 'success'
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-colors disabled:opacity-50 ${
                            account.nameLocked
                              ? 'border-[#ef4444]/45 bg-[#ef4444]/15 text-[#ef4444]'
                              : 'border-neutral-700 bg-[#0b0e14] text-neutral-300 hover:text-white'
                          }`}
                        >
                          {account.nameLocked ? (
                            <>
                              <Lock className="h-3.5 w-3.5" />
                              <span>Pseudo bloqué (Cliquer pour débloquer)</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="h-3.5 w-3.5" />
                              <span>Bloquer le pseudo</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={draftCustomName}
                        onChange={(e) => setDraftCustomName(e.target.value)}
                        maxLength={80}
                        placeholder={account.googleDisplayName || 'Nom affiché'}
                        className="flex-1 rounded-xl border border-neutral-800 bg-[#07090e] px-3.5 py-2.5 text-sm text-white placeholder-neutral-500 focus:border-[#facc15] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setDraftCustomName('')}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-neutral-800 bg-[#07090e] hover:bg-neutral-900 text-neutral-300 font-semibold whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Nom Google</span>
                      </button>
                    </div>
                  </div>

                  {/* Photo de profil (PDP) + Lock */}
                  <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ImageIcon className="h-4 w-4 text-[#facc15]" />
                        <span className="text-sm font-bold text-white">Photo de profil (PDP)</span>
                      </div>
                      {!isOwnerAccount && (
                        <button
                          type="button"
                          disabled={busyAction === 'toggle_avatar_lock'}
                          onClick={() =>
                            runMetaPatch(
                              'toggle_avatar_lock',
                              { avatarLocked: !account.avatarLocked },
                              !account.avatarLocked
                                ? 'Photo de profil verrouillée : l’utilisateur ne peut plus la changer.'
                                : 'Photo de profil déverrouillée pour cet utilisateur.',
                              !account.avatarLocked ? 'warning' : 'success'
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-colors disabled:opacity-50 ${
                            account.avatarLocked
                              ? 'border-[#ef4444]/45 bg-[#ef4444]/15 text-[#ef4444]'
                              : 'border-neutral-700 bg-[#0b0e14] text-neutral-300 hover:text-white'
                          }`}
                        >
                          {account.avatarLocked ? (
                            <>
                              <Lock className="h-3.5 w-3.5" />
                              <span>Photo bloquée (Cliquer pour débloquer)</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="h-3.5 w-3.5" />
                              <span>Bloquer la photo</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <UserAvatar
                        photoUrl={previewAvatar}
                        name={draftCustomName || effectiveName}
                        size="lg"
                        rounded="2xl"
                        borderClassName="border-2 border-[#facc15]/40"
                      />
                      <div className="flex-1 min-w-0 space-y-2">
                        <label className="block font-semibold text-neutral-300">
                          Lien image HTTPS ou avatar prédéfini
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={draftCustomPhotoUrl}
                            onChange={(e) => setDraftCustomPhotoUrl(e.target.value)}
                            maxLength={500}
                            placeholder="https://... ou sélectionner un avatar ci-dessous"
                            className="flex-1 rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-xs text-white font-mono placeholder-neutral-600 focus:border-[#facc15] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setDraftCustomPhotoUrl('')}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-800 bg-[#07090e] hover:bg-neutral-900 text-neutral-300 font-semibold whitespace-nowrap"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Photo Google</span>
                          </button>
                        </div>
                        {!photoValidation.valid && photoValidation.error && (
                          <p className="text-[11px] text-[#ef4444] font-semibold">
                            {photoValidation.error}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Chess Avatar Presets */}
                    <div className="space-y-2">
                      <span className="text-[11px] font-semibold text-neutral-400 block">
                        Avatars thématiques échecs
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {CHESS_AVATAR_PRESETS.map((preset) => {
                          const selected = draftCustomPhotoUrl === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setDraftCustomPhotoUrl(preset.id)}
                              className={`flex items-center gap-2 p-2 rounded-xl border text-left transition-all ${
                                selected
                                  ? 'border-[#facc15] bg-[#facc15]/10'
                                  : 'border-neutral-800 bg-[#07090e] hover:border-neutral-700'
                              }`}
                            >
                              <UserAvatar photoUrl={preset.id} size="xs" rounded="xl" />
                              <span className="text-[11px] font-semibold text-white truncate">
                                {preset.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Badge / Tag & Couleur */}
                  <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-white mb-1.5 flex items-center gap-1.5">
                        <Tag className="h-3.5 w-3.5 text-[#facc15]" />
                        <span>Badge / Étiquette</span>
                      </label>
                      <input
                        type="text"
                        value={draftCustomTag}
                        onChange={(e) => setDraftCustomTag(e.target.value)}
                        maxLength={40}
                        placeholder="Ex : VIP, Ami, Coach, Testeur..."
                        className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3.5 py-2.5 text-white focus:border-[#facc15] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-white mb-1.5">
                        Couleur du badge
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {TAG_COLOR_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDraftTagColor(opt.id)}
                            className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-[11px] font-semibold transition-colors ${
                              draftTagColor === opt.id
                                ? 'border-[#facc15] bg-[#facc15]/10 text-white'
                                : 'border-neutral-800 bg-[#07090e] text-neutral-400 hover:text-white'
                            }`}
                          >
                            <span className={`h-2 w-2 rounded-full ${opt.dot}`} />
                            <span className="truncate">{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={busyAction === 'save_profile' || !photoValidation.valid}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-extrabold transition-colors disabled:opacity-50 min-h-[42px]"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>
                        {busyAction === 'save_profile'
                          ? 'Enregistrement...'
                          : 'Enregistrer la personnalisation'}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 2: ACTIVITÉ, APPAREIL & IP                                 */}
            {/* ============================================================== */}
            {activeTab === 'activity' && (
              <div className="space-y-5 text-xs">
                {/* IP Control Card */}
                <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-800/80">
                    <div>
                      <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider block">
                        Adresse IP principale détectée
                      </span>
                      <div className="flex items-center gap-2 mt-1">
                        <Globe className="h-4 w-4 text-sky-400" />
                        <code className="text-base font-bold font-mono text-white select-all">
                          {account.lastIp || 'Inconnue'}
                        </code>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {account.lastIp && account.lastIp !== 'Inconnue' && (
                        <>
                          <button
                            type="button"
                            onClick={() => copyValue('main_ip', account.lastIp, 'IP')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-700 bg-[#07090e] hover:bg-neutral-900 text-neutral-200 font-semibold"
                          >
                            {copiedKey === 'main_ip' ? (
                              <Check className="h-3.5 w-3.5 text-[#10b981]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>Copier IP</span>
                          </button>

                          {!isOwnerAccount && (
                            <>
                              <button
                                type="button"
                                disabled={busyAction === `block_ip_${account.lastIp}`}
                                onClick={() => handleBlockIp(account.lastIp)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#ef4444] font-bold disabled:opacity-50"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>Bloquer IP</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyAction === `unblock_ip_${account.lastIp}`}
                                onClick={() => handleUnblockIp(account.lastIp)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-[#10b981] font-bold disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Débloquer IP</span>
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Telemetry Metrics Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 space-y-1">
                      <span className="text-[11px] text-neutral-400 block">Statut en direct</span>
                      <span
                        className={`inline-flex items-center gap-1.5 font-bold ${
                          account.isOnline ? 'text-[#10b981]' : 'text-neutral-300'
                        }`}
                      >
                        {account.isOnline ? (
                          <Wifi className="h-3.5 w-3.5" />
                        ) : (
                          <WifiOff className="h-3.5 w-3.5 text-neutral-500" />
                        )}
                        <span>{account.isOnline ? 'Actuellement en ligne' : 'Hors ligne'}</span>
                      </span>
                    </div>

                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 space-y-1">
                      <span className="text-[11px] text-neutral-400 block">Appareil &amp; Navigateur</span>
                      <span className="inline-flex items-center gap-1.5 font-bold text-white">
                        <DeviceIcon className="h-3.5 w-3.5 text-[#facc15]" />
                        <span>
                          {account.lastOs} · {account.lastBrowser}
                        </span>
                      </span>
                    </div>

                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 space-y-1">
                      <span className="text-[11px] text-neutral-400 block">Nombre de connexions</span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {account.connectionCount} session(s)
                      </span>
                    </div>

                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 space-y-1">
                      <span className="text-[11px] text-neutral-400 block">Dernière activité (Paris)</span>
                      <span className="font-mono text-neutral-200">
                        {formatParisTimestamp(account.lastSeenAt)}
                      </span>
                    </div>

                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 space-y-1">
                      <span className="text-[11px] text-neutral-400 block">Première visite (Paris)</span>
                      <span className="font-mono text-neutral-200">
                        {formatParisTimestamp(account.firstSeenAt)}
                      </span>
                    </div>

                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 space-y-1">
                      <span className="text-[11px] text-neutral-400 block">Domaine / Hôte</span>
                      <span className="font-mono text-neutral-200 truncate block">
                        {account.lastOrigin || '—'}
                      </span>
                    </div>
                  </div>

                  {/* UID & Visitor ID */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] text-neutral-400 block">UID Firebase Google</span>
                        <code className="text-[11px] font-mono text-[#facc15] truncate block">
                          {account.uid}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyValue('uid', account.uid, 'UID')}
                        className="p-2 rounded-lg border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-neutral-300 shrink-0"
                        title="Copier UID"
                      >
                        {copiedKey === 'uid' ? (
                          <Check className="h-3.5 w-3.5 text-[#10b981]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="rounded-xl border border-neutral-800/90 bg-[#07090e] p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] text-neutral-400 block">ID Appareil Visiteur</span>
                        <code className="text-[11px] font-mono text-sky-300 truncate block">
                          {account.lastVisitorId || 'Aucun'}
                        </code>
                      </div>
                      {account.lastVisitorId && (
                        <button
                          type="button"
                          onClick={() =>
                            copyValue('vis_id', account.lastVisitorId, 'ID appareil')
                          }
                          className="p-2 rounded-lg border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-neutral-300 shrink-0"
                          title="Copier ID appareil"
                        >
                          {copiedKey === 'vis_id' ? (
                            <Check className="h-3.5 w-3.5 text-[#10b981]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* IP History */}
                <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">
                      Historique des adresses IP ({account.ipHistory?.length || 0})
                    </h3>
                  </div>

                  {!account.ipHistory || account.ipHistory.length === 0 ? (
                    <p className="text-neutral-500 font-mono">
                      Aucune adresse IP publique archivée.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {account.ipHistory.map((ip) => (
                        <div
                          key={ip}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2"
                        >
                          <code className="font-mono text-neutral-200 select-all">{ip}</code>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => copyValue(`ip_${ip}`, ip, 'Adresse IP')}
                              className="px-2.5 py-1 rounded-lg border border-neutral-800 bg-[#101622] hover:bg-neutral-800 text-[11px] text-neutral-300"
                            >
                              {copiedKey === `ip_${ip}` ? 'Copié' : 'Copier'}
                            </button>
                            {!isOwnerAccount && (
                              <button
                                type="button"
                                disabled={busyAction === `block_ip_${ip}`}
                                onClick={() => handleBlockIp(ip)}
                                className="px-2.5 py-1 rounded-lg border border-[#ef4444]/35 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[11px] font-bold text-[#ef4444]"
                              >
                                Bloquer
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Linked Visitor Sessions */}
                <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">
                      Appareils / Visiteurs liés ({linkedVisitors.length})
                    </h3>
                    {onNavigateToVisitors && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateToVisitors(account.lastIp !== 'Inconnue' ? account.lastIp : account.email);
                        }}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#facc15] hover:underline"
                      >
                        <span>Voir dans Connexions &amp; IPs</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {linkedVisitors.length === 0 ? (
                    <p className="text-neutral-500">
                      Aucune session visiteur active correspondante trouvée dans le flux live.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {linkedVisitors.map((v) => (
                        <div
                          key={v.visitorId}
                          className="rounded-xl border border-neutral-800 bg-[#07090e] p-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  v.isOnline ? 'bg-[#10b981]' : 'bg-neutral-600'
                                }`}
                              />
                              <span className="font-bold text-white">
                                {v.os} · {v.browser}
                              </span>
                              <span className="font-mono text-[11px] text-neutral-400">
                                ({v.ip})
                              </span>
                              {v.blocked && (
                                <span className="px-1.5 py-0.5 rounded bg-[#ef4444]/20 text-[#ef4444] text-[10px] font-bold">
                                  Bloqué
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-neutral-400">
                              Onglet actif : {v.currentTab} · Vu {formatRelativeTimeFr(v.lastSeen, nowTick)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 3: SANCTIONS, SUSPENSION TEMPORELLE & BANNISSEMENT         */}
            {/* ============================================================== */}
            {activeTab === 'sanctions' && (
              <div className="space-y-5 text-xs">
                {isOwnerAccount ? (
                  <div className="rounded-2xl border border-[#facc15]/40 bg-[#facc15]/10 p-5 flex items-start gap-3">
                    <ShieldCheck className="h-5 w-5 text-[#facc15] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-white">
                        Compte Propriétaire Protégé
                      </h3>
                      <p className="text-neutral-300 leading-relaxed">
                        Les suspensions, bannissements, déconnexions forcées et suppressions sont désactivés pour le compte administrateur principal.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Current Status Banner */}
                    <div
                      className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        account.status === 'blocked'
                          ? 'border-[#ef4444]/45 bg-[#ef4444]/10'
                          : suspendedNow
                          ? 'border-sky-400/45 bg-sky-500/10'
                          : 'border-emerald-500/35 bg-emerald-500/[0.06]'
                      }`}
                    >
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block">
                          Statut actuel de l&apos;accès
                        </span>
                        <div className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                          {account.status === 'blocked' ? (
                            <>
                              <Ban className="h-4 w-4 text-[#ef4444]" />
                              <span>Banni définitivement</span>
                            </>
                          ) : suspendedNow ? (
                            <>
                              <PauseCircle className="h-4 w-4 text-sky-300" />
                              <span>
                                {account.suspendedUntil && account.suspendedUntil > 0
                                  ? `Suspendu jusqu'au ${formatParisTimestamp(account.suspendedUntil)}`
                                  : 'Suspendu pour une durée indéfinie'}
                              </span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                              <span>
                                Accès actif
                                {suspensionExpired ? ' (suspension précédente expirée)' : ''}
                              </span>
                            </>
                          )}
                        </div>
                        {suspendedNow &&
                          account.suspendedUntil &&
                          account.suspendedUntil > 0 && (
                            <div className="text-xs font-mono text-sky-200 tabular-nums">
                              Temps restant :{' '}
                              {formatSuspensionRemaining(account.suspendedUntil, nowTick)}
                            </div>
                          )}
                      </div>

                      {(account.status !== 'active' || suspendedNow) && (
                        <button
                          type="button"
                          disabled={busyAction === 'reactivate'}
                          onClick={() =>
                            runMetaPatch(
                              'reactivate',
                              {
                                status: 'active',
                                suspendedUntil: 0,
                                statusReason: '',
                              },
                              `Accès réactivé pour ${effectiveName}.`,
                              'success'
                            )
                          }
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold transition-colors shrink-0 min-h-[42px] disabled:opacity-50"
                        >
                          <UserCheck className="h-4 w-4" />
                          <span>Réactiver maintenant</span>
                        </button>
                      )}
                    </div>

                    {/* Motif */}
                    <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-3">
                      <label className="text-sm font-bold text-white block">
                        Motif affiché à l&apos;utilisateur (optionnel)
                      </label>
                      <input
                        type="text"
                        value={draftStatusReason}
                        onChange={(e) => setDraftStatusReason(e.target.value)}
                        maxLength={200}
                        placeholder="Ex : Accès suspendu temporairement par l'administrateur"
                        className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3.5 py-2.5 text-white placeholder-neutral-600 focus:border-[#facc15] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Accès temporairement restreint',
                          'Vérification de sécurité',
                          'Comportement non autorisé',
                          'Session expirée par décision admin',
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDraftStatusReason(preset)}
                            className="px-2.5 py-1 rounded-lg border border-neutral-800 bg-[#07090e] hover:border-neutral-700 text-[11px] text-neutral-300"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Timed Suspension with Presets + Exact Date/Hour/Minute */}
                    <div className="rounded-2xl border border-sky-500/30 bg-[#101622] p-4 space-y-4">
                      <div className="flex items-center gap-2">
                        <CalendarClock className="h-4 w-4 text-sky-400" />
                        <h3 className="text-sm font-bold text-white">
                          Suspension temporaire (Durée ou Date / Heure / Minute exacte)
                        </h3>
                      </div>

                      <div className="space-y-2">
                        <span className="text-[11px] text-neutral-400 block">
                          Durées rapides :
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {[
                            { label: '15 min', mins: 15 },
                            { label: '1 heure', mins: 60 },
                            { label: '6 heures', mins: 360 },
                            { label: '24 heures', mins: 1440 },
                            { label: '7 jours', mins: 10080 },
                          ].map((p) => (
                            <button
                              key={p.mins}
                              type="button"
                              onClick={() => handleQuickDurationSelect(p.mins)}
                              className="px-3 py-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 font-bold transition-colors"
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        <div className="sm:col-span-7 space-y-1.5">
                          <label className="font-semibold text-neutral-300 block">
                            Fin exacte de la suspension (Date, Heure, Minute)
                          </label>
                          <input
                            type="datetime-local"
                            value={suspendUntilInput}
                            onChange={(e) => setSuspendUntilInput(e.target.value)}
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-3.5 py-2.5 text-white font-mono focus:border-sky-400 focus:outline-none"
                          />
                        </div>

                        <div className="sm:col-span-5">
                          <button
                            type="button"
                            disabled={busyAction === 'suspend_timed' || !isSuspendPreviewFuture}
                            onClick={handleApplyTimedSuspension}
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-black font-extrabold transition-colors disabled:opacity-45 min-h-[42px]"
                          >
                            <Clock className="h-4 w-4" />
                            <span>Suspendre jusqu&apos;à cette heure</span>
                          </button>
                        </div>
                      </div>

                      {isSuspendPreviewFuture && (
                        <div className="rounded-xl border border-neutral-800 bg-[#07090e] px-3 py-2 text-[11px] font-mono text-sky-300">
                          Fin programmée (Paris) : {formatParisTimestamp(parsedSuspendPreviewMs)} · Durée :{' '}
                          {formatSuspensionRemaining(parsedSuspendPreviewMs, nowTick)}
                        </div>
                      )}

                      <div className="pt-2 border-t border-neutral-800/80 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-neutral-400">
                          Ou suspendre manuellement jusqu&apos;à réactivation :
                        </span>
                        <button
                          type="button"
                          disabled={busyAction === 'suspend_indef'}
                          onClick={() =>
                            runMetaPatch(
                              'suspend_indef',
                              {
                                status: 'suspended',
                                suspendedUntil: 0,
                                statusReason: draftStatusReason.trim(),
                              },
                              `Compte ${effectiveName} suspendu pour une durée indéfinie.`,
                              'warning'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-400/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 font-bold disabled:opacity-50"
                        >
                          <PauseCircle className="h-3.5 w-3.5" />
                          <span>Suspendre (durée illimitée)</span>
                        </button>
                      </div>
                    </div>

                    {/* Permanent Ban & Live Session Disconnect & Delete */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Force Session Disconnect */}
                      <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-3">
                        <div className="flex items-center gap-2">
                          <LogOut className="h-4 w-4 text-[#facc15]" />
                          <h3 className="text-sm font-bold text-white">
                            Déconnexion de session
                          </h3>
                        </div>
                        <p className="text-[11px] text-neutral-400 leading-relaxed">
                          Déconnecte immédiatement cet utilisateur sur tous ses onglets ouverts sans le bloquer.
                        </p>
                        <button
                          type="button"
                          disabled={busyAction === 'force_disconnect'}
                          onClick={() =>
                            runMetaPatch(
                              'force_disconnect',
                              { forceDisconnectAt: Date.now() },
                              `Session de ${effectiveName} déconnectée en direct.`,
                              'warning'
                            )
                          }
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#facc15]/40 bg-[#facc15]/10 hover:bg-[#facc15]/20 text-[#facc15] font-bold transition-colors disabled:opacity-50"
                        >
                          <LogOut className="h-4 w-4" />
                          <span>Déconnecter maintenant</span>
                        </button>
                      </div>

                      {/* Permanent Ban */}
                      <div className="rounded-2xl border border-[#ef4444]/35 bg-[#ef4444]/[0.05] p-4 space-y-3">
                        <div className="flex items-center gap-2">
                          <UserX className="h-4 w-4 text-[#ef4444]" />
                          <h3 className="text-sm font-bold text-white">
                            Bannissement définitif
                          </h3>
                        </div>
                        <p className="text-[11px] text-neutral-400 leading-relaxed">
                          Bloque définitivement l&apos;accès à la plateforme pour ce compte Google.
                        </p>
                        {!confirmPermanentBan ? (
                          <button
                            type="button"
                            onClick={() => setConfirmPermanentBan(true)}
                            disabled={account.status === 'blocked'}
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#ef4444]/45 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#ef4444] font-bold transition-colors disabled:opacity-45"
                          >
                            <Ban className="h-4 w-4" />
                            <span>
                              {account.status === 'blocked'
                                ? 'Déjà banni définitivement'
                                : 'Bannir définitivement (BAN DEF)'}
                            </span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyAction === 'ban_def'}
                              onClick={async () => {
                                const ok = await runMetaPatch(
                                  'ban_def',
                                  {
                                    status: 'blocked',
                                    suspendedUntil: 0,
                                    statusReason: draftStatusReason.trim(),
                                  },
                                  `Compte ${effectiveName} banni définitivement.`,
                                  'warning'
                                );
                                if (ok) setConfirmPermanentBan(false);
                              }}
                              className="flex-1 px-3 py-2 rounded-xl bg-[#ef4444] hover:bg-red-600 text-white font-bold"
                            >
                              Confirmer BAN DEF
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmPermanentBan(false)}
                              className="px-3 py-2 rounded-xl border border-neutral-700 text-neutral-300 font-semibold"
                            >
                              Annuler
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Delete Record */}
                    {onDeleteAccount && (
                      <div className="rounded-2xl border border-neutral-800 bg-[#07090e] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-neutral-200 font-bold">
                            <AlertTriangle className="h-3.5 w-3.5 text-[#ef4444]" />
                            <span>Supprimer la fiche du registre</span>
                          </div>
                          <p className="text-[11px] text-neutral-500">
                            Supprime l&apos;historique de connexion et les réglages de cette fiche.
                          </p>
                        </div>

                        {!confirmDelete ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#ef4444]/35 text-[#ef4444] hover:bg-[#ef4444]/10 font-bold shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Supprimer fiche</span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={busyAction === 'delete_acc'}
                              onClick={async () => {
                                setBusyAction('delete_acc');
                                try {
                                  const res = await onDeleteAccount(account.uid);
                                  if (res.success) {
                                    onShowMessage('Fiche du compte Google supprimée.', 'info');
                                    onClose();
                                  } else {
                                    onShowMessage(res.error || 'Suppression impossible.', 'warning');
                                  }
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                              className="px-3.5 py-2 rounded-xl bg-[#ef4444] text-white font-bold"
                            >
                              Confirmer suppression
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(false)}
                              className="px-3 py-2 rounded-xl border border-neutral-700 text-neutral-300"
                            >
                              Annuler
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 4: NOTES INTERNES & OUTILS ADMIN                           */}
            {/* ============================================================== */}
            {activeTab === 'notes' && (
              <div className="space-y-5 text-xs">
                <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[#facc15]" />
                      <span>Note privée administrateur</span>
                    </h3>
                    <span className="text-[11px] font-mono text-neutral-500">
                      {draftAdminNote.length}/400
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-400">
                    Visible uniquement dans la Console d&apos;Administration.
                  </p>
                  <textarea
                    rows={4}
                    maxLength={400}
                    value={draftAdminNote}
                    onChange={(e) => setDraftAdminNote(e.target.value)}
                    placeholder="Notes internes sur ce compte (contexte, identité réelle, suivi...)"
                    className="w-full rounded-xl border border-neutral-800 bg-[#07090e] p-3 text-white placeholder-neutral-600 focus:border-[#facc15] focus:outline-none resize-y leading-relaxed"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {['Ami vérifié', 'VIP / Soutien', 'Testeur bêta', 'À surveiller'].map(
                      (snippet) => (
                        <button
                          key={snippet}
                          type="button"
                          onClick={() =>
                            setDraftAdminNote((prev) =>
                              prev ? `${prev.trim()} · ${snippet}`.slice(0, 400) : snippet
                            )
                          }
                          className="px-2.5 py-1 rounded-lg border border-neutral-800 bg-[#07090e] hover:border-neutral-700 text-[11px] text-neutral-300"
                        >
                          + {snippet}
                        </button>
                      )
                    )}
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={busyAction === 'save_note'}
                      onClick={() =>
                        runMetaPatch(
                          'save_note',
                          { adminNote: draftAdminNote },
                          'Note administrateur enregistrée.'
                        )
                      }
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black font-extrabold transition-colors disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>
                        {busyAction === 'save_note' ? 'Enregistrement...' : 'Enregistrer la note'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Extra Admin Utilities */}
                <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white">Outils rapides Admin</h3>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleExportAccountJson}
                      className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-neutral-700 bg-[#07090e] hover:bg-neutral-900 text-neutral-200 font-semibold"
                    >
                      <Download className="h-4 w-4 text-[#facc15]" />
                      <span>Exporter fiche JSON</span>
                    </button>

                    {onNavigateToVisitors && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateToVisitors(
                            account.lastIp && account.lastIp !== 'Inconnue'
                              ? account.lastIp
                              : account.email
                          );
                        }}
                        className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-neutral-700 bg-[#07090e] hover:bg-neutral-900 text-neutral-200 font-semibold"
                      >
                        <ExternalLink className="h-4 w-4 text-sky-400" />
                        <span>Filtrer dans Connexions &amp; IPs</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 5: JOURNAL SYNC & OBJECTIFS PERSONNELS (ADMIN FULL EDIT)   */}
            {/* ============================================================== */}
            {activeTab === 'synclog' && !isOwnerAccount && (
              <div className="space-y-5 text-xs">
                {!personalAccLoaded ? (
                  <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-8 flex items-center justify-center gap-2 text-neutral-400">
                    <Loader2 className="h-4 w-4 animate-spin text-[#facc15]" />
                    <span>Chargement du profil personnel et du Journal Sync...</span>
                  </div>
                ) : !personalAcc || !personalAcc.chessUsername ? (
                  <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-5 space-y-4">
                    <div className="space-y-1.5">
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <Target className="h-4 w-4 text-[#facc15]" />
                        <span>
                          {personalAcc
                            ? 'Compte Chess.com délié — Aucun pseudo lié actuellement'
                            : 'Aucun espace Road to 2000 configuré pour ce compte'}
                        </span>
                      </h3>
                      <p className="text-xs text-neutral-400 leading-relaxed">
                        {personalAcc
                          ? `Le compte Chess.com de cet utilisateur a été délié (${personalHistory.length} journée(s) conservée(s)). L’utilisateur devra lier un compte disponible lors de sa prochaine connexion (si les créations sont ouvertes), ou vous pouvez lui associer un nouveau pseudo exclusif ci-dessous.`
                          : 'Cet utilisateur n’a pas encore complété son assistant de bienvenue. Vous pouvez lui associer un pseudo Chess.com disponible ici pour gérer son Journal Sync immédiatement.'}
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        value={initChessInput}
                        onChange={(e) => setInitChessInput(e.target.value)}
                        placeholder="Pseudo Chess.com disponible (ex: hikaru)"
                        className="flex-1 rounded-xl border border-neutral-700 bg-[#07090e] px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:border-[#facc15] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busyAction === 'admin_init_personal' || !initChessInput.trim()}
                        onClick={async () => {
                          const clean = sanitizeChessUsername(initChessInput);
                          if (!clean || clean.length < 2) {
                            onShowMessage('Pseudo Chess.com invalide.', 'warning');
                            return;
                          }
                          setBusyAction('admin_init_personal');
                          try {
                            const res = await fetchChessComData(clean);
                            if (!res.success || !res.stats) {
                              onShowMessage(
                                res.error || `Profil Chess.com "${clean}" introuvable.`,
                                'warning'
                              );
                              return;
                            }
                            const resolvedUsername = res.profile?.username || clean;
                            const avail = await checkChessUsernameAvailability(
                              resolvedUsername,
                              account.uid
                            );
                            if (!avail.available) {
                              onShowMessage(
                                avail.reason ||
                                  `@${clean} est déjà associé à un autre compte.`,
                                'warning'
                              );
                              return;
                            }
                            const rapid = res.stats.chess_rapid?.last?.rating ?? 0;
                            const blitz = res.stats.chess_blitz?.last?.rating ?? 0;
                            const bullet = res.stats.chess_bullet?.last?.rating ?? 0;
                            const best = rapid || blitz || bullet || 800;
                            const nextYear = new Date();
                            nextYear.setFullYear(nextYear.getFullYear() + 1);
                            await createPersonalAccountWithInitialSync({
                              uid: account.uid,
                              email: account.email,
                              chessUsername: resolvedUsername,
                              chessAvatarUrl: res.profile?.avatar || '',
                              stats: res.stats,
                              selectedMode:
                                personalAcc?.selectedMode ||
                                (rapid ? 'rapid' : blitz ? 'blitz' : 'auto'),
                              startElo: personalAcc?.startElo || best,
                              targetElo: personalAcc?.targetElo || 2000,
                              targetDate:
                                personalAcc?.targetDate ||
                                `${nextYear.toISOString().slice(0, 10)}T23:59:59`,
                              isAdminOverride: true,
                            });
                            setInitChessInput('');
                            onShowMessage(
                              `Espace personnel associé à @${resolvedUsername} pour ${effectiveName}.`,
                              'success'
                            );
                          } catch (err: any) {
                            onShowMessage(
                              err?.message || 'Erreur lors de la création.',
                              'warning'
                            );
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black font-bold disabled:opacity-50 whitespace-nowrap"
                      >
                        <Search className="h-3.5 w-3.5" />
                        <span>
                          {busyAction === 'admin_init_personal'
                            ? 'Vérification...'
                            : 'Vérifier & Lier l’espace'}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Personal Account Identity + Quick Chess.com Sync + Switch + Unlink */}
                    <div className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 space-y-4">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            photoUrl={personalAcc.chessAvatarUrl || effectiveAvatar}
                            name={personalAcc.chessUsername}
                            size="md"
                            rounded="xl"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-white">
                                @{personalAcc.chessUsername}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                                Chess.com · Liaison 1:1
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/30 text-[#facc15] text-[10px] font-bold tabular-nums">
                                {personalAcc.bestRating} Elo ({personalAcc.bestMode})
                              </span>
                              <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-bold tabular-nums">
                                Paliers de {sanitizeMilestoneStep(personalAcc.milestoneStep)} Elo
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
                              {personalHistory.length} journée(s) enregistrée(s) · Départ{' '}
                              {personalAcc.startElo} → Objectif {personalAcc.targetElo} Elo
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyAction === 'sync_personal'}
                            onClick={async () => {
                              setBusyAction('sync_personal');
                              try {
                                const res = await syncPersonalAccountFromChessCom(
                                  personalAcc,
                                  personalHistory
                                );
                                if (res.success) {
                                  onShowMessage(
                                    `Profil @${personalAcc.chessUsername} synchronisé en direct.`,
                                    'success'
                                  );
                                } else {
                                  onShowMessage(res.error || 'Échec synchronisation.', 'warning');
                                }
                              } finally {
                                setBusyAction(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 font-bold disabled:opacity-50 whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                busyAction === 'sync_personal' ? 'animate-spin' : ''
                              }`}
                            />
                            <span>Sync Chess.com</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setConfirmUnlinkChess(false);
                              setConfirmResetPersonal(false);
                              setIsEditingChessLink((v) => !v);
                              setNewChessLinkInput(personalAcc.chessUsername || '');
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border font-bold whitespace-nowrap transition-colors ${
                              isEditingChessLink
                                ? 'border-[#facc15] bg-[#facc15]/15 text-[#facc15]'
                                : 'border-neutral-700 bg-[#07090e] hover:bg-neutral-900 text-neutral-200'
                            }`}
                          >
                            <ArrowLeftRight className="h-3.5 w-3.5" />
                            <span>Changer de compte</span>
                          </button>

                          {!confirmUnlinkChess ? (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmResetPersonal(false);
                                setIsEditingChessLink(false);
                                setConfirmUnlinkChess(true);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-bold whitespace-nowrap"
                            >
                              <Unlink className="h-3.5 w-3.5" />
                              <span>Délier Chess.com</span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyAction === 'unlink_chess'}
                                onClick={async () => {
                                  const prevUsername = personalAcc.chessUsername;
                                  setBusyAction('unlink_chess');
                                  try {
                                    await unlinkChessUsernameFromAccount(account.uid, personalAcc);
                                    setConfirmUnlinkChess(false);
                                    onShowMessage(
                                      `@${prevUsername} délié : ce compte Chess.com peut maintenant être utilisé par un autre compte.`,
                                      'info'
                                    );
                                  } catch (err: any) {
                                    onShowMessage(
                                      err?.message || 'Erreur lors du déliage.',
                                      'warning'
                                    );
                                  } finally {
                                    setBusyAction(null);
                                  }
                                }}
                                className="px-3 py-2 rounded-xl bg-amber-500 text-black font-bold disabled:opacity-50"
                              >
                                {busyAction === 'unlink_chess' ? 'Déliage...' : 'Confirmer délier'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmUnlinkChess(false)}
                                className="px-2.5 py-2 rounded-xl border border-neutral-700 text-neutral-300"
                              >
                                Annuler
                              </button>
                            </div>
                          )}

                          {!confirmResetPersonal ? (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmUnlinkChess(false);
                                setIsEditingChessLink(false);
                                setConfirmResetPersonal(true);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-bold whitespace-nowrap"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Réinitialiser</span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyAction === 'reset_personal'}
                                onClick={async () => {
                                  setBusyAction('reset_personal');
                                  try {
                                    await resetPersonalAccountFirestore(account.uid);
                                    setConfirmResetPersonal(false);
                                    onShowMessage(
                                      'Espace personnel réinitialisé : l’utilisateur repassera par l’assistant.',
                                      'info'
                                    );
                                  } finally {
                                    setBusyAction(null);
                                  }
                                }}
                                className="px-3 py-2 rounded-xl bg-rose-500 text-white font-bold"
                              >
                                Confirmer
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmResetPersonal(false)}
                                className="px-2.5 py-2 rounded-xl border border-neutral-700 text-neutral-300"
                              >
                                Annuler
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Inline Switch Chess.com Account Panel */}
                      {isEditingChessLink && (
                        <div className="rounded-xl border border-[#facc15]/35 bg-[#07090e] p-3.5 space-y-3 animate-in fade-in duration-150">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#facc15] flex items-center gap-1.5">
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                              <span>Remplacer le compte Chess.com lié (libère @{personalAcc.chessUsername})</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setIsEditingChessLink(false)}
                              className="text-[11px] text-neutral-400 hover:text-white"
                            >
                              Fermer
                            </button>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2.5">
                            <input
                              type="text"
                              value={newChessLinkInput}
                              onChange={(e) => setNewChessLinkInput(e.target.value)}
                              placeholder="Nouveau pseudo Chess.com disponible..."
                              className="flex-1 rounded-xl border border-neutral-700 bg-[#0b0e14] px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:border-[#facc15] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={
                                busyAction === 'switch_chess_account' ||
                                !newChessLinkInput.trim() ||
                                sanitizeChessUsername(newChessLinkInput) === personalAcc.chessUsername
                              }
                              onClick={async () => {
                                setBusyAction('switch_chess_account');
                                try {
                                  const switched = await adminSwitchPersonalChessAccount({
                                    targetUid: account.uid,
                                    currentAccount: personalAcc,
                                    newChessUsername: newChessLinkInput,
                                    syncRatingsToGoals: syncStartEloOnSwitch,
                                  });
                                  setIsEditingChessLink(false);
                                  setNewChessLinkInput('');
                                  onShowMessage(
                                    `Compte Chess.com remplacé par @${switched.account.chessUsername} (${switched.account.bestRating} Elo).`,
                                    'success'
                                  );
                                } catch (err: any) {
                                  onShowMessage(
                                    err?.message || 'Impossible de remplacer le compte Chess.com.',
                                    'warning'
                                  );
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black font-extrabold disabled:opacity-50 whitespace-nowrap"
                            >
                              <Search className="h-3.5 w-3.5" />
                              <span>
                                {busyAction === 'switch_chess_account'
                                  ? 'Vérification...'
                                  : 'Vérifier & Remplacer'}
                              </span>
                            </button>
                          </div>
                          <label className="inline-flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={syncStartEloOnSwitch}
                              onChange={(e) => setSyncStartEloOnSwitch(e.target.checked)}
                              className="rounded border-neutral-700 bg-[#0b0e14] accent-[#facc15]"
                            />
                            <span>
                              Mettre aussi à jour l&apos;Elo de départ selon la cote actuelle du nouveau compte
                            </span>
                          </label>
                        </div>
                      )}
                    </div>

                    {/* Editable Full User Parameters Card */}
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setBusyAction('save_personal_goals');
                        try {
                          await updatePersonalAccountSettings(account.uid, personalAcc, {
                            platform: draftPlatform,
                            selectedMode: draftGoalMode,
                            startElo: Math.max(0, Math.min(4000, Number(draftStartElo) || 0)),
                            targetElo: Math.max(100, Math.min(4000, Number(draftTargetElo) || 2000)),
                            startDate: draftStartDate || personalAcc.startDate,
                            targetDate: `${draftTargetDate || personalAcc.targetDate.slice(0, 10)}T23:59:59`,
                            milestoneStep: sanitizeMilestoneStep(draftMilestoneStep),
                            trajectoryModel: draftTrajectoryModel,
                            autoSyncMinutes: Math.max(0, Math.min(1440, Number(draftAutoSyncMinutes) || 0)),
                            onboardingCompleted: draftOnboardingCompleted,
                          });
                          onShowMessage(
                            `Tous les paramètres Elo ont été mis à jour pour @${personalAcc.chessUsername}.`,
                            'success'
                          );
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="rounded-2xl border border-neutral-800 bg-[#101622] p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-800/80">
                        <div>
                          <h3 className="text-sm font-bold text-white flex items-center gap-2">
                            <Target className="h-4 w-4 text-[#facc15]" />
                            <span>Paramètres complets de l&apos;utilisateur</span>
                          </h3>
                          <p className="text-[11px] text-neutral-400 mt-0.5">
                            L&apos;administrateur peut modifier tous les réglages Elo, paliers, trajectoire et fréquence de synchro.
                          </p>
                        </div>
                        <button
                          type="submit"
                          disabled={busyAction === 'save_personal_goals'}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black font-extrabold disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>
                            {busyAction === 'save_personal_goals'
                              ? 'Enregistrement...'
                              : 'Enregistrer tous les paramètres'}
                          </span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Plateforme liée
                          </label>
                          <select
                            value={draftPlatform}
                            onChange={(e) => setDraftPlatform(e.target.value as ChessPlatform)}
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white focus:border-[#facc15] focus:outline-none"
                          >
                            <option value="chesscom">Chess.com</option>
                            <option value="lichess" disabled>
                              Lichess (bientôt)
                            </option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Cadence prioritaire
                          </label>
                          <select
                            value={draftGoalMode}
                            onChange={(e) =>
                              setDraftGoalMode(e.target.value as 'auto' | GameMode)
                            }
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white focus:border-[#facc15] focus:outline-none"
                          >
                            <option value="rapid">Rapide</option>
                            <option value="blitz">Blitz</option>
                            <option value="bullet">Bullet</option>
                            <option value="auto">Tous (Meilleur Elo)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Elo de départ
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={4000}
                            value={draftStartElo}
                            onChange={(e) => setDraftStartElo(Number(e.target.value))}
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white tabular-nums focus:border-[#facc15] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Objectif Elo final
                          </label>
                          <input
                            type="number"
                            min={100}
                            max={4000}
                            value={draftTargetElo}
                            onChange={(e) => setDraftTargetElo(Number(e.target.value))}
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white tabular-nums focus:border-[#facc15] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Date de début
                          </label>
                          <input
                            type="date"
                            value={draftStartDate}
                            onChange={(e) => setDraftStartDate(e.target.value)}
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white focus:border-[#facc15] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Date d&apos;échéance
                          </label>
                          <input
                            type="date"
                            value={draftTargetDate}
                            onChange={(e) => setDraftTargetDate(e.target.value)}
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white focus:border-[#facc15] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Modèle de trajectoire
                          </label>
                          <select
                            value={draftTrajectoryModel}
                            onChange={(e) =>
                              setDraftTrajectoryModel(e.target.value as TrajectoryModel)
                            }
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white focus:border-[#facc15] focus:outline-none"
                          >
                            <option value="linear">Linéaire (Recommandé)</option>
                            <option value="milestones">Paliers Mensuels</option>
                            <option value="custom">Personnalisé</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-400 mb-1">
                            Synchronisation auto
                          </label>
                          <select
                            value={draftAutoSyncMinutes}
                            onChange={(e) => setDraftAutoSyncMinutes(Number(e.target.value))}
                            className="w-full rounded-xl border border-neutral-800 bg-[#07090e] px-2.5 py-2 text-xs text-white focus:border-[#facc15] focus:outline-none"
                          >
                            <option value={0}>Manuelle uniquement</option>
                            <option value={5}>Toutes les 5 min</option>
                            <option value={10}>Toutes les 10 min</option>
                            <option value={15}>Toutes les 15 min</option>
                            <option value={30}>Toutes les 30 min</option>
                            <option value={60}>Toutes les heures</option>
                          </select>
                        </div>
                      </div>

                      {/* Milestone Step (Palier Elo) + Onboarding status */}
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 pt-1">
                        <div className="lg:col-span-2 rounded-xl border border-neutral-800 bg-[#07090e] p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-[11px] font-bold text-neutral-200 flex items-center gap-1.5">
                              <Milestone className="h-3.5 w-3.5 text-sky-400" />
                              <span>Nombre de palier Elo (ex: 50 en 50, 100 en 100)</span>
                            </label>
                            <span className="text-[11px] font-mono text-sky-300 font-bold">
                              Tous les {sanitizeMilestoneStep(draftMilestoneStep)} Elo
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[25, 50, 100, 150, 200, 250].map((stepPreset) => (
                              <button
                                key={stepPreset}
                                type="button"
                                onClick={() => setDraftMilestoneStep(stepPreset)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors ${
                                  draftMilestoneStep === stepPreset
                                    ? 'bg-[#facc15] text-black'
                                    : 'border border-neutral-800 bg-[#101622] text-neutral-300 hover:border-neutral-700'
                                }`}
                              >
                                {stepPreset}
                              </button>
                            ))}
                            <div className="flex items-center gap-1.5 ml-auto">
                              <span className="text-[11px] text-neutral-400">Libre :</span>
                              <input
                                type="number"
                                min={10}
                                max={1000}
                                step={5}
                                value={draftMilestoneStep}
                                onChange={(e) => setDraftMilestoneStep(Number(e.target.value) || 100)}
                                className="w-20 rounded-lg border border-neutral-700 bg-[#0b0e14] px-2.5 py-1 text-xs font-mono text-white tabular-nums focus:border-[#facc15] focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-800 bg-[#07090e] p-3 flex flex-col justify-between gap-2">
                          <span className="text-[11px] font-bold text-neutral-200">
                            Statut Assistant Bienvenue
                          </span>
                          <button
                            type="button"
                            onClick={() => setDraftOnboardingCompleted((v) => !v)}
                            className={`w-full px-3 py-2 rounded-lg border text-xs font-bold transition-colors ${
                              draftOnboardingCompleted
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {draftOnboardingCompleted
                              ? 'Assistant terminé (Accès direct)'
                              : 'Relancer l’assistant à la connexion'}
                          </button>
                        </div>
                      </div>
                    </form>

                    {/* Full SyncLog identical to Admin's own Journal Sync */}
                    <div className="rounded-2xl border border-neutral-800 bg-[#07090e] p-3 sm:p-4">
                      <SyncLog
                        history={personalHistory}
                        username={personalAcc.chessUsername}
                        startDateStr={personalAcc.startDate}
                        isAdmin={true}
                        allowDirectEdit={true}
                        skipLocalStorage={true}
                        hideCloudTelemetry={true}
                        hidePurgeButton={true}
                        allowDeleteDay={true}
                        allowCustomDateAdd={true}
                        onHistoryUpdate={(updated) => {
                          void savePersonalSyncHistoryExact(
                            account.uid,
                            personalAcc,
                            updated
                          ).catch((err: any) => {
                            onShowMessage(
                              err?.message || 'Erreur lors de la sauvegarde du relevé.',
                              'warning'
                            );
                          });
                        }}
                        onShowMessage={onShowMessage}
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
