import Choix from './Choix';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import { MIME_ASSET, NOMS_STYLES_3D, THEMES_DA } from '../shared/api';
import type { AssetGlisse, AssetJoint, ImageJointe, InfoConversation, ChoixStyle3D, ModeExemple, ModePermission, Projet, Question, ReponseAsset, ReservationStudio, SourceExemple, Style3D, TypeAsset } from '../shared/api';
import { api, messageErreur, nomDe } from './api';
import { type Agent, type Element, type Etat, enAttente, etatDe, nomAgent, nomIa, useAgent, useAgents, useMagasin } from './agents';
import { changerMaquette, dessinerMaquette, useMaquette } from './maquettes';
import { BoutonConfier } from './BoutonConfier';
import { critiquerIdee, envoyerAClaude } from './demandesAgent';
import { CarteChatgpt, LigneAbonnement, useChatgptPret, useCompteChatgpt, useModelesChatgpt } from './Chatgpt';
import { SEUIL_FROID, dureeCache, estimer, formatCout, formatTokens, formatTokensCourt, seuilLong } from './couts';
import { useReservationStudio } from './reservationStudio';
import { cleBrouillon, ecrireBrouillonAgent, lireBrouillon, type ImageBrouillon } from './brouillons';
import { BoutonMicro } from './Dictee';
import { ApercuEcran } from './ApercuEcran';
import { ouvrirPalette } from './commandes';
import { t, tn, langueActuelle } from './i18n';
import { usePrefs } from './prefs';
import {
  IAlerte,
  IAppareil,
  IBulle,
  ICode,
  ICoche,
  ICopier,
  ICorbeille,
  ICrayon,
  ICube,
  IDiffuser,
  ILecture,
  IFichiers,
  IFleche,
  IGlobe,
  IAgrandir,
  IEpingle,
  IReduire,
  IHistorique,
  IImage,
  IListe,
  ILoupe,
  IOeil,
  IOutil,
  IRadar,
  ISon,
  IEtoile,
  IStats,
  IStop,
  ISync,
  ITerminal,
  ITrombone,
  IX,
} from './icones';

const TYPES_IMAGE = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const ICONES_ASSET: Record<TypeAsset, string> = { modele: '🧊', image: '🖼️', son: '🔊', musique: '🎵', script: '📜', autre: '📦' };
const MAX_COTE = 1600; // les images plus grandes sont réduites avant l'envoi

type ImagePrete = ImageBrouillon;

/** Lit une image, la réduit si besoin, et la renvoie prête à joindre. */
async function lireImage(f: File): Promise<ImagePrete> {
  const url = await new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => ko(r.error);
    r.readAsDataURL(f);
  });
  let media = f.type as ImageJointe['media'];
  let donnees = url.slice(url.indexOf(',') + 1);
  if (media !== 'image/gif') {
    // GIF laissé tel quel (le réduire enlèverait l'animation) ; le reste passe par un canvas.
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error(t('Image illisible : {nom}', { nom: f.name || t('image collée') })));
      i.src = url;
    });
    const k = Math.min(1, MAX_COTE / Math.max(img.naturalWidth, img.naturalHeight));
    if (k < 1 || f.size > 3_000_000) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      media = media === 'image/png' && f.size < 3_000_000 ? 'image/png' : 'image/jpeg';
      donnees = c.toDataURL(media, 0.88).split(',')[1];
    }
  }
  return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, nom: f.name || t('image collée'), media, donnees };
}

export const MODES: { id: ModePermission; nom: string; aide: string }[] = [
  { id: 'default', nom: 'Demander avant d’agir', aide: 'Claude demande avant de modifier des fichiers ou lancer des commandes.' },
  { id: 'acceptEdits', nom: 'Modifier sans demander', aide: 'Les modifications de fichiers passent toutes seules ; les commandes demandent encore.' },
  { id: 'plan', nom: 'Plan d’abord', aide: 'Claude explore et propose un plan, sans rien modifier.' },
  { id: 'auto', nom: 'Automatique', aide: 'Un classifieur accepte ou refuse les actions à ta place.' },
];
const MODELES = [
  { id: '', nom: 'Par défaut', aide: 'Le modèle choisi par défaut' },
  { id: 'claude-opus-5-6', nom: 'Opus 5.6', aide: 'Travaux complexes et tâches courantes' },
  { id: 'claude-opus-5-5', nom: 'Opus 5.5', aide: 'Travaux complexes et tâches courantes' },
  { id: 'claude-sonnet-5-6', nom: 'Sonnet 5.6', aide: 'Le plus efficace pour les tâches simples' },
  { id: 'claude-sonnet-5-5', nom: 'Sonnet 5.5', aide: 'Le plus efficace pour les tâches simples' },
  { id: 'claude-fable-5-2', nom: 'Fable 5.2', aide: 'Pour les défis les plus durs' },
  { id: 'claude-haiku-5-5', nom: 'Haiku 5.5', aide: 'Le plus rapide pour les réponses courtes' },
  { id: 'claude-fable-5-1', nom: 'Fable 5.1', aide: 'Le plus capable, tâches très longues' },
  { id: 'claude-haiku-4-5', nom: 'Haiku 4.5', aide: 'Le plus rapide pour les réponses courtes' },
];
const EFFORTS = [
  { id: 'low', nom: 'Faible' },
  { id: 'medium', nom: 'Moyen' },
  { id: 'high', nom: 'Élevé' },
  { id: 'xhigh', nom: 'Très élevé' },
  { id: 'max', nom: 'Maximum' },
];

const NOMS_EFFORT: Record<string, string> = { ...Object.fromEntries(EFFORTS.map((x) => [x.id, x.nom])), minimal: 'Minimal', ultra: 'Ultra' };

/** Menu modèle + effort (comme dans VS Code). */
function MenuModele({ agent, magasin, auto }: { agent: Agent; magasin: ReturnType<typeof useMagasin>; auto: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const racine = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: PointerEvent) => {
      if (!racine.current?.contains(e.target as Node)) setOuvert(false);
    };
    window.addEventListener('pointerdown', fermer);
    return () => window.removeEventListener('pointerdown', fermer);
  }, [ouvert]);
  const deChatgpt = useModelesChatgpt();
  const modeles = agent.fournisseur ? [MODELES[0], ...deChatgpt] : MODELES;
  const modele = modeles.find((m) => m.id === agent.modele) ?? { ...MODELES[0], ...(agent.modele ? { nom: agent.modele } : {}) };
  // ChatGPT : les niveaux d'effort dépendent du modèle.
  const niveaux = agent.fournisseur ? (deChatgpt.find((m) => m.id === agent.modele) ?? deChatgpt[0])?.efforts : undefined;
  const efforts = niveaux?.length ? niveaux.map((id) => ({ id, nom: NOMS_EFFORT[id] ?? id })) : EFFORTS.slice(0, agent.fournisseur ? 3 : undefined);
  const effort = efforts.find((x) => x.id === agent.effort);
  const rang = efforts.findIndex((x) => x.id === agent.effort);
  return (
    <div className="menu-modele" ref={racine}>
      <button className="menu-modele-bouton" onClick={() => setOuvert((v) => !v)}>
        {t(modele.nom)}
        {effort ? ` · ${t(effort.nom)}` : auto ? ` · ${t('effort auto')}` : ''}
      </button>
      {ouvert && (
        <div className="menu-modele-liste">
          <div className="menu-modele-titre">{t('Choisir un modèle')}</div>
          {modeles.map((m) => (
            <button key={m.id} className={`menu-modele-ligne ${m.id === agent.modele ? 'actif' : ''}`} onClick={() => magasin.changerModele(agent.id, m.id)}>
              <span>
                <b>{t(m.nom)}</b>
                <small>{t(m.aide)}</small>
              </span>
              {m.id === agent.modele && <ICoche width={14} height={14} />}
            </button>
          ))}
          <div className="menu-modele-effort">
            <span>
              {t('Effort')} <small>({effort ? t(effort.nom) : auto ? t('auto, d’après chaque message') : t('Par défaut')})</small>
            </span>
            <span className="menu-modele-points">
              {efforts.map((x, i) => (
                <button
                  key={x.id}
                  title={t(x.nom)}
                  className={`${i <= rang ? 'plein' : ''} ${i === rang ? 'courant' : ''}`}
                  onClick={() => magasin.changerEffort(agent.id, agent.effort === x.id ? '' : x.id)}
                />
              ))}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export const LIBELLES_ETAT: Record<Etat, string> = {
  pret: 'Prêt',
  travail: 'Au travail',
  attente: 'Attend ta réponse',
  erreur: 'Erreur',
};

const echapper = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Bloc de code avec son bouton « Copier ». Un texte (prompt, message) passe à la ligne ; du vrai code ou un schéma en colonnes défile de côté. */
const markdownChat = new Marked({
  renderer: {
    code({ text, lang }) {
      const langue = (lang ?? '').trim().split(/\s+/)[0].toLowerCase();
      const prose = ['', 'text', 'txt', 'plaintext', 'markdown', 'md', 'prompt'].includes(langue) && !/[\u2500-\u257f]/.test(text);
      const nom = echapper(t('Copier'));
      return `<div class="bloc-code${prose ? ' prose' : ''}"><button type="button" class="copier-bloc" title="${nom}" aria-label="${nom}"></button><pre><code>${echapper(text)}\n</code></pre></div>`;
    },
  },
});

function md(texte: string): string {
  return DOMPurify.sanitize(markdownChat.parse(texte, { async: false, gfm: true, breaks: true }) as string, { ADD_ATTR: ['target'] });
}

/** Texte Markdown du chat. Les boutons « Copier » des blocs sont dans le HTML : un seul clic écouté ici pour tous. */
function TexteMarkdown({ texte, className = 'markdown' }: { texte: string; className?: string }) {
  const html = useMemo(() => ({ __html: md(texte) }), [texte]);
  return (
    <div
      className={className}
      dangerouslySetInnerHTML={html}
      onClick={(e) => {
        const bouton = (e.target as HTMLElement).closest<HTMLButtonElement>('.copier-bloc');
        const code = bouton?.parentElement?.querySelector('pre')?.textContent;
        if (!bouton || !code) return;
        const nommer = (nom: string) => {
          bouton.title = nom;
          bouton.setAttribute('aria-label', nom);
        };
        void api.copier(code.replace(/\n$/, '')).then(() => {
          bouton.classList.add('copie');
          nommer(t('Copié'));
          setTimeout(() => {
            bouton.classList.remove('copie');
            nommer(t('Copier'));
          }, 1500);
        });
      }}
    />
  );
}

/** Bouton sous un message (à gauche, visible au survol) : copie son texte d'origine, puis montre une coche. */
function BoutonCopier({ texte }: { texte: string }) {
  const [copie, setCopie] = useState(false);
  useEffect(() => {
    if (!copie) return;
    const m = setTimeout(() => setCopie(false), 1500);
    return () => clearTimeout(m);
  }, [copie]);
  const nom = copie ? t('Copié') : t('Copier le message');
  return (
    <button className={`bouton-copier ${copie ? 'copie' : ''}`} title={nom} aria-label={nom} onClick={() => void api.copier(texte).then(() => setCopie(true))}>
      {copie ? <ICoche width={11} height={11} /> : <ICopier width={11} height={11} />}
    </button>
  );
}

/** Sous une réponse de Claude : ChatGPT en cherche les défauts (visible au survol, si ChatGPT est connecté). */
function BoutonCritique({ onClick }: { onClick: () => void }) {
  return (
    <span className="actions-ia ia-chatgpt">
      <button className="bouton-ia" title={t('ChatGPT cherche les défauts de cette réponse, sans rien modifier')} onClick={onClick}>
        {t('Critique cette idée')}
      </button>
    </span>
  );
}

const chaine = (v: unknown) => (typeof v === 'string' ? v : '');

interface Description {
  icone: React.ReactNode;
  verbe: string; // pour la ligne d'outil
  enCours: string; // pour la ligne d'activité
  detail: string;
  fichier?: string;
  externe?: boolean; // outil MCP (Studio, Blender…)
}

/** Libellé lisible d'un appel d'outil. */
function decrire(nom: string, e: Record<string, unknown>): Description {
  const d = decrireBrut(nom, e);
  return { ...d, verbe: t(d.verbe), enCours: t(d.enCours), detail: t(d.detail) };
}

function decrireBrut(nom: string, e: Record<string, unknown>): Description {
  const f = chaine(e.file_path) || chaine(e.notebook_path);
  const i = (I: (p: React.SVGProps<SVGSVGElement>) => React.ReactElement) => <I width={14} height={14} />;
  switch (nom) {
    case 'Read':
      return { icone: i(IOeil), verbe: 'Lecture', enCours: 'lit', detail: nomDe(f), fichier: f };
    case 'Write':
      return { icone: i(IFichiers), verbe: 'Création', enCours: 'crée', detail: nomDe(f), fichier: f };
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return { icone: i(ICrayon), verbe: 'Modification', enCours: 'modifie', detail: nomDe(f), fichier: f };
    case 'Bash':
    case 'PowerShell':
      return { icone: i(ITerminal), verbe: 'Commande', enCours: 'lance', detail: chaine(e.description) || chaine(e.command) };
    case 'Glob':
    case 'Grep':
      return { icone: i(ILoupe), verbe: 'Recherche', enCours: 'cherche', detail: chaine(e.pattern) };
    case 'WebFetch':
      return { icone: i(IGlobe), verbe: 'Page web', enCours: 'lit la page', detail: chaine(e.url) };
    case 'WebSearch':
      return { icone: i(IGlobe), verbe: 'Recherche web', enCours: 'cherche sur le web', detail: chaine(e.query) };
    case 'TodoWrite':
      return { icone: i(IListe), verbe: 'Tâches', enCours: 'organise ses tâches', detail: '' };
    case 'Skill':
      return { icone: i(IListe), verbe: 'Skill', enCours: 'lit le skill', detail: chaine(e.skill).replace(/^lupo:/, '') };
    case 'Task':
    case 'Agent':
      return { icone: i(IBulle), verbe: 'Sous-agent', enCours: 'délègue', detail: chaine(e.description) };
    case 'mcp__logiciel__generer_modele':
      return { icone: i(ICube), verbe: 'Meshy', enCours: 'génère le modèle 3D', detail: chaine(e.nom) };
    case 'mcp__logiciel__generer_son':
      return {
        icone: i(ISon),
        verbe: 'ElevenLabs',
        enCours: e.type === 'musique' ? 'compose la musique' : e.type === 'voix' ? 'enregistre la voix' : 'crée le son',
        detail: chaine(e.nom),
      };
    case 'mcp__logiciel__generer_image':
      return { icone: i(IImage), verbe: 'Image', enCours: 'dessine', detail: chaine(e.nom) };
    case 'mcp__logiciel__retoucher_image':
      return { icone: i(IImage), verbe: 'Éditeur d’images', enCours: 'travaille l’image', detail: nomDe(chaine(e.sortie)) };
    case 'mcp__logiciel__image_vers_ecran':
      return { icone: i(IImage), verbe: 'Écran Roblox', enCours: 'fabrique l’écran', detail: chaine(e.nom) };
    case 'mcp__logiciel__studio_capture': {
      const vues = Array.isArray(e.vues) ? e.vues.length : 0;
      return {
        icone: i(IAppareil),
        verbe: 'Capture Studio',
        enCours: 'regarde Studio',
        detail: [chaine(e.cible), vues > 1 ? t('{n} vues', { n: vues }) : ''].filter(Boolean).join(' · ') || 'vue actuelle',
      };
    }
    case 'mcp__logiciel__studio_rafale':
      return {
        icone: i(IAppareil),
        verbe: 'Rafale Studio',
        enCours: 'filme Studio',
        detail: [chaine(e.cible), t('{n} images', { n: typeof e.images === 'number' ? e.images : 8 })].filter(Boolean).join(' · '),
      };
    case 'mcp__logiciel__studio_arbre':
      return { icone: i(IListe), verbe: 'Arbre Studio', enCours: 'parcourt le jeu', detail: chaine(e.chemin) || 'services' };
    case 'mcp__logiciel__studio_verifier_map':
      return { icone: i(ILoupe), verbe: 'Vérification map', enCours: 'inspecte la map', detail: chaine(e.cible) || 'Workspace' };
    case 'mcp__logiciel__studio_logs':
      return { icone: i(ITerminal), verbe: 'Sortie Studio', enCours: 'lit la sortie de Studio', detail: chaine(e.filtre) || chaine(e.niveau) };
    case 'mcp__logiciel__studio_code': {
      const premiere =
        chaine(e.code)
          .split('\n')
          .find((l) => l.trim() && !l.trim().startsWith('--')) ?? '';
      return { icone: i(ICode), verbe: 'Code Studio', enCours: 'agit dans Studio', detail: premiere.trim().slice(0, 80) };
    }
    case 'mcp__logiciel__studio_playtest':
      return {
        icone: i(ILecture),
        verbe: 'Playtest',
        enCours: 'teste le jeu',
        detail: [e.mode === 'serveur' ? 'serveur seul' : 'avec joueur', chaine(e.code) ? 'test' : ''].filter(Boolean).join(' · '),
      };
    case 'mcp__logiciel__voir_animation': {
      const n = Array.isArray(e.temps) ? e.temps.length : typeof e.images === 'number' ? e.images : 8;
      return { icone: i(IOeil), verbe: 'Vérification', enCours: 'regarde l’animation', detail: [nomDe(chaine(e.fichier)), t('{n} images', { n })].join(' · ') };
    }
    case 'mcp__logiciel__voir_ecran':
      return {
        icone: i(IOeil),
        verbe: 'Vérification',
        enCours: 'regarde l’écran',
        detail: [nomDe(chaine(e.fichier)), Array.isArray(e.appareils) ? e.appareils.join(', ') : 'téléphone, ordinateur'].join(' · '),
      };
    case 'mcp__logiciel__voir_effet':
      return { icone: i(IOeil), verbe: 'Vérification', enCours: 'regarde l’effet', detail: nomDe(chaine(e.fichier)) };
    case 'mcp__logiciel__voir_cinematique':
      return { icone: i(IOeil), verbe: 'Vérification', enCours: 'regarde la cinématique', detail: nomDe(chaine(e.fichier)) };
    case 'mcp__logiciel__stats_jeu':
      return { icone: i(IStats), verbe: 'Statistiques', enCours: 'lit les chiffres du jeu', detail: typeof e.jours === 'number' ? t('{n} jours', { n: e.jours }) : '' };
    case 'mcp__logiciel__passes_jeu':
      return {
        icone: i(IEtoile),
        verbe: 'Game Passes',
        enCours: e.action === 'creer' ? 'crée un Game Pass' : 'lit les Game Passes',
        detail: e.action === 'creer' ? [chaine(e.nom), typeof e.prix === 'number' ? `${e.prix} R$` : ''].filter(Boolean).join(' · ') : '',
      };
    case 'mcp__logiciel__pubs_miniatures':
      return { icone: i(IImage), verbe: 'Pubs et miniatures', enCours: 'regarde tes miniatures et tes pubs', detail: chaine(e.image) };
    case 'mcp__logiciel__erreurs_joueurs':
      return { icone: i(IAlerte), verbe: 'Erreurs des joueurs', enCours: 'regarde les erreurs des joueurs', detail: e.action === 'retirer' ? chaine(e.note) : '' };
    case 'mcp__logiciel__marche_roblox':
      return {
        icone: i(IRadar),
        verbe: 'Marché Roblox',
        enCours: 'regarde le marché Roblox',
        detail: chaine(e.texte) || chaine(e.jeu) || (Array.isArray(e.noms) ? e.noms.join(', ') : '') || (e.action === 'tendances' ? 'tendances' : ''),
      };
    case 'mcp__logiciel__videos_youtube':
      return {
        icone: i(ILecture),
        verbe: 'YouTube',
        enCours: e.action === 'chercher' ? 'cherche des vidéos' : 'regarde une vidéo',
        detail: chaine(e.texte) || chaine(e.video),
      };
    case 'mcp__logiciel__voir_inspirations':
      return { icone: i(IImage), verbe: 'Inspirations', enCours: 'regarde tes inspirations', detail: chaine(e.texte) };
    case 'mcp__logiciel__retenir':
      return { icone: i(IBulle), verbe: e.portee === 'partout' ? 'Mémoire (tous les projets)' : 'Mémoire', enCours: 'retient', detail: chaine(e.texte) };
    case 'mcp__logiciel__noter_conception':
      if (e.suivi === true)
        return { icone: i(ICrayon), verbe: 'Suivi du jeu', enCours: 'écrit dans la note', detail: e.action === 'retirer' ? 'retrait' : e.action === 'remplacer' ? 'correction' : 'ajout' };
      return {
        icone: i(ICrayon),
        verbe: e.action === 'retirer' ? 'Note de conception (retrait)' : e.action === 'remplacer' ? 'Note de conception (correction)' : 'Note de conception',
        enCours: 'écrit dans la note',
        detail: chaine(e.note),
      };
    case 'mcp__logiciel__oublier':
      return { icone: i(IBulle), verbe: 'Oubli', enCours: 'oublie', detail: chaine(e.texte) };
    case 'mcp__logiciel__montrer_modele': {
      const m = chaine(e.fichier);
      return { icone: i(ICube), verbe: 'Aperçu', enCours: 'ouvre l’aperçu de', detail: nomDe(m), fichier: /^[a-z]:[\\/]/i.test(m) ? m : undefined };
    }
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(nom);
  if (mcp) {
    const serveur = mcp[1].replace(/_/g, ' ');
    return { icone: i(IOutil), verbe: serveur, enCours: t('travaille dans {serveur}', { serveur }), detail: mcp[2].replace(/_/g, ' '), externe: true };
  }
  return { icone: i(IOutil), verbe: nom, enCours: t('utilise {nom}', { nom }), detail: '' };
}

export function PastilleEtat({ etat }: { etat: Etat }) {
  return (
    <span className={`pastille-etat ${etat}`}>
      <span className="point" />
      {t(LIBELLES_ETAT[etat])}
    </span>
  );
}

/** Redessine toutes les 15 s (minuteur du cache, bandeau du cache froid). */
function useTic() {
  const [, tic] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tic((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, []);
}

/** Minuteur du cache du prompt (comme dans VS Code) : 1 h (ou 5 min) après la dernière activité de Claude. */
function MinuteurCache({ agent }: { agent: Agent }) {
  useTic();
  if (!agent.chaud || !agent.sessionId || !agent.elements.length || agent.enCours) return null;
  const reste = agent.chaud + dureeCache(agent.contexte) - Date.now();
  const min = Math.ceil(reste / 60000);
  const froid = reste <= 0;
  return (
    <span
      className={`minuteur-cache ${froid ? 'froid' : min <= 5 ? 'bientot' : ''}`}
      title={
        froid
          ? t('Le cache du prompt est froid : le prochain message relit toute la conversation (plus lent et plus cher).')
          : t('Cache du prompt chaud : il reste environ {min} min. Écris avant la fin pour garder des messages rapides et peu chers.', { min })
      }
    >
      {froid ? t('Cache froid') : t('Cache {min} min', { min })}
    </span>
  );
}

/** Faut-il le bandeau « conversation longue / cache froid » ? Seulement quand l'agent ne fait rien. */
function alerteContexte(a: Agent, maintenant: number) {
  const c = a.contexte;
  if (!c || a.enCours || a.fiche || a.aEnvoyer || enAttente(a) || !a.sessionId || !a.elements.length) return null;
  const froid = !a.chaud || maintenant > a.chaud + dureeCache(c);
  const long = c.tokens >= seuilLong(c);
  if (!long && !(froid && c.tokens >= SEUIL_FROID)) return null;
  // Fermé : revient 10 % plus loin, ou quand le cache refroidit.
  const ig = a.alerteIgnoree;
  if (ig && c.tokens < ig.tokens + 0.1 * c.max && !(froid && !ig.froid)) return null;
  return { c, froid, long };
}

/** Coûts du bandeau en dollars ou en tokens (choix gardé sur ce PC, partagé par tous les agents). */
type UniteCout = 'dollars' | 'tokens';
const CLE_UNITE = 'lupo.cout.unite';
function lireUnite(): UniteCout {
  try {
    // Tokens par défaut (choix de l'utilisateur) ; dollars seulement si on l'a choisi.
    return localStorage.getItem(CLE_UNITE) === 'dollars' ? 'dollars' : 'tokens';
  } catch {
    return 'tokens';
  }
}
function useUniteCout(): [UniteCout, (u: UniteCout) => void] {
  const [u, setU] = useState(lireUnite);
  useEffect(() => {
    const f = () => setU(lireUnite());
    window.addEventListener('lupo:unite-cout', f);
    return () => window.removeEventListener('lupo:unite-cout', f);
  }, []);
  const changer = (x: UniteCout) => {
    try {
      localStorage.setItem(CLE_UNITE, x);
    } catch {
      /* stockage indisponible : le choix vaut pour ce bandeau seulement */
    }
    setU(x);
    window.dispatchEvent(new Event('lupo:unite-cout'));
  };
  return [u, changer];
}

/**
 * Bandeau au-dessus de la saisie : la conversation devient longue, ou son cache est froid.
 * Propose de repartir avec une fiche de passation, de vider, ou de continuer ici, avec le coût de chaque choix.
 */
function BandeauContexte({ agent, parCle }: { agent: Agent; parCle: boolean }) {
  useTic();
  const magasin = useMagasin();
  const [unite, setUnite] = useUniteCout();
  const al = alerteContexte(agent, Date.now());
  if (!al) return null;
  const { c, froid, long } = al;
  const e = estimer(c, froid);
  const lg = langueActuelle() === 'en' ? 'en' : 'fr';
  const cout = (x: number) => formatCout(x, lg);
  const enTokens = (x: number) => `≈ ${formatTokensCourt(x, lg)}`;
  // Ce qu'affiche chaque pilule : dollars, ou tokens lus par Claude.
  const montant = (dollars: number, tokens: number) => (unite === 'tokens' ? enTokens(tokens) : cout(dollars));
  const tokens = (c.estime ? '~' : '') + formatTokens(c.tokens, lg);
  // Les explications sont dans les infobulles : le bandeau reste court.
  const note =
    t('Estimations au prix de l’API ({modele}, environ {r} requêtes par message).', {
      modele: c.modele || t('modèle par défaut'),
      r: Math.round(c.requetes * 10) / 10,
    }) + (!parCle ? '\n' + t('Avec l’abonnement, ce n’est pas facturé : ça compte dans tes limites d’utilisation.') : '');
  const T = e.tokens;
  const choix = [
    {
      nom: t('Nouvelle conversation avec la fiche'),
      cout: montant(e.neuf, T.neuf),
      aide: [
        e.ficheParHaiku
          ? t('Haiku écrit la fiche à partir du texte de la conversation (le cache est froid, c’est bien moins cher).')
          : t('Claude écrit lui-même la fiche pendant que le cache est chaud.'),
        t('Prochain message {a} (fiche comprise), puis {b} par message', { a: montant(e.neuf, T.neuf), b: montant(e.neufSuite, T.neufSuite) }),
      ],
      principal: true,
      f: () => void magasin.nouvelleAvecFiche(agent.id),
    },
    {
      nom: t('Vider'),
      cout: '',
      aide: [t('Claude repart de zéro, sans fiche. L’ancienne conversation reste dans l’historique.')],
      f: () => magasin.vider(agent.id),
    },
    {
      nom: t('Continuer ici'),
      cout: montant(e.ici, T.ici),
      aide: [
        froid ? t('Toute la conversation est relue et remise en cache.') : t('Rien ne change.'),
        t('Prochain message {a}, puis {b} par message', { a: montant(e.ici, T.ici), b: montant(e.iciSuite, T.iciSuite) }),
      ],
      f: () => magasin.ignorerAlerte(agent.id, froid),
    },
  ];
  return (
    <div className={`bandeau-contexte ${froid ? 'froid' : ''}`}>
      <div className="bandeau-contexte-tete" title={note}>
        <span className="bandeau-contexte-titre">
          <strong>{long ? t('Conversation longue') : t('Cache froid')}</strong>
          {' · '}
          {t('{tokens} tokens', { tokens })}
          {long && froid ? ` · ${t('cache froid')}` : ''}
          <span className="attenue"> · {t('prochain message :')}</span>
        </span>
        <div
          className="unite-cout"
          role="group"
          title={
            unite === 'tokens'
              ? t('Tokens que Claude lit pour le prochain message (chaque étape relit toute la conversation).')
              : t('Coût estimé au prix de l’API.')
          }
        >
          {(['dollars', 'tokens'] as const).map((u) => (
            <button key={u} className={unite === u ? 'actif' : ''} onClick={() => setUnite(u)}>
              {u === 'dollars' ? '$' : t('Tokens')}
            </button>
          ))}
        </div>
        <button
          className="bouton-icone"
          title={t('Fermer (le message reviendra si la conversation grandit encore)')}
          onClick={() => magasin.ignorerAlerte(agent.id, froid)}
        >
          <IX width={12} height={12} />
        </button>
      </div>
      <div className="bandeau-contexte-choix">
        {choix.map((x) => (
          <button key={x.nom} className={`choix-contexte ${x.principal ? 'principal' : ''}`} title={x.aide.join('\n')} onClick={x.f}>
            <span className="choix-nom">{x.nom}</span>
            {x.cout && <span className="choix-cout">{x.cout}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Début d'une conversation qui reprend une autre avec sa fiche de passation. */
function CartePassation({
  el,
  enAttenteEnvoi,
  ouvrirFichier,
}: {
  el: Extract<Element, { k: 'passation' }>;
  enAttenteEnvoi: boolean;
  ouvrirFichier: (c: string) => void;
}) {
  const [ouverte, setOuverte] = useState(false);
  return (
    <div className="carte-passation">
      <div className="carte-passation-tete">
        <IListe width={14} height={14} />
        <span className="carte-passation-titre">{t('Suite de « {titre} », avec sa fiche de passation', { titre: el.titreSource || t('conversation') })}</span>
        <button className="bouton" onClick={() => setOuverte((v) => !v)}>
          {ouverte ? t('Masquer la fiche') : t('Voir la fiche')}
        </button>
        {el.chemin && (
          <button className="bouton-icone" title={t('Ouvrir le fichier de la fiche')} onClick={() => ouvrirFichier(el.chemin!)}>
            <IFichiers width={13} height={13} />
          </button>
        )}
      </div>
      <p className="carte-passation-aide">
        {enAttenteEnvoi
          ? t('La fiche et les deux derniers échanges seront donnés à Claude avec ton premier message.')
          : t('Claude a reçu la fiche avec le premier message.')}
        {el.parHaiku ? ' ' + t('Fiche écrite par Haiku.') : ''}
      </p>
      {ouverte && <TexteMarkdown className="carte-passation-fiche markdown" texte={el.fiche} />}
    </div>
  );
}

/** Badge de la réservation de Studio : cet agent pilote Studio, ou attend son tour. */
function BadgeStudio({ agentId, reservation, agents }: { agentId: string; reservation: ReservationStudio; agents: Agent[] }) {
  const nom = (id: string | null) => {
    const a = agents.find((x) => x.id === id);
    return a ? nomAgent(a) : t('un autre agent');
  };
  if (reservation.pilote === agentId) {
    const n = reservation.attente.length;
    return (
      <span
        className="badge-studio pilote"
        title={
          t('Cet agent a Studio pour lui (captures, code, playtest) jusqu’à la fin de son tour ou 3 min sans action.') +
          (n ? '\n' + t('En attente : {liste}.', { liste: reservation.attente.map(nom).join(', ') }) : '')
        }
      >
        Studio{n ? ` · ${t('{n} en attente', { n })}` : ''}
      </span>
    );
  }
  const place = reservation.attente.indexOf(agentId);
  if (place < 0) return null;
  return (
    <span
      className="badge-studio attente"
      title={t('{agent} utilise Studio. Cet agent attend son tour ({rang} dans la file) et reprendra tout seul.', {
        agent: nom(reservation.pilote),
        rang: t(place ? '{n}e' : '{n}er', { n: place + 1 }),
      })}
    >
      {t('Studio occupé')}
      {place ? ` · ${t('{n}e', { n: place + 1 })}` : ''}
    </span>
  );
}

/** Ligne vivante : ce que fait Claude, depuis combien de temps. */
function LigneActivite({ agent, attendStudio }: { agent: Agent; attendStudio?: string | null }) {
  const [, tic] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tic((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((Date.now() - agent.debut) / 1000));
  const etat = etatDe(agent);

  const ia = nomIa(agent);
  let texte = t('{ia} réfléchit…', { ia });
  let classe = '';
  if (agent.routage) {
    texte = t('Lupo choisit : réponse rapide ou agent complet…');
  } else if (etat === 'attente') {
    texte = t('En attente de ta réponse…');
    classe = 'attente';
  } else if (attendStudio) {
    // L'outil Studio est demandé mais un autre agent a Studio : il ne tourne pas encore.
    texte = t('Claude attend son tour pour Studio ({agent} l’utilise)…', { agent: attendStudio });
    classe = 'attente';
  } else {
    const outil = [...agent.elements].reverse().find((x): x is Extract<Element, { k: 'outil' }> => x.k === 'outil');
    if (outil && outil.resultat === undefined) {
      const d = decrire(outil.nom, outil.entree);
      texte = `${ia} ${d.enCours}${d.detail ? ` ${d.detail}` : ''}…${outil.progres ? ` · ${outil.progres}` : ''}`;
      if (d.externe) classe = 'externe';
    }
  }
  return (
    <div className={`ligne-activite ${classe}`}>
      <span className="etoile">✻</span>
      <span className="activite-texte">{texte}</span>
      <span className="attenue">{t('({s} s · Échap pour arrêter)', { s })}</span>
    </div>
  );
}

/** Une ligne pour la carte d'un agent (mode Focus) : ce qu'il demande, ce qu'il fait, ou la dernière chose dite. */
export function resumeAgent(agent: Agent): string {
  if (agent.routage) return t('Lupo choisit : réponse rapide ou agent complet…');
  for (const x of agent.elements) {
    if (!('demande' in x) || x.statut) continue;
    if (x.k === 'question') return x.questions[0]?.question ?? '';
    if (x.k === 'choix') return x.question;
    if (x.k === 'validation') return t('Asset à valider : {nom}', { nom: x.nom });
    if (x.k === 'permission') {
      const d = decrire(x.outil, x.entree);
      return t('Autoriser : {action}', { action: `${d.verbe} ${d.detail}`.trim() });
    }
    return t('En attente de ta réponse…');
  }
  for (const x of agent.elements.toReversed()) {
    if (x.k === 'outil' && x.resultat === undefined && agent.enCours) {
      const d = decrire(x.nom, x.entree);
      return `${nomIa(agent)} ${d.enCours} ${d.detail}`.trim();
    }
    if (x.k === 'info' && x.erreur) return x.texte;
    if (x.k === 'user') return t('Toi : {texte}', { texte: x.texte.trim().split('\n')[0] });
    if (x.k === 'texte' || x.k === 'rapide') {
      // Dernière ligne écrite, sans les marques Markdown (ni les lignes de code ou de tableau vides de sens).
      const lignes = x.texte.split('\n').map((l) => l.replace(/^[\s>#|*+-]+/, '').replace(/[*`|]+/g, '').trim());
      const derniere = lignes.findLast((l) => /[\p{L}\p{N}]/u.test(l));
      if (derniere) return derniere;
    }
  }
  return '';
}

/** Avant le premier message, la session n'a pas encore donné sa liste : quelques commandes courantes. */
const COMMANDES_DEFAUT = ['compact', 'context', 'usage', 'clear', 'init', 'review', 'security-review'];

/** Explications courtes (en français) des commandes courantes ; sinon celle donnée par la session. */
const AIDE_COMMANDES: Record<string, string> = {
  clear: 'Nouvelle conversation (l’ancienne reste dans l’historique)',
  compact: 'Résume la conversation pour libérer de la place',
  context: 'Montre ce qui remplit la mémoire de la conversation',
  usage: 'Montre ta consommation et tes limites',
  cost: 'Montre le coût de la conversation',
  init: 'Crée un fichier CLAUDE.md qui décrit le projet',
  review: 'Fait relire le code par Claude',
  'code-review': 'Cherche les bugs dans les changements récents',
  'security-review': 'Cherche les failles de sécurité dans les changements',
  simplify: 'Nettoie et simplifie le code modifié',
  'pr-comments': 'Récupère les commentaires d’une pull request GitHub',
  'release-notes': 'Affiche les nouveautés de Claude Code',
  todos: 'Montre la liste des tâches en cours',
  model: 'Change le modèle de Claude',
  memory: 'Ouvre les fichiers de mémoire (CLAUDE.md)',
  mcp: 'Gère les serveurs MCP',
  help: 'Affiche l’aide',
};

interface Props {
  agentId: string;
  projet: Projet;
  actif?: boolean;
  compact?: boolean;
  /** Ce chat occupe toute la section ; bouton affiché si `onAgrandir` est donné. */
  agrandi?: boolean;
  onAgrandir?: () => void;
  /** Mode Focus : ce chat garde sa place ; bouton affiché si `onEpingler` est donné. */
  epingle?: boolean;
  onEpingler?: () => void;
  onActiver?: () => void;
  onOuvrirFichier: (c: string) => void;
}

export function PanneauAgent({ agentId, projet, actif, compact, agrandi, onAgrandir, epingle, onEpingler, onActiver, onOuvrirFichier }: Props) {
  const agent = useAgent(agentId);
  const magasin = useMagasin();
  const { diffusion, brouillon } = useAgents();
  // Le brouillon (texte + pièces jointes) survit à un changement de section : le panneau est démonté, pas son contenu.
  const cleBrou = cleBrouillon(projet.chemin, agentId);
  const [saisieLocale, setSaisieLocale] = useState(() => lireBrouillon(cleBrou).saisie);
  // « Diffuser les frappes » : tous les agents partagent la même saisie (celle du magasin).
  const saisie = diffusion ? brouillon : saisieLocale;
  const setSaisie = (t: string) => (diffusion ? magasin.ecrireBrouillon(t) : setSaisieLocale(t));
  const [historique, setHistorique] = useState(false);
  const [choixCmd, setChoixCmd] = useState(0);
  const [cmdFermee, setCmdFermee] = useState(false);
  const fil = useRef<HTMLDivElement>(null);
  const enBas = useRef(true);
  const zone = useRef<HTMLTextAreaElement>(null);
  const choixFichier = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<ImagePrete[]>(() => lireBrouillon(cleBrou).images);
  const [fichiers, setFichiers] = useState<string[]>(() => lireBrouillon(cleBrou).fichiers);
  const [assetsJoints, setAssetsJoints] = useState<AssetGlisse[]>(() => lireBrouillon(cleBrou).assets);
  useEffect(() => {
    ecrireBrouillonAgent(cleBrou, { saisie: saisieLocale, images, fichiers, assets: assetsJoints });
  }, [cleBrou, saisieLocale, images, fichiers, assetsJoints]);
  // Texte posé dans la saisie depuis ailleurs (ex. l'id d'un son de l'onglet Sons) : relu sans rien envoyer.
  useEffect(() => {
    const f = (e: Event) => {
      if ((e as CustomEvent<{ cle: string }>).detail.cle === cleBrou) setSaisieLocale(lireBrouillon(cleBrou).saisie);
    };
    window.addEventListener('lupo:brouillon', f);
    return () => window.removeEventListener('lupo:brouillon', f);
  }, [cleBrou]);
  const [erreurJointe, setErreurJointe] = useState('');
  /** Bouton « + d'effort » : un niveau d'effort au-dessus pour le prochain message seulement. */
  const [plusEffort, setPlusEffort] = useState(false);
  const routageAuto = usePrefs().routageAuto;
  const [survol, setSurvol] = useState(false);
  const reservation = useReservationStudio(projet.chemin);
  const { agents } = useAgents();
  const chatgpt = agent?.fournisseur === 'chatgpt';
  const compteChatgpt = useCompteChatgpt(chatgpt);
  const chatgptPret = useChatgptPret();
  /** Demande de l'utilisateur à laquelle répond l'élément `i`. */
  const questionAvant = (i: number) => agent?.elements.slice(0, i).findLast((x) => x.k === 'user')?.texte;
  const aConnecter = chatgpt && !!compteChatgpt && !(compteChatgpt.codex && compteChatgpt.connecte);

  async function joindre(liste: File[]) {
    setErreurJointe('');
    for (const f of liste) {
      try {
        if (TYPES_IMAGE.includes(f.type)) {
          const im = await lireImage(f);
          setImages((l) => (l.length >= 8 ? l : [...l, im]));
        } else {
          const chemin = api.cheminDuFichier(f);
          if (!chemin) throw new Error(t('« {nom} » n’est pas sur le disque : seules les images peuvent être collées.', { nom: f.name || t('fichier') }));
          setFichiers((l) => (l.includes(chemin) ? l : [...l, chemin]));
        }
      } catch (e) {
        setErreurJointe(messageErreur(e));
      }
    }
  }

  useEffect(() => {
    if (enBas.current) fil.current?.scrollTo({ top: fil.current.scrollHeight });
  }, [agent?.elements]);

  useEffect(() => {
    const z = zone.current;
    if (!z) return;
    z.style.height = 'auto';
    // Panneau caché (autre section) : scrollHeight vaut 0 → on garde la hauteur naturelle d'une ligne.
    z.style.height = z.scrollHeight ? Math.min(z.scrollHeight, 220) + 'px' : '';
  }, [saisie]);

  // Texte ajouté à la saisie (dictée, texte tout prêt) : à la suite de ce qui est déjà écrit.
  const saisieRef = useRef(saisie);
  saisieRef.current = saisie;
  const inserer = (texte: string) => {
    const s = saisieRef.current;
    setSaisie(s.trim() ? `${s.replace(/\s+$/, '')}${/\n$/.test(s) ? '' : ' '}${texte}` : texte);
    setTimeout(() => {
      const z = zone.current;
      if (!z) return;
      z.focus();
      z.setSelectionRange(z.value.length, z.value.length);
    }, 0);
  };
  const insererRef = useRef(inserer);
  insererRef.current = inserer;
  // Le chat qui a la main = visible à l'écran et actif (ou seul, dans la section Code).
  const aLaMain = () => !!zone.current?.offsetParent && actif !== false;
  useEffect(() => {
    const f = (e: Event) => aLaMain() && insererRef.current((e as CustomEvent<string>).detail);
    window.addEventListener('lupo:inserer', f);
    return () => window.removeEventListener('lupo:inserer', f);
  });

  const derniereTache = useMemo(() => {
    const l = agent?.elements ?? [];
    for (let i = l.length - 1; i >= 0; i--) {
      const x = l[i];
      if (x.k === 'outil' && x.nom === 'TodoWrite') return x.id;
    }
    return null;
  }, [agent?.elements]);

  if (!agent) return null;
  const etat = etatDe(agent);

  async function envoyer() {
    const texte = saisie.trim();
    if (!texte && !images.length && !fichiers.length && !assetsJoints.length) return;
    if (aConnecter && !diffusion) return;
    // Au travail : envoyé quand même, Claude le lit entre deux étapes (pas de commande « / » au milieu d'un tour).
    if (!diffusion && agent!.enCours && /^\/\S/.test(texte)) return;
    // Les assets de la bibliothèque sont copiés dans le projet (assets/<Type>/) avant l'envoi.
    const assets: AssetJoint[] = [];
    try {
      for (const g of assetsJoints) assets.push({ nom: g.nom, type: g.type, chemin: (await api.ajouterAssetAuProjet(g.id, projet.chemin)).replace(/\\/g, '/'), robloxId: g.robloxId });
    } catch (e) {
      setErreurJointe(messageErreur(e));
      return;
    }
    const jointes = { images: images.map(({ media, donnees }) => ({ media, donnees })), fichiers, assets };
    setImages([]);
    setFichiers([]);
    setAssetsJoints([]);
    setErreurJointe('');
    enBas.current = true;
    if (diffusion) return magasin.diffuser(texte, jointes); // vide aussi la saisie partagée
    setSaisieLocale('');
    setPlusEffort(false);
    void magasin.envoyer(agentId, texte, jointes, { router: true, plusEffort });
  }
  const peutEnvoyer = (!aConnecter || diffusion) && (!!saisie.trim() || images.length > 0 || fichiers.length > 0 || assetsJoints.length > 0);

  const modeActuel = MODES.find((m) => m.id === agent.mode)!;

  // Menu des commandes « / » : visible tant qu'on tape le nom de la commande (avant l'espace).
  const requeteCmd = /^\/([^\s]*)$/.exec(saisie)?.[1];
  const suggestionsCmd =
    requeteCmd === undefined || cmdFermee
      ? []
      : [...new Set([...(agent.commandes.length ? agent.commandes : chatgpt ? [] : COMMANDES_DEFAUT), 'clear'])]
          .filter((c) => c.toLowerCase().includes(requeteCmd.toLowerCase()))
          .sort((a, b) => Number(b.toLowerCase().startsWith(requeteCmd.toLowerCase())) - Number(a.toLowerCase().startsWith(requeteCmd.toLowerCase())))
          .slice(0, 8);
  const choisirCmd = (c: string) => {
    setSaisie(`/${c} `);
    setChoixCmd(0);
    zone.current?.focus();
  };

  return (
    <div className={`panneau-agent ${chatgpt ? 'ia-chatgpt' : ''} ${actif ? 'actif' : ''} ${compact ? 'compact' : ''} etat-${etat}`} onMouseDown={onActiver}>
      <div className="agent-tete">
        <button
          className={`bouton-icone bouton-historique ${historique ? 'allume' : ''}`}
          title={t('Toutes les conversations')}
          onClick={() => setHistorique((v) => !v)}
        >
          <IHistorique width={15} height={15} />
        </button>
        <span className="agent-nom">{nomAgent(agent)}</span>
        {agent.role && (
          <span className="agent-role" title={agent.role.consigne ? `${agent.role.nom} : ${agent.role.consigne}` : agent.role.nom}>
            {agent.role.nom}
          </span>
        )}
        <span className="agent-titre" title={agent.titre}>
          {agent.titre || t('Nouvelle conversation')}
        </span>
        <PastilleEtat etat={etat} />
        {!chatgpt && <MinuteurCache agent={agent} />}
        <BadgeStudio agentId={agentId} reservation={reservation} agents={agents} />
        <span className="pousse" />
        {onEpingler && (
          <button
            className={`bouton-icone ${epingle ? 'allume' : ''}`}
            title={epingle ? t('Ne plus garder ce chat affiché') : t('Garder ce chat affiché : les cartes s’ouvrent à l’autre place')}
            aria-pressed={!!epingle}
            onClick={onEpingler}
          >
            <IEpingle width={14} height={14} />
          </button>
        )}
        {onAgrandir && (
          <button
            className={`bouton-icone ${agrandi ? 'allume' : ''}`}
            title={agrandi ? t('Quitter l’agrandissement (Ctrl+Maj+F)') : t('Agrandir ce chat (Ctrl+Maj+F)')}
            aria-pressed={!!agrandi}
            onClick={onAgrandir}
          >
            {agrandi ? <IReduire width={14} height={14} /> : <IAgrandir width={14} height={14} />}
          </button>
        )}
        <button
          className="bouton-icone"
          title={agent.elements.length ? t('Nouvelle conversation (celle-ci reste dans l’historique)') : t('La conversation est déjà vide')}
          disabled={agent.elements.length === 0}
          onClick={() => magasin.vider(agentId)}
        >
          <ISync width={14} height={14} />
        </button>
        {agentId !== 'principal' && (
          <button className="bouton-icone" title={t('Fermer cet agent (la conversation reste dans l’historique)')} onClick={() => magasin.fermer(agentId)}>
            <IX width={14} height={14} />
          </button>
        )}
      </div>

      {historique && <PanneauHistorique agentId={agentId} onFermer={() => setHistorique(false)} />}

      <div
        className="chat-fil"
        ref={fil}
        onScroll={(e) => {
          const el = e.currentTarget;
          enBas.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {agent.elements.length === 0 && (
          <div className="chat-vide">
            <IBulle width={32} height={32} />
            <p>
              {chatgpt ? t('Parle à ChatGPT de') : t('Que veux-tu construire dans')} <strong>{projet.nom}</strong>
              {chatgpt ? '' : ' ?'}
            </p>
            {chatgpt && <p className="aide">{t('Il conseille, lit le projet et complète sa mémoire. Claude reste celui qui code.')}</p>}
            {!compact && (
              <div className="suggestions">
                {(chatgpt
                  ? [t('Quels sont les points faibles de ce jeu ?'), t('Aide-moi à équilibrer les prix et les gains'), t('Des idées pour que les joueurs reviennent demain'), t('Critique cette idée : ')]
                  : [t('Explique-moi la structure de ce projet'), t('Ajoute un leaderboard avec des pièces'), t('Crée un pet qui suit le joueur')]
                ).map((s) => (
                  <button
                    key={s}
                    className="suggestion"
                    onClick={() => {
                      setSaisie(s);
                      zone.current?.focus();
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {agent.elements.map((x, i) => {
          switch (x.k) {
            case 'user':
              return (
                <div
                  key={x.id}
                  className={`msg-user ${x.fiche ? 'msg-fiche' : ''} ${x.pendant ? 'msg-pendant' : ''}`}
                  title={x.pendant ? t('Envoyé pendant que {ia} travaillait : il le lit dès qu’il peut, sans s’arrêter', { ia: nomIa(agent) }) : undefined}
                >
                  {x.images?.length || x.fichiers?.length ? (
                    <div className="msg-jointes">
                      {x.images?.map((u, i) => (
                        <img key={i} src={u} alt={t('Image jointe')} />
                      ))}
                      {x.fichiers?.map((f) => (
                        <span key={f} className="puce-jointe" title={f}>
                          <IFichiers width={12} height={12} />
                          {nomDe(f)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {x.texte}
                  {x.route?.effort && (
                    <span className="msg-route" title={t(x.route.raison)}>
                      {t('Effort {niveau}', { niveau: t(EFFORTS.find((e) => e.id === x.route?.effort)?.nom ?? x.route.effort).toLowerCase() })}
                      {x.route.plus ? '' : ` · ${t('auto')}`}
                    </span>
                  )}
                  {x.texte.trim() && <BoutonCopier texte={x.texte} />}
                </div>
              );
            case 'rapide':
              return (
                <div key={x.id} className={`msg-claude msg-rapide ${x.corrige ? 'corrige' : ''}`}>
                  <TexteMarkdown texte={x.texte} />
                  <div className="pied-rapide">
                    <span
                      title={t('Question générale : réponse d’un modèle léger, sans outils ni accès au projet. L’agent la reçoit avec ton prochain message. ({raison})', {
                        raison: t(x.raison),
                      })}
                    >
                      {t('Réponse rapide · {modele}', { modele: x.modele })}
                      {magasin.parCle && x.coutUsd > 0 ? ` · ${x.coutUsd.toFixed(3)} $` : ''}
                    </span>
                    {x.corrige ? (
                      <span>{t('passée à l’agent complet')}</span>
                    ) : (
                      !agent.enCours &&
                      !agent.fiche && (
                        <button className="lien-rapide" onClick={() => magasin.passerAgent(agentId, x.id)}>
                          {t('Passer à l’agent complet')}
                        </button>
                      )
                    )}
                  </div>
                  <BoutonCopier texte={x.texte} />
                  {chatgptPret && <BoutonCritique onClick={() => critiquerIdee(projet.chemin, agent, x.texte, x.question)} />}
                </div>
              );
            case 'texte': {
              // « Repartir d'ici » : sur la réponse finale d'un tour terminé normalement, pas le dernier.
              const suivant = agent.elements[i + 1];
              const finale = suivant?.k === 'info' && !suivant.erreur && !suivant.reprise && !!x.texte.trim();
              const repartir = !!x.uuid && !!agent.sessionId && !agent.enCours && !agent.fiche && finale && i + 2 < agent.elements.length;
              return (
                <div key={x.cle} className="msg-claude">
                  <TexteMarkdown texte={x.texte} />
                  {x.texte.trim() && <BoutonCopier texte={x.texte} />}
                  {finale && chatgpt && (
                    <span className={`actions-ia ${i + 2 === agent.elements.length ? 'derniere' : ''}`}>
                      <BoutonConfier
                        projet={projet.chemin}
                        className="bouton-ia"
                        title={t('Claude vérifie cette réponse dans le vrai projet, puis la réalise')}
                        onConfier={(dest) => envoyerAClaude(projet.chemin, agent, x.texte, dest)}
                      >
                        {t('Envoyer à Claude')}
                      </BoutonConfier>
                    </span>
                  )}
                  {finale && !chatgpt && chatgptPret && <BoutonCritique onClick={() => critiquerIdee(projet.chemin, agent, x.texte, questionAvant(i))} />}
                  {repartir && (
                    <button
                      className="bouton-repartir"
                      title={t('Copie de la conversation coupée après ce message : Claude oublie tout ce qui suit. L’original reste dans l’historique.')}
                      onClick={() => {
                        enBas.current = true;
                        magasin.repartirIci(agentId, x.cle);
                      }}
                    >
                      <ISync width={11} height={11} /> {t('Repartir d’ici')}
                    </button>
                  )}
                </div>
              );
            }
            case 'passation':
              return (
                <CartePassation
                  key={x.id}
                  el={x}
                  enAttenteEnvoi={!agent.sessionId && !agent.elements.some((y) => y.k === 'user')}
                  ouvrirFichier={onOuvrirFichier}
                />
              );
            case 'outil':
              return <LigneOutil key={x.id} el={x} ouvrirFichier={onOuvrirFichier} afficherTaches={x.id === derniereTache} />;
            case 'permission':
              return <CartePermission key={x.demande} el={x} repondre={(d, c) => magasin.repondrePermission(agentId, d, c)} />;
            case 'question':
              return <CarteQuestion key={x.demande} el={x} repondre={(d, r) => magasin.repondreQuestion(agentId, d, r)} />;
            case 'choix':
              return <CarteChoix key={x.demande} el={x} choisir={(d, i) => magasin.choisir(agentId, d, i)} />;
            case 'exemples':
              return <CarteExemples key={x.demande} projet={projet.chemin} el={x} repondre={(d, ex, mode, details, style) => magasin.repondreExemple(agentId, d, ex, mode, details, style)} />;
            case 'da':
              return <CarteDa key={x.demande} el={x} repondre={(r) => magasin.repondreDa(agentId, x.demande, r)} />;
            case 'validation':
              return <CarteValidation key={x.demande} el={x} projet={projet.chemin} />;
            case 'info':
              if (x.reprise)
                return (
                  <div key={x.id} className="msg-coupe">
                    <span>{t(x.texte)}</span>
                    {i === agent.elements.length - 1 && !agent.enCours && (
                      <button
                        className="bouton principal"
                        onClick={() => {
                          enBas.current = true;
                          void magasin.reprendre(agentId);
                        }}
                      >
                        <ISync width={13} height={13} /> {t('Reprendre')}
                      </button>
                    )}
                  </div>
                );
              return (
                <div key={x.id} className={`msg-info ${x.erreur ? 'erreur' : ''}`}>
                  {x.texte}
                </div>
              );
          }
        })}
        {agent.enCours && (
          <LigneActivite
            agent={agent}
            attendStudio={
              reservation.attente.includes(agentId)
                ? (() => {
                    const p = agents.find((x) => x.id === reservation.pilote);
                    return p ? nomAgent(p) : t('un autre agent');
                  })()
                : null
            }
          />
        )}
        {agent.fiche?.par === 'haiku' && (
          <div className="ligne-activite">
            <span className="etoile">✻</span>
            <span className="activite-texte">{t('Haiku écrit la fiche de passation…')}</span>
          </div>
        )}
      </div>

      {!chatgpt && <BandeauContexte agent={agent} parCle={magasin.parCle} />}
      {agent.aEnvoyer && (
        <div className="en-file" title={agent.aEnvoyer.texte}>
          <IDiffuser width={13} height={13} />
          <span>{t('Message diffusé, envoyé après la fiche de passation : « {texte} »', { texte: agent.aEnvoyer.texte.split('\n')[0] })}</span>
          <button className="bouton-icone" title={t('Ne pas l’envoyer à cet agent')} onClick={() => magasin.annulerEnvoi(agentId)}>
            <IX width={12} height={12} />
          </button>
        </div>
      )}
      <div
        className={`chat-saisie ${survol ? 'depot' : ''} ${diffusion ? 'diffusion' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(MIME_ASSET)) {
            e.preventDefault();
            setSurvol(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSurvol(false);
        }}
        onDrop={(e) => {
          setSurvol(false);
          const brut = e.dataTransfer.getData(MIME_ASSET);
          if (brut) {
            e.preventDefault();
            try {
              const g = JSON.parse(brut) as AssetGlisse;
              setAssetsJoints((l) => (l.some((x) => x.id === g.id) ? l : [...l, g]));
              zone.current?.focus();
            } catch {
              /* glisser illisible : ignoré */
            }
            return;
          }
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          void joindre([...e.dataTransfer.files]);
        }}
      >
        {aConnecter && <CarteChatgpt />}
        {(images.length > 0 || fichiers.length > 0 || assetsJoints.length > 0) && (
          <div className="jointes">
            {assetsJoints.map((g) => (
              <span key={g.id} className="puce-jointe puce-asset" title={g.robloxId ? `${g.nom} · rbxassetid://${g.robloxId}` : `${g.nom} · ${t('Pas encore sur Roblox')}`}>
                {g.vignette ? (
                  <img src={'bibli://f/' + g.vignette.split(/[\\/]/).map(encodeURIComponent).join('/')} alt="" />
                ) : (
                  <span className="icone-asset-puce">{ICONES_ASSET[g.type]}</span>
                )}
                {g.nom}
                <button title={t('Retirer')} onClick={() => setAssetsJoints((l) => l.filter((x) => x.id !== g.id))}>
                  <IX width={10} height={10} />
                </button>
              </span>
            ))}
            {images.map((im) => (
              <span key={im.id} className="jointe-image" title={im.nom}>
                <img src={`data:${im.media};base64,${im.donnees}`} alt={im.nom} />
                <button title={t('Retirer')} onClick={() => setImages((l) => l.filter((x) => x.id !== im.id))}>
                  <IX width={10} height={10} />
                </button>
              </span>
            ))}
            {fichiers.map((f) => (
              <span key={f} className="puce-jointe" title={f}>
                <IFichiers width={12} height={12} />
                {nomDe(f)}
                <button title={t('Retirer')} onClick={() => setFichiers((l) => l.filter((x) => x !== f))}>
                  <IX width={10} height={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        {erreurJointe && <div className="jointe-erreur">{erreurJointe}</div>}
        {suggestionsCmd.length > 0 && (
          <div className="menu-commandes">
            {suggestionsCmd.map((c, i) => (
              <button
                key={c}
                className={i === Math.min(choixCmd, suggestionsCmd.length - 1) ? 'courant' : ''}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choisirCmd(c);
                }}
              >
                <span className="cmd-nom">/{c}</span>
                <span className="cmd-aide">{AIDE_COMMANDES[c] ? t(AIDE_COMMANDES[c]) : (agent.descriptions[c] ?? '')}</span>
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={zone}
          rows={1}
          value={saisie}
          placeholder={
            diffusion
              ? t('Écrit dans tous les agents à la fois… (Entrée pour envoyer à tous)')
              : agent.enCours
                ? t('{ia} travaille… Écris-lui pour corriger le tir sans l’arrêter (Échap pour arrêter)', { ia: nomIa(agent) })
                : chatgpt
                  ? t('Demande un avis à ChatGPT… (Entrée pour envoyer)')
                  : t('Demande quelque chose à Claude… (Entrée pour envoyer, / pour les commandes)')
          }
          onChange={(e) => {
            setSaisie(e.target.value);
            setChoixCmd(0);
            setCmdFermee(false);
          }}
          onPaste={(e) => {
            const f = [...e.clipboardData.files];
            if (f.length) {
              e.preventDefault();
              void joindre(f);
            }
          }}
          onKeyDown={(e) => {
            if (suggestionsCmd.length) {
              const n = suggestionsCmd.length;
              const i = Math.min(choixCmd, n - 1);
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setChoixCmd((i + 1) % n);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setChoixCmd((i + n - 1) % n);
                return;
              }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && suggestionsCmd[i] !== requeteCmd)) {
                e.preventDefault();
                choisirCmd(suggestionsCmd[i]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setCmdFermee(true);
                return;
              }
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              envoyer();
            } else if (e.key === 'Escape' && agent.enCours) magasin.interrompre(agentId);
          }}
        />
        <div className="chat-options">
          <input
            ref={choixFichier}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              void joindre([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <button
            className="bouton-icone"
            title={t('Joindre un fichier ou une image (on peut aussi glisser ou coller)')}
            onClick={() => choixFichier.current?.click()}
          >
            <ITrombone width={15} height={15} />
          </button>
          <button
            className="bouton-icone"
            title={t('Insérer un texte tout prêt')}
            onClick={() => {
              zone.current?.focus();
              ouvrirPalette('textes');
            }}
          >
            <svg
              width={15}
              height={15}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M4 5h16v11H9l-5 4z" />
              <path d="M8 9h8M8 12h5" />
            </svg>
          </button>
          <BoutonMicro onTexte={inserer} aLaMain={aLaMain} />
          {chatgpt ? (
            <span className="badge-lecture" title={t('ChatGPT ne modifie pas le jeu : il écrit seulement dans la mémoire du projet, le suivi du jeu et les notes de conception.')}>
              {t('Lecture seule')}
            </span>
          ) : (
            <Choix value={agent.mode} title={t(modeActuel.aide)} onChange={(e) => magasin.changerMode(agentId, e.target.value as ModePermission)}>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {t(m.nom)}
                </option>
              ))}
            </Choix>
          )}
          <MenuModele agent={agent} magasin={magasin} auto={routageAuto} />
          {!diffusion && !chatgpt && (
            <button
              className={`bouton-plus-effort ${plusEffort ? 'actif' : ''}`}
              aria-pressed={plusEffort}
              title={t('Plus d’effort pour le prochain message seulement (un niveau au-dessus ; part toujours à l’agent complet)')}
              onClick={() => setPlusEffort((v) => !v)}
            >
              {t('+ d’effort')}
            </button>
          )}
          <span className="pousse" />
          {diffusion && (
            <span className="etiquette-diffusion" title={t('Diffuser les frappes est allumé (barre du projet)')}>
              <IDiffuser width={12} height={12} /> {t('Tous les agents')}
            </span>
          )}
          {agent.enCours && !peutEnvoyer ? (
            <button className="bouton-envoi stop" title={t('Arrêter (Échap)')} onClick={() => magasin.interrompre(agentId)}>
              <IStop width={14} height={14} />
            </button>
          ) : diffusion ? (
            <button className="bouton-envoi" title={t('Envoyer à tous les agents (Entrée)')} disabled={!peutEnvoyer} onClick={envoyer}>
              <IDiffuser width={15} height={15} />
            </button>
          ) : (
            <button
              className="bouton-envoi"
              title={agent.enCours ? t('Glisser ce message à {ia} pendant qu’il travaille (Entrée)', { ia: nomIa(agent) }) : t('Envoyer (Entrée)')}
              disabled={!peutEnvoyer}
              onClick={envoyer}
            >
              <IFleche width={15} height={15} />
            </button>
          )}
        </div>
        {chatgpt && !aConnecter && <LigneAbonnement quota={agent.quota} />}
      </div>
    </div>
  );
}

/** « il y a 5 min », « hier », « 3 nov. »… */
function quand(iso: string): string {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return t('à l’instant');
  if (min < 60) return t('il y a {n} min', { n: min });
  if (min < 24 * 60 && d.getDate() === new Date().getDate()) return t('il y a {n} h', { n: Math.round(min / 60) });
  const hier = new Date();
  hier.setDate(hier.getDate() - 1);
  if (d.toDateString() === hier.toDateString()) return t('hier');
  return d.toLocaleDateString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

/** Minuscules sans accents, lettre par lettre (même longueur, pour surligner aux bonnes places). */
const plier = (s: string) =>
  s
    .split('')
    .map((c) => (c.normalize('NFD')[0] ?? c).toLowerCase()[0] ?? c)
    .join('');

/** Texte avec les mots cherchés surlignés (sans tenir compte des accents ni des majuscules). */
function Surligne({ texte, mots }: { texte: string; mots: string[] }) {
  if (!mots.length || !texte) return <>{texte}</>;
  const p = plier(texte);
  const marque: boolean[] = new Array(texte.length).fill(false);
  for (const m of mots) for (let i = p.indexOf(m); i >= 0; i = p.indexOf(m, i + m.length)) marque.fill(true, i, i + m.length);
  const parts: ReactNode[] = [];
  let debut = 0;
  for (let i = 1; i <= texte.length; i++) {
    if (i < texte.length && marque[i] === marque[debut]) continue;
    const bout = texte.slice(debut, i);
    parts.push(marque[debut] ? <mark key={debut}>{bout}</mark> : bout);
    debut = i;
  }
  return <>{parts}</>;
}

/** Volet à gauche du chat : toutes les conversations du projet. Recherche en haut ; clic = ouvrir, clic droit = renommer ou supprimer. */
function PanneauHistorique({ agentId, onFermer }: { agentId: string; onFermer: () => void }) {
  const magasin = useMagasin();
  const { agents } = useAgents();
  const [liste, setListe] = useState<InfoConversation[] | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [renomme, setRenomme] = useState<{ id: string; titre: string } | null>(null);
  const volet = useRef<HTMLDivElement>(null);
  const menuOuvert = useRef(false);
  menuOuvert.current = !!menu;
  const demande = useRef(0); // seule la dernière recherche lancée s'affiche

  // Liste complète, ou résultats de la recherche (un peu après la dernière lettre tapée).
  useEffect(() => {
    const n = ++demande.current;
    const texte = recherche.trim();
    const lancer = () =>
      void (texte ? magasin.chercher(texte) : magasin.historique()).then(
        (l) => n === demande.current && (setListe(l), setErreur(null)),
        (e) => n === demande.current && setErreur(messageErreur(e)),
      );
    if (!texte) return lancer();
    const t = setTimeout(lancer, 180);
    return () => clearTimeout(t);
  }, [magasin, recherche]);
  const mots = plier(recherche).split(/\s+/).filter(Boolean);

  async function renommer() {
    if (!renomme) return;
    const { id, titre } = renomme;
    setRenomme(null);
    const ancien = liste?.find((c) => c.id === id)?.titre;
    if (!titre.trim() || titre.trim() === ancien) return;
    try {
      await magasin.renommerConversation(id, titre);
      setListe((l) => l?.map((c) => (c.id === id ? { ...c, titre: titre.replace(/\s+/g, ' ').trim() } : c)) ?? null);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  // Clic ailleurs ou Échap : le menu, puis le volet, se ferment.
  useEffect(() => {
    const clic = (e: PointerEvent) => {
      const cible = e.target as HTMLElement;
      if (cible.closest('.menu-contexte')) return;
      setMenu(null);
      if (!volet.current?.contains(cible) && !cible.closest('.bouton-historique')) onFermer();
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (menuOuvert.current) setMenu(null);
      else onFermer();
    };
    window.addEventListener('pointerdown', clic);
    window.addEventListener('keydown', touche);
    return () => {
      window.removeEventListener('pointerdown', clic);
      window.removeEventListener('keydown', touche);
    };
  }, [onFermer]);

  // Titres à jour pour les conversations ouvertes (le fichier peut avoir une seconde de retard).
  const ouvertes = new Map(agents.filter((a) => a.conversation).map((a) => [a.conversation!, a]));

  async function supprimer(id: string) {
    setMenu(null);
    try {
      await magasin.supprimerConversation(id);
      setListe((l) => l?.filter((c) => c.id !== id) ?? null);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  return (
    <div className="historique" ref={volet}>
      <div className="historique-tete">
        <span>{t('Conversations')}</span>
        <button className="bouton-icone" title={t('Fermer')} onClick={onFermer}>
          <IX width={13} height={13} />
        </button>
      </div>
      <label className="historique-recherche">
        <ILoupe width={13} height={13} />
        <input
          autoFocus
          value={recherche}
          placeholder={t('Rechercher dans les conversations')}
          onChange={(e) => setRecherche(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && recherche) {
              e.stopPropagation(); // Échap vide d'abord la recherche, puis ferme le volet
              setRecherche('');
            }
          }}
        />
        {recherche && (
          <button className="bouton-icone" title={t('Effacer')} onClick={() => setRecherche('')}>
            <IX width={11} height={11} />
          </button>
        )}
      </label>
      <div className="historique-liste">
        {liste === null && !erreur && <p className="aide historique-vide">{t('Chargement…')}</p>}
        {liste?.length === 0 && (
          <p className="aide historique-vide">
            {recherche.trim()
              ? t('Aucune conversation ne contient « {texte} ».', { texte: recherche.trim() })
              : t('Aucune conversation enregistrée pour l’instant.')}
          </p>
        )}
        {erreur && <p className="aide historique-vide erreur">{erreur}</p>}
        {liste?.map((c) => {
          const a = ouvertes.get(c.id);
          if (renomme?.id === c.id)
            return (
              <div key={c.id} className="historique-ligne renomme">
                <input
                  autoFocus
                  value={renomme.titre}
                  maxLength={120}
                  aria-label={t('Nouveau titre')}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setRenomme({ id: c.id, titre: e.target.value })}
                  onBlur={() => void renommer()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void renommer();
                    } else if (e.key === 'Escape') {
                      e.stopPropagation();
                      setRenomme(null);
                    }
                  }}
                />
                <span className="historique-infos">{t('Entrée pour valider · Échap pour annuler')}</span>
              </div>
            );
          return (
            <button
              key={c.id}
              className={`historique-ligne ${a?.id === agentId ? 'courante' : ''} ${menu?.id === c.id ? 'menu-ouvert' : ''}`}
              title={a && a.id !== agentId ? t('Ouverte dans {nom}', { nom: nomAgent(a) }) : c.titre}
              onClick={() => {
                void magasin.ouvrirConversation(agentId, c.id).catch((e) => setErreur(messageErreur(e)));
                onFermer();
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id: c.id, x: e.clientX, y: e.clientY });
              }}
            >
              <span className="historique-titre">
                <Surligne texte={a?.titre || c.titre} mots={mots} />
              </span>
              {c.extrait && (
                <span className="historique-extrait">
                  <Surligne texte={c.extrait} mots={mots} />
                </span>
              )}
              <span className="historique-infos">
                {c.fournisseur === 'chatgpt' ? 'ChatGPT · ' : ''}
                {a && <span className="historique-ouverte">#{a.numero}</span>}
                {quand(c.modifie)} · {tn(c.messages, '{n} message', '{n} messages')}
              </span>
            </button>
          );
        })}
      </div>
      <p className="aide historique-pied">{t('Clic droit : renommer ou supprimer')}</p>
      {menu && (
        <div className="menu-contexte" style={{ left: Math.min(menu.x, window.innerWidth - 170), top: Math.min(menu.y, window.innerHeight - 84) }}>
          <button
            onClick={() => {
              const c = liste?.find((x) => x.id === menu.id);
              setMenu(null);
              if (c) setRenomme({ id: c.id, titre: ouvertes.get(c.id)?.titre || c.titre });
            }}
          >
            <ICrayon width={14} height={14} /> {t('Renommer')}
          </button>
          <button className="danger" onClick={() => void supprimer(menu.id)}>
            <ICorbeille width={14} height={14} /> {t('Supprimer')}
          </button>
        </div>
      )}
    </div>
  );
}

function LigneOutil({
  el,
  ouvrirFichier,
  afficherTaches,
}: {
  el: Extract<Element, { k: 'outil' }>;
  ouvrirFichier: (c: string) => void;
  afficherTaches: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const d = decrire(el.nom, el.entree);
  const etat = el.resultat === undefined ? 'en-cours' : el.erreur ? 'echec' : 'ok';
  const taches = el.nom === 'TodoWrite' && Array.isArray(el.entree.todos) ? (el.entree.todos as { content: string; status: string }[]) : null;
  // Capture de Studio : l'image que l'agent a vue, sous la ligne.
  const capture =
    /^mcp__logiciel__(studio_capture|studio_rafale|voir_animation|voir_ecran|voir_effet|voir_cinematique)$/.test(el.nom) && !el.erreur
      ? /Image enregistrée : (.+?\.jpg)/.exec(el.resultat ?? '')?.[1]
      : undefined;

  return (
    <div className={`outil ${etat} ${d.externe ? 'externe' : ''}`}>
      <button className="outil-ligne" onClick={() => setOuvert((v) => !v)}>
        <span className="outil-icone">{d.icone}</span>
        <span className="outil-verbe">{d.verbe}</span>
        {d.fichier ? (
          <span
            className="outil-detail lien"
            onClick={(e) => {
              e.stopPropagation();
              ouvrirFichier(d.fichier!);
            }}
            title={d.fichier}
          >
            {d.detail}
          </span>
        ) : (
          <span className="outil-detail" title={d.detail}>
            {d.detail}
          </span>
        )}
        <span className="outil-etat">{etat === 'ok' ? <ICoche width={13} height={13} /> : etat === 'echec' ? '✕' : <span className="mini-spin" />}</span>
      </button>
      {taches && afficherTaches && (
        <ul className="taches">
          {taches.map((t, i) => (
            <li key={i} className={t.status}>
              <span className="case">{t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '●' : ''}</span>
              {t.content}
            </li>
          ))}
        </ul>
      )}
      {capture && <VignetteCapture fichier={capture} />}
      {ouvert && (
        <div className="outil-details">
          <pre>{JSON.stringify(el.entree, null, 2)}</pre>
          {el.resultat !== undefined && <pre className={el.erreur ? 'erreur' : ''}>{el.resultat || t('(vide)')}</pre>}
        </div>
      )}
    </div>
  );
}

/** Image prise dans Studio par un agent (cliquer = l'afficher en grand / en petit). */
function VignetteCapture({ fichier }: { fichier: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [grande, setGrande] = useState(false);
  useEffect(() => {
    let vivant = true;
    api.imageProjet(fichier).then(
      (s) => vivant && setSrc(s),
      () => {},
    );
    return () => {
      vivant = false;
    };
  }, [fichier]);
  if (!src) return null;
  return (
    <button className={`capture-studio ${grande ? 'grande' : ''}`} onClick={() => setGrande((v) => !v)} title={grande ? t('Réduire') : t('Agrandir')}>
      <img src={src} alt={t('Capture de Studio')} />
    </button>
  );
}

function CartePermission({
  el,
  repondre,
}: {
  el: Extract<Element, { k: 'permission' }>;
  repondre: (d: string, c: 'autoriser' | 'autoriserSession' | 'refuser') => void;
}) {
  const d = decrire(el.outil, el.entree);
  // Commande du terminal, ou code Luau des outils Studio (studio_code, rafale / playtest avec code) : affiché en entier.
  const commande = chaine(el.entree.command) || chaine(el.entree.code);
  return (
    <div className={`carte-demande ${el.statut ? 'repondue' : ''}`}>
      <div className="carte-titre">
        {d.icone} {t('Claude veut :')} <strong>{d.verbe}</strong> {d.detail && <span className="attenue">{d.detail}</span>}
      </div>
      {commande && <pre className="commande">{commande}</pre>}
      {el.statut ? (
        <div className="aide">{t(el.statut)}</div>
      ) : (
        <div className="actions">
          <button className="bouton principal" onClick={() => repondre(el.demande, 'autoriser')}>
            {t('Autoriser')}
          </button>
          {el.sessionPossible && (
            <button className="bouton" onClick={() => repondre(el.demande, 'autoriserSession')}>
              {t('Toujours pour cette session')}
            </button>
          )}
          <button className="bouton danger" onClick={() => repondre(el.demande, 'refuser')}>
            {t('Refuser')}
          </button>
        </div>
      )}
    </div>
  );
}

function CarteQuestion({ el, repondre }: { el: Extract<Element, { k: 'question' }>; repondre: (d: string, r: Record<string, string>) => void }) {
  const [choix, setChoix] = useState<Record<string, string[]>>({});
  const complet = el.questions.every((q) => choix[q.question]?.length);

  function basculer(q: Question, label: string) {
    setChoix((c) => {
      const actuel = c[q.question] ?? [];
      const suivant = q.multiSelect ? (actuel.includes(label) ? actuel.filter((x) => x !== label) : [...actuel, label]) : [label];
      return { ...c, [q.question]: suivant };
    });
  }

  if (el.statut)
    return (
      <div className="carte-demande repondue">
        <div className="aide">{t('Réponse : {statut}', { statut: t(el.statut) })}</div>
      </div>
    );
  return (
    <div className="carte-demande">
      {el.questions.map((q) => (
        <div key={q.question} className="question">
          <div className="carte-titre">{q.question}</div>
          <div className="options">
            {q.options.map((o) => (
              <button key={o.label} className={`option ${choix[q.question]?.includes(o.label) ? 'choisie' : ''}`} onClick={() => basculer(q, o.label)}>
                <strong>{o.label}</strong>
                {o.description && <span className="aide">{o.description}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="actions">
        <button
          className="bouton principal"
          disabled={!complet}
          onClick={() => repondre(el.demande, Object.fromEntries(Object.entries(choix).map(([k, v]) => [k, v.join(', ')])))}
        >
          {t('Répondre')}
        </button>
      </div>
    </div>
  );
}

/** Ouvre un asset dans l'onglet Assets (écouté par `Espace`). */
export function ouvrirAsset(projet: string, id: string) {
  window.dispatchEvent(new CustomEvent('lupo:asset', { detail: { projet, id } }));
}

const ICONE_TYPE: Record<string, string> = { modele: '🧊', image: '🖼️', son: '🔊', musique: '🎵', animation: '🏃', interface: '📱' };

/** Demande de validation d'un asset (outil demander_validation) : Accepter / Refaire, ou ouvrir l'onglet Assets. */
function CarteValidation({ el, projet }: { el: Extract<Element, { k: 'validation' }>; projet: string }) {
  const [refaire, setRefaire] = useState(false);
  const [remarque, setRemarque] = useState('');
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [erreur, setErreur] = useState('');
  const repondre = async (r: ReponseAsset) => {
    setEnvoi(r.decision === 'accepter' ? t('Validation et publication…') : t('Envoi…'));
    setErreur('');
    try {
      await api.repondreAsset(projet, el.asset, el.revision, r);
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setEnvoi(null);
    }
  };
  return (
    <div className={`carte-demande carte-validation ${el.statut ? 'repondue' : ''}`}>
      <div className="carte-titre">
        <span className="point-attente" /> {t('Valider « {nom} » ?', { nom: el.nom })}
      </div>
      <div className="validation-corps">
        <button className="validation-vignette" onClick={() => ouvrirAsset(projet, el.asset)} title={t('Voir dans l’onglet Assets')}>
          {el.image ? <img src={el.image} alt="" /> : <span className="icone-asset">{ICONE_TYPE[el.type] ?? '📦'}</span>}
        </button>
        <div className="validation-texte">
          {el.message && <p>{el.message}</p>}
          <span className="aide">
            {el.type === 'interface'
              ? t('Révision {n} · essaie les boutons avant « Accepter » (Alt + clic pour régler)', { n: el.revision })
              : t('Révision {n} · rien ne part sur Roblox avant « Accepter »', { n: el.revision })}
          </span>
          <button className="lien-texte" onClick={() => ouvrirAsset(projet, el.asset)}>
            {el.type === 'interface' ? t('Essayer l’interface →') : t('Voir dans Assets →')}
          </button>
        </div>
      </div>
      {el.ecran && (
        <div className="validation-ecran" title={t('Aperçu jouable : survole et clique pour voir les animations')}>
          <ApercuEcran key={el.ecran} chemin={el.ecran} projet={projet} />
        </div>
      )}
      {el.statut ? (
        <div className="aide">{t('Réponse : {statut}', { statut: t(el.statut) })}</div>
      ) : envoi ? (
        <div className="aide">✻ {envoi}</div>
      ) : refaire ? (
        <div className="validation-refaire">
          <textarea autoFocus rows={2} value={remarque} placeholder={t('Ce qu’il faut changer…')} onChange={(e) => setRemarque(e.target.value)} />
          <div className="actions">
            <button className="bouton" onClick={() => setRefaire(false)}>
              {t('Annuler')}
            </button>
            <button className="bouton principal" onClick={() => void repondre({ decision: 'refaire', remarque })}>
              {t('Envoyer')}
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button className="bouton" onClick={() => setRefaire(true)}>
            {t('Refaire')}
          </button>
          <button className="bouton principal" onClick={() => void repondre({ decision: 'accepter' })}>
            {t('Accepter')}
          </button>
        </div>
      )}
      {erreur && <div className="aide erreur">{erreur}</div>}
    </div>
  );
}

const SOURCES_EXEMPLES: [SourceExemple, string][] = [
  ['images', 'Onglet Images'],
  ['assets', 'Assets'],
  ['inspirations', 'Inspirations'],
];

/**
 * Exemples des Inspirations avant de créer (outil chercher_exemples) : choisir un exemple puis copier / modifier / réutiliser.
 * Modèle 3D : rangée « Style du jeu » en vignettes la première fois (Studs proposé), ensuite une ligne « Style : … · Changer ».
 */
function CarteExemples({
  projet,
  el,
  repondre,
}: {
  projet: string;
  el: Extract<Element, { k: 'exemples' }>;
  repondre: (demande: string, exemple: string | null, mode: ModeExemple, details?: string, style?: ChoixStyle3D) => void;
}) {
  const [autres, setAutres] = useState(!el.duGenre.length);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [mode, setMode] = useState<ModeExemple | null>(null);
  const [details, setDetails] = useState('');
  const styles = el.styles ?? [];
  const [style, setStyle] = useState<Style3D>(el.style ?? 'studs');
  const [voirStyles, setVoirStyles] = useState(!el.style);
  const [ceModele, setCeModele] = useState(false);
  const [garderStyle, setGarderStyle] = useState(false);
  // Petits onglets : une source montre tous ses exemples (genre du jeu d'abord) ; « Tous » garde le tri par genre.
  const [source, setSource] = useState<SourceExemple | 'tous'>('tous');
  const tous = [...el.duGenre, ...el.autres];
  const sources = SOURCES_EXEMPLES.map(([id, nom]) => ({ id, nom, n: tous.filter((o) => o.source === id).length })).filter((s) => s.n > 0);
  const liste = source !== 'tous' ? tous.filter((o) => o.source === source) : autres ? tous : el.duGenre;
  const changerSource = (s: SourceExemple | 'tous') => {
    setSource(s);
    setChoisi(null);
  };
  const maq = useMaquette(el.demande);
  const [voirMaquette, setVoirMaquette] = useState(maq.enCours || maq.versions.length > 0);
  const aucunExemple = !el.duGenre.length && !el.autres.length;
  const ex = tous.find((o) => o.id === choisi);
  const quoi = el.type === 'interface' ? t('interface') : t('modèle 3D');
  const nomStyle = t(NOMS_STYLES_3D[style]);
  const changeStyle = !!el.style && style !== el.style;
  const choixStyle = (avecExemple: boolean): ChoixStyle3D | undefined =>
    styles.length ? { style, ceModele: changeStyle && ceModele, garderExemple: avecExemple && garderStyle } : undefined;
  const envoyer = (id: string | null, m: ModeExemple, d?: string) => repondre(el.demande, id, m, d, choixStyle(!!id && m !== 'aucun'));
  if (el.statut)
    return (
      <div className="carte-demande carte-choix repondue">
        <div className="carte-titre">
          <span className="point-info" /> {t('Exemple pour « {objet} »', { objet: el.objet })}
        </div>
        <div className="aide">{el.statut}</div>
      </div>
    );
  return (
    <div className="carte-demande carte-choix carte-exemples">
      <div className="carte-titre">
        <span className="point-info" />{' '}
        {aucunExemple ? (styles.length && !el.style ? t('Avant de créer « {objet} » : quel style pour les modèles du jeu ?', { objet: el.objet }) : t('Avant de créer « {objet} » : une maquette d’abord ?', { objet: el.objet })) : t('Avant de créer « {objet} » : partir d’un de tes exemples ?', { objet: el.objet })}
      </div>
      {styles.length > 0 &&
        (voirStyles ? (
          <div className="styles-jeu">
            <div className="aide">{t('Style du jeu : tous les modèles 3D le suivront, pour que le jeu reste cohérent.')}</div>
            <div className="vignettes-choix">
              {styles.map((o) => (
                <button key={o.id} className={`vignette-choix ${style === o.id ? 'choisie' : ''}`} title={t(o.description)} onClick={() => setStyle(o.id)}>
                  <span className="vignette-image">{o.image ? <img src={o.image} alt="" /> : <span className="icone-asset">🧊</span>}</span>
                  <span className="vignette-nom">{t(o.nom)}</span>
                </button>
              ))}
            </div>
            {changeStyle && (
              <label className="case">
                <input type="checkbox" checked={ceModele} onChange={(e) => setCeModele(e.target.checked)} /> {t('Seulement pour ce modèle')}
              </label>
            )}
          </div>
        ) : (
          <div className="style-jeu-ligne">
            <span>{t('Style du jeu : {nom}', { nom: nomStyle })}</span>
            <button className="bouton fantome" onClick={() => setVoirStyles(true)}>
              {t('Changer')}
            </button>
          </div>
        ))}
      {!aucunExemple && (
        <>
          <div className="aide">
            {el.genre && !autres && source === 'tous'
              ? t('Exemples du genre {genre} ({quoi}). Choisis-en un, ou crée de zéro.', { genre: t(el.genre), quoi })
              : t('Tous tes exemples ({quoi}). Choisis-en un, ou crée de zéro.', { quoi })}
          </div>
          {sources.length > 1 && (
            <div className="segments exemples-sources">
              <button className={source === 'tous' ? 'actif' : ''} onClick={() => changerSource('tous')}>
                {t('Tous')} <span className="nombre">{tous.length}</span>
              </button>
              {sources.map((s) => (
                <button key={s.id} className={source === s.id ? 'actif' : ''} onClick={() => changerSource(s.id)}>
                  {t(s.nom)} <span className="nombre">{s.n}</span>
                </button>
              ))}
            </div>
          )}
          <div className="vignettes-choix exemples-liste">
            {liste.map((o) => (
              <button key={o.id} className={`vignette-choix ${choisi === o.id ? 'choisie' : ''}`} title={o.note ?? o.nom} onClick={() => setChoisi(choisi === o.id ? null : o.id)}>
                <span className="vignette-image">{o.image ? <img src={o.image} alt="" /> : <span className="icone-asset">💡</span>}</span>
                <span className="vignette-nom">{o.nom}</span>
                <span className="vignette-genre">{o.monJeu ? t('Mon jeu · {nom}', { nom: o.monJeu }) : o.genre ? t(o.genre) : ''}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {source === 'tous' && !autres && el.autres.length > 0 && (
        <button className="bouton fantome exemples-autres" onClick={() => setAutres(true)}>
          {t('Voir aussi les autres genres ({n})', { n: el.autres.length })}
        </button>
      )}
      {ex && (
        <div className="exemples-mode">
          <div className="segments">
            {(
              [
                ['copier', 'Copier'],
                ['modifier', 'Modifier'],
                ['reutiliser', 'Réutiliser la base'],
              ] as [ModeExemple, string][]
            ).map(([id, nom]) => (
              <button key={id} className={mode === id ? 'actif' : ''} onClick={() => setMode(id)}>
                {t(nom)}
              </button>
            ))}
          </div>
          {(mode === 'modifier' || mode === 'reutiliser') && (
            <input
              autoFocus
              value={details}
              placeholder={mode === 'modifier' ? t('Quoi changer ? (couleurs, textes, formes…)') : t('Pour faire quoi ? (ex. {objet})', { objet: el.objet })}
              onChange={(e) => setDetails(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && envoyer(ex.id, mode, details)}
            />
          )}
          {styles.length > 0 && (
            <label className="case" title={t('Sinon, Claude refait l’exemple dans le style du jeu ({nom})', { nom: nomStyle })}>
              <input type="checkbox" checked={garderStyle} onChange={(e) => setGarderStyle(e.target.checked)} /> {t('Garder le style de l’exemple')}
            </label>
          )}
          {mode && (
            <button className="bouton principal" onClick={() => envoyer(ex.id, mode, details)}>
              {mode === 'copier' ? t('Copier « {nom} »', { nom: ex.nom }) : mode === 'modifier' ? t('Modifier « {nom} »', { nom: ex.nom }) : t('Réutiliser la base de « {nom} »', { nom: ex.nom })}
            </button>
          )}
        </div>
      )}
      {el.maquette !== undefined &&
        (voirMaquette && el.maquette ? (
          <BlocMaquette
            projet={projet}
            el={el}
            service={el.maquette}
            style={styles.length ? style : undefined}
            onUtiliser={(id) => envoyer(id, 'maquette')}
            onFermer={() => setVoirMaquette(false)}
          />
        ) : (
          <button
            className="bouton generer"
            disabled={!el.maquette}
            title={
              el.maquette
                ? el.type === 'interface'
                  ? t('{service} dessine l’écran d’après ta description, puis Claude le refait dans l’onglet Images', { service: el.maquette })
                  : t('{service} dessine l’objet sous 4 vues d’après ta description, puis Claude le modélise', { service: el.maquette })
                : t('Active ChatGPT, OpenAI ou Gemini dans Réglages → Services')
            }
            onClick={() => setVoirMaquette(true)}
          >
            ✨ {t('Créer une maquette')}
          </button>
        ))}
      <button className="bouton generer" onClick={() => envoyer(null, 'aucun')}>
        {styles.length ? (aucunExemple ? t('Créer en {nom}', { nom: nomStyle }) : t('Aucun : crée de zéro en {nom}', { nom: nomStyle })) : aucunExemple ? t('Créer sans maquette') : t('Aucun : crée de zéro')}
      </button>
    </div>
  );
}

/** Maquette dessinée par une IA d'images : description → image → Utiliser, Refaire ou Corriger. */
function BlocMaquette({
  projet,
  el,
  service,
  style,
  onUtiliser,
  onFermer,
}: {
  projet: string;
  el: Extract<Element, { k: 'exemples' }>;
  service: string;
  style?: Style3D;
  onUtiliser: (id: string) => void;
  onFermer: () => void;
}) {
  const maq = useMaquette(el.demande);
  const description = maq.description ?? el.objet;
  const [corriger, setCorriger] = useState(false);
  const [correction, setCorrection] = useState('');
  const [grande, setGrande] = useState(false);
  const [garder, setGarder] = useState(false);
  const m = maq.versions[maq.vue];
  const dessiner = (c?: string) => {
    void dessinerMaquette(projet, el.demande, { type: el.type, description, style, ...(c && m ? { correction: c, depuis: m.id } : {}) });
    setCorriger(false);
    setCorrection('');
  };
  const utiliser = async () => {
    if (garder)
      try {
        await api.garderMaquette(projet, m.id, { nom: el.objet, type: el.type, genre: el.genre });
      } catch (e) {
        changerMaquette(el.demande, { erreur: messageErreur(e) });
        return;
      }
    onUtiliser(m.id);
  };
  return (
    <div className="exemples-mode maquette">
      <textarea
        rows={3}
        value={description}
        disabled={maq.enCours}
        aria-label={t('Description de la maquette')}
        placeholder={t('Décris ce que tu veux voir (éléments, textes, couleurs…)')}
        onChange={(e) => changerMaquette(el.demande, { description: e.target.value })}
      />
      {m && (
        <button className={`maquette-image ${grande ? 'grande' : ''}`} onClick={() => setGrande((v) => !v)} title={grande ? t('Réduire') : t('Agrandir')}>
          <img src={m.image} alt={t('Maquette de « {objet} »', { objet: el.objet })} />
        </button>
      )}
      {maq.versions.length > 1 && (
        <div className="segments">
          {maq.versions.map((v, n) => (
            <button key={v.id} className={n === maq.vue ? 'actif' : ''} onClick={() => changerMaquette(el.demande, { vue: n })}>
              {n + 1}
            </button>
          ))}
        </div>
      )}
      {maq.erreur && <div className="aide erreur">{maq.erreur}</div>}
      {maq.enCours ? (
        <div className="actions">
          <span className="aide maquette-etape">✻ {maq.etape ?? t('{service} prépare la maquette…', { service })}</span>
          <button className="bouton" onClick={() => void api.arreterMaquette(el.demande)}>
            {t('Arrêter')}
          </button>
        </div>
      ) : corriger && m ? (
        <>
          <input
            autoFocus
            value={correction}
            placeholder={t('Quoi changer ? (couleurs, textes, formes…)')}
            onChange={(e) => setCorrection(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && correction.trim() && dessiner(correction.trim())}
          />
          <div className="actions">
            <button className="bouton" onClick={() => setCorriger(false)}>
              {t('Annuler')}
            </button>
            <button className="bouton principal" disabled={!correction.trim()} onClick={() => dessiner(correction.trim())}>
              {t('Corriger')}
            </button>
          </div>
        </>
      ) : m ? (
        <>
          <label className="case">
            <input type="checkbox" checked={garder} onChange={(e) => setGarder(e.target.checked)} /> {t('Garder aussi dans mes Inspirations')}
          </label>
          <div className="actions">
            <button className="bouton" disabled={!description.trim()} onClick={() => dessiner()}>
              {t('Refaire')}
            </button>
            <button className="bouton" onClick={() => setCorriger(true)}>
              {t('Corriger')}
            </button>
            <button className="bouton principal" onClick={() => void utiliser()}>
              {t('Utiliser cette maquette')}
            </button>
          </div>
        </>
      ) : (
        <div className="actions">
          <button className="bouton" onClick={onFermer}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={!description.trim()} onClick={() => dessiner()}>
            {t('Dessiner avec {service}', { service })}
          </button>
        </div>
      )}
    </div>
  );
}

/** Pastilles de couleurs d'une palette. */
function Palette({ couleurs }: { couleurs: string[] }) {
  return (
    <span className="da-palette">
      {couleurs.map((c, i) => (
        <span key={i} className="da-couleur" style={{ background: c }} title={c} />
      ))}
    </span>
  );
}

/**
 * Direction artistique du jeu (outil choisir_da) : forme (le même coffre dans chaque style) + thème (pastilles ou texte
 * libre) ; palette du thème choisi (ou de la proposition de l'agent), sinon l'agent la choisit après.
 */
function CarteDa({
  el,
  repondre,
}: {
  el: Extract<Element, { k: 'da' }>;
  repondre: (r: { forme: Style3D; theme: string; palette: string[]; ambiance: string; ecarts: string }) => void;
}) {
  const p = el.proposition;
  const [forme, setForme] = useState<Style3D>(p?.forme ?? el.da.forme ?? 'studs');
  const [theme, setTheme] = useState(p?.theme ?? el.da.theme ?? '');
  const [ecarts, setEcarts] = useState(el.da.ecarts ?? '');
  const [voirEcarts, setVoirEcarts] = useState(!!el.da.ecarts);
  // Couleurs et ambiance connues pour un thème : la proposition de l'agent, la DA actuelle ou une pastille.
  const connus = useMemo(() => {
    const m = new Map<string, { palette: string[]; ambiance: string }>();
    for (const x of THEMES_DA) m.set(x.nom.toLowerCase(), { palette: x.palette, ambiance: x.ambiance });
    if (el.da.theme) m.set(el.da.theme.toLowerCase(), { palette: el.da.palette, ambiance: el.da.ambiance ?? '' });
    if (p?.theme) m.set(p.theme.toLowerCase(), { palette: p.palette ?? [], ambiance: p.ambiance ?? '' });
    return m;
  }, [el.da, p]);
  const infos = connus.get(theme.trim().toLowerCase());
  const valider = () => theme.trim() && repondre({ forme, theme: theme.trim(), palette: infos?.palette ?? [], ambiance: infos?.ambiance ?? '', ecarts: voirEcarts ? ecarts : '' });
  if (el.statut)
    return (
      <div className="carte-demande carte-choix repondue">
        <div className="carte-titre">
          <span className="point-info" /> {t('Direction artistique du jeu')}
        </div>
        <div className="aide da-repondue">
          {el.statut} {el.palette && el.palette.length > 0 && <Palette couleurs={el.palette} />}
        </div>
      </div>
    );
  return (
    <div className="carte-demande carte-choix carte-da">
      <div className="carte-titre">
        <span className="point-info" /> {t('Avant de créer « {pour} » : direction artistique du jeu', { pour: el.pour })}
      </div>
      <div className="aide">{t('Tout ce qui se voit (map, interfaces, modèles, monstres, icônes) suivra la forme et le thème choisis.')}</div>
      {p?.raison && <div className="da-proposition">💡 {t('Proposition de l’agent : {raison}', { raison: p.raison })}</div>}
      <div className="da-titre">{t('Forme')}</div>
      <div className="vignettes-choix">
        {el.styles.map((o) => (
          <button key={o.id} className={`vignette-choix ${forme === o.id ? 'choisie' : ''}`} title={t(o.description)} onClick={() => setForme(o.id)}>
            <span className="vignette-image">{o.image ? <img src={o.image} alt="" /> : <span className="icone-asset">🧊</span>}</span>
            <span className="vignette-nom">{t(o.nom)}</span>
          </button>
        ))}
      </div>
      <div className="da-titre">{t('Thème')}</div>
      <div className="pilules-choix da-themes">
        {[...(p?.theme && !THEMES_DA.some((x) => x.nom.toLowerCase() === p.theme!.toLowerCase()) ? [p.theme] : []), ...THEMES_DA.map((x) => x.nom)].map((nom) => (
          <button key={nom} className={theme.trim().toLowerCase() === nom.toLowerCase() ? 'actif' : ''} onClick={() => setTheme(nom)}>
            {t(nom)}
          </button>
        ))}
      </div>
      <input
        value={theme}
        placeholder={t('Ou décris ton thème (ex. moyen-âge sombre, néon futuriste)')}
        onChange={(e) => setTheme(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && valider()}
      />
      {theme.trim() && (
        <div className="aide da-couleurs" title={infos?.ambiance || undefined}>
          {infos && infos.palette.length > 0 ? (
            <>
              <Palette couleurs={infos.palette} /> {t('Couleurs du thème')}
            </>
          ) : (
            t('L’agent choisira les couleurs et l’ambiance de ce thème.')
          )}
        </div>
      )}
      {voirEcarts ? (
        <input
          value={ecarts}
          placeholder={t('Exceptions voulues (ex. interface futuriste malgré le thème)')}
          onChange={(e) => setEcarts(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && valider()}
        />
      ) : (
        <button className="bouton fantome da-ecarts" onClick={() => setVoirEcarts(true)}>
          {t('Ajouter une exception voulue')}
        </button>
      )}
      <button className="bouton principal" disabled={!theme.trim()} onClick={valider}>
        {t('Valider : {forme} · {theme}', { forme: t(NOMS_STYLES_3D[forme]), theme: theme.trim() || '…' })}
      </button>
    </div>
  );
}

/** Choix visuel en vignettes (outil proposer_assets). */
function CarteChoix({ el, choisir }: { el: Extract<Element, { k: 'choix' }>; choisir: (d: string, i: number | null) => void }) {
  return (
    <div className={`carte-demande carte-choix ${el.statut ? 'repondue' : ''}`}>
      <div className="carte-titre">
        <span className="point-info" /> {el.question}
      </div>
      {!el.statut && <div className="aide">{t('Choisis-en une : clique sur la vignette')}</div>}
      <div className="vignettes-choix">
        {el.options.map((o, i) => (
          <button key={i} className={`vignette-choix ${el.statut === o.nom ? 'choisie' : ''}`} disabled={!!el.statut} onClick={() => choisir(el.demande, i)}>
            <span className="vignette-image">{o.image ? <img src={o.image} alt="" /> : <span className="icone-asset">🧊</span>}</span>
            <span className="vignette-nom">{o.nom}</span>
          </button>
        ))}
      </div>
      {el.statut ? (
        <div className="aide">{t('Choix : {statut}', { statut: t(el.statut) })}</div>
      ) : (
        <button className="bouton generer" onClick={() => choisir(el.demande, null)}>
          ✨ {t('Générer une autre')}
        </button>
      )}
    </div>
  );
}
