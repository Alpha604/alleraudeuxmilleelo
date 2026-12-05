/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Activity,
  BarChart2,
  Calendar,
  CheckCircle2,
  Code2,
  Database,
  Flame,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { ChessComProfileResponse, ChessComStatsResponse } from '../types/chess';
import {
  formatJsonBinShortTime,
  formatJsonBinTimestamp,
  JSONBIN_TEMPORARILY_DISABLED,
  JsonBinSyncState,
} from '../utils/cloudSync';
import { FirebaseIndicatorStatus } from '../utils/syncDiagnostics';
import { NavTab } from './Navbar';
import { UserDropdown } from './UserDropdown';

interface SidebarGoogleUserInfo {
  displayName?: string | null;
  email?: string | null;
  photoUrl?: string | null;
  customName?: string;
  customTag?: string;
}

interface SidebarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onSync: () => void;
  isSyncing: boolean;
  lastSyncTime: string | null;
  lastJsonBinSyncTime?: number | null;
  isAdmin: boolean;
  isIframe: boolean;
  isSpectator?: boolean;
  isReadOnlyViewer?: boolean;
  googleUserInfo?: SidebarGoogleUserInfo | null;
  onOpenSecurityModal: (title?: string, onGranted?: () => void) => void;
  onLockAdmin: () => void;
  onOpenNetworkModal?: () => void;
  jsonBinStatus?: JsonBinSyncState;
  onOpenFirebaseModal?: () => void;
  firebaseStatus?: FirebaseIndicatorStatus;
  lastFirebaseSyncTime?: number | null;
  firebaseIssuesCount?: number;
  isNetworkOnline?: boolean;
  profile?: ChessComProfileResponse;
  stats?: ChessComStatsResponse | null;
  username: string;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  onLogout?: () => void;
  sessionExpiresAt?: number;
  hasAdminAccess?: boolean;
  onQuickSwitchAccount?: (targetUsername: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  onSync,
  isSyncing,
  lastSyncTime,
  lastJsonBinSyncTime,
  isAdmin,
  isIframe,
  isSpectator = false,
  isReadOnlyViewer = false,
  googleUserInfo = null,
  onOpenSecurityModal,
  onLockAdmin,
  onOpenNetworkModal,
  jsonBinStatus = 'pending_keys',
  onOpenFirebaseModal,
  firebaseStatus = 'auth_required',
  lastFirebaseSyncTime,
  firebaseIssuesCount = 0,
  isNetworkOnline = true,
  profile,
  stats,
  username,
  isExpanded,
  onToggleExpanded,
  onLogout = () => {},
  sessionExpiresAt,
  hasAdminAccess = false,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const handleTabClick = (tab: NavTab) => {
    if (isSpectator && (tab === 'history' || tab === 'iframe' || tab === 'settings' || tab === 'tests' || tab === 'admin')) {
      return;
    }
    if (isReadOnlyViewer && (tab === 'iframe' || tab === 'settings' || tab === 'tests' || tab === 'admin')) {
      return;
    }
    if (isIframe && (tab === 'settings' || tab === 'tests' || tab === 'admin')) {
      return;
    }
    if (!isAdmin && (tab === 'settings' || tab === 'tests' || tab === 'admin')) {
      if (!hasAdminAccess) return;
      onOpenSecurityModal(
        tab === 'settings'
          ? 'Paramètres du projet'
          : tab === 'admin'
          ? 'Panel Administrateur'
          : 'Suite de tests',
        () => onSelectTab(tab)
      );
      return;
    }
    onSelectTab(tab);
  };

  const canAccessAdminTabs = !isIframe && !isSpectator && !isReadOnlyViewer && hasAdminAccess;

  const navItems: { key: NavTab; label: string; icon: React.ReactNode; protected?: boolean }[] = [
    { key: 'dashboard', label: 'Tableau de bord', icon: <Activity className="h-4 w-4" /> },
    { key: 'charts', label: 'Graphique', icon: <BarChart2 className="h-4 w-4" /> },
    { key: 'calendar', label: 'Calendrier', icon: <Calendar className="h-4 w-4" /> },
    ...(!isSpectator ? [{ key: 'history' as NavTab, label: 'Journal Syncs', icon: <RefreshCw className="h-4 w-4" /> }] : []),
    ...(canAccessAdminTabs
      ? [{ key: 'tests' as NavTab, label: 'Tests', icon: <CheckCircle2 className="h-4 w-4" />, protected: true }]
      : []),
    ...(!isSpectator && !isReadOnlyViewer ? [{ key: 'iframe' as NavTab, label: 'Iframe', icon: <Code2 className="h-4 w-4" /> }] : []),
    ...(canAccessAdminTabs
      ? [{ key: 'settings' as NavTab, label: 'Paramètres', icon: <Settings className="h-4 w-4" />, protected: true }]
      : []),
    ...(canAccessAdminTabs
      ? [{ key: 'admin' as NavTab, label: 'Panel Admin', icon: <ShieldAlert className="h-4 w-4" />, protected: true }]
      : []),
  ];

  const formattedSyncTime = lastSyncTime
    ? new Date(lastSyncTime).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <aside
      aria-label="Navigation latérale gauche"
      className={`hidden lg:flex fixed top-2.5 left-2.5 bottom-2.5 z-40 flex-col rounded-[26px] apple-liquid-sidebar transition-[width] duration-300 ease-out ${
        isExpanded ? 'w-[238px]' : 'w-[66px]'
      }`}
    >
      {/* Top Specular Glass Rim Sheen */}
      <div
        className="pointer-events-none absolute inset-x-6 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/45 to-transparent"
        aria-hidden="true"
      />

      {/* Top Header: Open/Close Toggle Button */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/[0.1] h-14 shrink-0">
        {isExpanded ? (
          <>
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-300/90 pl-1.5">
              Menu
            </span>
            <button
              type="button"
              onClick={onToggleExpanded}
              className="apple-liquid-btn flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-neutral-200 hover:text-[#fde047] whitespace-nowrap shrink-0"
              title="Fermer le menu"
            >
              <PanelLeftClose className="h-3.5 w-3.5 text-[#facc15]" />
              <span className="text-[11px] font-semibold">Fermer</span>
            </button>
          </>
        ) : (
          <div className="w-full flex justify-center">
            <button
              type="button"
              onClick={onToggleExpanded}
              className="apple-liquid-btn flex h-9 w-9 items-center justify-center rounded-xl text-[#fde047] hover:text-white"
              title="Ouvrir le menu"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Navigation Links */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1.5 scrollbar-none">
        {navItems.map((item) => {
          const isActive = currentTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleTabClick(item.key)}
              title={!isExpanded ? item.label : undefined}
              className={`w-full flex items-center rounded-2xl text-xs font-semibold transition-all relative group ${
                isExpanded ? 'gap-3 px-3 py-2.5' : 'justify-center p-2.5'
              } ${
                isActive
                  ? 'apple-liquid-nav-active'
                  : 'apple-liquid-nav-idle text-neutral-300 hover:text-white'
              }`}
            >
              <span
                className={`shrink-0 transition-colors ${
                  isActive ? 'text-[#fde047] drop-shadow-[0_0_8px_rgba(250,204,21,0.45)]' : 'text-neutral-400 group-hover:text-white'
                }`}
              >
                {item.icon}
              </span>

              {isExpanded && (
                <span className={`truncate flex-1 text-left ${isActive ? 'font-bold text-white' : ''}`}>
                  {item.label}
                </span>
              )}

              {item.protected && !isAdmin && (
                <Lock
                  className={`h-3 w-3 shrink-0 ${
                    isActive ? 'text-[#fde047]' : 'text-[#facc15]/90'
                  } ${!isExpanded ? 'absolute top-1.5 right-1.5' : ''}`}
                />
              )}

              {/* Floating Glass Tooltip in collapsed mode */}
              {!isExpanded && (
                <div className="apple-liquid-popover absolute left-full ml-3.5 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl text-xs font-semibold text-white whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50">
                  {item.label}
                  {item.protected && !isAdmin && ' (2FA)'}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Action Controls Section: Sync, JSONBin, Firebase, 2FA */}
      <div className="apple-liquid-dock-well p-2.5 space-y-2">
        {/* Spectator Mode Indicator */}
        {isSpectator && (
          <div
            className={`apple-liquid-btn apple-liquid-sky w-full flex items-center rounded-2xl font-bold text-xs text-sky-300 ${
              isExpanded ? 'gap-2.5 px-3 py-2' : 'justify-center p-2.5'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)] shrink-0" />
            {isExpanded && <span className="text-[11px] truncate font-sans">Mode Spectateur</span>}
          </div>
        )}

        {/* Read-Only Google Viewer Indicator */}
        {!isSpectator && isReadOnlyViewer && (
          <div
            className={`apple-liquid-btn apple-liquid-sky w-full flex items-center rounded-2xl font-bold text-xs text-sky-200 ${
              isExpanded ? 'gap-2.5 px-3 py-2' : 'justify-center p-2.5'
            }`}
            title="Mode Lecture seule — Consultation en direct sans droit de modification"
          >
            <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)] shrink-0" />
            {isExpanded && <span className="text-[11px] truncate font-sans">Lecture seule</span>}
          </div>
        )}

        {/* 1. Classic Sync Button (Owner only) */}
        {!isIframe && !isSpectator && !isReadOnlyViewer && (
          <button
            type="button"
            onClick={onSync}
            disabled={isSyncing}
            title="Synchroniser immédiatement avec l'API Chess.com"
            className={`apple-liquid-btn apple-liquid-gold w-full flex items-center rounded-2xl font-bold text-xs disabled:opacity-50 ${
              isExpanded
                ? 'gap-2.5 px-3 py-2.5 text-white'
                : 'justify-center p-2.5 text-[#fde047]'
            }`}
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 text-[#fde047] drop-shadow-[0_0_6px_rgba(250,204,21,0.45)] ${
                isSyncing ? 'animate-spin' : ''
              }`}
            />
            {isExpanded && (
              <div className="flex flex-col text-left leading-tight truncate">
                <span className="text-white font-bold">
                  {isSyncing ? 'Sync...' : 'Synchroniser'}
                </span>
                <span className="text-[10px] font-mono text-neutral-300/90 tabular-nums">
                  {formattedSyncTime ? `Dernière : ${formattedSyncTime}` : 'Non synchronisé'}
                </span>
              </div>
            )}
          </button>
        )}

        {/* 2. JSONBin & Network Status (Strictly Admin 2FA Only) */}
        {isAdmin && !isSpectator && !isReadOnlyViewer && (() => {
          const isJsonDisabled = JSONBIN_TEMPORARILY_DISABLED || jsonBinStatus === 'disabled';
          return (
            <button
              type="button"
              onClick={onOpenNetworkModal}
              title={`Réseau : ${isNetworkOnline ? 'En ligne' : 'Déconnecté'} · JSONBin : ${
                isJsonDisabled
                  ? 'Archivé (Firebase Actif)'
                  : jsonBinStatus === 'synced'
                  ? 'Synchronisé'
                  : jsonBinStatus === 'error'
                  ? 'Erreur'
                  : jsonBinStatus === 'syncing'
                  ? 'Synchro...'
                  : 'En attente'
              } · Dernière MàJ : ${formatJsonBinTimestamp(lastJsonBinSyncTime)}`}
              className={`apple-liquid-btn w-full flex items-center rounded-2xl font-bold text-xs ${
                isExpanded ? 'gap-2.5 px-3 py-2' : 'justify-center p-2.5'
              } ${
                !isNetworkOnline || (!isJsonDisabled && jsonBinStatus === 'error')
                  ? 'apple-liquid-red text-[#fca5a5]'
                  : isJsonDisabled
                  ? 'apple-liquid-sky text-sky-200'
                  : jsonBinStatus === 'synced'
                  ? 'apple-liquid-emerald text-[#6ee7b7]'
                  : 'apple-liquid-gold text-[#fde047]'
              }`}
            >
              <Database className="h-4 w-4 shrink-0" />
              {isExpanded && (
                <div className="flex-1 flex items-center justify-between text-left leading-tight min-w-0 gap-1.5">
                  <div className="flex flex-col min-w-0">
                    <span className="text-white/95 font-semibold truncate">Cache JSONBin</span>
                    <span className="text-[10px] font-mono text-neutral-300/80 truncate tabular-nums">
                      {isJsonDisabled
                        ? 'Firebase Principal'
                        : lastJsonBinSyncTime
                        ? `MàJ : ${formatJsonBinShortTime(lastJsonBinSyncTime)}`
                        : 'Jamais MàJ'}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border text-[10px] font-mono shrink-0 backdrop-blur-sm ${
                      !isNetworkOnline || (!isJsonDisabled && jsonBinStatus === 'error')
                        ? 'bg-[#ef4444]/20 border-[#ef4444]/35 text-red-200'
                        : isJsonDisabled
                        ? 'bg-sky-500/20 border-sky-400/35 text-sky-200'
                        : jsonBinStatus === 'synced'
                        ? 'bg-[#10b981]/20 border-[#10b981]/35 text-emerald-200'
                        : 'bg-[#facc15]/20 border-[#facc15]/35 text-yellow-200'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        !isNetworkOnline || (!isJsonDisabled && jsonBinStatus === 'error')
                          ? 'bg-[#ef4444]'
                          : isJsonDisabled
                          ? 'bg-sky-400'
                          : jsonBinStatus === 'synced'
                          ? 'bg-[#10b981]'
                          : 'bg-[#facc15]'
                      }`}
                    />
                    {isJsonDisabled
                      ? 'Pause'
                      : jsonBinStatus === 'error'
                      ? 'Err'
                      : jsonBinStatus === 'synced'
                      ? 'OK'
                      : 'Sync'}
                  </span>
                </div>
              )}
            </button>
          );
        })()}

        {/* 2b. Firebase Cloud & Diagnostics Status (Strictly Admin 2FA Only) */}
        {isAdmin && !isSpectator && !isReadOnlyViewer && onOpenFirebaseModal && (
          <button
            type="button"
            onClick={onOpenFirebaseModal}
            title={`Firebase : ${
              firebaseStatus === 'synced'
                ? 'Principal actif'
                : firebaseStatus === 'blocked'
                ? 'Bloqué par client (Cache local)'
                : firebaseStatus === 'offline'
                ? 'Hors ligne'
                : firebaseStatus === 'error'
                ? 'Erreur détectée'
                : firebaseStatus === 'fallback'
                ? 'Cache local'
                : 'Auth Google requise'
            } · Dernière MàJ : ${formatJsonBinTimestamp(lastFirebaseSyncTime)}${
              firebaseIssuesCount > 0 ? ` · ${firebaseIssuesCount} problème(s)` : ''
            }`}
            className={`apple-liquid-btn relative w-full flex items-center rounded-2xl font-bold text-xs ${
              isExpanded ? 'gap-2.5 px-3 py-2' : 'justify-center p-2.5'
            } ${
              firebaseStatus === 'error' || firebaseStatus === 'offline'
                ? 'apple-liquid-red text-[#fca5a5]'
                : firebaseStatus === 'synced'
                ? 'apple-liquid-emerald text-[#6ee7b7]'
                : 'apple-liquid-amber text-amber-200'
            }`}
          >
            <Flame className="h-4 w-4 shrink-0" />
            {isExpanded ? (
              <div className="flex-1 flex items-center justify-between text-left leading-tight min-w-0 gap-1.5">
                <div className="flex flex-col min-w-0">
                  <span className="text-white/95 font-semibold truncate">Firebase Cloud</span>
                  <span className="text-[10px] font-mono text-neutral-300/80 truncate tabular-nums">
                    {lastFirebaseSyncTime
                      ? `MàJ : ${formatJsonBinShortTime(lastFirebaseSyncTime)}`
                      : firebaseStatus === 'blocked'
                      ? 'Canal bloqué'
                      : 'Base principale'}
                  </span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border text-[10px] font-mono shrink-0 backdrop-blur-sm ${
                    firebaseStatus === 'error' || firebaseStatus === 'offline'
                      ? 'bg-[#ef4444]/20 border-[#ef4444]/35 text-red-200'
                      : firebaseStatus === 'synced' && firebaseIssuesCount === 0
                      ? 'bg-[#10b981]/20 border-[#10b981]/35 text-emerald-200'
                      : 'bg-amber-500/20 border-amber-400/35 text-amber-200'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      firebaseStatus === 'error' || firebaseStatus === 'offline'
                        ? 'bg-[#ef4444]'
                        : firebaseStatus === 'synced' && firebaseIssuesCount === 0
                        ? 'bg-[#10b981]'
                        : 'bg-amber-400'
                    }`}
                  />
                  {firebaseIssuesCount > 0
                    ? `${firebaseIssuesCount}!`
                    : firebaseStatus === 'synced'
                    ? 'OK'
                    : firebaseStatus === 'blocked'
                    ? 'Bloq'
                    : firebaseStatus === 'offline'
                    ? 'Off'
                    : firebaseStatus === 'error'
                    ? 'Err'
                    : firebaseStatus === 'fallback'
                    ? 'Repli'
                    : 'Auth'}
                </span>
              </div>
            ) : (
              firebaseIssuesCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-amber-400 text-black text-[9px] font-black flex items-center justify-center tabular-nums shadow">
                  {firebaseIssuesCount > 9 ? '9+' : firebaseIssuesCount}
                </span>
              )
            )}
          </button>
        )}

        {/* 3. Admin 2FA (Strictly Owner Only) */}
        {!isIframe && !isSpectator && !isReadOnlyViewer && hasAdminAccess && (
          <div>
            {isAdmin ? (
              <button
                type="button"
                onClick={onLockAdmin}
                title="Session active. Cliquez pour verrouiller."
                className={`apple-liquid-btn apple-liquid-emerald w-full flex items-center rounded-2xl font-bold text-xs text-[#6ee7b7] ${
                  isExpanded ? 'gap-2 px-3 py-2' : 'justify-center p-2.5'
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                {isExpanded && (
                  <div className="flex-1 flex items-center justify-between">
                    <span className="text-white/95">Admin</span>
                    <span className="text-[10px] text-emerald-200 underline decoration-emerald-300/60">
                      Verrouiller
                    </span>
                  </div>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenSecurityModal('Espace Administrateur')}
                title="Accès protégé par 2FA Authenticator. Cliquez pour déverrouiller."
                className={`apple-liquid-btn apple-liquid-gold w-full flex items-center rounded-2xl font-bold text-xs text-[#fde047] ${
                  isExpanded ? 'gap-2 px-3 py-2' : 'justify-center p-2.5'
                }`}
              >
                <Lock className="h-4 w-4 shrink-0" />
                {isExpanded && (
                  <div className="flex-1 flex items-center justify-between">
                    <span className="text-white/95">2FA</span>
                    <span className="text-[10px] text-[#fde047]">Déverrouiller</span>
                  </div>
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {/* User Account Footer with Dropdown Menu */}
      <div className="relative border-t border-white/[0.1] p-1.5">
        <button
          type="button"
          onClick={() => setDropdownOpen(!dropdownOpen)}
          title="Ouvrir le menu déroulant de votre compte"
          className={`apple-liquid-nav-idle p-2 flex items-center gap-2.5 rounded-[18px] w-full text-left group ${
            !isExpanded ? 'justify-center' : ''
          }`}
        >
          {(isReadOnlyViewer && googleUserInfo?.photoUrl) || profile?.avatar ? (
            <img
              src={(isReadOnlyViewer && googleUserInfo?.photoUrl) || profile?.avatar}
              alt={profile?.name || username}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-full border border-[#facc15]/80 object-cover shrink-0 group-hover:scale-105 transition-transform shadow-[0_0_12px_rgba(250,204,21,0.22)]"
            />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[#facc15]/80 bg-white/[0.08] text-xs font-black text-[#fde047] shrink-0 group-hover:scale-105 transition-transform">
              {username.substring(0, 2).toUpperCase()}
            </div>
          )}

          {isExpanded && (
            <div className="flex flex-col leading-tight min-w-0 flex-1">
              <span className="text-xs font-bold text-white truncate group-hover:text-[#fde047] transition-colors">
                {isReadOnlyViewer
                  ? googleUserInfo?.customName || googleUserInfo?.displayName || profile?.name || username
                  : profile?.name || username}
              </span>
              <span className="text-[10px] font-mono text-neutral-300/80 truncate">
                {isReadOnlyViewer ? googleUserInfo?.email || 'Lecture seule' : `@${username}`}
              </span>
            </div>
          )}
        </button>

        <UserDropdown
          isOpen={dropdownOpen}
          onClose={() => setDropdownOpen(false)}
          profile={profile}
          stats={stats}
          username={username}
          isAdmin={isAdmin}
          isSpectator={isSpectator}
          isReadOnlyViewer={isReadOnlyViewer}
          googleUserInfo={googleUserInfo}
          onSelectTab={handleTabClick}
          onLogout={onLogout}
          onOpenSecurityModal={onOpenSecurityModal}
          onLockAdmin={onLockAdmin}
          sessionExpiresAt={sessionExpiresAt}
          placement="sidebar-bottom"
        />
      </div>
    </aside>
  );
};
