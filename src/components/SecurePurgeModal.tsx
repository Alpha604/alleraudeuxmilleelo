/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { AppSettings, SyncRecord } from '../types/chess';
import { verifyTotpCode } from '../utils/security';

interface SecurePurgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  actionType: 'purge' | 'reset';
  username: string;
  settings: AppSettings;
  syncHistory: SyncRecord[];
}

export const SecurePurgeModal: React.FC<SecurePurgeModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  actionType,
  username,
  settings,
  syncHistory,
}) => {
  // Steps: 1 = Backup download, 2 = First 2FA, 3 = Second 2FA, 4 = Executing/Success
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [hasDownloadedBackup, setHasDownloadedBackup] = useState<boolean>(false);
  const [firstCode, setFirstCode] = useState<string>('');
  const [secondCode, setSecondCode] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isVerifying, setIsVerifying] = useState<boolean>(false);

  const firstInputRef = useRef<HTMLInputElement>(null);
  const secondInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isReset = actionType === 'reset';
  const actionTitle = isReset
    ? 'Réinitialisation Totale des Paramètres'
    : `Purge Complète du Cache (@${username})`;

  // Step 1: Force download safety backup
  const handleDownloadBackup = () => {
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const backupData = {
      appName: 'RoadTo2000Elo',
      exportDate: now.toISOString(),
      username: username,
      action: actionType,
      summary: {
        totalRecords: syncHistory.length,
        latestRating: syncHistory[0]?.bestRating || settings.startElo,
        startDate: settings.startDate,
        targetDate: settings.targetDate,
      },
      settings: settings,
      syncHistory: syncHistory,
      checksum: `SECURE_BACKUP_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    };

    const jsonString = JSON.stringify(backupData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `roadto2000_sauvegarde_securite_${username}_${dateStr}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setHasDownloadedBackup(true);
    setErrorMsg('');
  };

  // Step 2: First 2FA Code Submit
  const handleFirstCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = firstCode.trim().replace(/\D/g, '');
    if (clean.length !== 6) {
      setErrorMsg('Veuillez saisir un code à 6 chiffres valide.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg('');
    try {
      const isValid = await verifyTotpCode(clean);
      if (isValid) {
        setStep(3);
        setErrorMsg('');
        setTimeout(() => secondInputRef.current?.focus(), 150);
      } else {
        setErrorMsg('Code A2F incorrect ou expiré. Vérifiez l’heure de votre smartphone.');
      }
    } catch {
      setErrorMsg('Erreur lors de la vérification.');
    } finally {
      setIsVerifying(false);
    }
  };

  // Step 3: Second 2FA Code Submit
  const handleSecondCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = secondCode.trim().replace(/\D/g, '');
    if (clean.length !== 6) {
      setErrorMsg('Veuillez saisir le second code de confirmation à 6 chiffres.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg('');
    try {
      const isValid = await verifyTotpCode(clean);
      if (isValid) {
        setStep(4);
        setTimeout(() => {
          onConfirm();
          onClose();
        }, 800);
      } else {
        setErrorMsg('Second code A2F incorrect. Entrez le code actuel de votre application.');
      }
    } catch {
      setErrorMsg('Erreur lors de la vérification.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5 modal-backdrop-enter"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg max-h-[90vh] rounded-3xl border border-white/[0.1] bg-[#0e131d] shadow-2xl flex flex-col overflow-hidden text-white modal-panel-enter"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3.5 border-b border-white/[0.08] px-4 sm:px-8 py-4 bg-[#0c1018] shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-400/10 text-sky-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-rose-400 bg-rose-500/10 border border-rose-500/30 px-2 py-0.5 rounded-full">
                  Protection renforcée
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  Sauvegarde + Double A2F
                </span>
              </div>
              <h3 className="text-base font-bold text-white pt-1 truncate">{actionTitle}</h3>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Fermer"
            className="relative z-20 flex h-10 w-10 items-center justify-center text-slate-400 hover:text-white rounded-xl border border-white/[0.08] bg-[#080b11] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            title="Fermer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Centered Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-8 flex flex-col items-center justify-center scrollbar-thin">
          <div className="w-full max-w-xl my-auto space-y-6">

        {/* Stepper Progress Indicator */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
          <div
            className={`p-2 rounded-xl border transition-all ${
              step >= 1
                ? hasDownloadedBackup
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400'
                  : 'border-sky-400/50 bg-sky-400/10 text-sky-400'
                : 'border-white/[0.08] bg-[#080b11] text-slate-500'
            }`}
          >
            <div className="text-[10px] font-bold">Étape 1</div>
            <div className="text-[11px] font-bold">1. Sauvegarde</div>
          </div>

          <div
            className={`p-2 rounded-xl border transition-all ${
              step >= 2
                ? step > 2
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400'
                  : 'border-sky-400/50 bg-sky-400/10 text-sky-400'
                : 'border-white/[0.08] bg-[#080b11] text-slate-500'
            }`}
          >
            <div className="text-[10px] font-bold">Étape 2</div>
            <div className="text-[11px] font-bold">2. A2F (1/2)</div>
          </div>

          <div
            className={`p-2 rounded-xl border transition-all ${
              step >= 3
                ? step === 4
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400'
                  : 'border-sky-400/50 bg-sky-400/10 text-sky-400'
                : 'border-white/[0.08] bg-[#080b11] text-slate-500'
            }`}
          >
            <div className="text-[10px] font-bold">Étape 3</div>
            <div className="text-[11px] font-bold">3. A2F (2/2)</div>
          </div>
        </div>

        {/* STEP 1: MANDATORY BACKUP DOWNLOAD */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#080b11] border border-white/[0.08] space-y-2.5 text-xs text-slate-300 leading-relaxed">
              <div className="font-bold text-white flex items-center gap-1.5">
                <FileCheck className="h-4 w-4 text-sky-400" />
                <span>Sauvegarde de sécurité obligatoire avant destruction</span>
              </div>
              <p>
                Par mesure de précaution absolue, vous devez d&apos;abord télécharger une archive complète de vos données avant de pouvoir lancer la purge ou réinitialisation.
              </p>
              <div className="pt-2 border-t border-white/[0.08] font-mono text-[11px] text-slate-400 space-y-1">
                <div>• Joueur concerné : <strong className="text-white">@{username}</strong></div>
                <div>• Historique enregistré : <strong className="text-white">{syncHistory.length} relevés journaliers</strong></div>
                <div>• Cible officielle : <strong className="text-white">{settings.targetElo} Elo (au {settings.targetDate.split('T')[0]})</strong></div>
              </div>
            </div>

            {hasDownloadedBackup ? (
              <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs text-emerald-400 font-semibold flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Sauvegarde de sécurité téléchargée avec succès sur votre appareil !</span>
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-[#080b11] border border-white/[0.1] hover:border-sky-400 hover:text-white px-4 py-2.5 text-xs font-bold text-slate-200 transition-all cursor-pointer"
              >
                <Download className="h-4 w-4 text-sky-400" />
                <span>{hasDownloadedBackup ? 'Re-télécharger la sauvegarde' : 'Télécharger la sauvegarde (.json)'}</span>
              </button>

              <button
                type="button"
                disabled={!hasDownloadedBackup}
                onClick={() => {
                  setStep(2);
                  setErrorMsg('');
                  setTimeout(() => firstInputRef.current?.focus(), 150);
                }}
                className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#080b11] px-5 py-2.5 text-xs font-bold transition-all shadow-md disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>Continuer vers l&apos;A2F (1/2)</span>
                <span>→</span>
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: FIRST 2FA VALIDATION */}
        {step === 2 && (
          <form onSubmit={handleFirstCodeSubmit} className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-bold text-white flex items-center gap-1.5">
                  <Smartphone className="h-4 w-4 text-sky-400" />
                  <span>Première vérification A2F (1/2)</span>
                </label>
                <span className="text-[10px] text-slate-400 font-mono">Microsoft / Google Authenticator</span>
              </div>
              <p className="text-xs text-slate-300">
                Saisissez le premier code à 6 chiffres affiché sur votre application mobile :
              </p>

              <div className="relative pt-1">
                <input
                  ref={firstInputRef}
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={firstCode}
                  onChange={(e) => setFirstCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••••"
                  autoFocus
                  className="w-full rounded-2xl border border-white/[0.1] bg-[#080b11] px-4 py-3 text-2xl font-mono font-bold tracking-[0.4em] text-center text-sky-400 placeholder-slate-700 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
                <div className="absolute inset-y-0 right-0 flex items-center pr-4 pointer-events-none text-slate-500 pt-1">
                  <KeyRound className="h-5 w-5" />
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-center gap-1.5 text-xs text-rose-400 font-medium pt-1">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                ← Retour à la sauvegarde
              </button>

              <button
                type="submit"
                disabled={isVerifying || firstCode.trim().length !== 6}
                className="flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#080b11] px-5 py-2.5 text-xs font-bold transition-all shadow-md disabled:opacity-40 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{isVerifying ? 'Vérification...' : 'Valider le 1er code (1/2)'}</span>
              </button>
            </div>
          </form>
        )}

        {/* STEP 3: SECOND 2FA CONFIRMATION */}
        {step === 3 && (
          <form onSubmit={handleSecondCodeSubmit} className="space-y-4">
            <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs text-emerald-400 font-semibold flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Premier code A2F confirmé avec succès !</span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-bold text-white flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-rose-400" />
                  <span>Seconde confirmation A2F obligatoire (2/2)</span>
                </label>
                <span className="text-[10px] text-slate-400 font-mono">Double rempart</span>
              </div>
              <p className="text-xs text-slate-300">
                Confirmez l&apos;opération irréversible en saisissant une seconde fois votre code A2F actuel :
              </p>

              <div className="relative pt-1">
                <input
                  ref={secondInputRef}
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={secondCode}
                  onChange={(e) => setSecondCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••••"
                  autoFocus
                  className="w-full rounded-2xl border border-white/[0.1] bg-[#080b11] px-4 py-3 text-2xl font-mono font-bold tracking-[0.4em] text-center text-rose-400 placeholder-slate-700 focus:border-rose-400 focus:outline-none focus:ring-1 focus:ring-rose-400"
                />
                <div className="absolute inset-y-0 right-0 flex items-center pr-4 pointer-events-none text-slate-500 pt-1">
                  <KeyRound className="h-5 w-5" />
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-center gap-1.5 text-xs text-rose-400 font-medium pt-1">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                ← Code précédent
              </button>

              <button
                type="submit"
                disabled={isVerifying || secondCode.trim().length !== 6}
                className="flex items-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white px-5 py-2.5 text-xs font-bold transition-all shadow-md disabled:opacity-40 cursor-pointer"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>{isVerifying ? 'Confirmation...' : 'Confirmer et Exécuter (2/2)'}</span>
              </button>
            </div>
          </form>
        )}

        {/* STEP 4: SUCCESS EXECUTION */}
        {step === 4 && (
          <div className="p-8 text-center space-y-3 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl animate-in zoom-in-95">
            <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto animate-bounce" />
            <h4 className="text-base font-bold text-white">Double validation A2F certifiée !</h4>
            <p className="text-xs text-slate-300">
              {isReset
                ? 'Réinitialisation des paramètres effectuée.'
                : `Purge du cache de @${username} terminée.`}
            </p>
          </div>
        )}
          </div>
        </div>
      </div>
    </div>
  );
};
