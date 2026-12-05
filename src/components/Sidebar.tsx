/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  Calendar,
  CheckCircle2,
  Code2,
  Database,
  Flame,
  GripHorizontal,
  GripVertical,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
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

export interface SidebarDockConfig {
  mode: 'left' | 'right' | 'floating';
  x: number;
  y: number;
}

const SIDEBAR_ORDER_STORAGE_KEY = 'roadto2000_sidebar_order_v1';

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
  dockConfig?: SidebarDockConfig;
  onChangeDockConfig?: (next: SidebarDockConfig) => void;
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
  dockConfig = { mode: 'left', x: 10, y: 10 },
  onChangeDockConfig,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const navListRef = useRef<HTMLDivElement>(null);

  // ========================================================
  // 1. PERSISTED DRAG & DROP ORDER FOR MENU ITEMS
  // ========================================================
  const [customOrder, setCustomOrder] = useState<NavTab[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(SIDEBAR_ORDER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as NavTab[];
      }
    } catch {}
    return [];
  });

  const handleTabClick = useCallback(
    (tab: NavTab) => {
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
    },
    [hasAdminAccess, isAdmin, isIframe, isReadOnlyViewer, isSpectator, onOpenSecurityModal, onSelectTab]
  );

  const canAccessAdminTabs = !isIframe && !isSpectator && !isReadOnlyViewer && hasAdminAccess;

  const baseNavItems: { key: NavTab; label: string; icon: React.ReactNode; protected?: boolean }[] = useMemo(
    () => [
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
    ],
    [canAccessAdminTabs, isReadOnlyViewer, isSpectator]
  );

  const navItems = useMemo(() => {
    if (customOrder.length === 0) return baseNavItems;
    const rank = new Map<NavTab, number>();
    customOrder.forEach((k, idx) => rank.set(k, idx));
    return [...baseNavItems].sort((a, b) => {
      const ra = rank.has(a.key) ? (rank.get(a.key) as number) : 999;
      const rb = rank.has(b.key) ? (rank.get(b.key) as number) : 999;
      return ra - rb;
    });
  }, [baseNavItems, customOrder]);

  // Pointer-based Drag & Drop state for reordering nav items
  const [itemDragState, setItemDragState] = useState<{
    key: NavTab;
    startIndex: number;
    targetIndex: number;
    offsetY: number;
  } | null>(null);

  const itemDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    key: NavTab;
    startIndex: number;
    targetIndex: number;
    startY: number;
    moved: boolean;
    rowCenters: number[];
  } | null>(null);

  const handleNavItemPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    key: NavTab,
    index: number
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const listEl = navListRef.current;
    const rowCenters: number[] = [];
    if (listEl) {
      const buttons = listEl.querySelectorAll<HTMLElement>('[data-nav-drag-item="true"]');
      buttons.forEach((btn) => {
        const rect = btn.getBoundingClientRect();
        rowCenters.push(rect.top + rect.height / 2);
      });
    }

    itemDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      key,
      startIndex: index,
      targetIndex: index,
      startY: e.clientY,
      moved: false,
      rowCenters,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleNavItemPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = itemDragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;

    const deltaY = e.clientY - st.startY;
    if (!st.moved) {
      if (Math.abs(deltaY) <= 7) return;
      st.moved = true;
    }

    let nextTarget = st.startIndex;
    if (st.rowCenters.length > 0) {
      let bestDist = Infinity;
      st.rowCenters.forEach((center, idx) => {
        const d = Math.abs(e.clientY - center);
        if (d < bestDist) {
          bestDist = d;
          nextTarget = idx;
        }
      });
    }
    st.targetIndex = nextTarget;

    setItemDragState({
      key: st.key,
      startIndex: st.startIndex,
      targetIndex: nextTarget,
      offsetY: deltaY,
    });
  };

  const finishNavItemPointer = (e: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const st = itemDragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    const wasMoved = st.moved;
    const { key, startIndex, targetIndex } = st;
    itemDragRef.current = null;
    setItemDragState(null);

    if (cancelled) return;

    if (!wasMoved) {
      handleTabClick(key);
      return;
    }

    if (targetIndex !== startIndex && targetIndex >= 0 && targetIndex < navItems.length) {
      const reorderedKeys = navItems.map((i) => i.key);
      const [removed] = reorderedKeys.splice(startIndex, 1);
      reorderedKeys.splice(targetIndex, 0, removed);
      setCustomOrder(reorderedKeys);
      try {
        localStorage.setItem(SIDEBAR_ORDER_STORAGE_KEY, JSON.stringify(reorderedKeys));
      } catch {}
    }
  };

  // ========================================================
  // 2. DRAG & DROP FOR REPOSITIONING THE ENTIRE MENU PANEL
  // ========================================================
  const [panelDrag, setPanelDrag] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    snapZone: 'left' | 'right' | null;
  } | null>(null);

  const panelDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    width: number;
    height: number;
    lastDrag: {
      left: number;
      top: number;
      width: number;
      height: number;
      snapZone: 'left' | 'right' | null;
    } | null;
  } | null>(null);

  // Keep floating coordinates clamped inside viewport on window resize
  useEffect(() => {
    if (dockConfig.mode !== 'floating' || !onChangeDockConfig) return;
    const handleResize = () => {
      const el = asideRef.current;
      const w = el?.offsetWidth || (isExpanded ? 238 : 66);
      const h = el?.offsetHeight || Math.min(640, window.innerHeight - 24);
      const maxX = Math.max(10, window.innerWidth - w - 10);
      const maxY = Math.max(10, window.innerHeight - h - 10);
      const clampedX = Math.max(10, Math.min(maxX, dockConfig.x));
      const clampedY = Math.max(10, Math.min(maxY, dockConfig.y));
      if (clampedX !== dockConfig.x || clampedY !== dockConfig.y) {
        onChangeDockConfig({ mode: 'floating', x: clampedX, y: clampedY });
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [dockConfig, isExpanded, onChangeDockConfig]);

  const handlePanelDragStart = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = asideRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    panelDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height,
      lastDrag: null,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    setDropdownOpen(false);
  };

  const handlePanelDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = panelDragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.lastDrag && Math.hypot(dx, dy) < 5) return;

    const maxX = Math.max(10, window.innerWidth - st.width - 10);
    const maxY = Math.max(10, window.innerHeight - st.height - 10);
    const nextLeft = Math.max(10, Math.min(maxX, st.originLeft + dx));
    const nextTop = Math.max(10, Math.min(maxY, st.originTop + dy));

    let snapZone: 'left' | 'right' | null = null;
    if (nextLeft <= 72) {
      snapZone = 'left';
    } else if (nextLeft + st.width >= window.innerWidth - 72) {
      snapZone = 'right';
    }

    const nextDrag = {
      left: nextLeft,
      top: nextTop,
      width: st.width,
      height: st.height,
      snapZone,
    };
    st.lastDrag = nextDrag;
    setPanelDrag(nextDrag);
  };

  const handlePanelDragEnd = (e: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const st = panelDragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    const activeDrag = st.lastDrag;
    panelDragRef.current = null;
    setPanelDrag(null);

    if (cancelled || !activeDrag || !onChangeDockConfig) return;

    if (activeDrag.snapZone === 'left') {
      onChangeDockConfig({ mode: 'left', x: 10, y: 10 });
    } else if (activeDrag.snapZone === 'right') {
      onChangeDockConfig({ mode: 'right', x: 10, y: 10 });
    } else {
      onChangeDockConfig({
        mode: 'floating',
        x: Math.round(activeDrag.left),
        y: Math.round(activeDrag.top),
      });
    }
  };

  const formattedSyncTime = lastSyncTime
    ? new Date(lastSyncTime).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const isRightSide =
    dockConfig.mode === 'right' ||
    (dockConfig.mode === 'floating' &&
      typeof window !== 'undefined' &&
      dockConfig.x + (isExpanded ? 119 : 33) > window.innerWidth / 2);

  // Position style & classes for the PC menu
  const asidePositionStyle: React.CSSProperties | undefined = panelDrag
    ? {
        left: `${panelDrag.left}px`,
        top: `${panelDrag.top}px`,
        height: `${panelDrag.height}px`,
      }
    : dockConfig.mode === 'floating'
    ? {
        left: `${dockConfig.x}px`,
        top: `${dockConfig.y}px`,
      }
    : undefined;

  const asidePositionClass = panelDrag
    ? 'transition-none ring-1 ring-[#facc15]/35 shadow-2xl'
    : dockConfig.mode === 'right'
    ? 'top-2.5 right-2.5 bottom-2.5 transition-[width] duration-200 ease-out'
    : dockConfig.mode === 'floating'
    ? 'max-h-[calc(100vh-24px)] transition-[width] duration-200 ease-out'
    : 'top-2.5 left-2.5 bottom-2.5 transition-[width] duration-200 ease-out';

  return (
    <>
      {/* Visual Edge Snap Guides while dragging the menu panel */}
      {panelDrag && (
        <div className="hidden lg:block fixed inset-0 z-30 pointer-events-none">
          <div
            className={`fixed top-2.5 left-2.5 bottom-2.5 rounded-[26px] border-2 border-dashed flex items-center justify-center transition-all duration-150 ${
              isExpanded ? 'w-[238px]' : 'w-[66px]'
            } ${
              panelDrag.snapZone === 'left'
                ? 'border-[#facc15]/65 bg-[#facc15]/[0.07] opacity-100'
                : 'border-white/15 bg-white/[0.02] opacity-60'
            }`}
          >
            {isExpanded && (
              <span className="text-[11px] font-semibold text-[#fde047] px-2.5 py-1 rounded-xl bg-black/50">
                Ancrer à gauche
              </span>
            )}
          </div>

          <div
            className={`fixed top-2.5 right-2.5 bottom-2.5 rounded-[26px] border-2 border-dashed flex items-center justify-center transition-all duration-150 ${
              isExpanded ? 'w-[238px]' : 'w-[66px]'
            } ${
              panelDrag.snapZone === 'right'
                ? 'border-[#facc15]/65 bg-[#facc15]/[0.07] opacity-100'
                : 'border-white/15 bg-white/[0.02] opacity-60'
            }`}
          >
            {isExpanded && (
              <span className="text-[11px] font-semibold text-[#fde047] px-2.5 py-1 rounded-xl bg-black/50">
                Ancrer à droite
              </span>
            )}
          </div>
        </div>
      )}

      <aside
        ref={asideRef}
        aria-label="Navigation latérale"
        style={asidePositionStyle}
        className={`hidden lg:flex fixed z-40 flex-col rounded-[26px] apple-liquid-sidebar ${asidePositionClass} ${
          isExpanded ? 'w-[238px]' : 'w-[66px]'
        } ${panelDrag ? 'select-none' : ''}`}
      >
        {/* Top Header: Drag Handle + Open/Close Toggle Button */}
        <div
          onPointerDown={handlePanelDragStart}
          onPointerMove={handlePanelDragMove}
          onPointerUp={(e) => handlePanelDragEnd(e, false)}
          onPointerCancel={(e) => handlePanelDragEnd(e, true)}
          onDoubleClick={() => {
            if (dockConfig.mode === 'floating' && onChangeDockConfig) {
              onChangeDockConfig({ mode: 'left', x: 10, y: 10 });
            }
          }}
          title="Glisser-déposer pour déplacer le menu (gauche, droite ou flottant)"
          className={`flex items-center justify-between px-3 py-2 border-b border-white/[0.08] shrink-0 select-none touch-none ${
            panelDrag ? 'cursor-grabbing' : 'cursor-grab'
          } ${isExpanded ? 'h-14' : 'flex-col gap-1.5 py-2.5'}`}
        >
          {isExpanded ? (
            <>
              <div className="flex items-center gap-1.5 pl-1 min-w-0">
                <GripHorizontal className="h-4 w-4 text-neutral-400 shrink-0" />
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-300/90 truncate">
                  Menu
                </span>
              </div>
              <div
                className="flex items-center gap-1 shrink-0"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {dockConfig.mode === 'floating' && onChangeDockConfig && (
                  <button
                    type="button"
                    onClick={() => onChangeDockConfig({ mode: 'left', x: 10, y: 10 })}
                    className="apple-liquid-btn flex h-8 w-8 items-center justify-center rounded-xl text-neutral-300 hover:text-[#fde047]"
                    title="Réancrer le menu à gauche"
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleExpanded}
                  className="apple-liquid-btn flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-neutral-200 hover:text-[#fde047] whitespace-nowrap shrink-0"
                  title="Fermer le menu"
                >
                  <PanelLeftClose className="h-3.5 w-3.5 text-[#facc15]" />
                  <span className="text-[11px] font-semibold">Fermer</span>
                </button>
              </div>
            </>
          ) : (
            <div className="w-full flex flex-col items-center gap-1.5">
              <GripHorizontal className="h-3.5 w-3.5 text-neutral-400/80" />
              <div
                className="flex flex-col items-center gap-1"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={onToggleExpanded}
                  className="apple-liquid-btn flex h-9 w-9 items-center justify-center rounded-xl text-[#fde047] hover:text-white"
                  title="Ouvrir le menu"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
                {dockConfig.mode === 'floating' && onChangeDockConfig && (
                  <button
                    type="button"
                    onClick={() => onChangeDockConfig({ mode: 'left', x: 10, y: 10 })}
                    className="apple-liquid-btn flex h-7 w-9 items-center justify-center rounded-lg text-neutral-300 hover:text-[#fde047]"
                    title="Réancrer le menu à gauche"
                  >
                    <Pin className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links (Drag & Drop Reorderable) */}
        <div
          ref={navListRef}
          className="flex-1 overflow-y-auto px-2 py-3 space-y-1.5 scrollbar-none"
        >
          {navItems.map((item, index) => {
            const isActive = currentTab === item.key;
            const isBeingDragged = itemDragState?.key === item.key;
            const isDropTarget =
              itemDragState !== null &&
              itemDragState.key !== item.key &&
              itemDragState.targetIndex === index;
            const dropAbove =
              isDropTarget && itemDragState.targetIndex < itemDragState.startIndex;
            const dropBelow =
              isDropTarget && itemDragState.targetIndex > itemDragState.startIndex;

            return (
              <div key={item.key} className="relative">
                {dropAbove && (
                  <div className="absolute -top-1 inset-x-2 h-[2px] rounded-full bg-[#facc15]/80 pointer-events-none z-20" />
                )}
                <button
                  type="button"
                  data-nav-drag-item="true"
                  onPointerDown={(e) => handleNavItemPointerDown(e, item.key, index)}
                  onPointerMove={handleNavItemPointerMove}
                  onPointerUp={(e) => finishNavItemPointer(e, false)}
                  onPointerCancel={(e) => finishNavItemPointer(e, true)}
                  onClick={(e) => {
                    // Keyboard activation (Enter/Space) when detail === 0
                    if (e.detail === 0) {
                      handleTabClick(item.key);
                    }
                  }}
                  title={
                    !isExpanded
                      ? `${item.label} (Glisser pour réorganiser)`
                      : 'Cliquer pour ouvrir · Glisser pour réorganiser'
                  }
                  style={
                    isBeingDragged
                      ? {
                          transform: `translate3d(0, ${itemDragState.offsetY}px, 0) scale(1.02)`,
                          transition: 'none',
                        }
                      : undefined
                  }
                  className={`w-full flex items-center rounded-2xl text-xs font-semibold relative group select-none touch-none ${
                    isBeingDragged
                      ? 'z-30 cursor-grabbing bg-white/[0.12] border border-[#facc15]/45 shadow-xl text-white'
                      : isActive
                      ? 'apple-liquid-nav-active cursor-pointer'
                      : 'apple-liquid-nav-idle text-neutral-300 hover:text-white cursor-pointer'
                  } ${isExpanded ? 'gap-3 px-3 py-2.5' : 'justify-center p-2.5'}`}
                >
                  <span
                    className={`shrink-0 transition-colors ${
                      isActive
                        ? 'text-[#fde047]'
                        : 'text-neutral-400 group-hover:text-white'
                    }`}
                  >
                    {item.icon}
                  </span>

                  {isExpanded && (
                    <span
                      className={`truncate flex-1 text-left ${
                        isActive ? 'font-bold text-white' : ''
                      }`}
                    >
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

                  {isExpanded && (
                    <GripVertical className="h-3.5 w-3.5 text-neutral-500 opacity-0 group-hover:opacity-75 transition-opacity shrink-0" />
                  )}

                  {/* Floating Glass Tooltip in collapsed mode */}
                  {!isExpanded && !isBeingDragged && (
                    <div
                      className={`apple-liquid-popover absolute top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl text-xs font-semibold text-white whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 ${
                        isRightSide ? 'right-full mr-3.5' : 'left-full ml-3.5'
                      }`}
                    >
                      {item.label}
                      {item.protected && !isAdmin && ' (2FA)'}
                    </div>
                  )}
                </button>
                {dropBelow && (
                  <div className="absolute -bottom-1 inset-x-2 h-[2px] rounded-full bg-[#facc15]/80 pointer-events-none z-20" />
                )}
              </div>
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
              <span className="h-2 w-2 rounded-full bg-sky-400 shrink-0" />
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
              <span className="h-2 w-2 rounded-full bg-sky-400 shrink-0" />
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
                className={`h-4 w-4 shrink-0 text-[#fde047] ${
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
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border text-[10px] font-mono shrink-0 ${
                        !isNetworkOnline || (!isJsonDisabled && jsonBinStatus === 'error')
                          ? 'bg-[#ef4444]/20 border-[#ef4444]/30 text-red-200'
                          : isJsonDisabled
                          ? 'bg-sky-500/20 border-sky-400/30 text-sky-200'
                          : jsonBinStatus === 'synced'
                          ? 'bg-[#10b981]/20 border-[#10b981]/30 text-emerald-200'
                          : 'bg-[#facc15]/20 border-[#facc15]/30 text-yellow-200'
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
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border text-[10px] font-mono shrink-0 ${
                      firebaseStatus === 'error' || firebaseStatus === 'offline'
                        ? 'bg-[#ef4444]/20 border-[#ef4444]/30 text-red-200'
                        : firebaseStatus === 'synced' && firebaseIssuesCount === 0
                        ? 'bg-[#10b981]/20 border-[#10b981]/30 text-emerald-200'
                        : 'bg-amber-500/20 border-amber-400/30 text-amber-200'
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
                      <span className="text-[10px] text-emerald-200 underline decoration-emerald-300/50">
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
        <div className="relative border-t border-white/[0.08] p-1.5">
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
                className="h-8 w-8 rounded-full border border-[#facc15]/70 object-cover shrink-0 group-hover:scale-105 transition-transform"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[#facc15]/70 bg-white/[0.06] text-xs font-black text-[#fde047] shrink-0 group-hover:scale-105 transition-transform">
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
            placement={isRightSide ? 'sidebar-bottom-right' : 'sidebar-bottom'}
          />
        </div>
      </aside>
    </>
  );
};
