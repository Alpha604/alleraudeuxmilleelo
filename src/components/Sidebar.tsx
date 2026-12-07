/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  Calendar,
  Check,
  Code2,
  Database,
  Flame,
  GripHorizontal,
  GripVertical,
  Lock,
  MessageSquare,
  Move,
  PanelBottom,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { ChessComProfileResponse, ChessComStatsResponse } from '../types/chess';
import {
  formatJsonBinShortTime,
  formatJsonBinTimestamp,
  JSONBIN_TEMPORARILY_DISABLED,
  JsonBinSyncState,
} from '../utils/cloudSync';
import { FirebaseIndicatorStatus } from '../utils/syncDiagnostics';
import { resolveEffectiveAccountAvatar, resolveEffectiveAccountName, UserAvatar } from '../utils/avatarPresets';
import { NavTab } from './Navbar';
import { UserDropdown } from './UserDropdown';

export interface SidebarDockConfig {
  mode: 'left' | 'right' | 'bottom' | 'floating';
  x: number;
  y: number;
}

const SIDEBAR_ORDER_STORAGE_KEY = 'roadto2000_sidebar_order_v1';

interface SidebarGoogleUserInfo {
  displayName?: string | null;
  email?: string | null;
  photoUrl?: string | null;
  customPhotoUrl?: string | null;
  customName?: string;
  customTag?: string;
  canEditProfile?: boolean;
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
  unreadMessagesCount?: number;
  enableContextMenu?: boolean;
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
  unreadMessagesCount = 0,
  enableContextMenu = true,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  const asideRef = useRef<HTMLElement>(null);
  const navTrackRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  const isBottomMode = dockConfig.mode === 'bottom';

  // ========================================================
  // 1. PERSISTED ORDER FOR MENU ITEMS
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
      if (isSpectator && (tab === 'history' || tab === 'iframe' || tab === 'settings' || tab === 'admin')) {
        return;
      }
      if (isReadOnlyViewer && (tab === 'iframe' || tab === 'settings' || tab === 'admin')) {
        return;
      }
      if (isIframe && (tab === 'settings' || tab === 'admin')) {
        return;
      }
      if (!isAdmin && (tab === 'settings' || tab === 'admin')) {
        if (!hasAdminAccess) return;
        onOpenSecurityModal(
          tab === 'settings' ? 'Paramètres du projet' : 'Panel Administrateur',
          () => onSelectTab(tab)
        );
        return;
      }
      onSelectTab(tab);
    },
    [hasAdminAccess, isAdmin, isIframe, isReadOnlyViewer, isSpectator, onOpenSecurityModal, onSelectTab]
  );

  const canAccessAdminTabs = !isIframe && !isSpectator && !isReadOnlyViewer && hasAdminAccess;

  const baseNavItems: {
    key: NavTab;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    protected?: boolean;
    badge?: number;
  }[] = useMemo(
    () => [
      { key: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: <Activity className="h-4 w-4" /> },
      { key: 'charts', label: 'Graphique', shortLabel: 'Courbe', icon: <BarChart2 className="h-4 w-4" /> },
      { key: 'calendar', label: 'Calendrier', shortLabel: 'Calendrier', icon: <Calendar className="h-4 w-4" /> },
      ...(!isSpectator
        ? [{ key: 'history' as NavTab, label: 'Journal Syncs', shortLabel: 'Journal', icon: <RefreshCw className="h-4 w-4" /> }]
        : []),
      ...(!isSpectator
        ? [
            {
              key: 'messages' as NavTab,
              label: 'Messagerie',
              shortLabel: 'Messages',
              icon: <MessageSquare className="h-4 w-4" />,
              badge: unreadMessagesCount,
            },
          ]
        : []),
      ...(!isSpectator && !isReadOnlyViewer && hasAdminAccess
        ? [{ key: 'iframe' as NavTab, label: 'Iframe', shortLabel: 'Iframe', icon: <Code2 className="h-4 w-4" /> }]
        : []),
      ...(canAccessAdminTabs
        ? [{ key: 'settings' as NavTab, label: 'Paramètres', shortLabel: 'Réglages', icon: <Settings className="h-4 w-4" />, protected: true }]
        : []),
      ...(canAccessAdminTabs
        ? [{ key: 'admin' as NavTab, label: 'Panel Admin', shortLabel: 'Admin', icon: <ShieldAlert className="h-4 w-4" />, protected: true }]
        : []),
    ],
    [canAccessAdminTabs, hasAdminAccess, isReadOnlyViewer, isSpectator, unreadMessagesCount]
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

  const activeNavIndex = useMemo(() => {
    const idx = navItems.findIndex((i) => i.key === currentTab);
    return idx;
  }, [navItems, currentTab]);

  // ========================================================
  // 2. RIGHT-CLICK CONTEXT MENU ("Personnaliser")
  // ========================================================
  useEffect(() => {
    if (!contextMenu) return;
    const closeOnOutside = (e: MouseEvent | TouchEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const closeOnKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', closeOnOutside);
    document.addEventListener('touchstart', closeOnOutside);
    document.addEventListener('keydown', closeOnKey);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      document.removeEventListener('touchstart', closeOnOutside);
      document.removeEventListener('keydown', closeOnKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!isCustomizing) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCustomizing(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isCustomizing]);

  useEffect(() => {
    if (!enableContextMenu) {
      setContextMenu(null);
    }
  }, [enableContextMenu]);

  const handleOpenContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (!enableContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 238;
    const menuHeight = customOrder.length > 0 ? 270 : 230;
    const clampedX = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, e.clientX));
    const clampedY = Math.max(8, Math.min(window.innerHeight - menuHeight - 8, e.clientY));
    setDropdownOpen(false);
    setContextMenu({ x: clampedX, y: clampedY });
  };

  // ========================================================
  // 3. NORMAL MODE: SLIDE OR CLICK TO NAVIGATE
  // ========================================================
  const [slidePosition, setSlidePosition] = useState<number | null>(null);
  const [isSlidingNav, setIsSlidingNav] = useState(false);

  const slideNavRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startSlot: number;
    moved: boolean;
    lastFrac: number;
    lastSlot: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startSlot: 0,
    moved: false,
    lastFrac: 0,
    lastSlot: 0,
  });

  const computeNavTrackSlot = useCallback(
    (clientX: number, clientY: number) => {
      const el = navTrackRef.current;
      if (!el || navItems.length === 0) return { frac: 0, slot: 0 };
      const rect = el.getBoundingClientRect();

      if (isBottomMode) {
        const slotWidth = rect.width / navItems.length;
        if (slotWidth <= 0) return { frac: 0, slot: 0 };
        const relX = clientX - rect.left;
        const rawFrac = relX / slotWidth - 0.5;
        const clampedFrac = Math.max(0, Math.min(navItems.length - 1, rawFrac));
        const slot = Math.max(0, Math.min(navItems.length - 1, Math.round(clampedFrac)));
        return { frac: clampedFrac, slot };
      }

      const slotHeight = rect.height / navItems.length;
      if (slotHeight <= 0) return { frac: 0, slot: 0 };
      const relY = clientY - rect.top;
      const rawFrac = relY / slotHeight - 0.5;
      const clampedFrac = Math.max(0, Math.min(navItems.length - 1, rawFrac));
      const slot = Math.max(0, Math.min(navItems.length - 1, Math.round(clampedFrac)));
      return { frac: clampedFrac, slot };
    },
    [isBottomMode, navItems.length]
  );

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isCustomizing) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const { frac, slot } = computeNavTrackSlot(e.clientX, e.clientY);
    slideNavRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startSlot: slot,
      moved: false,
      lastFrac: frac,
      lastSlot: slot,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    setSlidePosition(null);
    setIsSlidingNav(false);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isCustomizing) return;
    const st = slideNavRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;

    const delta = isBottomMode ? Math.abs(e.clientX - st.startX) : Math.abs(e.clientY - st.startY);
    if (!st.moved) {
      if (delta <= 6) return;
      st.moved = true;
      setIsSlidingNav(true);
    }

    const { frac, slot } = computeNavTrackSlot(e.clientX, e.clientY);
    st.lastFrac = frac;
    st.lastSlot = slot;
    setSlidePosition(frac);
  };

  const finishTrackPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (isCustomizing) return;
    const st = slideNavRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    const { slot } = computeNavTrackSlot(e.clientX, e.clientY);
    const chosenSlot = st.moved ? slot : st.startSlot;
    const chosenItem = navItems[chosenSlot];

    slideNavRef.current = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      startSlot: chosenSlot,
      moved: false,
      lastFrac: chosenSlot,
      lastSlot: chosenSlot,
    };
    setIsSlidingNav(false);
    setSlidePosition(null);

    if (!cancelled && chosenItem) {
      handleTabClick(chosenItem.key);
    }
  };

  // ========================================================
  // 4. CUSTOMIZE MODE ONLY: DRAG & DROP REORDERING OF ITEMS
  // ========================================================
  const [itemDragState, setItemDragState] = useState<{
    key: NavTab;
    startIndex: number;
    targetIndex: number;
    offset: number;
  } | null>(null);

  const itemDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    key: NavTab;
    startIndex: number;
    targetIndex: number;
    startCoord: number;
    moved: boolean;
    itemCenters: number[];
  } | null>(null);

  const handleNavItemReorderDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    key: NavTab,
    index: number
  ) => {
    if (!isCustomizing) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();

    const listEl = navTrackRef.current;
    const itemCenters: number[] = [];
    if (listEl) {
      const buttons = listEl.querySelectorAll<HTMLElement>('[data-nav-drag-item="true"]');
      buttons.forEach((btn) => {
        const rect = btn.getBoundingClientRect();
        itemCenters.push(isBottomMode ? rect.left + rect.width / 2 : rect.top + rect.height / 2);
      });
    }

    itemDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      key,
      startIndex: index,
      targetIndex: index,
      startCoord: isBottomMode ? e.clientX : e.clientY,
      moved: false,
      itemCenters,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleNavItemReorderMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isCustomizing) return;
    const st = itemDragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;

    const currentCoord = isBottomMode ? e.clientX : e.clientY;
    const delta = currentCoord - st.startCoord;
    if (!st.moved) {
      if (Math.abs(delta) <= 6) return;
      st.moved = true;
    }

    let nextTarget = st.startIndex;
    if (st.itemCenters.length > 0) {
      let bestDist = Infinity;
      st.itemCenters.forEach((center, idx) => {
        const d = Math.abs(currentCoord - center);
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
      offset: delta,
    });
  };

  const finishNavItemReorder = (e: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    if (!isCustomizing) return;
    const st = itemDragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    const { startIndex, targetIndex } = st;
    const wasMoved = st.moved;
    itemDragRef.current = null;
    setItemDragState(null);

    if (cancelled || !wasMoved) return;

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
  // 5. CUSTOMIZE MODE ONLY: DRAG & DROP REPOSITIONING OF MENU PANEL
  // ========================================================
  const [panelDrag, setPanelDrag] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    snapZone: 'left' | 'right' | 'bottom' | null;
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
      snapZone: 'left' | 'right' | 'bottom' | null;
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
    if (!isCustomizing) return;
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
    if (!isCustomizing) return;
    const st = panelDragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.lastDrag && Math.hypot(dx, dy) < 5) return;

    const maxX = Math.max(10, window.innerWidth - st.width - 10);
    const maxY = Math.max(10, window.innerHeight - st.height - 10);
    const nextLeft = Math.max(10, Math.min(maxX, st.originLeft + dx));
    const nextTop = Math.max(10, Math.min(maxY, st.originTop + dy));

    // Edge snap zones based on cursor coordinates so transitions between vertical & bottom dock stay natural
    let snapZone: 'left' | 'right' | 'bottom' | null = null;
    if (e.clientY >= window.innerHeight - 105) {
      snapZone = 'bottom';
    } else if (e.clientX <= 105) {
      snapZone = 'left';
    } else if (e.clientX >= window.innerWidth - 105) {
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
    if (!isCustomizing) return;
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
    } else if (activeDrag.snapZone === 'bottom') {
      onChangeDockConfig({ mode: 'bottom', x: 10, y: 10 });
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

  // Effective sliding droplet index (when sliding or active)
  const effectiveIndex = slidePosition !== null ? slidePosition : activeNavIndex;
  const hoveredSlot =
    effectiveIndex >= 0 ? Math.max(0, Math.min(navItems.length - 1, Math.round(effectiveIndex))) : -1;

  // Aside position styles
  const asidePositionStyle: React.CSSProperties | undefined = panelDrag
    ? {
        left: `${panelDrag.left}px`,
        top: `${panelDrag.top}px`,
        width: `${panelDrag.width}px`,
        height: `${panelDrag.height}px`,
      }
    : dockConfig.mode === 'floating'
    ? {
        left: `${dockConfig.x}px`,
        top: `${dockConfig.y}px`,
      }
    : undefined;

  const asideLayoutClass = isBottomMode
    ? 'flex-row items-center px-2 py-1.5 gap-2'
    : 'flex-col';

  const asidePositionClass = panelDrag
    ? 'transition-none ring-1 ring-[#facc15]/50 shadow-2xl'
    : dockConfig.mode === 'bottom'
    ? 'bottom-3 left-1/2 -translate-x-1/2 max-w-[calc(100vw-24px)]'
    : dockConfig.mode === 'right'
    ? 'top-2.5 right-2.5 bottom-2.5 transition-[width] duration-200 ease-out'
    : dockConfig.mode === 'floating'
    ? 'max-h-[calc(100vh-24px)] transition-[width] duration-200 ease-out'
    : 'top-2.5 left-2.5 bottom-2.5 transition-[width] duration-200 ease-out';

  const isJsonDisabled = JSONBIN_TEMPORARILY_DISABLED || jsonBinStatus === 'disabled';

  return (
    <>
      {/* Visual Edge Snap Guides while dragging the menu panel in Customize Mode */}
      {panelDrag && (
        <div className="hidden lg:block fixed inset-0 z-30 pointer-events-none">
          {/* Left Snap Zone */}
          <div
            className={`fixed top-2.5 left-2.5 bottom-24 rounded-[26px] border-2 border-dashed flex items-center justify-center transition-all duration-150 ${
              isExpanded ? 'w-[238px]' : 'w-[66px]'
            } ${
              panelDrag.snapZone === 'left'
                ? 'border-[#facc15]/70 bg-[#facc15]/[0.08] opacity-100'
                : 'border-white/15 bg-white/[0.02] opacity-60'
            }`}
          >
            {isExpanded && (
              <span className="text-[11px] font-semibold text-[#fde047] px-2.5 py-1 rounded-xl bg-black/60">
                Ancrer à gauche
              </span>
            )}
          </div>

          {/* Right Snap Zone */}
          <div
            className={`fixed top-2.5 right-2.5 bottom-24 rounded-[26px] border-2 border-dashed flex items-center justify-center transition-all duration-150 ${
              isExpanded ? 'w-[238px]' : 'w-[66px]'
            } ${
              panelDrag.snapZone === 'right'
                ? 'border-[#facc15]/70 bg-[#facc15]/[0.08] opacity-100'
                : 'border-white/15 bg-white/[0.02] opacity-60'
            }`}
          >
            {isExpanded && (
              <span className="text-[11px] font-semibold text-[#fde047] px-2.5 py-1 rounded-xl bg-black/60">
                Ancrer à droite
              </span>
            )}
          </div>

          {/* Bottom Dock Snap Zone */}
          <div
            className={`fixed bottom-3 left-1/2 -translate-x-1/2 h-[68px] w-[520px] max-w-[calc(100vw-48px)] rounded-[26px] border-2 border-dashed flex items-center justify-center transition-all duration-150 ${
              panelDrag.snapZone === 'bottom'
                ? 'border-[#facc15]/75 bg-[#facc15]/[0.10] opacity-100 scale-[1.02]'
                : 'border-white/18 bg-white/[0.03] opacity-70'
            }`}
          >
            <span className="text-xs font-semibold text-[#fde047] px-3 py-1 rounded-xl bg-black/60">
              Ancrer en bas (Dock)
            </span>
          </div>
        </div>
      )}

      {/* Right-Click Context Menu ("Personnaliser") */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="hidden lg:block fixed z-[70] w-60 rounded-2xl apple-liquid-popover p-1.5 text-xs shadow-2xl animate-in fade-in zoom-in-95 duration-100"
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            onClick={() => {
              setIsCustomizing((prev) => !prev);
              setContextMenu(null);
            }}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl font-semibold transition-colors ${
              isCustomizing
                ? 'bg-[#10b981]/18 text-emerald-200 hover:bg-[#10b981]/25'
                : 'bg-[#facc15]/14 text-[#fde047] hover:bg-[#facc15]/22'
            }`}
          >
            <span className="flex items-center gap-2">
              {isCustomizing ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <SlidersHorizontal className="h-3.5 w-3.5" />
              )}
              <span>{isCustomizing ? 'Terminer la personnalisation' : 'Personnaliser'}</span>
            </span>
          </button>

          {onChangeDockConfig && (
            <>
              <div className="my-1.5 border-t border-white/[0.08]" />
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Position du menu
              </div>
              <button
                type="button"
                onClick={() => {
                  onChangeDockConfig({ mode: 'left', x: 10, y: 10 });
                  setContextMenu(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl transition-colors ${
                  dockConfig.mode === 'left'
                    ? 'bg-white/[0.09] text-white font-semibold'
                    : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2">
                  <PanelLeft className="h-3.5 w-3.5 text-[#fde047]" />
                  <span>Ancrer à gauche</span>
                </span>
                {dockConfig.mode === 'left' && <Check className="h-3 w-3 text-[#fde047]" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  onChangeDockConfig({ mode: 'bottom', x: 10, y: 10 });
                  setContextMenu(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl transition-colors ${
                  dockConfig.mode === 'bottom'
                    ? 'bg-white/[0.09] text-white font-semibold'
                    : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2">
                  <PanelBottom className="h-3.5 w-3.5 text-[#fde047]" />
                  <span>Ancrer en bas</span>
                </span>
                {dockConfig.mode === 'bottom' && <Check className="h-3 w-3 text-[#fde047]" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  onChangeDockConfig({ mode: 'right', x: 10, y: 10 });
                  setContextMenu(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl transition-colors ${
                  dockConfig.mode === 'right'
                    ? 'bg-white/[0.09] text-white font-semibold'
                    : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2">
                  <PanelRight className="h-3.5 w-3.5 text-[#fde047]" />
                  <span>Ancrer à droite</span>
                </span>
                {dockConfig.mode === 'right' && <Check className="h-3 w-3 text-[#fde047]" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  const defaultX = Math.max(20, Math.round(window.innerWidth / 2 - 119));
                  const defaultY = 90;
                  onChangeDockConfig({ mode: 'floating', x: defaultX, y: defaultY });
                  setIsCustomizing(true);
                  setContextMenu(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl transition-colors ${
                  dockConfig.mode === 'floating'
                    ? 'bg-white/[0.09] text-white font-semibold'
                    : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Move className="h-3.5 w-3.5 text-[#fde047]" />
                  <span>Flottant libre</span>
                </span>
                {dockConfig.mode === 'floating' && <Check className="h-3 w-3 text-[#fde047]" />}
              </button>
            </>
          )}

          {customOrder.length > 0 && (
            <>
              <div className="my-1.5 border-t border-white/[0.08]" />
              <button
                type="button"
                onClick={() => {
                  setCustomOrder([]);
                  try {
                    localStorage.removeItem(SIDEBAR_ORDER_STORAGE_KEY);
                  } catch {}
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-neutral-300 hover:bg-white/[0.06] hover:text-white transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5 text-neutral-400" />
                <span>Réinitialiser l&apos;ordre</span>
              </button>
            </>
          )}
        </div>
      )}

      <aside
        ref={asideRef}
        aria-label="Navigation principale"
        onContextMenu={handleOpenContextMenu}
        style={asidePositionStyle}
        className={`hidden lg:flex fixed z-40 rounded-[26px] apple-liquid-sidebar ${asideLayoutClass} ${asidePositionClass} ${
          isBottomMode ? 'w-auto' : isExpanded ? 'w-[238px]' : 'w-[66px]'
        } ${isCustomizing ? 'ring-1 ring-[#facc15]/40' : ''} ${panelDrag ? 'select-none' : ''}`}
      >
        {/* ======================================================
            LAYOUT A: BOTTOM HORIZONTAL DOCK (Like Phone Mode)
            ====================================================== */}
        {isBottomMode ? (
          <>
            {/* Drag Handle (Only in Customize Mode) */}
            {isCustomizing && (
              <div
                onPointerDown={handlePanelDragStart}
                onPointerMove={handlePanelDragMove}
                onPointerUp={(e) => handlePanelDragEnd(e, false)}
                onPointerCancel={(e) => handlePanelDragEnd(e, true)}
                title="Glisser-déposer pour déplacer le dock (gauche, droite ou flottant)"
                className={`flex items-center justify-center h-11 px-2 rounded-2xl border border-dashed border-[#facc15]/40 bg-[#facc15]/[0.08] text-[#fde047] select-none touch-none shrink-0 ${
                  panelDrag ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                <GripVertical className="h-4 w-4" />
              </div>
            )}

            {/* Horizontal Sliding / Reorderable Nav Track */}
            <div
              ref={navTrackRef}
              role="tablist"
              onPointerDown={handleTrackPointerDown}
              onPointerMove={handleTrackPointerMove}
              onPointerUp={(e) => finishTrackPointer(e, false)}
              onPointerCancel={(e) => finishTrackPointer(e, true)}
              className={`relative grid items-center select-none touch-none ${
                isCustomizing ? '' : 'cursor-grab active:cursor-grabbing'
              }`}
              style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(72px, 88px))` }}
            >
              {/* Sliding Frosted Glass Capsule (Normal Mode) */}
              {!isCustomizing && effectiveIndex >= 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 left-0 p-0.5"
                  style={{
                    width: `${100 / Math.max(1, navItems.length)}%`,
                    transform: `translate3d(${effectiveIndex * 100}%, 0, 0) scale(${
                      isSlidingNav ? '1.04, 0.95' : '1, 1'
                    })`,
                    transition: isSlidingNav
                      ? 'transform 40ms linear'
                      : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  <div className="apple-liquid-nav-active h-full w-full rounded-2xl" />
                </div>
              )}

              {navItems.map((item, index) => {
                const isHighlighted = !isCustomizing && hoveredSlot === index;
                const isBeingDragged = isCustomizing && itemDragState?.key === item.key;
                const isDropTarget =
                  isCustomizing &&
                  itemDragState !== null &&
                  itemDragState.key !== item.key &&
                  itemDragState.targetIndex === index;
                const dropLeft =
                  isDropTarget && itemDragState.targetIndex < itemDragState.startIndex;
                const dropRight =
                  isDropTarget && itemDragState.targetIndex > itemDragState.startIndex;

                return (
                  <div key={item.key} className="relative p-0.5">
                    {dropLeft && (
                      <div className="absolute left-0 inset-y-1.5 w-[2px] rounded-full bg-[#facc15] pointer-events-none z-20" />
                    )}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={currentTab === item.key}
                      data-nav-drag-item="true"
                      onPointerDown={(e) => handleNavItemReorderDown(e, item.key, index)}
                      onPointerMove={handleNavItemReorderMove}
                      onPointerUp={(e) => finishNavItemReorder(e, false)}
                      onPointerCancel={(e) => finishNavItemReorder(e, true)}
                      onClick={(e) => {
                        if (!isCustomizing && e.detail === 0) {
                          handleTabClick(item.key);
                        }
                      }}
                      title={
                        isCustomizing
                          ? `${item.label} — Glisser horizontalement pour réorganiser`
                          : item.label
                      }
                      style={
                        isBeingDragged
                          ? {
                              transform: `translate3d(${itemDragState.offset}px, 0, 0) scale(1.04)`,
                              transition: 'none',
                            }
                          : undefined
                      }
                      className={`relative z-10 w-full flex flex-col items-center justify-center min-h-[50px] px-1.5 py-1.5 rounded-2xl transition-colors select-none ${
                        isBeingDragged
                          ? 'z-30 cursor-grabbing bg-white/[0.12] border border-[#facc15]/50 shadow-xl text-white'
                          : isCustomizing
                          ? 'cursor-grab border border-dashed border-white/15 bg-white/[0.03] text-neutral-200 hover:border-[#facc15]/45'
                          : isHighlighted
                          ? 'text-white'
                          : 'text-neutral-400 hover:text-neutral-100'
                      }`}
                    >
                      <div className="relative flex items-center justify-center">
                        <span className={isHighlighted ? 'text-[#fde047]' : ''}>{item.icon}</span>
                        {item.protected && !isAdmin && (
                          <Lock className="h-2.5 w-2.5 text-[#facc15] absolute -top-1 -right-2.5" />
                        )}
                        {item.badge !== undefined && item.badge > 0 && (
                          <span className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#facc15] text-black text-[9px] font-black leading-none flex items-center justify-center tabular-nums">
                            {item.badge > 9 ? '9+' : item.badge}
                          </span>
                        )}
                      </div>
                      <span
                        className={`mt-0.5 text-[10px] leading-tight whitespace-nowrap truncate max-w-full ${
                          isHighlighted ? 'font-bold text-white' : 'font-medium'
                        }`}
                      >
                        {item.shortLabel}
                      </span>
                    </button>
                    {dropRight && (
                      <div className="absolute right-0 inset-y-1.5 w-[2px] rounded-full bg-[#facc15] pointer-events-none z-20" />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Divider */}
            <div className="h-8 w-[1px] bg-white/[0.1] shrink-0 mx-0.5" />

            {/* Compact Sync, Cloud, Admin & Account Buttons */}
            <div className="flex items-center gap-1.5 shrink-0 pr-0.5">
              {!isIframe && !isSpectator && !isReadOnlyViewer && (
                <button
                  type="button"
                  onClick={onSync}
                  disabled={isSyncing}
                  title={`Synchroniser Chess.com${formattedSyncTime ? ` · Dernière : ${formattedSyncTime}` : ''}`}
                  className="apple-liquid-btn apple-liquid-gold h-10 w-10 rounded-2xl flex items-center justify-center text-[#fde047] disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
                </button>
              )}

              {isAdmin && !isSpectator && !isReadOnlyViewer && (
                <button
                  type="button"
                  onClick={onOpenNetworkModal}
                  title={`Cache JSONBin (${isJsonDisabled ? 'Firebase Principal' : jsonBinStatus})`}
                  className={`apple-liquid-btn h-10 w-10 rounded-2xl flex items-center justify-center ${
                    !isNetworkOnline || (!isJsonDisabled && jsonBinStatus === 'error')
                      ? 'apple-liquid-red text-[#fca5a5]'
                      : isJsonDisabled
                      ? 'apple-liquid-sky text-sky-200'
                      : jsonBinStatus === 'synced'
                      ? 'apple-liquid-emerald text-[#6ee7b7]'
                      : 'apple-liquid-gold text-[#fde047]'
                  }`}
                >
                  <Database className="h-4 w-4" />
                </button>
              )}

              {isAdmin && !isSpectator && !isReadOnlyViewer && onOpenFirebaseModal && (
                <button
                  type="button"
                  onClick={onOpenFirebaseModal}
                  title={`Firebase Cloud (${firebaseStatus})${
                    firebaseIssuesCount > 0 ? ` · ${firebaseIssuesCount} alerte(s)` : ''
                  }`}
                  className={`apple-liquid-btn relative h-10 w-10 rounded-2xl flex items-center justify-center ${
                    firebaseStatus === 'error' || firebaseStatus === 'offline'
                      ? 'apple-liquid-red text-[#fca5a5]'
                      : firebaseStatus === 'synced'
                      ? 'apple-liquid-emerald text-[#6ee7b7]'
                      : 'apple-liquid-amber text-amber-200'
                  }`}
                >
                  <Flame className="h-4 w-4" />
                  {firebaseIssuesCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-amber-400 text-black text-[9px] font-black flex items-center justify-center tabular-nums">
                      {firebaseIssuesCount > 9 ? '9+' : firebaseIssuesCount}
                    </span>
                  )}
                </button>
              )}

              {!isIframe && !isSpectator && !isReadOnlyViewer && hasAdminAccess && (
                <button
                  type="button"
                  onClick={() =>
                    isAdmin ? onLockAdmin() : onOpenSecurityModal('Espace Administrateur')
                  }
                  title={isAdmin ? 'Admin actif — Cliquer pour verrouiller' : 'Déverrouiller 2FA'}
                  className={`apple-liquid-btn h-10 w-10 rounded-2xl flex items-center justify-center ${
                    isAdmin
                      ? 'apple-liquid-emerald text-[#6ee7b7]'
                      : 'apple-liquid-gold text-[#fde047]'
                  }`}
                >
                  {isAdmin ? <ShieldCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                </button>
              )}

              {/* Account Avatar Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  title="Menu du compte"
                  className="h-10 w-10 rounded-2xl flex items-center justify-center apple-liquid-nav-idle"
                >
                  <UserAvatar
                    photoUrl={
                      isReadOnlyViewer
                        ? resolveEffectiveAccountAvatar(googleUserInfo) || profile?.avatar
                        : googleUserInfo?.customPhotoUrl || profile?.avatar
                    }
                    name={
                      isReadOnlyViewer
                        ? resolveEffectiveAccountName(googleUserInfo)
                        : googleUserInfo?.customName || profile?.name || username
                    }
                    size="xs"
                    rounded="full"
                    borderClassName="border border-[#facc15]/70"
                  />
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
                  placement="top-right"
                />
              </div>

              {isCustomizing && (
                <button
                  type="button"
                  onClick={() => setIsCustomizing(false)}
                  className="apple-liquid-btn apple-liquid-emerald h-10 px-3 rounded-2xl flex items-center gap-1.5 text-xs font-bold text-emerald-200 whitespace-nowrap"
                  title="Terminer la personnalisation"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Terminer</span>
                </button>
              )}
            </div>
          </>
        ) : (
          /* ======================================================
             LAYOUT B: VERTICAL SIDEBAR (Left, Right, or Floating)
             ====================================================== */
          <>
            {/* Top Header: Drag Handle (when customizing) + Open/Close Toggle */}
            <div
              onPointerDown={handlePanelDragStart}
              onPointerMove={handlePanelDragMove}
              onPointerUp={(e) => handlePanelDragEnd(e, false)}
              onPointerCancel={(e) => handlePanelDragEnd(e, true)}
              title={
                isCustomizing
                  ? 'Glisser-déposer pour déplacer le menu (gauche, droite, bas ou flottant)'
                  : 'Clic droit pour personnaliser le menu'
              }
              className={`flex items-center justify-between px-3 py-2 border-b border-white/[0.08] shrink-0 select-none ${
                isCustomizing ? (panelDrag ? 'cursor-grabbing touch-none' : 'cursor-grab touch-none') : ''
              } ${isExpanded ? 'h-14' : 'flex-col gap-1.5 py-2.5'}`}
            >
              {isExpanded ? (
                <>
                  <div className="flex items-center gap-1.5 pl-1 min-w-0">
                    {isCustomizing && (
                      <GripHorizontal className="h-4 w-4 text-[#fde047] shrink-0" />
                    )}
                    <span
                      className={`text-[11px] font-bold uppercase tracking-[0.14em] truncate ${
                        isCustomizing ? 'text-[#fde047]' : 'text-neutral-300/90'
                      }`}
                    >
                      {isCustomizing ? 'Personnaliser' : 'Menu'}
                    </span>
                  </div>
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {isCustomizing ? (
                      <button
                        type="button"
                        onClick={() => setIsCustomizing(false)}
                        className="apple-liquid-btn apple-liquid-emerald flex items-center gap-1 h-8 px-2.5 rounded-xl text-emerald-200 text-[11px] font-semibold whitespace-nowrap"
                        title="Terminer la personnalisation"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>OK</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onToggleExpanded}
                        className="apple-liquid-btn flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-neutral-200 hover:text-[#fde047] whitespace-nowrap shrink-0"
                        title="Fermer le menu"
                      >
                        <PanelLeftClose className="h-3.5 w-3.5 text-[#facc15]" />
                        <span className="text-[11px] font-semibold">Fermer</span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="w-full flex flex-col items-center gap-1.5">
                  {isCustomizing && <GripHorizontal className="h-3.5 w-3.5 text-[#fde047]" />}
                  <div
                    className="flex flex-col items-center gap-1"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {isCustomizing ? (
                      <button
                        type="button"
                        onClick={() => setIsCustomizing(false)}
                        className="apple-liquid-btn apple-liquid-emerald flex h-9 w-9 items-center justify-center rounded-xl text-emerald-200"
                        title="Terminer la personnalisation"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onToggleExpanded}
                        className="apple-liquid-btn flex h-9 w-9 items-center justify-center rounded-xl text-[#fde047] hover:text-white"
                        title="Ouvrir le menu"
                      >
                        <PanelLeftOpen className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Navigation Links: Slide/Click in Normal Mode, Drag-to-Reorder in Customize Mode */}
            <div className="flex-1 overflow-y-auto px-2 py-2.5 scrollbar-none">
              <div
                ref={navTrackRef}
                role="tablist"
                onPointerDown={handleTrackPointerDown}
                onPointerMove={handleTrackPointerMove}
                onPointerUp={(e) => finishTrackPointer(e, false)}
                onPointerCancel={(e) => finishTrackPointer(e, true)}
                className={`relative grid select-none touch-none ${
                  isCustomizing ? '' : 'cursor-grab active:cursor-grabbing'
                }`}
                style={{ gridTemplateRows: `repeat(${navItems.length}, 44px)` }}
              >
                {/* Vertical Sliding Frosted Glass Capsule (Normal Mode) */}
                {!isCustomizing && effectiveIndex >= 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 right-0 top-0 p-0.5"
                    style={{
                      height: `${100 / Math.max(1, navItems.length)}%`,
                      transform: `translate3d(0, ${effectiveIndex * 100}%, 0) scale(${
                        isSlidingNav ? '0.97, 1.03' : '1, 1'
                      })`,
                      transition: isSlidingNav
                        ? 'transform 40ms linear'
                        : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  >
                    <div className="apple-liquid-nav-active h-full w-full rounded-2xl" />
                  </div>
                )}

                {navItems.map((item, index) => {
                  const isHighlighted = !isCustomizing && hoveredSlot === index;
                  const isBeingDragged = isCustomizing && itemDragState?.key === item.key;
                  const isDropTarget =
                    isCustomizing &&
                    itemDragState !== null &&
                    itemDragState.key !== item.key &&
                    itemDragState.targetIndex === index;
                  const dropAbove =
                    isDropTarget && itemDragState.targetIndex < itemDragState.startIndex;
                  const dropBelow =
                    isDropTarget && itemDragState.targetIndex > itemDragState.startIndex;

                  return (
                    <div key={item.key} className="relative p-0.5 flex items-center">
                      {dropAbove && (
                        <div className="absolute top-0 inset-x-2 h-[2px] rounded-full bg-[#facc15] pointer-events-none z-20" />
                      )}
                      <button
                        type="button"
                        role="tab"
                        aria-selected={currentTab === item.key}
                        data-nav-drag-item="true"
                        onPointerDown={(e) => handleNavItemReorderDown(e, item.key, index)}
                        onPointerMove={handleNavItemReorderMove}
                        onPointerUp={(e) => finishNavItemReorder(e, false)}
                        onPointerCancel={(e) => finishNavItemReorder(e, true)}
                        onClick={(e) => {
                          if (!isCustomizing && e.detail === 0) {
                            handleTabClick(item.key);
                          }
                        }}
                        title={
                          isCustomizing
                            ? `${item.label} — Glisser pour réorganiser`
                            : !isExpanded
                            ? item.label
                            : undefined
                        }
                        style={
                          isBeingDragged
                            ? {
                                transform: `translate3d(0, ${itemDragState.offset}px, 0) scale(1.02)`,
                                transition: 'none',
                              }
                            : undefined
                        }
                        className={`relative z-10 w-full h-full flex items-center rounded-2xl text-xs font-semibold group select-none ${
                          isBeingDragged
                            ? 'z-30 cursor-grabbing bg-white/[0.12] border border-[#facc15]/50 shadow-xl text-white'
                            : isCustomizing
                            ? 'cursor-grab border border-dashed border-white/15 bg-white/[0.03] text-neutral-200 hover:border-[#facc15]/45'
                            : isHighlighted
                            ? 'text-white'
                            : 'apple-liquid-nav-idle text-neutral-300 hover:text-white'
                        } ${isExpanded ? 'gap-3 px-3' : 'justify-center px-2'}`}
                      >
                        <span
                          className={`shrink-0 transition-colors ${
                            isHighlighted
                              ? 'text-[#fde047]'
                              : 'text-neutral-400 group-hover:text-white'
                          }`}
                        >
                          {item.icon}
                        </span>

                        {isExpanded && (
                          <span
                            className={`truncate flex-1 text-left ${
                              isHighlighted ? 'font-bold text-white' : ''
                            }`}
                          >
                            {item.label}
                          </span>
                        )}

                        {item.protected && !isAdmin && (
                          <Lock
                            className={`h-3 w-3 shrink-0 ${
                              isHighlighted ? 'text-[#fde047]' : 'text-[#facc15]/90'
                            } ${!isExpanded ? 'absolute top-1.5 right-1.5' : ''}`}
                          />
                        )}

                        {item.badge !== undefined && item.badge > 0 && (
                          <span
                            className={`min-w-[18px] h-[18px] px-1 rounded-full bg-[#facc15] text-black text-[10px] font-black leading-none flex items-center justify-center tabular-nums shrink-0 ${
                              !isExpanded ? 'absolute top-1 right-1' : ''
                            }`}
                          >
                            {item.badge > 9 ? '9+' : item.badge}
                          </span>
                        )}

                        {isCustomizing && isExpanded && (
                          <GripVertical className="h-3.5 w-3.5 text-[#fde047]/80 shrink-0" />
                        )}

                        {/* Floating Tooltip in collapsed mode */}
                        {!isExpanded && !isBeingDragged && !isSlidingNav && (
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
                        <div className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#facc15] pointer-events-none z-20" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Action Controls Section: Sync, JSONBin, Firebase, 2FA */}
            <div className="apple-liquid-dock-well p-2.5 space-y-2">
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

              {isAdmin && !isSpectator && !isReadOnlyViewer && (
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
              )}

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
                <UserAvatar
                  photoUrl={
                    isReadOnlyViewer
                      ? resolveEffectiveAccountAvatar(googleUserInfo) || profile?.avatar
                      : googleUserInfo?.customPhotoUrl || profile?.avatar
                  }
                  name={
                    isReadOnlyViewer
                      ? resolveEffectiveAccountName(googleUserInfo)
                      : googleUserInfo?.customName || profile?.name || username
                  }
                  size="sm"
                  rounded="full"
                  borderClassName="border border-[#facc15]/70 group-hover:scale-105 transition-transform"
                />

                {isExpanded && (
                  <div className="flex flex-col leading-tight min-w-0 flex-1">
                    <span className="text-xs font-bold text-white truncate group-hover:text-[#fde047] transition-colors">
                      {isReadOnlyViewer
                        ? resolveEffectiveAccountName(googleUserInfo)
                        : googleUserInfo?.customName || profile?.name || username}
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
          </>
        )}
      </aside>
    </>
  );
};
