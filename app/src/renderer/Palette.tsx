import { useEffect, useMemo, useRef, useState } from 'react';
import { sansAccents } from '../shared/texte';
import { api, nomDe } from './api';
import { fournisseurFichiers, insererDansChat, toutesCommandes, type Commande } from './commandes';
import { t } from './i18n';
import { IFichiers } from './icones';
import { lirePrefs } from './prefs';

/** Minuscules sans accents. */
const plier = (s: string) => sansAccents(s).toLowerCase();

interface Ligne {
  id: string;
  titre: string;
  detail?: string;
  groupe: string;
  raccourci?: string;
  fichier?: boolean;
  action: () => void;
}

/** Score de correspondance (plus petit = mieux), null si un mot manque. */
function score(texte: string, mots: string[]): number | null {
  const p = plier(texte);
  let s = 0;
  for (const m of mots) {
    const i = p.indexOf(m);
    if (i < 0) return null;
    s += i === 0 || /[\s/\\:.«-]/.test(p[i - 1]) ? i / 100 : 1 + i / 100; // début de mot = mieux
  }
  return s;
}

/**
 * Menu Ctrl+K : une seule barre pour tout trouver — commandes, fichiers du projet affiché, textes tout prêts.
 * Flèches + Entrée, Échap pour fermer.
 */
export function Palette({ mode, onFermer }: { mode?: 'fichiers' | 'textes'; onFermer: () => void }) {
  const [requete, setRequete] = useState('');
  const [choix, setChoix] = useState(0);
  const [fichiers, setFichiers] = useState<string[]>([]);
  const liste = useRef<HTMLDivElement>(null);
  const commandes = useMemo<Commande[]>(() => (mode ? [] : toutesCommandes()), [mode]);
  const fournisseur = useMemo(() => fournisseurFichiers(), []);

  useEffect(() => {
    if (!fournisseur || mode === 'textes') return;
    let vivant = true;
    void api
      .tousLesFichiers(fournisseur.projet)
      .then((l) => vivant && setFichiers(l))
      .catch(() => {});
    return () => {
      vivant = false;
    };
  }, [fournisseur, mode]);

  const lignes = useMemo<Ligne[]>(() => {
    const mots = plier(requete).split(/\s+/).filter(Boolean);
    const textes: Ligne[] =
      mode === 'fichiers'
        ? []
        : lirePrefs().textes.map((x) => ({
            id: `texte:${x.id}`,
            titre: t('Insérer : {titre}', { titre: x.titre }),
            detail: x.texte.replace(/\s+/g, ' ').slice(0, 90),
            groupe: t('Texte tout prêt'),
            action: () => insererDansChat(x.texte),
          }));
    const cmd: Ligne[] = commandes.map(
      (c) =>
        ({ id: c.id, titre: c.titre, groupe: c.groupe, raccourci: c.raccourci, action: c.action, detail: undefined, mots: c.mots }) as Ligne & {
          mots?: string;
        },
    );
    const base = fournisseur?.projet ?? '';
    const fic: Ligne[] = fichiers.map((f) => ({
      id: `fichier:${f}`,
      titre: nomDe(f),
      detail: f.slice(base.length + 1, -nomDe(f).length - 1),
      groupe: t('Fichier'),
      fichier: true,
      action: () => fournisseur?.ouvrir(f),
    }));
    if (!mots.length) return [...cmd, ...textes].slice(0, mode ? 60 : 40);
    const trier = (l: (Ligne & { mots?: string })[], cle: (x: Ligne & { mots?: string }) => string, max: number) =>
      l
        .map((x) => ({ x, s: score(cle(x), mots) }))
        .filter((r): r is { x: Ligne; s: number } => r.s !== null)
        .sort((a, b) => a.s - b.s)
        .slice(0, max)
        .map((r) => r.x);
    return [
      ...trier(cmd, (x) => `${x.titre} ${x.groupe} ${x.mots ?? ''}`, 20),
      ...trier(textes, (x) => `${x.titre} ${x.detail}`, 10),
      ...trier(fic, (x) => `${x.titre} ${x.detail}`, 40),
    ];
  }, [requete, commandes, fichiers, fournisseur, mode]);

  const i = Math.min(choix, Math.max(0, lignes.length - 1));
  useEffect(() => {
    liste.current?.querySelector('.palette-ligne.courante')?.scrollIntoView({ block: 'nearest' });
  }, [i]);

  function lancer(l: Ligne | undefined) {
    if (!l) return;
    onFermer();
    setTimeout(l.action, 0); // après la fermeture (le focus revient où il faut)
  }

  const placeholder =
    mode === 'fichiers'
      ? t('Chercher un fichier du projet…')
      : mode === 'textes'
        ? t('Chercher un texte tout prêt…')
        : t('Tape une commande, un fichier ou un texte tout prêt…');

  return (
    <div className="voile palette-voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className="palette" role="dialog" aria-label={t('Menu des commandes')}>
        <input
          autoFocus
          className="palette-saisie"
          value={requete}
          placeholder={placeholder}
          onChange={(e) => {
            setRequete(e.target.value);
            setChoix(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setChoix((i + 1) % Math.max(1, lignes.length));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setChoix((i - 1 + lignes.length) % Math.max(1, lignes.length));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              lancer(lignes[i]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onFermer();
            }
          }}
        />
        <div className="palette-liste" ref={liste}>
          {lignes.map((l, n) => (
            <button key={l.id} className={`palette-ligne ${n === i ? 'courante' : ''}`} onMouseMove={() => n !== i && setChoix(n)} onClick={() => lancer(l)}>
              {l.fichier && <IFichiers width={13} height={13} />}
              <span className="palette-titre">{l.titre}</span>
              {l.detail && <span className="palette-detail">{l.detail}</span>}
              <span className="pousse" />
              {l.raccourci && <kbd>{l.raccourci}</kbd>}
              <span className="palette-groupe">{l.groupe}</span>
            </button>
          ))}
          {!lignes.length && <div className="palette-vide">{t('Rien trouvé.')}</div>}
        </div>
        <div className="palette-pied">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t('choisir')}
          </span>
          <span>
            <kbd>Entrée</kbd> {t('lancer')}
          </span>
          <span>
            <kbd>Échap</kbd> {t('fermer')}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Liste des raccourcis clavier (fenêtre « Raccourcis », Ctrl+/). */
export const RACCOURCIS: { touches: string; action: string; groupe: string }[] = [
  { touches: 'Ctrl+K', action: 'Menu des commandes (tout trouver)', groupe: 'Partout' },
  { touches: 'Ctrl+P', action: 'Chercher un fichier du projet', groupe: 'Partout' },
  { touches: 'Ctrl+,', action: 'Réglages', groupe: 'Partout' },
  { touches: 'Ctrl+/', action: 'Liste des raccourcis', groupe: 'Partout' },
  { touches: 'Ctrl+Tab', action: 'Onglet de projet suivant', groupe: 'Partout' },
  { touches: 'Ctrl+Maj+Tab', action: 'Onglet de projet précédent', groupe: 'Partout' },
  { touches: 'Ctrl+1 … 9', action: 'Aller à l’onglet de projet n°1 à 9 (Ctrl+0 = Accueil)', groupe: 'Partout' },
  { touches: 'Ctrl+N', action: 'Nouveau projet', groupe: 'Partout' },
  { touches: 'Ctrl+Maj+A', action: 'Ajouter un agent Claude', groupe: 'Projet' },
  { touches: 'Ctrl+Maj+G', action: 'Section Agents', groupe: 'Projet' },
  { touches: 'Ctrl+Maj+J', action: 'Section Jeu (tableau de bord)', groupe: 'Projet' },
  { touches: 'Ctrl+Maj+E', action: 'Aller à l’agent suivant qui t’attend', groupe: 'Projet' },
  { touches: 'Ctrl+Maj+F', action: 'Agrandir / réduire le chat actif', groupe: 'Projet' },
  { touches: 'Ctrl+B', action: 'Afficher / cacher les fichiers', groupe: 'Projet' },
  { touches: 'Ctrl+ù', action: 'Afficher / cacher le terminal', groupe: 'Projet' },
  { touches: 'Ctrl+S', action: 'Enregistrer le fichier', groupe: 'Éditeur' },
  { touches: 'Entrée', action: 'Envoyer le message', groupe: 'Chat' },
  { touches: 'Maj+Entrée', action: 'Aller à la ligne', groupe: 'Chat' },
  { touches: 'Échap', action: 'Arrêter l’agent qui travaille', groupe: 'Chat' },
  { touches: 'Ctrl+Maj+Espace', action: 'Dictée vocale (appuyer pour commencer, encore pour finir)', groupe: 'Chat' },
  { touches: '/', action: 'Commandes de l’agent (au début du message)', groupe: 'Chat' },
];

export function FenetreRaccourcis({ onFermer }: { onFermer: () => void }) {
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [onFermer]);
  const groupes = [...new Set(RACCOURCIS.map((r) => r.groupe))];
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className="modale raccourcis" role="dialog" aria-labelledby="titre-raccourcis">
        <h2 id="titre-raccourcis">{t('Raccourcis clavier')}</h2>
        {groupes.map((g) => (
          <section key={g}>
            <h3>{t(g)}</h3>
            {RACCOURCIS.filter((r) => r.groupe === g).map((r) => (
              <div key={r.touches} className="ligne-raccourci">
                <span>{t(r.action)}</span>
                <span className="pousse" />
                <kbd>{t(r.touches)}</kbd>
              </div>
            ))}
          </section>
        ))}
        <div className="modale-actions">
          <span className="pousse" />
          <button className="bouton principal" autoFocus onClick={onFermer}>
            {t('Fermer')}
          </button>
        </div>
      </div>
    </div>
  );
}
