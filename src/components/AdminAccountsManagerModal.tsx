/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Crown,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AccountStatus,
  deleteManagedAccount,
  getPublicAuthorizedAccounts,
  setAccountStatus,
} from '../utils/security';

interface AdminAccountsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCreateAccount: () => void;
  onNotify: (msg: string, type: 'info' | 'success' | 'warning', title?: string) => void;
}

export const AdminAccountsManagerModal: React.FC<AdminAccountsManagerModalProps> = ({
  isOpen,
  onClose,
  onOpenCreateAccount,
  onNotify,
}) => {
  const [accounts, setAccounts] = useState<{ username: string; status: AccountStatus; isMaster: boolean }[]>([]);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<string | null>(null);

  const refreshAccountsList = () => {
    const list = getPublicAuthorizedAccounts();
    setAccounts(list);
  };

  useEffect(() => {
    if (!isOpen) return;
    refreshAccountsList();
    setConfirmDeleteUser(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleStatusChange = (username: string, newStatus: AccountStatus) => {
    if (username.toLowerCase() === 'alpharomeo1500') {
      onNotify('Le compte maître AlphaRoméo ne peut pas être modifié.', 'warning', 'Action impossible');
      return;
    }
    const success = setAccountStatus(username, newStatus);
    if (success) {
      refreshAccountsList();
      const labels: Record<AccountStatus, string> = {
        active: 'réactivé',
        suspended: 'suspendu',
        banned: 'banni',
      };
      onNotify(
        `Le compte @${username} a été ${labels[newStatus]} avec succès.`,
        newStatus === 'active' ? 'success' : 'warning',
        'Statut mis à jour'
      );
    }
  };

  const handleDelete = (username: string) => {
    if (username.toLowerCase() === 'alpharomeo1500') {
      onNotify('Le compte maître AlphaRoméo ne peut pas être supprimé.', 'warning', 'Action impossible');
      return;
    }
    const success = deleteManagedAccount(username);
    if (success) {
      setConfirmDeleteUser(null);
      refreshAccountsList();
      onNotify(`Le compte @${username} a été supprimé définitivement.`, 'success', 'Compte supprimé');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm modal-backdrop-enter"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] rounded-3xl border border-white/[0.1] bg-[#0e131d] shadow-2xl overflow-hidden flex flex-col modal-panel-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-8 py-4 border-b border-white/[0.08] bg-[#0c1018] shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-sky-400/10 border border-sky-400/30 flex items-center justify-center text-sky-400 shadow-sm">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-white font-display">
                  Gestion des Comptes & Joueurs
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-400/20 text-sky-400 font-black uppercase">
                  Admin Panel
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Supervisez les accès, suspendez, bannissez ou supprimez les comptes du projet.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Fermer"
            className="relative z-20 p-2.5 rounded-xl border border-white/[0.08] bg-[#080b11] text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="px-4 sm:px-8 py-3.5 bg-[#080b11]/60 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="text-slate-400 flex items-center gap-2">
            <span>Total autorisés :</span>
            <span className="font-mono font-bold text-white bg-white/[0.08] px-2 py-0.5 rounded-lg tabular-nums">
              {accounts.length}
            </span>
            <span className="text-[11px] text-slate-500">
              (Protégés par l&apos;A2F principale unique)
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCreateAccount();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#080b11] font-black text-xs transition-all active:scale-95 shadow-sm cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Nouveau Compte Joueur</span>
          </button>
        </div>

        {/* Content Table / List */}
        <div className="p-4 sm:p-8 overflow-y-auto space-y-3 flex-1 min-h-0 scrollbar-thin">
          <div className="max-w-5xl mx-auto space-y-3">
          {accounts.map((acc) => {
            const isAlpha = acc.username === 'alpharomeo1500';

            return (
              <div
                key={acc.username}
                className={`p-4 rounded-2xl border transition-all ${
                  isAlpha
                    ? 'border-sky-400/30 bg-sky-400/[0.04]'
                    : acc.status === 'banned'
                    ? 'border-rose-500/40 bg-rose-500/[0.04]'
                    : acc.status === 'suspended'
                    ? 'border-indigo-400/40 bg-indigo-500/[0.04]'
                    : 'border-white/[0.08] bg-[#080b11]/70 hover:border-white/[0.15]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {/* Account Identity */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-10 w-10 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                        isAlpha
                          ? 'bg-gradient-to-br from-sky-400 to-indigo-500 text-[#080b11] font-black shadow-md'
                          : 'bg-white/[0.08] text-slate-200'
                      }`}
                    >
                      {acc.username.substring(0, 2).toUpperCase()}
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-white font-mono truncate">
                          @{acc.username}
                        </span>

                        {isAlpha ? (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-sky-400/20 text-sky-400 font-black uppercase tracking-wider">
                            <Crown className="h-3 w-3" />
                            Maître (Inviolable)
                          </span>
                        ) : acc.status === 'active' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold">
                            <CheckCircle2 className="h-3 w-3" />
                            Actif
                          </span>
                        ) : acc.status === 'suspended' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-bold">
                            <PauseCircle className="h-3 w-3" />
                            Suspendu
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 font-bold">
                            <Ban className="h-3 w-3" />
                            Banni
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-400 font-mono">
                        {isAlpha ? (
                          <span>Compte Administrateur Principal · A2F Principale</span>
                        ) : (
                          <span>A2F Principale Unique + Stockage JSONBin dédié</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions for Non-Admin accounts */}
                  {!isAlpha ? (
                    <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-center">
                      {acc.status === 'active' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(acc.username, 'suspended')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 text-xs font-semibold transition-all cursor-pointer"
                            title="Suspendre temporairement l'accès de ce compte"
                          >
                            <PauseCircle className="h-3.5 w-3.5" />
                            <span>Suspendre</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(acc.username, 'banned')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold transition-all cursor-pointer"
                            title="Bannir définitivement ce compte"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Bannir</span>
                          </button>
                        </>
                      )}

                      {acc.status === 'suspended' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(acc.username, 'active')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-semibold transition-all cursor-pointer"
                          >
                            <PlayCircle className="h-3.5 w-3.5" />
                            <span>Réactiver</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(acc.username, 'banned')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold transition-all cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Bannir</span>
                          </button>
                        </>
                      )}

                      {acc.status === 'banned' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(acc.username, 'active')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-semibold transition-all cursor-pointer"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>Débannir & Réactiver</span>
                        </button>
                      )}

                      {confirmDeleteUser === acc.username ? (
                        <div className="flex items-center gap-1 p-1 rounded-xl bg-rose-500/20 border border-rose-500/40 animate-in fade-in">
                          <span className="text-[10px] text-rose-400 font-bold px-1">Confirmer ?</span>
                          <button
                            type="button"
                            onClick={() => handleDelete(acc.username)}
                            className="px-2 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-black text-[10px] cursor-pointer"
                          >
                            Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUser(null)}
                            className="px-2 py-1 rounded-lg bg-[#080b11] text-slate-300 hover:text-white text-[10px] cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteUser(acc.username)}
                          className="p-1.5 rounded-xl border border-white/[0.08] hover:border-rose-500/50 hover:bg-rose-500/15 text-slate-500 hover:text-rose-400 transition-all cursor-pointer"
                          title="Supprimer définitivement ce compte"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="text-[11px] text-sky-400 font-mono px-3 py-1 rounded-xl bg-sky-400/10 border border-sky-400/20">
                      Protégé
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-8 py-4 border-t border-white/[0.08] bg-[#0c1018] flex items-center justify-between text-xs text-slate-400 shrink-0">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>A2F principale unique · Données JSONBin isolées par joueur.</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white font-bold transition-colors cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
