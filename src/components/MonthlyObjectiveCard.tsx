/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Calendar, CheckCircle2, TrendingUp } from 'lucide-react';
import { MonthlyObjective } from '../types/chess';

interface MonthlyObjectiveCardProps {
  objective: MonthlyObjective;
}

export const MonthlyObjectiveCard: React.FC<MonthlyObjectiveCardProps> = ({ objective }) => {
  const statusLabels = {
    ahead: { label: 'En Avance', color: 'text-emerald-400' },
    on_track: { label: 'Dans le Tempo', color: 'text-sky-400' },
    behind: { label: 'En Retard', color: 'text-rose-400' },
    goal_reached: { label: 'Objectif Atteint', color: 'text-emerald-400' },
  };

  const status = statusLabels[objective.status];

  return (
    <div
      style={{ backgroundColor: 'var(--app-bg-card)' }}
      className="relative flex flex-col justify-between overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0e131d] p-4 sm:p-6 lg:p-7"
    >
      <div>
        <div className="flex items-center justify-between gap-2.5 sm:gap-3 border-b border-white/[0.07] pb-3.5 sm:pb-4">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: 'rgba(var(--app-accent-rgb), 0.12)',
                borderColor: 'rgba(var(--app-accent-rgb), 0.28)',
                color: 'var(--app-accent)',
              }}
            >
              <Calendar className="h-4 w-4" />
            </div>
            <div>
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-[0.1em] text-white">
                Objectif Mensuel
              </span>
              <p className="text-[10px] sm:text-[11px] capitalize text-slate-400">Palier de {objective.monthName}</p>
            </div>
          </div>

          <div className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold ${status.color}`}>
            <TrendingUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            <span>{status.label}</span>
          </div>
        </div>

        {/* Core Comparison Display */}
        <div className="mt-4 sm:mt-6 grid grid-cols-2 gap-3 sm:gap-4 border-b border-white/[0.07] pb-4 sm:pb-6">
          <div className="space-y-1">
            <span className="text-[10px] sm:text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              Cible fin de mois
            </span>
            <div className="font-mono text-3xl sm:text-4xl font-extrabold text-white tabular-nums">
              {objective.targetElo}
            </div>
            <span className="text-[10px] text-slate-500 hidden sm:block">Au dernier jour du mois</span>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] sm:text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              Progression requise
            </span>
            <div
              className="font-mono text-3xl sm:text-4xl font-extrabold tabular-nums"
              style={{ color: 'var(--app-accent)' }}
            >
              {objective.pointsToTarget}
              <span className="text-xs font-normal text-slate-400 ml-1">pts</span>
            </div>
            <div className="text-[10px] text-slate-400 font-mono tabular-nums">
              Sur {objective.daysRemainingInMonth} j. restants
            </div>
          </div>
        </div>

        {/* Detailed Metrics */}
        <div className="mt-3.5 sm:mt-5 space-y-2 sm:space-y-3 text-[11px] sm:text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Écart au palier :</span>
            <span className="font-mono font-bold text-right tabular-nums">
              {objective.diff >= 0 ? (
                <span className="text-emerald-400">+{objective.diff} pts (Sécurisé)</span>
              ) : (
                <span className="text-rose-400">{objective.diff} pts</span>
              )}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Rythme d&apos;avancement :</span>
            <span className={`font-bold ${status.color}`}>
              {status.label}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Actualisation :</span>
            <span className="text-slate-300 font-mono">Chaque 1er du mois</span>
          </div>
        </div>
      </div>

      <div className="mt-4 sm:mt-6 pt-3.5 border-t border-white/[0.06] text-[11px] sm:text-xs text-slate-400 leading-relaxed">
        {objective.diff >= 0 ? (
          <span className="text-emerald-400 flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            Le palier prévu pour la fin du mois est validé !
          </span>
        ) : (
          <span>
            {objective.pointsToTarget} points à remporter sur les {objective.daysRemainingInMonth} prochains jours pour valider l&apos;étape.
          </span>
        )}
      </div>
    </div>
  );
};
