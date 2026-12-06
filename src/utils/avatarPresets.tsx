/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Award, Crown, Flame, Shield, Sparkles, Star, Trophy } from 'lucide-react';
import { GoogleAccountRecord } from '../types/chess';

export interface ChessAvatarPreset {
  id: string;
  label: string;
  subtitle: string;
  gradient: string;
  ring: string;
  textColor: string;
  iconKey: 'crown' | 'sparkles' | 'shield' | 'award' | 'star' | 'trophy' | 'flame';
}

export const CHESS_AVATAR_PRESETS: ChessAvatarPreset[] = [
  {
    id: 'preset:king-gold',
    label: 'Roi Or Royal',
    subtitle: 'Classique 2000 Elo',
    gradient: 'from-yellow-400/35 via-amber-500/20 to-neutral-900',
    ring: 'border-[#facc15]/60',
    textColor: 'text-[#fde047]',
    iconKey: 'crown',
  },
  {
    id: 'preset:queen-emerald',
    label: 'Dame Émeraude',
    subtitle: 'Précision & Maîtrise',
    gradient: 'from-emerald-400/35 via-teal-500/20 to-neutral-900',
    ring: 'border-emerald-400/60',
    textColor: 'text-emerald-300',
    iconKey: 'sparkles',
  },
  {
    id: 'preset:knight-sky',
    label: 'Cavalier Azur',
    subtitle: 'Tactique & Vitesse',
    gradient: 'from-sky-400/35 via-blue-500/20 to-neutral-900',
    ring: 'border-sky-400/60',
    textColor: 'text-sky-300',
    iconKey: 'shield',
  },
  {
    id: 'preset:rook-slate',
    label: 'Tour Obsidienne',
    subtitle: 'Défense Solide',
    gradient: 'from-slate-400/30 via-slate-600/20 to-neutral-950',
    ring: 'border-slate-300/50',
    textColor: 'text-slate-100',
    iconKey: 'award',
  },
  {
    id: 'preset:bishop-violet',
    label: 'Fou Impérial',
    subtitle: 'Vision Diagonale',
    gradient: 'from-violet-400/35 via-purple-600/20 to-neutral-900',
    ring: 'border-violet-400/60',
    textColor: 'text-violet-300',
    iconKey: 'star',
  },
  {
    id: 'preset:gm-crimson',
    label: 'Maître Écarlate',
    subtitle: 'Élite Compétition',
    gradient: 'from-rose-500/35 via-red-600/20 to-neutral-900',
    ring: 'border-rose-400/60',
    textColor: 'text-rose-300',
    iconKey: 'trophy',
  },
  {
    id: 'preset:blitz-cyan',
    label: 'Éclair Blitz',
    subtitle: 'Cadence Rapide',
    gradient: 'from-cyan-400/35 via-sky-600/20 to-neutral-900',
    ring: 'border-cyan-400/60',
    textColor: 'text-cyan-300',
    iconKey: 'flame',
  },
];

export function getAvatarPresetById(id?: string | null): ChessAvatarPreset | null {
  if (!id || typeof id !== 'string') return null;
  return CHESS_AVATAR_PRESETS.find((p) => p.id === id) || null;
}

export function validateAvatarInput(raw: string): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = raw.replace(/[\r\n\t]+/g, '').trim();
  if (!cleaned) {
    return { valid: true, cleaned: '' };
  }
  if (cleaned.length > 500) {
    return { valid: false, cleaned, error: 'L’URL de la photo est trop longue (500 caractères max).' };
  }
  if (cleaned.startsWith('preset:')) {
    if (getAvatarPresetById(cleaned)) {
      return { valid: true, cleaned };
    }
    return { valid: false, cleaned, error: 'Avatar prédéfini invalide.' };
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:') {
      return { valid: false, cleaned, error: 'Seules les URLs sécurisées HTTPS (https://...) sont acceptées.' };
    }
    return { valid: true, cleaned };
  } catch {
    return { valid: false, cleaned, error: 'URL de photo invalide. Format attendu : https://...' };
  }
}

export function resolveEffectiveAccountName(account?: {
  customName?: string | null;
  googleDisplayName?: string | null;
  displayName?: string | null;
  email?: string | null;
} | null): string {
  if (!account) return 'Utilisateur';
  const custom = account.customName?.trim();
  if (custom) return custom;
  const gName = account.googleDisplayName?.trim() || account.displayName?.trim();
  if (gName) return gName;
  if (account.email) return account.email.split('@')[0] || 'Utilisateur';
  return 'Utilisateur';
}

export function resolveEffectiveAccountAvatar(account?: {
  customPhotoUrl?: string | null;
  photoUrl?: string | null;
} | null): string {
  if (!account) return '';
  const custom = account.customPhotoUrl?.trim();
  if (custom) return custom;
  return account.photoUrl?.trim() || '';
}

export function isGoogleAccountSuspendedNow(
  account?: Pick<GoogleAccountRecord, 'status' | 'suspendedUntil'> | null,
  nowMs: number = Date.now()
): boolean {
  if (!account) return false;
  if (account.status === 'blocked') return true;
  if (account.status === 'suspended') {
    const until = typeof account.suspendedUntil === 'number' ? account.suspendedUntil : 0;
    if (until > 0 && nowMs >= until) return false;
    return true;
  }
  return false;
}

export function isGoogleAccountSuspensionExpired(
  account?: Pick<GoogleAccountRecord, 'status' | 'suspendedUntil'> | null,
  nowMs: number = Date.now()
): boolean {
  if (!account || account.status !== 'suspended') return false;
  const until = typeof account.suspendedUntil === 'number' ? account.suspendedUntil : 0;
  return until > 0 && nowMs >= until;
}

export function formatSuspensionRemaining(suspendedUntil: number, nowMs: number = Date.now()): string {
  if (!suspendedUntil || suspendedUntil <= 0) return 'Indéfinie';
  const diff = suspendedUntil - nowMs;
  if (diff <= 0) return 'Expirée';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (days > 0) return `${days}j ${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatParisTimestamp(ms?: number | null): string {
  if (!ms || ms <= 0) return '—';
  try {
    return new Date(ms).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Paris',
    });
  } catch {
    return '—';
  }
}

export function formatRelativeTimeFr(ms?: number | null, nowMs: number = Date.now()): string {
  if (!ms || ms <= 0) return 'Jamais';
  const diff = Math.max(0, nowMs - ms);
  if (diff < 45_000) return 'À l’instant';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `Il y a ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Il y a ${days} j`;
}

function renderPresetIcon(iconKey: ChessAvatarPreset['iconKey'], className: string) {
  switch (iconKey) {
    case 'crown':
      return <Crown className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'award':
      return <Award className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'trophy':
      return <Trophy className={className} />;
    case 'flame':
      return <Flame className={className} />;
  }
}

interface UserAvatarProps {
  photoUrl?: string | null;
  name?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  rounded?: 'full' | 'xl' | '2xl' | '3xl';
  className?: string;
  borderClassName?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, { box: string; icon: string; text: string }> = {
  xs: { box: 'h-7 w-7', icon: 'h-3.5 w-3.5', text: 'text-[10px]' },
  sm: { box: 'h-8 w-8 sm:h-9 sm:w-9', icon: 'h-4 w-4', text: 'text-xs' },
  md: { box: 'h-10 w-10', icon: 'h-4.5 w-4.5', text: 'text-xs' },
  lg: { box: 'h-12 w-12', icon: 'h-5 w-5', text: 'text-sm' },
  xl: { box: 'h-20 w-20 sm:h-24 sm:w-24', icon: 'h-9 w-9', text: 'text-xl' },
};

const ROUNDED_CLASSES: Record<NonNullable<UserAvatarProps['rounded']>, string> = {
  full: 'rounded-full',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  '3xl': 'rounded-3xl',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  photoUrl,
  name,
  size = 'md',
  rounded = '2xl',
  className = '',
  borderClassName = 'border border-white/20',
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  const sz = SIZE_CLASSES[size];
  const rd = ROUNDED_CLASSES[rounded];
  const preset = getAvatarPresetById(photoUrl);
  const displayInitials = (name || 'U').trim().substring(0, 2).toUpperCase() || 'U';

  if (preset) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br ${preset.gradient} border ${preset.ring} ${preset.textColor} ${sz.box} ${rd} shrink-0 shadow-inner ${className}`}
        title={preset.label}
      >
        {renderPresetIcon(preset.iconKey, sz.icon)}
      </div>
    );
  }

  if (photoUrl && photoUrl.trim().startsWith('https://') && !imgError) {
    return (
      <img
        src={photoUrl.trim()}
        alt={name || 'Avatar'}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`object-cover ${sz.box} ${rd} ${borderClassName} shrink-0 bg-neutral-900 ${className}`}
      />
    );
  }

  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 text-[#facc15] font-black ${sz.box} ${rd} ${borderClassName} ${sz.text} shrink-0 ${className}`}
    >
      {displayInitials}
    </div>
  );
};
