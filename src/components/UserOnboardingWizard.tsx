/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Loader2,
  Lock,
  Milestone,
  PauseCircle,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  UserCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  ChessComProfileResponse,
  ChessComStatsResponse,
  GameMode,
  PersonalEloAccount,
  SyncRecord,
  TrajectoryModel,
} from '../types/chess';
import { fetchChessComData } from '../utils/chessApi';
import {
  checkChessUsernameAvailability,
  createPersonalAccountWithInitialSync,
  resolveBestFromRatings,
  sanitizeChessUsername,
} from '../utils/personalAccounts';
import { DEFAULT_MILESTONE_STEP, sanitizeMilestoneStep } from '../utils/eloEngine';
import { formatParisTimestamp, formatSuspensionRemaining } from '../utils/avatarPresets';
import { BrandLogo } from './BrandLogo';

const CHESSCOM_LOGO_URL = 'https://img.icons8.com/color/1200/chess-com.jpg';
const LICHESS_LOGO_URL =
  'https://tse3.mm.bing.net/th/id/OIP.b1iTHrzQ3nsh5_DBIyPJFQHaHa?r=0&rs=1&pid=ImgDetMain&o=7&rm=3';

interface UserOnboardingWizardProps {
  uid: string;
  email: string;
  googleDisplayName: string;
  googlePhotoUrl: string;
  creationPaused?: boolean;
  creationPausedUntil?: number;
  creationPauseReason?: string;
  onComplete: (result: {
    account: PersonalEloAccount;
    initialHistory: SyncRecord[];
    stats?: ChessComStatsResponse | null;
    profile?: ChessComProfileResponse | null;
  }) => void;
  onStayReadOnly: () => void;
}

type WizardStep = 'welcome' | 'platform' | 'chess_profile' | 'goals' | 'launch';

function getDefaultTargetDateInput(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTodayDateInput(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTodayStartDateInput(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getModeEloFromStats(
  stats: ChessComStatsResponse | null,
  mode: 'auto' | GameMode
): number {
  const bullet = stats?.chess_bullet?.last?.rating ?? 0;
  const blitz = stats?.chess_blitz?.last?.rating ?? 0;
  const rapid = stats?.chess_rapid?.last?.rating ?? 0;
  if (mode === 'bullet') return bullet || blitz || rapid || 800;
  if (mode === 'blitz') return blitz || rapid || bullet || 800;
  if (mode === 'rapid') return rapid || blitz || bullet || 800;
  return resolveBestFromRatings({ bullet, blitz, rapid }, 'auto').bestRating || 800;
}

const STEP_INDEX: Record<WizardStep, number> = {
  welcome: 0,
  platform: 1,
  chess_profile: 2,
  goals: 3,
  launch: 4,
};

export const UserOnboardingWizard: React.FC<UserOnboardingWizardProps> = ({
  uid,
  email,
  googleDisplayName,
  googlePhotoUrl,
  creationPaused = false,
  creationPausedUntil = 0,
  creationPauseReason = '',
  onComplete,
  onStayReadOnly,
}) => {
  const [step, setStep] = useState<WizardStep>('welcome');
  const [selectedPlatform, setSelectedPlatform] = useState<'chesscom'>('chesscom');
  const [lichessHint, setLichessHint] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!creationPaused || !creationPausedUntil || creationPausedUntil <= 0) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [creationPaused, creationPausedUntil]);

  const effectiveCreationPaused =
    Boolean(creationPaused) && (!creationPausedUntil || creationPausedUntil > nowTick);

  // Chess.com verification state
  const [usernameInput, setUsernameInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifiedUsername, setVerifiedUsername] = useState<string | null>(null);
  const [verifiedProfile, setVerifiedProfile] = useState<ChessComProfileResponse | null>(null);
  const [verifiedStats, setVerifiedStats] = useState<ChessComStatsResponse | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Image fallbacks for platform logos
  const [chessLogoFailed, setChessLogoFailed] = useState(false);
  const [lichessLogoFailed, setLichessLogoFailed] = useState(false);

  // Goals state
  const [selectedMode, setSelectedMode] = useState<'auto' | GameMode>('rapid');
  const [startElo, setStartElo] = useState<number>(800);
  const [targetElo, setTargetElo] = useState<number>(2000);
  const [startDateInput, setStartDateInput] = useState<string>(getTodayStartDateInput());
  const [targetDateInput, setTargetDateInput] = useState<string>(getDefaultTargetDateInput());
  const [milestoneStep, setMilestoneStep] = useState<number>(DEFAULT_MILESTONE_STEP);
  const [trajectoryModel, setTrajectoryModel] = useState<TrajectoryModel>('linear');
  const [goalsError, setGoalsError] = useState<string | null>(null);
  const [savingAccount, setSavingAccount] = useState(false);

  // Created result stored for Step 4 animated welcome screen
  const [createdResult, setCreatedResult] = useState<{
    account: PersonalEloAccount;
    initialHistory: SyncRecord[];
    stats?: ChessComStatsResponse | null;
    profile?: ChessComProfileResponse | null;
  } | null>(null);

  const firstName = useMemo(() => {
    const clean = (googleDisplayName || email.split('@')[0] || 'Joueur').trim();
    return clean.split(/\s+/)[0] || 'Joueur';
  }, [googleDisplayName, email]);

  const handleUsernameInputChange = (val: string) => {
    setUsernameInput(val);
    setVerifyError(null);
    if (verifiedUsername && sanitizeChessUsername(val) !== verifiedUsername) {
      setVerifiedUsername(null);
      setVerifiedProfile(null);
      setVerifiedStats(null);
    }
  };

  const handleVerifyChessCom = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = sanitizeChessUsername(usernameInput);
    if (!cleaned || cleaned.length < 2) {
      setVerifyError('Veuillez saisir un pseudo Chess.com valide (au moins 2 caractères).');
      return;
    }

    setVerifying(true);
    setVerifyError(null);
    setAvatarFailed(false);

    try {
      const res = await fetchChessComData(cleaned);
      if (!res.success || !res.stats) {
        setVerifiedUsername(null);
        setVerifiedProfile(null);
        setVerifiedStats(null);
        setVerifyError(
          res.error ||
            `Impossible de trouver le joueur "${cleaned}" sur Chess.com. Vérifiez l'orthographe exacte.`
        );
        return;
      }

      const confirmedUser = sanitizeChessUsername(res.profile?.username || cleaned) || cleaned;
      const availability = await checkChessUsernameAvailability(confirmedUser, uid);
      if (!availability.available) {
        setVerifiedUsername(null);
        setVerifiedProfile(null);
        setVerifiedStats(null);
        setVerifyError(
          availability.reason ||
            `Le compte Chess.com @${confirmedUser} est déjà lié à un autre espace. Demandez à l’administrateur de le délier.`
        );
        return;
      }

      setVerifiedUsername(confirmedUser);
      setVerifiedProfile(res.profile || { username: confirmedUser });
      setVerifiedStats(res.stats);

      // Pick best natural starting cadence & Elo automatically
      const hasRapid = (res.stats.chess_rapid?.last?.rating ?? 0) > 0;
      const hasBlitz = (res.stats.chess_blitz?.last?.rating ?? 0) > 0;
      const hasBullet = (res.stats.chess_bullet?.last?.rating ?? 0) > 0;
      const initialMode: 'auto' | GameMode = hasRapid
        ? 'rapid'
        : hasBlitz
          ? 'blitz'
          : hasBullet
            ? 'bullet'
            : 'auto';
      setSelectedMode(initialMode);
      const seededStart = getModeEloFromStats(res.stats, initialMode);
      setStartElo(seededStart);
      if (seededStart >= 1950) {
        setTargetElo(Math.min(4000, Math.ceil((seededStart + 200) / 100) * 100));
      } else {
        setTargetElo(2000);
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleModeChange = (mode: 'auto' | GameMode) => {
    setSelectedMode(mode);
    if (verifiedStats) {
      setStartElo(getModeEloFromStats(verifiedStats, mode));
    }
  };

  const goalSummary = useMemo(() => {
    const startMs = Date.now();
    const endMs = new Date(`${targetDateInput}T23:59:59`).getTime();
    const diffDays = Number.isFinite(endMs)
      ? Math.max(1, Math.ceil((endMs - startMs) / (1000 * 60 * 60 * 24)))
      : 365;
    const pointsNeeded = Math.max(0, Math.round(targetElo - startElo));
    const pacePerDay = pointsNeeded > 0 ? (pointsNeeded / diffDays).toFixed(2) : '0.00';
    return { diffDays, pointsNeeded, pacePerDay };
  }, [startElo, targetElo, targetDateInput]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveCreationPaused) {
      setGoalsError(
        creationPauseReason ||
          'La création de nouveaux espaces personnels est temporairement suspendue par l’administrateur.'
      );
      return;
    }
    if (!verifiedUsername || !verifiedStats) {
      setStep('chess_profile');
      return;
    }

    if (!Number.isFinite(targetElo) || targetElo < 200 || targetElo > 4000) {
      setGoalsError("L'objectif Elo doit être compris entre 200 et 4000.");
      return;
    }

    if (!targetDateInput || new Date(`${targetDateInput}T23:59:59`).getTime() <= Date.now()) {
      setGoalsError("Veuillez choisir une date d'échéance future.");
      return;
    }

    setSavingAccount(true);
    setGoalsError(null);
    try {
      const created = await createPersonalAccountWithInitialSync({
        uid,
        email,
        chessUsername: verifiedUsername,
        chessAvatarUrl: verifiedProfile?.avatar || '',
        stats: verifiedStats,
        selectedMode,
        startElo,
        targetElo,
        startDate: startDateInput,
        targetDate: `${targetDateInput}T23:59:59`,
        milestoneStep: sanitizeMilestoneStep(milestoneStep),
        trajectoryModel,
      });
      setCreatedResult({
        account: created.account,
        initialHistory: created.initialHistory,
        stats: verifiedStats,
        profile: verifiedProfile,
      });
      setStep('launch');
    } catch (err: any) {
      setGoalsError(
        err?.message || "Erreur lors de l'enregistrement de votre espace personnel."
      );
    } finally {
      setSavingAccount(false);
    }
  };

  const stepNumber = STEP_INDEX[step];
  const cadenceLabel =
    selectedMode === 'auto'
      ? 'Tous (Meilleur Elo)'
      : selectedMode === 'rapid'
        ? 'Rapide'
        : selectedMode === 'blitz'
          ? 'Blitz'
          : 'Bullet';

  return (
    <div className="min-h-screen bg-[#0a0c10] text-slate-100 relative overflow-hidden flex items-center justify-center p-4 sm:p-6">
      {/* Calm architectural ambient background */}
      <div
        className="pointer-events-none fixed inset-0 opacity-70"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(circle at 20% 15%, rgba(250, 204, 21, 0.08), transparent 45%), radial-gradient(circle at 82% 85%, rgba(56, 189, 248, 0.07), transparent 45%)',
        }}
      />

      <div className="relative z-10 w-full max-w-2xl">
        {/* Progress bar header (steps 1..3) */}
        {step !== 'welcome' && step !== 'launch' && (
          <div className="mb-5 px-1 onboard-fade-up">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span className="font-medium text-slate-300">
                Configuration de votre espace personnel
              </span>
              <span className="tabular-nums font-semibold text-yellow-400">
                Étape {stepNumber} / 3
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-yellow-400 to-emerald-400 transition-all duration-500 ease-out"
                style={{ width: `${(stepNumber / 3) * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* Main Card */}
        <div className="relative rounded-3xl border border-white/10 bg-[#0f1217]/95 backdrop-blur-xl shadow-2xl shadow-black/70 overflow-hidden">
          <div className="h-px w-full bg-gradient-to-r from-transparent via-yellow-400/35 to-transparent" />

          {/* STEP 0: WELCOME */}
          {step === 'welcome' && (
            <div key="welcome" className="p-6 sm:p-10 text-center">
              <div className="relative mx-auto w-20 h-20 mb-6 onboard-crest-reveal">
                <div className="absolute -inset-2 rounded-3xl bg-yellow-400/15 blur-xl onboard-ring-pulse" />
                <div className="relative w-20 h-20 rounded-2xl border border-yellow-400/25 bg-[#141821] flex items-center justify-center shadow-lg">
                  <BrandLogo size="lg" variant="icon" />
                </div>
              </div>

              <div className="onboard-fade-up">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-slate-300 mb-4">
                  {googlePhotoUrl ? (
                    <img
                      src={googlePhotoUrl}
                      alt={firstName}
                      referrerPolicy="no-referrer"
                      className="w-4 h-4 rounded-full object-cover"
                    />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
                  )}
                  <span className="truncate max-w-[240px]">Connecté : {email}</span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-3">
                  Bienvenue {firstName} sur{' '}
                  <span className="text-yellow-400">Road to 2000 Elo</span>
                </h1>
                <p className="text-sm sm:text-base text-slate-400 max-w-lg mx-auto leading-relaxed">
                  Créez votre propre tableau de bord connecté à votre profil d'échecs, avec vos
                  propres objectifs Elo, votre courbe de progression et votre journal quotidien.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left my-7 onboard-fade-up-delay-1">
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
                  <div className="w-8 h-8 rounded-lg bg-yellow-400/10 border border-yellow-400/20 flex items-center justify-center mb-2.5">
                    <UserCheck className="w-4 h-4 text-yellow-400" />
                  </div>
                  <p className="text-xs font-semibold text-white">Profil lié en direct</p>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    Vérification immédiate de votre compte Chess.com et import de vos cotes.
                  </p>
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
                  <div className="w-8 h-8 rounded-lg bg-sky-400/10 border border-sky-400/20 flex items-center justify-center mb-2.5">
                    <Target className="w-4 h-4 text-sky-400" />
                  </div>
                  <p className="text-xs font-semibold text-white">Objectifs sur mesure</p>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    Choisissez votre cadence (Rapide, Blitz, Bullet ou Toutes) et votre échéance.
                  </p>
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-400/10 border border-emerald-400/20 flex items-center justify-center mb-2.5">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                  </div>
                  <p className="text-xs font-semibold text-white">Espace 100% isolé</p>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    Vos données, courbes et relevés vous appartiennent et sont synchronisés.
                  </p>
                </div>
              </div>

              {effectiveCreationPaused && (
                <div className="mb-6 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-left space-y-2 onboard-fade-up-delay-1">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                    <PauseCircle className="w-4 h-4 shrink-0" />
                    <span>Création de comptes temporairement suspendue</span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {creationPauseReason ||
                      "L'administrateur a momentanément mis en pause la création de nouveaux espaces personnels. Les comptes déjà existants restent accessibles."}
                  </p>
                  {creationPausedUntil > nowTick && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-black/35 px-3 py-2 text-[11px] font-mono text-amber-200">
                      <span>Réouverture : {formatParisTimestamp(creationPausedUntil)}</span>
                      <span className="font-bold text-white tabular-nums">
                        {formatSuspensionRemaining(creationPausedUntil, nowTick)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 onboard-fade-up-delay-2">
                <button
                  type="button"
                  disabled={effectiveCreationPaused}
                  onClick={() => setStep('platform')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 font-semibold text-sm transition-all shadow-lg shadow-yellow-400/15 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  {effectiveCreationPaused ? (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Créations suspendues</span>
                    </>
                  ) : (
                    <>
                      <span>Créer mon compte Road to 2000</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onStayReadOnly}
                  className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-3 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Consulter @alpharomeo1500 en lecture seule
                </button>
              </div>
            </div>
          )}

          {/* STEP 1: PLATFORM CHOICE */}
          {step === 'platform' && (
            <div key="platform" className="p-6 sm:p-8 onboard-fade-up">
              <div className="mb-6">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-yellow-400">
                  Plateforme d'échecs
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white mt-1">
                  Où jouez-vous vos parties classées ?
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Sélectionnez votre plateforme principale pour synchroniser vos classements Elo.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Chess.com Card */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlatform('chesscom');
                    setLichessHint(false);
                  }}
                  className={`group relative text-left rounded-2xl p-5 border transition-all cursor-pointer ${
                    selectedPlatform === 'chesscom'
                      ? 'border-emerald-400/60 bg-emerald-500/[0.08] shadow-lg shadow-emerald-950/30'
                      : 'border-white/10 bg-white/[0.025] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="w-14 h-14 rounded-2xl bg-white/[0.06] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                      {!chessLogoFailed ? (
                        <img
                          src={CHESSCOM_LOGO_URL}
                          alt="Logo Chess.com"
                          referrerPolicy="no-referrer"
                          onError={() => setChessLogoFailed(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Crown className="w-7 h-7 text-emerald-400" />
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-semibold text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Disponible
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-white">Chess.com</h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Synchronisation officielle des cotes Rapide, Blitz, Bullet, Problèmes et photo
                    de profil.
                  </p>
                </button>

                {/* Lichess Card (Disabled / Soon) */}
                <button
                  type="button"
                  onClick={() => setLichessHint(true)}
                  aria-disabled="true"
                  className="relative text-left rounded-2xl p-5 border border-white/[0.07] bg-white/[0.015] opacity-65 hover:opacity-75 transition-opacity cursor-not-allowed"
                >
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="w-14 h-14 rounded-2xl bg-white/[0.06] border border-white/10 overflow-hidden flex items-center justify-center shrink-0 grayscale">
                      {!lichessLogoFailed ? (
                        <img
                          src={LICHESS_LOGO_URL}
                          alt="Logo Lichess"
                          referrerPolicy="no-referrer"
                          onError={() => setLichessLogoFailed(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Award className="w-7 h-7 text-slate-400" />
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 border border-white/10 text-[11px] font-medium text-slate-300">
                      <Lock className="w-3 h-3 text-slate-400" />
                      Bientôt
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-200">Lichess</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    L'intégration Lichess est temporairement indisponible. Utilisez Chess.com pour
                    le moment.
                  </p>
                </button>
              </div>

              {lichessHint && (
                <div className="mt-4 rounded-xl border border-sky-400/25 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>
                    Lichess arrive dans une prochaine mise à jour. Seul Chess.com est activé pour
                    le moment.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 mt-7 pt-5 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setStep('welcome')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Retour
                </button>
                <button
                  type="button"
                  onClick={() => setStep('chess_profile')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Continuer avec Chess.com</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: CHESS.COM USERNAME + API VERIFICATION */}
          {step === 'chess_profile' && (
            <div key="chess_profile" className="p-6 sm:p-8 onboard-fade-up">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-10 h-10 rounded-xl overflow-hidden border border-white/15 bg-white/[0.05] flex items-center justify-center shrink-0">
                  {!chessLogoFailed ? (
                    <img
                      src={CHESSCOM_LOGO_URL}
                      alt="Chess.com"
                      referrerPolicy="no-referrer"
                      onError={() => setChessLogoFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Crown className="w-5 h-5 text-emerald-400" />
                  )}
                </div>
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    Vérification API Chess.com
                  </span>
                  <h2 className="text-xl font-bold text-white">
                    Quel est votre pseudo Chess.com ?
                  </h2>
                </div>
              </div>

              <form onSubmit={handleVerifyChessCom} className="space-y-4">
                <div>
                  <label
                    htmlFor="onboard-chess-username"
                    className="block text-xs font-medium text-slate-300 mb-2"
                  >
                    Nom d'utilisateur exact sur Chess.com
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm font-mono">
                        @
                      </span>
                      <input
                        id="onboard-chess-username"
                        type="text"
                        value={usernameInput}
                        onChange={(e) => handleUsernameInputChange(e.target.value)}
                        placeholder="ex: magnuscarlsen"
                        autoComplete="off"
                        className="w-full pl-8 pr-4 py-3 rounded-xl bg-[#090b0f] border border-white/15 focus:border-yellow-400/70 focus:outline-none text-sm text-white placeholder-slate-500"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={verifying || !usernameInput.trim()}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-semibold text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      {verifying ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Vérification...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-4 h-4" />
                          <span>Vérifier le profil</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {verifyError && (
                  <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 flex items-start gap-2.5 text-xs text-rose-200">
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{verifyError}</span>
                  </div>
                )}

                {/* Verified Chess.com Profile Preview */}
                {verifiedUsername && verifiedStats && (
                  <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/[0.06] p-4 sm:p-5 onboard-fade-up">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
                      <div className="flex items-center gap-3.5">
                        <div className="w-16 h-16 rounded-2xl border-2 border-emerald-400/50 bg-[#141821] overflow-hidden flex items-center justify-center shrink-0 shadow-md">
                          {verifiedProfile?.avatar && !avatarFailed ? (
                            <img
                              src={verifiedProfile.avatar}
                              alt={`Avatar Chess.com de ${verifiedUsername}`}
                              referrerPolicy="no-referrer"
                              onError={() => setAvatarFailed(true)}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xl font-bold text-emerald-300 uppercase">
                              {verifiedUsername.slice(0, 2)}
                            </span>
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base font-bold text-white">
                              @{verifiedProfile?.username || verifiedUsername}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/35 text-[11px] font-semibold text-emerald-300">
                              <CheckCircle2 className="w-3 h-3" />
                              Profil vérifié
                            </span>
                          </div>
                          {verifiedProfile?.name && (
                            <p className="text-xs text-slate-300 mt-0.5">{verifiedProfile.name}</p>
                          )}
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {verifiedProfile?.league
                              ? `Ligue ${verifiedProfile.league} · Compte disponible`
                              : 'Compte Chess.com actif et disponible'}
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-300 bg-white/[0.04] border border-white/10 px-2.5 py-1 rounded-lg">
                        <Lock className="w-3 h-3 text-yellow-400" />
                        <span>Liaison exclusive 1:1</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 mt-4">
                      <div className="rounded-xl bg-[#0b0e14]/80 border border-white/[0.07] p-3 text-center">
                        <div className="flex items-center justify-center gap-1 text-[11px] text-emerald-300 font-medium mb-1">
                          <Clock className="w-3 h-3" />
                          <span>Rapide</span>
                        </div>
                        <p className="text-lg font-bold text-white tabular-nums">
                          {verifiedStats.chess_rapid?.last?.rating ?? '—'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#0b0e14]/80 border border-white/[0.07] p-3 text-center">
                        <div className="flex items-center justify-center gap-1 text-[11px] text-yellow-300 font-medium mb-1">
                          <Zap className="w-3 h-3" />
                          <span>Blitz</span>
                        </div>
                        <p className="text-lg font-bold text-white tabular-nums">
                          {verifiedStats.chess_blitz?.last?.rating ?? '—'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#0b0e14]/80 border border-white/[0.07] p-3 text-center">
                        <div className="flex items-center justify-center gap-1 text-[11px] text-rose-300 font-medium mb-1">
                          <Flame className="w-3 h-3" />
                          <span>Bullet</span>
                        </div>
                        <p className="text-lg font-bold text-white tabular-nums">
                          {verifiedStats.chess_bullet?.last?.rating ?? '—'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </form>

              <div className="flex items-center justify-between gap-3 mt-7 pt-5 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setStep('platform')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Retour
                </button>
                <button
                  type="button"
                  disabled={!verifiedUsername || !verifiedStats}
                  onClick={() => setStep('goals')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-sm transition-colors disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <span>Définir mes objectifs</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: GOALS & DEADLINE */}
          {step === 'goals' && (
            <form key="goals" onSubmit={handleCreateAccount} className="p-6 sm:p-8 onboard-fade-up">
              <div className="mb-6">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-yellow-400">
                  Objectifs personnels
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white mt-1">
                  Configurez votre objectif Elo
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Votre tableau de bord, vos courbes et vos calculs quotidiens s'adapteront
                  entièrement à ce programme.
                </p>
              </div>

              {/* Cadence selector */}
              <div className="mb-5">
                <label className="block text-xs font-medium text-slate-300 mb-2">
                  Cadence suivie en priorité
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { id: 'rapid', label: 'Rapide', sub: verifiedStats?.chess_rapid?.last?.rating },
                      { id: 'blitz', label: 'Blitz', sub: verifiedStats?.chess_blitz?.last?.rating },
                      { id: 'bullet', label: 'Bullet', sub: verifiedStats?.chess_bullet?.last?.rating },
                      { id: 'auto', label: 'Tous', sub: 'Meilleur Elo' },
                    ] as const
                  ).map((item) => {
                    const active = selectedMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleModeChange(item.id)}
                        className={`rounded-xl p-3 border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-yellow-400/70 bg-yellow-400/12 text-white'
                            : 'border-white/10 bg-white/[0.025] text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="text-xs font-bold">{item.label}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          {typeof item.sub === 'number'
                            ? `${item.sub} Elo`
                            : item.sub || 'Non classé'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Target Elo & Presets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                <div>
                  <label
                    htmlFor="onboard-target-elo"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Elo cible
                  </label>
                  <input
                    id="onboard-target-elo"
                    type="number"
                    min={200}
                    max={4000}
                    value={targetElo}
                    onChange={(e) => {
                      setGoalsError(null);
                      setTargetElo(Number(e.target.value) || 0);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#090b0f] border border-white/15 focus:border-yellow-400/70 focus:outline-none text-sm font-semibold text-white tabular-nums"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[1200, 1500, 1800, 2000, 2200].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTargetElo(preset)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                          targetElo === preset
                            ? 'bg-yellow-400 text-slate-950'
                            : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="onboard-start-elo"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Elo de départ (personnalisable)
                    </label>
                    {verifiedStats && (
                      <button
                        type="button"
                        onClick={() => setStartElo(getModeEloFromStats(verifiedStats, selectedMode))}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Cote Chess.com</span>
                      </button>
                    )}
                  </div>
                  <input
                    id="onboard-start-elo"
                    type="number"
                    min={0}
                    max={4000}
                    value={startElo}
                    onChange={(e) => setStartElo(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#090b0f] border border-white/15 focus:border-yellow-400/70 focus:outline-none text-sm font-semibold text-white tabular-nums"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Pré-rempli selon {cadenceLabel}, vous pouvez saisir librement votre Elo de départ.
                  </p>
                </div>
              </div>

              {/* Start Date, Deadline & Trajectory */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
                <div>
                  <label
                    htmlFor="onboard-start-date"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Date de départ
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="onboard-start-date"
                      type="date"
                      value={startDateInput}
                      onChange={(e) => setStartDateInput(e.target.value)}
                      className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[#090b0f] border border-white/15 focus:border-yellow-400/70 focus:outline-none text-sm text-white"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="onboard-target-date"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Date d&apos;échéance finale
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="onboard-target-date"
                      type="date"
                      min={getTodayDateInput()}
                      value={targetDateInput}
                      onChange={(e) => {
                        setGoalsError(null);
                        setTargetDateInput(e.target.value);
                      }}
                      className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[#090b0f] border border-white/15 focus:border-yellow-400/70 focus:outline-none text-sm text-white"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="onboard-trajectory-model"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Modèle de progression
                  </label>
                  <select
                    id="onboard-trajectory-model"
                    value={trajectoryModel}
                    onChange={(e) => setTrajectoryModel(e.target.value as TrajectoryModel)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#090b0f] border border-white/15 focus:border-yellow-400/70 focus:outline-none text-sm text-white"
                  >
                    <option value="linear">Linéaire (Recommandé)</option>
                    <option value="milestones">Paliers Mensuels</option>
                    <option value="custom">Personnalisé</option>
                  </select>
                </div>
              </div>

              {/* Configurable Milestone Step */}
              <div className="mb-5 rounded-2xl border border-white/10 bg-[#090b0f] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                    <Milestone className="w-4 h-4 text-sky-400" />
                    <span>Nombre de palier Elo (ex : 50 en 50, 100 en 100)</span>
                  </label>
                  <span className="text-xs font-mono font-bold text-sky-300 tabular-nums">
                    Tous les {sanitizeMilestoneStep(milestoneStep)} Elo
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[25, 50, 100, 150, 200, 250].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMilestoneStep(preset)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
                        milestoneStep === preset
                          ? 'bg-yellow-400 text-slate-950'
                          : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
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
                      value={milestoneStep}
                      onChange={(e) =>
                        setMilestoneStep(Math.max(10, Math.min(1000, Number(e.target.value) || 100)))
                      }
                      className="w-20 px-2.5 py-1.5 rounded-lg bg-[#11151d] border border-white/15 text-xs font-mono text-white tabular-nums focus:border-yellow-400/70 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Live Projection Preview */}
              <div className="rounded-2xl border border-sky-400/20 bg-sky-500/[0.06] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-sky-200">
                    Projection : {startElo} → {targetElo} Elo ({cadenceLabel})
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    +{goalSummary.pointsNeeded} Elo à gagner sur {goalSummary.diffDays} jours · Paliers de {sanitizeMilestoneStep(milestoneStep)} Elo
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <span className="text-sm font-bold text-yellow-400 tabular-nums">
                    +{goalSummary.pacePerDay} Elo / jour
                  </span>
                  <p className="text-[10px] text-slate-400">Rythme cible moyen</p>
                </div>
              </div>

              {effectiveCreationPaused && (
                <div className="mt-4 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    La création de comptes vient d&apos;être suspendue par l&apos;administrateur.
                  </span>
                </div>
              )}

              {goalsError && (
                <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{goalsError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 mt-7 pt-5 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setStep('chess_profile')}
                  disabled={savingAccount}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Retour
                </button>
                <button
                  type="submit"
                  disabled={savingAccount || effectiveCreationPaused}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-sm transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  {savingAccount ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Création en cours...</span>
                    </>
                  ) : effectiveCreationPaused ? (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Créations suspendues</span>
                    </>
                  ) : (
                    <>
                      <span>Finaliser mon espace</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STEP 4: CELEBRATORY WELCOME LAUNCH */}
          {step === 'launch' && createdResult && (
            <div key="launch" className="relative p-7 sm:p-10 text-center overflow-hidden">
              <div
                className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/10 to-transparent onboard-sheen-sweep"
                aria-hidden="true"
              />

              <div className="relative mx-auto w-24 h-24 mb-6 onboard-crest-reveal">
                <div className="absolute -inset-3 rounded-full bg-emerald-400/20 blur-xl onboard-ring-pulse" />
                <div className="relative w-24 h-24 rounded-3xl border-2 border-yellow-400/60 bg-[#141821] overflow-hidden flex items-center justify-center shadow-2xl">
                  {createdResult.account.chessAvatarUrl && !avatarFailed ? (
                    <img
                      src={createdResult.account.chessAvatarUrl}
                      alt={createdResult.account.chessUsername}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <BrandLogo size="lg" variant="icon" />
                  )}
                </div>
                <span className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center shadow-lg border-2 border-[#0f1217]">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>

              <div className="onboard-fade-up">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-xs font-semibold text-emerald-300 mb-3">
                  <Sparkles className="w-3.5 h-3.5" />
                  Espace configuré avec succès
                </span>

                <h2 className="text-2xl sm:text-3xl font-bold text-white mb-2">
                  En route vers les{' '}
                  <span className="text-yellow-400 tabular-nums">
                    {createdResult.account.targetElo} Elo
                  </span>
                  , @{createdResult.account.chessUsername} !
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
                  Votre compte est prêt. Chaque graphique, objectif journalier et synchronisation
                  reflète désormais uniquement votre progression.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 my-7 onboard-fade-up-delay-1">
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                  <p className="text-[11px] text-slate-400">Départ</p>
                  <p className="text-lg font-bold text-white tabular-nums mt-0.5">
                    {createdResult.account.startElo}
                  </p>
                </div>
                <div className="rounded-2xl border border-yellow-400/30 bg-yellow-400/[0.08] p-3.5">
                  <p className="text-[11px] text-yellow-200">Objectif</p>
                  <p className="text-lg font-bold text-yellow-400 tabular-nums mt-0.5">
                    {createdResult.account.targetElo}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                  <p className="text-[11px] text-slate-400">Cadence</p>
                  <p className="text-sm font-bold text-emerald-300 mt-1">{cadenceLabel}</p>
                </div>
              </div>

              <div className="onboard-fade-up-delay-2">
                <button
                  type="button"
                  onClick={() => onComplete(createdResult)}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-bold text-sm transition-all shadow-xl shadow-yellow-400/15 cursor-pointer whitespace-nowrap"
                >
                  <span>Ouvrir mon tableau de bord</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
