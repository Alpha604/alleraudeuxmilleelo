/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Clock, ExternalLink, Shield, Zap } from 'lucide-react';
import { ChessComStatsResponse, GameMode } from '../types/chess';

interface GameModesBreakdownProps {
  stats?: ChessComStatsResponse | null;
  bestMode: GameMode;
}

export const GameModesBreakdown: React.FC<GameModesBreakdownProps> = ({ stats, bestMode }) => {
  const modes: {
    key: GameMode;
    title: string;
    cadence: string;
    icon: React.ReactNode;
    data?: ChessComStatsResponse['chess_bullet'];
  }[] = [
    {
      key: 'bullet',
      title: 'Bullet',
      cadence: '1 min · 2 min',
      icon: <Zap className="h-5 w-5 text-sky-400" />,
      data: stats?.chess_bullet,
    },
    {
      key: 'blitz',
      title: 'Blitz',
      cadence: '3 min · 5 min',
      icon: <Clock className="h-5 w-5 text-white" />,
      data: stats?.chess_blitz,
    },
    {
      key: 'rapid',
      title: 'Rapide',
      cadence: '10 min · 15 min',
      icon: <Shield className="h-5 w-5 text-indigo-400" />,
      data: stats?.chess_rapid,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-[0.1em] text-white">
            Détail Par Cadence Officielle
          </h3>
          <p className="text-xs text-slate-400">
            Relevés directs issus du profil officiel Chess.com
          </p>
        </div>
        <div className="text-xs font-mono text-slate-300">
          Meilleure cadence active : <span className="font-bold text-sky-400 uppercase">{bestMode}</span>
        </div>
      </div>

      {/* Minimalist Mobile Presentation (< sm) */}
      <div className="sm:hidden space-y-2.5">
        {modes.map((mode) => {
          const isCurrentBest = mode.key === bestMode;
          const currentRating = mode.data?.last?.rating ?? null;
          const bestRating = mode.data?.best?.rating ?? null;
          const record = mode.data?.record;
          const totalGames = record ? record.win + record.loss + record.draw : 0;
          const winRate = totalGames > 0 && record ? Math.round((record.win / totalGames) * 100) : 0;

          return (
            <div
              key={mode.key}
              style={{
                backgroundColor: 'var(--app-bg-card)',
                borderColor: isCurrentBest ? 'rgba(var(--app-accent-rgb), 0.45)' : undefined,
              }}
              className={`flex items-center justify-between p-3.5 rounded-2xl border transition-colors ${
                isCurrentBest ? '' : 'border-white/[0.08]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#080b11] border border-white/[0.08]">
                  {mode.icon}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-white">{mode.title}</span>
                    {isCurrentBest && (
                      <span className="text-[10px] font-bold text-sky-400 uppercase tracking-wider">
                        · Leader
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono truncate tabular-nums">
                    {mode.cadence} · {winRate}% vict.
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="font-mono text-xl font-extrabold text-white tabular-nums">
                  {currentRating !== null ? currentRating : '—'}
                </div>
                <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                  Rec. <span className="text-sky-400 font-bold">{bestRating ?? '—'}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop and Tablet Full Grid (sm and up) */}
      <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {modes.map((mode) => {
          const isCurrentBest = mode.key === bestMode;
          const currentRating = mode.data?.last?.rating ?? null;
          const bestRating = mode.data?.best?.rating ?? null;
          const rd = mode.data?.last?.rd;
          const record = mode.data?.record;
          const totalGames = record ? record.win + record.loss + record.draw : 0;
          const winRate = totalGames > 0 && record ? Math.round((record.win / totalGames) * 100) : 0;
          const bestGameUrl = mode.data?.best?.game;

          return (
            <div
              key={mode.key}
              style={{
                backgroundColor: 'var(--app-bg-card)',
                borderColor: isCurrentBest ? 'rgba(var(--app-accent-rgb), 0.48)' : undefined,
              }}
              className={`relative overflow-hidden rounded-3xl border p-6 transition-colors ${
                isCurrentBest ? '' : 'border-white/[0.08] hover:border-white/[0.15]'
              }`}
            >
              {isCurrentBest && (
                <div
                  style={{
                    backgroundColor: 'rgba(var(--app-accent-rgb), 0.14)',
                    borderColor: 'rgba(var(--app-accent-rgb), 0.35)',
                    color: 'var(--app-accent)',
                  }}
                  className="absolute top-0 right-0 rounded-bl-2xl border-l border-b px-3.5 py-1 text-[10px] font-bold uppercase tracking-widest"
                >
                  Leader
                </div>
              )}

              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#080b11] border border-white/[0.08]">
                  {mode.icon}
                </div>
                <div>
                  <h4 className="text-base font-bold text-white">
                    {mode.title}
                  </h4>
                  <span className="text-xs text-slate-400 font-mono">{mode.cadence}</span>
                </div>
              </div>

              {/* Main Rating Display */}
              <div className="mt-6 flex items-baseline justify-between border-b border-white/[0.07] pb-4">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Classement Actuel
                  </span>
                  <div className="font-mono text-4xl font-extrabold text-white tabular-nums">
                    {currentRating !== null ? currentRating : '—'}
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Record
                  </span>
                  <div className="font-mono text-2xl font-bold text-sky-400 tabular-nums">
                    {bestRating !== null ? bestRating : '—'}
                  </div>
                  {rd && <div className="text-[10px] text-slate-500 font-mono">RD : {rd}</div>}
                </div>
              </div>

              {/* Detailed Game Record & Winrate */}
              <div className="mt-4 space-y-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Bilan des duels :</span>
                  <div className="font-mono text-xs font-bold tabular-nums">
                    <span className="text-emerald-400">{record?.win ?? 0}V</span>
                    <span className="mx-1.5 text-slate-600">·</span>
                    <span className="text-white">{record?.draw ?? 0}N</span>
                    <span className="mx-1.5 text-slate-600">·</span>
                    <span className="text-rose-400">{record?.loss ?? 0}D</span>
                  </div>
                </div>

                {/* Winrate Bar */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5 tabular-nums">
                    <span className="text-slate-400">Ratio de victoire</span>
                    <span className="font-mono font-bold text-sky-400">{winRate}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#080b11] overflow-hidden border border-white/[0.08]">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-400 to-sky-400 rounded-full transition-all duration-500"
                      style={{ width: `${winRate}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                    <span>{totalGames} parties jouées</span>
                  </div>
                </div>

                {bestGameUrl && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <a
                      href={bestGameUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-white transition-colors font-medium"
                    >
                      <span>Consulter la meilleure partie</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
