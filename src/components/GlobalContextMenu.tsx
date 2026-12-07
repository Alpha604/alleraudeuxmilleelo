/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowUp,
  BarChart2,
  Bell,
  Calendar,
  Check,
  Code2,
  Copy,
  Link2,
  Lock,
  MessageSquare,
  MousePointerClick,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { NavTab } from './Navbar';

interface ContextMenuState {
  x: number;
  y: number;
  selectedText: string;
  copyValue: string | null;
  copyLabel: string | null;
  targetButton: HTMLButtonElement | null;
  targetButtonLabel: string | null;
}

interface GlobalContextMenuProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onSync: () => void;
  isSyncing: boolean;
  onOpenNotificationCenter: () => void;
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
  isAdmin: boolean;
  isIframe: boolean;
  isSpectator: boolean;
  isReadOnlyViewer: boolean;
  hasAdminAccess: boolean;
  onOpenSecurityModal: (title?: string, onGranted?: () => void) => void;
  onLockAdmin: () => void;
  onNotify: (message: string, type?: 'success' | 'warning' | 'info', title?: string) => void;
}

const PAGE_LABELS: Record<NavTab, string> = {
  dashboard: 'Tableau de bord',
  charts: 'Graphique Elo',
  calendar: 'Calendrier',
  history: 'Journal Syncs',
  messages: 'Messagerie',
  profile: 'Mon Profil',
  iframe: 'Intégration Iframe',
  settings: 'Paramètres',
  admin: 'Panel Admin',
};

function cleanElementLabel(el: HTMLElement | null): string | null {
  if (!el) return null;
  const ctxLabel = el.getAttribute('data-ctx-label') || el.getAttribute('aria-label') || el.getAttribute('title');
  if (ctxLabel && ctxLabel.trim().length > 0) {
    return ctxLabel.trim().replace(/\s+/g, ' ').slice(0, 42);
  }
  const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
  if (!text) return null;
  return text.length > 40 ? `${text.slice(0, 38)}…` : text;
}

export const GlobalContextMenu: React.FC<GlobalContextMenuProps> = ({
  currentTab,
  onSelectTab,
  onSync,
  isSyncing,
  onOpenNotificationCenter,
  unreadNotificationsCount,
  unreadMessagesCount,
  isAdmin,
  isIframe,
  isSpectator,
  isReadOnlyViewer,
  hasAdminAccess,
  onOpenSecurityModal,
  onLockAdmin,
  onNotify,
}) => {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [copiedJustNow, setCopiedJustNow] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      // Allow native menu with Shift key or if an inner component (e.g. Sidebar) handled it
      if (e.shiftKey || e.defaultPrevented) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Ignore clicks inside our own context menu or Sidebar popover
      if (target.closest('[data-global-context-menu="true"]') || target.closest('.apple-liquid-popover')) {
        return;
      }

      // Preserve native context menu inside editable inputs/textareas unless explicit action marker exists
      if (
        target.closest('input, textarea, select, [contenteditable="true"]') &&
        !target.closest('[data-ctx-action]')
      ) {
        return;
      }

      e.preventDefault();

      const selectedText = (window.getSelection()?.toString() || '').trim();
      const copyHost = target.closest('[data-copy-value]') as HTMLElement | null;
      const copyValue = copyHost?.getAttribute('data-copy-value') || null;
      const copyLabel = copyHost?.getAttribute('data-ctx-label') || null;

      const btnHost = target.closest('button') as HTMLButtonElement | null;
      const canTriggerBtn =
        btnHost &&
        !btnHost.disabled &&
        !btnHost.hasAttribute('data-ctx-no-trigger') &&
        !btnHost.closest('[data-global-context-menu="true"]');
      const targetButtonLabel = canTriggerBtn ? cleanElementLabel(btnHost) : null;

      setCopiedJustNow(false);
      setMenu({
        x: e.clientX,
        y: e.clientY,
        selectedText,
        copyValue,
        copyLabel,
        targetButton: canTriggerBtn ? btnHost : null,
        targetButtonLabel,
      });
    };

    document.addEventListener('contextmenu', handleContextMenu);
    return () => document.removeEventListener('contextmenu', handleContextMenu);
  }, []);

  // Clamp position accurately once menu mounts
  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth || 268;
    const height = el?.offsetHeight || 380;
    const padding = 10;
    const left = Math.max(padding, Math.min(window.innerWidth - width - padding, menu.x));
    const top = Math.max(padding, Math.min(window.innerHeight - height - padding, menu.y));
    setMenuPos({ left, top });
  }, [menu]);

  // Close on outside click, scroll, resize, or Escape
  useEffect(() => {
    if (!menu) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    const handleDismiss = () => setMenu(null);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('scroll', handleDismiss, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('scroll', handleDismiss, true);
    };
  }, [menu]);

  if (!menu) return null;

  const canSync = !isIframe && !isSpectator && !isReadOnlyViewer;
  const canAccessAdminTabs = !isIframe && !isSpectator && !isReadOnlyViewer && hasAdminAccess;

  const navigateWithGuard = (tab: NavTab) => {
    setMenu(null);
    if ((tab === 'settings' || tab === 'admin') && !isAdmin) {
      if (!canAccessAdminTabs) return;
      onOpenSecurityModal(
        tab === 'settings' ? 'Paramètres du projet' : 'Panel Administrateur',
        () => onSelectTab(tab)
      );
      return;
    }
    onSelectTab(tab);
  };

  const handleCopyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedJustNow(true);
      onNotify(`${label} copié dans le presse-papiers.`, 'success');
    } catch {
      onNotify('Copie impossible sur ce navigateur.', 'warning');
    }
    setMenu(null);
  };

  const navDestinations: {
    key: NavTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    protectedTab?: boolean;
    badge?: number;
  }[] = [
    {
      key: 'dashboard',
      label: 'Tableau de bord',
      icon: <Activity className="h-3.5 w-3.5" />,
      visible: true,
    },
    {
      key: 'charts',
      label: 'Graphique Elo',
      icon: <BarChart2 className="h-3.5 w-3.5" />,
      visible: true,
    },
    {
      key: 'calendar',
      label: 'Calendrier',
      icon: <Calendar className="h-3.5 w-3.5" />,
      visible: true,
    },
    {
      key: 'history',
      label: 'Journal Syncs',
      icon: <RefreshCw className="h-3.5 w-3.5" />,
      visible: !isSpectator,
    },
    {
      key: 'messages',
      label: 'Messagerie',
      icon: <MessageSquare className="h-3.5 w-3.5" />,
      visible: !isSpectator,
      badge: unreadMessagesCount,
    },
    {
      key: 'profile',
      label: 'Mon Profil',
      icon: <User className="h-3.5 w-3.5" />,
      visible: true,
    },
    {
      key: 'iframe',
      label: 'Intégration Iframe',
      icon: <Code2 className="h-3.5 w-3.5" />,
      visible: !isSpectator && !isReadOnlyViewer && hasAdminAccess,
    },
    {
      key: 'settings',
      label: 'Paramètres',
      icon: <Settings className="h-3.5 w-3.5" />,
      visible: canAccessAdminTabs,
      protectedTab: true,
    },
    {
      key: 'admin',
      label: 'Panel Admin',
      icon: <ShieldAlert className="h-3.5 w-3.5" />,
      visible: canAccessAdminTabs,
      protectedTab: true,
    },
  ];

  const textToCopy = menu.selectedText || menu.copyValue;
  const copyActionTitle = menu.selectedText
    ? 'Copier le texte sélectionné'
    : menu.copyLabel
    ? `Copier : ${menu.copyLabel}`
    : 'Copier la valeur';

  return (
    <div
      ref={menuRef}
      data-global-context-menu="true"
      role="menu"
      aria-label="Menu contextuel"
      style={{ left: menuPos.left, top: menuPos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="apple-liquid-popover fixed z-[180] w-[268px] max-h-[82vh] overflow-y-auto rounded-2xl p-1.5 text-left text-xs modal-panel-enter"
    >
      {/* Active Page Context Header */}
      <div className="px-2.5 py-1.5 mb-1 flex items-center justify-between gap-2 border-b border-white/[0.08]">
        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 truncate">
          {PAGE_LABELS[currentTab]}
        </span>
        <span className="text-[10px] font-mono text-neutral-500 shrink-0">Clic droit</span>
      </div>

      {/* Contextual Target & Selection Actions */}
      {(menu.targetButton || textToCopy) && (
        <div className="space-y-0.5 pb-1 mb-1 border-b border-white/[0.08]">
          {menu.targetButton && menu.targetButtonLabel && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const targetBtn = menu.targetButton;
                setMenu(null);
                targetBtn?.click();
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#facc15]/15 text-[#fde047] font-semibold transition-colors text-left cursor-pointer"
            >
              <MousePointerClick className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Action : {menu.targetButtonLabel}</span>
            </button>
          )}

          {textToCopy && (
            <button
              type="button"
              role="menuitem"
              onClick={() => handleCopyText(textToCopy, menu.copyLabel || 'Texte')}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
            >
              {copiedJustNow ? (
                <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              )}
              <span className="truncate">{copyActionTitle}</span>
            </button>
          )}
        </div>
      )}

      {/* Quick Global Actions */}
      <div className="space-y-0.5 pb-1 mb-1 border-b border-white/[0.08]">
        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
          Actions rapides
        </div>

        {canSync && (
          <button
            type="button"
            role="menuitem"
            disabled={isSyncing}
            onClick={() => {
              setMenu(null);
              onSync();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#facc15]/12 text-neutral-100 hover:text-[#fde047] font-medium transition-colors text-left cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#facc15] shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Synchronisation...' : 'Synchroniser Chess.com'}</span>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenu(null);
            onOpenNotificationCenter();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-200 font-medium transition-colors text-left cursor-pointer"
        >
          <span className="inline-flex items-center gap-2.5">
            <Bell className="h-3.5 w-3.5 text-[#facc15] shrink-0" />
            <span>Notifications</span>
          </span>
          {unreadNotificationsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#facc15] text-black text-[9px] font-black tabular-nums">
              {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => handleCopyText(window.location.href, 'Lien de la page')}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-200 font-medium transition-colors text-left cursor-pointer"
        >
          <Link2 className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
          <span>Copier l&apos;URL du site</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenu(null);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-200 font-medium transition-colors text-left cursor-pointer"
        >
          <ArrowUp className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
          <span>Remonter en haut</span>
        </button>

        {canAccessAdminTabs && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              if (isAdmin) {
                onLockAdmin();
              } else {
                onOpenSecurityModal('Déverrouillage Admin 2FA');
              }
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-200 font-medium transition-colors text-left cursor-pointer"
          >
            {isAdmin ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>Verrouiller session 2FA</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <span>Déverrouiller Admin 2FA</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Pages Navigation */}
      <div className="space-y-0.5">
        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
          Navigation pages
        </div>

        {navDestinations
          .filter((item) => item.visible)
          .map((item) => {
            const isActive = currentTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                onClick={() => navigateWithGuard(item.key)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl font-medium transition-colors text-left cursor-pointer ${
                  isActive
                    ? 'bg-[#facc15]/15 text-[#fde047] font-bold'
                    : 'hover:bg-white/[0.08] text-neutral-200'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <span className={isActive ? 'text-[#fde047]' : 'text-neutral-400'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>

                <span className="flex items-center gap-1 shrink-0">
                  {item.protectedTab && !isAdmin && (
                    <Lock className="h-3 w-3 text-[#facc15]" />
                  )}
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#facc15] text-black text-[9px] font-black tabular-nums">
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
      </div>
    </div>
  );
};
