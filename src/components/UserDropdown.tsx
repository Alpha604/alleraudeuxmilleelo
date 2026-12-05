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

interface DropdownGoogleUserInfo {
  displayName?: string | null;
  email?: string | null;
  photoUrl?: string | null;
  customName?: string;
  customTag?: string;
}

interface UserDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  profile?: ChessComProfileResponse;
  stats?: ChessComStatsResponse | null;
  username: string;
  isAdmin: boolean;
  isSpectator?: boolean;
  isReadOnlyViewer?: boolean;
  googleUserInfo?: DropdownGoogleUserInfo | null;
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
  isReadOnlyViewer = false,
  googleUserInfo = null,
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

  // Format session expiration (5h max)
  const sessionExpFormatted = sessionExpiresAt
    ? new Date(sessionExpiresAt).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Paris',
      })
    : '5h max';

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
        className={`absolute ${positionClasses} z-50 w-72 sm:w-80 rounded-2xl border border-sky-500/30 bg-[#0c0f14] shadow-[0_20px_50px_rgba(0,0,0,0.85)] overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-left`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header minimal info */}
        <div className="relative p-4 border-b border-neutral-800/80 bg-sky-950/20">
          <div className="flex items-center gap-3">
            {profile?.avatar ? (
              <img
                src={profile.avatar}
                alt={profile.name || username}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-xl border border-sky-400 object-cover shrink-0 shadow-md"
              />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400 bg-neutral-900 text-xs font-black text-sky-400 shrink-0">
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
              <span className="text-[11px] font-mono text-neutral-400 truncate block">
                @{username}
              </span>
            </div>
          </div>
        </div>

        {/* Minimal Actions for Spectator */}
        <div className="p-2 space-y-1 text-xs">
          <button
            type="button"
            onClick={() => handleTabClick('profile')}
            className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-200 hover:text-white hover:bg-neutral-800/80 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <User className="h-4 w-4 text-[#facc15]" />
              <span>Voir le Profil & Stats</span>
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-neutral-500" />
          </button>

          <div className="pt-1 border-t border-neutral-800/80 mt-1">
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl text-[#ef4444] hover:bg-[#ef4444]/15 transition-colors font-bold"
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
  // 1B. STRICT READ-ONLY GOOGLE VIEWER DROPDOWN (NO 2FA / NO SETTINGS)
  // ========================================================
  if (isReadOnlyViewer) {
    const displayLabel =
      googleUserInfo?.customName ||
      googleUserInfo?.displayName ||
      googleUserInfo?.email ||
      'Visiteur Google';
    const avatarUrl = googleUserInfo?.photoUrl || profile?.avatar;

    return (
      <div
        ref={dropdownRef}
        className={`absolute ${positionClasses} z-50 w-80 rounded-2xl border border-neutral-800 bg-[#0c0f14] shadow-[0_20px_50px_rgba(0,0,0,0.85)] overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-left`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative p-4 border-b border-neutral-800/80 bg-neutral-950/60">
          <div className="flex items-center gap-3">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayLabel}
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-2xl border border-sky-400/60 object-cover shrink-0 shadow-md"
              />
            ) : (
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sky-400/60 bg-neutral-900 text-xs font-black text-sky-300 shrink-0">
                {displayLabel.substring(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-white truncate">{displayLabel}</span>
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[9px] font-black uppercase shrink-0">
                  Lecture seule
                </span>
                {googleUserInfo?.customTag && (
                  <span className="px-1.5 py-0.5 rounded bg-white/10 text-neutral-200 text-[9px] font-bold shrink-0">
                    {googleUserInfo.customTag}
                  </span>
                )}
              </div>
              {googleUserInfo?.email && (
                <span className="text-[11px] font-mono text-neutral-400 truncate block">
                  {googleUserInfo.email}
                </span>
              )}
              <span className="text-[10px] font-mono text-neutral-500 truncate block">
                Consultation de @{username}
              </span>
            </div>
          </div>
        </div>

        <div className="p-2 space-y-1 text-xs">
          <button
            type="button"
            onClick={() => handleTabClick('profile')}
            className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-200 hover:text-white hover:bg-neutral-800/70 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <User className="h-4 w-4 text-[#facc15]" />
              <span className="font-bold">Profil du Joueur</span>
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-neutral-500" />
          </button>

          <button
            type="button"
            onClick={() => handleTabClick('charts')}
            className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-300 hover:text-white hover:bg-neutral-800/70 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <BarChart2 className="h-4 w-4 text-[#facc15]" />
              <span>Statistiques &amp; Courbe Elo</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleTabClick('calendar')}
            className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-300 hover:text-white hover:bg-neutral-800/70 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <Calendar className="h-4 w-4 text-[#facc15]" />
              <span>Calendrier de Performance</span>
            </div>
          </button>

          <div className="px-2.5 py-1.5 rounded-xl bg-neutral-950/70 border border-neutral-800/70 flex items-center justify-between text-[10px] text-neutral-400">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              <span>Lecture seule · Aucune modification</span>
            </div>
            <span className="font-mono text-[9px]">{sessionExpFormatted}</span>
          </div>

          <div className="pt-1 border-t border-neutral-800/70 mt-1">
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl text-[#ef4444] hover:bg-[#ef4444]/15 transition-colors font-bold"
            >
              <LogOut className="h-4 w-4" />
              <span>Changer de compte / Déconnexion</span>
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
      className={`absolute ${positionClasses} z-50 w-80 sm:w-88 rounded-2xl border border-neutral-800 bg-[#0c0f14] shadow-[0_20px_50px_rgba(0,0,0,0.8)] overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-left`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* 1. Header Profile Banner with Blurred Photo Background & Base Info */}
      <div className="relative p-4.5 border-b border-neutral-800/80 overflow-hidden">
        {profile?.avatar ? (
          <div
            className="absolute inset-0 bg-cover bg-center blur-xl scale-125 opacity-25 pointer-events-none transition-all"
            style={{ backgroundImage: `url(${profile.avatar})` }}
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#facc15]/15 via-transparent to-transparent pointer-events-none" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#0c0f14]/50 via-[#0c0f14]/85 to-[#0c0f14]" />

        <div className="relative z-10 space-y-3">
          <div className="flex items-center gap-3">
            {profile?.avatar ? (
              <img
                src={profile.avatar}
                alt={profile.name || username}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-2xl border-2 border-[#facc15] object-cover shadow-[0_0_15px_rgba(250,204,21,0.35)] shrink-0"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#facc15] bg-neutral-900 text-sm font-black text-[#facc15] shrink-0 shadow-lg">
                {username.substring(0, 2).toUpperCase()}
              </div>
            )}

            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-bold text-white truncate">
                  {profile?.name || username}
                </span>
                {isAdmin ? (
                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#10b981]/20 border border-[#10b981]/40 text-[#10b981] text-[9px] font-black uppercase tracking-wider shrink-0">
                    Permissions A2F
                  </span>
                ) : (
                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-neutral-800 border border-neutral-700 text-neutral-300 text-[9px] font-bold uppercase tracking-wider shrink-0">
                    Sans permissions
                  </span>
                )}
              </div>
              <span className="text-xs font-mono text-neutral-300 truncate">
                @{username}
              </span>
              {(joinedDateFormatted || profile?.location) && (
                <div className="flex items-center gap-1.5 text-[10px] text-neutral-400 truncate">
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

          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-neutral-800/60 font-mono text-center">
            <div className="p-1.5 rounded-xl bg-neutral-900 border border-neutral-800">
              <span className="text-[9px] text-neutral-400 block font-sans uppercase">Bullet</span>
              <span className="text-xs font-bold text-white">
                {stats?.chess_bullet?.last?.rating ?? '—'}
              </span>
            </div>
            <div className="p-1.5 rounded-xl bg-neutral-900 border border-neutral-800">
              <span className="text-[9px] text-neutral-400 block font-sans uppercase">Blitz</span>
              <span className="text-xs font-bold text-[#facc15]">
                {stats?.chess_blitz?.last?.rating ?? '—'}
              </span>
            </div>
            <div className="p-1.5 rounded-xl bg-neutral-900 border border-neutral-800">
              <span className="text-[9px] text-neutral-400 block font-sans uppercase">Rapide</span>
              <span className="text-xs font-bold text-white">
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
          className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-200 hover:text-white hover:bg-neutral-800/70 transition-colors group"
        >
          <div className="flex items-center gap-2.5">
            <User className="h-4 w-4 text-[#facc15]" />
            <span className="font-bold">Page Profil & Grande Bannière</span>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#facc15]/10 text-[#facc15] font-mono">
            Voir
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleTabClick('charts')}
          className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-300 hover:text-white hover:bg-neutral-800/70 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <BarChart2 className="h-4 w-4 text-[#facc15]" />
            <span>Statistiques & Courbe Elo</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleTabClick('calendar')}
          className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-300 hover:text-white hover:bg-neutral-800/70 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <Calendar className="h-4 w-4 text-[#facc15]" />
            <span>Calendrier de Performance</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleTabClick('settings')}
          className="w-full flex items-center justify-between p-2 rounded-xl text-neutral-300 hover:text-white hover:bg-neutral-800/70 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-[#facc15]" />
            <span>Paramètres du Projet</span>
          </div>
          {!isAdmin && <Lock className="h-3 w-3 text-neutral-500" />}
        </button>

        {/* Session & Permissions status */}
        <div className="px-2.5 py-1.5 rounded-xl bg-neutral-950/60 border border-neutral-800/60 flex items-center justify-between text-[10px] text-neutral-400">
          <div className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${isAdmin ? 'bg-[#10b981]' : 'bg-amber-400'}`} />
            <span>{isAdmin ? 'Admin 2FA actif' : 'Accès sans permissions'}</span>
          </div>
          <span className="font-mono text-[9px]">{sessionExpFormatted}</span>
        </div>

        {/* Unlock/Lock Permissions & Reset Session */}
        <div className="pt-1 border-t border-neutral-800/60 mt-1 space-y-1">
          {isAdmin && onLockAdmin ? (
            <button
              type="button"
              onClick={() => {
                onLockAdmin();
                onClose();
              }}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl text-amber-400 hover:bg-amber-500/15 transition-colors font-bold"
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
              className="w-full flex items-center gap-2.5 p-2 rounded-xl text-[#facc15] hover:bg-[#facc15]/15 transition-colors font-bold"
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
            className="w-full flex items-center gap-2.5 p-2 rounded-xl text-[#ef4444] hover:bg-[#ef4444]/15 transition-colors font-bold"
          >
            <LogOut className="h-4 w-4" />
            <span>Fermer / Réinitialiser la session</span>
          </button>
        </div>
      </div>
    </div>
  );
};
