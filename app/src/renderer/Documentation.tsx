import { useEffect, useMemo, useRef, useState } from 'react';
import { sansAccents } from '../shared/texte';
import { DOCS, type PageDoc } from './docsContenu';
import { IChevron, ILoupe, IX } from './icones';
import { t } from './i18n';

const SANS_ACCENT = (s: string) => sansAccents(s).toLowerCase();

/**
 * Texte en gras → page qui en parle. [mot-clé sans accents, page, exact ?] ; le premier qui correspond gagne
 * (« exact » = le gras doit être exactement ce mot). Un gras sans correspondance reste un simple gras.
 */
const LIENS: [string, string, boolean?][] = [
  ["ce qu'est lupo", 'ce-quest-lupo'],
  ['toutes les fonctionnalites', 'fonctionnalites'],
  ["ce qu'il te faut", 'prerequis'],
  ['glossaire', 'glossaire'],
  ['installer et', 'installer'],
  ['premier lancement', 'premier-lancement'],
  ['se reperer', 'se-reperer'],
  ['premier projet', 'premier-projet'],
  ['nouveau projet', 'premier-projet'],
  ["relancer l'assistant", 'premier-lancement'],
  ['connexion a claude', 'agents-connexion'],
  ['se deconnecter', 'agents-connexion'],
  ['connecter claude', 'agents-connexion'],
  ['lancer et piloter', 'agents-piloter'],
  ['studio occupe', 'agents-piloter'],
  ['les agents ia', 'agents-piloter'],
  ['pause', 'agents-pause'],
  ['reprendre', 'agents-pause'],
  ['equipes', 'agents-equipes'],
  ['diffuser', 'agents-equipes'],
  ['pieces jointes', 'agents-chat'],
  ['dictee', 'agents-chat'],
  ['skills', 'agents-skills'],
  ['memoire', 'agents-skills'],
  ['plugin studio', 'studio-plugin'],
  ['synchro', 'studio-synchro'],
  ['captures et playtest', 'studio-agents'],
  ['playtest', 'studio-agents'],
  ['verifier la map', 'studio-map'],
  ['apercus avant', 'studio-apercus'],
  ['mettre en jeu', 'studio-apercus'],
  ['plusieurs places', 'studio-places'],
  ['publier', 'studio-publier'],
  ["j'ai publie", 'studio-publier'],
  ['jeu roblox', 'studio-publier'],
  ['inserer dans studio', 'assets-3d'],
  ['apercu 3d', 'assets-3d'],
  ['envoyer vers roblox', 'assets-3d'],
  ['bibliotheque', 'assets-biblio'],
  ['les assets', 'assets-biblio'],
  ['onglet assets', 'assets-onglet'],
  ['accepter', 'assets-onglet'],
  ['refaire', 'assets-onglet'],
  ['creer', 'assets-creer', true],
  ['assets', 'assets-onglet', true],
  ['revenir ici', 'projet-versions'],
  ['versions', 'projet-versions'],
  ['ton projet', 'projet-vit'],
  ['carte', 'projet-carte'],
  ['notes', 'projet-carte', true],
  ['jeu complet', 'projet-modeles'],
  ['ctrl+k', 'param-raccourcis'],
  ['ctrl k', 'param-raccourcis'],
  ['rechercher', 'param-raccourcis'],
  ['raccourcis', 'param-raccourcis'],
  ['theme', 'param-apparence'],
  ['langue', 'param-apparence'],
  ['reglages', 'param-reglages'],
  ['parametres', 'param-reglages'],
  ['journal', 'aide-journal'],
  ["triangle d'alerte", 'aide-journal'],
  ['aide et', 'aide-depannage'],
  ['depannage', 'aide-depannage'],
  ['open cloud', 'glossaire'],
  ['documentation', 'bienvenue'],
  ['roblox studio', 'studio-plugin'],
  ['studio', 'studio-plugin', true],
  ['agents', 'agents-piloter', true],
];

/** Page vers laquelle mène un texte en gras (null = aucune). */
function cibleDe(gras: string, courante: string): string | null {
  const n = SANS_ACCENT(gras).replace(/[’‘]/g, "'").trim();
  const trouve = LIENS.find(([mot, , exact]) => (exact ? n === mot : n.includes(mot)));
  return trouve && trouve[1] !== courante ? trouve[1] : null;
}

/** **gras** (cliquable quand une page en parle) et `code` dans une ligne. */
function enLigne(texte: string, courante: string, aller: (id: string) => void): React.ReactNode[] {
  return texte.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((m, i) => {
    if (m.startsWith('**')) {
      const gras = m.slice(2, -2);
      const cible = cibleDe(gras, courante);
      return cible ? (
        <strong key={i}>
          <button className="doc-lien-texte" onClick={() => aller(cible)}>
            {gras}
          </button>
        </strong>
      ) : (
        <strong key={i}>{gras}</strong>
      );
    }
    if (m.startsWith('`')) return <code key={i}>{m.slice(1, -1)}</code>;
    return m;
  });
}

/** Mini-Markdown de `docsContenu.ts` : titres, listes, astuces, paragraphes. */
function Corps({ texte, courante, aller }: { texte: string; courante: string; aller: (id: string) => void }) {
  const enLigne2 = (s: string) => enLigne(s, courante, aller);
  const blocs: React.ReactNode[] = [];
  let liste: string[] = [];
  let para: string[] = [];
  const viderListe = () => {
    if (liste.length)
      blocs.push(
        <ul key={blocs.length}>
          {liste.map((l, i) => (
            <li key={i}>{enLigne2(l)}</li>
          ))}
        </ul>,
      );
    liste = [];
  };
  const viderPara = () => {
    if (para.length) blocs.push(<p key={blocs.length}>{enLigne2(para.join(' '))}</p>);
    para = [];
  };
  for (const ligne of texte.split('\n')) {
    if (ligne.startsWith('## ')) {
      viderListe();
      viderPara();
      blocs.push(<h2 key={blocs.length}>{ligne.slice(3)}</h2>);
    } else if (ligne.startsWith('- ')) {
      viderPara();
      liste.push(ligne.slice(2));
    } else if (ligne.startsWith('> ')) {
      viderListe();
      viderPara();
      blocs.push(
        <div className="doc-astuce" key={blocs.length}>
          {enLigne2(ligne.slice(2))}
        </div>,
      );
    } else if (!ligne.trim()) {
      viderListe();
      viderPara();
    } else {
      viderListe();
      para.push(ligne);
    }
  }
  viderListe();
  viderPara();
  return <>{blocs}</>;
}

/** Fenêtre « Documentation » : menu des pages à gauche, page à droite, recherche en haut. */
export function Documentation({ onFermer }: { onFermer: () => void }) {
  const toutes = useMemo(() => DOCS.flatMap((s) => s.pages.map((p) => ({ ...p, section: s.titre }))), []);
  const [id, setId] = useState(toutes[0].id);
  const [recherche, setRecherche] = useState('');
  const [ferme, setFerme] = useState<Set<string>>(new Set());
  const zone = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [onFermer]);

  const q = SANS_ACCENT(recherche.trim());
  const resultats = useMemo(() => (q ? toutes.filter((p) => SANS_ACCENT(`${p.titre} ${p.resume} ${p.corps}`).includes(q)) : []), [q, toutes]);

  const index = toutes.findIndex((p) => p.id === id);
  const page: PageDoc & { section: string } = toutes[index] ?? toutes[0];
  const suivante = toutes[index + 1];
  const precedente = toutes[index - 1];

  const aller = (nouveau: string) => {
    setId(nouveau);
    setRecherche('');
    zone.current?.scrollTo({ top: 0 });
  };
  const basculer = (titre: string) =>
    setFerme((s) => {
      const n = new Set(s);
      if (n.has(titre)) n.delete(titre);
      else n.add(titre);
      return n;
    });

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className="doc" role="dialog" aria-label={t('Documentation')}>
        <aside className="doc-menu">
          <div className="doc-recherche">
            <ILoupe width={14} height={14} />
            <input type="search" placeholder={t('Rechercher…')} value={recherche} onChange={(e) => setRecherche(e.target.value)} autoFocus />
          </div>
          <nav>
            {q ? (
              resultats.length ? (
                resultats.map((p) => (
                  <button key={p.id} className={`doc-lien${p.id === id ? ' actif' : ''}`} onClick={() => aller(p.id)}>
                    <span>{p.titre}</span>
                    <small>{p.section}</small>
                  </button>
                ))
              ) : (
                <p className="aide doc-vide">{t('Aucun résultat.')}</p>
              )
            ) : (
              DOCS.map((s) => {
                const replie = ferme.has(s.titre);
                return (
                  <div key={s.titre} className="doc-section">
                    <button className="doc-titre-section" onClick={() => basculer(s.titre)} aria-expanded={!replie}>
                      <IChevron width={12} height={12} className={replie ? '' : 'ouvert'} />
                      {s.titre}
                    </button>
                    {!replie &&
                      s.pages.map((p) => (
                        <button key={p.id} className={`doc-lien${p.id === id ? ' actif' : ''}`} onClick={() => aller(p.id)}>
                          {p.titre}
                        </button>
                      ))}
                  </div>
                );
              })
            )}
          </nav>
        </aside>

        <div className="doc-contenu" ref={zone}>
          <button className="bouton-icone doc-fermer" title={t('Fermer')} onClick={onFermer}>
            <IX width={16} height={16} />
          </button>
          <article>
            <div className="doc-fil">{page.section}</div>
            <h1>{page.titre}</h1>
            <p className="doc-resume">{page.resume}</p>
            <Corps texte={page.corps} courante={page.id} aller={aller} />
          </article>
          <div className="doc-nav">
            {precedente ? (
              <button className="doc-pas" onClick={() => aller(precedente.id)}>
                <small>{t('Précédent')}</small>
                <span>{precedente.titre}</span>
              </button>
            ) : (
              <span />
            )}
            {suivante && (
              <button className="doc-pas suivant" onClick={() => aller(suivante.id)}>
                <small>{t('Suivant')}</small>
                <span>{suivante.titre}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
