// Onglet Images : éditeur d'images du projet (calques, texte, formes, retrait du fond, formats Roblox).
// Accueil (nouvelle image, mes images, ouvrir) puis page d'édition. Les documents sont gardés avec leurs calques
// dans <projet>/.logiciel/images ; « Enregistrer » range le PNG dans la Bibliothèque (+ Roblox).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Asset, GenerationEditeur, ImageOuverte, InfoDocImage, Projet, RefImage } from '../shared/api';
import { api, messageErreur } from './api';
import { useAssetsProjet } from './Assets';
import { type Editeur as TypeEditeur, Editeur, type GuideFormat, type Outil } from './editeurImage';
import { docVersEcran, nomEcran } from './exportRoblox';
import { t } from './i18n';
import { IBibli, IChevron, ICopier, ICorbeille, IDossier, IImage, IPlus, IRetour, ITelecharger } from './icones';
import {
  IAnnuler,
  IBaguette,
  IEllipse,
  IEtoileForme,
  IGomme,
  ILisible,
  IMain,
  IPinceau,
  IPipette,
  IPolygone,
  IRecadrer,
  IRectangle,
  IRepeter,
  IRetablir,
  ISelection,
  ISlice,
  ITexte,
} from './iconesImage';
import { type DocImage, ObjetImage, canvasEnPng, docDepuisImage, reduire } from './moteurImage';
import { decalerMoitie, formatDoc, retournerDoc, tournerDoc } from './opsImage';
import { Calques, ChoixCouleur, Curseur, Lisibilite, NeufSlice, Palette, Proprietes, Repetition, exporterTailles, usePalette } from './PanneauxImage';

interface Format {
  id: string;
  nom: string;
  l: number;
  h: number;
  guide: GuideFormat;
  aide: string;
}
export const FORMATS: Format[] = [
  { id: 'gamepass', nom: 'Icône de Game Pass', l: 512, h: 512, guide: 'cercle', aide: 'Roblox l’affiche dans un cercle' },
  { id: 'badge', nom: 'Badge', l: 512, h: 512, guide: 'cercle', aide: 'Affiché dans un cercle' },
  { id: 'icone', nom: 'Icône du jeu', l: 512, h: 512, guide: 'arrondi', aide: 'Coins arrondis sur Roblox' },
  { id: 'miniature', nom: 'Miniature du jeu', l: 1920, h: 1080, guide: 'marges', aide: 'Page du jeu, 16:9' },
  { id: 'decal', nom: 'Decal / texture', l: 1024, h: 1024, guide: null, aide: 'À coller sur une pièce' },
  { id: 'interface', nom: 'Image d’interface', l: 256, h: 256, guide: null, aide: 'Boutons, cadres, fond transparent' },
];
const formatDe = (id: string | undefined) => FORMATS.find((f) => f.id === id);

const enDataUrl = (o: ImageOuverte) =>
  new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => ko(new Error('Image illisible.'));
    r.readAsDataURL(new Blob([o.octets as BlobPart]));
  });
const fichierEnDataUrl = (f: File) =>
  new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => ko(new Error('Image illisible.'));
    r.readAsDataURL(f);
  });

interface Ouvert {
  id: string | null;
  nom: string;
  doc: DocImage;
  info?: InfoDocImage;
}

export function Images({ projet, onMessage }: { projet: Projet; onMessage: (m: string) => void }) {
  const [docs, setDocs] = useState<InfoDocImage[] | null>(null);
  const [ouvert, setOuvert] = useState<Ouvert | null>(null);
  const chemin = projet.chemin;
  const recharger = useCallback(() => {
    void api
      .listeDocsImage(chemin)
      .then(setDocs)
      .catch(() => setDocs([]));
  }, [chemin]);
  useEffect(() => {
    recharger();
    return api.surDocsImage((p) => p.toLowerCase() === chemin.toLowerCase() && recharger());
  }, [recharger, chemin]);

  const ouvrirDoc = async (info: InfoDocImage) => {
    try {
      const doc = JSON.parse(await api.lireDocImage(chemin, info.id)) as DocImage;
      setOuvert({ id: info.id, nom: info.nom, doc, info });
    } catch (e) {
      onMessage(messageErreur(e));
    }
  };

  if (ouvert)
    return (
      <PageEditeur
        key={ouvert.id ?? 'nouveau'}
        projet={chemin}
        ouvert={ouvert}
        onMessage={onMessage}
        onFermer={() => {
          setOuvert(null);
          recharger();
        }}
      />
    );
  return <Accueil projet={chemin} docs={docs} onOuvrirDoc={(d) => void ouvrirDoc(d)} onNouveau={setOuvert} onMessage={onMessage} onSupprime={recharger} />;
}

// ---------- Accueil ----------

function Accueil({
  projet,
  docs,
  onOuvrirDoc,
  onNouveau,
  onMessage,
  onSupprime,
}: {
  projet: string;
  docs: InfoDocImage[] | null;
  onOuvrirDoc: (d: InfoDocImage) => void;
  onNouveau: (o: Ouvert) => void;
  onMessage: (m: string) => void;
  onSupprime: () => void;
}) {
  const [libre, setLibre] = useState({ l: 256, h: 256 });
  const [source, setSource] = useState<'bibli' | 'jeu' | 'projet'>('bibli');
  const [glisse, setGlisse] = useState(false);

  const nouveau = (f: Format) => {
    const l = f.id === 'interface' ? libre.l : f.l;
    const h = f.id === 'interface' ? libre.h : f.h;
    onNouveau({ id: null, nom: f.id === 'decal' ? t('Texture') : t(f.nom), doc: { version: 1, largeur: l, hauteur: h, calques: [], format: f.id } });
  };
  const ouvrirImage = async (ref: RefImage) => {
    try {
      const o = await api.lireImage(ref);
      if (!o) return;
      onNouveau({ id: null, nom: o.nom, doc: await docDepuisImage(await enDataUrl(o), o.nom) });
    } catch (e) {
      onMessage(messageErreur(e));
    }
  };
  const deposer = async (e: React.DragEvent) => {
    e.preventDefault();
    setGlisse(false);
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    try {
      const nom = f.name.replace(/\.\w+$/, '');
      onNouveau({ id: null, nom, doc: await docDepuisImage(await fichierEnDataUrl(f), nom) });
    } catch (err) {
      onMessage(messageErreur(err));
    }
  };

  return (
    <div
      className="img-accueil"
      onDragOver={(e) => {
        e.preventDefault();
        setGlisse(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setGlisse(false)}
      onDrop={(e) => void deposer(e)}
    >
      <div className="img-accueil-corps">
        <h2 className="img-titre">{t('Nouvelle image')}</h2>
        <div className="img-formats">
          {FORMATS.map((f) => (
            <div key={f.id} className="img-format" role="button" tabIndex={0} onClick={() => nouveau(f)} onKeyDown={(e) => e.key === 'Enter' && nouveau(f)}>
              <span className="img-format-forme">
                <span
                  className={`img-format-cadre ${f.guide ?? ''}`}
                  style={f.id === 'interface' ? { aspectRatio: `${libre.l} / ${libre.h}` } : { aspectRatio: `${f.l} / ${f.h}` }}
                />
              </span>
              <strong>{t(f.nom)}</strong>
              {f.id === 'interface' ? (
                <span className="img-format-libre" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="number"
                    min={16}
                    max={4096}
                    value={libre.l}
                    onChange={(e) => setLibre({ ...libre, l: Math.max(16, Math.min(4096, Number(e.target.value) || 16)) })}
                  />
                  ×
                  <input
                    type="number"
                    min={16}
                    max={4096}
                    value={libre.h}
                    onChange={(e) => setLibre({ ...libre, h: Math.max(16, Math.min(4096, Number(e.target.value) || 16)) })}
                  />
                </span>
              ) : (
                <span className="aide">
                  {f.l} × {f.h}
                </span>
              )}
              <span className="aide img-format-aide">{t(f.aide)}</span>
            </div>
          ))}
        </div>

        {docs && docs.length > 0 && (
          <>
            <h2 className="img-titre">{t('Mes images')}</h2>
            <div className="img-docs">
              {docs.map((d) => (
                <div
                  key={d.id}
                  className="img-doc"
                  role="button"
                  tabIndex={0}
                  onClick={() => onOuvrirDoc(d)}
                  onKeyDown={(e) => e.key === 'Enter' && onOuvrirDoc(d)}
                >
                  <span className="img-doc-mini">{d.miniature ? <img src={d.miniature} alt="" /> : <IImage width={22} height={22} />}</span>
                  <strong title={d.nom}>{d.nom}</strong>
                  <span className="aide">
                    {d.largeur} × {d.hauteur}
                    {d.robloxId ? ' · Roblox' : ''}
                  </span>
                  <button
                    className="bouton-icone img-doc-suppr"
                    title={t('Supprimer (l’image déjà rangée dans la Bibliothèque reste)')}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!window.confirm(t('Supprimer « {nom} » et ses calques ?', { nom: d.nom }))) return;
                      void api.supprimerDocImage(projet, d.id).then(onSupprime);
                    }}
                  >
                    <ICorbeille width={13} height={13} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        <h2 className="img-titre">{t('Ouvrir une image')}</h2>
        <div className="img-ouvrir">
          <button className="bouton principal" onClick={() => void ouvrirImage({ pc: true })}>
            <IDossier width={14} height={14} /> {t('Depuis le PC')}
          </button>
          <span className="aide">{t('ou glisse une image ici · Ctrl+V dans l’éditeur pour coller')}</span>
        </div>
        <div className="pilules-choix img-sources">
          <button className={source === 'bibli' ? 'actif' : ''} onClick={() => setSource('bibli')}>
            <IBibli width={12} height={12} /> {t('Bibliothèque')}
          </button>
          <button className={source === 'jeu' ? 'actif' : ''} onClick={() => setSource('jeu')}>
            {t('Assets du jeu')}
          </button>
          <button className={source === 'projet' ? 'actif' : ''} onClick={() => setSource('projet')}>
            {t('Fichiers du projet')}
          </button>
        </div>
        <SourcesImages projet={projet} source={source} onOuvrir={(r) => void ouvrirImage(r)} />
      </div>
      {glisse && <div className="decoupeur-depot">{t('Lâche l’image pour l’ouvrir')}</div>}
    </div>
  );
}

function SourcesImages({ projet, source, onOuvrir }: { projet: string; source: 'bibli' | 'jeu' | 'projet'; onOuvrir: (r: RefImage) => void }) {
  const [bibli, setBibli] = useState<Asset[] | null>(null);
  const [fichiers, setFichiers] = useState<string[] | null>(null);
  const assets = useAssetsProjet(projet);
  useEffect(() => {
    const charger = () =>
      void api
        .listeAssets()
        .then((l) => setBibli(l.filter((a) => a.type === 'image')))
        .catch(() => setBibli([]));
    charger();
    return api.surBibliothequeChangee(charger);
  }, []);
  useEffect(() => {
    if (source !== 'projet') return;
    void api
      .tousLesFichiers(projet)
      .then((l) =>
        setFichiers(l.filter((f) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(f) && !/[\\/](node_modules|\.logiciel|out|include)[\\/]/i.test(f)).slice(0, 300)),
      )
      .catch(() => setFichiers([]));
  }, [source, projet]);
  const relatif = (f: string) => f.slice(projet.length + 1).replace(/\\/g, '/');

  let items: { cle: string; nom: string; image?: string; ref: RefImage; detail?: string }[] = [];
  if (source === 'bibli')
    items = (bibli ?? []).map((a) => ({
      cle: a.id,
      nom: a.nom,
      image: `bibli://f/${encodeURI(a.fichier.replace(/\\/g, '/'))}`,
      ref: { bibli: a.id },
      detail: a.robloxId ? 'Roblox' : undefined,
    }));
  if (source === 'jeu')
    items = (assets ?? [])
      .filter((a) => a.type === 'image' && a.revisions.some((r) => r.fichier))
      .map((a) => {
        const rev = a.revisions.find((r) => r.n === a.courante && r.fichier) ?? [...a.revisions].reverse().find((r) => r.fichier)!;
        return { cle: a.id, nom: a.nom, ref: { projet, relatif: rev.fichier! }, detail: t('révision {n}', { n: rev.n }) };
      });
  if (source === 'projet') items = (fichiers ?? []).map((f) => ({ cle: f, nom: relatif(f), ref: { projet, relatif: relatif(f) } }));
  const charge = source === 'bibli' ? bibli === null : source === 'jeu' ? assets === null : fichiers === null;

  return (
    <div className="img-sources-grille">
      {items.map((i) => (
        <button key={i.cle} className="img-source" onClick={() => onOuvrir(i.ref)} title={i.nom}>
          <span className="img-source-mini">{i.image ? <img src={i.image} alt="" loading="lazy" /> : <IImage width={20} height={20} />}</span>
          <span className="img-source-nom">{i.nom}</span>
          {i.detail && <span className="aide">{i.detail}</span>}
        </button>
      ))}
      {!charge && !items.length && (
        <p className="aide">
          {source === 'bibli'
            ? t('Aucune image dans la Bibliothèque.')
            : source === 'jeu'
              ? t('Aucune image dans les assets du jeu.')
              : t('Aucune image dans le projet.')}
        </p>
      )}
    </div>
  );
}

// ---------- Page d'édition ----------

const OUTILS: [Outil, React.ComponentType<React.SVGProps<SVGSVGElement>>, string, string][] = [
  ['selection', ISelection, 'Sélection', 'V'],
  ['main', IMain, 'Main (ou Espace)', 'H'],
  ['recadrer', IRecadrer, 'Recadrer', 'C'],
  ['texte', ITexte, 'Texte', 'T'],
  ['rect', IRectangle, 'Rectangle', 'R'],
  ['ellipse', IEllipse, 'Ellipse', 'O'],
  ['polygone', IPolygone, 'Polygone', 'P'],
  ['etoile', IEtoileForme, 'Étoile', 'S'],
  ['pinceau', IPinceau, 'Pinceau', 'B'],
  ['gomme', IGomme, 'Gomme', 'E'],
  ['baguette', IBaguette, 'Baguette magique', 'W'],
  ['pipette', IPipette, 'Pipette', 'I'],
];
const TOUCHES: Record<string, Outil> = Object.fromEntries(OUTILS.map(([o, , , k]) => [k.toLowerCase(), o]));

type Vue = 'lisible' | 'repeter' | 'slice' | null;

function PageEditeur({ projet, ouvert, onMessage, onFermer }: { projet: string; ouvert: Ouvert; onMessage: (m: string) => void; onFermer: () => void }) {
  const hote = useRef<HTMLDivElement>(null);
  const [ed, setEd] = useState<TypeEditeur | null>(null);
  const [, setTic] = useState(0);
  const [nom, setNom] = useState(ouvert.nom);
  const [id, setId] = useState<string | null>(ouvert.id);
  const [vue, setVue] = useState<Vue>(null);
  const [travail, setTravail] = useState<string | null>(null);
  const [menu, setMenu] = useState<'image' | 'exporter' | 'generer' | null>(null);
  /** Prompt amélioré par Lupo envoyé à la dernière génération (reprenable dans le menu Générer). */
  const [dernierPrompt, setDernierPrompt] = useState<string | null>(null);
  const [roblox, setRoblox] = useState(false);
  const [resultat, setResultat] = useState<{ asset: string; roblox?: string; erreur?: string } | null>(
    ouvert.info?.robloxId ? { asset: ouvert.info.bibli ?? '', roblox: `rbxassetid://${ouvert.info.robloxId}` } : null,
  );
  const [palette, setPalette] = usePalette(projet);
  const [glisse, setGlisse] = useState(false);
  const etat = useRef({ id: ouvert.id, nom: ouvert.nom, enregistre: 0, bibli: ouvert.info?.bibli, robloxId: ouvert.info?.robloxId });
  etat.current.nom = nom;

  // Création de l'éditeur
  useEffect(() => {
    if (!hote.current) return;
    const e = new Editeur(hote.current, () => setTic((n) => n + 1), onMessage);
    (window as unknown as { __lupoEditeur?: TypeEditeur }).__lupoEditeur = e; // scripts de test
    let fini = false;
    void e.charger(ouvert.doc).then(() => {
      if (fini) return;
      e.depart();
      setEd(e);
      if (!ouvert.id) e.modifie = Date.now(); // nouveau document : enregistré tout de suite
      const f = formatDe(ouvert.doc.format);
      if (f?.guide) e.guide = f.guide;
    });
    return () => {
      fini = true;
      e.detruire();
    };
    // biome-ignore lint/correctness/useExhaustiveDependencies: créé une seule fois par document
  }, []);

  useEffect(() => {
    if (!ed) return;
    ed.onCouleur = () => setTic((n) => n + 1);
  }, [ed]);

  // Enregistrement automatique des calques (1,2 s après la dernière modification)
  const enregistrer = useCallback(async () => {
    if (!ed) return;
    const e = etat.current;
    if (ed.modifie <= e.enregistre) return;
    const quand = ed.modifie;
    try {
      const doc = ed.serialiser();
      const rendu = await ed.exporter(Math.min(1, 160 / Math.max(ed.largeur, ed.hauteur)));
      const nid = await api.ecrireDocImage(projet, e.id, JSON.stringify(doc), {
        nom: e.nom || t('Image'),
        largeur: ed.largeur,
        hauteur: ed.hauteur,
        miniature: reduire(rendu, 160).toDataURL('image/png'),
        bibli: e.bibli,
        robloxId: e.robloxId,
      });
      e.id = nid;
      e.enregistre = quand;
      setId(nid);
    } catch (err) {
      onMessage(messageErreur(err));
    }
  }, [ed, projet, onMessage]);
  useEffect(() => {
    const i = window.setInterval(() => {
      if (ed && ed.modifie > etat.current.enregistre && Date.now() - ed.modifie > 1200) void enregistrer();
    }, 500);
    return () => window.clearInterval(i);
  }, [ed, enregistrer]);
  useEffect(() => {
    // Le nom change : réenregistré
    if (ed && nom !== ouvert.nom) ed.modifie = Date.now();
  }, [nom, ed, ouvert.nom]);
  const fermer = async () => {
    await enregistrer();
    onFermer();
  };

  // Retrait du fond
  /** Travail long lancé depuis un panneau (agrandir, vectoriser, générer) : message pendant le calcul. */
  const lancer = async (texte: string, f: () => Promise<unknown>) => {
    setTravail(texte);
    try {
      await f();
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      setTravail(null);
    }
  };

  const detourer = async (q: 'rapide' | 'haute') => {
    if (!ed) return;
    const fin = api.surTelechargementModele((_q, recu, total) => setTravail(t('Téléchargement du modèle : {p} %', { p: Math.round((recu / total) * 100) })));
    try {
      setTravail(t('Préparation…'));
      await ed.retirerFond(q, (m) => setTravail(t(m)));
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      fin();
      setTravail(null);
    }
  };

  // Clavier
  useEffect(() => {
    if (!ed) return;
    const saisie = (el: EventTarget | null) => el instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
    const enEdition = () => (ed.canvas.getActiveObject() as { isEditing?: boolean } | undefined)?.isEditing;
    const bas = (e: KeyboardEvent) => {
      if (!hote.current?.isConnected || saisie(e.target) || enEdition()) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        ed.setEspace(true);
        e.preventDefault();
        return;
      }
      if (ctrl && k === 'z' && !e.shiftKey) void ed.annuler();
      else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) void ed.retablir();
      else if (ctrl && k === 'd') void ed.dupliquer();
      else if (ctrl && k === 'g' && e.shiftKey) ed.degrouper();
      else if (ctrl && k === 'g') ed.grouper();
      else if (ctrl && k === 'a') ed.toutSelectionner();
      else if (ctrl && k === 'c') ed.copier();
      else if (ctrl && k === '0') ed.ajuster();
      else if (ctrl && k === '1') ed.zoomReel();
      else if (ctrl && (k === '+' || k === '=')) ed.zoomer(1.25);
      else if (ctrl && k === '-') ed.zoomer(0.8);
      else if (ctrl && k === 's') void enregistrer();
      else if (k === 'delete' || k === 'backspace') ed.supprimer();
      else if (k === 'escape') {
        if (ed.outil === 'recadrer') ed.annulerRecadrage();
        else if (vue === 'slice') setVue(null);
        else ed.selectionnerObjets([]);
      } else if (k === 'enter' && ed.outil === 'recadrer') void ed.appliquerRecadrage();
      else if (k.startsWith('arrow')) {
        const pas = e.shiftKey ? 10 : 1;
        const [dx, dy] = k === 'arrowleft' ? [-pas, 0] : k === 'arrowright' ? [pas, 0] : k === 'arrowup' ? [0, -pas] : [0, pas];
        ed.modifier((o) => o.set({ left: o.left + dx, top: o.top + dy }), ed.selection().length > 1 ? [ed.canvas.getActiveObject()!] : ed.selection());
      } else if (!ctrl && !e.altKey && k === '[') ed.taillePinceau = Math.max(1, Math.round(ed.taillePinceau / 1.25));
      else if (!ctrl && !e.altKey && k === ']') ed.taillePinceau = Math.min(400, Math.round(ed.taillePinceau * 1.25));
      else if (!ctrl && !e.altKey && TOUCHES[k]) ed.setOutil(TOUCHES[k]);
      else return;
      e.preventDefault();
      setTic((n) => n + 1);
    };
    const haut = (e: KeyboardEvent) => e.code === 'Space' && ed.setEspace(false);
    const coller = async (e: ClipboardEvent) => {
      if (!hote.current?.isConnected || saisie(e.target) || enEdition()) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      e.preventDefault();
      if (f) await ed.ajouterImage(await fichierEnDataUrl(f), t('Image collée'));
      else await ed.coller();
    };
    window.addEventListener('keydown', bas);
    window.addEventListener('keyup', haut);
    window.addEventListener('paste', coller);
    return () => {
      window.removeEventListener('keydown', bas);
      window.removeEventListener('keyup', haut);
      window.removeEventListener('paste', coller);
    };
  }, [ed, enregistrer, vue]);

  // Vues
  useEffect(() => {
    ed?.setModeSlice(vue === 'slice');
  }, [vue, ed]);

  const deposer = async (e: React.DragEvent) => {
    e.preventDefault();
    setGlisse(false);
    if (!ed) return;
    for (const f of [...e.dataTransfer.files].filter((x) => x.type.startsWith('image/')))
      await ed.ajouterImage(await fichierEnDataUrl(f), f.name.replace(/\.\w+$/, ''));
  };

  const format = formatDe(ed?.format);
  const ranger = async () => {
    if (!ed) return;
    setTravail(t('Préparation de l’image…'));
    const fin = api.surEtapeImage((m) => m && setTravail(t(m)));
    try {
      await enregistrer();
      const png = await canvasEnPng(await ed.exporter(1));
      const r = await api.creerImageBibli({
        projet,
        doc: etat.current.id ?? '',
        nom: nom || t('Image'),
        octets: png,
        source: `Éditeur d’images (${ed.largeur}×${ed.hauteur})`,
        tags: [
          'éditeur',
          ...(format ? [format.nom] : []),
          ...(ed.slice ? [`9-slice ${ed.slice.g},${ed.slice.h},${ed.largeur - ed.slice.d},${ed.hauteur - ed.slice.b}`] : []),
        ],
        roblox,
      });
      etat.current.bibli = r.asset.id;
      if (r.robloxId) etat.current.robloxId = r.robloxId.replace('rbxassetid://', '');
      setResultat({ asset: r.asset.id, roblox: r.robloxId, erreur: r.erreurRoblox });
      onMessage(
        r.erreurRoblox
          ? t('Rangée dans la Bibliothèque, mais l’envoi sur Roblox a raté.')
          : r.robloxId
            ? t('Rangée dans la Bibliothèque et envoyée sur Roblox.')
            : t('Rangée dans la Bibliothèque.'),
      );
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      fin();
      setTravail(null);
    }
  };

  const exporter = async (tailles: number[]) => {
    if (!ed) return;
    setMenu(null);
    try {
      const d = await api.exporterImages(await exporterTailles(ed, nom || 'image', tailles));
      if (d) onMessage(t('{n} image(s) enregistrée(s) dans {d}', { n: tailles.length, d }));
    } catch (e) {
      onMessage(messageErreur(e));
    }
  };

  // Écran Roblox (.model.json) fait à partir des calques
  const versRoblox = async () => {
    if (!ed) return;
    setMenu(null);
    setTravail(t('Préparation de l’écran…'));
    try {
      await enregistrer();
      const n = nomEcran(nom || 'Ecran');
      const r = await docVersEcran(ed.serialiser(), n, (png, nc) => api.envoyerImageEcran(projet, png, nc), setTravail);
      const chemin = await api.ecrireEcranRoblox(projet, n, JSON.stringify(r.modele, null, 2));
      onMessage(`${t('Écran Roblox créé : {chemin}', { chemin })}${r.avertissements.length ? ` · ${r.avertissements.join(' ')}` : ''}`);
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      setTravail(null);
    }
  };

  const sel = ed?.selection() ?? [];
  const calques = ed?.calques() ?? [];
  const outilAvecOptions = ed && ['pinceau', 'gomme', 'baguette', 'recadrer'].includes(ed.outil);

  return (
    <div className="img-editeur">
      <div className="img-barre">
        <button className="bouton-icone" title={t('Mes images')} onClick={() => void fermer()}>
          <IRetour width={16} height={16} />
        </button>
        <input className="img-nom" value={nom} onChange={(e) => setNom(e.target.value)} placeholder={t('Nom de l’image')} spellCheck={false} />
        <span className="aide img-taille">
          {ed?.largeur} × {ed?.hauteur}
          {format ? ` · ${t(format.nom)}` : ''}
          {id ? '' : ` · ${t('pas encore enregistrée')}`}
        </span>
        <span className="img-sep" />
        <button className="bouton-icone" title={t('Annuler (Ctrl+Z)')} disabled={!ed?.peutAnnuler} onClick={() => void ed?.annuler()}>
          <IAnnuler width={16} height={16} />
        </button>
        <button className="bouton-icone" title={t('Rétablir (Ctrl+Y)')} disabled={!ed?.peutRetablir} onClick={() => void ed?.retablir()}>
          <IRetablir width={16} height={16} />
        </button>
        <span className="img-sep" />
        <button className="bouton-icone" title={t('Dézoomer (Ctrl+-)')} onClick={() => ed?.zoomer(0.8)}>
          −
        </button>
        <button className="img-zoom" title={t('Ajuster à la fenêtre (Ctrl+0) · 100 % : Ctrl+1')} onClick={() => ed?.ajuster()}>
          {Math.round((ed?.zoom ?? 1) * 100)} %
        </button>
        <button className="bouton-icone" title={t('Zoomer (Ctrl++)')} onClick={() => ed?.zoomer(1.25)}>
          +
        </button>
        <span className="img-sep" />
        <div className="img-menu-ancre">
          <button className={`bouton petit ${menu === 'image' ? 'allume' : ''}`} onClick={() => setMenu(menu === 'image' ? null : 'image')}>
            {t('Image')} <IChevron width={11} height={11} />
          </button>
          {menu === 'image' && ed && <MenuImage ed={ed} onFermer={() => setMenu(null)} />}
        </div>
        <div className="img-menu-ancre">
          <button
            className={`bouton petit ${menu === 'generer' ? 'allume' : ''}`}
            title={t('Créer une image avec une IA (OpenAI ou Gemini) et l’ajouter en calque')}
            onClick={() => setMenu(menu === 'generer' ? null : 'generer')}
          >
            ✨ {t('Générer')}
          </button>
          {menu === 'generer' && ed && (
            <MenuGenerer
              ed={ed}
              onGenerer={(d, nomCalque) => {
                setMenu(null);
                void lancer(t('Création de l’image par l’IA (jusqu’à une minute)…'), async () => {
                  const r = await api.genererImageEditeur(projet, d);
                  await ed.ajouterImagesGenerees(r.images, nomCalque);
                  setDernierPrompt(r.prompt ?? null);
                });
              }}
              dernierPrompt={dernierPrompt}
            />
          )}
        </div>
        <span className="img-sep" />
        {(
          [
            ['lisible', ILisible, t('Lisibilité : aperçu en petit, guides du format')],
            ['repeter', IRepeter, t('Texture qui se répète')],
            ['slice', ISlice, t('9-slice : préparer une image d’interface qui s’étire')],
          ] as const
        ).map(([v, Ic, titre]) => (
          <button
            key={v}
            className={`bouton-icone ${vue === v ? 'allume' : ''}`}
            title={titre}
            onClick={() => {
              const nv = vue === v ? null : v;
              setVue(nv);
              if (ed && v === 'lisible') {
                ed.guide = nv === 'lisible' ? (format?.guide ?? (ed.largeur / ed.hauteur > 1.2 ? 'marges' : 'arrondi')) : (format?.guide ?? null);
                ed.canvas.requestRenderAll();
              }
            }}
          >
            <Ic width={16} height={16} />
          </button>
        ))}
        <span className="pousse" />
        <div className="img-menu-ancre">
          <button
            className={`bouton petit ${menu === 'exporter' ? 'allume' : ''}`}
            title={t('Enregistrer des PNG sur le PC (plusieurs tailles)')}
            onClick={() => setMenu(menu === 'exporter' ? null : 'exporter')}
          >
            <ITelecharger width={13} height={13} /> {t('Exporter')}
          </button>
          {menu === 'exporter' && ed && <MenuExport ed={ed} onExporter={(l) => void exporter(l)} onEcran={() => void versRoblox()} />}
        </div>
      </div>

      <div className="img-corps">
        <div className="img-outils">
          {OUTILS.map(([o, Ic, titre, k]) => (
            <button key={o} className={`img-outil ${ed?.outil === o ? 'actif' : ''}`} title={`${t(titre)} (${k})`} onClick={() => ed?.setOutil(o)}>
              <Ic width={18} height={18} />
            </button>
          ))}
          <span className="img-outils-sep" />
          <label className="img-couleur-active" title={t('Couleur (pinceau, nouvelles formes et textes)')} style={{ background: ed?.couleur }}>
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(ed?.couleur ?? '') ? ed!.couleur : '#4ade80'}
              onChange={(e) => {
                if (!ed) return;
                ed.couleur = e.target.value;
                setTic((n) => n + 1);
              }}
            />
          </label>
        </div>

        <div
          className={`img-toile ${glisse ? 'glisse' : ''}`}
          onDragOver={(e) => {
            if ([...e.dataTransfer.types].includes('Files')) {
              e.preventDefault();
              setGlisse(true);
            }
          }}
          onDragLeave={() => setGlisse(false)}
          onDrop={(e) => void deposer(e)}
        >
          <div ref={hote} className="img-toile-hote" />
          {ed?.outil === 'recadrer' && (
            <div className="img-bandeau">
              {t('Ajuste le cadre puis')}
              <button className="bouton principal petit" onClick={() => void ed.appliquerRecadrage()}>
                {t('Recadrer (Entrée)')}
              </button>
              <button className="bouton petit" onClick={() => ed.annulerRecadrage()}>
                {t('Annuler')}
              </button>
            </div>
          )}
          {travail && (
            <div className="img-travail">
              <span className="tourne">✻</span> {travail}
            </div>
          )}
        </div>

        <aside className="img-panneau">
          {ed && (
            <>
              {vue === 'lisible' && <Lisibilite ed={ed} cercle={format?.guide === 'cercle' || ed.guide === 'cercle'} />}
              {vue === 'repeter' && (
                <Repetition
                  ed={ed}
                  onDecaler={() =>
                    void ed.transformer(decalerMoitie).catch((e) => {
                      onMessage(messageErreur(e));
                    })
                  }
                />
              )}
              {vue === 'slice' && <NeufSlice ed={ed} onMessage={onMessage} />}
              {outilAvecOptions && <OptionsOutil ed={ed} palette={palette} setPalette={setPalette} onChange={() => setTic((n) => n + 1)} />}
              {!outilAvecOptions && sel.length > 0 && (
                <Proprietes
                  ed={ed}
                  projet={projet}
                  palette={palette}
                  setPalette={setPalette}
                  onMessage={onMessage}
                  onDetourer={(q) => void detourer(q)}
                  onLancer={(texte, f) => void lancer(texte, f)}
                />
              )}
              {!outilAvecOptions && sel.length === 0 && (
                <section className="img-section">
                  <h4>{t('Couleur')}</h4>
                  <ChoixCouleur
                    valeur={ed.couleur}
                    onChange={(c) => {
                      ed.couleur = c;
                      setTic((n) => n + 1);
                    }}
                  />
                  <Palette
                    couleurs={palette}
                    actuelle={ed.couleur}
                    onChoisir={(c) => {
                      ed.couleur = c;
                      setTic((n) => n + 1);
                    }}
                    onChanger={setPalette}
                  />
                  <p className="aide img-note">
                    {t('Astuces : molette = zoom · Espace + glisser = se déplacer · Maj en dessinant = carré · double-clic sur un texte pour l’écrire.')}
                  </p>
                </section>
              )}
              <Calques ed={ed} calques={calques} />
            </>
          )}
          <div className="img-pied">
            <label className="decoupeur-case" title={t('Envoie l’image sur ton compte Roblox (Decal) et note l’id de l’image')}>
              <input type="checkbox" checked={roblox} onChange={(e) => setRoblox(e.target.checked)} /> {t('Envoyer sur Roblox')}
            </label>
            <button className="bouton principal" disabled={!ed || !!travail} onClick={() => void ranger()}>
              <IBibli width={14} height={14} /> {t('Enregistrer dans la Bibliothèque')}
            </button>
            {resultat?.roblox && (
              <div className="img-copier">
                <code>{resultat.roblox}</code>
                <button
                  className="bouton-icone"
                  title={t('Copier l’id de l’image')}
                  onClick={() => {
                    void api.copier(resultat.roblox!);
                    onMessage(t('Id copié'));
                  }}
                >
                  <ICopier width={13} height={13} />
                </button>
              </div>
            )}
            {resultat?.erreur && <p className="sons-erreur img-note">{resultat.erreur}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}

function OptionsOutil({ ed, palette, setPalette, onChange }: { ed: TypeEditeur; palette: string[]; setPalette: (l: string[]) => void; onChange: () => void }) {
  const maj = (f: () => void) => {
    f();
    onChange();
  };
  if (ed.outil === 'recadrer') {
    const ratios: [string, number | null][] = [
      [t('Libre'), null],
      ['1:1', 1],
      ['16:9', 16 / 9],
      ['4:3', 4 / 3],
      ['9:16', 9 / 16],
    ];
    return (
      <section className="img-section">
        <h4>{t('Recadrer')}</h4>
        <div className="pilules-choix img-pilules">
          {ratios.map(([n, r]) => (
            <button key={n} className={ed.ratioRecadrage === r ? 'actif' : ''} onClick={() => maj(() => ed.setRatioRecadrage(r))}>
              {n}
            </button>
          ))}
        </div>
        <p className="aide img-note">{t('Glisse le cadre et ses poignées. Entrée pour recadrer, Échap pour annuler.')}</p>
      </section>
    );
  }
  if (ed.outil === 'baguette')
    return (
      <section className="img-section">
        <h4>{t('Baguette magique')}</h4>
        <p className="aide img-note">{t('Clique sur une couleur d’un calque d’image : la zone proche est effacée.')}</p>
        <Curseur libelle={t('Tolérance')} valeur={ed.tolerance} min={0} max={100} onChange={(v) => maj(() => (ed.tolerance = v))} />
        <label className="decoupeur-case">
          <input type="checkbox" checked={ed.contigu} onChange={(e) => maj(() => (ed.contigu = e.target.checked))} />{' '}
          {t('Seulement la zone touchée (sinon toute l’image)')}
        </label>
      </section>
    );
  return (
    <section className="img-section">
      <h4>{ed.outil === 'gomme' ? t('Gomme') : t('Pinceau')}</h4>
      <Curseur libelle={t('Taille')} valeur={ed.taillePinceau} min={1} max={400} unite="px" onChange={(v) => maj(() => (ed.taillePinceau = v))} />
      {ed.outil === 'pinceau' && (
        <>
          <Curseur
            libelle={t('Opacité')}
            valeur={Math.round(ed.opacitePinceau * 100)}
            min={1}
            max={100}
            unite="%"
            onChange={(v) => maj(() => (ed.opacitePinceau = v / 100))}
          />
          <ChoixCouleur valeur={ed.couleur} onChange={(c) => maj(() => (ed.couleur = c))} />
          <Palette couleurs={palette} actuelle={ed.couleur} onChoisir={(c) => maj(() => (ed.couleur = c))} onChanger={setPalette} />
          <p className="aide img-note">{t('Peint dans le calque d’image choisi, sinon dans un nouveau calque « Dessin ». [ et ] changent la taille.')}</p>
        </>
      )}
      {ed.outil === 'gomme' && (
        <p className="aide img-note">{t('Efface les pixels du calque d’image touché. Un texte ou une forme choisi est d’abord pixellisé.')}</p>
      )}
    </section>
  );
}

function MenuImage({ ed, onFermer }: { ed: TypeEditeur; onFermer: () => void }) {
  const [l, setL] = useState(ed.largeur);
  const [h, setH] = useState(ed.hauteur);
  const [lie, setLie] = useState(true);
  const ratio = ed.largeur / ed.hauteur;
  const faire = (f: Parameters<TypeEditeur['transformer']>[0]) => {
    onFermer();
    void ed.transformer(f);
  };
  return (
    <div className="img-menu">
      <div className="img-menu-titre">{t('Taille')}</div>
      <div className="img-menu-taille">
        <input
          type="number"
          min={1}
          max={8192}
          value={l}
          onChange={(e) => {
            const v = Number(e.target.value);
            setL(v);
            if (lie) setH(Math.round(v / ratio));
          }}
        />
        ×
        <input
          type="number"
          min={1}
          max={8192}
          value={h}
          onChange={(e) => {
            const v = Number(e.target.value);
            setH(v);
            if (lie) setL(Math.round(v * ratio));
          }}
        />
        <label className="decoupeur-case">
          <input type="checkbox" checked={lie} onChange={(e) => setLie(e.target.checked)} /> {t('proportions')}
        </label>
      </div>
      <div className="img-menu-formats">
        {FORMATS.filter((f) => f.id !== 'interface').map((f) => (
          <button
            key={f.id}
            className="bouton petit"
            onClick={() => {
              setL(f.l);
              setH(f.h);
              setLie(false);
            }}
          >
            {t(f.nom)}
          </button>
        ))}
      </div>
      <div className="img-menu-actions">
        <button
          className="bouton petit"
          disabled={l < 1 || h < 1}
          title={t('Tout le contenu est agrandi ou réduit')}
          onClick={() => faire((d) => formatDoc(d, l, h, lie ? 'contenir' : 'etirer'))}
        >
          {t('Redimensionner l’image')}
        </button>
        <button
          className="bouton petit"
          disabled={l < 1 || h < 1}
          title={t('Le contenu garde sa taille, la toile change autour (centrée)')}
          onClick={() => faire((d) => formatDoc(d, l, h, 'centrer'))}
        >
          {t('Taille de la toile')}
        </button>
        <button
          className="bouton petit"
          disabled={l < 1 || h < 1}
          title={t('Remplit la nouvelle taille en coupant ce qui dépasse')}
          onClick={() => faire((d) => formatDoc(d, l, h, 'couvrir'))}
        >
          {t('Remplir (couper)')}
        </button>
      </div>
      <div className="img-menu-titre">{t('Tourner et retourner')}</div>
      <div className="img-menu-actions">
        <button className="bouton petit" onClick={() => faire((d) => tournerDoc(d, 270))}>
          {t('↺ 90°')}
        </button>
        <button className="bouton petit" onClick={() => faire((d) => tournerDoc(d, 90))}>
          {t('↻ 90°')}
        </button>
        <button className="bouton petit" onClick={() => faire((d) => retournerDoc(d, 'horizontal'))}>
          {t('Miroir ↔')}
        </button>
        <button className="bouton petit" onClick={() => faire((d) => retournerDoc(d, 'vertical'))}>
          {t('Miroir ↕')}
        </button>
      </div>
    </div>
  );
}

/** « Générer » : description + format + IA ; l'image (ou les images) arrive en calque. */
function MenuGenerer({
  ed,
  onGenerer,
  dernierPrompt,
}: {
  ed: TypeEditeur;
  onGenerer: (d: GenerationEditeur, nom: string) => void;
  dernierPrompt: string | null;
}) {
  const [outils, setOutils] = useState<{ openai: boolean; gemini: boolean; chatgpt: boolean } | null>(null);
  const [description, setDescription] = useState('');
  const [format, setFormat] = useState<GenerationEditeur['format']>(
    ed.largeur > ed.hauteur * 1.2 ? 'paysage' : ed.hauteur > ed.largeur * 1.2 ? 'portrait' : 'carre',
  );
  const [transparent, setTransparent] = useState(true);
  const [nombre, setNombre] = useState(1);
  const [service, setService] = useState<'openai' | 'gemini' | 'chatgpt' | null>(null);
  const [depart, setDepart] = useState(false);
  const imageChoisie = ed.selection()[0] instanceof ObjetImage;
  useEffect(() => {
    void api
      .outilsCreation()
      .then((o) => {
        setOutils({ openai: o.openai, gemini: o.gemini, chatgpt: o.chatgpt });
        setService(o.chatgpt ? 'chatgpt' : o.openai ? 'openai' : o.gemini ? 'gemini' : null);
      })
      .catch(() => setOutils({ openai: false, gemini: false, chatgpt: false }));
  }, []);
  if (!outils) return <div className="img-menu img-menu-generer aide">{t('Chargement…')}</div>;
  if (!outils.openai && !outils.gemini && !outils.chatgpt)
    return (
      <div className="img-menu img-menu-generer">
        <p className="aide">{t('Aucune IA d’images n’est branchée : active ChatGPT, OpenAI Images ou Google Gemini dans Réglages → Services.')}</p>
      </div>
    );
  const services = (
    [
      ['chatgpt', 'ChatGPT'],
      ['openai', 'OpenAI'],
      ['gemini', 'Gemini'],
    ] as const
  ).filter(([s]) => outils[s]);
  const departPossible = outils.gemini || outils.chatgpt;
  const avecDepart = depart && imageChoisie && (service === 'gemini' || service === 'chatgpt');
  const envoyer = async () => {
    const reference = avecDepart ? ((await ed.pngCalqueChoisi()) ?? undefined) : undefined;
    const nom = description.trim().split(/\s+/).slice(0, 4).join(' ').slice(0, 40) || 'Image IA';
    onGenerer({ description: description.trim(), format, transparent, nombre, service: service ?? undefined, reference }, nom);
  };
  return (
    <div className="img-menu img-menu-generer">
      <textarea
        className="img-zone-texte"
        rows={3}
        autoFocus
        placeholder={t('Décris l’image : « une pioche en or style cartoon, vue de face »')}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && description.trim()) void envoyer();
        }}
      />
      {dernierPrompt && (
        <button
          className="bouton-lien img-dernier-prompt"
          title={`${t('Prompt amélioré par Lupo, envoyé à la dernière génération (clic : le reprendre ici) :')}\n\n${dernierPrompt}`}
          onClick={() => setDescription(dernierPrompt)}
        >
          {t('Reprendre le dernier prompt envoyé')}
        </button>
      )}
      <div className="pilules-choix img-pilules">
        {(
          [
            ['carre', t('Carré')],
            ['paysage', t('Paysage')],
            ['portrait', t('Portrait')],
          ] as const
        ).map(([f, n]) => (
          <button key={f} className={format === f ? 'actif' : ''} onClick={() => setFormat(f)}>
            {n}
          </button>
        ))}
      </div>
      {services.length > 1 && (
        <div className="pilules-choix img-pilules">
          {services.map(([s, n]) => (
            <button
              key={s}
              className={service === s ? 'actif' : ''}
              title={s === 'chatgpt' ? t('Avec ton abonnement ChatGPT : rien à payer par image, mais plus lent (1 à quelques minutes)') : undefined}
              onClick={() => {
                setService(s);
                if (s === 'openai') setDepart(false);
              }}
            >
              {n}
            </button>
          ))}
        </div>
      )}
      <label className="decoupeur-case">
        <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> {t('Fond transparent')}
      </label>
      {imageChoisie && departPossible && (
        <label className="decoupeur-case" title={t('L’IA part de l’image du calque choisi (ex. « la même en or »)')}>
          <input
            type="checkbox"
            checked={depart}
            onChange={(e) => {
              setDepart(e.target.checked);
              if (e.target.checked && service !== 'gemini' && service !== 'chatgpt') setService(outils.chatgpt ? 'chatgpt' : 'gemini');
            }}
          />{' '}
          {t('Partir du calque choisi')}
        </label>
      )}
      <Curseur libelle={t('Versions')} valeur={nombre} min={1} max={4} onChange={setNombre} />
      <button className="bouton principal petit" disabled={!description.trim()} onClick={() => void envoyer()}>
        ✨ {t('Générer')}
      </button>
      <p className="aide">
        {service === 'chatgpt'
          ? t('Compris dans ton abonnement ChatGPT (1 à quelques minutes). Chaque version arrive en calque.')
          : t('Payant chez le service choisi. Chaque version arrive en calque.')}
      </p>
    </div>
  );
}

function MenuExport({ ed, onExporter, onEcran }: { ed: TypeEditeur; onExporter: (tailles: number[]) => void; onEcran: () => void }) {
  const grand = Math.max(ed.largeur, ed.hauteur);
  const choix = useMemo(() => [...new Set([grand, 512, 256, 150, 128, 64].filter((x) => x <= grand))].sort((a, b) => b - a), [grand]);
  const [coches, setCoches] = useState<number[]>([grand]);
  return (
    <div className="img-menu img-menu-droite">
      <div className="img-menu-titre">{t('Tailles (côté le plus long)')}</div>
      {choix.map((c) => (
        <label key={c} className="decoupeur-case">
          <input type="checkbox" checked={coches.includes(c)} onChange={(e) => setCoches(e.target.checked ? [...coches, c] : coches.filter((x) => x !== c))} />{' '}
          {c} px{c === grand ? ` (${t('taille réelle')})` : ''}
        </label>
      ))}
      <button className="bouton principal petit" disabled={!coches.length} onClick={() => onExporter(coches)}>
        <IPlus width={11} height={11} /> {t('Choisir le dossier…')}
      </button>
      <div className="img-menu-titre img-menu-titre-sep">{t('Interface Roblox')}</div>
      <button
        className="bouton petit"
        title={t(
          'Crée un écran dans StarterGui : rectangles, cercles, textes et groupes deviennent des Frame, TextLabel, UICorner, UIStroke, UIGradient ; le reste est envoyé sur Roblox en images.',
        )}
        onClick={onEcran}
      >
        <IPlus width={11} height={11} /> {t('Créer l’écran Roblox')}
      </button>
    </div>
  );
}
