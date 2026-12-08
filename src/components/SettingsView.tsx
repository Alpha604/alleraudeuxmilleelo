/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Crown,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileJson,
  Flame,
  Globe,
  History,
  KeyRound,
  Layers,
  Lock,
  Milestone,
  Moon,
  MousePointerClick,
  Palette,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  User,
  Wifi,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  AppSettings,
  AppTheme,
  BannedWordsPolicyMode,
  GameMode,
  PlatformFeatureConfig,
  ReleaseCategory,
  SiteColorPreferences,
  SiteReleaseEntry,
  SyncRecord,
  TrajectoryModel,
} from '../types/chess';
import {
  DEFAULT_SETTINGS,
  getEffectiveReleaseHistory,
  getStoredSyncHistory,
  normalizeReleaseCategory,
  normalizeSiteVersion,
  OFFICIAL_DAILY_RECORDS,
} from '../utils/storage';
import {
  applySiteColorPreferences,
  DEFAULT_SITE_COLORS,
  normalizeSiteColorPreferences,
  SITE_COLOR_PRESETS,
} from '../utils/themeColors';
import { CONTEXT_ACTION_EVENT, ContextActionDetail } from '../utils/contextActions';
import { FirebaseErrorBoundary } from './FirebaseErrorBoundary';
import { FirebaseSettingsPanel } from './FirebaseSettingsPanel';
import { SecurePurgeModal } from './SecurePurgeModal';
import {
  addTrustedIp,
  getClientIp,
  getTrustedIps,
  removeTrustedIp,
  setTrustedIps,
} from '../utils/security';
import {
  fetchJsonBinStatus,
  formatJsonBinTimestamp,
  JSONBIN_TEMPORARILY_DISABLED,
  JsonBinStatusInfo,
  pullFromJsonBin,
  saveJsonBinConfig,
  syncNowToJsonBin,
} from '../utils/cloudSync';
import { MobileNotificationPrefs } from '../utils/notifications';
import { LiquidGlassDurationSlider } from './LiquidGlassDurationSlider';
import {
  isAccountCreationCurrentlyBlocked,
  MAX_BANNED_WORDS_COUNT,
  normalizeBannedWordsList,
  parseBannedWordsImportPayload,
  PlatformConfigPatch,
} from '../utils/personalAccounts';
import { findBannedWordsInText } from '../utils/messaging';
import { formatParisTimestamp, formatSuspensionRemaining } from '../utils/avatarPresets';
import { DEFAULT_MILESTONE_STEP, sanitizeMilestoneStep } from '../utils/eloEngine';

type SettingsSection = 'preferences' | 'project' | 'updates' | 'security' | 'cloud' | 'firebase';

const SITE_BG_SWATCHES = [
  '#080b11',
  '#0e131d',
  '#090d16',
  '#111827',
  '#071318',
  '#13111c',
  '#16110d',
  '#141923',
];

const ACCENT_CHART_SWATCHES = [
  '#facc15',
  '#38bdf8',
  '#34d399',
  '#818cf8',
  '#f43f5e',
  '#fb923c',
  '#22d3ee',
  '#a78bfa',
  '#f8fafc',
  '#94a3b8',
  '#334155',
  '#1e293b',
];

interface ColorPickerFieldProps {
  label: string;
  value: string;
  swatches: string[];
  compact?: boolean;
  onChange: (nextHex: string) => void;
}

const ColorPickerField: React.FC<ColorPickerFieldProps> = ({
  label,
  value,
  swatches,
  compact = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState(value);

  useEffect(() => {
    setHexDraft(value);
  }, [value]);

  const handleHexInput = (raw: string) => {
    const cleaned = raw.trim();
    setHexDraft(cleaned);
    if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
      onChange(cleaned.toLowerCase());
    }
  };

  const commitHexOnBlur = () => {
    let candidate = hexDraft.trim();
    if (!candidate.startsWith('#')) candidate = `#${candidate}`;
    if (/^#[0-9a-fA-F]{6}$/.test(candidate)) {
      const lower = candidate.toLowerCase();
      setHexDraft(lower);
      onChange(lower);
    } else {
      setHexDraft(value);
    }
  };

  return (
    <div className="rounded-xl bg-[#0e131d] border border-white/[0.07] hover:border-white/20 transition-colors">
      <div
        className={`flex items-center justify-between gap-2 ${
          compact ? 'px-2.5 py-2' : 'px-3 py-2'
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          <span
            className="h-5 w-5 rounded-md border border-white/25 shrink-0 shadow-inner"
            style={{ backgroundColor: value }}
          />
          <span
            className={`${
              compact ? 'text-[11px]' : 'text-xs'
            } text-slate-200 font-medium truncate`}
          >
            {label}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <input
            type="text"
            value={hexDraft.toUpperCase()}
            onChange={(e) => handleHexInput(e.target.value)}
            onBlur={commitHexOnBlur}
            maxLength={7}
            aria-label={`Code hex ${label}`}
            className="w-[70px] rounded-md border border-white/10 bg-[#080b11] px-1.5 py-1 text-[10px] font-mono text-slate-200 text-center focus:border-sky-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            title="Choisir une nuance"
            className="px-2 py-1 rounded-md border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] text-[10px] font-semibold text-slate-200 cursor-pointer"
          >
            {open ? 'OK' : 'Nuances'}
          </button>
        </div>
      </div>

      {open && (
        <div className="px-2.5 pb-2.5 pt-1.5 border-t border-white/[0.06] space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {swatches.map((hex) => {
              const selected = hex.toLowerCase() === value.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    onChange(hex);
                    setHexDraft(hex);
                  }}
                  title={hex.toUpperCase()}
                  className={`h-6 w-6 rounded-md border transition-transform hover:scale-110 cursor-pointer ${
                    selected
                      ? 'border-white ring-2 ring-white/40 scale-105'
                      : 'border-white/20'
                  }`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Couleur ${hex}`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-slate-400">
            <span>Sélecteur libre :</span>
            <input
              type="color"
              value={value}
              onChange={(e) => {
                onChange(e.target.value);
                setHexDraft(e.target.value);
              }}
              aria-label={`Sélecteur complet ${label}`}
              className="h-6 w-16 rounded cursor-pointer bg-transparent border border-white/15 p-0"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface SettingsViewProps {
  settings: AppSettings;
  syncHistory?: SyncRecord[];
  onSettingsUpdate: (updated: AppSettings) => void;
  onPreviewTheme?: (theme: AppTheme) => void;
  onPreviewColors?: (colors: SiteColorPreferences | null) => void;
  onShowMessage: (msg: string, type?: 'info' | 'success' | 'warning') => void;
  onPurgeAccountData?: () => void;
  onHistoryUpdate?: (history: SyncRecord[]) => void;
  isAdmin?: boolean;
  isIframe?: boolean;
  onOpenSecurityModal?: (title?: string) => void;
  onLockAdmin?: () => void;
  onPreviewReleasePopup?: () => void;
  notifPrefs?: MobileNotificationPrefs;
  onUpdateNotifPrefs?: (next: MobileNotificationPrefs) => void;
  platformConfig?: PlatformFeatureConfig;
  onSavePlatformConfig?: (patch: PlatformConfigPatch) => Promise<void>;
  isSavingPlatformConfig?: boolean;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  syncHistory,
  onSettingsUpdate,
  onPreviewColors,
  onShowMessage,
  onPurgeAccountData,
  onHistoryUpdate,
  isAdmin = false,
  isIframe = false,
  onOpenSecurityModal,
  onLockAdmin,
  onPreviewReleasePopup,
  notifPrefs,
  onUpdateNotifPrefs,
  platformConfig,
  onSavePlatformConfig,
  isSavingPlatformConfig = false,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSection>('preferences');
  const [form, setForm] = useState<AppSettings>(settings);
  const [isSaved, setIsSaved] = useState(false);
  const [secureModalOpen, setSecureModalOpen] = useState(false);
  const [secureModalAction, setSecureModalAction] = useState<'purge' | 'reset'>('purge');

  // Temporary account creation pause drafts
  const [pauseDurationMinutes, setPauseDurationMinutes] = useState<number>(60);
  const [pauseReasonInput, setPauseReasonInput] = useState<string>(
    () => platformConfig?.accountCreationPauseReason || ''
  );
  const [pauseTick, setPauseTick] = useState<number>(() => Date.now());

  useEffect(() => {
    if (platformConfig?.accountCreationPauseReason !== undefined) {
      setPauseReasonInput(platformConfig.accountCreationPauseReason);
    }
  }, [platformConfig?.accountCreationPauseReason]);

  useEffect(() => {
    if (!platformConfig?.accountCreationPaused || !platformConfig?.accountCreationPausedUntil) {
      return;
    }
    const id = window.setInterval(() => setPauseTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [platformConfig?.accountCreationPaused, platformConfig?.accountCreationPausedUntil]);

  // WhatsNews Banned Words / Abbreviations draft
  const [bannedWordsModeDraft, setBannedWordsModeDraft] = useState<BannedWordsPolicyMode>(
    () => platformConfig?.bannedWordsMode || 'warn'
  );
  const [bannedWordsDraft, setBannedWordsDraft] = useState<string[]>(
    () => platformConfig?.bannedWords || []
  );
  const [bannedWordInput, setBannedWordInput] = useState<string>('');
  const [showImportPanel, setShowImportPanel] = useState<boolean>(false);
  const [bannedImportText, setBannedImportText] = useState<string>('');
  const [bannedImportReplace, setBannedImportReplace] = useState<boolean>(false);
  const [bannedImportSummary, setBannedImportSummary] = useState<string | null>(null);
  const [bannedSearchFilter, setBannedSearchFilter] = useState<string>('');
  const [bannedTestInput, setBannedTestInput] = useState<string>('');
  const bannedFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (platformConfig) {
      setBannedWordsModeDraft(platformConfig.bannedWordsMode || 'warn');
      setBannedWordsDraft(platformConfig.bannedWords || []);
    }
  }, [platformConfig?.bannedWordsMode, platformConfig?.bannedWords]);

  const handleAddBannedWords = () => {
    const tokens = bannedWordInput
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    const merged = normalizeBannedWordsList([...bannedWordsDraft, ...tokens]);
    setBannedWordsDraft(merged);
    setBannedWordInput('');
  };

  const handleApplyImportedBannedWords = (rawPayload: string, replaceAll: boolean) => {
    const parsed = parseBannedWordsImportPayload(rawPayload);
    if (parsed.words.length === 0) {
      onShowMessage('Aucun mot valide détecté dans le texte ou fichier JSON fourni.', 'warning');
      return;
    }
    const nextList = replaceAll
      ? normalizeBannedWordsList(parsed.words)
      : normalizeBannedWordsList([...bannedWordsDraft, ...parsed.words]);
    setBannedWordsDraft(nextList);
    if (parsed.suggestedMode) {
      setBannedWordsModeDraft(parsed.suggestedMode);
    }
    const labelPrefix = parsed.filterName ? `"${parsed.filterName}" : ` : '';
    const summary = `${labelPrefix}${parsed.words.length} termes importés (${parsed.breakdown.blockedWords} mots, ${parsed.breakdown.abbreviations} abrév., ${parsed.breakdown.obfuscations} variantes) → ${nextList.length}/${MAX_BANNED_WORDS_COUNT} actifs.`;
    setBannedImportSummary(summary);
    setBannedImportText('');
    setShowImportPanel(false);
    onShowMessage(
      `${summary} Cliquez sur "Enregistrer la modération" pour appliquer.`,
      'success'
    );
  };

  const handleBannedFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (content.trim()) {
        handleApplyImportedBannedWords(content, bannedImportReplace);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Multiple Trusted IPs state
  const [trustedIps, setTrustedIpsState] = useState<string[]>(() => getTrustedIps());
  const [newIpInput, setNewIpInput] = useState<string>('');
  const [isDetectingIp, setIsDetectingIp] = useState<boolean>(false);
  const [ipMessage, setIpMessage] = useState<string>('');

  // JSONBin Cloud Cache state inside Settings
  const [jsonBinInfo, setJsonBinInfo] = useState<JsonBinStatusInfo | null>(null);
  const [binIdInput, setBinIdInput] = useState<string>('');
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [isSavingBin, setIsSavingBin] = useState<boolean>(false);
  const [binFeedback, setBinFeedback] = useState<{ message: string; isError?: boolean } | null>(null);
  const [isSyncingBin, setIsSyncingBin] = useState<boolean>(false);
  const [copiedBinJson, setCopiedBinJson] = useState<boolean>(false);

  // Release Publisher & History state
  const [versionInput, setVersionInput] = useState<string>(() => normalizeSiteVersion(settings.siteVersion));
  const [versionTitleInput, setVersionTitleInput] = useState<string>(
    () => settings.siteVersionTitle || ''
  );
  const [versionCategoryInput, setVersionCategoryInput] = useState<ReleaseCategory>(() =>
    normalizeReleaseCategory(settings.siteVersionCategory)
  );
  const [versionNoteInput, setVersionNoteInput] = useState<string>(() => settings.siteVersionNote || '');
  const [versionChangesInput, setVersionChangesInput] = useState<string[]>(() =>
    Array.isArray(settings.siteVersionChanges) ? settings.siteVersionChanges : []
  );
  const [newChangeBullet, setNewChangeBullet] = useState<string>('');
  const [forcePopupInput, setForcePopupInput] = useState<boolean>(true);
  const [editingReleaseId, setEditingReleaseId] = useState<string | null>(null);
  const lastSettingsJsonRef = useRef<string>(JSON.stringify(settings));

  useEffect(() => {
    const incomingJson = JSON.stringify(settings);
    if (incomingJson === lastSettingsJsonRef.current) return;
    lastSettingsJsonRef.current = incomingJson;

    setForm(settings);
    if (!editingReleaseId) {
      setVersionInput(normalizeSiteVersion(settings.siteVersion));
      setVersionTitleInput(settings.siteVersionTitle || '');
      setVersionCategoryInput(normalizeReleaseCategory(settings.siteVersionCategory));
      setVersionNoteInput(settings.siteVersionNote || '');
      setVersionChangesInput(
        Array.isArray(settings.siteVersionChanges) ? settings.siteVersionChanges : []
      );
    }
  }, [settings, editingReleaseId]);

  const activeColors = normalizeSiteColorPreferences(form.customColors);

  const handleUpdateCustomColors = (nextColors: SiteColorPreferences) => {
    const normalized = normalizeSiteColorPreferences(nextColors);
    setForm((prev) => ({
      ...prev,
      customColors: normalized,
    }));
    applySiteColorPreferences(normalized);
    onPreviewColors?.(normalized);
  };

  useEffect(() => {
    const onCtxAction = (e: Event) => {
      const detail = (e as CustomEvent<ContextActionDetail>).detail;
      if (!detail) return;
      if (detail.type === 'settings:switch-section') {
        const sec = detail.section as SettingsSection;
        if (['preferences', 'project', 'updates', 'security', 'cloud', 'firebase'].includes(sec)) {
          setActiveSection(sec);
        }
      } else if (detail.type === 'settings:save') {
        if (isIframe) return;
        if (!isAdmin) {
          onOpenSecurityModal?.('Enregistrement des paramètres');
          return;
        }
        const enforced: AppSettings = {
          ...form,
          milestoneStep: sanitizeMilestoneStep(form.milestoneStep),
          customColors: normalizeSiteColorPreferences(form.customColors),
          theme: 'dark',
        };
        setForm(enforced);
        onPreviewColors?.(null);
        onSettingsUpdate(enforced);
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 3000);
        onShowMessage('Paramètres enregistrés avec succès !', 'success');
      }
    };
    window.addEventListener(CONTEXT_ACTION_EVENT, onCtxAction);
    return () => window.removeEventListener(CONTEXT_ACTION_EVENT, onCtxAction);
  });

  useEffect(() => {
    let isMounted = true;
    fetchJsonBinStatus(form.username).then((data) => {
      if (isMounted && data) {
        setJsonBinInfo(data);
        if (data.binId) setBinIdInput(data.binId);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [form.username]);

  const handleSaveJsonBin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingBin(true);
    setBinFeedback(null);
    const res = await saveJsonBinConfig({
      binId: binIdInput.trim(),
      apiKey: apiKeyInput.trim(),
      enabled: true,
      username: form.username,
    });
    setIsSavingBin(false);
    if (res.success) {
      setBinFeedback({ message: 'Identifiants JSONBin validés et enregistrés avec succès !' });
      onShowMessage('Identifiants JSONBin enregistrés !', 'success');
      const updated = await fetchJsonBinStatus(form.username);
      if (updated) setJsonBinInfo(updated);
    } else {
      setBinFeedback({ message: res.lastError || 'Erreur lors de la configuration', isError: true });
      onShowMessage(res.lastError || 'Échec de connexion JSONBin', 'warning');
    }
  };

  const handleManualSyncToJsonBin = async () => {
    setIsSyncingBin(true);
    const res = await syncNowToJsonBin(form.username, true);
    setIsSyncingBin(false);
    if (res.success) {
      const tsLabel = formatJsonBinTimestamp(res.lastSyncTime || res.remoteUpdatedAt);
      if (res.history && onHistoryUpdate) {
        onHistoryUpdate(res.history);
      }
      if (res.skipped) {
        onShowMessage(`Quota préservé : JSONBin déjà à jour (MàJ : ${tsLabel})`, 'info');
      } else {
        onShowMessage(`Données & paramètres sauvegardés sur JSONBin (${tsLabel}) !`, 'success');
      }
      const updated = await fetchJsonBinStatus(form.username);
      if (updated) setJsonBinInfo(updated);
    } else {
      onShowMessage(res.error || 'Erreur lors de la synchronisation JSONBin', 'warning');
    }
  };

  const handlePullFromJsonBinNow = async () => {
    setIsSyncingBin(true);
    const res = await pullFromJsonBin(form.username);
    setIsSyncingBin(false);
    if (res.success && res.history) {
      if (onHistoryUpdate) onHistoryUpdate(res.history);
      const tsLabel = formatJsonBinTimestamp(res.remoteUpdatedAt || res.lastSyncTime);
      onShowMessage(`${res.history.length} relevés restaurés depuis JSONBin (MàJ : ${tsLabel}) !`, 'success');
      const updated = await fetchJsonBinStatus(form.username);
      if (updated) setJsonBinInfo(updated);
    } else {
      onShowMessage(res.error || 'Échec de lecture depuis JSONBin', 'warning');
    }
  };

  const handleCopyOfficialTemplate = async () => {
    const templateContent = jsonBinInfo?.template
      ? JSON.stringify(jsonBinInfo.template, null, 2)
      : JSON.stringify(
          {
            exportedAt: '2026-11-10T17:24:51.128Z',
            project: 'Road to 2000 Elo',
            username: form.username,
            version: '2.0',
            recordsCount: OFFICIAL_DAILY_RECORDS.length,
            records: OFFICIAL_DAILY_RECORDS,
          },
          null,
          2
        );

    try {
      await navigator.clipboard.writeText(templateContent);
      setCopiedBinJson(true);
      onShowMessage('Contenu JSON officiel copié dans le presse-papier !', 'success');
      setTimeout(() => setCopiedBinJson(false), 3000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = templateContent;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedBinJson(true);
      onShowMessage('Contenu JSON officiel copié dans le presse-papier !', 'success');
      setTimeout(() => setCopiedBinJson(false), 3000);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isIframe) {
      onShowMessage("Mode Iframe : modification des paramètres interdite.", 'warning');
      return;
    }
    if (!isAdmin) {
      if (onOpenSecurityModal) onOpenSecurityModal('Enregistrement des paramètres');
      return;
    }

    const isNewUser = form.username.trim().toLowerCase() !== settings.username.trim().toLowerCase();
    const enforcedSettings: AppSettings = {
      ...form,
      milestoneStep: sanitizeMilestoneStep(form.milestoneStep),
      customColors: normalizeSiteColorPreferences(form.customColors),
      theme: 'dark',
    };
    setForm(enforcedSettings);
    onPreviewColors?.(null);
    onSettingsUpdate(enforcedSettings);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 3000);
    if (!isNewUser) {
      onShowMessage('Paramètres enregistrés avec succès ! Tous les calculs ont été mis à jour.', 'success');
    }
  };

  const handleBumpSemver = (part: 'patch' | 'minor' | 'major') => {
    const clean = normalizeSiteVersion(versionInput);
    const nums = clean.split('.').map((n) => parseInt(n.replace(/\D/g, ''), 10));
    const major = Number.isFinite(nums[0]) ? nums[0] : 1;
    const minor = Number.isFinite(nums[1]) ? nums[1] : 0;
    const patch = Number.isFinite(nums[2]) ? nums[2] : 0;

    if (part === 'major') {
      setVersionInput(`${major + 1}.0.0`);
      setVersionCategoryInput('major');
    } else if (part === 'minor') {
      setVersionInput(`${major}.${minor + 1}.0`);
      setVersionCategoryInput('feature');
    } else {
      setVersionInput(`${major}.${minor}.${patch + 1}`);
      setVersionCategoryInput('fix');
    }
  };

  const handleAddChangeBullet = () => {
    const clean = newChangeBullet.trim().slice(0, 220);
    if (!clean) return;
    if (versionChangesInput.length >= 20) {
      onShowMessage('Maximum 20 points détaillés par version.', 'warning');
      return;
    }
    setVersionChangesInput((prev) => [...prev, clean]);
    setNewChangeBullet('');
  };

  const handleRemoveChangeBullet = (index: number) => {
    setVersionChangesInput((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateChangeBullet = (index: number, value: string) => {
    setVersionChangesInput((prev) =>
      prev.map((item, idx) => (idx === index ? value.slice(0, 220) : item))
    );
  };

  const handleLoadReleaseForEdit = (entry: SiteReleaseEntry) => {
    setEditingReleaseId(entry.id);
    setVersionInput(normalizeSiteVersion(entry.version));
    setVersionTitleInput(entry.title || '');
    setVersionCategoryInput(normalizeReleaseCategory(entry.category));
    setVersionNoteInput(entry.summary || '');
    setVersionChangesInput(Array.isArray(entry.changes) ? entry.changes : []);
    setForcePopupInput(entry.forcePopup !== false);
  };

  const handleCancelEditRelease = () => {
    setEditingReleaseId(null);
    setVersionInput(normalizeSiteVersion(form.siteVersion));
    setVersionTitleInput(form.siteVersionTitle || '');
    setVersionCategoryInput(normalizeReleaseCategory(form.siteVersionCategory));
    setVersionNoteInput(form.siteVersionNote || '');
    setVersionChangesInput(Array.isArray(form.siteVersionChanges) ? form.siteVersionChanges : []);
    setForcePopupInput(true);
  };

  const handleDeleteReleaseFromHistory = (id: string) => {
    if (isIframe) return;
    if (!isAdmin) {
      if (onOpenSecurityModal) onOpenSecurityModal('Suppression d’une entrée d’historique');
      return;
    }

    const currentHistory = getEffectiveReleaseHistory(form);
    if (currentHistory.length <= 1) {
      onShowMessage('Impossible de supprimer la seule version active.', 'warning');
      return;
    }

    const filtered = currentHistory.filter((entry) => entry.id !== id);
    const newest = filtered[0];

    const updatedSettings: AppSettings = {
      ...form,
      siteVersion: newest.version,
      siteVersionTitle: newest.title,
      siteVersionCategory: newest.category,
      siteVersionNote: newest.summary,
      siteVersionChanges: newest.changes,
      siteVersionUpdatedAt: newest.publishedAt,
      siteVersionHistory: filtered,
    };

    if (editingReleaseId === id) {
      setEditingReleaseId(null);
    }

    setForm(updatedSettings);
    onSettingsUpdate(updatedSettings);
    onShowMessage('Entrée retirée de l’historique des versions.', 'info');
  };

  const handlePublishSiteUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (isIframe) {
      onShowMessage('Mode Iframe : modification de la version interdite.', 'warning');
      return;
    }
    if (!isAdmin) {
      if (onOpenSecurityModal) onOpenSecurityModal('Publication de mise à jour du site');
      return;
    }

    const nextVersion = normalizeSiteVersion(versionInput);
    const nextTitle = versionTitleInput.trim().slice(0, 120) || `Mise à jour v${nextVersion}`;
    const nextSummary = versionNoteInput.trim().slice(0, 600);
    const pendingBullet = newChangeBullet.trim().slice(0, 220);
    const finalChanges = [
      ...versionChangesInput.map((c) => c.trim().slice(0, 220)).filter(Boolean),
      ...(pendingBullet ? [pendingBullet] : []),
    ].slice(0, 20);

    const existingHistory = getEffectiveReleaseHistory(form);
    const nowIso = new Date().toISOString();

    let nextHistory: SiteReleaseEntry[];
    if (editingReleaseId) {
      const existingItem = existingHistory.find((r) => r.id === editingReleaseId);
      const updatedEntry: SiteReleaseEntry = {
        id: editingReleaseId,
        version: nextVersion,
        title: nextTitle,
        category: versionCategoryInput,
        summary: nextSummary,
        changes: finalChanges,
        publishedAt: existingItem?.publishedAt || nowIso,
        forcePopup: forcePopupInput,
      };
      nextHistory = existingHistory.map((item) =>
        item.id === editingReleaseId ? updatedEntry : item
      );
    } else {
      const newEntry: SiteReleaseEntry = {
        id: `rel_${nextVersion}_${Date.now()}`,
        version: nextVersion,
        title: nextTitle,
        category: versionCategoryInput,
        summary: nextSummary,
        changes: finalChanges,
        publishedAt: nowIso,
        forcePopup: forcePopupInput,
      };
      nextHistory = [newEntry, ...existingHistory].slice(0, 25);
    }

    const newest = nextHistory[0];
    const updatedSettings: AppSettings = {
      ...form,
      siteVersion: newest.version,
      siteVersionTitle: newest.title,
      siteVersionCategory: newest.category,
      siteVersionNote: newest.summary,
      siteVersionChanges: newest.changes,
      siteVersionUpdatedAt: newest.publishedAt,
      siteVersionHistory: nextHistory,
    };

    setEditingReleaseId(null);
    setNewChangeBullet('');
    setForm(updatedSettings);
    setVersionInput(newest.version);
    setVersionTitleInput(newest.title);
    setVersionCategoryInput(newest.category);
    setVersionNoteInput(newest.summary);
    setVersionChangesInput(newest.changes);
    onSettingsUpdate(updatedSettings);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 3000);
    onShowMessage(`Version v${newest.version} publiée dans l’historique et le pied de page !`, 'success');
  };

  const handleReset = () => {
    if (isIframe) return;
    setSecureModalAction('reset');
    setSecureModalOpen(true);
  };

  const handleInitiatePurge = () => {
    if (isIframe) return;
    setSecureModalAction('purge');
    setSecureModalOpen(true);
  };

  const handleExecuteSecureAction = () => {
    if (secureModalAction === 'reset') {
      const resetSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        theme: 'dark',
        customColors: { ...DEFAULT_SITE_COLORS },
      };
      setForm(resetSettings);
      applySiteColorPreferences(DEFAULT_SITE_COLORS);
      onPreviewColors?.(null);
      onSettingsUpdate(resetSettings);
      onShowMessage('Paramètres réinitialisés avec succès aux valeurs officielles après double validation A2F.', 'success');
    } else {
      if (onPurgeAccountData) {
        onPurgeAccountData();
      }
      onShowMessage(`Cache de @${form.username} purgé avec succès après double validation A2F.`, 'success');
    }
  };

  const handleDetectCurrentIp = async () => {
    setIsDetectingIp(true);
    setIpMessage('');
    try {
      const ip = await getClientIp();
      if (ip) {
        setNewIpInput(ip);
        setIpMessage(`Adresse IP détectée : ${ip}`);
      } else {
        setIpMessage('Impossible de détecter automatiquement votre IP.');
      }
    } catch {
      setIpMessage('Erreur lors de la détection de l\'adresse IP.');
    } finally {
      setIsDetectingIp(false);
    }
  };

  const handleAddTrustedIp = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanIp = newIpInput.trim();
    if (cleanIp.length < 7) {
      setIpMessage('Veuillez entrer une adresse IP valide (ex: 82.64.12.34).');
      return;
    }
    const ok = addTrustedIp(cleanIp);
    if (ok) {
      const updated = getTrustedIps();
      setTrustedIpsState(updated);
      setNewIpInput('');
      setIpMessage(`IP ${cleanIp} ajoutée à la liste de confiance !`);
      onShowMessage(`IP ${cleanIp} ajoutée`, 'success');
      setTimeout(() => setIpMessage(''), 4000);
    } else {
      setIpMessage('Format d\'IP invalide.');
    }
  };

  const handleRemoveTrustedIp = (ipToRemove: string) => {
    removeTrustedIp(ipToRemove);
    const updated = getTrustedIps();
    setTrustedIpsState(updated);
    setIpMessage(`IP ${ipToRemove} retirée.`);
    onShowMessage(`IP ${ipToRemove} retirée.`, 'info');
    setTimeout(() => setIpMessage(''), 3000);
  };

  const handleClearAllTrustedIps = () => {
    setTrustedIps([]);
    setTrustedIpsState([]);
    setIpMessage('Toutes les adresses IP de confiance ont été supprimées.');
    onShowMessage('Toutes les adresses IP de confiance ont été supprimées.', 'info');
    setTimeout(() => setIpMessage(''), 3000);
  };

  // If in Iframe: show strictly read-only banner
  if (isIframe) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="rounded-2xl border border-sky-400/30 bg-sky-400/[0.06] p-8 text-center space-y-3">
          <Lock className="h-10 w-10 text-sky-400 mx-auto" />
          <h3 className="text-base font-semibold text-sky-300">Mode Iframe Sécurisé (Lecture Seule)</h3>
          <p className="text-xs text-slate-300 max-w-xl mx-auto leading-relaxed">
            Cette intégration fonctionne en mode consultation restreinte. La modification des paramètres, le changement de pseudo, l'effacement de données et les synchronisations manuelles sont formellement bloqués dans un contexte iframe.
          </p>
        </div>
      </div>
    );
  }

  // If not authenticated as Admin: prompt 2FA unlock
  if (!isAdmin) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="rounded-2xl border border-white/[0.1] bg-[#0e131d] p-8 text-center space-y-5 shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-400/10 text-sky-400">
            <Lock className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-semibold text-white">Espace Paramètres Verrouillé (2FA)</h3>
            <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
              Pour des raisons de sécurité, la modification de la configuration du projet nécessite une authentification à deux facteurs avec votre smartphone.
            </p>
          </div>
          <button
            onClick={() => onOpenSecurityModal && onOpenSecurityModal('Accès aux Paramètres')}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#080b11] px-6 py-3 text-xs font-bold transition-all"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Déverrouiller avec Microsoft / Google Authenticator (2FA)</span>
          </button>
        </div>
      </div>
    );
  }

  const handleSelectPreset = (presetId: string) => {
    const found = SITE_COLOR_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const normalized = normalizeSiteColorPreferences({ ...found.colors });
    const nextSettings: AppSettings = {
      ...form,
      milestoneStep: sanitizeMilestoneStep(form.milestoneStep),
      customColors: normalized,
      theme: 'dark',
    };
    setForm(nextSettings);
    applySiteColorPreferences(normalized);

    if (isAdmin && !isIframe) {
      lastSettingsJsonRef.current = JSON.stringify(nextSettings);
      onPreviewColors?.(null);
      onSettingsUpdate(nextSettings);
      onShowMessage(`Palette "${found.name}" appliquée et enregistrée.`, 'success');
    } else {
      onPreviewColors?.(normalized);
      onShowMessage(`Palette "${found.name}" appliquée en aperçu.`, 'info');
    }
  };

  const handleResetColorsOnly = () => {
    const normalized = normalizeSiteColorPreferences({ ...DEFAULT_SITE_COLORS });
    handleUpdateCustomColors(normalized);
    if (isAdmin && !isIframe) {
      const nextSettings: AppSettings = {
        ...form,
        milestoneStep: sanitizeMilestoneStep(form.milestoneStep),
        customColors: normalized,
        theme: 'dark',
      };
      lastSettingsJsonRef.current = JSON.stringify(nextSettings);
      onPreviewColors?.(null);
      onSettingsUpdate(nextSettings);
      onShowMessage('Couleurs par défaut restaurées et enregistrées.', 'success');
    } else {
      onShowMessage('Couleurs par défaut restaurées en aperçu.', 'info');
    }
  };

  const sectionTabs: {
    id: SettingsSection;
    label: string;
    icon: React.ReactNode;
    desktopOnly?: boolean;
  }[] = [
    { id: 'preferences', label: 'Préférences', icon: <Palette className="h-3.5 w-3.5" /> },
    { id: 'project', label: 'Projet & Calcul', icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: 'updates', label: 'Mise à jour', icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: 'security', label: 'Sécurité & IPs', icon: <ShieldCheck className="h-3.5 w-3.5" /> },
    { id: 'cloud', label: 'Cloud & Purge', icon: <Cloud className="h-3.5 w-3.5" /> },
    {
      id: 'firebase',
      label: 'Paramètre Firebase',
      icon: <Flame className="h-3.5 w-3.5" />,
      desktopOnly: true,
    },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2 flex-wrap">
            <SettingsIcon className="h-5 w-5 text-sky-400" style={{ color: activeColors.accentColor }} />
            <span>Paramètres Du Projet</span>
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
              <ShieldCheck className="h-3 w-3" />
              <span>Admin 2FA</span>
            </span>
          </h2>
          <p className="text-xs text-slate-400 hidden sm:block">
            Sélectionnez une catégorie ci-dessous pour configurer vos préférences, couleurs, objectifs, sécurité ou cloud.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {onLockAdmin && (
            <button
              onClick={onLockAdmin}
              className="flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
              title="Verrouiller la session d'administration"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Verrouiller</span>
            </button>
          )}

          <button
            onClick={handleReset}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Réinitialiser</span>
          </button>
        </div>
      </div>

      {/* Selectable Multi-Section Tab Strip */}
      <div
        style={{ backgroundColor: 'var(--app-bg-card)' }}
        className="flex flex-nowrap items-center gap-1.5 p-1.5 rounded-2xl border border-white/[0.08] bg-[#0e131d] overflow-x-auto scrollbar-none"
      >
        {sectionTabs.map((sec) => {
          const isActive = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              style={isActive ? { backgroundColor: activeColors.accentColor, color: '#080b11' } : undefined}
              className={`${
                sec.desktopOnly ? 'hidden sm:flex' : 'flex'
              } items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                isActive
                  ? 'font-bold shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              {sec.icon}
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION: PRÉFÉRENCES (Couleurs Site & Graphique + Notifications) */}
      {activeSection === 'preferences' && (
        <form onSubmit={handleSubmit} className="space-y-5 animate-in fade-in duration-150">
          {/* Interactive Color Customization Studio */}
          <div
            style={{ backgroundColor: 'var(--app-bg-card)' }}
            className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-4 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
              <div
                className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider"
                style={{ color: activeColors.accentColor }}
              >
                <Palette className="h-4 w-4" />
                <span>Couleurs Du Site &amp; Du Graphique</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-white/[0.05] border border-white/10 text-[11px] font-mono text-slate-300">
                  {SITE_COLOR_PRESETS.find((p) => p.id === activeColors.presetId)?.name || 'Personnalisé'}
                </span>
                <button
                  type="button"
                  onClick={handleResetColorsOnly}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/10 bg-[#080b11] hover:bg-white/[0.06] text-[11px] font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Par défaut</span>
                </button>
              </div>
            </div>

            {/* Curated Color Presets */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Palettes prêtes à l&apos;emploi
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {SITE_COLOR_PRESETS.map((preset) => {
                  const isCurrent = activeColors.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      style={
                        isCurrent
                          ? {
                              borderColor: preset.colors.accentColor,
                              backgroundColor: `${preset.colors.accentColor}14`,
                            }
                          : undefined
                      }
                      className={`flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        isCurrent
                          ? 'ring-1 ring-white/20'
                          : 'border-white/[0.08] bg-[#080b11] hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="h-9 w-9 rounded-lg border border-white/15 shrink-0 flex items-center justify-center gap-0.5 p-1"
                          style={{ backgroundColor: preset.colors.bgPrimary }}
                        >
                          <span
                            className="h-full w-1.5 rounded-sm"
                            style={{ backgroundColor: preset.colors.bgCard }}
                          />
                          <span
                            className="h-full w-2.5 rounded-sm"
                            style={{ backgroundColor: preset.colors.accentColor }}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{preset.name}</div>
                          <div className="text-[10px] text-slate-400 truncate">{preset.description}</div>
                        </div>
                      </div>
                      {isCurrent && (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0"
                          style={{ color: preset.colors.accentColor }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Mini Preview (Site Card + Recharts Curves) */}
            <div
              className="rounded-xl border border-white/10 p-3.5 sm:p-4 space-y-3"
              style={{ backgroundColor: activeColors.bgPrimary }}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5" style={{ color: activeColors.accentColor }} />
                  <span>Aperçu en direct</span>
                </span>
                <span
                  className="px-2 py-0.5 rounded-md text-[10px] font-extrabold text-[#080b11]"
                  style={{ backgroundColor: activeColors.accentColor }}
                >
                  Bouton Accent
                </span>
              </div>

              <div
                className="rounded-xl border border-white/10 p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                style={{ backgroundColor: activeColors.bgCard }}
              >
                <div className="md:col-span-5 space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-slate-400">
                    Carte &amp; Indicateurs
                  </div>
                  <div className="text-xl font-mono font-extrabold text-white">
                    1 642{' '}
                    <span className="text-xs font-bold" style={{ color: activeColors.accentColor }}>
                      Elo
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                    <span style={{ color: activeColors.chartAheadColor }}>+14 j Avance</span>
                    <span className="text-slate-600">·</span>
                    <span style={{ color: activeColors.chartBehindColor }}>-5 j Retard</span>
                  </div>
                </div>

                <div className="md:col-span-7 h-20 w-full rounded-lg border border-white/[0.06] px-2 py-1" style={{ backgroundColor: activeColors.bgPrimary }}>
                  <svg viewBox="0 0 240 60" className="w-full h-full overflow-visible">
                    <line x1="0" y1="15" x2="240" y2="15" stroke={activeColors.chartGridColor} strokeDasharray="3 3" strokeWidth="1" />
                    <line x1="0" y1="35" x2="240" y2="35" stroke={activeColors.chartGridColor} strokeDasharray="3 3" strokeWidth="1" />
                    <line x1="0" y1="52" x2="240" y2="52" stroke={activeColors.chartGridColor} strokeDasharray="3 3" strokeWidth="1" />
                    <line x1="178" y1="4" x2="178" y2="56" stroke={activeColors.chartAheadColor} strokeDasharray="3 3" strokeWidth="1.5" />
                    <path d="M 6 50 L 234 10" fill="none" stroke={activeColors.chartTargetColor} strokeOpacity="0.8" strokeDasharray="4 4" strokeWidth="1.5" />
                    <path d="M 6 44 Q 65 40, 105 32 T 178 24 T 234 14" fill="none" stroke={activeColors.chartPuzzlesColor} strokeDasharray="3 2" strokeWidth="1.6" />
                    <path d="M 6 48 Q 55 34, 98 36 T 178 18 T 234 16" fill="none" stroke={activeColors.chartRealColor} strokeWidth="2.4" strokeLinecap="round" />
                    <circle cx="178" cy="18" r="3" fill={activeColors.chartRealColor} />
                  </svg>
                </div>
              </div>
            </div>

            {/* Granular Site & Chart Color Pickers */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Site Colors */}
              <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 pb-1 border-b border-white/[0.06]">
                  Couleurs du site
                </div>
                {(
                  [
                    { key: 'bgPrimary', label: 'Fond principal du site', swatches: SITE_BG_SWATCHES },
                    { key: 'bgCard', label: 'Fond des cartes & panneaux', swatches: SITE_BG_SWATCHES },
                    { key: 'accentColor', label: 'Couleur d’accent principale', swatches: ACCENT_CHART_SWATCHES },
                  ] as { key: keyof SiteColorPreferences; label: string; swatches: string[] }[]
                ).map((item) => (
                  <ColorPickerField
                    key={item.key}
                    label={item.label}
                    value={String(activeColors[item.key])}
                    swatches={item.swatches}
                    onChange={(nextHex) =>
                      handleUpdateCustomColors({
                        ...activeColors,
                        presetId: 'custom',
                        [item.key]: nextHex,
                      })
                    }
                  />
                ))}
              </div>

              {/* Graph Colors */}
              <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 pb-1 border-b border-white/[0.06]">
                  Couleurs du graphique
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'chartRealColor', label: 'Courbe Elo Réel' },
                      { key: 'chartTargetColor', label: 'Cible Linéaire' },
                      { key: 'chartPuzzlesColor', label: 'Courbe Problèmes' },
                      { key: 'chartAheadColor', label: 'Ligne Avance' },
                      { key: 'chartBehindColor', label: 'Ligne Retard' },
                      { key: 'chartGridColor', label: 'Grille & Repères' },
                    ] as { key: keyof SiteColorPreferences; label: string }[]
                  ).map((item) => (
                    <ColorPickerField
                      key={item.key}
                      compact
                      label={item.label}
                      value={String(activeColors[item.key])}
                      swatches={ACCENT_CHART_SWATCHES}
                      onChange={(nextHex) =>
                        handleUpdateCustomColors({
                          ...activeColors,
                          presetId: 'custom',
                          [item.key]: nextHex,
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-400">
                Cliquez sur une couleur ou saisissez un code HEX pour prévisualiser instantanément.
              </span>
              <button
                type="button"
                onClick={() => {
                  if (isIframe) {
                    onShowMessage('Mode Iframe : modification interdite.', 'warning');
                    return;
                  }
                  if (!isAdmin) {
                    onOpenSecurityModal?.('Enregistrer les couleurs du site et du graphique');
                    return;
                  }
                  const nextSettings: AppSettings = {
                    ...form,
                    milestoneStep: sanitizeMilestoneStep(form.milestoneStep),
                    customColors: normalizeSiteColorPreferences(activeColors),
                    theme: 'dark',
                  };
                  setForm(nextSettings);
                  onPreviewColors?.(null);
                  onSettingsUpdate(nextSettings);
                  onShowMessage('Couleurs du site et du graphique enregistrées.', 'success');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
              >
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Enregistrer ces couleurs</span>
              </button>
            </div>
          </div>

          {/* Right-Click Context Menu Preference */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                  <MousePointerClick className="h-4 w-4" />
                  <span>Menu clic droit contextuel (PC)</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Active ou désactive les menus contextuels personnalisés lors d&apos;un clic droit
                  sur les pages, graphiques, messages ou la barre de navigation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isIframe) {
                    onShowMessage('Mode Iframe : modification interdite.', 'warning');
                    return;
                  }
                  if (!isAdmin) {
                    onOpenSecurityModal?.('Modifier le menu clic droit');
                    return;
                  }
                  const nextEnabled = form.enableContextMenu === false;
                  const nextSettings: AppSettings = {
                    ...form,
                    enableContextMenu: nextEnabled,
                    customColors: normalizeSiteColorPreferences(form.customColors),
                    theme: 'dark',
                  };
                  setForm(nextSettings);
                  onSettingsUpdate(nextSettings);
                  onShowMessage(
                    nextEnabled
                      ? 'Menu clic droit contextuel activé.'
                      : 'Menu clic droit contextuel désactivé.',
                    'info'
                  );
                }}
                className={`shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  form.enableContextMenu !== false
                    ? 'border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300'
                    : 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-slate-300'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    form.enableContextMenu !== false ? 'bg-emerald-400' : 'bg-slate-500'
                  }`}
                />
                <span>
                  {form.enableContextMenu !== false ? 'Clic droit activé' : 'Clic droit désactivé'}
                </span>
              </button>
            </div>
          </div>

          {/* Performance Notifications */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-4 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400 border-b border-white/[0.06] pb-3">
              <Bell className="h-4 w-4" />
              <span>Alertes & Notifications De Performance</span>
            </div>

            <div className="space-y-2.5 text-xs text-slate-300">
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-white/[0.08] bg-[#080b11] cursor-pointer">
                <span>Alerter lors d&apos;un nouveau record Elo personnel</span>
                <input
                  type="checkbox"
                  checked={form.notifications.newPeak}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      notifications: { ...form.notifications, newPeak: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-sky-400"
                />
              </label>
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-white/[0.08] bg-[#080b11] cursor-pointer">
                <span>Notifier lors du franchissement d&apos;un palier mensuel</span>
                <input
                  type="checkbox"
                  checked={form.notifications.milestoneReached}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      notifications: { ...form.notifications, milestoneReached: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-sky-400"
                />
              </label>
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-white/[0.08] bg-[#080b11] cursor-pointer">
                <span>Signaler un écart important sur la trajectoire théorique</span>
                <input
                  type="checkbox"
                  checked={form.notifications.significantDelay}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      notifications: { ...form.notifications, significantDelay: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-sky-400"
                />
              </label>
            </div>

            {notifPrefs && onUpdateNotifPrefs && (
              <div className="pt-2 border-t border-white/[0.06]">
                <LiquidGlassDurationSlider
                  value={notifPrefs.autoHideSeconds}
                  onChange={(autoHideSeconds) =>
                    onUpdateNotifPrefs({ ...notifPrefs, autoHideSeconds })
                  }
                />
              </div>
            )}
          </div>

          {/* Admin Feature Flag: Multi-User Onboarding & Account Creation Pause */}
          {platformConfig && onSavePlatformConfig && (() => {
            const creationBlockedNow = isAccountCreationCurrentlyBlocked(platformConfig, pauseTick);
            return (
              <div className="rounded-2xl border border-yellow-400/25 bg-[#0e131d] p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-yellow-400">
                    <Sparkles className="h-4 w-4" />
                    <span>Expérience Nouveaux Comptes &amp; Onboarding</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {creationBlockedNow && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-amber-500/15 border-amber-400/40 text-amber-300">
                        <PauseCircle className="h-3.5 w-3.5" />
                        <span>Créations bloquées</span>
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        platformConfig.allowUserOnboarding
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                          : 'bg-slate-800 border-white/10 text-slate-300'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          platformConfig.allowUserOnboarding ? 'bg-emerald-400' : 'bg-slate-400'
                        }`}
                      />
                      <span>
                        {platformConfig.allowUserOnboarding ? 'Activé' : 'Désactivé (Lecture seule)'}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-white">
                      Autoriser la création d&apos;espaces personnels Road to 2000 Elo
                    </p>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      Lorsqu&apos;activé, chaque nouveau compte Google est accueilli par un assistant
                      animé (liaison unique 1:1 Chess.com, objectifs et échéance) dans un espace
                      100 % isolé du vôtre.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isSavingPlatformConfig}
                    onClick={() => {
                      if (!isAdmin) {
                        onOpenSecurityModal?.(
                          'Activer / Désactiver l’onboarding multi-utilisateurs'
                        );
                        return;
                      }
                      void onSavePlatformConfig({
                        allowUserOnboarding: !platformConfig.allowUserOnboarding,
                      });
                    }}
                    className={`shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                      platformConfig.allowUserOnboarding
                        ? 'border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300'
                        : 'border border-yellow-400/40 bg-yellow-400 hover:bg-yellow-300 text-slate-950'
                    }`}
                  >
                    {isSavingPlatformConfig ? (
                      <span>Mise à jour...</span>
                    ) : platformConfig.allowUserOnboarding ? (
                      <span>Désactiver l&apos;onboarding</span>
                    ) : (
                      <span>Activer l&apos;onboarding</span>
                    )}
                  </button>
                </div>

                {/* Temporary Creation Pause Sub-Panel */}
                {platformConfig.allowUserOnboarding && (
                  <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-white flex items-center gap-1.5">
                          <PauseCircle className="h-3.5 w-3.5 text-amber-400" />
                          <span>Bloquer temporairement la création de nouveaux comptes</span>
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Les utilisateurs ayant déjà un espace gardent leur accès normal. Seules les
                          nouvelles créations et liaisons Chess.com sont bloquées.
                        </p>
                      </div>
                      {creationBlockedNow && (
                        <button
                          type="button"
                          disabled={isSavingPlatformConfig}
                          onClick={() => {
                            if (!isAdmin) {
                              onOpenSecurityModal?.('Réactiver la création de comptes');
                              return;
                            }
                            void onSavePlatformConfig({
                              accountCreationPaused: false,
                              accountCreationPausedUntil: 0,
                              accountCreationPauseReason: '',
                            });
                          }}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Réactiver les créations</span>
                        </button>
                      )}
                    </div>

                    {creationBlockedNow ? (
                      <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 space-y-1.5 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-amber-200 font-semibold">
                          <span>Blocage actif</span>
                          <span className="font-mono text-white tabular-nums">
                            {platformConfig.accountCreationPausedUntil > pauseTick
                              ? `Fin : ${formatParisTimestamp(platformConfig.accountCreationPausedUntil)} (${formatSuspensionRemaining(platformConfig.accountCreationPausedUntil, pauseTick)})`
                              : 'Jusqu’à réactivation manuelle'}
                          </span>
                        </div>
                        {platformConfig.accountCreationPauseReason && (
                          <p className="text-slate-300">
                            Motif : {platformConfig.accountCreationPauseReason}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[
                            { mins: 0, label: 'Jusqu’à reprise manuelle' },
                            { mins: 15, label: '15 min' },
                            { mins: 60, label: '1 heure' },
                            { mins: 360, label: '6 heures' },
                            { mins: 1440, label: '24 heures' },
                            { mins: 10080, label: '7 jours' },
                          ].map((opt) => (
                            <button
                              key={opt.mins}
                              type="button"
                              onClick={() => setPauseDurationMinutes(opt.mins)}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                                pauseDurationMinutes === opt.mins
                                  ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                                  : 'border-white/10 bg-[#0e131d] text-slate-300 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={pauseReasonInput}
                            onChange={(e) => setPauseReasonInput(e.target.value)}
                            maxLength={240}
                            placeholder="Motif affiché aux nouveaux visiteurs (optionnel)"
                            className="flex-1 rounded-xl border border-white/10 bg-[#0e131d] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={isSavingPlatformConfig}
                            onClick={() => {
                              if (!isAdmin) {
                                onOpenSecurityModal?.('Bloquer temporairement les créations de comptes');
                                return;
                              }
                              const untilMs =
                                pauseDurationMinutes > 0
                                  ? Date.now() + pauseDurationMinutes * 60 * 1000
                                  : 0;
                              void onSavePlatformConfig({
                                accountCreationPaused: true,
                                accountCreationPausedUntil: untilMs,
                                accountCreationPauseReason: pauseReasonInput.trim(),
                              });
                            }}
                            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            <Clock className="h-3.5 w-3.5" />
                            <span>Bloquer les créations</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* WhatsNews Banned Words & Abbreviations Moderation Policy */}
          {platformConfig && onSavePlatformConfig && (() => {
            const q = bannedSearchFilter.trim().toLowerCase();
            const visibleBannedWords = q
              ? bannedWordsDraft.filter((w) => w.toLowerCase().includes(q))
              : bannedWordsDraft;
            const liveTestMatches = bannedTestInput.trim()
              ? findBannedWordsInText(bannedTestInput, bannedWordsDraft)
              : [];

            return (
              <div
                style={{ backgroundColor: 'var(--app-bg-card)' }}
                className="rounded-2xl border border-rose-400/20 bg-[#0e131d] p-4 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-400">
                    <ShieldAlert className="h-4 w-4" />
                    <span>Modération WhatsNews · Mots &amp; Abréviations Interdits</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg border border-white/10 bg-white/[0.04] text-[11px] font-mono text-slate-300 tabular-nums">
                      {bannedWordsDraft.length} / {MAX_BANNED_WORDS_COUNT} terme{bannedWordsDraft.length > 1 ? 's' : ''}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Détection insensible à la casse, aux accents, aux séparateurs (ex :{' '}
                    <span className="font-mono text-slate-300">p.u.t.a.i.n</span>,{' '}
                    <span className="font-mono text-slate-300">F D P</span>,{' '}
                    <span className="font-mono text-slate-300">m3rd3</span>) et au reste de la phrase.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          mode: 'block',
                          title: 'Bloquer + Alerte Admin',
                          desc: 'Empêche l’envoi et vous notifie.',
                          icon: <Ban className="h-3.5 w-3.5 text-rose-400" />,
                        },
                        {
                          mode: 'warn',
                          title: 'Laisser + Signaler',
                          desc: 'Laisse passer le message et vous alerte.',
                          icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />,
                        },
                        {
                          mode: 'none',
                          title: 'Ne rien faire',
                          desc: 'Désactive temporairement ce filtre.',
                          icon: <EyeOff className="h-3.5 w-3.5 text-slate-400" />,
                        },
                      ] as {
                        mode: BannedWordsPolicyMode;
                        title: string;
                        desc: string;
                        icon: React.ReactNode;
                      }[]
                    ).map((opt) => {
                      const active = bannedWordsModeDraft === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => setBannedWordsModeDraft(opt.mode)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-sky-400/60 bg-sky-500/10'
                              : 'border-white/[0.08] bg-[#080b11] hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                              {opt.icon}
                              <span>{opt.title}</span>
                            </span>
                            {active && <Check className="h-3.5 w-3.5 text-sky-400 shrink-0" />}
                          </div>
                          <p className="text-[10px] text-slate-400 mt-1">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Add word / abbreviation + JSON Import Controls */}
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={bannedWordInput}
                      onChange={(e) => setBannedWordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddBannedWords();
                        }
                      }}
                      placeholder="Ajouter des mots ou abréviations (séparés par des virgules)..."
                      className="flex-1 rounded-xl border border-white/10 bg-[#080b11] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleAddBannedWords}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-white transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5 text-sky-400" />
                        <span>Ajouter</span>
                      </button>

                      <input
                        ref={bannedFileInputRef}
                        type="file"
                        accept=".json,.txt,.csv,application/json,text/plain"
                        onChange={handleBannedFileUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => bannedFileInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-bold text-amber-200 transition-colors cursor-pointer"
                        title="Importer un fichier .json ou .txt"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Importer fichier</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowImportPanel((prev) => !prev)}
                        className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                          showImportPanel
                            ? 'border-sky-400/60 bg-sky-500/15 text-sky-200'
                            : 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-slate-200'
                        }`}
                      >
                        <FileJson className="h-3.5 w-3.5 text-sky-400" />
                        <span>Coller JSON / Liste</span>
                      </button>
                    </div>
                  </div>

                  {showImportPanel && (
                    <div className="rounded-xl border border-sky-400/30 bg-[#080b11] p-3.5 space-y-3 animate-in fade-in duration-150">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <FileJson className="h-4 w-4 text-sky-400" />
                          <span>Importer une liste JSON (ex : Ultra Anti-Insultes) ou texte</span>
                        </span>
                        <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bannedImportReplace}
                            onChange={(e) => setBannedImportReplace(e.target.checked)}
                            className="h-3.5 w-3.5 accent-amber-400"
                          />
                          <span>Remplacer la liste actuelle</span>
                        </label>
                      </div>
                      <textarea
                        value={bannedImportText}
                        onChange={(e) => setBannedImportText(e.target.value)}
                        rows={5}
                        placeholder='Collez ici votre JSON (blocked_words, blocked_abbreviations, obfuscation_variants) ou une liste séparée par virgules / retours à la ligne...'
                        className="w-full rounded-xl border border-white/10 bg-[#0b1019] px-3 py-2 text-[11px] font-mono text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-400">
                          Capacité maximale : {MAX_BANNED_WORDS_COUNT} termes (déduplication automatique sans casse ni accent).
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowImportPanel(false)}
                            className="px-3 py-1.5 rounded-lg border border-white/10 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
                          >
                            Fermer
                          </button>
                          <button
                            type="button"
                            disabled={!bannedImportText.trim()}
                            onClick={() =>
                              handleApplyImportedBannedWords(bannedImportText, bannedImportReplace)
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#080b11] text-[11px] font-extrabold disabled:opacity-40 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Importer dans la liste</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {bannedImportSummary && (
                    <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200 flex items-center justify-between gap-2">
                      <span>{bannedImportSummary}</span>
                      <button
                        type="button"
                        onClick={() => setBannedImportSummary(null)}
                        className="text-emerald-300 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Search filter + Banned Words Chips */}
                {bannedWordsDraft.length > 12 && (
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={bannedSearchFilter}
                      onChange={(e) => setBannedSearchFilter(e.target.value)}
                      placeholder={`Filtrer parmi les ${bannedWordsDraft.length} termes...`}
                      className="w-full rounded-xl border border-white/10 bg-[#080b11] pl-8 pr-3 py-1.5 text-[11px] text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                )}

                {visibleBannedWords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 p-3 rounded-xl border border-white/[0.06] bg-[#080b11] max-h-48 overflow-y-auto">
                    {visibleBannedWords.map((word) => (
                      <span
                        key={word}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-rose-400/30 bg-rose-500/10 text-[11px] font-mono text-rose-200"
                      >
                        <span>{word}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setBannedWordsDraft((prev) => prev.filter((w) => w !== word))
                          }
                          className="text-rose-300/70 hover:text-white cursor-pointer"
                          title={`Retirer ${word}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-white/10 bg-[#080b11] px-3 py-3 text-[11px] text-slate-500 text-center">
                    {bannedWordsDraft.length > 0
                      ? 'Aucun terme ne correspond à votre recherche.'
                      : 'Aucun mot ou abréviation dans la liste pour le moment.'}
                  </div>
                )}

                {/* Live Filter Tester */}
                <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-300">
                      Tester le filtre sur une phrase complète :
                    </span>
                    {bannedTestInput.trim() && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          liveTestMatches.length > 0
                            ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                            : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {liveTestMatches.length > 0
                          ? `Détecté : ${liveTestMatches.join(', ')}`
                          : 'Message autorisé (aucun mot interdit)'}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={bannedTestInput}
                    onChange={(e) => setBannedTestInput(e.target.value)}
                    placeholder="Ex : Salut mec P.U.T.A.I.N ou Bien joué sur cette partie..."
                    className="w-full rounded-lg border border-white/10 bg-[#0b1019] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {bannedWordsDraft.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setBannedWordsDraft([])}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-[11px] font-semibold text-slate-400 hover:text-rose-300 hover:border-rose-400/30 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Vider la liste</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <button
                    type="button"
                    disabled={isSavingPlatformConfig}
                    onClick={() => {
                      if (!isAdmin) {
                        onOpenSecurityModal?.('Enregistrer les règles de modération WhatsNews');
                        return;
                      }
                      void onSavePlatformConfig({
                        bannedWordsMode: bannedWordsModeDraft,
                        bannedWords: bannedWordsDraft,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-bold text-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>
                      {isSavingPlatformConfig ? 'Enregistrement...' : 'Enregistrer la modération'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="flex items-center justify-between pt-2">
            {isSaved ? (
              <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                <span>Préférences enregistrées !</span>
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">
                Pensez à enregistrer pour appliquer vos préférences sur tous vos appareils.
              </span>
            )}

            <button
              type="submit"
              className="flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 active:scale-[0.98] text-[#080b11] px-5 py-2.5 text-xs font-bold transition-all"
            >
              <Save className="h-4 w-4" />
              <span>Enregistrer</span>
            </button>
          </div>
        </form>
      )}

      {/* SECTION: PROJET & CALCUL */}
      {activeSection === 'project' && (
        <form onSubmit={handleSubmit} className="space-y-6 animate-in fade-in duration-150">
          {/* Section 1: Profil & Objectifs Principaux */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400 border-b border-white/[0.06] pb-3">
              <User className="h-4 w-4" />
              <span>Identité & Objectifs Du Projet</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Pseudo Chess.com
                </label>
                <input
                  type="text"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  required
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <span className="text-[11px] text-slate-400 mt-1 block">
                  Par défaut : <strong className="text-slate-200">alpharomeo1500</strong>.
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Mode de sélection du classement principal
                </label>
                <select
                  value={form.selectedMode}
                  onChange={(e) => setForm({ ...form, selectedMode: e.target.value as 'auto' | GameMode })}
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="auto">Automatique (Meilleur parmi Blitz, Rapid, Bullet)</option>
                  <option value="bullet">Fixer sur Bullet uniquement</option>
                  <option value="blitz">Fixer sur Blitz uniquement</option>
                  <option value="rapid">Fixer sur Rapide uniquement</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Classement de départ (Base immuable)
                </label>
                <input
                  type="number"
                  min="500"
                  max="2800"
                  value={form.startElo}
                  onChange={(e) => setForm({ ...form, startElo: Number(e.target.value) })}
                  required
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Objectif Final (Elo cible)
                </label>
                <input
                  type="number"
                  min="1600"
                  max="3000"
                  value={form.targetElo}
                  onChange={(e) => setForm({ ...form, targetElo: Number(e.target.value) })}
                  required
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Date de début du projet
                </label>
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  required
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Date d&apos;échéance finale
                </label>
                <input
                  type="datetime-local"
                  value={form.targetDate.substring(0, 16)}
                  onChange={(e) => setForm({ ...form, targetDate: `${e.target.value}:59` })}
                  required
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Algorithme de trajectoire & Synchronisation */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400 border-b border-white/[0.06] pb-3">
              <Sliders className="h-4 w-4" />
              <span>Moteur De Calcul & Synchronisation</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Algorithme de progression théorique
                </label>
                <select
                  value={form.trajectoryModel}
                  onChange={(e) => setForm({ ...form, trajectoryModel: e.target.value as TrajectoryModel })}
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="linear">1. Progression Linéaire (Recommandé - Simple et transparent)</option>
                  <option value="milestones">2. Paliers Mensuels Step Trajectory</option>
                  <option value="custom">3. Objectifs Personnalisés Manuels</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Intervalle d&apos;actualisation automatique
                </label>
                <select
                  value={form.autoSyncMinutes}
                  onChange={(e) => setForm({ ...form, autoSyncMinutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="0">Manuel uniquement (Aucun appel périodique)</option>
                  <option value="5">Toutes les 5 minutes</option>
                  <option value="15">Toutes les 15 minutes (Recommandé)</option>
                  <option value="30">Toutes les 30 minutes</option>
                  <option value="60">Toutes les heures</option>
                </select>
              </div>
            </div>

            {/* Nombre de palier Elo (Jalons) */}
            <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Milestone className="h-4 w-4 text-sky-400" />
                    <span>Nombre de palier Elo (ex : 50 en 50, 100 en 100)</span>
                  </label>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Définit l&apos;écart entre chaque palier sur les graphiques, la barre de progression et le prochain jalon.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-sky-400/15 border border-sky-400/35 text-sky-300 text-xs font-mono font-bold tabular-nums">
                  Tous les {sanitizeMilestoneStep(form.milestoneStep)} Elo
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {[25, 50, 100, 150, 200, 250].map((preset) => {
                  const active = (form.milestoneStep ?? DEFAULT_MILESTONE_STEP) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm({ ...form, milestoneStep: preset })}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-colors ${
                        active
                          ? 'bg-sky-400 text-[#080b11]'
                          : 'border border-white/[0.08] bg-[#0e131d] text-slate-300 hover:border-sky-400/40'
                      }`}
                    >
                      {preset} Elo
                    </button>
                  );
                })}
                <div className="flex items-center gap-2 ml-auto">
                  <span className="text-[11px] text-slate-400">Personnalisé :</span>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    step={5}
                    value={form.milestoneStep ?? DEFAULT_MILESTONE_STEP}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        milestoneStep: Math.max(10, Math.min(1000, Number(e.target.value) || 100)),
                      })
                    }
                    className="w-24 rounded-xl border border-white/[0.1] bg-[#0e131d] px-3 py-1.5 text-xs font-mono text-white tabular-nums focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {isSaved ? (
              <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                <span>Modifications appliquées !</span>
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">
                Toutes les modifications sont prises en compte dans les calculs.
              </span>
            )}

            <button
              type="submit"
              className="flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 active:scale-[0.98] text-[#080b11] px-5 py-2.5 text-xs font-bold transition-all"
            >
              <Save className="h-4 w-4" />
              <span>Enregistrer</span>
            </button>
          </div>
        </form>
      )}

      {/* SECTION: MISE À JOUR DU SITE & HISTORIQUE DES VERSIONS */}
      {activeSection === 'updates' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* Current Version Overview Card */}
          <div className="rounded-2xl border border-sky-400/30 bg-[#0e131d] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                <Tag className="h-4 w-4" />
                <span>Version Active En Production</span>
              </div>
              <div className="flex items-center gap-2">
                {onPreviewReleasePopup && (
                  <button
                    type="button"
                    onClick={onPreviewReleasePopup}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/[0.1] bg-[#080b11] hover:border-sky-400/50 text-[11px] font-semibold text-slate-200 hover:text-sky-300 transition-colors"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Aperçu Pop-up</span>
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-400/15 border border-sky-400/35 font-mono text-xs font-bold text-sky-300 tabular-nums">
                  v{normalizeSiteVersion(settings.siteVersion)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3.5 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Titre de la version
                </span>
                <span className="text-white font-semibold block truncate">
                  {settings.siteVersionTitle || `Version v${normalizeSiteVersion(settings.siteVersion)}`}
                </span>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3.5 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Dernière publication
                </span>
                <span className="font-mono text-slate-200 font-semibold block tabular-nums">
                  {settings.siteVersionUpdatedAt
                    ? formatJsonBinTimestamp(settings.siteVersionUpdatedAt)
                    : 'Version initiale'}
                </span>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3.5 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Versions archivées
                </span>
                <span className="font-mono text-sky-400 font-semibold block tabular-nums">
                  {getEffectiveReleaseHistory(form).length} publication(s)
                </span>
              </div>
            </div>
          </div>

          {/* Publish / Edit Site Release Form */}
          <form
            onSubmit={handlePublishSiteUpdate}
            className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                <Sparkles className="h-4 w-4" />
                <span>
                  {editingReleaseId
                    ? 'Modifier une version existante'
                    : 'Créer et publier une nouvelle mise à jour'}
                </span>
              </div>

              {editingReleaseId && (
                <button
                  type="button"
                  onClick={handleCancelEditRelease}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Annuler la modification</span>
                </button>
              )}
            </div>

            {/* Version & SemVer Bumps */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Numéro de version
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleBumpSemver('patch')}
                      className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#080b11] hover:border-sky-400/50 text-[10px] font-mono font-semibold text-slate-200 hover:text-sky-300 transition-colors"
                    >
                      +0.0.1
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBumpSemver('minor')}
                      className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#080b11] hover:border-sky-400/50 text-[10px] font-mono font-semibold text-slate-200 hover:text-sky-300 transition-colors"
                    >
                      +0.1.0
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBumpSemver('major')}
                      className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#080b11] hover:border-sky-400/50 text-[10px] font-mono font-semibold text-slate-200 hover:text-sky-300 transition-colors"
                    >
                      +1.0.0
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-xs font-mono font-bold text-sky-400">
                    v
                  </span>
                  <input
                    type="text"
                    maxLength={22}
                    required
                    value={versionInput}
                    onChange={(e) => setVersionInput(e.target.value)}
                    placeholder="1.1.0"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] pl-7 pr-4 py-2.5 text-sm font-mono font-bold text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Titre principal de la version
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={versionTitleInput}
                  onChange={(e) => setVersionTitleInput(e.target.value)}
                  placeholder="Ex: Nouveau système de suivi & mode hors-ligne"
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Category Selector */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                Catégorie de mise à jour
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(
                  [
                    {
                      id: 'feature',
                      label: 'Nouveautés',
                      icon: <Sparkles className="h-3.5 w-3.5 text-sky-400" />,
                    },
                    {
                      id: 'improvement',
                      label: 'Améliorations',
                      icon: <Layers className="h-3.5 w-3.5 text-emerald-400" />,
                    },
                    {
                      id: 'fix',
                      label: 'Correctifs',
                      icon: <Wrench className="h-3.5 w-3.5 text-indigo-400" />,
                    },
                    {
                      id: 'security',
                      label: 'Sécurité',
                      icon: <ShieldCheck className="h-3.5 w-3.5 text-rose-400" />,
                    },
                    {
                      id: 'major',
                      label: 'Majeure',
                      icon: <Crown className="h-3.5 w-3.5 text-sky-300" />,
                    },
                  ] as const
                ).map((cat) => {
                  const selected = versionCategoryInput === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setVersionCategoryInput(cat.id)}
                      className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                        selected
                          ? 'border-sky-400 bg-sky-400/15 text-white'
                          : 'border-white/[0.08] bg-[#080b11] text-slate-400 hover:text-white hover:border-white/20'
                      }`}
                    >
                      {cat.icon}
                      <span>{cat.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Detailed Summary */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Description / Résumé pour les visiteurs
                </label>
                <span className="text-[10px] font-mono text-slate-500">
                  {versionNoteInput.length}/600
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={600}
                value={versionNoteInput}
                onChange={(e) => setVersionNoteInput(e.target.value)}
                placeholder="Décrivez brièvement les nouveautés affichées dans la pop-up d'accueil et le journal des versions..."
                className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:border-sky-400 focus:outline-none resize-y leading-relaxed"
              />
            </div>

            {/* Interactive Bullet Changes Builder */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">
                  Points détaillés (Changelog affiché dans la pop-up)
                </label>
                <span className="text-[10px] font-mono text-slate-500">
                  {versionChangesInput.length}/20 points
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={220}
                  value={newChangeBullet}
                  onChange={(e) => setNewChangeBullet(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddChangeBullet();
                    }
                  }}
                  placeholder="Ex: Historique des versions consultable depuis le pied de page"
                  className="flex-1 rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white placeholder-slate-600 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddChangeBullet}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-400/40 bg-sky-400/15 hover:bg-sky-400/25 text-xs font-bold text-sky-400 transition-colors shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Ajouter</span>
                </button>
              </div>

              {versionChangesInput.length > 0 && (
                <ul className="space-y-2 pt-1">
                  {versionChangesInput.map((item, idx) => (
                    <li key={idx} className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-bold text-sky-400 w-5 text-center shrink-0">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        maxLength={220}
                        value={item}
                        onChange={(e) => handleUpdateChangeBullet(idx, e.target.value)}
                        className="flex-1 rounded-lg border border-white/[0.08] bg-[#080b11] px-3 py-1.5 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveChangeBullet(idx)}
                        className="h-8 w-8 rounded-lg border border-white/[0.08] bg-[#080b11] text-slate-400 hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center shrink-0 transition-colors"
                        title="Retirer ce point"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Pop-up Behavior Toggle */}
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-white/[0.08] bg-[#080b11] cursor-pointer text-xs">
              <div>
                <span className="font-bold text-white block">
                  Afficher automatiquement la pop-up sur les appareils
                </span>
                <span className="text-[11px] text-slate-400 block mt-0.5">
                  Les nouveaux appareils et ceux n&apos;ayant pas encore vu cette version verront la fenêtre d&apos;information à leur arrivée.
                </span>
              </div>
              <input
                type="checkbox"
                checked={forcePopupInput}
                onChange={(e) => setForcePopupInput(e.target.checked)}
                className="h-4 w-4 accent-sky-400 shrink-0"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              {isSaved ? (
                <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-semibold">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Version v{normalizeSiteVersion(settings.siteVersion)} enregistrée !</span>
                </span>
              ) : (
                <span className="text-[11px] text-slate-500">
                  {JSONBIN_TEMPORARILY_DISABLED
                    ? 'Synchronisé en temps réel via Firebase (JSONBin archivé).'
                    : 'Synchronisé en temps réel via Firebase & JSONBin.'}
                </span>
              )}

              <button
                type="submit"
                className="flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 active:scale-[0.98] text-[#080b11] px-5 py-2.5 text-xs font-bold transition-all"
              >
                <Sparkles className="h-4 w-4" />
                <span>
                  {editingReleaseId ? 'Enregistrer la modification' : 'Publier la mise à jour'}
                </span>
              </button>
            </div>
          </form>

          {/* Release History Timeline */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
                <History className="h-4 w-4" />
                <span>Historique des versions publiées</span>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {getEffectiveReleaseHistory(form).length} entrée(s)
              </span>
            </div>

            <div className="space-y-3">
              {getEffectiveReleaseHistory(form).map((entry, idx) => (
                <div
                  key={entry.id}
                  className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                    idx === 0
                      ? 'border-sky-400/35 bg-sky-400/[0.05]'
                      : 'border-white/[0.08] bg-[#080b11]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-xs font-bold text-sky-400">
                        v{entry.version}
                      </span>
                      {idx === 0 && (
                        <span className="text-[10px] font-bold uppercase text-emerald-400">
                          Active
                        </span>
                      )}
                      <span className="text-xs font-bold text-white truncate">
                        · {entry.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-slate-500">
                        {formatJsonBinTimestamp(entry.publishedAt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLoadReleaseForEdit(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.1] bg-[#080b11] hover:border-sky-400/50 text-[11px] font-bold text-slate-200 hover:text-sky-400 transition-colors"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Modifier</span>
                      </button>
                      {getEffectiveReleaseHistory(form).length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteReleaseFromHistory(entry.id)}
                          className="h-7 w-7 rounded-lg border border-white/[0.08] bg-[#080b11] text-slate-400 hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center transition-colors"
                          title="Supprimer cette version de l'historique"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {entry.summary && (
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {entry.summary}
                    </p>
                  )}

                  {entry.changes.length > 0 && (
                    <ul className="space-y-1 text-[11px] text-slate-400 pl-1">
                      {entry.changes.map((chg, cIdx) => (
                        <li key={cIdx} className="flex items-start gap-2">
                          <span className="text-sky-400 font-bold">•</span>
                          <span>{chg}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION: SÉCURITÉ & IPS */}
      {activeSection === 'security' && (
        <div className="space-y-6 animate-in fade-in duration-150">

      {/* Section 5: Sécurité A2F Principale Unique */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
            <KeyRound className="h-4 w-4" />
            <span>Sécurité : A2F Principale Unique</span>
          </div>
          <span className="text-[11px] text-emerald-400 font-mono">Sans mot de passe</span>
        </div>

        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>Microsoft / Google Authenticator : Jumelé & Actif</span>
            </span>
            <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
              Protection Exclusive Active
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Seule votre application Authenticator générant les codes à 6 chiffres de l'<strong>A2F principale</strong> permet de vous connecter et de déverrouiller les accès. Aucun mot de passe maître n'est accepté.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onOpenSecurityModal && onOpenSecurityModal('Gestion Authenticator 2FA')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.08] bg-[#080b11] hover:bg-white/[0.06] text-xs font-medium text-slate-200 hover:text-white transition-colors"
            >
              <Smartphone className="h-3.5 w-3.5 text-sky-400" />
              <span>Jumeler un nouveau téléphone / Afficher le QR Code</span>
            </button>
          </div>
        </div>
      </div>

      {/* Section 6: Gestion de multiples IPs de Confiance pour scan instantané */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
            <Zap className="h-4 w-4 text-sky-400" />
            <span>IPs De Confiance : Autorisation Instantanée Par QR Code (Multi-IP)</span>
          </div>
          <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
            {trustedIps.length} {trustedIps.length > 1 ? 'adresses actives' : 'adresse active'}
          </span>
        </div>

        <div className="space-y-4 max-w-2xl">
          <p className="text-xs text-slate-300 leading-relaxed">
            Vous pouvez configurer <strong>plusieurs adresses IP de confiance</strong> (ex: le WiFi de votre domicile, votre connexion au bureau ou le partage 4G/5G). Tout smartphone scannant le QR code depuis l'une de ces adresses IP est <strong>immédiatement autorisé</strong> sans avoir besoin de saisir de mot de passe !
          </p>

          {/* Form to add a new IP */}
          <form onSubmit={handleAddTrustedIp} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Ajouter une adresse IP publique de confiance
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={newIpInput}
                    onChange={(e) => setNewIpInput(e.target.value.trim())}
                    placeholder="Ex: 82.64.12.34 (ou cliquez sur Détecter)"
                    className="w-full rounded-lg border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white placeholder-slate-600 focus:border-sky-400 focus:outline-none font-mono"
                  />
                  <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-500">
                    <Globe className="h-4 w-4" />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDetectCurrentIp}
                  disabled={isDetectingIp}
                  className="flex items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-[#080b11] hover:bg-white/[0.06] text-slate-200 px-3.5 py-2 text-xs font-medium transition-colors disabled:opacity-50 shrink-0"
                >
                  <Wifi className="h-3.5 w-3.5 text-sky-400" />
                  <span>{isDetectingIp ? 'Détection...' : 'Détecter mon IP actuelle'}</span>
                </button>

                <button
                  type="submit"
                  disabled={newIpInput.trim().length < 7}
                  className="flex items-center justify-center gap-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#080b11] px-4 py-2 text-xs font-bold transition-all disabled:opacity-40 shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Ajouter cette IP</span>
                </button>
              </div>
            </div>

            {ipMessage && (
              <div className="flex items-center gap-2 text-xs text-sky-400 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>{ipMessage}</span>
              </div>
            )}
          </form>

          {/* List of active trusted IPs */}
          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-300">
                Adresses IP autorisées pour le déverrouillage direct ({trustedIps.length})
              </span>
              {trustedIps.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllTrustedIps}
                  className="text-[11px] text-slate-400 hover:text-rose-400 transition-colors"
                >
                  Tout supprimer
                </button>
              )}
            </div>

            {trustedIps.length === 0 ? (
              <div className="p-4 rounded-xl border border-white/[0.08] bg-[#080b11] text-center text-xs text-slate-500">
                Aucune adresse IP de confiance enregistrée. Ajoutez-en une pour déverrouiller instantanément par QR code sans mot de passe.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {trustedIps.map((ip) => (
                  <div
                    key={ip}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 text-xs font-mono"
                  >
                    <Globe className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{ip}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTrustedIp(ip)}
                      title={`Supprimer ${ip}`}
                      className="text-slate-400 hover:text-rose-400 p-0.5 rounded transition-colors ml-1"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      </div>
      )}

      {/* SECTION: CLOUD & PURGE */}
      {activeSection === 'cloud' && (
      <div className="space-y-6 animate-in fade-in duration-150">
      {/* Zone de purge & sécurité des données */}
      <div className="rounded-2xl border border-rose-500/35 bg-rose-500/[0.06] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-rose-500/25 pb-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-400">
            <Trash2 className="h-4 w-4" />
            <span>Purge Du Cache & Réinitialisation Du Joueur</span>
          </div>
          <span className="text-[11px] font-mono text-rose-300/80">@{form.username}</span>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
            Supprime immédiatement tous les relevés en cache local et relance une synchronisation neuve avec Chess.com pour <strong>@{form.username}</strong>.
          </p>

          <button
            type="button"
            onClick={handleInitiatePurge}
            className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 px-4 py-2 text-xs font-bold transition-all shrink-0 active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Purger & Re-synchroniser @{form.username}</span>
          </button>
        </div>
      </div>

      {/* Section 7: Cache Cloud & Synchronisation JSONBin.io (Protégé par 2FA) */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
            <Cloud className="h-4 w-4 text-sky-400" />
            <span>Cache Cloud & Synchronisation JSONBin.io</span>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <ShieldCheck className="h-3 w-3" />
            <span>Modifications Protégées par 2FA</span>
          </span>
        </div>

        {JSONBIN_TEMPORARILY_DISABLED && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 flex items-start gap-2.5 text-xs text-emerald-200">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-emerald-300">Relais Firebase activé · JSONBin archivé (données conservées)</strong>
              <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                Firebase Firestore assure désormais l&apos;ensemble de la synchronisation multi-appareils. Vos identifiants (Bin ID / clés) et toutes vos données stockées dans JSONBin sont strictement conservés sans aucune suppression.
              </p>
            </div>
          </div>
        )}

        <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
          Les modifications des identifiants et clés de votre compte JSONBin sont <strong>strictement réservées à l&apos;administrateur déverrouillé par 2FA</strong>. En revanche, la synchronisation quotidienne de vos données reste <strong>entièrement gérée via Firebase</strong> entre tous vos appareils.
        </p>

        {/* Live Status and Quota Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Card A: Connection State */}
          <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-sky-400" />
                État du Bin Cloud
              </span>
              {JSONBIN_TEMPORARILY_DISABLED || jsonBinInfo?.lastStatus === 'disabled' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span>Archivé (Firebase Actif)</span>
                </span>
              ) : jsonBinInfo?.configured ? (
                jsonBinInfo.lastStatus === 'synced' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/40">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span>Synchronisé</span>
                  </span>
                ) : jsonBinInfo.lastStatus === 'syncing' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-400/15 text-sky-400 border border-sky-400/40">
                    <RefreshCw className="h-3 w-3 animate-spin text-sky-400" />
                    <span>En cours...</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/40">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                    <span>Erreur de clé</span>
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/40">
                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                  <span>En attente de codes</span>
                </span>
              )}
            </div>
            <div className="font-mono text-xs text-white truncate">
              {jsonBinInfo?.binId ? `Bin ID : ${jsonBinInfo.binId}` : 'Aucun Bin ID configuré'}
            </div>
            <div className="text-[11px] font-mono text-sky-400">
              Dernière MàJ : {formatJsonBinTimestamp(jsonBinInfo?.lastSyncTime || jsonBinInfo?.remoteUpdatedAt)}
            </div>
            {jsonBinInfo?.lastError && !JSONBIN_TEMPORARILY_DISABLED && (
              <p className="text-[11px] text-rose-400 font-sans">{jsonBinInfo.lastError}</p>
            )}
          </div>

          {/* Card B: Quota Protection Counter */}
          <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Protection Quota Active
              </span>
              <span className="text-[10px] font-mono text-emerald-400">0 gaspillage</span>
            </div>
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-slate-400 text-[11px] font-sans">Aujourd'hui :</span>
              <span className="font-bold text-white tabular-nums">
                {jsonBinInfo?.quotaInfo?.requestsToday ?? 0} requête(s)
              </span>
            </div>
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-slate-400 text-[11px] font-sans">Économisées :</span>
              <span className="font-bold text-emerald-400 tabular-nums">
                +{jsonBinInfo?.quotaInfo?.savedRequests ?? 0} évitées
              </span>
            </div>
          </div>
        </div>

        {/* Configuration Form (Protected by 2FA) */}
        <form onSubmit={handleSaveJsonBin} className="space-y-4 rounded-xl border border-white/[0.08] bg-[#080b11] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-sky-400" />
              <span>Identifiants & Clés d'Accès JSONBin.io</span>
            </span>
            <a
              href="https://jsonbin.io"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-sky-400 hover:underline inline-flex items-center gap-1 font-bold"
            >
              jsonbin.io <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Bin ID (Ex: 6730a4d5e41b4d34e449xxxx)
              </label>
              <input
                type="text"
                value={binIdInput}
                onChange={(e) => setBinIdInput(e.target.value)}
                placeholder="Identifiant du Bin"
                className="w-full rounded-lg border border-white/[0.08] bg-[#0e131d] px-3.5 py-2 text-xs text-white placeholder-slate-600 focus:border-sky-400 focus:outline-none font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Master Key ou Access Key (JSONBin)
              </label>
              <div className="relative">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="$2a$10$..."
                  className="w-full rounded-lg border border-white/[0.08] bg-[#0e131d] px-3.5 py-2 pr-10 text-xs text-white placeholder-slate-600 focus:border-sky-400 focus:outline-none font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-white"
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          {binFeedback && (
            <div
              className={`p-2.5 rounded-lg text-xs flex items-center gap-2 ${
                binFeedback.isError
                  ? 'bg-rose-500/10 border border-rose-500/40 text-rose-300'
                  : 'bg-emerald-500/10 border border-emerald-500/40 text-emerald-300'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{binFeedback.message}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleManualSyncToJsonBin}
                disabled={JSONBIN_TEMPORARILY_DISABLED || isSyncingBin || !jsonBinInfo?.configured}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-xs font-bold text-emerald-400 hover:bg-emerald-500/25 transition-all disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncingBin ? 'animate-spin' : ''}`} />
                <span>{JSONBIN_TEMPORARILY_DISABLED ? 'Archive (Firebase Actif)' : 'Sauvegarder vers JSONBin'}</span>
              </button>

              <button
                type="button"
                onClick={handlePullFromJsonBinNow}
                disabled={JSONBIN_TEMPORARILY_DISABLED || isSyncingBin || !jsonBinInfo?.configured}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] bg-[#0e131d] text-xs font-bold text-white hover:bg-white/[0.06] transition-all disabled:opacity-40"
              >
                <Server className="h-3.5 w-3.5" />
                <span>{JSONBIN_TEMPORARILY_DISABLED ? 'Archive conservée' : 'Restaurer depuis JSONBin'}</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={isSavingBin}
              className="flex items-center gap-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#080b11] px-4 py-2 text-xs font-bold transition-all disabled:opacity-50"
            >
              {isSavingBin ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Enregistrer & Tester la clé</span>
            </button>
          </div>
        </form>

        {/* Official 9 Records JSON Template & Copy */}
        <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#080b11] p-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-white block">
                Structure JSON Officielle (9 Relevés Quotidiens Certifiés)
              </span>
              <span className="text-[11px] text-slate-400">
                1 sync par jour du 02 au 10 nov. 2026 · Format conforme à coller directement sur JSONBin
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyOfficialTemplate}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0e131d] border border-white/[0.1] text-xs font-bold text-slate-200 hover:text-white hover:border-sky-400/50 transition-all"
            >
              {copiedBinJson ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copié !</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-sky-400" />
                  <span>Copier le JSON</span>
                </>
              )}
            </button>
          </div>

          <pre className="max-h-48 overflow-y-auto p-3 rounded-lg bg-[#0c1018] border border-white/[0.08] font-mono text-[10px] text-slate-300 leading-relaxed scrollbar-thin">
            {JSON.stringify(
              jsonBinInfo?.template || {
                exportedAt: '2026-11-10T17:24:51.128Z',
                project: 'Road to 2000 Elo',
                username: form.username,
                version: '2.0',
                recordsCount: OFFICIAL_DAILY_RECORDS.length,
                records: OFFICIAL_DAILY_RECORDS,
              },
              null,
              2
            )}
          </pre>
        </div>
      </div>
      </div>
      )}

      {/* SECTION: PARAMÈTRE FIREBASE (Vue PC) */}
      {activeSection === 'firebase' && (
        <div className="hidden sm:block">
          <FirebaseErrorBoundary fallbackTitle="Erreur dans l'explorateur Firebase">
            <FirebaseSettingsPanel
              username={form.username}
              settings={form}
              jsonBinHistory={syncHistory ?? getStoredSyncHistory(form.username)}
              onShowMessage={onShowMessage}
            />
          </FirebaseErrorBoundary>
        </div>
      )}

      {/* Secure Purge / Reset Modal with Mandatory Backup & Double 2FA */}
      <SecurePurgeModal
        isOpen={secureModalOpen}
        onClose={() => setSecureModalOpen(false)}
        onConfirm={handleExecuteSecureAction}
        actionType={secureModalAction}
        username={form.username}
        settings={form}
        syncHistory={getStoredSyncHistory(form.username)}
      />
    </div>
  );
};
