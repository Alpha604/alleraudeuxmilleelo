/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import {
  ArrowRight,
  BarChart2,
  Calendar,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  Unlock,
  User,
} from 'lucide-react';
import { ChessComProfileResponse, ChessComStatsResponse } from '../types/chess';
import { NavTab } from './Navbar';

interface UserDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  profile?: ChessComProfileResponse;
  stats?: ChessComStatsResponse | null;
  username: string;
  isAdmin: boolean;
  isSpectator?: boolean;
  onSelectTab: (tab: NavTab) => void;
  onLogout: () => void;
  onOpenSecurityModal?: (title?: string) => void;
  onLockAdmin?: () => void;
  sessionExpiresAt?: number;
  placement?: 'bottom-right' | 'top-right' | 'sidebar-bottom';
}

export const UserDropdown: React.FC<UserDropdownProps> = ({
  isOpen,
  onClose,
  profile,
  stats,
  username,
  isAdmin,
  isSpectator,
  onSelectTab,
  onLogout,
  onOpenSecurityModal,
  onLockAdmin,
  sessionExpiresAt,
  placement = 'bottom-right',
}) => {
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Format joined date
  const joinedDateFormatted = profile?.joined
    ? new Date(profile.joined * 1000).toLocaleDateString('fr-FR', {
        month: 'short',
        year: 'numeric',
      })
    : '';

  // Handle click outside to close dropdown
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Format session expiration
  const sessionExpFormatted = sessionExpiresAt
    ? new Date(sessionExpiresAt).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Paris',
      })
    : '24h active';

  const handleTabClick = (tab: NavTab) => {
    onSelectTab(tab);
    onClose();
  };

  // Position classes depending on placement
  let positionClasses = 'right-0 top-full mt-2';
  if (placement === 'sidebar-bottom') {
    positionClasses = 'left-0 bottom-full mb-2 w-72 sm:w-80';
  } else if (placement === 'top-right') {
    positionClasses = 'right-0 bottom-full mb-2';
  }

  // ========================================================
  // 1. STRICTLY RESTRICTED MINIMAL DROPDOWN FOR SPECTATOR MODE
  // ========================================================
  if (isSpectator) {
    return (
      <div
        ref={dropdownRef}
        className={`absolute ${positionClasses} z-50 w-72 sm:w-80 rounded-2xl border border-sky-400/30 bg-[#0e131d] shadow-[0_20px_50px_rgba(0,0,0,0.85)] overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-left`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header minimal info */}
        <div className="relative p-4 border-b border-white/[0.08] bg-[#0c1018]">
          <div className="flex items-center gap-3">
            {profile?.avatar ? (
              <img
                src={profile.avatar}
                alt={profile.name || username}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-xl border border-sky-400 object-cover shrink-0 shadow-md"
              />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400 bg-[#080b11] text-xs font-black text-sky-400 shrink-0">
                {username.substring(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white truncate">
                  {profile?.name || username}
                </span>
                <span className="px-1.5 py-0.2 rounded bg-sky-500/20 border border-sky-500/40 text-sky-400 text-[9px] font-black uppercase shrink-0">
                  Spectateur
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-400 truncate block">
                @{username}
              </span>
            </div>
          </div>
        </div>

        {/* Minimal Actions for Spectator (No account switch, only Profile & Logout) */}
        <div className="p-2 space-y-1 text-xs">
          <button
            type="button"
            onClick={() => handleTabClick('profile')}
            className="w-full flex items-center justify-between p-2 rounded-xl text-slate-200 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <User className="h-4 w-4 text-sky-400" />
              <span>Voir le Profil & Stats</span>
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
          </button>

          <div className="pt-1 border-t border-white/[0.07] mt-1">
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl text-rose-400 hover:bg-rose-500/15 transition-colors font-bold cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>Déconnexion</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ========================================================
  // 2. FULL AUTHORIZED USER DROPDOWN (CONNECTED)
  // ========================================================
  return (
    <div
      ref={dropdownRef}
      className={`absolute ${positionClasses} z-50 w-80 sm:w-88 rounded-2xl border border-white/[0.08] bg-[#0e131d] shadow-[0_20px_50px_rgba(0,0,0,0.8)] overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-left`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* 1. Header Profile Banner */}
      <div className="relative p-4.5 border-b border-white/[0.08] overflow-hidden bg-[#0c1018]">
        <div className="absolute inset-0 bg-gradient-to-br from-sky-400/10 via-transparent to-transparent pointer-events-none" />

        <div className="relative z-10 space-y-3">
          <div className="flex items-center gap-3">
            {profile?.avatar ? (
              <img
                src={profile.avatar}
                alt={profile.name || username}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-2xl border-2 border-sky-400 object-cover shrink-0"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-sky-400 bg-[#080b11] text-sm font-black text-sky-400 shrink-0 shadow-lg">
                {username.substring(0, 2).toUpperCase()}
              </div>
            )}

            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-bold text-white truncate">
                  {profile?.name || username}
                </span>
                {isAdmin ? (
                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-[9px] font-black uppercase tracking-wider shrink-0">
                    Permissions A2F
                  </span>
                ) : (
                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-white/[0.06] border border-white/[0.1] text-slate-300 text-[9px] font-bold uppercase tracking-wider shrink-0">
                    Sans permissions
                  </span>
                )}
              </div>
              <span className="text-xs font-mono text-slate-300 truncate">
                @{username}
              </span>
              {(joinedDateFormatted || profile?.location) && (
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400 truncate">
                  {joinedDateFormatted && <span>Inscrit {joinedDateFormatted}</span>}
                  {profile?.location && (
                    <>
                      <span>·</span>
                      <span className="truncate">{profile.location}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/[0.07] font-mono text-center">
            <div className="p-1.5 rounded-xl bg-[#080b11] border border-white/[0.08]">
              <span className="text-[9px] text-slate-400 block font-sans uppercase">Bullet</span>
              <span className="text-xs font-bold text-white tabular-nums">
                {stats?.chess_bullet?.last?.rating ?? '—'}
              </span>
            </div>
            <div className="p-1.5 rounded-xl bg-[#080b11] border border-sky-400/30">
              <span className="text-[9px] text-slate-400 block font-sans uppercase">Blitz</span>
              <span className="text-xs font-bold text-sky-400 tabular-nums">
                {stats?.chess_blitz?.last?.rating ?? '—'}
              </span>
            </div>
            <div className="p-1.5 rounded-xl bg-[#080b11] border border-white/[0.08]">
              <span className="text-[9px] text-slate-400 block font-sans uppercase">Rapide</span>
              <span className="text-xs font-bold text-white tabular-nums">
                {stats?.chess_rapid?.last?.rating ?? '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Menu Items List */}
      <div className="p-2 space-y-1 text-xs">
        <button
          type="button"
          onClick={() => handleTabClick('profile')}
          className="w-full flex items-center justify-between p-2 rounded-xl text-slate-200 hover:text-white hover:bg-white/[0.06] transition-colors group cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <User className="h-4 w-4 text-sky-400" />
            <span className="font-bold">Page Profil & Grande Bannière</span>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded-md bg-sky-400/10 text-sky-400 font-mono">
            Voir
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleTabClick('charts')}
          className="w-full flex items-center justify-between p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <BarChart2 className="h-4 w-4 text-sky-400" />
            <span>Statistiques & Courbe Elo</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleTabClick('calendar')}
          className="w-full flex items-center justify-between p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <Calendar className="h-4 w-4 text-sky-400" />
            <span>Calendrier de Performance</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleTabClick('settings')}
          className="w-full flex items-center justify-between p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-sky-400" />
            <span>Paramètres du Projet</span>
          </div>
          {!isAdmin && <Lock className="h-3 w-3 text-slate-500" />}
        </button>

        {/* Session & Permissions status */}
        <div className="px-2.5 py-1.5 rounded-xl bg-[#080b11]/70 border border-white/[0.07] flex items-center justify-between text-[10px] text-slate-400">
          <div className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${isAdmin ? 'bg-emerald-400' : 'bg-indigo-400'}`} />
            <span>{isAdmin ? 'Admin 2FA actif' : 'Accès sans permissions'}</span>
          </div>
          <span className="font-mono text-[9px] tabular-nums">{sessionExpFormatted}</span>
        </div>

        {/* Unlock/Lock Permissions & Reset Session */}
        <div className="pt-1 border-t border-white/[0.07] mt-1 space-y-1">
          {isAdmin && onLockAdmin ? (
            <button
              type="button"
              onClick={() => {
                onLockAdmin();
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl text-indigo-300 hover:bg-indigo-500/15 transition-colors font-bold cursor-pointer"
            >
              <Unlock className="h-4 w-4" />
              <span>Retirer les permissions (Verrouiller 2FA)</span>
            </button>
          ) : !isAdmin && onOpenSecurityModal ? (
            <button
              type="button"
              onClick={() => {
                onOpenSecurityModal('Déverrouiller les permissions Admin');
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl text-sky-400 hover:bg-sky-400/15 transition-colors font-bold cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Déverrouiller les permissions (A2F)</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              onLogout();
              onClose();
            }}
            className="w-full flex items-center gap-2.5 p-2 rounded-xl text-rose-400 hover:bg-rose-500/15 transition-colors font-bold cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Fermer / Réinitialiser la session</span>
          </button>
        </div>
      </div>
    </div>
  );
};
