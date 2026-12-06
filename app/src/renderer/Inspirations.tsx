// Onglet Inspirations : exemples d'interfaces et de modèles 3D rangés par genre de jeu (captures d'autres jeux ou
// créations de mes jeux). Les agents les regardent avant de créer une interface ou un modèle (outil chercher_exemples).
import { useEffect, useMemo, useRef, useState } from 'react';
import { GENRES_JEU } from '../shared/api';
import type { CreationMonJeu, GenreJeu, Inspiration, TypeInspiration } from '../shared/api';
import { api, messageErreur } from './api';
import Choix from './Choix';
import { IAmpoule, IImage, IPlus, IX } from './icones';
import { t } from './i18n';

const TYPES: [TypeInspiration, string][] = [
  ['interface', 'Interfaces'],
  ['modele3d', 'Modèles 3D'],
  ['autre', 'Autres'],
];
const libelleType = (x: TypeInspiration) => t(x === 'interface' ? 'Interface' : x === 'modele3d' ? 'Modèle 3D' : 'Autre');
const url = (rel: string) => 'bibli://inspi/' + rel.split(/[\\/]/).map(encodeURIComponent).join('/');
const MES_JEUX = 'mesjeux';
type Dossier = GenreJeu | 'tous' | typeof MES_JEUX;

/** Lit une image (fichier glissé ou collé) en data URL. */
function lireImage(f: File): Promise<string> {
  return new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => ko(new Error(t('Image illisible.')));
    r.readAsDataURL(f);
  });
}

const estImage = (f: File) => ['image/png', 'image/jpeg', 'image/webp'].includes(f.type);

interface Brouillon {
  donnees?: string;
  image?: string;
  nom: string;
  type: TypeInspiration;
  genre: GenreJeu;
  tags: string;
  note: string;
}

export function Inspirations() {
  const [items, setItems] = useState<Inspiration[]>([]);
  const [mesJeux, setMesJeux] = useState<CreationMonJeu[]>([]);
  const [dossier, setDossier] = useState<Dossier>('tous');
  const [type, setType] = useState<TypeInspiration | 'tous'>('tous');
  const [recherche, setRecherche] = useState('');
  const [choisi, setChoisi] = useState<string | null>(null);
  const [ajout, setAjout] = useState<Brouillon | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [survolDepot, setSurvolDepot] = useState(false);

  const charger = () => {
    void api
      .listeInspirations()
      .then(setItems)
      .catch((e) => setMessage(messageErreur(e)));
    void api
      .creationsMesJeux()
      .then(setMesJeux)
      .catch(() => setMesJeux([]));
  };
  useEffect(() => {
    charger();
    return api.surInspirationsChangees(charger);
  }, []);
  useEffect(() => {
    if (!message) return;
    const minuteur = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(minuteur);
  }, [message]);

  // Coller une image n'importe où sur l'onglet (hors champ de texte) : fenêtre d'ajout préremplie.
  const ajoutRef = useRef(ajout);
  ajoutRef.current = ajout;
  useEffect(() => {
    const coller = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find(estImage);
      if (!f) return;
      e.preventDefault();
      void lireImage(f).then((donnees) => ouvrirAjout({ donnees }));
    };
    window.addEventListener('paste', coller);
    return () => window.removeEventListener('paste', coller);
  }, []);

  function ouvrirAjout(o: Partial<Brouillon>) {
    const genre = dossier !== 'tous' && dossier !== MES_JEUX ? dossier : 'Autre';
    setAjout((a) => ({ nom: '', type: type === 'tous' ? 'interface' : type, genre, tags: '', note: '', ...a, ...o }));
  }

  async function deposer(liste: FileList) {
    const f = [...liste].find(estImage);
    if (!f) return setMessage(t('Dépose une image (png, jpg ou webp).'));
    ouvrirAjout({ donnees: await lireImage(f), nom: ajoutRef.current?.nom || f.name.replace(/\.[^.]+$/, '') });
  }

  const q = recherche.trim().toLowerCase();
  const correspond = (textes: string[]) => !q || textes.some((s) => s.toLowerCase().includes(q));
  const visibles = useMemo(
    () =>
      items.filter(
        (x) => (dossier === 'tous' || x.genre === dossier) && (type === 'tous' || x.type === type) && correspond([x.nom, x.note ?? '', ...x.tags]),
      ),
    [items, dossier, type, q],
  );
  const creationsVisibles = useMemo(
    () => mesJeux.filter((c) => (type === 'tous' || c.type === type) && correspond([c.nom, c.projetNom])),
    [mesJeux, type, q],
  );
  const compte = (g: GenreJeu) => items.filter((x) => x.genre === g && (type === 'tous' || x.type === type)).length;
  const a = items.find((x) => x.id === choisi);

  async function action(f: () => Promise<unknown>, ok?: string) {
    try {
      await f();
      if (ok) setMessage(ok);
      charger();
    } catch (e) {
      setMessage(messageErreur(e));
    }
  }

  return (
    <div
      className={`inspi${survolDepot ? ' depot' : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        setSurvolDepot(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setSurvolDepot(false)}
      onDrop={(e) => {
        e.preventDefault();
        setSurvolDepot(false);
        if (e.dataTransfer.files.length) void deposer(e.dataTransfer.files);
      }}
    >
      <div className="radar-tete">
        <div>
          <h1>{t('Inspirations')}</h1>
          <div className="radar-sous">
            {t('{n} exemples', { n: items.length })} · {t('{n} dans mes jeux', { n: mesJeux.length })}
          </div>
        </div>
        <div className="radar-actions">
          <button className="bouton principal" onClick={() => ouvrirAjout({})}>
            <IPlus width={14} height={14} />
            {t('Ajouter une capture')}
          </button>
        </div>
      </div>

      <div className="radar-barre">
        <div className="segments">
          <button className={type === 'tous' ? 'actif' : ''} onClick={() => setType('tous')}>
            {t('Tout')}
          </button>
          {TYPES.map(([id, nom]) => (
            <button key={id} className={type === id ? 'actif' : ''} onClick={() => setType(id)}>
              {t(nom)}
            </button>
          ))}
        </div>
        <input className="inspi-recherche" type="search" placeholder={t('Rechercher (nom, étiquette, note)…')} value={recherche} onChange={(e) => setRecherche(e.target.value)} />
      </div>

      <div className="inspi-corps">
        <nav className="inspi-genres">
          <button className={dossier === 'tous' ? 'actif' : ''} onClick={() => setDossier('tous')}>
            <span>{t('Tous les genres')}</span>
            <span className="attenue">{items.filter((x) => type === 'tous' || x.type === type).length}</span>
          </button>
          {GENRES_JEU.map((g) => (
            <button key={g} className={dossier === g ? 'actif' : ''} onClick={() => setDossier(g)}>
              <span>{t(g)}</span>
              <span className="attenue">{compte(g)}</span>
            </button>
          ))}
          <div className="inspi-trait" />
          <button
            className={dossier === MES_JEUX ? 'actif' : ''}
            title={t('Interfaces et modèles 3D faits dans tes jeux : réutilise leur base pour autre chose.')}
            onClick={() => setDossier(MES_JEUX)}
          >
            <span>{t('Mes jeux')}</span>
            <span className="attenue">{mesJeux.filter((c) => type === 'tous' || c.type === type).length}</span>
          </button>
        </nav>

        <div className="inspi-defile">
          {dossier === MES_JEUX ? (
            creationsVisibles.length ? (
              <div className="inspi-grille">
                {creationsVisibles.map((c) => (
                  <CarteMonJeu key={`${c.projet}|${c.asset}`} c={c} onAjouter={(genre) => action(() => api.ajouterCreationMonJeu(c.projet, c.asset, genre), t('Ajouté aux Inspirations'))} onVoir={() => c.inspiration && (setDossier('tous'), setChoisi(c.inspiration))} />
                ))}
              </div>
            ) : (
              <div className="vide">
                <p>{t('Aucune interface ni modèle 3D dans tes jeux pour l’instant.')}</p>
                <p className="aide">{t('Ce que tes agents font (onglet Assets de chaque projet) arrive ici tout seul.')}</p>
              </div>
            )
          ) : visibles.length ? (
            <div className="inspi-grille">
              {visibles.map((x) => (
                <button key={x.id} className={`inspi-carte${x.id === choisi ? ' choisie' : ''}`} title={x.nom} onClick={() => setChoisi(x.id === choisi ? null : x.id)}>
                  <span className="inspi-image">
                    <img src={url(x.image)} alt="" loading="lazy" />
                    {x.source.sorte === 'monjeu' && <span className="inspi-badge">{t('Mon jeu')}</span>}
                  </span>
                  <span className="inspi-nom">{x.nom}</span>
                  <span className="inspi-infos">
                    {libelleType(x.type)} · {t(x.genre)}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="vide">
              <IAmpoule width={34} height={34} className="attenue" />
              <p>{items.length ? t('Aucun exemple ici.') : t('Pas encore d’exemple.')}</p>
              <p className="aide">
                {t('Glisse ou colle une capture (Ctrl+V) d’une boutique, d’un menu ou d’un monstre que tu aimes. Quand tu demandes une interface ou un modèle, l’agent te propose d’abord ces exemples.')}
              </p>
              <button className="bouton principal" onClick={() => ouvrirAjout({})}>
                <IPlus width={14} height={14} />
                {t('Ajouter une capture')}
              </button>
            </div>
          )}
        </div>

        {a && dossier !== MES_JEUX && <Detail key={a.id} a={a} onFermer={() => setChoisi(null)} onAction={action} />}
      </div>

      {ajout && <FenetreAjout b={ajout} onChange={setAjout} onFermer={() => setAjout(null)} onFini={(x) => (setAjout(null), setDossier(x.genre), setChoisi(x.id), charger())} />}
      {survolDepot && <div className="inspi-voile-depot">{t('Dépose la capture ici')}</div>}
      {message && (
        <div className="inspi-message" onClick={() => setMessage(null)}>
          {message}
        </div>
      )}
    </div>
  );
}

function CarteMonJeu({ c, onAjouter, onVoir }: { c: CreationMonJeu; onAjouter: (g: GenreJeu) => void; onVoir: () => void }) {
  const [genre, setGenre] = useState<GenreJeu>(c.genre ?? 'Autre');
  return (
    <div className="inspi-carte mon-jeu">
      <span className="inspi-image">{c.vignette ? <img src={c.vignette} alt="" loading="lazy" /> : <IImage width={28} height={28} className="attenue" />}</span>
      <span className="inspi-nom" title={c.nom}>
        {c.nom}
      </span>
      <span className="inspi-infos">
        {libelleType(c.type)} · {c.projetNom}
      </span>
      {c.inspiration ? (
        <button className="bouton inspi-petit" onClick={onVoir}>
          {t('Déjà dans les Inspirations')}
        </button>
      ) : (
        <div className="inspi-ligne">
          <Choix value={genre} onChange={(e) => setGenre(e.target.value as GenreJeu)} title={t('Genre')}>
            {GENRES_JEU.map((g) => (
              <option key={g} value={g}>
                {t(g)}
              </option>
            ))}
          </Choix>
          <button className="bouton inspi-petit" disabled={!c.vignette} title={c.vignette ? undefined : t('Pas encore d’image : ouvre-le une fois dans l’onglet Assets du projet.')} onClick={() => onAjouter(genre)}>
            {t('Ajouter')}
          </button>
        </div>
      )}
    </div>
  );
}

function Detail({ a, onFermer, onAction }: { a: Inspiration; onFermer: () => void; onAction: (f: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const [nom, setNom] = useState(a.nom);
  const [tags, setTags] = useState(a.tags.join(', '));
  const [note, setNote] = useState(a.note ?? '');
  const modifier = (patch: Parameters<typeof api.modifierInspiration>[1]) => onAction(() => api.modifierInspiration(a.id, patch));
  const listeTags = (s: string) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  return (
    <aside className="inspi-detail">
      <div className="inspi-detail-tete">
        <strong>{a.nom}</strong>
        <button className="bouton-icone" title={t('Fermer')} onClick={onFermer}>
          <IX width={15} height={15} />
        </button>
      </div>
      <img className="inspi-detail-image" src={url(a.image)} alt="" />
      <span className="aide">
        {a.source.sorte === 'monjeu'
          ? t('De mon jeu « {nom} » : les vrais fichiers sont gardés, l’agent peut en reprendre la base.', { nom: a.source.projet })
          : t('Capture : l’agent s’en inspire et la refait (rien n’est copié tel quel).')}
      </span>
      <label className="champ">
        <span>{t('Nom')}</span>
        <input value={nom} onChange={(e) => setNom(e.target.value)} onBlur={() => nom.trim() && nom !== a.nom && void modifier({ nom })} />
      </label>
      <div className="inspi-ligne">
        <label className="champ">
          <span>{t('Type')}</span>
          <Choix value={a.type} onChange={(e) => void modifier({ type: e.target.value as TypeInspiration })}>
            {TYPES.map(([id]) => (
              <option key={id} value={id}>
                {libelleType(id)}
              </option>
            ))}
          </Choix>
        </label>
        <label className="champ">
          <span>{t('Genre')}</span>
          <Choix value={a.genre} onChange={(e) => void modifier({ genre: e.target.value as GenreJeu })}>
            {GENRES_JEU.map((g) => (
              <option key={g} value={g}>
                {t(g)}
              </option>
            ))}
          </Choix>
        </label>
      </div>
      <label className="champ">
        <span>{t('Étiquettes')}</span>
        <input value={tags} placeholder={t('boutique, pets, néon')} onChange={(e) => setTags(e.target.value)} onBlur={() => tags !== a.tags.join(', ') && void modifier({ tags: listeTags(tags) })} />
      </label>
      <label className="champ">
        <span>{t('Note pour l’agent')}</span>
        <textarea rows={3} value={note} placeholder={t('Ce qui te plaît : les couleurs, la forme des cartes…')} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (a.note ?? '') && void modifier({ note })} />
      </label>
      <div className="actions">
        <button className="bouton" onClick={() => void api.afficherInspiration(a.id)}>
          {t('Afficher le fichier')}
        </button>
        <button className="bouton danger" onClick={() => void onAction(async () => (await api.supprimerInspiration(a.id)) && onFermer())}>
          {t('Supprimer')}
        </button>
      </div>
    </aside>
  );
}

function FenetreAjout({ b, onChange, onFermer, onFini }: { b: Brouillon; onChange: (b: Brouillon) => void; onFermer: () => void; onFini: (x: Inspiration) => void }) {
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const apercu = b.donnees;
  const maj = (o: Partial<Brouillon>) => onChange({ ...b, ...o });

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [onFermer]);

  async function valider() {
    if (!b.nom.trim()) return setErreur(t('Donne-lui un nom.'));
    setEnCours(true);
    try {
      const x = await api.ajouterInspiration({
        nom: b.nom,
        type: b.type,
        genre: b.genre,
        image: b.image,
        donnees: b.donnees,
        tags: b.tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        note: b.note,
      });
      if (x) onFini(x);
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="voile" onClick={onFermer}>
      <div className="modale inspi-ajout" onClick={(e) => e.stopPropagation()}>
        <h2>{t('Ajouter une capture')}</h2>
        <div className="inspi-ajout-image">
          {apercu ? (
            <img src={apercu} alt="" />
          ) : (
            <span className="aide">{t('Colle une image (Ctrl+V), glisse-la sur l’onglet, ou choisis un fichier à la fin.')}</span>
          )}
        </div>
        <label className="champ">
          <span>{t('Nom')}</span>
          <input autoFocus value={b.nom} placeholder={t('Boutique de pets néon')} onChange={(e) => maj({ nom: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void valider()} />
        </label>
        <div className="inspi-ligne">
          <div className="champ">
            <span>{t('Type')}</span>
            <div className="segments">
              {TYPES.map(([id]) => (
                <button key={id} className={b.type === id ? 'actif' : ''} onClick={() => maj({ type: id })}>
                  {libelleType(id)}
                </button>
              ))}
            </div>
          </div>
          <label className="champ">
            <span>{t('Genre')}</span>
            <Choix value={b.genre} onChange={(e) => maj({ genre: e.target.value as GenreJeu })}>
              {GENRES_JEU.map((g) => (
                <option key={g} value={g}>
                  {t(g)}
                </option>
              ))}
            </Choix>
          </label>
        </div>
        <label className="champ">
          <span>{t('Étiquettes')}</span>
          <input value={b.tags} placeholder={t('boutique, pets, néon')} onChange={(e) => maj({ tags: e.target.value })} />
        </label>
        <label className="champ">
          <span>{t('Note pour l’agent')}</span>
          <textarea rows={2} value={b.note} placeholder={t('Ce qui te plaît : les couleurs, la forme des cartes…')} onChange={(e) => maj({ note: e.target.value })} />
        </label>
        {erreur && <span className="erreur-texte">{erreur}</span>}
        <div className="actions">
          <button className="bouton" onClick={onFermer}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={enCours} onClick={() => void valider()}>
            {apercu ? t('Ajouter') : t('Choisir l’image et ajouter')}
          </button>
        </div>
      </div>
    </div>
  );
}
