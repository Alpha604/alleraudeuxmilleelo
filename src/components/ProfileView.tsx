/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Crown,
  ExternalLink,
  Flame,
  Globe,
  Image as ImageIcon,
  Lock,
  MapPin,
  Milestone,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  Trophy,
  UserCheck,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  AppSettings,
  ChessComProfileResponse,
  ChessComStatsResponse,
  GameMode,
  GoogleAccountRecord,
  PersonalEloAccount,
  TrajectoryModel,
} from '../types/chess';
import {
  CHESS_AVATAR_PRESETS,
  resolveEffectiveAccountAvatar,
  resolveEffectiveAccountName,
  UserAvatar,
  validateAvatarInput,
} from '../utils/avatarPresets';
import { DEFAULT_MILESTONE_STEP, sanitizeMilestoneStep } from '../utils/eloEngine';

interface ProfileViewProps {
  username: string;
  profile?: ChessComProfileResponse;
  stats?: ChessComStatsResponse | null;
  settings: AppSettings;
  isAdmin: boolean;
  isOwner?: boolean;
  isReadOnlyViewer?: boolean;
  isSpectator?: boolean;
  currentGoogleAccount?: GoogleAccountRecord | null;
  personalAccount?: PersonalEloAccount | null;
  canEnablePersonalMode?: boolean;
  creationPaused?: boolean;
  creationPauseReason?: string;
  onUpdatePersonalGoals?: (patch: {
    selectedMode: 'auto' | GameMode;
    startElo: number;
    targetElo: number;
    startDate?: string;
    targetDate: string;
    milestoneStep?: number;
    trajectoryModel?: TrajectoryModel;
    autoSyncMinutes?: number;
  }) => Promise<void>;
  onReopenOnboarding?: () => void;
  onUpdateOwnProfile?: (patch: {
    customName?: string;
    customPhotoUrl?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  onShowMessage?: (msg: string, type?: 'success' | 'warning' | 'info', title?: string) => void;
  onBackToDashboard: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  username,
  profile,
  stats,
  settings,
  isOwner = false,
  isReadOnlyViewer = false,
  isSpectator,
  currentGoogleAccount = null,
  personalAccount = null,
  canEnablePersonalMode = false,
  creationPaused = false,
  creationPauseReason = '',
  onUpdatePersonalGoals,
  onReopenOnboarding,
  onUpdateOwnProfile,
  onShowMessage,
  onBackToDashboard,
}) => {
  const isAlphaRomeo = username.toLowerCase() === 'alpharomeo1500';
  const [showAvatarLightbox, setShowAvatarLightbox] = useState(false);
  const [draftName, setDraftName] = useState<string>(currentGoogleAccount?.customName || '');
  const [draftPhotoUrl, setDraftPhotoUrl] = useState<string>(
    currentGoogleAccount?.customPhotoUrl || ''
  );
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFormError, setProfileFormError] = useState<string | null>(null);

  // Personal Elo goals drafts
  const [goalModeDraft, setGoalModeDraft] = useState<'auto' | GameMode>(
    personalAccount?.selectedMode || 'rapid'
  );
  const [goalStartDraft, setGoalStartDraft] = useState<number>(personalAccount?.startElo || 800);
  const [goalTargetDraft, setGoalTargetDraft] = useState<number>(personalAccount?.targetElo || 2000);
  const [goalStartDateDraft, setGoalStartDateDraft] = useState<string>(
    personalAccount?.startDate ? personalAccount.startDate.slice(0, 10) : ''
  );
  const [goalDateDraft, setGoalDateDraft] = useState<string>(
    personalAccount?.targetDate ? personalAccount.targetDate.slice(0, 10) : ''
  );
  const [goalMilestoneStepDraft, setGoalMilestoneStepDraft] = useState<number>(
    sanitizeMilestoneStep(personalAccount?.milestoneStep)
  );
  const [goalTrajectoryDraft, setGoalTrajectoryDraft] = useState<TrajectoryModel>(
    personalAccount?.trajectoryModel || 'linear'
  );
  const [goalAutoSyncDraft, setGoalAutoSyncDraft] = useState<number>(
    typeof personalAccount?.autoSyncMinutes === 'number' ? personalAccount.autoSyncMinutes : 10
  );
  const [isSavingGoals, setIsSavingGoals] = useState(false);

  useEffect(() => {
    if (!personalAccount) return;
    setGoalModeDraft(personalAccount.selectedMode);
    setGoalStartDraft(personalAccount.startElo);
    setGoalTargetDraft(personalAccount.targetElo);
    setGoalStartDateDraft(personalAccount.startDate ? personalAccount.startDate.slice(0, 10) : '');
    setGoalDateDraft(personalAccount.targetDate.slice(0, 10));
    setGoalMilestoneStepDraft(sanitizeMilestoneStep(personalAccount.milestoneStep));
    setGoalTrajectoryDraft(personalAccount.trajectoryModel || 'linear');
    setGoalAutoSyncDraft(
      typeof personalAccount.autoSyncMinutes === 'number' ? personalAccount.autoSyncMinutes : 10
    );
  }, [
    personalAccount?.uid,
    personalAccount?.selectedMode,
    personalAccount?.startElo,
    personalAccount?.targetElo,
    personalAccount?.startDate,
    personalAccount?.targetDate,
    personalAccount?.milestoneStep,
    personalAccount?.trajectoryModel,
    personalAccount?.autoSyncMinutes,
  ]);

  useEffect(() => {
    setDraftName(currentGoogleAccount?.customName || '');
    setDraftPhotoUrl(currentGoogleAccount?.customPhotoUrl || '');
    setProfileFormError(null);
  }, [
    currentGoogleAccount?.uid,
    currentGoogleAccount?.customName,
    currentGoogleAccount?.customPhotoUrl,
  ]);

  useEffect(() => {
    if (!showAvatarLightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowAvatarLightbox(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAvatarLightbox]);

  // Format joined date
  const joinedDateFormatted = profile?.joined
    ? new Date(profile.joined * 1000).toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : 'Date non renseignée';

  // Stats helpers
  const bulletStats = stats?.chess_bullet;
  const blitzStats = stats?.chess_blitz;
  const rapidStats = stats?.chess_rapid;
  const puzzleStats = stats?.puzzle_rush;
  const tacticsStats = stats?.tactics;

  const currentBestRating = Math.max(
    bulletStats?.last?.rating || 0,
    blitzStats?.last?.rating || 0,
    rapidStats?.last?.rating || 0,
    settings.startElo
  );

  const progressPercent = Math.min(
    100,
    Math.max(
      0,
      Math.round(((currentBestRating - settings.startElo) / (settings.targetElo - settings.startElo)) * 100)
    )
  );

  const pointsRemaining = Math.max(0, settings.targetElo - currentBestRating);

  const renderGameModeCard = (
    title: string,
    modeStats: typeof bulletStats,
    accentColor: string,
    tag: string
  ) => {
    const lastRating = modeStats?.last?.rating ?? null;
    const bestRating = modeStats?.best?.rating ?? null;
    const bestDate = modeStats?.best?.date
      ? new Date(modeStats.best.date * 1000).toLocaleDateString('fr-FR', {
          month: 'short',
          year: 'numeric',
        })
      : null;
    const record = modeStats?.record;
    const totalGames = record ? record.win + record.loss + record.draw : 0;
    const winRate = totalGames > 0 && record ? Math.round((record.win / totalGames) * 100) : 0;

    return (
      <div className="rounded-2xl border border-neutral-800 bg-[#0c0f14] p-5 space-y-4 hover:border-neutral-700 transition-all shadow-lg">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${accentColor}`} />
            <h3 className="text-sm font-bold text-white tracking-wide uppercase">{title}</h3>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-400">
            {tag}
          </span>
        </div>

        {/* Big Rating Display */}
        <div className="flex items-baseline justify-between pt-1">
          <div>
            <span className="text-xs text-neutral-400 block font-sans">Classement Actuel</span>
            <span className="text-3xl font-black font-mono text-white tracking-tight">
              {lastRating !== null ? lastRating : '—'}
            </span>
          </div>
          {bestRating !== null && (
            <div className="text-right">
              <span className="text-[11px] text-slate-400 block">Record (Peak)</span>
              <span className="text-lg font-bold font-mono text-sky-400">{bestRating}</span>
              {bestDate && <span className="text-[9px] text-slate-400 block font-mono">{bestDate}</span>}
            </div>
          )}
        </div>

        {/* W/L/D Breakdown */}
        {record && totalGames > 0 ? (
          <div className="space-y-2 pt-2 border-t border-neutral-800/80">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-neutral-400 font-sans">{totalGames} parties jouées</span>
              <span className="text-[#10b981] font-bold">{winRate}% victoires</span>
            </div>

            {/* Proportion Bar */}
            <div className="h-2 w-full rounded-full bg-neutral-900 overflow-hidden flex">
              <div
                style={{ width: `${(record.win / totalGames) * 100}%` }}
                className="bg-[#10b981] h-full"
                title={`Victoires : ${record.win}`}
              />
              <div
                style={{ width: `${(record.draw / totalGames) * 100}%` }}
                className="bg-neutral-500 h-full"
                title={`Nulles : ${record.draw}`}
              />
              <div
                style={{ width: `${(record.loss / totalGames) * 100}%` }}
                className="bg-[#ef4444] h-full"
                title={`Défaites : ${record.loss}`}
              />
            </div>

            <div className="grid grid-cols-3 gap-1 text-center font-mono text-[11px] pt-1">
              <div className="p-1 rounded bg-[#10b981]/10 text-[#10b981]">
                <span className="font-bold">{record.win}</span> <span className="text-[9px] font-sans">V</span>
              </div>
              <div className="p-1 rounded bg-neutral-800/60 text-neutral-400">
                <span className="font-bold">{record.draw}</span> <span className="text-[9px] font-sans">N</span>
              </div>
              <div className="p-1 rounded bg-[#ef4444]/10 text-[#ef4444]">
                <span className="font-bold">{record.loss}</span> <span className="text-[9px] font-sans">D</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs text-neutral-400 pt-2 border-t border-neutral-800/80 font-mono">
            Aucune partie répertoriée dans ce format
          </div>
        )}

        {/* Link to best game if present */}
        {modeStats?.best?.game && (
          <a
            href={modeStats.best.game}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] text-sky-400 hover:underline pt-1"
          >
            <Trophy className="h-3 w-3" />
            <span>Voir la partie référence</span>
          </a>
        )}
      </div>
    );
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* Back button & Breadcrumb */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 text-neutral-200 hover:text-white text-xs font-bold transition-all active:scale-95 shadow-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Retour au Tableau de Bord</span>
        </button>

        <a
          href={`https://www.chess.com/member/${username}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-extrabold transition-all active:scale-95"
        >
          <span>Ouvrir sur Chess.com</span>
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      {/* Personal Elo Account Goal Settings OR Launch Onboarding CTA */}
      {!isOwner && personalAccount && onUpdatePersonalGoals && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!goalDateDraft || new Date(`${goalDateDraft}T23:59:59`).getTime() <= Date.now()) {
              onShowMessage?.('Veuillez choisir une date d’échéance future.', 'warning');
              return;
            }
            setIsSavingGoals(true);
            try {
              await onUpdatePersonalGoals({
                selectedMode: goalModeDraft,
                startElo: Math.max(0, Math.min(4000, Number(goalStartDraft) || 0)),
                targetElo: Math.max(100, Math.min(4000, Number(goalTargetDraft) || 2000)),
                startDate: goalStartDateDraft || personalAccount.startDate,
                targetDate: `${goalDateDraft}T23:59:59`,
                milestoneStep: sanitizeMilestoneStep(goalMilestoneStepDraft),
                trajectoryModel: goalTrajectoryDraft,
                autoSyncMinutes: Math.max(0, Math.min(1440, Number(goalAutoSyncDraft) || 0)),
              });
            } finally {
              setIsSavingGoals(false);
            }
          }}
          className="rounded-3xl border border-yellow-400/25 bg-[#0b0f17] p-5 sm:p-6 shadow-xl space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                <Target className="h-4 w-4 text-yellow-400" />
                <span>Mes Objectifs Road to {personalAccount.targetElo} Elo</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Profil Chess.com lié : <strong className="text-emerald-300">@{personalAccount.chessUsername}</strong>
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 text-[11px] font-semibold text-emerald-300">
              <Lock className="h-3.5 w-3.5" />
              <span>Lié exclusivement (déliable par l&apos;admin)</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Cadence suivie
              </label>
              <select
                value={goalModeDraft}
                onChange={(e) => setGoalModeDraft(e.target.value as 'auto' | GameMode)}
                className="w-full rounded-xl border border-white/15 bg-[#070a10] px-3 py-2 text-xs text-white focus:border-yellow-400 focus:outline-none"
              >
                <option value="rapid">Rapide</option>
                <option value="blitz">Blitz</option>
                <option value="bullet">Bullet</option>
                <option value="auto">Tous (Meilleur Elo)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Elo de départ
              </label>
              <input
                type="number"
                min={0}
                max={4000}
                value={goalStartDraft}
                onChange={(e) => setGoalStartDraft(Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-[#070a10] px-3 py-2 text-xs text-white tabular-nums focus:border-yellow-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Objectif Elo
              </label>
              <input
                type="number"
                min={100}
                max={4000}
                value={goalTargetDraft}
                onChange={(e) => setGoalTargetDraft(Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-[#070a10] px-3 py-2 text-xs text-white tabular-nums focus:border-yellow-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Date de début
              </label>
              <input
                type="date"
                value={goalStartDateDraft}
                onChange={(e) => setGoalStartDateDraft(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#070a10] px-3 py-2 text-xs text-white focus:border-yellow-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Échéance
              </label>
              <input
                type="date"
                value={goalDateDraft}
                onChange={(e) => setGoalDateDraft(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#070a10] px-3 py-2 text-xs text-white focus:border-yellow-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Modèle de trajectoire
              </label>
              <select
                value={goalTrajectoryDraft}
                onChange={(e) => setGoalTrajectoryDraft(e.target.value as TrajectoryModel)}
                className="w-full rounded-xl border border-white/15 bg-[#070a10] px-3 py-2 text-xs text-white focus:border-yellow-400 focus:outline-none"
              >
                <option value="linear">Linéaire (Recommandé)</option>
                <option value="milestones">Paliers Mensuels</option>
                <option value="custom">Personnalisé</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Synchronisation auto
              </label>
              <select
                value={goalAutoSyncDraft}
                onChange={(e) => setGoalAutoSyncDraft(Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-[#070a10] px-3 py-2 text-xs text-white focus:border-yellow-400 focus:outline-none"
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

          <div className="rounded-2xl border border-white/10 bg-[#070a10] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                <Milestone className="h-3.5 w-3.5 text-sky-400" />
                <span>Nombre de palier Elo (ex : 50 en 50, 100 en 100)</span>
              </label>
              <span className="text-[11px] font-mono font-bold text-sky-300 tabular-nums">
                Tous les {sanitizeMilestoneStep(goalMilestoneStepDraft)} Elo
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[25, 50, 100, 150, 200, 250].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setGoalMilestoneStepDraft(preset)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                    (goalMilestoneStepDraft || DEFAULT_MILESTONE_STEP) === preset
                      ? 'bg-yellow-400 text-slate-950'
                      : 'border border-white/10 bg-[#0b0f17] text-slate-300 hover:border-white/25'
                  }`}
                >
                  {preset}
                </button>
              ))}
              <div className="flex items-center gap-1.5 ml-auto">
                <span className="text-[11px] text-slate-400">Libre :</span>
                <input
                  type="number"
                  min={10}
                  max={1000}
                  step={5}
                  value={goalMilestoneStepDraft}
                  onChange={(e) =>
                    setGoalMilestoneStepDraft(
                      Math.max(10, Math.min(1000, Number(e.target.value) || 100))
                    )
                  }
                  className="w-20 rounded-lg border border-white/15 bg-[#0b0f17] px-2.5 py-1 text-xs font-mono text-white tabular-nums focus:border-yellow-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSavingGoals}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 text-xs font-extrabold transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{isSavingGoals ? 'Enregistrement...' : 'Mettre à jour mes objectifs'}</span>
            </button>
          </div>
        </form>
      )}

      {!isOwner && !personalAccount && canEnablePersonalMode && onReopenOnboarding && (
        <div
          className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            creationPaused
              ? 'border-amber-400/35 bg-amber-500/[0.07]'
              : 'border-yellow-400/30 bg-yellow-400/[0.06]'
          }`}
        >
          <div className="space-y-1">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              {creationPaused ? (
                <Lock className="h-4 w-4 text-amber-400" />
              ) : (
                <Sparkles className="h-4 w-4 text-yellow-400" />
              )}
              <span>
                {creationPaused
                  ? 'Création de nouveaux comptes temporairement suspendue'
                  : 'Créer votre propre espace Road to 2000 Elo'}
              </span>
            </h2>
            <p className="text-xs text-slate-300">
              {creationPaused
                ? creationPauseReason ||
                  "L'administrateur a suspendu temporairement la création de nouveaux comptes personnels."
                : 'Liez votre propre compte Chess.com pour suivre votre progression et vos objectifs personnels.'}
            </p>
          </div>
          <button
            type="button"
            disabled={creationPaused}
            onClick={onReopenOnboarding}
            className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 text-xs font-bold transition-colors disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            {creationPaused ? (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>Créations suspendues</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Configurer mon compte</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Connected Google User Personalization Card */}
      {currentGoogleAccount && onUpdateOwnProfile && (
        (() => {
          const isValidated = isOwner || currentGoogleAccount.canEditProfile;
          const canEditName = isValidated && (isOwner || !currentGoogleAccount.nameLocked);
          const canEditAvatar = isValidated && (isOwner || !currentGoogleAccount.avatarLocked);
          const effectivePreviewAvatar = draftPhotoUrl.trim() || currentGoogleAccount.photoUrl || '';
          const effectivePreviewName =
            draftName.trim() || resolveEffectiveAccountName(currentGoogleAccount);
          const hasChanges =
            draftName.trim() !== (currentGoogleAccount.customName || '').trim() ||
            draftPhotoUrl.trim() !== (currentGoogleAccount.customPhotoUrl || '').trim();

          const handleSaveOwnProfile = async (e: React.FormEvent) => {
            e.preventDefault();
            setProfileFormError(null);
            if (!isValidated) return;

            const avatarCheck = validateAvatarInput(draftPhotoUrl);
            if (canEditAvatar && !avatarCheck.valid) {
              setProfileFormError(avatarCheck.error || 'Avatar invalide.');
              return;
            }

            setIsSavingProfile(true);
            try {
              const res = await onUpdateOwnProfile({
                ...(canEditName ? { customName: draftName.trim() } : {}),
                ...(canEditAvatar ? { customPhotoUrl: avatarCheck.cleaned } : {}),
              });
              if (!res.success) {
                setProfileFormError(res.error || 'Échec de l’enregistrement.');
                onShowMessage?.(res.error || 'Échec de l’enregistrement.', 'warning', 'Profil');
              } else {
                onShowMessage?.(
                  'Votre profil personnalisé a été enregistré et synchronisé.',
                  'success',
                  'Profil mis à jour'
                );
              }
            } finally {
              setIsSavingProfile(false);
            }
          };

          return (
            <section className="rounded-3xl border border-white/[0.08] bg-[#0b0f17] p-5 sm:p-6 shadow-xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
                <div className="flex items-center gap-3.5 min-w-0">
                  <UserAvatar
                    photoUrl={effectivePreviewAvatar}
                    name={effectivePreviewName}
                    size="lg"
                    rounded="2xl"
                    borderClassName="border-2 border-[#facc15]/60"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base sm:text-lg font-extrabold text-white truncate">
                        {effectivePreviewName}
                      </h2>
                      {currentGoogleAccount.customTag && (
                        <span className="px-2 py-0.5 rounded-lg bg-[#facc15]/15 border border-[#facc15]/35 text-[#fde047] text-[10px] font-bold">
                          {currentGoogleAccount.customTag}
                        </span>
                      )}
                      {isOwner ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                          <ShieldCheck className="h-3 w-3" />
                          Propriétaire
                        </span>
                      ) : isValidated ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                          <UserCheck className="h-3 w-3" />
                          Profil validé
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-500/15 border border-slate-500/35 text-slate-300 text-[10px] font-bold">
                          <Lock className="h-3 w-3" />
                          Validation admin requise
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-slate-400 truncate">
                      {currentGoogleAccount.email}
                      {isReadOnlyViewer ? ' · Consultation lecture seule' : ''}
                    </p>
                  </div>
                </div>

                {!isValidated && (
                  <div className="rounded-2xl border border-sky-500/25 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-200 max-w-md">
                    Votre compte doit être <strong>validé par l&apos;administrateur</strong> avant de pouvoir modifier votre pseudo ou votre photo de profil.
                  </div>
                )}
              </div>

              {isValidated && (
                <form onSubmit={handleSaveOwnProfile} className="space-y-5">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Pseudo editor */}
                    <div className="rounded-2xl border border-white/[0.07] bg-[#070a10] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                          Mon Pseudo affiché
                        </label>
                        {!isOwner && currentGoogleAccount.nameLocked && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/15 border border-red-500/30 text-red-300 text-[10px] font-bold">
                            <Lock className="h-3 w-3" />
                            Bloqué par l&apos;admin
                          </span>
                        )}
                      </div>

                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => {
                          setDraftName(e.target.value);
                          setProfileFormError(null);
                        }}
                        disabled={!canEditName}
                        maxLength={80}
                        placeholder={currentGoogleAccount.googleDisplayName || 'Votre pseudo sur le site'}
                        className="w-full rounded-xl border border-white/[0.1] bg-[#0c111b] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#facc15]/60 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                      />

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Nom Google d&apos;origine : {currentGoogleAccount.googleDisplayName || '—'}</span>
                        <span className="font-mono">{draftName.length}/80</span>
                      </div>
                    </div>

                    {/* Photo / PDP editor */}
                    <div className="rounded-2xl border border-white/[0.07] bg-[#070a10] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                          <ImageIcon className="h-3.5 w-3.5 text-[#facc15]" />
                          <span>Photo de profil (PDP)</span>
                        </label>
                        {!isOwner && currentGoogleAccount.avatarLocked ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/15 border border-red-500/30 text-red-300 text-[10px] font-bold">
                            <Lock className="h-3 w-3" />
                            Bloquée par l&apos;admin
                          </span>
                        ) : (
                          draftPhotoUrl && (
                            <button
                              type="button"
                              onClick={() => setDraftPhotoUrl('')}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Photo Google</span>
                            </button>
                          )
                        )}
                      </div>

                      <input
                        type="url"
                        value={draftPhotoUrl.startsWith('preset:') ? '' : draftPhotoUrl}
                        onChange={(e) => {
                          setDraftPhotoUrl(e.target.value);
                          setProfileFormError(null);
                        }}
                        disabled={!canEditAvatar}
                        maxLength={500}
                        placeholder="https://... (ou choisissez un avatar ci-dessous)"
                        className="w-full rounded-xl border border-white/[0.1] bg-[#0c111b] px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-slate-500 focus:border-[#facc15]/60 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                      />

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                          <Sparkles className="h-3 w-3 text-[#facc15]" />
                          <span>Avatars Échecs prédéfinis :</span>
                        </span>
                        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                          {CHESS_AVATAR_PRESETS.map((preset) => {
                            const selected = draftPhotoUrl === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={!canEditAvatar}
                                onClick={() => {
                                  setDraftPhotoUrl(selected ? '' : preset.id);
                                  setProfileFormError(null);
                                }}
                                title={preset.label}
                                className={`relative flex items-center justify-center p-1.5 rounded-xl border transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                                  selected
                                    ? 'border-[#facc15] bg-[#facc15]/15 ring-2 ring-[#facc15]/30'
                                    : 'border-white/[0.08] bg-white/[0.02] hover:border-white/25'
                                }`}
                              >
                                <UserAvatar photoUrl={preset.id} name={preset.label} size="sm" rounded="xl" />
                                {selected && (
                                  <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-[#facc15] text-black flex items-center justify-center">
                                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {profileFormError && (
                    <div className="rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 px-3.5 py-2.5 text-xs text-rose-200">
                      {profileFormError}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-slate-400">
                      Visible en direct dans votre barre de navigation et votre fiche.
                    </span>
                    <button
                      type="submit"
                      disabled={isSavingProfile || (!hasChanges && !isSavingProfile) || (!canEditName && !canEditAvatar)}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#facc15] hover:bg-[#eab308] text-black text-xs font-extrabold transition-all active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {isSavingProfile ? (
                        <>
                          <span className="h-3.5 w-3.5 rounded-full border-2 border-black border-t-transparent animate-spin" />
                          <span>Enregistrement...</span>
                        </>
                      ) : (
                        <>
                          <Save className="h-3.5 w-3.5" />
                          <span>Enregistrer mon profil</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </section>
          );
        })()
      )}

      {/* Hero Profile Banner */}
      <div className="relative rounded-3xl border border-white/[0.08] bg-[#0e131d] overflow-hidden">
        {/* Subtle stylized background */}
        {profile?.avatar ? (
          <div
            className="absolute inset-0 bg-cover bg-center blur-2xl scale-125 opacity-25 pointer-events-none"
            style={{ backgroundImage: `url(${profile.avatar})` }}
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-r from-sky-400/10 via-[#080b11] to-slate-900/40 pointer-events-none" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#0e131d]/85 to-[#0e131d]" />

        {/* Content container */}
        <div className="relative z-10 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
            {/* Large avatar photo */}
            <div className="relative shrink-0">
              {profile?.avatar ? (
                <button
                  type="button"
                  onClick={() => setShowAvatarLightbox(true)}
                  title="Cliquer pour afficher la photo de profil en grand"
                  className="relative group block cursor-zoom-in focus:outline-none"
                >
                  <img
                    src={profile.avatar}
                    alt={profile.name || username}
                    referrerPolicy="no-referrer"
                    className="h-28 w-28 sm:h-32 sm:w-32 md:h-36 md:w-36 rounded-3xl border-2 border-sky-400/80 object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                  <div className="absolute inset-0 rounded-3xl bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-black/80 border border-sky-400/50 text-sky-400 text-[10px] font-bold">
                      <ZoomIn className="h-3.5 w-3.5" />
                      <span>Voir en grand</span>
                    </div>
                  </div>
                  <div className="absolute -bottom-2 -right-2 p-1.5 rounded-xl bg-[#080b11] border border-white/[0.12]">
                    <Crown className="h-4 w-4 text-sky-400" />
                  </div>
                </button>
              ) : (
                <div className="flex h-28 w-28 sm:h-32 sm:w-32 md:h-36 md:w-36 items-center justify-center rounded-3xl border-2 border-sky-400/80 bg-[#080b11] text-3xl sm:text-4xl font-black text-sky-400">
                  {username.substring(0, 2).toUpperCase()}
                </div>
              )}
            </div>

            {/* Main Player Info */}
            <div className="flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-black text-white font-display tracking-tight">
                  {profile?.name || username}
                </h1>
                {isOwner && isAlphaRomeo ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-400/15 border border-sky-400/35 text-sky-400 text-xs font-bold uppercase tracking-wider">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Admin Maître
                  </span>
                ) : isSpectator ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-400 text-xs font-bold uppercase tracking-wider">
                    Spectateur
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-xs font-bold uppercase tracking-wider">
                    Joueur Officiel
                  </span>
                )}
                {profile?.status && (
                  <span className="text-xs px-2.5 py-0.5 rounded-lg bg-white/[0.06] text-slate-300 font-mono">
                    {profile.status}
                  </span>
                )}
              </div>

              <div className="text-sm font-mono text-sky-400 font-semibold">
                @{username}
              </div>

              {/* Meta items */}
              <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs text-slate-300 pt-1">
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  <span>Inscrit le {joinedDateFormatted}</span>
                </div>
                {profile?.location && (
                  <div className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-500" />
                    <span>{profile.location}</span>
                  </div>
                )}
                {profile?.country && (
                  <div className="flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-slate-500" />
                    <span>{profile.country.split('/').pop()}</span>
                  </div>
                )}
                {profile?.followers !== undefined && (
                  <div className="flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-slate-500" />
                    <span>{profile.followers} abonnés</span>
                  </div>
                )}
                {profile?.league && (
                  <div className="flex items-center gap-1.5">
                    <Trophy className="h-3.5 w-3.5 text-sky-400" />
                    <span>Ligue : {profile.league}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Target Elo Progress Highlight Bar */}
          <div className="pt-4 border-t border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-300 flex items-center gap-1.5">
                <Target className="h-4 w-4 text-sky-400" />
                Progression vers l'objectif {settings.targetElo} Elo
              </span>
              <span className="font-mono text-sky-400 font-extrabold">{progressPercent}% accompli</span>
            </div>
            <div className="h-3 w-full rounded-full bg-[#080b11] border border-white/[0.08] overflow-hidden p-0.5">
              <div
                style={{ width: `${progressPercent}%` }}
                className="h-full rounded-full bg-gradient-to-r from-sky-600 via-sky-400 to-slate-100 transition-all duration-500"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums">
              <span>Départ : {settings.startElo} Elo</span>
              <span>Actuel : <strong className="text-white">{currentBestRating} Elo</strong></span>
              <span>Reste : <strong className="text-sky-400">{pointsRemaining} pts</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* Grid of Game Mode Ratings */}
      <div className="space-y-3">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Swords className="h-4 w-4 text-sky-400" />
          <span>Cadences de Jeu Principales</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {renderGameModeCard('Blitz (Cadence reine)', blitzStats, 'bg-sky-400', '3 - 5 min')}
          {renderGameModeCard('Rapide', rapidStats, 'bg-emerald-400', '10 - 15 min')}
          {renderGameModeCard('Bullet', bulletStats, 'bg-indigo-400', '1 - 2 min')}
        </div>
      </div>

      {/* Tactical & Special Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Puzzle Rush */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wide">Puzzle Rush</h3>
          </div>
          {puzzleStats?.best ? (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-[#080b11] border border-white/[0.07]">
                <span className="text-xs text-slate-400 block">Meilleur Score</span>
                <span className="text-2xl font-extrabold font-mono text-sky-400 tabular-nums">
                  {puzzleStats.best.score}
                </span>
                <span className="text-[10px] text-slate-400 block font-sans">problèmes résolus</span>
              </div>
              <div className="p-3 rounded-xl bg-[#080b11] border border-white/[0.07]">
                <span className="text-xs text-slate-400 block">Total Tentatives</span>
                <span className="text-2xl font-extrabold font-mono text-white tabular-nums">
                  {puzzleStats.best.total_attempts}
                </span>
                <span className="text-[10px] text-slate-400 block font-sans">sessions</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 font-mono">Aucun score Puzzle Rush enregistré.</p>
          )}
        </div>

        {/* Tactiques Générales */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wide">Tactiques & Puzzles</h3>
          </div>
          {tacticsStats?.highest ? (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-[#080b11] border border-white/[0.07]">
                <span className="text-xs text-slate-400 block">Plus Haut Elo</span>
                <span className="text-2xl font-extrabold font-mono text-indigo-400 tabular-nums">
                  {tacticsStats.highest.rating}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#080b11] border border-white/[0.07]">
                <span className="text-xs text-slate-400 block">Date du Pic</span>
                <span className="text-sm font-bold font-mono text-white pt-1 block">
                  {new Date(tacticsStats.highest.date * 1000).toLocaleDateString('fr-FR', {
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 font-mono">Aucune statistique tactique disponible.</p>
          )}
        </div>
      </div>

      {/* Extra-Large Avatar Lightbox Modal */}
      {showAvatarLightbox && profile?.avatar && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-sm modal-backdrop-enter"
          onClick={() => setShowAvatarLightbox(false)}
        >
          <div
            className="relative w-full max-w-lg max-h-[90vh] rounded-3xl border border-white/[0.1] bg-[#0e131d] shadow-2xl flex flex-col overflow-hidden modal-panel-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between px-4 sm:px-8 py-4 border-b border-white/[0.08] bg-[#0c1018] shrink-0">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-black text-white truncate">
                  {profile.name || username}
                </h3>
                <span className="text-xs font-mono text-sky-400">@{username}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAvatarLightbox(false)}
                className="h-10 w-10 rounded-xl bg-[#080b11] border border-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
                title="Fermer (Échap)"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-6 sm:p-10 flex flex-col items-center justify-center">
              <div className="w-full max-w-lg my-auto flex flex-col items-center space-y-5">

            <div className="relative rounded-3xl overflow-hidden border-2 border-sky-400/70 bg-[#080b11]">
              <img
                src={profile.avatar}
                alt={profile.name || username}
                referrerPolicy="no-referrer"
                className="w-72 h-72 sm:w-96 sm:h-96 object-cover"
              />
            </div>

            <div className="w-full flex items-center justify-between gap-3 pt-1">
              <a
                href={profile.avatar}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-sky-400 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Ouvrir l'image originale</span>
              </a>
              <button
                type="button"
                onClick={() => setShowAvatarLightbox(false)}
                className="px-4 py-2 rounded-xl bg-sky-400 text-slate-950 text-xs font-extrabold hover:bg-sky-300 transition-colors"
              >
                Fermer
              </button>
            </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
