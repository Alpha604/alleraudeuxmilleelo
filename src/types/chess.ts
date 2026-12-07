/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type GameMode = 'bullet' | 'blitz' | 'rapid';

export interface GameModeStats {
  last?: {
    rating: number;
    date: number;
    rd?: number;
  };
  best?: {
    rating: number;
    date: number;
    game?: string;
  };
  record?: {
    win: number;
    loss: number;
    draw: number;
    time_per_move?: number;
    timeout_percent?: number;
  };
}

export interface ChessComStatsResponse {
  chess_bullet?: GameModeStats;
  chess_blitz?: GameModeStats;
  chess_rapid?: GameModeStats;
  chess_daily?: GameModeStats;
  fide?: number;
  tactics?: {
    highest?: { rating: number; date: number };
    lowest?: { rating: number; date: number };
  };
  puzzle_rush?: {
    best?: { total_attempts: number; score: number };
  };
}

export interface ChessComProfileResponse {
  username: string;
  name?: string;
  avatar?: string;
  url?: string;
  country?: string;
  location?: string;
  joined?: number;
  status?: string;
  league?: string;
  followers?: number;
}

export interface SyncRecord {
  id: string;
  username?: string;
  timestamp: string; // ISO string
  blitz: number | null;
  rapid: number | null;
  bullet: number | null;
  puzzles?: number | null; // Rating Problèmes (Tactique) — suivi graphique uniquement, hors cadence
  puzzlesConfirmed?: boolean;
  puzzlesUpdatedAt?: string | null;
  bestRating: number;
  bestMode: GameMode;
  source: 'API Chess.com directe' | 'Proxy API' | 'Import fichier' | 'Saisie manuelle';
  note?: string;
}

export interface BroadcastMessageRecord {
  id: string;
  messageId: string;
  ownerUid: string;
  title: string;
  content: string;
  priority: 'info' | 'important';
  senderLabel: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export type TrajectoryModel = 'linear' | 'milestones' | 'custom';

export interface MonthlyMilestone {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Novembre 2026"
  targetElo: number;
  reached?: boolean;
}

export type AppTheme = 'dark' | 'light' | 'ocean' | 'colors' | 'system';

export interface SiteColorPreferences {
  presetId: string;
  bgPrimary: string;
  bgCard: string;
  accentColor: string;
  chartRealColor: string;
  chartTargetColor: string;
  chartPuzzlesColor: string;
  chartAheadColor: string;
  chartBehindColor: string;
  chartGridColor: string;
}

export type ReleaseCategory = 'major' | 'feature' | 'improvement' | 'fix' | 'security';

export interface SiteReleaseEntry {
  id: string;
  version: string;
  title: string;
  category: ReleaseCategory;
  summary: string;
  changes: string[];
  publishedAt: string; // ISO
  forcePopup?: boolean;
}

export interface AppSettings {
  username: string;
  startElo: number;
  targetElo: number;
  startDate: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DDTHH:mm:ss
  timezone: string;
  selectedMode: 'auto' | GameMode;
  trajectoryModel: TrajectoryModel;
  autoSyncMinutes: number; // 0 for manual only
  milestoneStep?: number; // Configurable Elo step for milestones (e.g. 50, 100)
  theme: AppTheme;
  customColors?: SiteColorPreferences;
  enableContextMenu?: boolean;
  siteVersion?: string;
  siteVersionUpdatedAt?: string;
  siteVersionNote?: string;
  siteVersionTitle?: string;
  siteVersionCategory?: ReleaseCategory;
  siteVersionChanges?: string[];
  siteVersionHistory?: SiteReleaseEntry[];
  notifications: {
    newPeak: boolean;
    milestoneReached: boolean;
    goalReached: boolean;
    syncErrors: boolean;
    significantDelay: boolean;
  };
  customMilestones: MonthlyMilestone[];
}

export interface AdvanceMetric {
  isAhead: boolean;
  isBehind: boolean;
  isGoalReached: boolean;
  advanceDays: number;
  equivalentDate: Date;
  equivalentDateKey: string; // YYYY-MM-DD
  equivalentDateLabel: string; // e.g. "5 déc. 2026"
  currentElo: number;
  todayTargetElo: number;
  diffElo: number;
}

export interface DailyObjective {
  dateStr: string;
  theoreticalElo: number;
  realElo: number;
  diff: number;
  status: 'on_track' | 'ahead' | 'behind' | 'goal_reached' | 'deadline_passed';
  pointsRemainingToGoal: number;
  pointsToDailyTarget: number;
  paceRequiredPerDay: number;
  paceRequiredPerWeek: number;
  paceRequiredPerMonth: number;
  advanceDays?: number;
  advanceDateLabel?: string;
  advanceDateKey?: string;
}

export interface MonthlyObjective {
  monthKey: string;
  monthName: string;
  targetElo: number;
  currentElo: number;
  diff: number;
  pointsToTarget: number;
  status: 'on_track' | 'ahead' | 'behind' | 'goal_reached';
  daysRemainingInMonth: number;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'warning' | 'info';
  timestamp: string;
  read: boolean;
}

export type GoogleAccountStatus = 'active' | 'suspended' | 'blocked';
export type GoogleAccountRole = 'owner' | 'viewer';
export type GoogleAccountTagColor = 'gold' | 'emerald' | 'sky' | 'purple' | 'rose' | 'neutral';
export type ChatVerificationStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface GoogleAccountRecord {
  uid: string;
  email: string;
  googleDisplayName: string;
  photoUrl: string;
  customPhotoUrl: string;
  role: GoogleAccountRole;
  status: GoogleAccountStatus;
  statusReason: string;
  suspendedUntil: number;
  canEditProfile: boolean;
  nameLocked: boolean;
  avatarLocked: boolean;
  forceDisconnectAt: number;
  customName: string;
  customTag: string;
  tagColor: GoogleAccountTagColor;
  adminNote: string;
  firstSeenAt: number;
  lastSeenAt: number;
  connectionCount: number;
  lastIp: string;
  ipHistory: string[];
  lastDeviceType: 'desktop' | 'mobile' | 'tablet';
  lastBrowser: string;
  lastOs: string;
  lastVisitorId: string;
  lastOrigin: string;
  isOnline?: boolean;
  chatVerified?: boolean;
  chatVerificationStatus?: ChatVerificationStatus;
  chatVerificationNote?: string;
  chatVerificationRequestedAt?: number;
}

export interface SecurityControlState {
  configId: 'global';
  revokedAtMs: number;
  cooldownUntilMs: number;
  revocationCount: number;
  updatedAtMs: number;
  updatedBy: string;
  updatedByUid: string;
}

export type ChessPlatform = 'chesscom' | 'lichess';
export type BannedWordsPolicyMode = 'block' | 'warn' | 'none';

export interface PlatformFeatureConfig {
  configId: 'global';
  allowUserOnboarding: boolean;
  accountCreationPaused: boolean;
  accountCreationPausedUntil: number;
  accountCreationPauseReason: string;
  bannedWordsMode?: BannedWordsPolicyMode;
  bannedWords?: string[];
  updatedAtMs: number;
  updatedBy: string;
  updatedByUid: string;
}

export interface TrustedIpTagRecord {
  ipHash: string;
  ip: string;
  isHabitual: boolean;
  label?: string;
  updatedAt: number;
  updatedByUid?: string;
}

export interface PersonalEloAccount {
  uid: string;
  email: string;
  platform: ChessPlatform;
  chessUsername: string;
  chessAvatarUrl: string;
  selectedMode: 'auto' | GameMode;
  startElo: number;
  targetElo: number;
  startDate: string;
  targetDate: string;
  trajectoryModel: TrajectoryModel;
  autoSyncMinutes: number;
  milestoneStep?: number;
  bullet?: number;
  blitz?: number;
  rapid?: number;
  puzzles?: number;
  bestRating: number;
  bestMode: GameMode;
  recordsCount: number;
  onboardingCompleted: boolean;
  onboardingCompletedAt: number;
  lastSyncedAt?: string;
}

export type ChatSenderRole = 'admin' | 'user';

export interface ChatConversationRecord {
  userId: string;
  userEmail: string;
  userDisplayName: string;
  userPhotoUrl: string;
  lastMessagePreview: string;
  lastMessageAtMs: number;
  lastSenderRole: ChatSenderRole;
  unreadByAdmin: number;
  unreadByUser: number;
  lastReadByAdminAtMs?: number;
  lastReadByUserAtMs?: number;
  chatBlocked: boolean;
  chatBlockedAt: number;
  chatBlockReason: string;
  spamMutedUntilMs: number;
  spamStrikeCount: number;
  lastUserMessageAtMs?: number;
}

export interface ChatMessageRecord {
  messageId: string;
  conversationId: string;
  senderUid: string;
  senderRole: ChatSenderRole;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAtMs: number;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
  reactionAdmin?: string;
  reactionUser?: string;
}

export type ChatGroupKind = 'group' | 'community';

export interface ChatGroupRecord {
  id: string;
  groupId: string;
  kind: ChatGroupKind;
  name: string;
  description: string;
  avatarUrl: string;
  communityId: string;
  createdByUid: string;
  createdByName: string;
  isPublic: boolean;
  allowMemberMessages: boolean;
  memberUids: string[];
  lastMessageText: string;
  lastMessageAt: number;
  lastSenderName: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatGroupMessageRecord {
  id: string;
  messageId: string;
  groupId: string;
  senderUid: string;
  senderName: string;
  senderPhotoUrl: string;
  senderRole: ChatSenderRole;
  text: string;
  createdAt: number;
  deleted: boolean;
  replyToId?: string;
  replyToPreview?: string;
  replyToSenderName?: string;
  reactions?: Record<string, string[]>;
}

export interface ModerationAlertRecord {
  id: string;
  alertId: string;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  threadType: 'dm' | 'group';
  threadId: string;
  threadName: string;
  messagePreview: string;
  matchedWords: string[];
  actionTaken: 'blocked' | 'flagged';
  modeAtTime: 'block' | 'warn';
  status: 'open' | 'resolved';
  createdAt: number;
  resolvedAt?: number;
  resolvedBy?: string;
}


