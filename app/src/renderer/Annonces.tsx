import { useEffect, useMemo, useState } from 'react';
import type { Projet } from '../shared/api';
import type { DatePrevue, EtatAnnonces, NoteVersion } from '../shared/annonces';
import {
  MAX_DESCRIPTION,
  MAX_LIGNE,
  MAX_LIGNES,
  MAX_TITRE,
  PREPARER_JOURS,
  ajouterJours,
  blocDescription,
  composerDescription,
  dateDe,
  ecartJours,
  jourDe,
  saisonsEntre,
} from '../shared/annonces';
import { api, messageErreur } from './api';
import { BoutonConfier } from './BoutonConfier';
import { demanderAgent } from './demandesAgent';
import { ICalendrier, ICloche, ICorbeille, IChevron, IEtincelle, IExterne, IGlobe, IManette, IMegaphone, IPlume, IPlus, IRetour, IX } from './icones';
import { langueActuelle, t } from './i18n';

type Aller = { section: 'agents' } | { compagnon: 'roblox' | 'versions' };

const locale = () => (langueActuelle() === 'en' ? 'en-US' : 'fr-FR');
const dateLongue = (jour: string) => dateDe(jour).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
const dateCourte = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

function dans(jour: string, aujourdhui: string): string {
  const n = ecartJours(aujourdhui, jour);
  if (n === 0) return t('aujourd’hui');
  if (n === 1) return t('demain');
  return n > 0 ? t('dans {n} j', { n }) : t('il y a {n} j', { n: -n });
}

const DEMANDE_BROUILLON =
  'Écris le « Quoi de neuf » de la prochaine mise à jour de mon jeu, pour les joueurs.\n\nCe que je t’ai demandé depuis la dernière publication{depuis} :\n{liste}\n\nLis le code si besoin pour savoir ce que le joueur voit vraiment. Règles : un titre court (moins de 40 caractères, ex. « Winter Update »), puis 2 à 5 lignes courtes (moins de 80 caractères), concrètes et qui donnent envie, sans mots techniques, dans la langue des textes du jeu (anglais si le jeu est en anglais). Écris-le seulement dans `.logiciel/nouveautes-brouillon.json` : { "titre": "…", "lignes": ["…"] }. Ne touche à aucun autre fichier : Lupo le reprendra dans l’onglet Annonces.';

const titreParDefaut = () => `Update · ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

interface Edition {
  id?: string;
  titre: string;
  texte: string;
}

const lignesDe = (texte: string) =>
  texte
    .split('\n')
    .map((l) => l.replace(/^\s*[•\-*]\s*/, '').trim())
    .filter(Boolean);

const editionDe = (n: NoteVersion): Edition => ({ id: n.id, titre: n.titre, texte: n.lignes.join('\n') });

/** Note à rouvrir : la plus récente, si elle a été écrite après la dernière publication. */
function editionDepart(e: EtatAnnonces): Edition {
  const n = e.notes[0];
  if (n && (!e.dernierePublication || n.date > e.dernierePublication)) return editionDe(n);
  return { titre: titreParDefaut(), texte: '' };
}

// ---------------------------------------------------------------- Description

function FenetreDescription({ projet, etat, note, onFini, onFermer }: { projet: string; etat: EtatAnnonces; note: NoteVersion; onFini: (e: EtatAnnonces) => void; onFermer: () => void }) {
  const bloc = blocDescription(note.titre, note.lignes);
  const [texte, setTexte] = useState<string | null>(null);
  const [placeId, setPlaceId] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let vivant = true;
    void api
      .descriptionJeu(projet)
      .then((d) => {
        if (!vivant) return;
        setPlaceId(d.placeId);
        setTexte(composerDescription(d.description, etat.blocDescription, bloc));
      })
      .catch((e) => vivant && setErreur(messageErreur(e)));
    return () => {
      vivant = false;
    };
  }, [projet, bloc, etat.blocDescription]);

  const envoyer = async () => {
    if (texte == null) return;
    setEnvoi(true);
    setErreur(null);
    try {
      onFini(await api.envoyerDescriptionJeu(projet, { description: texte, placeId, bloc, note: note.id }));
    } catch (e) {
      setErreur(messageErreur(e));
      setEnvoi(false);
    }
  };

  const trop = texte != null && texte.length > MAX_DESCRIPTION;
  const permission = erreur?.includes('universe.place');
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !envoi && onFermer()}>
      <div className="modale an-description" role="dialog" aria-labelledby="titre-an-description">
        <h2 id="titre-an-description">{t('Description du jeu')}</h2>
        <p className="aide">{t('Le « Quoi de neuf » va en haut de la description. Le précédent ajouté par Lupo est remplacé. Tu peux tout retoucher avant d’envoyer.')}</p>
        {texte == null && !erreur && <p className="st-vide">{t('Lecture de la description chez Roblox…')}</p>}
        {texte != null && (
          <>
            <textarea className="an-description-texte" value={texte} onChange={(e) => setTexte(e.target.value)} spellCheck={false} />
            <span className={`an-compteur ${trop ? 'erreur' : ''}`}>
              {texte.length} / {MAX_DESCRIPTION}
            </span>
          </>
        )}
        {erreur && <p className="st-vide erreur">{erreur}</p>}
        {permission && (
          <a className="bouton" href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noreferrer">
            <IExterne width={14} height={14} /> {t('Ouvrir mes clés API')}
          </a>
        )}
        <div className="modale-actions">
          <span className="an-note-roblox">{t('Roblox peut mettre quelques minutes à l’afficher.')}</span>
          <button className="bouton" onClick={onFermer} disabled={envoi}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" onClick={() => void envoyer()} disabled={texte == null || trop || envoi || !placeId}>
            {envoi ? t('Envoi…') : t('Envoyer à Roblox')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Quoi de neuf

function QuoiDeNeuf({ projet, etat, setEtat, onAller }: { projet: Projet; etat: EtatAnnonces; setEtat: (e: EtatAnnonces) => void; onAller: (a: Aller) => void }) {
  const [ed, setEd] = useState<Edition>(() => editionDepart(etat));
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [description, setDescription] = useState<NoteVersion | null>(null);
  const [attenteAgent, setAttenteAgent] = useState(false);
  const chemin = projet.chemin;

  const lignes = lignesDe(ed.texte);
  const enregistree = ed.id ? etat.notes.find((n) => n.id === ed.id) : undefined;
  const modifiee = !enregistree || enregistree.titre !== ed.titre.trim() || enregistree.lignes.join('\n') !== lignes.join('\n');
  const tropDeLignes = lignes.length > MAX_LIGNES;
  const ligneTropLongue = lignes.some((l) => l.length > MAX_LIGNE);
  const valide = lignes.length > 0 && !tropDeLignes && !ligneTropLongue && ed.titre.trim().length > 0;
  const enJeu = etat.enJeu;
  const dansLeJeu = !!enregistree?.enJeu && enregistree.enJeu === enJeu.version && enJeu.lignes.length > 0 && !modifiee;

  // Brouillon demandé à un agent : relire l'état jusqu'à ce qu'il arrive (10 min au plus).
  useEffect(() => {
    if (!attenteAgent) return;
    if (etat.brouillonAgent) return setAttenteAgent(false);
    const debut = Date.now();
    const m = setInterval(() => {
      if (Date.now() - debut > 10 * 60_000) return setAttenteAgent(false);
      void api.etatAnnonces(chemin).then(setEtat);
    }, 4000);
    return () => clearInterval(m);
  }, [attenteAgent, etat.brouillonAgent, chemin, setEtat]);

  const agir = async (f: () => Promise<EtatAnnonces | undefined>) => {
    setOccupe(true);
    setErreur(null);
    try {
      const e = await f();
      if (e) setEtat(e);
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setOccupe(false);
    }
  };

  /** Enregistre si besoin ; renvoie l'id de la note. */
  const enregistrer = async (): Promise<string> => {
    if (!modifiee && ed.id) return ed.id;
    const r = await api.enregistrerNoteAnnonce(chemin, { id: ed.id, titre: ed.titre, lignes });
    setEtat(r.etat);
    setEd((x) => ({ ...x, id: r.id, titre: x.titre.trim(), texte: lignesDe(x.texte).join('\n') }));
    return r.id;
  };

  const mettreEnJeu = () => void agir(async () => api.mettreAnnonceEnJeu(chemin, await enregistrer()));
  const ouvrirDescription = () =>
    void agir(async () => {
      const id = await enregistrer();
      setDescription({ id, date: new Date().toISOString(), titre: ed.titre.trim(), lignes });
      return undefined;
    });

  const demanderBrouillon = (dest: Parameters<typeof demanderAgent>[2]) => {
    const liste = etat.changements.length ? etat.changements.map((c) => `- ${c.titre}`).join('\n') : t('(pas de demande gardée : regarde le code et les derniers fichiers modifiés)');
    const depuis = etat.dernierePublication ? ` (${dateCourte(etat.dernierePublication)})` : '';
    demanderAgent(chemin, t(DEMANDE_BROUILLON, { depuis, liste }), dest);
    setAttenteAgent(true);
  };

  const utiliserBrouillon = () => {
    const b = etat.brouillonAgent;
    if (!b) return;
    setEd({ id: ed.id && !enregistree?.enJeu && !enregistree?.description ? ed.id : undefined, titre: b.titre || ed.titre, texte: b.lignes.join('\n') });
    void agir(() => api.oublierBrouillonAnnonce(chemin));
  };

  const autres = etat.notes.filter((n) => n.id !== ed.id);

  return (
    <section className="st-bloc an-bloc">
      <h3>
        <IMegaphone width={13} height={13} /> {t('Quoi de neuf')}
        <span className="er-sous">
          {etat.dernierePublication ? t('dernière publication {d}', { d: dateCourte(etat.dernierePublication) }) : t('pas encore marqué « publié » dans Versions')}
        </span>
        {ed.id && (
          <button className="bouton-icone an-nouveau" onClick={() => setEd({ titre: titreParDefaut(), texte: '' })} title={t('Nouveau « Quoi de neuf »')}>
            <IPlus width={14} height={14} />
          </button>
        )}
      </h3>

      {etat.brouillonAgent && (
        <div className="an-brouillon">
          <IEtincelle width={14} height={14} />
          <span title={[etat.brouillonAgent.titre, ...etat.brouillonAgent.lignes.map((l) => `• ${l}`)].join('\n')}>
            {t('L’agent a proposé un « Quoi de neuf » : {titre}', { titre: etat.brouillonAgent.titre || etat.brouillonAgent.lignes[0] })}
          </span>
          <button className="bouton principal" onClick={utiliserBrouillon} disabled={occupe}>
            {t('Utiliser')}
          </button>
          <button className="bouton-icone" onClick={() => void agir(() => api.oublierBrouillonAnnonce(chemin))} title={t('Ignorer')} disabled={occupe}>
            <IX width={13} height={13} />
          </button>
        </div>
      )}

      <div className="an-editeur">
        <label className="champ">
          <span>{t('Titre')}</span>
          <input value={ed.titre} maxLength={MAX_TITRE} onChange={(e) => setEd({ ...ed, titre: e.target.value })} placeholder="Winter Update" />
        </label>
        <label className="champ">
          <span>
            {t('Ce qui change pour les joueurs')} <em className="an-aide-champ">{t('une ligne par nouveauté, dans la langue du jeu')}</em>
          </span>
          <textarea
            className="an-lignes"
            value={ed.texte}
            onChange={(e) => setEd({ ...ed, texte: e.target.value })}
            placeholder={'New ice world with 3 bosses\nPets now follow you faster\nFixed the jump bug on mobile'}
            rows={5}
          />
        </label>
        <div className="an-infos-saisie">
          <span className={tropDeLignes ? 'erreur' : ''}>{t('{n} / {max} lignes', { n: lignes.length, max: MAX_LIGNES })}</span>
          {ligneTropLongue && <span className="erreur">{t('Une ligne dépasse {n} caractères.', { n: MAX_LIGNE })}</span>}
          {etat.changements.length > 0 && (
            <details className="an-changements">
              <summary>{t('Ce que tu as demandé aux agents depuis ({n})', { n: etat.changements.length })}</summary>
              <ul>
                {etat.changements.map((c) => (
                  <li key={c.date}>{c.titre}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      <div className="an-actions">
        <BoutonConfier projet={chemin} className="bouton" onConfier={demanderBrouillon} title={t('Un agent lit tes changements et écrit un brouillon')} disabled={attenteAgent}>
          <IEtincelle width={14} height={14} /> {attenteAgent ? t('L’agent écrit…') : t('Écrire avec l’agent')}
        </BoutonConfier>
        <span className="pousse" />
        {modifiee && (
          <button
            className="bouton"
            onClick={() =>
              void agir(async () => {
                await enregistrer();
                return undefined;
              })
            }
            disabled={!valide || occupe}
          >
            {t('Enregistrer')}
          </button>
        )}
        {enJeu.possible && (
          <button
            className={`bouton ${dansLeJeu ? 'an-fait' : ''}`}
            onClick={mettreEnJeu}
            disabled={!valide || occupe || dansLeJeu}
            title={t('Fenêtre « Nouveautés » montrée une fois à chaque joueur, à sa première arrivée après la mise à jour')}
          >
            <IManette width={14} height={14} /> {dansLeJeu ? t('Dans le jeu') : t('Mettre dans le jeu')}
          </button>
        )}
        {etat.jeu ? (
          <button className="bouton principal" onClick={ouvrirDescription} disabled={!valide || occupe || !etat.cle} title={etat.cle ? undefined : t('Il faut ta clé Roblox (Réglages → Services)')}>
            <IGlobe width={14} height={14} /> {enregistree?.description && !modifiee ? t('Remettre dans la description') : t('Mettre dans la description')}
          </button>
        ) : (
          <button className="bouton" onClick={() => onAller({ compagnon: 'roblox' })} title={t('Relie ce projet à son jeu Roblox pour changer sa description')}>
            <IGlobe width={14} height={14} /> {t('Relier le jeu')}
          </button>
        )}
      </div>
      {erreur && <p className="st-vide erreur">{erreur}</p>}

      <ul className="an-etats">
        {enJeu.possible && enJeu.version > 0 && enJeu.lignes.length > 0 && (
          <li>
            <IManette width={13} height={13} />
            <span>{t('Fenêtre en jeu : « {titre} ». Les joueurs la verront après ta prochaine publication dans Studio.', { titre: enJeu.titre ?? '' })}</span>
            <button className="bouton-lien" onClick={() => void agir(() => api.retirerAnnonceDuJeu(chemin))} disabled={occupe}>
              {t('Retirer')}
            </button>
          </li>
        )}
        {!enJeu.possible && (
          <li className="attenue">
            <IManette width={13} height={13} />
            <span>{t('La fenêtre « Nouveautés » dans le jeu est réservée aux jeux en TypeScript.')}</span>
          </li>
        )}
        {enregistree?.description && (
          <li>
            <IGlobe width={13} height={13} />
            <span>{t('Mis dans la description le {d}.', { d: dateCourte(enregistree.description) })}</span>
          </li>
        )}
      </ul>

      {autres.length > 0 && (
        <details className="an-historique">
          <summary>{t('Anciens « Quoi de neuf » ({n})', { n: autres.length })}</summary>
          <ul>
            {autres.map((n) => (
              <li key={n.id}>
                <button className="an-hist-ligne" onClick={() => setEd(editionDe(n))} title={n.lignes.map((l) => `• ${l}`).join('\n')}>
                  <span className="an-hist-date">{dateCourte(n.date)}</span>
                  <span className="an-hist-titre">{n.titre}</span>
                  {n.enJeu && n.enJeu === enJeu.version && enJeu.lignes.length > 0 && <span className="an-pastille">{t('en jeu')}</span>}
                  {n.description && <span className="an-pastille">{t('description')}</span>}
                </button>
                <button className="bouton-icone" onClick={() => void agir(() => api.supprimerNoteAnnonce(chemin, n.id))} title={t('Supprimer')} disabled={occupe}>
                  <ICorbeille width={13} height={13} />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {description && (
        <FenetreDescription
          projet={chemin}
          etat={etat}
          note={description}
          onFermer={() => setDescription(null)}
          onFini={(e) => {
            setEtat(e);
            setDescription(null);
          }}
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Calendrier

type Element = { sorte: 'publication' | 'prevue' | 'saison'; titre: string; id?: string; environ?: boolean };

const NOMS_JOURS = (): string[] => {
  const lundi = new Date(2024, 0, 1); // un lundi
  return Array.from({ length: 7 }, (_, i) => new Date(lundi.getFullYear(), 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', ''));
};

function Calendrier({ projet, etat, setEtat }: { projet: string; etat: EtatAnnonces; setEtat: (e: EtatAnnonces) => void }) {
  const aujourdhui = jourDe(new Date());
  const [mois, setMois] = useState(() => aujourdhui.slice(0, 7)); // AAAA-MM
  const [choisi, setChoisi] = useState<string>(aujourdhui);
  const [titre, setTitre] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);

  const debutMois = `${mois}-01`;
  const premier = dateDe(debutMois);
  const decalage = (premier.getDay() + 6) % 7; // lundi d'abord
  const debutGrille = ajouterJours(debutMois, -decalage);
  const nbJours = new Date(premier.getFullYear(), premier.getMonth() + 1, 0).getDate();
  const cases = Math.ceil((decalage + nbJours) / 7) * 7;
  const finGrille = ajouterJours(debutGrille, cases - 1);
  const finAVenir = ajouterJours(aujourdhui, 60);

  const parJour = useMemo(() => {
    const m = new Map<string, Element[]>();
    const ajouter = (j: string, e: Element) => m.set(j, [...(m.get(j) ?? []), e]);
    for (const p of etat.prevues) ajouter(p.jour, { sorte: 'prevue', titre: p.titre, id: p.id });
    for (const p of etat.publications) ajouter(p.jour, { sorte: 'publication', titre: p.titre });
    const debut = debutGrille < aujourdhui ? debutGrille : aujourdhui;
    const fin = finGrille > finAVenir ? finGrille : finAVenir;
    for (const s of saisonsEntre(debut, fin)) ajouter(s.jour, { sorte: 'saison', titre: t(s.nom), environ: s.environ });
    return m;
  }, [etat.prevues, etat.publications, debutGrille, finGrille, aujourdhui, finAVenir]);

  const changerPrevues = async (prevues: DatePrevue[]) => {
    setErreur(null);
    try {
      setEtat(await api.ecrirePrevuesAnnonces(projet, prevues));
    } catch (e) {
      setErreur(messageErreur(e));
    }
  };
  const ajouter = (jour: string, texte: string) => {
    const tt = texte.trim();
    if (!tt) return;
    void changerPrevues([...etat.prevues, { id: '', jour, titre: tt, rappel: true }]);
    setTitre('');
  };
  const retirer = (id: string) => void changerPrevues(etat.prevues.filter((p) => p.id !== id));
  const basculerRappel = (id: string) => void changerPrevues(etat.prevues.map((p) => (p.id === id ? { ...p, rappel: !p.rappel } : p)));

  const changerMois = (n: number) => {
    const d = new Date(premier.getFullYear(), premier.getMonth() + n, 1);
    setMois(jourDe(d).slice(0, 7));
  };

  const aVenir = [
    ...etat.prevues.filter((p) => p.jour >= aujourdhui && p.jour <= finAVenir).map((p) => ({ jour: p.jour, sorte: 'prevue' as const, titre: p.titre, id: p.id })),
    ...saisonsEntre(aujourdhui, finAVenir).map((s) => ({ jour: s.jour, sorte: 'saison' as const, titre: t(s.nom), id: s.id })),
  ].sort((a, b) => a.jour.localeCompare(b.jour));

  const duJour = parJour.get(choisi) ?? [];
  const prevuesDuJour = etat.prevues.filter((p) => p.jour === choisi);
  const nomMois = premier.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });

  return (
    <section className="st-bloc an-bloc">
      <h3>
        <ICalendrier width={13} height={13} /> {t('Calendrier')}
        <span className="er-sous">{t('versions publiées, dates prévues, grandes dates Roblox')}</span>
      </h3>
      <div className="an-cal">
        <div className="an-cal-gauche">
          <div className="an-cal-tete">
            <button className="bouton-icone" onClick={() => changerMois(-1)} title={t('Mois précédent')}>
              <IRetour width={14} height={14} />
            </button>
            <b>{nomMois}</b>
            <button className="bouton-icone" onClick={() => changerMois(1)} title={t('Mois suivant')}>
              <IChevron width={14} height={14} />
            </button>
            {mois !== aujourdhui.slice(0, 7) && (
              <button className="bouton-lien" onClick={() => (setMois(aujourdhui.slice(0, 7)), setChoisi(aujourdhui))}>
                {t('Aujourd’hui')}
              </button>
            )}
          </div>
          <div className="an-grille">
            {NOMS_JOURS().map((n) => (
              <span key={n} className="an-nom-jour">
                {n}
              </span>
            ))}
            {Array.from({ length: cases }, (_, i) => {
              const j = ajouterJours(debutGrille, i);
              const els = parJour.get(j) ?? [];
              const classes = ['an-case', j.slice(0, 7) !== mois ? 'dehors' : '', j === aujourdhui ? 'aujourdhui' : '', j === choisi ? 'choisi' : ''].filter(Boolean).join(' ');
              return (
                <button key={j} className={classes} onClick={() => setChoisi(j)} title={els.map((e) => e.titre).join('\n') || undefined}>
                  <span className="an-num">{Number(j.slice(8))}</span>
                  {els.slice(0, 2).map((e, k) => (
                    <span key={k} className={`an-el ${e.sorte}`}>
                      {e.sorte === 'publication' && <IPlume width={10} height={10} />}
                      {e.titre}
                    </span>
                  ))}
                  {els.length > 2 && <span className="an-plus">+{els.length - 2}</span>}
                </button>
              );
            })}
          </div>
          <div className="an-legende">
            <span className="an-el prevue">{t('Prévu')}</span>
            <span className="an-el publication">
              <IPlume width={10} height={10} />
              {t('Publiée')}
            </span>
            <span className="an-el saison">{t('Grande date Roblox')}</span>
          </div>
        </div>

        <div className="an-cal-droite">
          <div className="an-jour">
            <b className="an-jour-titre">{dateLongue(choisi)}</b>
            {duJour.filter((e) => e.sorte !== 'prevue').map((e, k) => (
              <span key={k} className={`an-el ${e.sorte}`}>
                {e.sorte === 'publication' && <IPlume width={10} height={10} />}
                {e.titre}
                {e.environ ? ` (${t('environ')})` : ''}
              </span>
            ))}
            {prevuesDuJour.map((p) => (
              <div key={p.id} className="an-prevue">
                <span className="an-el prevue">{p.titre}</span>
                <button className={`bouton-icone ${p.rappel ? 'allume' : ''}`} onClick={() => basculerRappel(p.id)} title={p.rappel ? t('Rappel la veille et le jour même (cliquer pour l’enlever)') : t('Pas de rappel (cliquer pour en mettre un)')}>
                  <ICloche width={13} height={13} />
                </button>
                <button className="bouton-icone" onClick={() => retirer(p.id)} title={t('Supprimer')}>
                  <ICorbeille width={13} height={13} />
                </button>
              </div>
            ))}
            <form
              className="an-ajout"
              onSubmit={(e) => {
                e.preventDefault();
                ajouter(choisi, titre);
              }}
            >
              <input value={titre} onChange={(e) => setTitre(e.target.value)} placeholder={t('Prévoir : mise à jour, événement…')} maxLength={80} />
              <button className="bouton" type="submit" disabled={!titre.trim()}>
                <IPlus width={13} height={13} />
              </button>
            </form>
            {erreur && <p className="st-vide erreur">{erreur}</p>}
          </div>

          <div className="an-avenir">
            <span className="an-avenir-titre">{t('À venir (60 jours)')}</span>
            {aVenir.length === 0 && <p className="st-vide">{t('Rien de prévu.')}</p>}
            <ul>
              {aVenir.map((x) => {
                const n = ecartJours(aujourdhui, x.jour);
                const dejaPrevu = x.sorte === 'saison' && etat.prevues.some((p) => p.titre.includes(x.titre));
                return (
                  <li key={`${x.sorte}-${x.id}-${x.jour}`} className={x.sorte}>
                    <button className="an-avenir-ligne" onClick={() => (setMois(x.jour.slice(0, 7)), setChoisi(x.jour))}>
                      <span className="an-avenir-quand">{dans(x.jour, aujourdhui)}</span>
                      <span className="an-avenir-nom">{x.titre}</span>
                    </button>
                    {x.sorte === 'saison' && !dejaPrevu && (
                      <button
                        className="bouton-lien"
                        onClick={() => ajouter(n > 3 ? ajouterJours(x.jour, -3) : aujourdhui, t('Mise à jour : {nom}', { nom: x.titre }))}
                        title={n <= PREPARER_JOURS ? t('Il reste peu de temps : une petite mise à jour suffit (décor, objet limité).') : t('Prépare-la environ 2 semaines avant, publie-la 3 jours avant.')}
                      >
                        {t('Prévoir')}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Onglet

/** Onglet « Annonces » du panneau Statistiques. */
export function Annonces({ projet, onAller }: { projet: Projet; onAller: (a: Aller) => void }) {
  const [etat, setEtat] = useState<EtatAnnonces | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    const lire = () =>
      void api
        .etatAnnonces(projet.chemin)
        .then((e) => vivant && setEtat(e))
        .catch((e) => vivant && setErreur(messageErreur(e)));
    lire();
    window.addEventListener('focus', lire);
    const fin = api.surVersions((p) => p === projet.chemin && lire());
    return () => {
      vivant = false;
      window.removeEventListener('focus', lire);
      fin();
    };
  }, [projet.chemin]);

  if (!etat) return erreur ? <p className="st-vide erreur">{erreur}</p> : <p className="st-vide">{t('Chargement…')}</p>;
  return (
    <>
      <QuoiDeNeuf key={projet.chemin} projet={projet} etat={etat} setEtat={setEtat} onAller={onAller} />
      <Calendrier projet={projet.chemin} etat={etat} setEtat={setEtat} />
    </>
  );
}
