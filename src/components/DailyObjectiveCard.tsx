/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Clock, Compass } from 'lucide-react';
import { DailyObjective } from '../types/chess';

interface DailyObjectiveCardProps {
  objective: DailyObjective;
}

export const DailyObjectiveCard: React.FC<DailyObjectiveCardProps> = ({ objective }) => {
  const statusConfig = {
    ahead: {
      label: 'En Avance',
      statusClass: 'text-emerald-400',
      icon: <ArrowUpRight className="h-4 w-4 text-emerald-400" />,
      desc: 'Votre classement actuel devance le rythme idéal planifié.',
    },
    on_track: {
      label: 'Dans le Rythme',
      statusClass: 'text-sky-400',
      icon: <CheckCircle2 className="h-4 w-4 text-sky-400" />,
      desc: 'Votre progression est en parfait alignement avec la trajectoire.',
    },
    behind: {
      label: 'Retard à Combler',
      statusClass: 'text-rose-400',
      icon: <ArrowDownRight className="h-4 w-4 text-rose-400" />,
      desc: 'Léger décalage : quelques victoires permettront de recoller.',
    },
    goal_reached: {
      label: 'Objectif Atteint',
      statusClass: 'text-emerald-400',
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
      desc: 'Le palier suprême de 2000 Elo a été franchi !',
    },
    deadline_passed: {
      label: 'Échéance Révolue',
      statusClass: 'text-slate-400',
      icon: <Clock className="h-4 w-4 text-slate-400" />,
      desc: 'La date limite du 31/12/2027 est passée.',
    },
  };

  const currentStatus = statusConfig[objective.status];
  const formattedToday = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Paris',
  });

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
              <Compass className="h-4 w-4" />
            </div>
            <div>
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-[0.1em] text-white">
                Objectif Quotidien
              </span>
              <p className="text-[10px] sm:text-[11px] capitalize text-slate-400">{formattedToday}</p>
            </div>
          </div>

          <div className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold ${currentStatus.statusClass}`}>
            {currentStatus.icon}
            <span>{currentStatus.label}</span>
          </div>
        </div>

        {/* Core Comparison Display */}
        <div className="mt-4 sm:mt-6 grid grid-cols-2 gap-3 sm:gap-4 border-b border-white/[0.07] pb-4 sm:pb-6">
          <div className="space-y-1">
            <span className="text-[10px] sm:text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              Cible du jour
            </span>
            <div className="font-mono text-3xl sm:text-4xl font-extrabold text-white tabular-nums">
              {objective.theoreticalElo}
            </div>
            <span className="text-[10px] text-slate-500 hidden sm:block">Pour rester dans le tempo</span>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] sm:text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              Votre Elo réel
            </span>
            <div
              className="font-mono text-3xl sm:text-4xl font-extrabold tabular-nums"
              style={{ color: 'var(--app-accent)' }}
            >
              {objective.realElo}
            </div>
            <div className="text-[10px] font-mono text-slate-400 tabular-nums">
              Écart :{' '}
              <span className={`font-bold ${objective.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {objective.diff > 0 ? `+${objective.diff}` : objective.diff} pts
              </span>
            </div>
          </div>
        </div>

        {/* Required Pace Indicators */}
        <div className="mt-3.5 sm:mt-5 space-y-2 sm:space-y-3 text-[11px] sm:text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Progression requise :</span>
            <span className="font-mono font-bold text-white text-right tabular-nums">
              {objective.pointsToDailyTarget === 0
                ? `Validée (+${Math.abs(objective.diff)} pts)`
                : `${objective.pointsToDailyTarget} pts pour égaler`}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Cadence journalière :</span>
            <span className="font-mono font-bold text-sky-400 tabular-nums">
              +{objective.paceRequiredPerDay} pt / jour
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Cadence hebdomadaire :</span>
            <span className="font-mono font-bold text-white tabular-nums">
              +{objective.paceRequiredPerWeek} pts / sem.
            </span>
          </div>
        </div>
      </div>

      <p className="mt-4 sm:mt-6 pt-3.5 border-t border-white/[0.06] text-[11px] sm:text-xs text-slate-400 leading-relaxed">
        {currentStatus.desc}
      </p>
    </div>
  );
};
