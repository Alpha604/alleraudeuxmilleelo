/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Award, Flame, Milestone, TrendingDown, TrendingUp } from 'lucide-react';
import { DEFAULT_MILESTONE_STEP, sanitizeMilestoneStep } from '../utils/eloEngine';

interface KpiSummaryRowProps {
  peakElo: number;
  peakMode: string;
  progressionSinceStart: number;
  recentDelta: number | null;
  nextMilestone: number;
  pointsToNextMilestone: number;
  milestoneStep?: number;
}

export const KpiSummaryRow: React.FC<KpiSummaryRowProps> = ({
  peakElo,
  peakMode,
  progressionSinceStart,
  recentDelta,
  nextMilestone,
  pointsToNextMilestone,
  milestoneStep = DEFAULT_MILESTONE_STEP,
}) => {
  const safeMilestoneStep = sanitizeMilestoneStep(milestoneStep);
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
      {/* 1. Peak Elo */}
      <div
        style={{ backgroundColor: 'var(--app-bg-card)' }}
        className="group rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3.5 sm:p-5 transition-colors hover:border-white/20"
      >
        <div className="flex items-center justify-between text-slate-400 text-[11px] sm:text-xs">
          <span className="font-semibold uppercase tracking-[0.1em]">Record</span>
          <div
            className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: 'rgba(var(--app-accent-rgb), 0.12)',
              borderColor: 'rgba(var(--app-accent-rgb), 0.28)',
              color: 'var(--app-accent)',
            }}
          >
            <Award className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </div>
        </div>
        <div className="mt-2 sm:mt-3 flex items-baseline gap-1.5 sm:gap-2">
          <span className="font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
            {peakElo}
          </span>
          <span
            className="text-[10px] sm:text-xs font-bold uppercase font-mono"
            style={{ color: 'var(--app-accent)' }}
          >
            {peakMode}
          </span>
        </div>
        <div className="mt-1 text-[11px] sm:text-xs text-slate-400 hidden sm:block">Sommet historique</div>
      </div>

      {/* 2. Cumulative project gain */}
      <div
        style={{ backgroundColor: 'var(--app-bg-card)' }}
        className="group rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3.5 sm:p-5 transition-colors hover:border-emerald-400/35"
      >
        <div className="flex items-center justify-between text-slate-400 text-[11px] sm:text-xs">
          <span className="font-semibold uppercase tracking-[0.1em]">Gain Cumulé</span>
          <div className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-400/25">
            <Flame className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </div>
        </div>
        <div className="mt-2 sm:mt-3 flex items-baseline gap-1">
          <span
            className={`font-mono text-2xl sm:text-3xl font-extrabold tabular-nums ${
              progressionSinceStart >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {progressionSinceStart > 0 ? `+${progressionSinceStart}` : progressionSinceStart}
          </span>
          <span className="text-xs font-mono text-slate-400">pts</span>
        </div>
        <div className="mt-1 text-[11px] sm:text-xs text-slate-400 hidden sm:block">Depuis la base</div>
      </div>

      {/* 3. Recent delta */}
      <div
        style={{ backgroundColor: 'var(--app-bg-card)' }}
        className="group rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3.5 sm:p-5 transition-colors hover:border-white/[0.16]"
      >
        <div className="flex items-center justify-between text-slate-400 text-[11px] sm:text-xs">
          <span className="font-semibold uppercase tracking-[0.1em]">Variation</span>
          <div
            className={`flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-xl border ${
              recentDelta !== null && recentDelta >= 0
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-400/25'
                : 'bg-rose-500/10 text-rose-400 border-rose-400/25'
            }`}
          >
            {recentDelta !== null && recentDelta >= 0 ? (
              <TrendingUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            )}
          </div>
        </div>
        <div className="mt-2 sm:mt-3 flex items-baseline gap-1">
          {recentDelta === null ? (
            <span className="font-mono text-xl sm:text-2xl font-bold text-slate-500">—</span>
          ) : (
            <>
              <span
                className={`font-mono text-2xl sm:text-3xl font-extrabold tabular-nums ${
                  recentDelta > 0
                    ? 'text-emerald-400'
                    : recentDelta < 0
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }`}
              >
                {recentDelta > 0 ? `+${recentDelta}` : recentDelta}
              </span>
              <span className="text-xs font-mono text-slate-400">pts</span>
            </>
          )}
        </div>
        <div className="mt-1 text-[11px] sm:text-xs text-slate-400 hidden sm:block">Dernier relevé</div>
      </div>

      {/* 4. Next Intermediate Milestone */}
      <div
        style={{ backgroundColor: 'var(--app-bg-card)' }}
        className="group rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3.5 sm:p-5 transition-colors hover:border-white/20"
      >
        <div className="flex items-center justify-between text-slate-400 text-[11px] sm:text-xs">
          <span className="font-semibold uppercase tracking-[0.1em]">Prochain Jalon</span>
          <div
            className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: 'rgba(var(--app-accent-rgb), 0.12)',
              borderColor: 'rgba(var(--app-accent-rgb), 0.28)',
              color: 'var(--app-accent)',
            }}
          >
            <Milestone className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </div>
        </div>
        <div className="mt-2 sm:mt-3 flex items-baseline gap-1.5 sm:gap-2">
          <span
            className="font-mono text-2xl sm:text-3xl font-extrabold tabular-nums"
            style={{ color: 'var(--app-accent)' }}
          >
            {nextMilestone}
          </span>
          <span className="text-[10px] sm:text-xs font-mono text-slate-400 tabular-nums">
            ({pointsToNextMilestone} pts)
          </span>
        </div>
        <div className="mt-1 text-[11px] sm:text-xs text-slate-400 hidden sm:block">
          Tranche de {safeMilestoneStep} Elo
        </div>
      </div>
    </div>
  );
};
