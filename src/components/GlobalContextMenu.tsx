/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bell,
  Calendar,
  Check,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  Grid,
  Link2,
  Lock,
  MousePointerClick,
  Palette,
  PlusCircle,
  Puzzle,
  RefreshCw,
  Reply,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  Target,
  Trash2,
} from 'lucide-react';
import { NavTab } from './Navbar';
import { dispatchContextAction } from '../utils/contextActions';

interface ContextMenuState {
  x: number;
  y: number;
  selectedText: string;
  copyValue: string | null;
  copyLabel: string | null;
  targetButton: HTMLButtonElement | null;
  targetButtonLabel: string | null;
  zone: string | null;
  messageId: string | null;
  messageIsMine: boolean;
  dayKey: string | null;
  scrolledDown: boolean;
}

interface GlobalContextMenuProps {
  currentTab: NavTab;
  onSync: () => void;
  isSyncing: boolean;
  onOpenNotificationCenter: () => void;
  unreadNotificationsCount: number;
  isAdmin: boolean;
  isIframe: boolean;
  isSpectator: boolean;
  isReadOnlyViewer: boolean;
  hasAdminAccess: boolean;
  onOpenSecurityModal: (title?: string, onGranted?: () => void) => void;
  onLockAdmin: () => void;
  onNotify: (message: string, type?: 'success' | 'warning' | 'info', title?: string) => void;
  enabled?: boolean;
}

const PAGE_LABELS: Record<NavTab, string> = {
  dashboard: 'Tableau de bord',
  charts: 'Graphique Elo',
  calendar: 'Calendrier',
  history: 'Journal Syncs',
  messages: 'Messagerie WhatsApp',
  profile: 'Mon Profil',
  iframe: 'Intégration Iframe',
  settings: 'Paramètres',
  admin: 'Panel Admin',
};

const ZONE_BADGES: Record<string, string> = {
  'whatsapp-message': 'Message',
  'whatsapp-thread': 'Discussion',
  'chart-canvas': 'Graphique',
  'chart-table': 'Tableau',
  'hero-elo': 'Compteur Elo',
  'calendar-day': 'Jour',
  'calendar-grid': 'Grille',
  'sync-log': 'Journal',
};

const QUICK_CTX_EMOJIS = ['👍', '❤️', '😂', '😮', '🔥'];

function cleanElementLabel(el: HTMLElement | null): string | null {
  if (!el) return null;
  const ctxLabel =
    el.getAttribute('data-ctx-label') || el.getAttribute('aria-label') || el.getAttribute('title');
  if (ctxLabel && ctxLabel.trim().length > 0) {
    return ctxLabel.trim().replace(/\s+/g, ' ').slice(0, 42);
  }
  const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
  if (!text) return null;
  return text.length > 40 ? `${text.slice(0, 38)}…` : text;
}

export const GlobalContextMenu: React.FC<GlobalContextMenuProps> = ({
  currentTab,
  onSync,
  isSyncing,
  onOpenNotificationCenter,
  unreadNotificationsCount,
  isAdmin,
  isIframe,
  isSpectator,
  isReadOnlyViewer,
  hasAdminAccess,
  onOpenSecurityModal,
  onLockAdmin,
  onNotify,
  enabled = true,
}) => {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [copiedJustNow, setCopiedJustNow] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) {
      setMenu(null);
      return;
    }
    const handleContextMenu = (e: MouseEvent) => {
      // Allow native browser menu with Shift key or if an inner component (e.g. Sidebar) handled it
      if (e.shiftKey || e.defaultPrevented) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Ignore clicks inside our own context menu or Sidebar popover
      if (target.closest('[data-global-context-menu="true"]') || target.closest('.apple-liquid-popover')) {
        return;
      }

      // Preserve native context menu inside editable inputs/textareas unless explicit marker exists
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

      const zoneHost = target.closest('[data-ctx-zone]') as HTMLElement | null;
      const zone = zoneHost?.getAttribute('data-ctx-zone') || null;

      const msgHost = target.closest('[data-ctx-message-id]') as HTMLElement | null;
      const messageId = msgHost?.getAttribute('data-ctx-message-id') || null;
      const messageIsMine = msgHost?.getAttribute('data-ctx-message-mine') === 'true';

      const dayHost = target.closest('[data-ctx-day-key]') as HTMLElement | null;
      const dayKey = dayHost?.getAttribute('data-ctx-day-key') || null;

      const btnHost = target.closest('button') as HTMLButtonElement | null;
      const canTriggerBtn =
        btnHost &&
        !btnHost.disabled &&
        !btnHost.hasAttribute('data-ctx-no-trigger') &&
        !btnHost.closest('[data-global-context-menu="true"]') &&
        zone !== 'calendar-day';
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
        zone,
        messageId,
        messageIsMine,
        dayKey,
        scrolledDown: window.scrollY > 180,
      });
    };

    document.addEventListener('contextmenu', handleContextMenu);
    return () => document.removeEventListener('contextmenu', handleContextMenu);
  }, [enabled]);

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth || 264;
    const height = el?.offsetHeight || 340;
    const padding = 10;
    const left = Math.max(padding, Math.min(window.innerWidth - width - padding, menu.x));
    const top = Math.max(padding, Math.min(window.innerHeight - height - padding, menu.y));
    setMenuPos({ left, top });
  }, [menu]);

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

  if (!enabled || !menu) return null;

  const canSync = !isIframe && !isSpectator && !isReadOnlyViewer;
  const canAccessAdminTabs = !isIframe && !isSpectator && !isReadOnlyViewer && hasAdminAccess;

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

  const isWhatsAppMsg = menu.zone === 'whatsapp-message' && Boolean(menu.messageId);
  const textToCopy = menu.selectedText || (!isWhatsAppMsg ? menu.copyValue : null);
  const copyActionTitle = menu.selectedText
    ? 'Copier le texte sélectionné'
    : menu.copyLabel
    ? `Copier : ${menu.copyLabel}`
    : 'Copier la valeur';

  const zoneBadge = menu.dayKey
    ? menu.dayKey
    : menu.zone && ZONE_BADGES[menu.zone]
    ? ZONE_BADGES[menu.zone]
    : null;

  return (
    <div
      ref={menuRef}
      data-global-context-menu="true"
      role="menu"
      aria-label="Menu contextuel"
      style={{ left: menuPos.left, top: menuPos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="apple-liquid-popover fixed z-[180] w-[264px] max-h-[82vh] overflow-y-auto rounded-2xl p-1.5 text-left text-xs modal-panel-enter"
    >
      {/* Active Context Header */}
      <div className="px-2.5 py-1.5 mb-1 flex items-center justify-between gap-2 border-b border-white/[0.08]">
        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-300 truncate">
          {PAGE_LABELS[currentTab]}
        </span>
        <span className="text-[10px] font-mono text-neutral-400 shrink-0">
          {zoneBadge || 'Actions'}
        </span>
      </div>

      {/* 1. WHATSAPP MESSAGE CONTEXTUAL MENU */}
      {isWhatsAppMsg && menu.messageId && (
        <div className="space-y-1 pb-1.5 mb-1 border-b border-white/[0.08]">
          <div className="px-1.5 py-1 flex items-center justify-between gap-1 rounded-xl bg-white/[0.04]">
            {QUICK_CTX_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = menu.messageId!;
                  setMenu(null);
                  dispatchContextAction({ type: 'whatsapp:react', messageId: id, emoji });
                }}
                className="h-7 w-7 rounded-lg hover:bg-white/15 flex items-center justify-center text-sm transition-transform hover:scale-115 cursor-pointer"
                title={`Réagir ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const id = menu.messageId!;
              setMenu(null);
              dispatchContextAction({ type: 'whatsapp:reply', messageId: id });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#00a884]/15 text-[#00a884] font-semibold transition-colors text-left cursor-pointer"
          >
            <Reply className="h-3.5 w-3.5 shrink-0" />
            <span>Répondre à ce message</span>
          </button>

          {menu.copyValue && (
            <button
              type="button"
              role="menuitem"
              onClick={() => handleCopyText(menu.copyValue!, 'Message')}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>Copier le message</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const id = menu.messageId!;
                setMenu(null);
                dispatchContextAction({ type: 'whatsapp:delete', messageId: id });
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-rose-500/15 text-rose-400 font-semibold transition-colors text-left cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Supprimer ce message</span>
            </button>
          )}
        </div>
      )}

      {/* 2. TARGETED BUTTON OR TEXT SELECTION */}
      {((menu.targetButton && menu.targetButtonLabel) || textToCopy) && (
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
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.1] text-white font-semibold transition-colors text-left cursor-pointer"
            >
              <MousePointerClick className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--app-accent)' }} />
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
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--app-accent)' }} />
              )}
              <span className="truncate">{copyActionTitle}</span>
            </button>
          )}
        </div>
      )}

      {/* 3. PAGE & ZONE-SPECIFIC CONTEXT ACTIONS */}
      {currentTab === 'messages' && (
        <div className="space-y-0.5 pb-1 mb-1 border-b border-white/[0.08]">
          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            Messagerie
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'whatsapp:toggle-search' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <Search className="h-3.5 w-3.5 text-[#00a884] shrink-0" />
            <span>Rechercher dans la discussion</span>
          </button>
        </div>
      )}

      {currentTab === 'charts' && (
        <div className="space-y-0.5 pb-1 mb-1 border-b border-white/[0.08]">
          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            Actions Graphique
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'charts:toggle-puzzles' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <Puzzle className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
            <span>Afficher / masquer Problèmes</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'charts:toggle-target' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <Target className="h-3.5 w-3.5 text-slate-200 shrink-0" />
            <span>Afficher / masquer Cible</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'charts:toggle-grid' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <Grid className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
            <span>Basculer la grille</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'charts:reset-zoom' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--app-accent)' }} />
            <span>Réinitialiser le zoom</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'charts:export-csv' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>Exporter l&apos;historique CSV</span>
          </button>
        </div>
      )}

      {currentTab === 'calendar' && (
        <div className="space-y-0.5 pb-1 mb-1 border-b border-white/[0.08]">
          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            Calendrier
          </div>
          {menu.dayKey && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const dk = menu.dayKey!;
                setMenu(null);
                dispatchContextAction({ type: 'calendar:select-day', dayKey: dk });
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-semibold transition-colors text-left cursor-pointer"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--app-accent)' }} />
              <span>Inspecter le {menu.dayKey}</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'calendar:go-today' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>Revenir à aujourd&apos;hui</span>
          </button>
        </div>
      )}

      {currentTab === 'history' && (
        <div className="space-y-0.5 pb-1 mb-1 border-b border-white/[0.08]">
          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            Journal Syncs
          </div>
          {!isIframe && !isReadOnlyViewer && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                dispatchContextAction({ type: 'synclog:open-manual' });
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-semibold transition-colors text-left cursor-pointer"
            >
              <PlusCircle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--app-accent)' }} />
              <span>Saisie manuelle du jour</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'synclog:export-csv' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>Exporter en CSV</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'synclog:export-json' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <FileJson className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>Exporter en JSON</span>
          </button>
        </div>
      )}

      {currentTab === 'settings' && isAdmin && !isIframe && (
        <div className="space-y-0.5 pb-1 mb-1 border-b border-white/[0.08]">
          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            Paramètres
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'settings:save' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-semibold transition-colors text-left cursor-pointer"
          >
            <Save className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>Enregistrer la configuration</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'settings:switch-section', section: 'preferences' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--app-accent)' }} />
            <span>Couleurs &amp; Préférences</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              dispatchContextAction({ type: 'settings:switch-section', section: 'project' });
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5 text-neutral-300 shrink-0" />
            <span>Objectifs &amp; Paliers</span>
          </button>
        </div>
      )}

      {/* 4. CONTEXTUAL PAGE UTILITIES (NO NAVIGATION LIST) */}
      <div className="space-y-0.5">
        {canSync &&
          (currentTab === 'dashboard' ||
            currentTab === 'charts' ||
            currentTab === 'calendar' ||
            currentTab === 'history' ||
            currentTab === 'profile') && (
            <button
              type="button"
              role="menuitem"
              disabled={isSyncing}
              onClick={() => {
                setMenu(null);
                onSync();
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-100 font-medium transition-colors text-left cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
                style={{ color: 'var(--app-accent)' }}
              />
              <span>{isSyncing ? 'Synchronisation...' : 'Synchroniser Chess.com'}</span>
            </button>
          )}

        {currentTab !== 'messages' && (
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
              <Bell className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--app-accent)' }} />
              <span>Notifications</span>
            </span>
            {unreadNotificationsCount > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-full text-black text-[9px] font-black tabular-nums"
                style={{ backgroundColor: 'var(--app-accent)' }}
              >
                {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          onClick={() => handleCopyText(window.location.href, 'Lien de la page')}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-neutral-200 font-medium transition-colors text-left cursor-pointer"
        >
          <Link2 className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
          <span>Copier le lien de la page</span>
        </button>

        {menu.scrolledDown && (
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
        )}

        {canAccessAdminTabs && (currentTab === 'admin' || currentTab === 'settings') && (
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
    </div>
  );
};
