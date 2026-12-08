/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Area,
  Brush,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Eye,
  EyeOff,
  Filter,
  Flame,
  Layers,
  Milestone,
  Puzzle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GameMode, SiteColorPreferences, SyncRecord } from '../types/chess';
import {
  calculateAdvanceMetrics,
  calculateLinearElo,
  DEFAULT_MILESTONE_STEP,
  DEFAULT_START_DATE,
  DEFAULT_TARGET_DATE,
  generateEloStepMilestones,
  parseDateInput,
  sanitizeMilestoneStep,
} from '../utils/eloEngine';
import { normalizeSiteColorPreferences } from '../utils/themeColors';
import { CONTEXT_ACTION_EVENT, ContextActionDetail } from '../utils/contextActions';

interface HistoryChartProps {
  syncHistory: SyncRecord[];
  startElo?: number;
  targetElo?: number;
  startDateStr?: string;
  targetDateStr?: string;
  username?: string;
  defaultMode?: ModeFilter;
  livePuzzlesRating?: number | null;
  milestoneStep?: number;
  customColors?: SiteColorPreferences;
}

type ModeFilter = 'auto' | 'blitz' | 'rapid' | 'bullet';
type QuickPreset = 'progress' | 'since_start' | 'full' | 'custom' | '30days' | '3months' | '6months' | '1year' | '14days' | '7days';
type TableStatusFilter = 'all' | 'played' | 'carryover' | 'ahead' | 'behind';

interface ChartPoint {
  dayKey: string; // YYYY-MM-DD
  dateLabel: string;
  timestamp: number;
  realElo: number | null;
  rapidElo: number | null;
  blitzElo: number | null;
  bulletElo: number | null;
  puzzlesElo: number | null;
  targetElo: number;
  diff: number | null;
  dailyDelta: number | null;
  mode?: string;
  isDirectSync: boolean;
  isDirectPuzzleSync: boolean;
  isCarryOver: boolean;
  hasRealData: boolean;
}

function formatDateToKey(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDateOnly(value?: string | null): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return new Date(y, m - 1, d, 0, 0, 0, 0);
    }
  }
  const dt = parseDateInput(trimmed);
  if (isNaN(dt.getTime())) return null;
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, 0, 0, 0);
}

export const MODE_START_ELOS: Record<string, number> = {
  blitz: 1458,
  rapid: 1289,
  bullet: 1500,
};

export const HistoryChart: React.FC<HistoryChartProps> = ({
  syncHistory,
  startElo = 1500,
  targetElo = 2000,
  startDateStr = DEFAULT_START_DATE,
  targetDateStr = DEFAULT_TARGET_DATE,
  username,
  defaultMode = 'auto',
  livePuzzlesRating = null,
  milestoneStep = DEFAULT_MILESTONE_STEP,
  customColors,
}) => {
  const safeMilestoneStep = sanitizeMilestoneStep(milestoneStep);
  const colors = useMemo(() => normalizeSiteColorPreferences(customColors), [customColors]);
  // 1. Controls & Filter States
  const [selectedMode, setSelectedMode] = useState<ModeFilter>(defaultMode);
  const [activePreset, setActivePreset] = useState<QuickPreset>('progress');

  React.useEffect(() => {
    setSelectedMode(defaultMode);
  }, [defaultMode, username]);

  const [isLightTheme, setIsLightTheme] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.getAttribute('data-theme') === 'light';
  });

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsLightTheme(document.documentElement.getAttribute('data-theme') === 'light');
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);
  
  // Visual layer toggles
  const [overlayModes, setOverlayModes] = useState<{
    rapid: boolean;
    blitz: boolean;
    bullet: boolean;
  }>({
    rapid: false,
    blitz: false,
    bullet: false,
  });
  const hasAnyOverlay = overlayModes.rapid || overlayModes.blitz || overlayModes.bullet;
  const allOverlaysActive = overlayModes.rapid && overlayModes.blitz && overlayModes.bullet;
  const toggleAllOverlays = () => {
    const next = !allOverlaysActive;
    setOverlayModes({ rapid: next, blitz: next, bullet: next });
  };
  const [showPuzzlesLine, setShowPuzzlesLine] = useState<boolean>(true);
  const [showTargetLine, setShowTargetLine] = useState<boolean>(true);
  const [showAdvanceMarker, setShowAdvanceMarker] = useState<boolean>(true);
  const [showAreaGlow, setShowAreaGlow] = useState<boolean>(true);
  const [showAllDots, setShowAllDots] = useState<boolean>(true);
  const [showTodayMarker, setShowTodayMarker] = useState<boolean>(true);
  const [showMilestonesLines, setShowMilestonesLines] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showBrush, setShowBrush] = useState<boolean>(true);

  // Table filter & search state
  const [tableFilter, setTableFilter] = useState<TableStatusFilter>('all');
  const [tableSearch, setTableSearch] = useState<string>('');
  const [tablePage, setTablePage] = useState<number>(1);
  const [mobileShowTable, setMobileShowTable] = useState<boolean>(false);
  const pageSize = 10;

  // Local calendar dates (strictly synced with Journal Des Synchronisations Quotidiennes)
  const todayObj = useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);
  const todayKey = useMemo(() => formatDateToKey(todayObj), [todayObj]);

  // Exact same daily map as SyncLog.tsx ("Journal Des Synchronisations Quotidiennes")
  const dailyRecordsMap = useMemo(() => {
    const map = new Map<string, SyncRecord>();
    syncHistory.forEach((record) => {
      const d = new Date(record.timestamp);
      if (isNaN(d.getTime())) return;
      const key = formatDateToKey(d);
      const existing = map.get(key);
      if (!existing || record.bestRating > existing.bestRating) {
        map.set(key, record);
      }
    });
    return map;
  }, [syncHistory]);

  const projectStartDate = useMemo(() => {
    const configuredStart = parseLocalDateOnly(startDateStr || DEFAULT_START_DATE) ?? new Date(2026, 9, 31);
    let earliest = new Date(
      configuredStart.getFullYear(),
      configuredStart.getMonth(),
      configuredStart.getDate()
    );
    dailyRecordsMap.forEach((_, key) => {
      const recDate = parseLocalDateOnly(key);
      if (recDate && recDate < earliest) {
        earliest = recDate;
      }
    });
    return earliest;
  }, [startDateStr, dailyRecordsMap]);

  const projectEndDate = useMemo(() => {
    const configuredEnd = parseLocalDateOnly(targetDateStr || DEFAULT_TARGET_DATE) ?? new Date(2027, 11, 31);
    return configuredEnd >= todayObj ? configuredEnd : todayObj;
  }, [targetDateStr, todayObj]);

  const projectStartTime = projectStartDate.getTime();
  const projectEndTime = projectEndDate.getTime();

  // Chronologically sorted daily records from the Journal
  const sortedRecords = useMemo(() => {
    return Array.from(dailyRecordsMap.entries())
      .sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
      .map(([, record]) => record);
  }, [dailyRecordsMap]);

  // Helper to determine the best mode from a record (highest absolute rating)
  const getBestModeFromRecord = (record?: SyncRecord | null): 'blitz' | 'rapid' | 'bullet' => {
    if (!record) return 'bullet';
    const candidates: { mode: 'blitz' | 'rapid' | 'bullet'; rating: number; priority: number }[] = [];
    if (typeof record.bullet === 'number' && record.bullet > 0) {
      candidates.push({ mode: 'bullet', rating: record.bullet, priority: 1 });
    }
    if (typeof record.blitz === 'number' && record.blitz > 0) {
      candidates.push({ mode: 'blitz', rating: record.blitz, priority: 2 });
    }
    if (typeof record.rapid === 'number' && record.rapid > 0) {
      candidates.push({ mode: 'rapid', rating: record.rapid, priority: 3 });
    }
    if (candidates.length === 0) {
      if (record.bestMode && ['bullet', 'blitz', 'rapid'].includes(record.bestMode)) {
        return record.bestMode as 'blitz' | 'rapid' | 'bullet';
      }
      return 'bullet';
    }
    candidates.sort((a, b) => {
      if (b.rating !== a.rating) return b.rating - a.rating;
      return b.priority - a.priority;
    });
    return candidates[0].mode;
  };

  // Determine active cadence for Auto mode (mode with the highest rating on latest Journal sync)
  const autoBestMode: 'blitz' | 'rapid' | 'bullet' = useMemo(() => {
    if (sortedRecords.length === 0) return 'bullet';
    return getBestModeFromRecord(sortedRecords[sortedRecords.length - 1]);
  }, [sortedRecords]);

  // Mode-specific starting Elo (uses AlphaRoméo's cadence baselines when applicable, otherwise account startElo)
  const effectiveStartElo = useMemo(() => {
    const activeKey = selectedMode === 'auto' ? autoBestMode : selectedMode;
    const isAlphaOrDefault = !username || username.trim().toLowerCase() === 'alpharomeo1500';
    if (isAlphaOrDefault) {
      return MODE_START_ELOS[activeKey] ?? startElo;
    }
    return startElo;
  }, [selectedMode, autoBestMode, startElo, username]);

  // Extract rating strictly from the Journal record for the selected cadence (returns null if not recorded for that mode)
  const getRatingForMode = (
    record: SyncRecord,
    mode: ModeFilter
  ): { rating: number; modeName: string } | null => {
    if (mode === 'blitz') {
      return typeof record.blitz === 'number' && record.blitz > 0
        ? { rating: record.blitz, modeName: 'BLITZ' }
        : null;
    }
    if (mode === 'rapid') {
      return typeof record.rapid === 'number' && record.rapid > 0
        ? { rating: record.rapid, modeName: 'RAPIDE' }
        : null;
    }
    if (mode === 'bullet') {
      return typeof record.bullet === 'number' && record.bullet > 0
        ? { rating: record.bullet, modeName: 'BULLET' }
        : null;
    }

    // AUTO MODE: matches "Meilleur Relevé" in Journal Des Synchronisations Quotidiennes
    const candidates: { modeName: string; rating: number; priority: number }[] = [];
    if (typeof record.bullet === 'number' && record.bullet > 0) {
      candidates.push({ modeName: 'BULLET', rating: record.bullet, priority: 1 });
    }
    if (typeof record.blitz === 'number' && record.blitz > 0) {
      candidates.push({ modeName: 'BLITZ', rating: record.blitz, priority: 2 });
    }
    if (typeof record.rapid === 'number' && record.rapid > 0) {
      candidates.push({ modeName: 'RAPIDE', rating: record.rapid, priority: 3 });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (b.rating !== a.rating) return b.rating - a.rating;
        return b.priority - a.priority;
      });
      return { rating: candidates[0].rating, modeName: candidates[0].modeName };
    }

    if (typeof record.bestRating === 'number' && record.bestRating > 0) {
      return {
        rating: record.bestRating,
        modeName: (record.bestMode || autoBestMode).toUpperCase(),
      };
    }

    return null;
  };

  // 2. Full Unified Daily Timeline directly powered by Journal Des Synchronisations Quotidiennes + Carry-Forward
  const allChartData = useMemo(() => {
    const points: ChartPoint[] = [];
    const curr = new Date(projectStartDate);
    const endBoundary = new Date(projectEndDate);

    const isAlphaOrDefault = !username || username.trim().toLowerCase() === 'alpharomeo1500';
    let lastKnownElo = effectiveStartElo;
    let lastKnownRapid: number | null = isAlphaOrDefault ? (MODE_START_ELOS.rapid ?? null) : null;
    let lastKnownBlitz: number | null = isAlphaOrDefault ? (MODE_START_ELOS.blitz ?? null) : null;
    let lastKnownBullet: number | null = isAlphaOrDefault ? (MODE_START_ELOS.bullet ?? null) : null;
    let lastKnownPuzzles: number | null = null;
    let lastKnownMode =
      selectedMode === 'auto' ? `Départ (${autoBestMode.toUpperCase()})` : selectedMode.toUpperCase();
    let prevElo: number | null = null;

    while (curr.getTime() <= endBoundary.getTime()) {
      const key = formatDateToKey(curr);
      const timestamp = curr.getTime();
      const isPastOrToday = key <= todayKey;

      const journalRecord = dailyRecordsMap.get(key);
      const extracted = journalRecord ? getRatingForMode(journalRecord, selectedMode) : null;

      if (journalRecord) {
        if (typeof journalRecord.rapid === 'number' && journalRecord.rapid > 0) {
          lastKnownRapid = journalRecord.rapid;
        }
        if (typeof journalRecord.blitz === 'number' && journalRecord.blitz > 0) {
          lastKnownBlitz = journalRecord.blitz;
        }
        if (typeof journalRecord.bullet === 'number' && journalRecord.bullet > 0) {
          lastKnownBullet = journalRecord.bullet;
        }
      }

      const rapidElo = isPastOrToday ? lastKnownRapid : null;
      const blitzElo = isPastOrToday ? lastKnownBlitz : null;
      const bulletElo = isPastOrToday ? lastKnownBullet : null;

      let realElo: number | null = null;
      let isDirectSync = false;
      let isCarryOver = false;

      if (extracted !== null) {
        lastKnownElo = extracted.rating;
        lastKnownMode = extracted.modeName;
        if (isPastOrToday) {
          realElo = lastKnownElo;
          isDirectSync = true;
        }
      } else if (isPastOrToday) {
        // Carry forward previous known Elo if day is missing in Journal (or mode not played that day)
        realElo = lastKnownElo;
        isCarryOver = true;
      } else {
        // Future days: no realElo
        realElo = null;
      }

      // Optional Problèmes (Tactique) curve — strictly manual Journal entries (entered the next day)
      let puzzlesElo: number | null = null;
      let isDirectPuzzleSync = false;
      const recordedPuzzle =
        typeof journalRecord?.puzzles === 'number' && journalRecord.puzzles > 0
          ? journalRecord.puzzles
          : null;

      if (recordedPuzzle !== null && isPastOrToday) {
        lastKnownPuzzles = recordedPuzzle;
        puzzlesElo = recordedPuzzle;
        isDirectPuzzleSync = true;
      } else if (isPastOrToday && lastKnownPuzzles !== null) {
        puzzlesElo = lastKnownPuzzles;
      }

      const targetVal =
        Math.round(
          calculateLinearElo(timestamp, startDateStr, targetDateStr, effectiveStartElo, targetElo) * 10
        ) / 10;

      const diff = realElo !== null ? Math.round(realElo - targetVal) : null;
      const dailyDelta = realElo !== null && prevElo !== null ? realElo - prevElo : null;
      if (realElo !== null) {
        prevElo = realElo;
      }

      const dateLabel = curr.toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'short',
      });

      points.push({
        dayKey: key,
        dateLabel,
        timestamp,
        realElo,
        rapidElo,
        blitzElo,
        bulletElo,
        puzzlesElo,
        targetElo: targetVal,
        diff,
        dailyDelta,
        mode: isDirectSync ? extracted?.modeName : lastKnownMode,
        isDirectSync,
        isDirectPuzzleSync,
        isCarryOver,
        hasRealData: isPastOrToday,
      });

      curr.setDate(curr.getDate() + 1);
    }

    return points;
  }, [
    dailyRecordsMap,
    selectedMode,
    autoBestMode,
    effectiveStartElo,
    projectStartDate,
    projectEndDate,
    targetElo,
    startDateStr,
    targetDateStr,
    todayKey,
    username,
  ]);

  // Current Problèmes rating (strictly manual entries from Journal, outside official cadences)
  const currentPuzzlesElo = useMemo(() => {
    const withPuzzles = allChartData.filter((p) => p.puzzlesElo !== null);
    if (withPuzzles.length > 0) return withPuzzles[withPuzzles.length - 1].puzzlesElo!;
    return null;
  }, [allChartData]);

  // Today index in full timeline
  const todayIndex = useMemo(() => {
    const idx = allChartData.findIndex((p) => p.dayKey === todayKey);
    return idx >= 0 ? idx : Math.max(0, allChartData.length - 1);
  }, [allChartData, todayKey]);

  // First & last direct sync indices from the Journal
  const { firstSyncIndex, lastSyncIndex } = useMemo(() => {
    const first = allChartData.findIndex((p) => p.isDirectSync);
    let last = -1;
    for (let i = allChartData.length - 1; i >= 0; i--) {
      if (allChartData[i].isDirectSync) {
        last = i;
        break;
      }
    }
    return {
      firstSyncIndex: first >= 0 ? first : 0,
      lastSyncIndex: last >= 0 ? last : todayIndex,
    };
  }, [allChartData, todayIndex]);

  // Current real Elo
  const currentRealElo = useMemo(() => {
    const played = allChartData.filter((p) => p.realElo !== null);
    return played.length > 0 ? played[played.length - 1].realElo! : effectiveStartElo;
  }, [allChartData, effectiveStartElo]);

  const targetToday = Math.round(
    calculateLinearElo(todayObj.getTime(), startDateStr, targetDateStr, effectiveStartElo, targetElo)
  );
  const diffVsTarget = currentRealElo - targetToday;

  // Advance calendar calculation (Vertical line on target date where targetElo = currentRealElo)
  const advanceMetric = useMemo(() => {
    return calculateAdvanceMetrics(
      currentRealElo,
      todayObj,
      startDateStr,
      targetDateStr,
      effectiveStartElo,
      targetElo
    );
  }, [currentRealElo, todayObj, startDateStr, targetDateStr, effectiveStartElo, targetElo]);

  // Index of equivalent marker date in full timeline (works for both advance and delay)
  const markerIndex = useMemo(() => {
    return allChartData.findIndex((p) => p.dayKey === advanceMetric.equivalentDateKey);
  }, [allChartData, advanceMetric.equivalentDateKey]);

  const computeProgressWindow = React.useCallback(() => {
    const total = allChartData.length;
    if (total <= 1) return { startIndex: 0, endIndex: 0 };
    const anchorStart =
      todayIndex - firstSyncIndex <= 90
        ? Math.max(0, firstSyncIndex - 2)
        : Math.max(0, Math.min(todayIndex - 30, lastSyncIndex - 14));
    const minIdx = Math.min(anchorStart, markerIndex >= 0 ? markerIndex - 7 : anchorStart);
    const maxIdx = Math.max(
      todayIndex + 10,
      lastSyncIndex + 7,
      markerIndex >= 0 ? markerIndex + 10 : todayIndex + 10
    );
    const start = Math.max(0, minIdx);
    const end = Math.min(total - 1, Math.max(start + 30, maxIdx));
    return { startIndex: start, endIndex: end };
  }, [allChartData.length, firstSyncIndex, lastSyncIndex, todayIndex, markerIndex]);

  // 3. Zoom Range Management (Controlled brush/slider)
  const [zoomRange, setZoomRange] = useState<{ startIndex: number; endIndex: number }>(() =>
    computeProgressWindow()
  );

  // Center chart view on the advance / retard marker line
  const handleFocusMarker = () => {
    if (markerIndex < 0) return;
    const minIdx = Math.min(firstSyncIndex, todayIndex, markerIndex);
    const maxIdx = Math.max(todayIndex, markerIndex);
    const start = Math.max(0, minIdx - 4);
    const end = Math.min(allChartData.length - 1, maxIdx + 7);
    setZoomRange({ startIndex: start, endIndex: Math.max(start + 14, end) });
    setActivePreset('progress');
  };

  // Automatically keep the Journal syncs and marker in view when data or cadences update
  React.useEffect(() => {
    if (activePreset === 'progress') {
      setZoomRange(computeProgressWindow());
    } else if (activePreset === 'since_start') {
      setZoomRange({ startIndex: 0, endIndex: Math.max(0, todayIndex) });
    } else if (activePreset === 'full') {
      setZoomRange({ startIndex: 0, endIndex: Math.max(0, allChartData.length - 1) });
    }
  }, [selectedMode, activePreset, computeProgressWindow, allChartData.length, todayIndex]);

  // Apply quick presets
  const applyPreset = (preset: QuickPreset) => {
    setActivePreset(preset);
    const total = allChartData.length;
    if (preset === 'full') {
      setZoomRange({ startIndex: 0, endIndex: Math.max(0, total - 1) });
    } else if (preset === 'since_start') {
      setZoomRange({ startIndex: 0, endIndex: Math.max(0, todayIndex) });
    } else if (preset === 'progress') {
      setZoomRange(computeProgressWindow());
    } else if (preset === '1year') {
      setZoomRange({ startIndex: 0, endIndex: Math.min(total - 1, 365) });
    } else if (preset === '6months') {
      setZoomRange({ startIndex: 0, endIndex: Math.min(total - 1, 182) });
    } else if (preset === '3months') {
      const start = Math.max(0, todayIndex - 90);
      const end = Math.min(total - 1, todayIndex + 7);
      setZoomRange({ startIndex: start, endIndex: end });
    } else if (preset === '30days') {
      const start = Math.max(0, todayIndex - 30);
      const end = Math.min(total - 1, todayIndex + 5);
      setZoomRange({ startIndex: start, endIndex: end });
    } else if (preset === '14days') {
      const start = Math.max(0, todayIndex - 14);
      const end = Math.min(total - 1, todayIndex + 3);
      setZoomRange({ startIndex: start, endIndex: end });
    } else if (preset === '7days') {
      const start = Math.max(0, todayIndex - 7);
      const end = Math.min(total - 1, todayIndex + 2);
      setZoomRange({ startIndex: start, endIndex: end });
    }
  };

  // Zoom In / Zoom Out controls
  const handleZoomIn = () => {
    const { startIndex, endIndex } = zoomRange;
    const span = endIndex - startIndex;
    if (span <= 5) return;
    const delta = Math.max(1, Math.floor(span * 0.15));
    setActivePreset('custom');
    setZoomRange({
      startIndex: Math.min(endIndex - 4, startIndex + delta),
      endIndex: Math.max(startIndex + 4, endIndex - delta),
    });
  };

  const handleZoomOut = () => {
    const { startIndex, endIndex } = zoomRange;
    const total = allChartData.length;
    const span = endIndex - startIndex;
    const delta = Math.max(1, Math.floor(span * 0.2));
    setActivePreset('custom');
    setZoomRange({
      startIndex: Math.max(0, startIndex - delta),
      endIndex: Math.min(total - 1, endIndex + delta),
    });
  };

  const handlePan = (direction: 'left' | 'right') => {
    const { startIndex, endIndex } = zoomRange;
    const total = allChartData.length;
    const span = endIndex - startIndex;
    const shift = Math.max(1, Math.floor(span * 0.25));
    setActivePreset('custom');

    if (direction === 'left') {
      const newStart = Math.max(0, startIndex - shift);
      const newEnd = newStart + span;
      setZoomRange({ startIndex: newStart, endIndex: Math.min(total - 1, newEnd) });
    } else {
      const newEnd = Math.min(total - 1, endIndex + shift);
      const newStart = Math.max(0, newEnd - span);
      setZoomRange({ startIndex: newStart, endIndex: newEnd });
    }
  };

  // Currently visible points slice
  const visiblePoints = useMemo(() => {
    const start = Math.max(0, Math.min(zoomRange.startIndex, allChartData.length - 1));
    const end = Math.min(allChartData.length - 1, Math.max(zoomRange.endIndex, start));
    return allChartData.slice(start, end + 1);
  }, [allChartData, zoomRange]);

  // Real data points within visible range
  const visibleRealPoints = useMemo(() => {
    return visiblePoints.filter((p) => p.realElo !== null);
  }, [visiblePoints]);

  // Dynamic Y-axis scale based on data, account Elo range, superposed cadences & optional Problèmes overlay
  const { yMin, yMax, yTicks } = useMemo(() => {
    const elos = visibleRealPoints.map((p) => p.realElo!);
    const puzzleVals = showPuzzlesLine
      ? visiblePoints.map((p) => p.puzzlesElo).filter((v): v is number => v !== null)
      : [];
    const rapidVals = overlayModes.rapid
      ? visiblePoints.map((p) => p.rapidElo).filter((v): v is number => v !== null)
      : [];
    const blitzVals = overlayModes.blitz
      ? visiblePoints.map((p) => p.blitzElo).filter((v): v is number => v !== null)
      : [];
    const bulletVals = overlayModes.bullet
      ? visiblePoints.map((p) => p.bulletElo).filter((v): v is number => v !== null)
      : [];
    const targetVals = visiblePoints.map((p) => p.targetElo);
    const minRating = Math.min(
      effectiveStartElo,
      ...elos,
      ...puzzleVals,
      ...rapidVals,
      ...blitzVals,
      ...bulletVals,
      ...targetVals
    );
    const maxRating = Math.max(
      targetElo,
      ...elos,
      ...puzzleVals,
      ...rapidVals,
      ...blitzVals,
      ...bulletVals
    );

    const calcYMin = Math.floor((minRating - 50) / 100) * 100;
    const calcYMax = Math.ceil((maxRating + 50) / 100) * 100;

    const step = calcYMax - calcYMin > 1000 ? 200 : 100;
    const ticks: number[] = [];
    for (let y = calcYMin; y <= calcYMax; y += step) {
      ticks.push(y);
    }
    return { yMin: calcYMin, yMax: calcYMax, yTicks: ticks };
  }, [
    visibleRealPoints,
    visiblePoints,
    effectiveStartElo,
    targetElo,
    showPuzzlesLine,
    overlayModes.rapid,
    overlayModes.blitz,
    overlayModes.bullet,
  ]);

  // Visible XAxis ticks
  const visibleTickKeys = useMemo(() => {
    const count = visiblePoints.length;
    let step = 1;
    if (count > 300) step = 60;
    else if (count > 120) step = 30;
    else if (count > 50) step = 14;
    else if (count > 20) step = 5;
    else if (count > 10) step = 2;
    else step = 1;

    const ticks: string[] = [];
    visiblePoints.forEach((p, idx) => {
      if (idx % step === 0 || idx === visiblePoints.length - 1) {
        ticks.push(p.dayKey);
      }
    });
    return ticks;
  }, [visiblePoints]);

  // 4. Analytics KPIs for visible range
  const rangeKpis = useMemo(() => {
    if (visibleRealPoints.length === 0) {
      return {
        netDelta: 0,
        dailyRate: 0,
        peak: currentRealElo,
        trough: currentRealElo,
        playedDays: 0,
        carryoverDays: 0,
        avgDiff: 0,
      };
    }

    const first = visibleRealPoints[0].realElo!;
    const last = visibleRealPoints[visibleRealPoints.length - 1].realElo!;
    const netDelta = last - first;

    const daysCount = Math.max(1, visibleRealPoints.length);
    const dailyRate = Math.round((netDelta / daysCount) * 100) / 100;

    const eloValues = visibleRealPoints.map((p) => p.realElo!);
    const peak = Math.max(...eloValues);
    const trough = Math.min(...eloValues);

    const playedDays = visibleRealPoints.filter((p) => p.isDirectSync).length;
    const carryoverDays = visibleRealPoints.filter((p) => p.isCarryOver).length;

    const diffSum = visibleRealPoints.reduce((acc, p) => acc + (p.diff ?? 0), 0);
    const avgDiff = Math.round((diffSum / daysCount) * 10) / 10;

    return {
      netDelta,
      dailyRate,
      peak,
      trough,
      playedDays,
      carryoverDays,
      avgDiff,
    };
  }, [visibleRealPoints, currentRealElo]);

  // Projected Finish based on rate
  const projectionInfo = useMemo(() => {
    const pointsRemaining = Math.max(0, targetElo - currentRealElo);
    const msRemaining = Math.max(0, projectEndTime - todayObj.getTime());
    const daysRemaining = Math.max(1, Math.ceil(msRemaining / 86400000));

    const requiredRatePerDay = Math.round((pointsRemaining / daysRemaining) * 100) / 100;
    const requiredRatePerWeek = Math.round(requiredRatePerDay * 7 * 10) / 10;

    // Projected date if current pace continues (using 30-day pace or min positive pace)
    const effectivePace = rangeKpis.dailyRate > 0.05 ? rangeKpis.dailyRate : 0.8;
    const projectedDaysToGoal = Math.ceil(pointsRemaining / effectivePace);
    const projectedDate = new Date(todayObj.getTime() + projectedDaysToGoal * 86400000);

    return {
      pointsRemaining,
      daysRemaining,
      requiredRatePerDay,
      requiredRatePerWeek,
      projectedDateStr: projectedDate.toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    };
  }, [targetElo, currentRealElo, projectEndTime, todayObj, rangeKpis.dailyRate]);

  // 5. Table rows for the Daily Log Table
  const tableRows = useMemo(() => {
    let rows = [...visibleRealPoints].reverse(); // newest first

    if (tableFilter === 'played') {
      rows = rows.filter((r) => r.isDirectSync);
    } else if (tableFilter === 'carryover') {
      rows = rows.filter((r) => r.isCarryOver);
    } else if (tableFilter === 'ahead') {
      rows = rows.filter((r) => r.diff !== null && r.diff >= 0);
    } else if (tableFilter === 'behind') {
      rows = rows.filter((r) => r.diff !== null && r.diff < 0);
    }

    if (tableSearch.trim()) {
      const q = tableSearch.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.dayKey.toLowerCase().includes(q) ||
          r.dateLabel.toLowerCase().includes(q) ||
          (r.mode && r.mode.toLowerCase().includes(q))
      );
    }

    return rows;
  }, [visibleRealPoints, tableFilter, tableSearch]);

  const totalPages = Math.max(1, Math.ceil(tableRows.length / pageSize));
  const paginatedRows = useMemo(() => {
    const start = (tablePage - 1) * pageSize;
    return tableRows.slice(start, start + pageSize);
  }, [tableRows, tablePage]);

  // CSV Export handler
  const handleExportCsv = () => {
    const headers = ['Date', 'Elo', 'Variation_Jour', 'Type', 'Cible_Theorique', 'Ecart_Cible', 'Cadence', 'Problemes_Hors_Cadence'];
    const lines = visibleRealPoints.map((p) => [
      p.dayKey,
      p.realElo,
      p.dailyDelta !== null ? p.dailyDelta : 0,
      p.isDirectSync ? 'Synchronisation réelle' : 'Report plateau (maintien)',
      p.targetElo,
      p.diff,
      p.mode || 'N/A',
      p.puzzlesElo ?? '',
    ]);
    const csvContent = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `roadto2000_historique_${formatDateToKey(new Date())}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const ctxCallbacksRef = React.useRef({
    resetZoom: () => applyPreset('full'),
    exportCsv: handleExportCsv,
  });
  ctxCallbacksRef.current = {
    resetZoom: () => applyPreset('full'),
    exportCsv: handleExportCsv,
  };

  React.useEffect(() => {
    const onCtxAction = (e: Event) => {
      const detail = (e as CustomEvent<ContextActionDetail>).detail;
      if (!detail) return;
      if (detail.type === 'charts:toggle-puzzles') {
        setShowPuzzlesLine((v) => !v);
      } else if (detail.type === 'charts:toggle-target') {
        setShowTargetLine((v) => !v);
      } else if (detail.type === 'charts:toggle-grid') {
        setShowGrid((v) => !v);
      } else if (detail.type === 'charts:reset-zoom') {
        ctxCallbacksRef.current.resetZoom();
      } else if (detail.type === 'charts:export-csv') {
        ctxCallbacksRef.current.exportCsv();
      }
    };
    window.addEventListener(CONTEXT_ACTION_EVENT, onCtxAction);
    return () => window.removeEventListener(CONTEXT_ACTION_EVENT, onCtxAction);
  }, []);

  // Custom Recharts Tooltip
  const CustomTooltip = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null;

    const pt = payload[0]?.payload as ChartPoint;
    const realItem = payload.find((p: any) => p.dataKey === 'realElo');
    const targetItem = payload.find((p: any) => p.dataKey === 'targetElo');

    const realVal = realItem?.value;
    const targetVal = targetItem?.value;
    const diff = realVal !== undefined && realVal !== null ? Math.round(realVal - targetVal) : null;

    const fullDate = new Date(pt.timestamp).toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    return (
      <div
        style={{ backgroundColor: colors.bgCard }}
        className="rounded-xl sm:rounded-2xl border border-white/[0.1] bg-[#0e131d] p-2.5 sm:p-4 text-[11px] sm:text-xs shadow-2xl space-y-1.5 sm:space-y-3 min-w-[180px] max-w-[230px] sm:min-w-[260px] sm:max-w-none pointer-events-none"
      >
        {/* Header with date and status badge */}
        <div className="font-bold text-white capitalize border-b border-white/[0.08] pb-1.5 sm:pb-2 flex items-center justify-between gap-2">
          <span className="truncate">{fullDate}</span>
          <span
            className={`text-[9px] sm:text-[10px] font-mono font-bold px-1.5 sm:px-2 py-0.5 rounded border shrink-0 ${
              pt.isDirectSync
                ? 'bg-sky-400/15 text-sky-300 border-sky-400/30'
                : 'bg-[#080b11] text-slate-400 border-white/[0.1]'
            }`}
          >
            {pt.isDirectSync ? `${pt.mode || ''}` : 'Maintien'}
          </span>
        </div>

        {/* Ratings details */}
        <div className="space-y-2 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400 flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: isLightTheme ? '#0f172a' : colors.chartTargetColor }}
              />
              <span>Cible Théorique :</span>
            </span>
            <span className="font-bold text-white">{targetVal} Elo</span>
          </div>

          {realVal !== undefined && realVal !== null ? (
            <>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: colors.chartRealColor }}
                  />
                  <span>Votre Classement :</span>
                </span>
                <span className="font-bold" style={{ color: colors.chartRealColor }}>
                  {realVal} Elo
                </span>
              </div>

              {pt.dailyDelta !== null && pt.dailyDelta !== 0 && (
                <div className="flex items-center justify-between gap-4 text-[11px]">
                  <span className="text-slate-400">Évolution du jour :</span>
                  <span
                    className={`font-bold ${
                      pt.dailyDelta > 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {pt.dailyDelta > 0 ? `+${pt.dailyDelta} pts` : `${pt.dailyDelta} pts`}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-white/[0.08]">
                <span className="text-slate-400">Écart à la cible :</span>
                <span
                  className={`font-bold flex items-center gap-1 ${
                    diff !== null && diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {diff !== null && diff >= 0 ? (
                    <>
                      <TrendingUp className="h-3 w-3" />
                      <span>+{diff} pts (En Avance)</span>
                    </>
                  ) : (
                    <>
                      <TrendingDown className="h-3 w-3" />
                      <span>{diff} pts (En Retard)</span>
                    </>
                  )}
                </span>
              </div>
            </>
          ) : (
            <div className="pt-1 border-t border-white/[0.08] text-[11px] text-slate-400 italic">
              Projection future vers l&apos;objectif {targetElo} Elo
            </div>
          )}

          {showPuzzlesLine && pt.puzzlesElo !== null && (
            <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-white/[0.08]">
              <span className="text-slate-400 flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: colors.chartPuzzlesColor }}
                />
                <span>Problèmes (hors cadence) :</span>
              </span>
              <span className="font-bold" style={{ color: colors.chartPuzzlesColor }}>
                {pt.puzzlesElo}
              </span>
            </div>
          )}

          {hasAnyOverlay && (pt.rapidElo !== null || pt.blitzElo !== null || pt.bulletElo !== null) && (
            <div className="space-y-1 pt-1.5 border-t border-white/[0.08]">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-sans">
                Cadences superposées
              </div>
              {overlayModes.rapid && pt.rapidElo !== null && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#10b981]" />
                    <span>Rapide :</span>
                  </span>
                  <span className="font-bold text-[#10b981]">{pt.rapidElo}</span>
                </div>
              )}
              {overlayModes.blitz && pt.blitzElo !== null && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#facc15]" />
                    <span>Blitz :</span>
                  </span>
                  <span className="font-bold text-[#facc15]">{pt.blitzElo}</span>
                </div>
              )}
              {overlayModes.bullet && pt.bulletElo !== null && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#f43f5e]" />
                    <span>Bullet :</span>
                  </span>
                  <span className="font-bold text-[#f43f5e]">{pt.bulletElo}</span>
                </div>
              )}
            </div>
          )}

          {/* Special advance or delay milestone callout on tooltip */}
          {pt.dayKey === advanceMetric.equivalentDateKey && (
            <div className="pt-2 border-t border-white/[0.08]">
              {advanceMetric.isAhead ? (
                <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/35 p-2 text-[10px] text-emerald-400 font-semibold flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 flex-shrink-0" />
                  <span>Objectif théorique atteint en avance (+{advanceMetric.advanceDays} j)</span>
                </div>
              ) : advanceMetric.isBehind ? (
                <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-2 text-[10px] text-rose-400 font-semibold flex items-center gap-1.5">
                  <TrendingDown className="h-3.5 w-3.5 flex-shrink-0" />
                  <span>Niveau théorique équivalent en retard ({advanceMetric.advanceDays} j)</span>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* 1. TOP HEADER & MAIN STATUS ROW */}
      <div
        style={{ backgroundColor: colors.bgCard }}
        className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 sm:gap-4 bg-[#0e131d] border border-white/[0.08] p-3.5 sm:p-5 rounded-2xl"
      >
        <div className="hidden sm:block">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <h2 className="text-sm sm:text-lg font-bold text-white flex items-center gap-1.5 sm:gap-2">
              <Compass className="h-4 w-4 sm:h-5 sm:w-5 text-sky-400" />
              <span>Trajectoire Échiquéenne Complète</span>
            </h2>
            <span className="text-[11px] font-mono text-slate-400 hidden sm:inline-block">
              · Source : Journal ({dailyRecordsMap.size} relevés)
            </span>
            <span className="text-[11px] font-mono text-slate-500 hidden md:inline-block">
              · 1 point / jour + report plateau
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 hidden sm:block">
            Alimenté en direct par le Journal Des Synchronisations Quotidiennes. Chaque journée sans relevé conserve votre classement précédent.
          </p>
        </div>

        {/* Primary Status Chips */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
          <div className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-[#080b11] border border-white/[0.08] text-[11px] sm:text-xs font-mono tabular-nums">
            <span className="text-slate-400">Actuel :</span>
            <span className="font-bold text-sky-400">{currentRealElo} Elo</span>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-[#080b11] border border-white/[0.08] text-[11px] sm:text-xs font-mono tabular-nums">
            <span className="text-slate-400">Cible :</span>
            <span className="font-bold text-white">{targetToday} Elo</span>
          </div>

          {currentPuzzlesElo !== null && (
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-400/30 text-[11px] sm:text-xs font-mono tabular-nums"
              title="Score Problèmes (Tactique) — affiché dans le graphique uniquement, hors cadence"
            >
              <Puzzle className="h-3 w-3 text-indigo-400" />
              <span className="text-indigo-300/85">Problèmes :</span>
              <span className="font-bold text-indigo-300">{currentPuzzlesElo}</span>
            </div>
          )}

          <div
            className={`flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border tabular-nums ${
              diffVsTarget >= 0
                ? 'bg-emerald-500/12 text-emerald-400 border-emerald-500/30'
                : 'bg-rose-500/12 text-rose-400 border-rose-500/30'
            }`}
          >
            {diffVsTarget >= 0 ? (
              <>
                <TrendingUp className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                <span>+{diffVsTarget} pts (Avance)</span>
              </>
            ) : (
              <>
                <TrendingDown className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                <span>{diffVsTarget} pts (Retard)</span>
              </>
            )}
          </div>

          {advanceMetric.isAhead && (
            <div className="flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-emerald-500/12 text-emerald-400 border border-emerald-500/30 text-[11px] sm:text-xs font-semibold font-mono tabular-nums">
              <Zap className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-emerald-400" />
              <span>Avance : +{advanceMetric.advanceDays} j ({advanceMetric.equivalentDateLabel})</span>
            </div>
          )}
          {advanceMetric.isBehind && (
            <div className="flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-rose-500/12 text-rose-400 border border-rose-500/30 text-[11px] sm:text-xs font-semibold font-mono tabular-nums">
              <TrendingDown className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-rose-400" />
              <span>Retard : {advanceMetric.advanceDays} j ({advanceMetric.equivalentDateLabel})</span>
            </div>
          )}
        </div>
      </div>

      {/* 2. ANALYTICS RIBBON */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {/* Delta on period */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3 sm:p-3.5 space-y-1">
          <div className="text-[10px] uppercase font-semibold text-slate-400 flex items-center justify-between">
            <span>Évolution</span>
            <Activity className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums">
            <span
              className={
                rangeKpis.netDelta > 0
                  ? 'text-emerald-400'
                  : rangeKpis.netDelta < 0
                  ? 'text-rose-400'
                  : 'text-white'
              }
            >
              {rangeKpis.netDelta > 0 ? `+${rangeKpis.netDelta}` : rangeKpis.netDelta} pts
            </span>
          </div>
          <div className="text-[10px] text-slate-400 hidden sm:block tabular-nums">
            {rangeKpis.dailyRate > 0 ? `+${rangeKpis.dailyRate}` : rangeKpis.dailyRate} Elo/j. moy.
          </div>
        </div>

        {/* Period Peak */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3 sm:p-3.5 space-y-1 hidden sm:block">
          <div className="text-[10px] uppercase font-semibold text-slate-400 flex items-center justify-between">
            <span>Sommet Période</span>
            <Trophy className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-sky-400">
            {rangeKpis.peak} Elo
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            Plancher : {rangeKpis.trough} Elo
          </div>
        </div>

        {/* Activity & Regularity */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3 sm:p-3.5 space-y-1 hidden sm:block">
          <div className="text-[10px] uppercase font-semibold text-slate-400 flex items-center justify-between">
            <span>Activité Jouée</span>
            <Flame className="h-3.5 w-3.5 text-indigo-400" />
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-white">
            {rangeKpis.playedDays} j.
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            {rangeKpis.carryoverDays} j. maintien
          </div>
        </div>

        {/* Average difference vs Target */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3 sm:p-3.5 space-y-1 hidden sm:block">
          <div className="text-[10px] uppercase font-semibold text-slate-400 flex items-center justify-between">
            <span>Écart Moyen</span>
            <Target className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div
            className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
              rangeKpis.avgDiff >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {rangeKpis.avgDiff >= 0 ? `+${rangeKpis.avgDiff}` : rangeKpis.avgDiff} pts
          </div>
          <div className="text-[10px] text-slate-400">
            Face à la cible
          </div>
        </div>

        {/* Required Pace for 2000 */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3 sm:p-3.5 space-y-1 hidden sm:block">
          <div className="text-[10px] uppercase font-semibold text-slate-400 flex items-center justify-between">
            <span>Rythme Requis</span>
            <Zap className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-sky-400">
            +{projectionInfo.requiredRatePerWeek} pts/sem.
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            {projectionInfo.pointsRemaining} pts restants
          </div>
        </div>

        {/* Projected Completion Date */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3 sm:p-3.5 space-y-1">
          <div className="text-[10px] uppercase font-semibold text-slate-400 flex items-center justify-between">
            <span>Projection 2000</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="text-xs sm:text-sm font-bold font-mono text-white truncate pt-0.5">
            {projectionInfo.projectedDateStr}
          </div>
          <div className="text-[10px] text-slate-400 hidden sm:block">
            Au rythme observé
          </div>
        </div>
      </div>

      {/* Advance / Retard Calendar Alert Banner */}
      {advanceMetric.isAhead && (
        <div className="hidden sm:flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-500/10 border border-emerald-500/30 p-3 sm:p-4 rounded-2xl">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="p-2 sm:p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400 flex-shrink-0">
              <Zap className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div>
              <div className="text-xs font-bold text-white flex flex-wrap items-center gap-1.5">
                <span>Avance Validée</span>
                <span className="text-[10px] font-mono text-emerald-400 font-semibold">
                  · +{advanceMetric.advanceDays} jours d&apos;avance
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
                Votre Elo actuel de <strong className="text-sky-400">{currentRealElo}</strong> correspond à la cible du <strong className="text-emerald-400">{advanceMetric.equivalentDateLabel}</strong>.
              </p>
            </div>
          </div>
          {markerIndex >= 0 && (
            <button
              onClick={handleFocusMarker}
              className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-emerald-400 text-[#080b11] font-bold text-xs hover:bg-emerald-300 transition-all flex items-center justify-center gap-1.5 flex-shrink-0 min-h-[38px]"
              title="Centrer le graphique sur la barre d'avance"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Centrer sur la barre</span>
            </button>
          )}
        </div>
      )}

      {advanceMetric.isBehind && (
        <div className="hidden sm:flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-rose-500/10 border border-rose-500/30 p-3 sm:p-4 rounded-2xl">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="p-2 sm:p-2.5 rounded-xl bg-rose-500/15 text-rose-400 flex-shrink-0">
              <TrendingDown className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div>
              <div className="text-xs font-bold text-white flex flex-wrap items-center gap-1.5">
                <span>Retard Constaté</span>
                <span className="text-[10px] font-mono text-rose-400 font-semibold">
                  · {advanceMetric.advanceDays} jours de retard
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
                Votre Elo actuel de <strong className="text-sky-400">{currentRealElo}</strong> équivaut au niveau du <strong className="text-rose-400">{advanceMetric.equivalentDateLabel}</strong>.
              </p>
            </div>
          </div>
          {markerIndex >= 0 && (
            <button
              onClick={handleFocusMarker}
              className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-rose-500 text-white font-bold text-xs hover:bg-rose-400 transition-all flex items-center justify-center gap-1.5 flex-shrink-0 min-h-[38px]"
              title="Centrer le graphique sur la barre de retard"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Centrer sur le retard</span>
            </button>
          )}
        </div>
      )}

      {/* 3. MULTI-LEVEL FILTER & ZOOM TOOLBAR */}
      <div
        style={{ backgroundColor: colors.bgCard }}
        className="bg-[#0e131d] border border-white/[0.08] p-3.5 sm:p-4 rounded-2xl space-y-3"
      >
        {/* Row 1: Mode selector + Timeframe presets */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 sm:gap-3">
          {/* Mode Selector + Non-cadence Problèmes toggle */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1 md:pb-0">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-400 mr-1 flex items-center gap-1 shrink-0">
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Cadence :</span>
            </span>
            {[
              { id: 'auto', label: 'Auto', fullLabel: `Meilleur Elo (Auto: ${autoBestMode.toUpperCase()})` },
              { id: 'blitz', label: 'Blitz', fullLabel: 'Blitz' },
              { id: 'rapid', label: 'Rapide', fullLabel: 'Rapide' },
              { id: 'bullet', label: 'Bullet', fullLabel: 'Bullet' },
            ].map((m) => (
              <button
                key={m.id}
                onClick={() => setSelectedMode(m.id as ModeFilter)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 min-h-[36px] ${
                  selectedMode === m.id
                    ? 'bg-sky-400 text-[#080b11] font-bold'
                    : 'bg-[#080b11] text-slate-300 hover:text-white border border-white/[0.08]'
                }`}
              >
                <span className="sm:hidden">{m.label}</span>
                <span className="hidden sm:inline">{m.fullLabel}</span>
              </button>
            ))}

            <span aria-hidden="true" className="h-5 w-px bg-white/[0.08] mx-1 shrink-0" />

            <button
              onClick={() => setShowPuzzlesLine(!showPuzzlesLine)}
              title="Afficher/masquer la courbe Problèmes dans le graphique (hors cadence)"
              className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 min-h-[36px] flex items-center gap-1.5 border ${
                showPuzzlesLine
                  ? 'bg-indigo-500/15 text-indigo-300 border-indigo-400/40'
                  : 'bg-[#080b11] text-slate-500 hover:text-slate-300 border-white/[0.08] line-through'
              }`}
            >
              <Puzzle className="h-3.5 w-3.5" />
              <span>Problèmes</span>
              <span className="hidden xl:inline text-[10px] font-normal text-indigo-300/75">(hors cadence)</span>
            </button>
          </div>

          {/* Quick presets */}
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-1 md:pb-0">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-400 mr-1 flex items-center gap-1 shrink-0">
              <Calendar className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Période :</span>
            </span>
            {[
              { id: 'progress', label: 'Progression', fullLabel: 'Progression Active', always: true },
              { id: 'since_start', label: 'Depuis le début', fullLabel: 'Depuis le début', always: true },
              { id: 'full', label: 'Tout', fullLabel: 'Tout le Projet', always: true },
              { id: '1year', label: '1 An', fullLabel: '1 An', always: false },
              { id: '6months', label: '6 Mois', fullLabel: '6 Mois', always: false },
              { id: '3months', label: '3 Mois', fullLabel: '3 Mois', always: false },
              { id: '30days', label: '30j', fullLabel: '30 Jours', always: true },
              { id: '14days', label: '14j', fullLabel: '14 Jours', always: false },
              { id: '7days', label: '7j', fullLabel: '7 Jours', always: true },
            ].map((p) => (
              <button
                key={p.id}
                onClick={() => applyPreset(p.id as QuickPreset)}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium transition-all shrink-0 min-h-[34px] ${
                  !p.always ? 'hidden sm:inline-block' : 'inline-block'
                } ${
                  activePreset === p.id
                    ? 'bg-sky-400/15 text-sky-300 border border-sky-400/40 font-semibold'
                    : 'bg-[#080b11] text-slate-400 hover:text-white border border-white/[0.08]'
                }`}
              >
                <span className="sm:hidden">{p.label}</span>
                <span className="hidden sm:inline">{p.fullLabel}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Row 1.5: Superpose multiple cadences simultaneously */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/[0.06]">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-400 mr-1 flex items-center gap-1 shrink-0">
              <Layers className="h-3.5 w-3.5 text-emerald-400" />
              <span>Superposer :</span>
            </span>

            <button
              type="button"
              onClick={() => setOverlayModes((prev) => ({ ...prev, rapid: !prev.rapid }))}
              className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all shrink-0 min-h-[32px] flex items-center gap-1.5 ${
                overlayModes.rapid
                  ? 'bg-[#10b981]/15 text-[#10b981] border-[#10b981]/45'
                  : 'bg-[#080b11] text-slate-400 hover:text-white border-white/[0.08]'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-[#10b981]" />
              <span>Rapide</span>
            </button>

            <button
              type="button"
              onClick={() => setOverlayModes((prev) => ({ ...prev, blitz: !prev.blitz }))}
              className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all shrink-0 min-h-[32px] flex items-center gap-1.5 ${
                overlayModes.blitz
                  ? 'bg-[#facc15]/15 text-[#facc15] border-[#facc15]/45'
                  : 'bg-[#080b11] text-slate-400 hover:text-white border-white/[0.08]'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-[#facc15]" />
              <span>Blitz</span>
            </button>

            <button
              type="button"
              onClick={() => setOverlayModes((prev) => ({ ...prev, bullet: !prev.bullet }))}
              className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all shrink-0 min-h-[32px] flex items-center gap-1.5 ${
                overlayModes.bullet
                  ? 'bg-[#f43f5e]/15 text-[#f43f5e] border-[#f43f5e]/45'
                  : 'bg-[#080b11] text-slate-400 hover:text-white border-white/[0.08]'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-[#f43f5e]" />
              <span>Bullet</span>
            </button>

            <button
              type="button"
              onClick={toggleAllOverlays}
              className={`px-2.5 py-1 rounded-xl text-xs font-bold border transition-all shrink-0 min-h-[32px] ${
                allOverlaysActive
                  ? 'bg-white/15 text-white border-white/30'
                  : 'bg-[#080b11] text-sky-300 hover:bg-sky-400/15 border-sky-400/35'
              }`}
            >
              {allOverlaysActive ? 'Tout masquer' : 'Tout superposer'}
            </button>
          </div>
          {hasAnyOverlay && (
            <span className="text-[10px] font-mono text-slate-400 hidden lg:inline">
              Comparaison multi-cadences active sur le graphique
            </span>
          )}
        </div>

        {/* Row 2: Zoom controls (+, -, Pan, Reset) + Visual Layers Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 pt-2.5 sm:pt-3 border-t border-white/[0.08]">
          {/* Zoom Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-400 mr-0.5 flex items-center gap-1">
              <ZoomIn className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Zoom :</span>
            </span>

            <button
              onClick={() => handlePan('left')}
              className="px-2 sm:px-2.5 py-1 rounded-lg bg-[#080b11] border border-white/[0.08] text-slate-300 hover:text-white text-xs font-semibold transition-all flex items-center gap-0.5 min-h-[34px]"
              title="Décaler vers le passé"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Passé</span>
            </button>

            <button
              onClick={handleZoomIn}
              className="px-2 sm:px-2.5 py-1 rounded-lg bg-[#080b11] border border-white/[0.08] text-slate-200 hover:text-white hover:border-sky-400/50 text-xs font-semibold transition-all flex items-center gap-0.5 min-h-[34px]"
              title="Zoomer (+)"
            >
              <ZoomIn className="h-3.5 w-3.5 text-sky-400" />
              <span>+</span>
            </button>

            <button
              onClick={handleZoomOut}
              className="px-2 sm:px-2.5 py-1 rounded-lg bg-[#080b11] border border-white/[0.08] text-slate-200 hover:text-white hover:border-sky-400/50 text-xs font-semibold transition-all flex items-center gap-0.5 min-h-[34px]"
              title="Dézoomer (-)"
            >
              <ZoomOut className="h-3.5 w-3.5 text-sky-400" />
              <span>-</span>
            </button>

            <button
              onClick={() => handlePan('right')}
              className="px-2 sm:px-2.5 py-1 rounded-lg bg-[#080b11] border border-white/[0.08] text-slate-300 hover:text-white text-xs font-semibold transition-all flex items-center gap-0.5 min-h-[34px]"
              title="Décaler vers le futur"
            >
              <span className="hidden sm:inline">Futur</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => applyPreset('full')}
              className="px-2 sm:px-2.5 py-1 rounded-lg bg-[#080b11] border border-white/[0.1] text-slate-400 hover:text-white text-xs font-medium transition-all min-h-[34px]"
              title="Réinitialiser le zoom"
            >
              Reset
            </button>

            {markerIndex >= 0 && (
              advanceMetric.isAhead ? (
                <button
                  onClick={handleFocusMarker}
                  className="px-2 sm:px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold transition-all flex items-center gap-1 min-h-[34px]"
                  title="Centrer la vue sur votre date d'avance"
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>Avance (+{advanceMetric.advanceDays}j)</span>
                </button>
              ) : advanceMetric.isBehind ? (
                <button
                  onClick={handleFocusMarker}
                  className="px-2 sm:px-2.5 py-1 rounded-lg bg-rose-500/12 border border-rose-500/35 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold transition-all flex items-center gap-1 min-h-[34px]"
                  title="Centrer la vue sur votre date de retard"
                >
                  <TrendingDown className="h-3.5 w-3.5" />
                  <span>Retard ({advanceMetric.advanceDays}j)</span>
                </button>
              ) : null
            )}

            <span className="text-[11px] font-mono text-slate-400 ml-2 hidden lg:inline-block tabular-nums">
              {visiblePoints.length} jours ({visiblePoints[0]?.dateLabel} → {visiblePoints[visiblePoints.length - 1]?.dateLabel})
            </span>
          </div>

          {/* Visual Layer Toggles */}
          <div className="hidden sm:flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-400 mr-0.5 flex items-center gap-1">
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Couches :</span>
            </span>

            <button
              onClick={() => setShowAdvanceMarker(!showAdvanceMarker)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-all min-h-[32px] ${
                showAdvanceMarker
                  ? advanceMetric.isAhead
                    ? 'bg-emerald-500/12 text-emerald-400 border-emerald-500/35 font-semibold'
                    : 'bg-rose-500/12 text-rose-400 border-rose-500/35 font-semibold'
                  : 'bg-[#080b11] text-slate-500 border-white/[0.08] line-through'
              }`}
              title="Afficher/masquer la barre verticale d'avance ou de retard calendrier"
            >
              {advanceMetric.isAhead ? 'Barre Avance' : 'Barre Retard'}
            </button>

            <button
              onClick={() => setShowTargetLine(!showTargetLine)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-all min-h-[32px] ${
                showTargetLine
                  ? 'bg-white/10 text-white border-white/25'
                  : 'bg-[#080b11] text-slate-500 border-white/[0.08] line-through'
              }`}
            >
              Cible
            </button>

            <button
              onClick={() => setShowGrid(!showGrid)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-all min-h-[32px] ${
                showGrid
                  ? 'bg-white/[0.08] text-white border-white/[0.14]'
                  : 'bg-[#080b11] text-slate-500 border-white/[0.08]'
              }`}
            >
              Grille
            </button>

            <button
              onClick={() => setShowAreaGlow(!showAreaGlow)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-all min-h-[32px] hidden sm:inline-block ${
                showAreaGlow
                  ? 'bg-sky-400/12 text-sky-300 border-sky-400/35'
                  : 'bg-[#080b11] text-slate-500 border-white/[0.08] line-through'
              }`}
            >
              Lueur
            </button>

            <button
              onClick={() => setShowPuzzlesLine(!showPuzzlesLine)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-all min-h-[32px] ${
                showPuzzlesLine
                  ? 'bg-indigo-500/15 text-indigo-300 border-indigo-400/40 font-semibold'
                  : 'bg-[#080b11] text-slate-500 border-white/[0.08] line-through'
              }`}
              title="Courbe Problèmes (hors cadence)"
            >
              Problèmes
            </button>

            <button
              onClick={() => setShowBrush(!showBrush)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-all min-h-[32px] hidden md:inline-block ${
                showBrush
                  ? 'bg-white/[0.08] text-white border-white/[0.14]'
                  : 'bg-[#080b11] text-slate-500 border-white/[0.08]'
              }`}
            >
              Slider
            </button>
          </div>
        </div>
      </div>

      {/* 4. MAIN RECHARTS COMPOSED CHART WITH BRUSH ZOOM */}
      <div
        data-ctx-zone="chart-canvas"
        style={{ backgroundColor: colors.bgCard }}
        className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3 sm:p-5 space-y-3 sm:space-y-4"
      >
        {/* Chart Title & Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 pb-2.5 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors.chartRealColor }} />
            <span className="text-[11px] sm:text-xs font-semibold text-white uppercase tracking-wider">
              Graphique Dynamique
            </span>
            <span className="text-[10px] font-mono text-slate-400 bg-[#080b11] px-2 py-0.5 rounded border border-white/[0.08] hidden sm:inline-block">
              Glissez le curseur en bas pour naviguer
            </span>
          </div>

          {/* Color Legend */}
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-4 text-[11px] sm:text-xs font-mono tabular-nums">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span
                className="h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full"
                style={{ backgroundColor: colors.chartRealColor }}
              />
              <span className="font-semibold" style={{ color: colors.chartRealColor }}>
                Elo Réel
              </span>
            </div>
            {showPuzzlesLine && currentPuzzlesElo !== null && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span
                  className="h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full"
                  style={{ backgroundColor: colors.chartPuzzlesColor }}
                />
                <span className="font-semibold" style={{ color: colors.chartPuzzlesColor }}>
                  Problèmes (hors cadence)
                </span>
              </div>
            )}
            {overlayModes.rapid && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full bg-[#10b981]" />
                <span className="font-semibold text-[#10b981]">Rapide</span>
              </div>
            )}
            {overlayModes.blitz && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full bg-[#facc15]" />
                <span className="font-semibold text-[#facc15]">Blitz</span>
              </div>
            )}
            {overlayModes.bullet && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full bg-[#f43f5e]" />
                <span className="font-semibold text-[#f43f5e]">Bullet</span>
              </div>
            )}
            {showTargetLine && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span
                  className="h-1 sm:h-1.5 w-4 sm:w-5 border-b-2 border-dashed"
                  style={{ borderColor: isLightTheme ? '#0f172a' : colors.chartTargetColor }}
                />
                <span className="text-slate-200">Cible Linéaire</span>
              </div>
            )}
            {showAdvanceMarker && (
              advanceMetric.isAhead ? (
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span
                    className="h-1.5 sm:h-2 w-3 sm:w-4 border-b-2 border-dashed"
                    style={{ borderColor: colors.chartAheadColor }}
                  />
                  <span className="font-semibold" style={{ color: colors.chartAheadColor }}>
                    Avance (+{advanceMetric.advanceDays} j)
                  </span>
                </div>
              ) : advanceMetric.isBehind ? (
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span
                    className="h-1.5 sm:h-2 w-3 sm:w-4 border-b-2 border-dashed"
                    style={{ borderColor: colors.chartBehindColor }}
                  />
                  <span className="font-semibold" style={{ color: colors.chartBehindColor }}>
                    Retard ({advanceMetric.advanceDays} j)
                  </span>
                </div>
              ) : null
            )}
          </div>
        </div>

        {/* Recharts Canvas - Touch optimized height, safe Brush margins & zero clipping */}
        <div className="h-[295px] sm:h-[430px] lg:h-[480px] w-full touch-pan-y select-none">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={visiblePoints}
              margin={{ top: 15, right: 16, left: 2, bottom: showBrush ? 20 : 16 }}
            >
              <defs>
                {/* Glow gradient under real Elo */}
                <linearGradient id="eloGlow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={colors.chartRealColor} stopOpacity={0.22} />
                  <stop offset="60%" stopColor={colors.chartRealColor} stopOpacity={0.05} />
                  <stop offset="100%" stopColor={colors.chartRealColor} stopOpacity={0.0} />
                </linearGradient>
              </defs>

              {/* Grid */}
              {showGrid && (
                <CartesianGrid
                  stroke={isLightTheme ? '#e2e8f0' : colors.chartGridColor}
                  strokeDasharray="3 3"
                  vertical={false}
                />
              )}

              {/* X Axis */}
              <XAxis
                dataKey="dayKey"
                ticks={visibleTickKeys}
                tickFormatter={(key: string) => {
                  const [y, m, d] = key.split('-').map(Number);
                  const dt = new Date(y, m - 1, d);
                  return dt.toLocaleDateString('fr-FR', {
                    day: 'numeric',
                    month: 'short',
                  });
                }}
                stroke="#64748b"
                tick={{ fill: isLightTheme ? '#475569' : '#94a3b8', fontSize: 10, fontFamily: 'monospace' }}
                tickLine={{ stroke: isLightTheme ? '#cbd5e1' : '#334155' }}
                dy={6}
              />

              {/* Y Axis */}
              <YAxis
                domain={[yMin, yMax]}
                ticks={yTicks}
                width={36}
                stroke="#64748b"
                tick={{ fill: isLightTheme ? '#475569' : '#94a3b8', fontSize: 10, fontFamily: 'monospace' }}
                tickLine={{ stroke: isLightTheme ? '#cbd5e1' : '#334155' }}
                dx={-2}
              />

              {/* Reference line for Today */}
              {showTodayMarker && visiblePoints.some((p) => p.dayKey === todayKey) && (
                <ReferenceLine
                  x={todayKey}
                  stroke={isLightTheme ? '#0284c7' : colors.chartRealColor}
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: "Aujourd'hui",
                    fill: isLightTheme ? '#0284c7' : colors.chartRealColor,
                    fontSize: 10,
                    position: 'insideTopRight',
                    fontWeight: 'bold',
                  }}
                />
              )}

              {/* Vertical Reference Line: Ahead (Green) or Behind (Red) target date */}
              {showAdvanceMarker && visiblePoints.some((p) => p.dayKey === advanceMetric.equivalentDateKey) && (
                advanceMetric.isAhead ? (
                  <ReferenceLine
                    x={advanceMetric.equivalentDateKey}
                    stroke={colors.chartAheadColor}
                    strokeDasharray="4 4"
                    strokeWidth={2.5}
                    label={{
                      value: `Avance +${advanceMetric.advanceDays} j (${advanceMetric.equivalentDateLabel})`,
                      fill: isLightTheme ? '#059669' : colors.chartAheadColor,
                      fontSize: 10,
                      fontWeight: 'bold',
                      position: 'insideTopLeft',
                    }}
                  />
                ) : advanceMetric.isBehind ? (
                  <ReferenceLine
                    x={advanceMetric.equivalentDateKey}
                    stroke={colors.chartBehindColor}
                    strokeDasharray="4 4"
                    strokeWidth={2.5}
                    label={{
                      value: `Retard ${advanceMetric.advanceDays} j (${advanceMetric.equivalentDateLabel})`,
                      fill: isLightTheme ? '#dc2626' : colors.chartBehindColor,
                      fontSize: 10,
                      fontWeight: 'bold',
                      position: 'insideTopRight',
                    }}
                  />
                ) : null
              )}

              {/* Departure Line */}
              <ReferenceLine
                y={effectiveStartElo}
                stroke={isLightTheme ? '#0f172a' : colors.chartTargetColor}
                strokeDasharray="4 4"
                strokeOpacity={isLightTheme ? 0.35 : 0.35}
                label={{
                  value: `Départ ${effectiveStartElo} Elo`,
                  fill: isLightTheme ? '#0f172a' : '#e2e8f0',
                  fontSize: 10,
                  position: 'insideTopLeft',
                }}
              />

              {/* Target 2000 Line */}
              <ReferenceLine
                y={targetElo}
                stroke={isLightTheme ? '#0284c7' : colors.chartRealColor}
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: `Objectif ${targetElo} Elo`,
                  fill: isLightTheme ? '#0284c7' : colors.chartRealColor,
                  fontSize: 10,
                  fontWeight: 'bold',
                  position: 'insideTopLeft',
                }}
              />

              {/* Intermediate Milestones (configurable step) */}
              {showMilestonesLines &&
                generateEloStepMilestones(
                  effectiveStartElo,
                  targetElo,
                  safeMilestoneStep,
                  12
                ).map((m) => (
                  <ReferenceLine
                    key={m}
                    y={m}
                    stroke={isLightTheme ? '#cbd5e1' : colors.chartGridColor}
                    strokeDasharray="2 4"
                    label={{
                      value: `${m}`,
                      fill: '#64748b',
                      fontSize: 9,
                      position: 'insideBottomRight',
                    }}
                  />
                ))}

              <Tooltip
                content={<CustomTooltip />}
                allowEscapeViewBox={{ x: false, y: false }}
                wrapperStyle={{ zIndex: 30, pointerEvents: 'none' }}
              />

              {/* Subtle Gradient Glow under the real line */}
              {showAreaGlow && (
                <Area
                  type="monotone"
                  dataKey="realElo"
                  fill="url(#eloGlow)"
                  stroke="none"
                  isAnimationActive={false}
                />
              )}

              {/* Target Theoretical Line (Straight diagonal line) */}
              {showTargetLine && (
                <Line
                  type="linear"
                  dataKey="targetElo"
                  name="Cible Théorique"
                  stroke={isLightTheme ? '#0f172a' : colors.chartTargetColor}
                  strokeOpacity={isLightTheme ? 0.65 : 0.85}
                  strokeWidth={1.8}
                  strokeDasharray="6 6"
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}

              {/* Real Elo Line (With carry-over for inactive days, max 1 point per day) */}
              <Line
                type="monotone"
                dataKey="realElo"
                name="Votre Elo Réel"
                stroke={isLightTheme ? '#0284c7' : colors.chartRealColor}
                strokeWidth={2.75}
                connectNulls={true}
                /* Custom dot renderer: distinct style for direct sync vs carryover */
                dot={(props: any) => {
                  const { cx, cy, payload } = props;
                  if (payload?.realElo === null || cx === undefined || cy === undefined) {
                    return null;
                  }

                  // If user toggled off non-sync dots
                  if (!showAllDots && !payload.isDirectSync) {
                    return null;
                  }

                  const dotFill = isLightTheme ? '#0284c7' : colors.chartRealColor;
                  const dotStroke = isLightTheme ? '#ffffff' : colors.bgCard;

                  // Direct sync day: larger prominent dot
                  if (payload.isDirectSync) {
                    return (
                      <circle
                        key={`dot-sync-${cx}-${cy}`}
                        cx={cx}
                        cy={cy}
                        r={3.5}
                        fill={dotFill}
                        stroke={dotStroke}
                        strokeWidth={1.5}
                      />
                    );
                  }

                  // Carry-over day (plateau point): subtle smaller dot
                  return (
                    <circle
                      key={`dot-carry-${cx}-${cy}`}
                      cx={cx}
                      cy={cy}
                      r={2}
                      fill={dotFill}
                      fillOpacity={0.7}
                      stroke={dotStroke}
                      strokeWidth={1}
                    />
                  );
                }}
                activeDot={{
                  r: 6,
                  fill: isLightTheme ? '#0284c7' : colors.chartRealColor,
                  stroke: isLightTheme ? '#0f172a' : '#ffffff',
                  strokeWidth: 2,
                }}
                isAnimationActive={false}
              />

              {/* Optional Problèmes (Tactique) Line — strictly non-cadence overlay */}
              {showPuzzlesLine && (
                <Line
                  type="monotone"
                  dataKey="puzzlesElo"
                  name="Problèmes (hors cadence)"
                  stroke={isLightTheme ? '#4f46e5' : colors.chartPuzzlesColor}
                  strokeWidth={2.2}
                  strokeDasharray="4 3"
                  connectNulls={true}
                  dot={(props: any) => {
                    const { cx, cy, payload } = props;
                    if (payload?.puzzlesElo === null || cx === undefined || cy === undefined) {
                      return null;
                    }
                    if (!showAllDots && !payload.isDirectPuzzleSync) {
                      return null;
                    }
                    const puzFill = isLightTheme ? '#4f46e5' : colors.chartPuzzlesColor;
                    const puzStroke = isLightTheme ? '#ffffff' : colors.bgCard;
                    if (payload.isDirectPuzzleSync) {
                      return (
                        <circle
                          key={`dot-puz-${cx}-${cy}`}
                          cx={cx}
                          cy={cy}
                          r={3.5}
                          fill={puzFill}
                          stroke={puzStroke}
                          strokeWidth={1.5}
                        />
                      );
                    }
                    return (
                      <circle
                        key={`dot-puz-carry-${cx}-${cy}`}
                        cx={cx}
                        cy={cy}
                        r={2}
                        fill={puzFill}
                        fillOpacity={0.65}
                        stroke={puzStroke}
                        strokeWidth={1}
                      />
                    );
                  }}
                  activeDot={{
                    r: 5.5,
                    fill: isLightTheme ? '#4f46e5' : colors.chartPuzzlesColor,
                    stroke: isLightTheme ? '#0f172a' : '#ffffff',
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
              )}

              {/* Superposed Cadence Lines (Rapide / Blitz / Bullet) */}
              {overlayModes.rapid && (
                <Line
                  type="monotone"
                  dataKey="rapidElo"
                  name="Rapide"
                  stroke="#10b981"
                  strokeWidth={2}
                  connectNulls={true}
                  dot={false}
                  activeDot={{ r: 5, fill: '#10b981', stroke: '#ffffff', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}
              {overlayModes.blitz && (
                <Line
                  type="monotone"
                  dataKey="blitzElo"
                  name="Blitz"
                  stroke="#facc15"
                  strokeWidth={2}
                  connectNulls={true}
                  dot={false}
                  activeDot={{ r: 5, fill: '#facc15', stroke: '#0f172a', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}
              {overlayModes.bullet && (
                <Line
                  type="monotone"
                  dataKey="bulletElo"
                  name="Bullet"
                  stroke="#f43f5e"
                  strokeWidth={2}
                  connectNulls={true}
                  dot={false}
                  activeDot={{ r: 5, fill: '#f43f5e', stroke: '#ffffff', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}

              {/* Recharts Brush component with wide handles and safe bounds */}
              {showBrush && (
                <Brush
                  dataKey="dayKey"
                  x={40}
                  height={40}
                  travellerWidth={18}
                  padding={{ top: 4, bottom: 4, left: 4, right: 4 }}
                  stroke={isLightTheme ? '#0284c7' : colors.chartRealColor}
                  fill={isLightTheme ? '#f1f5f9' : colors.bgPrimary}
                  tickFormatter={(key: string) => {
                    const [y, m, d] = key.split('-').map(Number);
                    const dt = new Date(y, m - 1, d);
                    return dt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'numeric' });
                  }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Finger-Friendly Timeline Range Scrubber (Controls full timeline smoothly on mobile & PC) */}
        {allChartData.length > 2 && (
          <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className="text-slate-400 flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
                <span>Fenêtre :</span>
                <strong className="text-white">
                  {visiblePoints[0]?.dateLabel} → {visiblePoints[visiblePoints.length - 1]?.dateLabel}
                </strong>
              </span>
              <span className="text-sky-400 font-semibold shrink-0">
                {visiblePoints.length} j.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2.5 text-[11px] text-slate-400">
                <span className="w-12 shrink-0 font-semibold text-slate-300">Début</span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, zoomRange.endIndex - 3)}
                  value={Math.min(zoomRange.startIndex, Math.max(0, zoomRange.endIndex - 3))}
                  onChange={(e) => {
                    const nextStart = Number(e.target.value);
                    setActivePreset('custom');
                    setZoomRange((prev) => ({
                      startIndex: Math.min(nextStart, Math.max(0, prev.endIndex - 3)),
                      endIndex: prev.endIndex,
                    }));
                  }}
                  aria-label="Date de début du graphique"
                  className="flex-1 h-2.5 accent-sky-400 cursor-pointer touch-pan-x"
                />
              </label>

              <label className="flex items-center gap-2.5 text-[11px] text-slate-400">
                <span className="w-12 shrink-0 font-semibold text-slate-300">Fin</span>
                <input
                  type="range"
                  min={Math.min(allChartData.length - 1, zoomRange.startIndex + 3)}
                  max={allChartData.length - 1}
                  value={Math.max(
                    zoomRange.endIndex,
                    Math.min(allChartData.length - 1, zoomRange.startIndex + 3)
                  )}
                  onChange={(e) => {
                    const nextEnd = Number(e.target.value);
                    setActivePreset('custom');
                    setZoomRange((prev) => ({
                      startIndex: prev.startIndex,
                      endIndex: Math.max(nextEnd, Math.min(allChartData.length - 1, prev.startIndex + 3)),
                    }));
                  }}
                  aria-label="Date de fin du graphique"
                  className="flex-1 h-2.5 accent-sky-400 cursor-pointer touch-pan-x"
                />
              </label>
            </div>
          </div>
        )}

        {/* 5. STEPPER PALIERS (Dynamic tranches) */}
        <div className="pt-5 border-t border-white/[0.06]">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
            <span className="font-semibold text-white flex items-center gap-1.5">
              <Milestone className="h-4 w-4 text-sky-400" />
              <span>Paliers Du Projet Échiquéen (Tranches de {safeMilestoneStep} Elo)</span>
            </span>
            <span className="font-mono text-slate-400 text-[11px] tabular-nums">
              Échéance :{' '}
              {projectEndDate.toLocaleDateString('fr-FR', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              })}
            </span>
          </div>

          {(() => {
            const intermediateList = generateEloStepMilestones(
              effectiveStartElo,
              targetElo,
              safeMilestoneStep,
              9
            );
            const rawStepperElos = Array.from(new Set([...intermediateList, targetElo]))
              .filter((e) => e > effectiveStartElo && e <= targetElo)
              .sort((a, b) => a - b);
            const stepperElos = rawStepperElos.length > 0 ? rawStepperElos : [targetElo];
            const firstUnpassedElo = stepperElos.find((e) => currentRealElo < e) ?? null;
            const totalSpan = Math.max(1, targetElo - effectiveStartElo);
            const gridColsClass =
              stepperElos.length <= 2
                ? 'grid-cols-2'
                : stepperElos.length === 3
                  ? 'grid-cols-2 sm:grid-cols-3'
                  : stepperElos.length === 4
                    ? 'grid-cols-2 sm:grid-cols-4'
                    : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';

            const getPalierTitle = (elo: number) => {
              if (elo === targetElo) return targetElo >= 2000 ? 'Candidat Maître' : 'Objectif Final';
              if (elo === 1600) return 'Club';
              if (elo === 1700) return 'Intermédiaire';
              if (elo === 1800) return 'Avancé';
              if (elo === 1900) return 'Expert';
              return `Palier ${elo}`;
            };

            return (
              <div className={`grid ${gridColsClass} gap-3`}>
                {stepperElos.map((elo) => {
                  const pct = Math.min(
                    100,
                    Math.max(0, Math.round(((elo - effectiveStartElo) / totalSpan) * 100))
                  );
                  const isPassed = currentRealElo >= elo;
                  const isCurrentTarget = !isPassed && elo === firstUnpassedElo;

                  return (
                    <div
                      key={elo}
                      className={`rounded-xl p-3.5 border transition-all tabular-nums ${
                        isPassed
                          ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-400'
                          : isCurrentTarget
                          ? 'bg-sky-400/12 border-sky-400/40 text-sky-300 ring-1 ring-sky-400/25'
                          : 'bg-[#080b11] border-white/[0.08] text-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold font-mono text-white">{elo} Elo</span>
                        {isPassed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <span className="font-mono text-[10px] text-slate-400">{pct}%</span>
                        )}
                      </div>
                      <div className="mt-1 text-xs font-semibold">{getPalierTitle(elo)}</div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {isPassed ? (
                          <span className="text-emerald-400 font-semibold">Validé ✓</span>
                        ) : (
                          <span>{elo - currentRealElo} pts restants</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Mobile Accordion Toggle for Detailed Daily Log Table (< sm) */}
      <div className="sm:hidden text-center pt-1">
        <button
          onClick={() => setMobileShowTable(!mobileShowTable)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-white/[0.1] bg-[#0e131d] text-xs font-semibold text-slate-200 hover:text-white transition-all active:scale-95"
        >
          <Activity className="h-4 w-4 text-sky-400" />
          <span>{mobileShowTable ? 'Masquer le tableau journalier' : 'Afficher le journal détaillé (tableau)'}</span>
        </button>
      </div>

      {/* 6. DAILY LOG INSPECTOR (Tableau détaillé et filtrable de chaque jour) */}
      <div
        data-ctx-zone="chart-table"
        style={{ backgroundColor: colors.bgCard }}
        className={`rounded-2xl border border-white/[0.08] bg-[#0e131d] p-3.5 sm:p-5 space-y-4 ${mobileShowTable ? 'block' : 'hidden sm:block'}`}
      >
        {/* Table header with filters and search */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-400" />
              <span>Journal de Bord Journalier ({tableRows.length} entrées sur la période)</span>
            </h3>
            <p className="text-xs text-slate-400">
              Audit précis de chaque journée : parties synchronisées et reports de maintien au même niveau.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search Input */}
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => {
                  setTableSearch(e.target.value);
                  setTablePage(1);
                }}
                placeholder="Rechercher une date..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-white/[0.08] bg-[#080b11] text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none w-44"
              />
            </div>

            {/* CSV Export Button */}
            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#080b11] border border-white/[0.08] text-xs text-slate-300 hover:text-white hover:border-white/[0.16] font-semibold transition-all"
              title="Télécharger l'historique complet en CSV"
            >
              <Download className="h-3.5 w-3.5 text-sky-400" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Status filter tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] pb-3">
          <span className="text-xs font-semibold text-slate-400 mr-1 flex items-center gap-1">
            <Filter className="h-3.5 w-3.5 text-sky-400" />
            <span>Filtre d&apos;état :</span>
          </span>
          {[
            { id: 'all', label: `Tous (${visibleRealPoints.length})` },
            { id: 'played', label: `Parties jouées (${rangeKpis.playedDays})` },
            { id: 'carryover', label: `Maintien reporté (${rangeKpis.carryoverDays})` },
            { id: 'ahead', label: 'En Avance' },
            { id: 'behind', label: 'En Retard' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setTableFilter(tab.id as TableStatusFilter);
                setTablePage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all tabular-nums ${
                tableFilter === tab.id
                  ? 'bg-sky-400 text-[#080b11] font-semibold'
                  : 'bg-[#080b11] text-slate-400 hover:text-white border border-white/[0.08]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Table content */}
        <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-[#080b11] text-slate-400 border-b border-white/[0.08] uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Classement Réel</th>
                <th className="py-2.5 px-4">Variation Jour</th>
                <th className="py-2.5 px-4">Nature</th>
                <th className="py-2.5 px-4">Cible Théorique</th>
                <th className="py-2.5 px-4">Écart Cible</th>
                <th className="py-2.5 px-4">Cadence</th>
                <th className="py-2.5 px-4 text-indigo-400">Problèmes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] bg-[#0e131d]">
              {paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 font-sans italic">
                    Aucune journée ne correspond aux filtres sélectionnés.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row) => (
                  <tr key={row.dayKey} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 px-4 font-semibold text-white whitespace-nowrap">
                      {row.dayKey} ({row.dateLabel})
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-sky-400 whitespace-nowrap">
                      {row.realElo} Elo
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {row.dailyDelta !== null && row.dailyDelta !== 0 ? (
                        <span
                          className={`font-semibold ${
                            row.dailyDelta > 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {row.dailyDelta > 0 ? `+${row.dailyDelta}` : row.dailyDelta}
                        </span>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {row.isDirectSync ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-400/15 text-sky-300 border border-sky-400/30">
                          Partie synchronisée
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-[#080b11] text-slate-400 border border-white/[0.08]">
                          Report (maintien)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-200 whitespace-nowrap">
                      {row.targetElo} Elo
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-semibold">
                      {row.diff !== null ? (
                        <span
                          className={
                            row.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {row.diff >= 0 ? `+${row.diff} pts` : `${row.diff} pts`}
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 uppercase text-[11px] text-slate-400 whitespace-nowrap">
                      {row.mode || 'N/A'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-semibold text-indigo-300">
                      {row.puzzlesElo !== null ? row.puzzlesElo : <span className="text-slate-600">—</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination controls */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-slate-400 pt-2">
            <span className="tabular-nums">
              Page {tablePage} sur {totalPages} ({tableRows.length} journées)
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={tablePage <= 1}
                onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg bg-[#080b11] border border-white/[0.08] text-slate-300 disabled:opacity-40 hover:text-white transition-all"
              >
                Précédent
              </button>
              <button
                disabled={tablePage >= totalPages}
                onClick={() => setTablePage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1 rounded-lg bg-[#080b11] border border-white/[0.08] text-slate-300 disabled:opacity-40 hover:text-white transition-all"
              >
                Suivant
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
