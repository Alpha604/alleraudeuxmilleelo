/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  Flag,
  Shield,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import { GameMode } from '../types/chess';
import {
  calculateProgressPercentage,
  DEFAULT_MILESTONE_STEP,
  generateEloStepMilestones,
  sanitizeMilestoneStep,
} from '../utils/eloEngine';
import heroKnightImg from '../assets/images/chess_obsidian_hero_1796487096343.jpg';

interface HeroEloCardProps {
  currentElo: number;
  bestMode: GameMode;
  startElo: number;
  targetElo: number;
  daysRemaining: number;
  lastSyncTime: string | null;
  targetDateStr: string;
  isGoalReached: boolean;
  milestoneStep?: number;
}

export const HeroEloCard: React.FC<HeroEloCardProps> = ({
  currentElo,
  bestMode,
  startElo,
  targetElo,
  daysRemaining,
  lastSyncTime,
  targetDateStr,
  isGoalReached,
  milestoneStep = DEFAULT_MILESTONE_STEP,
}) => {
  const safeStep = sanitizeMilestoneStep(milestoneStep);
  const percentage = calculateProgressPercentage(currentElo, startElo, targetElo);
  const pointsRemaining = Math.max(0, targetElo - currentElo);
  const isBelowStart = currentElo < startElo;
  const deltaFromStart = currentElo - startElo;

  const modeConfig: Record<GameMode, { label: string; icon: React.ReactNode; desc: string }> = {
    bullet: {
      label: 'Bullet',
      icon: <Zap className="h-3.5 w-3.5 text-sky-400" />,
      desc: '1 à 2 min',
    },
    blitz: {
      label: 'Blitz',
      icon: <Clock className="h-3.5 w-3.5 text-sky-400" />,
      desc: '3 à 5 min',
    },
    rapid: {
      label: 'Rapide',
      icon: <Shield className="h-3.5 w-3.5 text-indigo-400" />,
      desc: '10 à 15 min',
    },
  };

  const formattedSync = lastSyncTime
    ? new Date(lastSyncTime).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Paris',
      })
    : 'En attente de synchronisation';

  const formattedDeadline = new Date(targetDateStr).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Paris',
  });

  const formattedShortDeadline = new Date(targetDateStr).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/Paris',
  });

  const milestoneRange = Math.max(1, targetElo - startElo);
  const intermediateSteps = generateEloStepMilestones(startElo, targetElo, safeStep, 8);
  const allElos = Array.from(new Set([startElo, ...intermediateSteps, targetElo]))
    .filter((e) => e >= startElo && e <= targetElo)
    .sort((a, b) => a - b);

  const getMilestoneLabel = (elo: number) => {
    if (elo === startElo) return 'Départ';
    if (elo === targetElo) return targetElo >= 2000 ? 'Candidat Maître' : 'Objectif';
    if (elo === 1600) return 'Club';
    if (elo === 1700) return 'Intermédiaire';
    if (elo === 1800) return 'Avancé';
    if (elo === 1900) return 'Expert';
    return `Palier ${elo}`;
  };

  const firstUnpassedElo = allElos.find((e) => e > startElo && currentElo < e) ?? null;

  const milestones = allElos.map((elo) => {
    const rawPct = ((elo - startElo) / milestoneRange) * 100;
    return {
      elo,
      label: getMilestoneLabel(elo),
      pct: Math.min(100, Math.max(0, rawPct)),
    };
  });

  return (
    <section
      data-ctx-zone="hero-elo"
      data-copy-value={`${currentElo} Elo (${modeConfig[bestMode]?.label || bestMode}) — Objectif ${targetElo} Elo`}
      data-ctx-label="Elo Actuel"
      style={{ backgroundColor: 'var(--app-bg-card)' }}
      className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0e131d] transition-colors"
    >
      {/* Cool Obsidian Slate Chess Backdrop */}
      <div className="absolute inset-0 z-0 pointer-events-none select-none overflow-hidden">
        <img
          src={heroKnightImg}
          alt="Échiquier obsidienne et titane"
          referrerPolicy="no-referrer"
          className="hero-knight-img h-full w-full object-cover object-right-top opacity-25 scale-105"
        />
        <div
          className="hero-backdrop-gradient-left absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, var(--app-bg-card) 0%, rgba(var(--app-card-rgb), 0.92) 55%, rgba(var(--app-card-rgb), 0.42) 100%)',
          }}
        />
        <div
          className="hero-backdrop-gradient-bottom absolute inset-0"
          style={{
            background: 'linear-gradient(0deg, var(--app-bg-card) 0%, transparent 55%)',
          }}
        />
      </div>

      <div className="relative z-10 p-4 sm:p-8 lg:p-10 space-y-6 sm:space-y-8">
        {/* Clean Unboxed Top Metadata Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 border-b border-white/[0.07] pb-4 sm:pb-5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold uppercase tracking-[0.14em] text-sky-400">
              Programme {targetElo} Elo
            </span>
            <span aria-hidden="true" className="hidden sm:inline text-slate-600">·</span>
            <span className="hidden sm:inline text-slate-400 font-medium">
              Échéance le {formattedDeadline}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] sm:text-xs font-mono text-slate-400">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="hidden sm:inline">Relevé en direct :</span>
            <span className="text-slate-100 font-semibold tabular-nums">{formattedSync}</span>
          </div>
        </div>

        {/* Hero Spotlight: Big Elo Number & Architectural Metric Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">
          <div className="lg:col-span-7 space-y-3 sm:space-y-4">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                Meilleur Classement
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                {modeConfig[bestMode]?.icon}
                <span className="capitalize">{modeConfig[bestMode]?.label || bestMode}</span>
                <span className="text-slate-400 text-[11px] font-normal hidden sm:inline">
                  ({modeConfig[bestMode]?.desc})
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-3 sm:gap-5">
              <span className="font-mono text-5xl sm:text-7xl lg:text-8xl font-extrabold tracking-tight text-white tabular-nums">
                {currentElo}
              </span>
              <div className="flex flex-col">
                <span
                  className="text-xs sm:text-sm font-bold uppercase tracking-[0.14em]"
                  style={{ color: 'var(--app-accent)' }}
                >
                  Points Elo
                </span>
                <span
                  className={`text-[11px] sm:text-xs font-mono font-bold mt-0.5 tabular-nums ${
                    deltaFromStart >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {deltaFromStart >= 0 ? `+${deltaFromStart}` : deltaFromStart} pts
                  <span className="hidden sm:inline text-slate-400 font-normal"> depuis la base ({startElo})</span>
                </span>
              </div>
            </div>

            {isGoalReached ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/12 border border-emerald-400/30 text-emerald-400 text-xs font-bold">
                <Trophy className="h-4 w-4 shrink-0" />
                <span>Sommet des {targetElo} Elo franchi avec succès</span>
              </div>
            ) : isBelowStart ? (
              <p className="text-xs text-rose-400 font-medium">
                Classement sous la base ({startElo} Elo). Le point d&apos;ancrage reste fixé à {startElo}.
              </p>
            ) : (
              <p className="text-xs sm:text-sm text-slate-300/90 leading-relaxed max-w-xl hidden sm:block">
                Trajectoire calibrée pour atteindre <strong className="text-white font-semibold">{targetElo} Elo</strong> par paliers de {safeStep} points.
              </p>
            )}
          </div>

          {/* 4 Crisp Architectural Metric Tiles */}
          <div className="lg:col-span-5 grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="rounded-2xl border border-white/[0.07] bg-[#0a0e16]/85 p-3.5 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Flag className="h-3.5 w-3.5 text-slate-300" />
                <span>Base départ</span>
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono text-white tabular-nums">
                {startElo}
                <span className="text-xs font-normal text-slate-400 ml-1">Elo</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 hidden sm:block">Repère initial</div>
            </div>

            <div className="rounded-2xl border border-sky-400/30 bg-sky-400/[0.06] p-3.5 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
                <Target className="h-3.5 w-3.5 text-sky-400" />
                <span>Cible Finale</span>
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono text-sky-400 tabular-nums">
                {targetElo}
                <span className="text-xs font-normal text-slate-300 ml-1">Elo</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-400 font-mono hidden sm:block">
                {formattedShortDeadline}
              </div>
            </div>

            <div className="rounded-2xl border border-white/[0.07] bg-[#0a0e16]/85 p-3.5 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Trophy className="h-3.5 w-3.5 text-sky-400" />
                <span>À conquérir</span>
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono text-white tabular-nums">
                {pointsRemaining}
                <span className="text-xs font-normal text-slate-400 ml-1">pts</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 hidden sm:block">Vers {targetElo} Elo</div>
            </div>

            <div className="rounded-2xl border border-white/[0.07] bg-[#0a0e16]/85 p-3.5 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Calendar className="h-3.5 w-3.5 text-slate-300" />
                <span>Jours restants</span>
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono text-white tabular-nums">
                {daysRemaining}
                <span className="text-xs font-normal text-slate-400 ml-1">j</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 hidden sm:block">Compte à rebours</div>
            </div>
          </div>
        </div>

        {/* Master Milestones Track */}
        <div className="pt-4 sm:pt-6 border-t border-white/[0.07] space-y-2.5 sm:space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="uppercase tracking-[0.12em] text-slate-300 flex items-center gap-2 text-[11px] sm:text-xs">
              <Compass className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-sky-400" />
              <span>Avancement Global Vers {targetElo} Elo (Paliers de {safeStep})</span>
            </span>
            <div className="flex items-center gap-1.5 sm:gap-2 font-mono tabular-nums">
              <span className="text-base sm:text-xl font-extrabold" style={{ color: 'var(--app-accent)' }}>
                {percentage}%
              </span>
              <span className="text-[10px] sm:text-xs text-slate-400">validé</span>
            </div>
          </div>

          <div className="relative pt-2 pb-1">
            <div className="relative h-3.5 sm:h-4 w-full rounded-full bg-[#080b11] p-0.5 border border-white/[0.08] overflow-hidden">
              <div
                className="hero-progress-fill h-full rounded-full transition-all duration-700 ease-out"
                style={{
                  width: `${Math.min(100, Math.max(0, percentage))}%`,
                  background: 'linear-gradient(90deg, var(--app-accent) 0%, #ffffff 100%)',
                }}
              />

              {milestones.map((m) => {
                const isPassed = currentElo >= m.elo;
                if (m.pct <= 0.5 || m.pct >= 99.5) return null;
                return (
                  <div
                    key={`bar-tick-${m.elo}`}
                    className={`absolute top-0 bottom-0 w-px pointer-events-none z-10 ${
                      isPassed ? 'bg-slate-950/50' : 'bg-white/20'
                    }`}
                    style={{ left: `${m.pct}%`, transform: 'translateX(-50%)' }}
                    title={`${m.elo} Elo (${m.label})`}
                  />
                );
              })}
            </div>

            <div className="relative h-12 w-full mt-1.5 select-none">
              {milestones.map((m) => {
                const isPassed = currentElo >= m.elo;
                const isTarget = !isPassed && m.elo === firstUnpassedElo;

                let transformStyle = 'translateX(-50%)';
                if (m.pct <= 3) transformStyle = 'translateX(0%)';
                else if (m.pct >= 97) transformStyle = 'translateX(-100%)';

                return (
                  <div
                    key={m.elo}
                    className="absolute top-0 flex flex-col items-center pointer-events-auto group"
                    style={{
                      left: `${m.pct}%`,
                      transform: transformStyle,
                    }}
                  >
                    <div
                      className={`w-px h-2 transition-colors ${
                        isPassed
                          ? 'bg-emerald-400'
                          : isTarget
                          ? 'bg-sky-400'
                          : 'bg-slate-700'
                      }`}
                    />

                    <div className="flex items-center gap-1 mt-0.5">
                      {isPassed ? (
                        <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                      ) : isTarget ? (
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                      ) : (
                        <span className="inline-block h-1 w-1 rounded-full bg-slate-600 shrink-0" />
                      )}
                      <span
                        className={`text-[11px] sm:text-xs font-mono font-bold tabular-nums ${
                          isPassed
                            ? 'text-emerald-400'
                            : isTarget
                            ? 'text-sky-400 font-extrabold'
                            : 'text-slate-500 group-hover:text-slate-300'
                        }`}
                      >
                        {m.elo}
                      </span>
                    </div>

                    <span className="text-[9px] sm:text-[10px] text-slate-400 font-mono tracking-tight whitespace-nowrap mt-0.5 hidden sm:inline">
                      {m.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
