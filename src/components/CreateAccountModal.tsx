/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileJson,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { createManagedAccount } from '../utils/security';
import { buildInitialJsonBinPayload } from '../utils/cloudSync';
import { GameMode, TrajectoryModel } from '../types/chess';

interface CreateAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccountCreated?: (username: string) => void;
  onShowMessage: (msg: string, type: 'info' | 'success' | 'warning', title?: string) => void;
}

export const CreateAccountModal: React.FC<CreateAccountModalProps> = ({
  isOpen,
  onClose,
  onAccountCreated,
  onShowMessage,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [username, setUsername] = useState('');
  const [jsonBinId, setJsonBinId] = useState('');
  const [jsonBinApiKey, setJsonBinApiKey] = useState('');

  // Objectives
  const [startElo, setStartElo] = useState<number>(1500);
  const [targetElo, setTargetElo] = useState<number>(2000);
  const [startDate, setStartDate] = useState<string>('2026-11-01');
  const [targetDate, setTargetDate] = useState<string>('2027-12-31');
  const [selectedMode, setSelectedMode] = useState<GameMode | 'auto'>('auto');
  const [trajectoryModel, setTrajectoryModel] = useState<TrajectoryModel>('linear');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdUsername, setCreatedUsername] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [showJsonPreview, setShowJsonPreview] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const initialJsonPayload = useMemo(() => {
    const cleanUser = (createdUsername || username || 'nouveau_joueur')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '') || 'nouveau_joueur';
    return JSON.stringify(
      buildInitialJsonBinPayload({
        username: cleanUser,
        startElo,
        targetElo,
        startDate,
        targetDate,
        selectedMode,
        trajectoryModel,
      }),
      null,
      2
    );
  }, [createdUsername, username, startElo, targetElo, startDate, targetDate, selectedMode, trajectoryModel]);

  const handleCopyInitialJson = async () => {
    try {
      await navigator.clipboard.writeText(initialJsonPayload);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2500);
    } catch {
      onShowMessage('Impossible de copier automatiquement. Utilisez le bouton Télécharger.', 'warning');
    }
  };

  const handleDownloadInitialJson = () => {
    const cleanUser = (createdUsername || username || 'nouveau_joueur').trim().toLowerCase() || 'nouveau_joueur';
    const blob = new Blob([initialJsonPayload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jsonbin-init-${cleanUser}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const handleStep1Next = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || cleanUser.length < 3) {
      setError('Le pseudo Chess.com doit comporter au moins 3 caractères.');
      return;
    }
    if (cleanUser === 'alpharomeo1500') {
      setError('Le compte officiel @alpharomeo1500 existe déjà.');
      return;
    }
    if (!jsonBinId.trim() || jsonBinId.trim().length < 10) {
      setError('Veuillez spécifier un Bin ID JSONBin valide pour isoler les données de ce compte.');
      return;
    }
    setStep(2);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const res = await createManagedAccount({
        username: username.trim().toLowerCase(),
        jsonBinId: jsonBinId.trim(),
        jsonBinApiKey: jsonBinApiKey.trim() || undefined,
        startElo,
        targetElo,
        startDate,
        targetDate,
        selectedMode,
        trajectoryModel,
      });

      if (res.success && res.username) {
        setCreatedUsername(res.username);
        setStep(3);
        onShowMessage(
          `Compte @${res.username} créé avec succès ! Protégé par l'A2F principale.`,
          'success',
          'Nouveau Compte'
        );
        if (onAccountCreated) {
          onAccountCreated(res.username);
        }
      } else {
        setError(res.error || 'Erreur lors de la création du compte.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur inconnue.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm modal-backdrop-enter"
    >
      <div
        className="relative w-full max-w-xl max-h-[90vh] rounded-3xl border border-white/[0.1] bg-[#0e131d] shadow-2xl overflow-hidden flex flex-col modal-panel-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-8 py-4 bg-[#0c1018] border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-sky-400/10 border border-sky-400/30 flex items-center justify-center text-sky-400">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Création de Compte Joueur
              </h3>
              <span className="text-[10px] text-sky-400 font-semibold">
                Espace Réservé Administrateur
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Fermer"
            className="relative z-20 h-10 w-10 rounded-xl bg-[#080b11] border border-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step indicator */}
        <div className="px-4 sm:px-8 pt-3 pb-2.5 flex items-center justify-center gap-6 text-[11px] font-bold text-slate-400 border-b border-white/[0.06] bg-[#080b11]/50 shrink-0">
          <span className={step === 1 ? 'text-sky-400' : ''}>1. Compte & JSONBin</span>
          <span>&rarr;</span>
          <span className={step === 2 ? 'text-sky-400' : ''}>2. Paramètres & Objectif</span>
          <span>&rarr;</span>
          <span className={step === 3 ? 'text-emerald-400' : ''}>3. Confirmation</span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-8 scrollbar-thin">
          <div className="max-w-2xl mx-auto space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs leading-relaxed">
              {error}
            </div>
          )}

          {/* STEP 1: Username & JSONBin credentials */}
          {step === 1 && (
            <form onSubmit={handleStep1Next} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-300">
                  Pseudo Chess.com du joueur
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ex : magnuscarlsen"
                  className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none font-mono"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-[#080b11]/70 border border-white/[0.08] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-sky-400">
                  <Database className="h-4 w-4" />
                  <span>Stockage Cloud Dédié (JSONBin)</span>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-300">
                    Bin ID JSONBin pour ce compte *
                  </label>
                  <input
                    type="text"
                    required
                    value={jsonBinId}
                    onChange={(e) => setJsonBinId(e.target.value)}
                    placeholder="Ex : 6732ab... (ID de Bin dédié)"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none font-mono"
                  />
                  <p className="text-[10px] text-slate-500">
                    Chaque compte possède son propre Bin JSONBin isolé pour stocker ses synchronisations quotidiennes.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-300">
                    Clé API JSONBin Master Key (Optionnelle)
                  </label>
                  <input
                    type="password"
                    value={jsonBinApiKey}
                    onChange={(e) => setJsonBinApiKey(e.target.value)}
                    placeholder="Laissez vide pour utiliser la clé par défaut"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none font-mono"
                  />
                </div>
              </div>

              {/* Base JSONBin Content Helper to create the Bin on jsonbin.io */}
              <div className="p-3.5 rounded-2xl bg-[#080b11]/80 border border-white/[0.08] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <FileJson className="h-4 w-4 text-sky-400" />
                    <span>Contenu JSONBin de base à copier</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowJsonPreview((p) => !p)}
                      className="px-2.5 py-1 rounded-lg bg-[#0e131d] border border-white/[0.08] text-[10px] font-bold text-slate-300 hover:text-white cursor-pointer"
                    >
                      {showJsonPreview ? 'Masquer' : 'Aperçu'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadInitialJson}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0e131d] border border-white/[0.08] text-[10px] font-bold text-slate-300 hover:text-white cursor-pointer"
                      title="Télécharger le fichier .json d'initialisation"
                    >
                      <Download className="h-3 w-3" />
                      <span>.JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyInitialJson}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer ${
                        copiedJson
                          ? 'bg-emerald-400 text-[#080b11]'
                          : 'bg-sky-400 text-[#080b11] hover:bg-sky-300'
                      }`}
                    >
                      {copiedJson ? <CheckCircle2 className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedJson ? 'Copié !' : 'Copier'}</span>
                    </button>
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 leading-relaxed">
                  Collez ce JSON initial lors de la création de votre nouveau Bin sur <span className="text-sky-400 font-mono">jsonbin.io</span> pour initialiser le profil <span className="text-white font-mono">@{username.trim().toLowerCase() || 'nouveau_joueur'}</span> :
                </p>
                {showJsonPreview && (
                  <pre className="max-h-36 overflow-auto rounded-xl bg-[#080b11] border border-white/[0.08] p-2.5 text-[10px] font-mono text-emerald-300 leading-relaxed select-all">
                    {initialJsonPayload}
                  </pre>
                )}
              </div>

              <div className="p-3 rounded-xl bg-sky-400/5 border border-sky-400/20 text-[11px] text-slate-300 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-sky-400 shrink-0" />
                <span>
                  Ce compte utilisera exclusivement l&apos;<strong className="text-white">A2F principale unique</strong> pour se connecter (sans mot de passe).
                </span>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-400 text-[#080b11] text-xs font-bold hover:bg-sky-300 transition-all shadow-md cursor-pointer"
                >
                  <span>Suivant : Objectifs</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 2: Custom Project Objectives for this user */}
          {step === 2 && (
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300">Elo de départ</label>
                  <input
                    type="number"
                    value={startElo}
                    onChange={(e) => setStartElo(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3 py-2 text-xs text-white font-mono tabular-nums focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300">Elo cible</label>
                  <input
                    type="number"
                    value={targetElo}
                    onChange={(e) => setTargetElo(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3 py-2 text-xs text-white font-mono tabular-nums focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300">Date de départ</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3 py-2 text-xs text-white font-mono focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300">Date échéance</label>
                  <input
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3 py-2 text-xs text-white font-mono focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300">Cadence principale</label>
                  <select
                    value={selectedMode}
                    onChange={(e) => setSelectedMode(e.target.value as any)}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                  >
                    <option value="auto">Auto (Meilleure)</option>
                    <option value="blitz">Blitz</option>
                    <option value="rapid">Rapide</option>
                    <option value="bullet">Bullet</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300">Modèle de progression</label>
                  <select
                    value={trajectoryModel}
                    onChange={(e) => setTrajectoryModel(e.target.value as any)}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#080b11] px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                  >
                    <option value="linear">Linéaire constant</option>
                    <option value="milestones">Par jalons mensuels</option>
                    <option value="custom">Personnalisé</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#080b11] border border-white/[0.08] text-slate-300 text-xs font-bold hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Retour</span>
                </button>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-400 text-[#080b11] text-xs font-bold hover:bg-sky-300 transition-all shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {isLoading ? <span>Création en cours...</span> : <span>Créer le Compte Officiel</span>}
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: Confirmation */}
          {step === 3 && createdUsername && (
            <div className="space-y-4 text-center">
              <div className="flex flex-col items-center space-y-2 py-2">
                <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h4 className="text-base font-black text-white">
                  Compte @{createdUsername} prêt !
                </h4>
                <p className="text-xs text-slate-400 max-w-sm leading-relaxed">
                  Le compte a été ajouté à la liste des joueurs officiels et isolé avec son propre stockage JSONBin (<code className="text-sky-400">{jsonBinId}</code>).
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[#080b11]/70 border border-white/[0.08] text-xs text-slate-300 text-left space-y-1.5">
                <p>
                  <strong className="text-white">Connexion :</strong> Utilisez uniquement le code à 6 chiffres de l&apos;<strong className="text-sky-400">A2F principale</strong> sur la page d&apos;accueil.
                </p>
                <p>
                  <strong className="text-white">Mode Spectateur :</strong> Visible par tous en lecture seule sans consommer votre quota JSONBin.
                </p>
              </div>

              {/* Final Base JSONBin Content Ready to Copy */}
              <div className="p-3.5 rounded-2xl bg-[#080b11]/80 border border-white/[0.08] text-left space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <FileJson className="h-4 w-4 text-sky-400" />
                    JSON de base (avec vos objectifs)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleDownloadInitialJson}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0e131d] border border-white/[0.08] text-[10px] font-bold text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      <span>Télécharger</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyInitialJson}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer ${
                        copiedJson
                          ? 'bg-emerald-400 text-[#080b11]'
                          : 'bg-sky-400 text-[#080b11] hover:bg-sky-300'
                      }`}
                    >
                      {copiedJson ? <CheckCircle2 className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedJson ? 'Copié !' : 'Copier JSON'}</span>
                    </button>
                  </div>
                </div>
                <pre className="max-h-36 overflow-auto rounded-xl bg-[#080b11] border border-white/[0.08] p-2.5 text-[10px] font-mono text-emerald-300 leading-relaxed select-all">
                  {initialJsonPayload}
                </pre>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 px-4 rounded-xl bg-sky-400 text-[#080b11] font-black text-xs hover:bg-sky-300 shadow-md transition-all cursor-pointer"
                >
                  Terminer & Fermer
                </button>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
};
