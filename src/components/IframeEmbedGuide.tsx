/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Code2,
  Copy,
  Eye,
  Layers,
  Monitor,
  Server,
  Smartphone,
  Tablet,
  User,
} from 'lucide-react';

interface IframeEmbedGuideProps {
  defaultPlayer?: string;
}

export const IframeEmbedGuide: React.FC<IframeEmbedGuideProps> = ({
  defaultPlayer = 'alpharomeo1500',
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [playerInput, setPlayerInput] = useState<string>(defaultPlayer || 'alpharomeo1500');
  const [initialView, setInitialView] = useState<'dashboard' | 'charts' | 'calendar'>('dashboard');
  const [iframeHeight, setIframeHeight] = useState<number>(880);
  const [previewWidth, setPreviewWidth] = useState<'full' | 'tablet' | 'mobile'>('full');
  const [showLivePreview, setShowLivePreview] = useState<boolean>(false);

  const cleanPlayer = useMemo(() => {
    const cleaned = playerInput.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    return cleaned || 'alpharomeo1500';
  }, [playerInput]);

  const currentAppUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://alleraudeuxmilleelo-5g11.vercel.app';

  const embedPath = initialView === 'dashboard' ? '/' : `/${initialView}`;
  const embedUrl = `${currentAppUrl}${embedPath}?embed=true&player=${encodeURIComponent(cleanPlayer)}`;

  const embedCode = `<iframe
  src="${embedUrl}"
  width="100%"
  height="${iframeHeight}"
  style="border:0;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,0.5);"
  loading="lazy"
  allow="clipboard-write"
  title="Road to 2000 Elo — Spectateur @${cleanPlayer}">
</iframe>`;

  const handleCopy = () => {
    navigator.clipboard.writeText(embedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(embedUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Code2 className="h-5 w-5" style={{ color: 'var(--app-accent)' }} />
          <span>Intégration En Iframe · Mode Vision Spectateur</span>
        </h2>
        <p className="text-xs text-slate-400">
          Définissez ci-dessous le joueur ciblé dans l&apos;URL de l&apos;iframe. Les visiteurs verront uniquement les statistiques, graphiques et progrès de ce joueur en lecture seule stricte.
        </p>
      </div>

      {/* Player & Embed Configurator + Code Card */}
      <div
        style={{ backgroundColor: 'var(--app-bg-card)' }}
        className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-4 sm:p-6 shadow-xl space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Joueur Chess.com affiché
            </label>
            <div className="relative">
              <User className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={playerInput}
                onChange={(e) => setPlayerInput(e.target.value)}
                placeholder="ex : alpharomeo1500"
                className="w-full rounded-xl border border-white/[0.1] bg-[#080b11] pl-8 pr-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Vue initiale dans l&apos;iframe
            </label>
            <select
              value={initialView}
              onChange={(e) => setInitialView(e.target.value as 'dashboard' | 'charts' | 'calendar')}
              className="w-full rounded-xl border border-white/[0.1] bg-[#080b11] px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="dashboard">Tableau de bord complet</option>
              <option value="charts">Graphique d&apos;évolution</option>
              <option value="calendar">Calendrier des paliers</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Hauteur (px)
            </label>
            <input
              type="number"
              min={480}
              max={1600}
              step={20}
              value={iframeHeight}
              onChange={(e) => setIframeHeight(Math.max(480, Math.min(1600, Number(e.target.value) || 880)))}
              className="w-full rounded-xl border border-white/[0.1] bg-[#080b11] px-3 py-2 text-xs font-mono text-white focus:border-sky-400 focus:outline-none tabular-nums"
            />
          </div>
        </div>

        <div className="rounded-xl border border-sky-400/25 bg-sky-500/[0.06] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="h-4 w-4 text-sky-400 shrink-0" />
            <span className="text-slate-300 truncate">
              Cible spectateur : <strong className="text-white font-mono">@{cleanPlayer}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/10 bg-[#080b11] hover:bg-white/[0.08] text-[11px] font-semibold text-slate-200 cursor-pointer"
            >
              {copiedUrl ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              <span>{copiedUrl ? 'Lien copié' : 'Copier l’URL'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLivePreview((p) => !p)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/40 text-[11px] font-bold text-sky-200 cursor-pointer"
            >
              <Eye className="h-3 w-3" />
              <span>{showLivePreview ? 'Masquer aperçu' : 'Tester en direct'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--app-accent)' }}>
            Code D&apos;Intégration Iframe (Spectateur @{cleanPlayer})
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#080b11] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500/40 hover:text-white transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Code copié !' : 'Copier le code'}</span>
          </button>
        </div>

        <pre className="overflow-x-auto rounded-xl bg-[#080b11] p-4 font-mono text-xs text-slate-300 border border-white/[0.08]">
          <code>{embedCode}</code>
        </pre>

        <p className="text-xs text-slate-400">
          Le paramètre <code className="text-sky-300">?embed=true&amp;player={cleanPlayer}</code> force le mode vision spectateur en lecture seule uniquement sur le joueur <strong className="text-white">@{cleanPlayer}</strong>, sans jamais exposer les comptes ni les outils d&apos;administration.
        </p>

        {showLivePreview && (
          <div className="space-y-3 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Prévisualisation Spectateur Iframe
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-[#080b11] p-1 border border-white/[0.08]">
                {(
                  [
                    { id: 'full', label: 'PC', icon: <Monitor className="h-3.5 w-3.5" /> },
                    { id: 'tablet', label: 'Tablette', icon: <Tablet className="h-3.5 w-3.5" /> },
                    { id: 'mobile', label: 'Mobile', icon: <Smartphone className="h-3.5 w-3.5" /> },
                  ] as const
                ).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setPreviewWidth(w.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                      previewWidth === w.id
                        ? 'bg-sky-400 text-[#080b11]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {w.icon}
                    <span>{w.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-center bg-black/40 rounded-2xl p-3 border border-white/[0.06]">
              <iframe
                key={embedUrl}
                src={embedUrl}
                style={{
                  width: previewWidth === 'mobile' ? '375px' : previewWidth === 'tablet' ? '768px' : '100%',
                  height: '580px',
                  border: 0,
                  borderRadius: '14px',
                }}
                title={`Aperçu Spectateur @${cleanPlayer}`}
              />
            </div>
          </div>
        )}
      </div>

      {/* Technical Specifications for Iframes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div
          style={{ backgroundColor: 'var(--app-bg-card)' }}
          className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider">
            <Layers className="h-4 w-4 text-sky-400" />
            <span>Spécifications &amp; Contraintes Respectées</span>
          </div>
          <ul className="space-y-2 text-xs text-slate-300">
            <li className="flex items-start gap-2">
              <span className="text-sky-400 font-bold">✓</span>
              <span><strong>Vision Spectateur verrouillée au joueur :</strong> L&apos;iframe lit uniquement le pseudo défini dans <code>?player=...</code> en lecture seule stricte (paramètres, messagerie et panel admin désactivés).</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-sky-400 font-bold">✓</span>
              <span><strong>Largeur 100% adaptative :</strong> Aucune largeur fixe rigide, s&apos;étire selon le conteneur hôte.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-sky-400 font-bold">✓</span>
              <span><strong>Zéro débordement horizontal :</strong> Grilles fluides avec <code>overflow-x: hidden</code> sur le layout principal.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-sky-400 font-bold">✓</span>
              <span><strong>Support complet dès 320 px :</strong> Utilisable sur smartphones étroits, tablettes et grands écrans.</span>
            </li>
          </ul>
        </div>

        <div
          style={{ backgroundColor: 'var(--app-bg-card)' }}
          className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider">
            <AlertCircle className="h-4 w-4 text-sky-400" />
            <span>Gestion Du Stockage Dégradé (Fallback)</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Certains navigateurs (Safari ITP, Chrome Privacy Sandbox) restreignent le <code>localStorage</code> tiers dans les iframes cross-origin.
          </p>
          <div className="rounded-lg bg-[#080b11] p-3 border border-white/[0.08] text-[11px] text-slate-400 space-y-1.5">
            <div className="font-semibold text-sky-400">Résilience automatique intégrée :</div>
            <p>
              1. En cas de blocage de <code>localStorage</code>, l&apos;application charge directement les statistiques publiques Chess.com du joueur ciblé en mémoire vive.
            </p>
            <p>
              2. L&apos;export CSV reste opérationnel à tout moment pour consulter les relevés.
            </p>
          </div>
        </div>
      </div>

      {/* Hosting & Deployment Instructions */}
      <div
        style={{ backgroundColor: 'var(--app-bg-card)' }}
        className="rounded-2xl border border-white/[0.08] bg-[#0e131d] p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider">
          <Server className="h-4 w-4 text-sky-400" />
          <span>Instructions D&apos;Hébergement &amp; En-têtes HTTP</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-4">
            <h4 className="font-bold text-white mb-1">1. En-tête X-Frame-Options</h4>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Pour autoriser l&apos;affichage en iframe, votre serveur web ne doit pas envoyer <code>X-Frame-Options: DENY</code>. Préférez <code>Content-Security-Policy: frame-ancestors *</code> ou le domaine de votre site hôte.
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-4">
            <h4 className="font-bold text-white mb-1">2. Multi-joueurs via URL</h4>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Changez simplement <code>player=pseudo</code> dans l&apos;attribut <code>src</code> pour afficher n&apos;importe quel joueur Chess.com dans une iframe dédiée.
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#080b11] p-4">
            <h4 className="font-bold text-white mb-1">3. Connexion API Chess.com</h4>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              L&apos;API publique Chess.com autorise le CORS avec <code>access-control-allow-origin: *</code>, permettant une mise à jour directe en lecture seule.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
