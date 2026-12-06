import { useEffect, useRef, useState } from 'react';
import type { ModeleNouveauProjet, Projet } from '../shared/api';
import { api, messageErreur } from './api';
import { FenetreApparence, styleTeinte, VignetteProjet } from './ApparenceProjet';
import { ICrayon, ICube, IDossier, IEtoile, IPlus, IX } from './icones';
import { t, langueActuelle } from './i18n';

function depuis(iso?: string): string {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return t("à l'instant");
  if (min < 60) return t('il y a {n} min', { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t('il y a {n} h', { n: h });
  const j = Math.round(h / 24);
  return j < 30 ? t('il y a {n} j', { n: j }) : new Date(iso).toLocaleDateString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR');
}

/** Ordre de l'Accueil : projets sans place choisie d'abord (déjà triés par date d'ouverture), puis l'ordre rangé à la main. */
function trier(liste: Projet[]): Projet[] {
  const sans = liste.filter((p) => p.ordre === undefined);
  const avec = liste.filter((p) => p.ordre !== undefined).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
  return [...sans, ...avec];
}

export function Accueil({ onOuvrir }: { onOuvrir: (chemin: string) => void }) {
  const [projets, setProjets] = useState<Projet[]>([]);
  const [creation, setCreation] = useState(false);
  const [edition, setEdition] = useState(false);
  const [perso, setPerso] = useState<Projet | null>(null);
  // Pendant un glisser : chemin de la carte tenue + ordre de travail (enregistré au lâcher).
  const [glisse, setGlisse] = useState<string | null>(null);
  const [ordreTemp, setOrdreTemp] = useState<string[] | null>(null);
  const vientDeGlisser = useRef(false);

  const [version, setVersion] = useState('');
  // Clic droit sur une carte : menu « Ouvrir l'emplacement ».
  const [menu, setMenu] = useState<{ x: number; y: number; projet: Projet } | null>(null);

  useEffect(() => {
    if (!menu) return;
    const fermer = () => setMenu(null);
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null);
    window.addEventListener('pointerdown', fermer);
    window.addEventListener('blur', fermer);
    window.addEventListener('resize', fermer);
    window.addEventListener('keydown', touche);
    return () => {
      window.removeEventListener('pointerdown', fermer);
      window.removeEventListener('blur', fermer);
      window.removeEventListener('resize', fermer);
      window.removeEventListener('keydown', touche);
    };
  }, [menu]);

  const charger = () => api.listeProjets().then(setProjets);
  useEffect(() => void charger(), []);
  useEffect(() => void api.version().then(setVersion), []);

  useEffect(() => {
    if (!edition) return;
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && !perso && setEdition(false);
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [edition, perso]);

  const tries = trier(projets);
  const affiches = ordreTemp ? ordreTemp.map((c) => tries.find((p) => p.chemin === c)).filter((p): p is Projet => !!p) : tries;
  const favoris = affiches.filter((p) => p.favori);
  const autres = affiches.filter((p) => !p.favori);
  const range = projets.some((p) => p.ordre !== undefined);

  /** Mode Éditer : on attrape une carte et on la dépose ailleurs dans son groupe (favoris ou non). */
  function attraper(e: React.PointerEvent, p: Projet) {
    if (!edition || e.button !== 0 || (e.target as HTMLElement).closest('.actions-carte')) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const groupe = p.favori ? 'favoris' : 'autres';
    let ordre = [...favoris, ...autres].map((x) => x.chemin);
    let actif = false;
    const pointeur = e.pointerId;
    const bouger = (ev: PointerEvent) => {
      if (ev.pointerId !== pointeur) return;
      if (!actif) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
        actif = true;
        setGlisse(p.chemin);
      }
      // Carte la plus proche du pointeur dans le même groupe ; avant ou après selon le côté.
      let cible: HTMLElement | null = null;
      let d = Number.POSITIVE_INFINITY;
      for (const li of document.querySelectorAll<HTMLElement>(`.grille-projets[data-groupe="${groupe}"] > li[data-chemin]`)) {
        const r = li.getBoundingClientRect();
        const dist = Math.hypot(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
        if (dist < d) [d, cible] = [dist, li];
      }
      const c = cible?.dataset.chemin;
      if (!cible || !c || c === p.chemin) return;
      const r = cible.getBoundingClientRect();
      const sans = ordre.filter((x) => x !== p.chemin);
      const i = sans.indexOf(c) + (ev.clientX > r.left + r.width / 2 ? 1 : 0);
      const nouveau = [...sans.slice(0, i), p.chemin, ...sans.slice(i)];
      if (nouveau.join('|') !== ordre.join('|')) {
        ordre = nouveau;
        setOrdreTemp(nouveau);
      }
    };
    const lacher = (ev: PointerEvent) => {
      if (ev.pointerId !== pointeur) return;
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
      window.removeEventListener('pointercancel', lacher);
      setGlisse(null);
      if (!actif) return;
      vientDeGlisser.current = true; // le clic qui suit le lâcher n'ouvre pas « Personnaliser »
      setTimeout(() => (vientDeGlisser.current = false), 0);
      setProjets((liste) => liste.map((x) => ({ ...x, ordre: ordre.indexOf(x.chemin) })));
      setOrdreTemp(null);
      void api.rangerProjets(ordre).then(charger);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
    window.addEventListener('pointercancel', lacher);
  }

  async function basculerFavori(p: Projet) {
    setProjets((liste) => liste.map((x) => (x.chemin === p.chemin ? { ...x, favori: !p.favori } : x)));
    await api.modifierProjet(p.chemin, { favori: !p.favori });
    void charger();
  }

  function cliquer(p: Projet) {
    if (vientDeGlisser.current) return;
    if (edition) setPerso(p);
    else onOuvrir(p.chemin);
  }

  const grille = (liste: Projet[], groupe: 'favoris' | 'autres') => (
    <ul className={`grille-projets${edition ? ' edition' : ''}`} data-groupe={groupe}>
      {liste.map((p) => (
        <li key={p.chemin} data-chemin={p.chemin} className={glisse === p.chemin ? 'tenue' : undefined}>
          <button
            className={`carte-projet${p.couleur ? ' teinte' : ''}`}
            style={styleTeinte(p)}
            disabled={!p.existe && !edition}
            onClick={() => cliquer(p)}
            onPointerDown={(e) => attraper(e, p)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, projet: p });
            }}
            title={edition ? t('Glisser pour déplacer · clic pour le nom, l’icône et la couleur') : p.chemin}
          >
            <VignetteProjet projet={p} />
            <span className="infos-projet">
              <strong>{p.nom}</strong>
              <span className="attenue petit">{p.existe ? depuis(p.ouvertLe ?? p.creeLe) : t('dossier introuvable')}</span>
              <span className="attenue petit chemin">{p.chemin}</span>
            </span>
          </button>
          <span className="actions-carte">
            {edition && (
              <button className={`favori-projet${p.favori ? ' allume' : ''}`} title={p.favori ? t('Retirer des favoris') : t('Mettre en favori')} onClick={() => basculerFavori(p)}>
                <IEtoile width={14} height={14} fill={p.favori ? 'currentColor' : 'none'} />
              </button>
            )}
            <button className="retirer-projet" title={t('Retirer de la liste')} onClick={() => retirer(p)}>
              <IX width={14} height={14} />
            </button>
          </span>
        </li>
      ))}
    </ul>
  );

  async function ouvrirExistant() {
    const p = await api.ajouterProjetExistant();
    if (p) onOuvrir(p.chemin);
  }

  async function retirer(p: Projet) {
    if (!confirm(t("Retirer « {nom} » de la liste ?\nLe dossier n'est pas supprimé.", { nom: p.nom }))) return;
    await api.retirerProjet(p.chemin);
    void charger();
  }

  return (
    <main className="accueil">
      <section className="accueil-tete">
        <div className="logo-grand">
          <ICube width={34} height={34} />
        </div>
        <div>
          <h1>{t('Tes jeux Roblox')}</h1>
          <p className="attenue">{t('Code, assets, notes et Claude au même endroit.')}</p>
        </div>
      </section>

      <div className="accueil-actions">
        <button className="bouton principal grand" onClick={() => setCreation(true)}>
          <IPlus /> {t('Nouveau projet')}
        </button>
        <button className="bouton grand" onClick={ouvrirExistant}>
          <IDossier /> {t('Ouvrir un dossier')}
        </button>
        {projets.length > 0 && !edition && (
          <button className="bouton-editer-accueil" title={t('Ranger tes jeux : ordre, favoris, noms, icônes et couleurs')} onClick={() => setEdition(true)}>
            <ICrayon width={15} height={15} /> {t('Éditer')}
          </button>
        )}
      </div>

      {edition && (
        <div className="bandeau-edition-accueil">
          <ICrayon width={16} height={16} />
          <strong>{t('Ranger tes jeux')}</strong>
          <span className="attenue" title={t('Glisse une carte pour la déplacer. L’étoile la met dans « Favoris », tout en haut. Clique une carte pour changer son nom, son icône et sa couleur.')}>
            {t('Glisse pour déplacer · ☆ favori · clic = nom, icône, couleur')}
          </span>
          <button className="bouton principal" onClick={() => setEdition(false)}>
            {t('Terminé')}
          </button>
        </div>
      )}

      {projets.length === 0 ? (
        <>
          <h2 className="titre-section">{t('Projets récents')}</h2>
          <p className="attenue">{t("Aucun projet pour l'instant. Crée ton premier jeu !")}</p>
        </>
      ) : (
        <>
          {favoris.length > 0 && (
            <>
              <h2 className="titre-section favoris">
                <IEtoile width={12} height={12} fill="currentColor" /> {t('Favoris')}
              </h2>
              {grille(favoris, 'favoris')}
            </>
          )}
          {autres.length > 0 && (
            <>
              <h2 className={`titre-section${favoris.length > 0 ? ' apres-favoris' : ''}`}>
                {favoris.length > 0 ? t('Autres projets') : range ? t('Mes projets') : t('Projets récents')}
              </h2>
              {grille(autres, 'autres')}
            </>
          )}
        </>
      )}

      {menu && (
        <div
          className="menu-contexte"
          style={{ left: Math.min(menu.x, window.innerWidth - 250), top: Math.min(menu.y, window.innerHeight - 90) }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              void api.afficherProjet(menu.projet.chemin);
              setMenu(null);
            }}
          >
            <IDossier width={13} height={13} /> {t("Ouvrir l'emplacement du dossier")}
          </button>
          <button
            onClick={() => {
              setPerso(menu.projet);
              setMenu(null);
            }}
          >
            <ICrayon width={13} height={13} /> {t('Renommer…')}
          </button>
        </div>
      )}

      {perso && <FenetreApparence projet={perso} onFermer={() => setPerso(null)} onChange={charger} />}
      {creation && <NouveauProjet onFermer={() => setCreation(false)} onCree={(p) => onOuvrir(p.chemin)} />}
      {version && <span className="version-lupo">Lupo v{version}</span>}
    </main>
  );
}

export function NouveauProjet({ onFermer, onCree }: { onFermer: () => void; onCree: (p: Projet) => void }) {
  const [nom, setNom] = useState('');
  const [parent, setParent] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [modele, setModele] = useState<ModeleNouveauProjet>('complet');

  useEffect(() => void api.dossierParDefaut().then(setParent), []);

  const invalide = /[<>:"/\\|?*]/.test(nom);

  async function creer(e: React.FormEvent) {
    e.preventDefault();
    setEnCours(true);
    setErreur('');
    try {
      onCree(await api.creerProjet(nom, parent, modele));
    } catch (er) {
      setErreur(messageErreur(er));
      setEnCours(false);
    }
  }

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <form className="modale" onSubmit={creer}>
        <h2>{t('Nouveau projet Roblox')}</h2>
        <label className="champ">
          <span>{t('Nom du jeu')}</span>
          <input autoFocus value={nom} onChange={(e) => setNom(e.target.value)} placeholder={t('Mon super jeu')} />
          {invalide && (
            <span className="aide erreur-texte">
              {t('Caractères interdits :')} {'< > : " / \\ | ? *'}
            </span>
          )}
        </label>
        <label className="champ">
          <span>{t('Emplacement')}</span>
          <div className="ligne">
            <input value={parent} onChange={(e) => setParent(e.target.value)} />
            <button
              type="button"
              className="bouton"
              onClick={async () => {
                const d = await api.choisirDossier(parent);
                if (d) setParent(d);
              }}
            >
              {t('Parcourir…')}
            </button>
          </div>
          {nom.trim() && !invalide && (
            <span className="aide">
              {t('Le projet sera créé dans :')} {parent}\{nom.trim()}
            </span>
          )}
        </label>
        <div className="champ">
          <span>{t('Départ')}</span>
          <div className="choix-modele" role="radiogroup">
            {(
              [
                ['complet', 'Jeu complet', 'Sauvegarde du joueur, console admin (F2), classement, prêt pour plusieurs places.'],
                ['typescript', 'Base vide', 'Juste un script serveur et un script client.'],
              ] as const
            ).map(([id, titre, texte]) => (
              <button key={id} type="button" role="radio" aria-checked={modele === id} className={modele === id ? 'choisi' : ''} onClick={() => setModele(id)}>
                <span className="rond" />
                <span>
                  <strong>{t(titre)}</strong>
                  <span className="attenue petit">{t(texte)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <p className="aide">{t('Dans les deux cas : code en TypeScript (roblox-ts, envoyé tout seul dans Studio), notes, assets et règles pour Claude.')}</p>
        {erreur && <p className="erreur-texte">{erreur}</p>}
        <div className="modale-actions">
          <button type="button" className="bouton" onClick={onFermer}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={!nom.trim() || invalide || !parent || enCours}>
            {enCours ? t('Création…') : t('Créer le projet')}
          </button>
        </div>
      </form>
    </div>
  );
}
