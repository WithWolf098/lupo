// Éditeur d'images interactif (Fabric 7) : toile, zoom, outils, calques, repères magnétiques, alignement,
// masques, recadrage, 9-slice, pinceau / gomme / baguette sur les calques d'image, historique.
import { t } from './i18n';
import {
  ActiveSelection,
  Canvas,
  Ellipse,
  type FabricObject,
  Group,
  InteractiveFabricObject,
  Point,
  Polygon,
  Rect,
  type TPointerEventInfo,
  Textbox,
  util,
} from 'fabric';
import type { QualiteDetourage } from '../shared/api';
import { retirerFond } from './detourage';
import { type EtatBouton, estBouton, etatDuNom, nouveauCalqueEtat } from './etatsBouton';
import {
  type CalqueDoc,
  type DispositionAuto,
  type DocImage,
  type Meta,
  ObjetImage,
  type Slice,
  appliquerVerrou,
  forcerCacheMasque,
  borne,
  calqueImage,
  canvasDe,
  canvasDepuisUrl,
  canvasEnPng,
  construireObjet,
  ctx2d,
  meta,
  nouvelId,
  pointsPolygone,
  poserMeta,
  rafraichirImage,
  rendreDoc,
  serialiserObjet,
  versFabric,
} from './moteurImage';
import { agrandirCanvas, vectoriserCanvas } from './iaImage';
import { aEntretenir, copieDetachee, entretenirCalques, parcourir, refaireInstance, transformerCalques } from './miseEnPageImage';
import { recadrerDoc } from './opsImage';

export type Outil = 'selection' | 'main' | 'texte' | 'rect' | 'ellipse' | 'polygone' | 'etoile' | 'pinceau' | 'gomme' | 'baguette' | 'pipette' | 'recadrer';
export type Alignement = 'gauche' | 'centreH' | 'droite' | 'haut' | 'centreV' | 'bas';
export interface InfoCalque {
  id: string;
  nom: string;
  type: Meta['type'];
  visible: boolean;
  verrou: boolean;
  selectionne: boolean;
  niveau: number;
  masque: boolean;
  /** Composant principal ou instance d'un composant. */
  role?: 'composant' | 'instance';
  /** Groupe rangé automatiquement. */
  dispose?: boolean;
}
/** Guides de lisibilité dessinés sur la toile. */
export type GuideFormat = 'cercle' | 'arrondi' | 'marges' | null;

const ACCENT = '#4ade80';
Object.assign(InteractiveFabricObject.ownDefaults, {
  borderColor: ACCENT,
  cornerColor: '#f4efe6',
  cornerStrokeColor: ACCENT,
  transparentCorners: false,
  cornerSize: 9,
  borderScaleFactor: 1.4,
  padding: 0,
});

let motif: CanvasPattern | null = null;
function damier(ctx: CanvasRenderingContext2D): CanvasPattern {
  if (motif) return motif;
  const c = canvasDe(16, 16);
  const x = ctx2d(c);
  x.fillStyle = '#3a3733';
  x.fillRect(0, 0, 16, 16);
  x.fillStyle = '#4a4640';
  x.fillRect(0, 0, 8, 8);
  x.fillRect(8, 8, 8, 8);
  motif = ctx.createPattern(c, 'repeat')!;
  return motif;
}

/** Toile : damier sous le document, rien en dehors (découpé par clipPath). */
class Toile extends Canvas {
  docL = 512;
  docH = 512;
  _renderBackground(ctx: CanvasRenderingContext2D) {
    const v = this.viewportTransform;
    ctx.save();
    ctx.fillStyle = damier(ctx);
    ctx.fillRect(v[4], v[5], this.docL * v[0], this.docH * v[3]);
    ctx.restore();
  }
}

interface Ligne {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export class Editeur {
  readonly canvas: Toile;
  private host: HTMLDivElement;
  private notifier: () => void;
  private message: (m: string) => void;
  private observateur: ResizeObserver;
  largeur = 512;
  hauteur = 512;
  format: string | undefined;
  slice: Slice | null = null;
  outil: Outil = 'selection';
  couleur = '#4ade80';
  taillePinceau = 24;
  opacitePinceau = 1;
  tolerance = 32;
  contigu = true;
  guide: GuideFormat = null;
  modeSlice = false;
  ratioRecadrage: number | null = null;
  onCouleur: (c: string) => void = () => {};
  private historique: DocImage[] = [];
  private position = -1;
  private chargement = false;
  private minuteurValider = 0;
  private espace = false;
  private pan: { x: number; y: number } | null = null;
  private dessin: { obj: FabricObject; x0: number; y0: number } | null = null;
  private trait: { obj: ObjetImage; dernier: { x: number; y: number }; gomme: boolean; img: number } | null = null;
  private lignesGuides: Ligne[] = [];
  private sliceTenue: keyof Slice | null = null;
  private pointeur: Point | null = null;
  private cadre: Rect | null = null;
  /** Dernière modification (pour l'enregistrement automatique). */
  modifie = 0;

  constructor(host: HTMLDivElement, notifier: () => void, message: (m: string) => void) {
    this.host = host;
    this.notifier = notifier;
    this.message = message;
    const el = document.createElement('canvas');
    host.appendChild(el);
    this.canvas = new Toile(el, {
      width: host.clientWidth || 800,
      height: host.clientHeight || 600,
      preserveObjectStacking: true,
      controlsAboveOverlay: true,
      stopContextMenu: true,
      fireMiddleClick: true,
      selectionColor: 'rgba(74,222,128,0.08)',
      selectionBorderColor: ACCENT,
      selectionLineWidth: 1,
      uniformScaling: true,
    });
    this.observateur = new ResizeObserver(() => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w && h && (w !== this.canvas.width || h !== this.canvas.height)) {
        this.canvas.setDimensions({ width: w, height: h });
        this.canvas.requestRenderAll();
      }
    });
    this.observateur.observe(host);
    host.addEventListener('wheel', this.molette, { passive: false });
    this.brancher();
  }

  detruire(): void {
    window.clearTimeout(this.minuteurValider);
    this.observateur.disconnect();
    this.host.removeEventListener('wheel', this.molette);
    void this.canvas.dispose();
  }

  // ---------- Document ----------

  async charger(doc: DocImage, garderVue = false): Promise<void> {
    // L'état de bouton montré est remontré sur les nouveaux objets (le document, lui, a toujours l'aspect normal).
    const apercu = this.apercu;
    this.apercu = null;
    this.chargement = true;
    try {
      this.retirerCadre();
      this.canvas.discardActiveObject();
      this.groupesOuverts = [];
      this.canvas.remove(...this.canvas.getObjects());
      this.largeur = doc.largeur;
      this.hauteur = doc.hauteur;
      this.format = doc.format;
      this.slice = doc.slice ?? null;
      this.canvas.docL = doc.largeur;
      this.canvas.docH = doc.hauteur;
      this.canvas.clipPath = new Rect({ left: doc.largeur / 2, top: doc.hauteur / 2, width: doc.largeur, height: doc.hauteur, absolutePositioned: true });
      const objets = await Promise.all(doc.calques.map(construireObjet));
      for (const o of objets) this.canvas.add(o);
      this.apercu = null;
      if (apercu) {
        const g = this.trouver(apercu.bouton);
        if (g instanceof Group && g.getObjects().some((e) => meta(e)?.id === apercu.etat)) this.montrerEtat(g, apercu.etat);
      }
      if (!garderVue) this.ajuster();
      this.canvas.requestRenderAll();
    } finally {
      this.chargement = false;
    }
    this.notifier();
  }

  serialiser(): DocImage {
    const calques = this.objets().map(serialiserObjet);
    // Pendant l'aperçu d'un état de bouton, le document garde les visibilités d'avant (aspect normal, états cachés).
    const a = this.apercu;
    if (a) parcourir(calques, (c) => a.origine.has(c.id) && (c.visible = a.origine.get(c.id)!));
    return {
      version: 1,
      largeur: this.largeur,
      hauteur: this.hauteur,
      format: this.format,
      slice: this.slice,
      calques,
    };
  }

  exporter(echelle = 1): Promise<HTMLCanvasElement> {
    return rendreDoc(this.serialiser(), echelle);
  }

  /** Opération sur le document entier (menu Image) : le document est reconstruit. */
  async transformer(f: (d: DocImage) => DocImage | Promise<DocImage>): Promise<void> {
    const d = await f(this.serialiser());
    await this.charger(d);
    this.valider(true);
  }

  objets(): FabricObject[] {
    return this.canvas.getObjects().filter((o) => meta(o)?.type !== 'cadre');
  }

  // ---------- Historique ----------

  /** Note l'état après une modification (regroupé pendant 300 ms, ou tout de suite). */
  valider(tout = false): void {
    if (this.chargement) return;
    this.modifie = Date.now();
    window.clearTimeout(this.minuteurValider);
    const f = () => {
      this.historique = this.historique.slice(0, this.position + 1);
      this.historique.push(this.serialiser());
      if (this.historique.length > 60) this.historique.shift();
      this.position = this.historique.length - 1;
      this.notifier();
    };
    const g = () => {
      f();
      void this.entretenir();
    };
    if (tout) g();
    else this.minuteurValider = window.setTimeout(g, 300);
    this.notifier();
  }

  private entretienEnCours = false;
  private entretienARefaire = false;
  /**
   * Groupes disposés (auto-layout) et instances de composants remis en ordre après un changement : le document est
   * recalculé, puis rechargé s'il a bougé (sélection et groupe ouvert gardés). Pas pendant la saisie d'un texte.
   */
  private async entretenir(): Promise<void> {
    if (this.chargement) return;
    if (this.entretienEnCours) {
      this.entretienARefaire = true;
      return;
    }
    const actif = this.canvas.getActiveObject();
    if (actif instanceof Textbox && actif.isEditing) return; // refait à la sortie de la saisie
    const d = this.serialiser();
    if (!aEntretenir(d.calques)) return;
    this.entretienEnCours = true;
    try {
      if (!(await entretenirCalques(d.calques))) return;
      const choisis = this.selection().map((o) => meta(o).id);
      const ouverts = this.groupesOuverts.map((o) => meta(o).id);
      await this.charger(d, true);
      for (const id of ouverts) {
        const o = this.trouver(id);
        if (o instanceof Group) this.ouvrirGroupe(o);
      }
      const objs = choisis.map((id) => this.trouver(id)).filter((o): o is FabricObject => !!o);
      if (objs.length) this.selectionnerObjets(objs);
      this.historique[this.position] = this.serialiser();
      this.modifie = Date.now();
    } finally {
      this.entretienEnCours = false;
      if (this.entretienARefaire) {
        this.entretienARefaire = false;
        void this.entretenir();
      }
    }
  }

  // ---------- Groupes ouverts (double-clic) ----------

  /** Groupes dans lesquels on peut choisir un calque (du plus extérieur au plus intérieur). */
  groupesOuverts: Group[] = [];

  /** Ouvre un groupe (et ses parents) : ses calques se choisissent, se déplacent et se modifient un par un. */
  ouvrirGroupe(g: Group): void {
    const chaine: Group[] = [];
    for (let x: Group | undefined = g; x; x = x.group as Group | undefined) chaine.unshift(x);
    for (const x of this.groupesOuverts) if (!chaine.includes(x)) Object.assign(x, { subTargetCheck: false, interactive: false });
    for (const x of chaine) Object.assign(x, { subTargetCheck: true, interactive: true });
    this.groupesOuverts = chaine;
    this.canvas.requestRenderAll();
    this.notifier();
  }

  fermerGroupes(): void {
    if (!this.groupesOuverts.length) return;
    for (const x of this.groupesOuverts) Object.assign(x, { subTargetCheck: false, interactive: false });
    this.groupesOuverts = [];
    this.canvas.requestRenderAll();
    this.notifier();
  }

  // ---------- États des boutons (survol, appuyé, désactivé, sélectionné) ----------

  /** État de bouton montré : groupe bouton, calque d'état montré, visibilités d'origine de ses enfants. */
  private apercu: { bouton: string; etat: string; origine: Map<string, boolean> } | null = null;

  /** Montre un calque d'état à la place du reste du bouton (aperçu seulement : rien ne change dans le document). */
  private montrerEtat(g: Group, etatId: string): void {
    this.finApercu();
    const origine = new Map<string, boolean>();
    for (const e of g.getObjects()) {
      const id = meta(e)?.id;
      if (!id) continue;
      origine.set(id, e.visible !== false);
      e.visible = id === etatId;
    }
    g.set('dirty', true);
    this.apercu = { bouton: meta(g).id, etat: etatId, origine };
    this.canvas.requestRenderAll();
  }

  private finApercu(): void {
    const a = this.apercu;
    if (!a) return;
    this.apercu = null;
    const g = this.trouver(a.bouton);
    if (!(g instanceof Group)) return;
    for (const e of g.getObjects()) {
      const v = a.origine.get(meta(e)?.id ?? '');
      if (v !== undefined) e.visible = v;
    }
    g.set('dirty', true);
    this.canvas.requestRenderAll();
  }

  /** Choisir un calque d'état (ou un calque dedans) le montre ; choisir autre chose remet l'aspect normal. */
  private suivreEtat(): void {
    const sel = this.selection();
    let cible: { g: Group; id: string } | null = null;
    if (sel.length === 1)
      for (let x: FabricObject | undefined = sel[0]; x?.group; x = x.group as FabricObject | undefined) {
        const g = x.group as Group;
        if (estBouton(meta(g)?.nom ?? '') && etatDuNom(meta(x)?.nom ?? '')) {
          cible = { g, id: meta(x).id };
          break;
        }
      }
    if (cible) {
      if (this.apercu?.etat !== cible.id) this.montrerEtat(cible.g, cible.id);
    } else this.finApercu();
  }

  /** Id du calque d'état montré en ce moment (null = aspect normal). */
  get etatMontre(): string | null {
    return this.apercu?.etat ?? null;
  }

  /** Calques d'état d'un groupe bouton. */
  etatsDuBouton(g: FabricObject): { etat: EtatBouton; id: string }[] {
    if (!(g instanceof Group) || !estBouton(meta(g)?.nom ?? '')) return [];
    const l: { etat: EtatBouton; id: string }[] = [];
    for (const e of g.getObjects()) {
      const etat = etatDuNom(meta(e)?.nom ?? '');
      if (etat && !l.some((x) => x.etat === etat)) l.push({ etat, id: meta(e).id });
    }
    return l;
  }

  /** Ajoute au bouton choisi un calque d'état (copie de son aspect normal, premier réglage selon l'état), puis le montre. */
  async ajouterEtat(etat: EtatBouton): Promise<void> {
    const g = this.selection()[0];
    if (!(g instanceof Group) || !estBouton(meta(g).nom) || meta(g).instance) return;
    this.finApercu();
    const doc = serialiserObjet(g);
    if (doc.type !== 'groupe') return;
    const calque = nouveauCalqueEtat(doc, etat);
    if (!calque.enfants.length) return;
    const o = await construireObjet(calque);
    g.add(o);
    this.valider(true);
    this.selectionner(meta(o).id);
  }

  /** Choisir un calque hors des groupes ouverts les referme. */
  private apresSelection(): void {
    this.suivreEtat();
    if (this.groupesOuverts.length) {
      const sel = this.selection();
      const dedans = (o: FabricObject) => {
        for (let p = o.group; p; p = p.group) if (this.groupesOuverts.includes(p as Group)) return true;
        return false;
      };
      if (!sel.length || !sel.every(dedans)) {
        const garde = sel.length === 1 && sel[0] instanceof Group && this.groupesOuverts.includes(sel[0]);
        if (!garde) this.fermerGroupes();
      }
    }
    this.notifier();
  }

  /** Point de départ de l'historique (après le premier chargement). */
  depart(): void {
    this.historique = [this.serialiser()];
    this.position = 0;
    this.notifier();
  }

  get peutAnnuler() {
    return this.position > 0;
  }
  get peutRetablir() {
    return this.position < this.historique.length - 1;
  }

  async annuler(): Promise<void> {
    if (!this.peutAnnuler) return;
    this.position--;
    await this.charger(this.historique[this.position], true);
    this.modifie = Date.now();
  }

  async retablir(): Promise<void> {
    if (!this.peutRetablir) return;
    this.position++;
    await this.charger(this.historique[this.position], true);
    this.modifie = Date.now();
  }

  // ---------- Vue ----------

  ajuster(): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const z = Math.min((W - 80) / this.largeur, (H - 80) / this.hauteur, 4);
    this.canvas.setViewportTransform([z, 0, 0, z, (W - this.largeur * z) / 2, (H - this.hauteur * z) / 2]);
    this.notifier();
  }

  get zoom() {
    return this.canvas.getZoom();
  }

  zoomer(facteur: number, point?: Point): void {
    const z = borne(this.zoom * facteur, 0.05, 32);
    this.canvas.zoomToPoint(point ?? new Point(this.canvas.width / 2, this.canvas.height / 2), z);
    this.notifier();
  }

  zoomReel(): void {
    this.canvas.zoomToPoint(new Point(this.canvas.width / 2, this.canvas.height / 2), 1);
    this.notifier();
  }

  private molette = (e: WheelEvent) => {
    e.preventDefault();
    if (e.shiftKey) {
      this.canvas.relativePan(new Point(-e.deltaY, 0));
      this.canvas.requestRenderAll();
      return;
    }
    const r = this.host.getBoundingClientRect();
    this.zoomer(Math.exp(-e.deltaY * 0.0015), new Point(e.clientX - r.left, e.clientY - r.top));
  };

  // ---------- Sélection et calques ----------

  selection(): FabricObject[] {
    return this.canvas.getActiveObjects().filter((o) => meta(o)?.type !== 'cadre');
  }

  calques(): InfoCalque[] {
    const actifs = new Set(this.selection());
    const res: InfoCalque[] = [];
    const ajouter = (o: FabricObject, niveau: number) => {
      const m = meta(o);
      if (!m || m.type === 'cadre') return;
      res.push({
        id: m.id,
        nom: m.nom,
        type: m.type,
        visible: o.visible !== false,
        verrou: m.verrou,
        selectionne: actifs.has(o),
        niveau,
        masque: !!o.clipPath,
        role: m.composant ? 'composant' : m.instance ? 'instance' : undefined,
        dispose: !!m.disposition,
      });
      if (o instanceof Group && niveau < 3) for (const e of [...o.getObjects()].reverse()) ajouter(e, niveau + 1);
    };
    for (const o of [...this.objets()].reverse()) ajouter(o, 0);
    return res;
  }

  /** Calque par id, aussi dans les groupes. */
  trouver(id: string): FabricObject | undefined {
    const chercher = (l: FabricObject[]): FabricObject | undefined => {
      for (const o of l) {
        if (meta(o)?.id === id) return o;
        if (o instanceof Group) {
          const r = chercher(o.getObjects());
          if (r) return r;
        }
      }
      return undefined;
    };
    return chercher(this.objets());
  }

  /** Toutes les instances et le composant (calques, groupes compris). */
  private tousLesObjets(): FabricObject[] {
    const l: FabricObject[] = [];
    const ajouter = (x: FabricObject[]) => {
      for (const o of x) {
        l.push(o);
        if (o instanceof Group) ajouter(o.getObjects());
      }
    };
    ajouter(this.objets());
    return l;
  }

  selectionner(id: string, ajouter = false): void {
    const o = this.trouver(id);
    if (!o || meta(o).verrou) return;
    this.setOutil('selection');
    if (o.group) {
      // calque dans un groupe (liste des calques) : on ouvre le groupe
      this.ouvrirGroupe(o.group as Group);
      this.selectionnerObjets([o]);
      return;
    }
    const deja = ajouter ? this.selection().filter((x) => x !== o) : [];
    if (ajouter && this.selection().includes(o)) {
      this.selectionnerObjets(deja);
      return;
    }
    this.selectionnerObjets([...deja, o]);
  }

  selectionnerObjets(objs: FabricObject[]): void {
    this.canvas.discardActiveObject();
    if (objs.length === 1) this.canvas.setActiveObject(objs[0]);
    else if (objs.length > 1) this.canvas.setActiveObject(new ActiveSelection(objs, { canvas: this.canvas }));
    this.suivreEtat();
    this.canvas.requestRenderAll();
    this.notifier();
  }

  toutSelectionner(): void {
    this.selectionnerObjets(this.objets().filter((o) => !meta(o).verrou && o.visible !== false));
  }

  async ajouterCalque(c: CalqueDoc, index?: number): Promise<FabricObject> {
    const o = await construireObjet(c);
    if (index === undefined) this.canvas.add(o);
    else this.canvas.insertAt(index, o);
    this.selectionnerObjets([o]);
    this.valider(true);
    return o;
  }

  /** Ajoute une image en calque, réduite pour tenir dans la toile. */
  async ajouterImage(url: string, nom: string): Promise<void> {
    const s = await canvasDepuisUrl(url);
    const e = Math.min(1, (this.largeur * 0.9) / s.width, (this.hauteur * 0.9) / s.height);
    await this.ajouterCalque(calqueImage(url, nom, this.largeur / 2, this.hauteur / 2, e));
  }

  supprimer(): void {
    const objs = this.selection().filter((o) => !meta(o).verrou);
    if (!objs.length) return;
    this.canvas.discardActiveObject();
    for (const o of objs) {
      if (o.group) (o.group as Group).remove(o);
      else this.canvas.remove(o);
    }
    this.valider(true);
  }

  /** Copie d'un calque (Ctrl+D) : nouveaux ids ; la copie d'un composant ou d'une instance est une instance. */
  async dupliquer(): Promise<void> {
    const objs = this.selection();
    if (!objs.length) return;
    this.canvas.discardActiveObject();
    const copies: FabricObject[] = [];
    for (const o of objs) {
      const c = copieDetachee(serialiserObjet(o));
      c.nom = `${c.nom} copie`;
      // Dans une liste disposée, la copie se range toute seule après l'original.
      const dansListe = !!(o.group && meta(o.group)?.disposition);
      if (!dansListe) transformerCalques([c], 1, 1, 20, 20);
      const n = await construireObjet(c);
      if (o.group) {
        const g = o.group as Group;
        g.insertAt(g.getObjects().indexOf(o) + 1, n);
      } else this.canvas.insertAt(this.canvas.getObjects().indexOf(o) + 1, n);
      copies.push(n);
    }
    this.selectionnerObjets(copies);
    this.valider(true);
  }

  // ---------- Disposition automatique et composants ----------

  /** Range le groupe choisi tout seul (null = plus de disposition). */
  disposer(d: DispositionAuto | null): void {
    const g = this.selection()[0];
    if (!(g instanceof Group)) return;
    meta(g).disposition = d;
    this.valider(true);
  }

  /** Le calque choisi devient un composant principal (ou ne l'est plus). */
  basculerComposant(): void {
    const o = this.selection()[0];
    if (!o || meta(o).instance) return;
    const m = meta(o);
    m.composant = m.composant ? undefined : { id: nouvelId() };
    this.valider(true);
    this.notifier();
  }

  /** Composant principal d'un calque (lui-même, ou celui dont il est l'instance). */
  composantDe(o: FabricObject): FabricObject | undefined {
    const m = meta(o);
    const id = m.composant?.id ?? m.instance?.de;
    return id ? this.tousLesObjets().find((x) => meta(x)?.composant?.id === id) : undefined;
  }

  nombreInstances(o: FabricObject): number {
    const id = meta(o).composant?.id;
    return id ? this.tousLesObjets().filter((x) => meta(x)?.instance?.de === id).length : 0;
  }

  /** Nouvelle instance du composant choisi, posée à côté (ou rangée après lui dans une liste disposée). */
  async creerInstance(): Promise<void> {
    const o = this.selection()[0];
    const m = o ? this.composantDe(o) : undefined;
    if (!o || !m) return;
    const base = serialiserObjet(m);
    const n = await refaireInstance(
      { ...base, id: nouvelId(), nom: `${base.nom} ${this.nombreInstances(m) + 2}`, instance: { de: meta(m).composant!.id } },
      base,
    );
    const b = m.getBoundingRect();
    if (!(m.group && meta(m.group)?.disposition)) transformerCalques([n], 1, 1, b.width + 24, 0);
    const obj = await construireObjet(n);
    if (m.group) {
      const g = m.group as Group;
      g.insertAt(g.getObjects().indexOf(m) + 1, obj);
    } else this.canvas.insertAt(this.canvas.getObjects().indexOf(m) + 1, obj);
    this.selectionnerObjets([obj]);
    this.valider(true);
  }

  /** Remplace un texte d'une instance (vide = celui du composant). */
  surchargerTexte(nom: string, texte: string | null): void {
    const o = this.selection()[0];
    const i = o ? meta(o).instance : undefined;
    if (!i) return;
    const textes = { ...i.textes };
    if (texte === null) delete textes[nom];
    else textes[nom] = texte;
    i.textes = textes;
    i.sig = undefined;
    this.valider();
    this.notifier();
  }

  /** Remet tous les textes et images du composant dans l'instance choisie. */
  remettreInstance(): void {
    const o = this.selection()[0];
    const i = o ? meta(o).instance : undefined;
    if (!i) return;
    i.textes = undefined;
    i.images = undefined;
    i.sig = undefined;
    this.valider(true);
  }

  /** L'instance choisie devient un calque normal. */
  detacher(): void {
    const o = this.selection()[0];
    if (!o || !meta(o).instance) return;
    meta(o).instance = undefined;
    this.valider(true);
    this.notifier();
  }

  /** Calques copiés dans l'éditeur (Ctrl+C / Ctrl+V). */
  private pressePapier: CalqueDoc[] = [];
  copier(): void {
    this.pressePapier = this.selection().map(serialiserObjet);
  }
  async coller(): Promise<boolean> {
    if (!this.pressePapier.length) return false;
    const objs: FabricObject[] = [];
    for (const c of this.pressePapier) {
      const k = copieDetachee(c);
      transformerCalques([k], 1, 1, 20, 20);
      const n = await construireObjet(k);
      this.canvas.add(n);
      objs.push(n);
    }
    this.selectionnerObjets(objs);
    this.valider(true);
    return true;
  }

  deplacerCalque(id: string, versId: string | null): void {
    const o = this.trouver(id);
    if (!o) return;
    const objs = this.canvas.getObjects();
    const cible = versId ? this.trouver(versId) : null;
    // La liste est affichée du haut vers le bas : poser « au-dessus de » cible.
    const index = cible ? objs.indexOf(cible) : 0;
    this.canvas.moveObjectTo(o, borne(index, 0, objs.length - 1));
    this.canvas.requestRenderAll();
    this.valider(true);
  }

  monter(sens: 1 | -1 | 'haut' | 'bas'): void {
    for (const o of this.selection()) {
      if (sens === 1) this.canvas.bringObjectForward(o);
      else if (sens === -1) this.canvas.sendObjectBackwards(o);
      else if (sens === 'haut') this.canvas.bringObjectToFront(o);
      else this.canvas.sendObjectToBack(o);
    }
    this.canvas.requestRenderAll();
    this.valider(true);
  }

  basculerVisible(id: string): void {
    const o = this.trouver(id);
    if (!o) return;
    // Œil d'un calque d'état : montre / cache l'état (aperçu), le calque reste caché dans le document.
    if (o.group && estBouton(meta(o.group)?.nom ?? '') && etatDuNom(meta(o).nom)) {
      if (this.apercu?.etat === id) this.finApercu();
      else this.montrerEtat(o.group as Group, id);
      this.notifier();
      return;
    }
    this.finApercu();
    o.visible = o.visible === false;
    if (!o.visible) this.canvas.discardActiveObject();
    this.canvas.requestRenderAll();
    this.valider(true);
  }

  basculerVerrou(id: string): void {
    const o = this.trouver(id);
    if (!o) return;
    meta(o).verrou = !meta(o).verrou;
    appliquerVerrou(o);
    if (meta(o).verrou) this.canvas.discardActiveObject();
    this.canvas.requestRenderAll();
    this.valider(true);
  }

  renommer(id: string, nom: string): void {
    const o = this.trouver(id);
    if (!o || !nom.trim()) return;
    meta(o).nom = nom.trim().slice(0, 60);
    this.valider(true);
  }

  /** Change les objets sélectionnés (panneau de propriétés). */
  modifier(f: (o: FabricObject) => void, cibles = this.selection()): void {
    for (const o of cibles) {
      f(o);
      o.setCoords();
      o.dirty = true;
      // Calque d'un groupe ouvert : la boîte du groupe suit (taille du texte, contour…).
      for (let g = o.group; g; g = g.group) {
        (g as Group).triggerLayout();
        g.dirty = true;
      }
    }
    this.canvas.requestRenderAll();
    this.valider();
  }

  // ---------- Groupes, masques, pixels ----------

  grouper(): void {
    const objs = this.selection().filter((o) => !meta(o).verrou);
    if (objs.length < 2) return;
    const tous = this.canvas.getObjects();
    objs.sort((a, b) => tous.indexOf(a) - tous.indexOf(b));
    const index = tous.indexOf(objs[0]);
    this.canvas.discardActiveObject();
    this.canvas.remove(...objs);
    const g = new Group(objs, { originX: 'center', originY: 'center' });
    poserMeta(g, { id: nouvelId(), nom: 'Groupe', type: 'groupe', verrou: false });
    this.canvas.insertAt(index, g);
    this.selectionnerObjets([g]);
    this.valider(true);
  }

  degrouper(): void {
    const g = this.selection().find((o) => o instanceof Group) as Group | undefined;
    if (!g) return;
    const index = this.canvas.getObjects().indexOf(g);
    this.canvas.discardActiveObject();
    const objs = g.removeAll();
    this.canvas.remove(g);
    this.canvas.insertAt(index, ...objs);
    for (const o of objs) o.setCoords();
    this.selectionnerObjets(objs);
    this.valider(true);
  }

  /** Le calque du dessus découpe celui du dessous (2 calques sélectionnés). */
  masquer(): boolean {
    const objs = this.selection();
    if (objs.length !== 2) return false;
    const tous = this.canvas.getObjects();
    objs.sort((a, b) => tous.indexOf(a) - tous.indexOf(b));
    const [cible, forme] = objs;
    if (cible.clipPath) return false;
    this.canvas.discardActiveObject();
    const rel = util.multiplyTransformMatrices(util.invertTransform(cible.calcTransformMatrix()), forme.calcTransformMatrix());
    const d = util.qrDecompose(rel);
    this.canvas.remove(forme);
    forme.set({
      left: d.translateX,
      top: d.translateY,
      angle: d.angle,
      scaleX: d.scaleX,
      scaleY: d.scaleY,
      skewX: 0,
      skewY: 0,
      flipX: false,
      flipY: false,
      absolutePositioned: false,
      opacity: 1,
      shadow: null,
    });
    cible.clipPath = forme;
    forcerCacheMasque(cible);
    cible.dirty = true;
    this.selectionnerObjets([cible]);
    this.valider(true);
    return true;
  }

  retirerMasque(): void {
    const cible = this.selection()[0];
    const forme = cible?.clipPath as FabricObject | undefined;
    if (!cible || !forme) return;
    this.canvas.discardActiveObject();
    const d = util.qrDecompose(util.multiplyTransformMatrices(cible.calcTransformMatrix(), forme.calcTransformMatrix()));
    cible.clipPath = undefined;
    cible.dirty = true;
    forme.set({ left: d.translateX, top: d.translateY, angle: d.angle, scaleX: d.scaleX, scaleY: d.scaleY, skewX: 0, skewY: 0 });
    if (!meta(forme)) poserMeta(forme, { id: nouvelId(), nom: 'Masque', type: 'ellipse', verrou: false, remplissage: '#000000' });
    if (forme.fill === undefined || forme.fill === null) forme.set({ fill: versFabric(meta(forme).remplissage) });
    this.canvas.insertAt(this.canvas.getObjects().indexOf(cible) + 1, forme);
    forme.setCoords();
    this.selectionnerObjets([forme]);
    this.valider(true);
  }

  masqueRond(): void {
    const o = this.selection()[0];
    if (!o || this.selection().length !== 1) return;
    const r = Math.min(o.width, o.height) / 2;
    const e = new Ellipse({ rx: r, ry: r, left: 0, top: 0, originX: 'center', originY: 'center', fill: '#000000' });
    poserMeta(e, { id: nouvelId(), nom: 'Masque rond', type: 'ellipse', verrou: false, remplissage: '#000000', contour: null });
    o.clipPath = e;
    forcerCacheMasque(o);
    o.dirty = true;
    this.canvas.requestRenderAll();
    this.valider(true);
  }

  /** Transforme le calque (texte, forme, groupe) en calque d'image : la gomme et la baguette marchent dessus. */
  async pixelliser(o = this.selection()[0]): Promise<ObjetImage | null> {
    if (!o || o instanceof ObjetImage) return (o as ObjetImage) ?? null;
    this.canvas.discardActiveObject();
    const b = o.getBoundingRect();
    const c = o.toCanvasElement({ multiplier: 1, enableRetinaScaling: false });
    const index = this.canvas.getObjects().indexOf(o);
    const n = (await construireObjet(
      calqueImage(c.toDataURL('image/png'), meta(o).nom, b.left + b.width / 2, b.top + b.height / 2, b.width / c.width),
    )) as ObjetImage;
    n.set({ scaleY: b.height / c.height });
    meta(n).id = meta(o).id;
    this.canvas.remove(o);
    this.canvas.insertAt(index, n);
    this.selectionnerObjets([n]);
    this.valider(true);
    return n;
  }

  async retirerFond(q: QualiteDetourage, etape: (t: string) => void): Promise<boolean> {
    let o = this.selection()[0];
    if (!o) o = [...this.objets()].reverse().find((x) => x instanceof ObjetImage && x.visible !== false) as FabricObject;
    if (!(o instanceof ObjetImage)) {
      this.message(t('Choisis d’abord un calque d’image.'));
      return false;
    }
    const m = meta(o);
    await retirerFond(m.source!, q, etape);
    m.version = (m.version ?? 0) + 1;
    rafraichirImage(o);
    this.canvas.requestRenderAll();
    this.valider(true);
    return true;
  }

  /**
   * Remplace les pixels d'un calque d'image (agrandi, vectorisé) en gardant sa taille à l'écran : l'échelle baisse
   * d'autant, le contour et le flou des réglages (en pixels de l'image) grandissent d'autant.
   */
  private remplacerPixels(o: ObjetImage, c: HTMLCanvasElement): void {
    const m = meta(o);
    const kx = c.width / m.source!.width;
    const ky = c.height / m.source!.height;
    const k = (kx + ky) / 2;
    m.source = c;
    m.version = (m.version ?? 0) + 1;
    if (m.contour) m.contour = { ...m.contour, taille: m.contour.taille * k };
    if (m.contoursSup) m.contoursSup = m.contoursSup.map((x) => ({ ...x, taille: x.taille * k }));
    if (m.reglages?.flou) m.reglages = { ...m.reglages, flou: m.reglages.flou * k };
    rafraichirImage(o);
    o.set({ scaleX: o.scaleX / kx, scaleY: o.scaleY / ky });
    o.setCoords();
    this.canvas.requestRenderAll();
    this.valider(true);
  }

  private imageChoisie(): ObjetImage | null {
    const o = this.selection()[0];
    if (!(o instanceof ObjetImage)) {
      this.message(t('Choisis d’abord un calque d’image.'));
      return null;
    }
    return o;
  }

  /** Agrandit les pixels du calque d'image choisi (×2 ou ×4, IA Real-ESRGAN) : plus net une fois grossi. */
  async agrandir(facteur: 2 | 4): Promise<boolean> {
    const o = this.imageChoisie();
    if (!o) return false;
    this.remplacerPixels(o, await agrandirCanvas(meta(o).source!, facteur));
    return true;
  }

  /** Vectorise le calque d'image choisi : formes de couleur unie, bords lisses, redessiné net en grand. */
  async vectoriser(couleurs: number, detail: number): Promise<boolean> {
    const o = this.imageChoisie();
    if (!o) return false;
    this.remplacerPixels(o, (await vectoriserCanvas(meta(o).source!, couleurs, detail)).canvas);
    return true;
  }

  /** Images faites par « Générer » : un calque chacune, réduites pour tenir dans la toile, côte à côte. */
  async ajouterImagesGenerees(urls: string[], nom: string): Promise<void> {
    const objs: FabricObject[] = [];
    for (const [i, url] of urls.entries()) {
      const s = await canvasDepuisUrl(url);
      const e = Math.min(1, (this.largeur * 0.9) / urls.length / s.width, (this.hauteur * 0.9) / s.height);
      const x = (this.largeur * (i + 0.5)) / urls.length;
      const o = await construireObjet(calqueImage(url, urls.length > 1 ? `${nom} ${i + 1}` : nom, x, this.hauteur / 2, e));
      this.canvas.add(o);
      objs.push(o);
    }
    this.selectionnerObjets(objs);
    this.valider(true);
  }

  /** PNG du calque d'image choisi (image de départ pour « Générer »). */
  async pngCalqueChoisi(): Promise<Uint8Array | null> {
    const o = this.selection()[0];
    if (!(o instanceof ObjetImage)) return null;
    return canvasEnPng(meta(o).source!);
  }

  // ---------- Alignement ----------

  aligner(mode: Alignement): void {
    const objs = this.selection();
    if (!objs.length) return;
    this.canvas.discardActiveObject();
    const boites = objs.map((o) => o.getBoundingRect());
    const ref =
      objs.length === 1
        ? { left: 0, top: 0, width: this.largeur, height: this.hauteur }
        : (() => {
            const l = Math.min(...boites.map((b) => b.left));
            const t = Math.min(...boites.map((b) => b.top));
            return {
              left: l,
              top: t,
              width: Math.max(...boites.map((b) => b.left + b.width)) - l,
              height: Math.max(...boites.map((b) => b.top + b.height)) - t,
            };
          })();
    objs.forEach((o, i) => {
      const b = boites[i];
      let dx = 0;
      let dy = 0;
      if (mode === 'gauche') dx = ref.left - b.left;
      if (mode === 'centreH') dx = ref.left + ref.width / 2 - (b.left + b.width / 2);
      if (mode === 'droite') dx = ref.left + ref.width - (b.left + b.width);
      if (mode === 'haut') dy = ref.top - b.top;
      if (mode === 'centreV') dy = ref.top + ref.height / 2 - (b.top + b.height / 2);
      if (mode === 'bas') dy = ref.top + ref.height - (b.top + b.height);
      o.set({ left: o.left + dx, top: o.top + dy });
      o.setCoords();
    });
    this.selectionnerObjets(objs);
    this.valider(true);
  }

  distribuer(axe: 'h' | 'v'): void {
    const objs = this.selection();
    if (objs.length < 3) return;
    this.canvas.discardActiveObject();
    const items = objs.map((o) => ({ o, b: o.getBoundingRect() }));
    const debut = (b: { left: number; top: number }) => (axe === 'h' ? b.left : b.top);
    const taille = (b: { width: number; height: number }) => (axe === 'h' ? b.width : b.height);
    items.sort((a, b) => debut(a.b) - debut(b.b));
    const premier = debut(items[0].b);
    const dernier = items[items.length - 1];
    const etendue = debut(dernier.b) + taille(dernier.b) - premier;
    const espace = (etendue - items.reduce((s, x) => s + taille(x.b), 0)) / (items.length - 1);
    let pos = premier;
    for (const { o, b } of items) {
      const d = pos - debut(b);
      o.set(axe === 'h' ? { left: o.left + d } : { top: o.top + d });
      o.setCoords();
      pos += taille(b) + espace;
    }
    this.selectionnerObjets(objs);
    this.valider(true);
  }

  // ---------- Outils ----------

  setOutil(o: Outil): void {
    if (o === this.outil && o !== 'recadrer') return;
    if (this.outil === 'recadrer') this.retirerCadre();
    this.outil = o;
    const selection = o === 'selection';
    this.canvas.selection = selection && !this.modeSlice;
    this.canvas.skipTargetFind = !selection || this.modeSlice;
    this.canvas.defaultCursor = o === 'main' ? 'grab' : selection ? 'default' : o === 'pinceau' || o === 'gomme' ? 'none' : 'crosshair';
    this.canvas.hoverCursor = selection ? 'move' : this.canvas.defaultCursor;
    if (!selection) this.canvas.discardActiveObject();
    if (o === 'recadrer') this.poserCadre();
    this.canvas.clearContext(this.canvas.contextTop);
    this.canvas.requestRenderAll();
    this.notifier();
  }

  setEspace(appuye: boolean): void {
    if (this.espace === appuye) return;
    this.espace = appuye;
    this.canvas.skipTargetFind = appuye || this.outil !== 'selection' || this.modeSlice;
    this.canvas.selection = !appuye && this.outil === 'selection' && !this.modeSlice;
    this.canvas.defaultCursor = appuye ? 'grab' : this.outil === 'selection' ? 'default' : this.outil === 'main' ? 'grab' : 'crosshair';
    this.canvas.setCursor(this.canvas.defaultCursor);
  }

  setModeSlice(actif: boolean): void {
    this.modeSlice = actif;
    if (actif && !this.slice) {
      const q = Math.round(Math.min(this.largeur, this.hauteur) / 4);
      this.slice = { g: q, h: q, d: q, b: q };
    }
    if (actif) this.setOutil('selection');
    this.canvas.selection = !actif;
    this.canvas.skipTargetFind = actif;
    if (actif) this.canvas.discardActiveObject();
    this.canvas.requestRenderAll();
    this.notifier();
  }

  reglerSlice(s: Slice): void {
    const g = borne(Math.round(s.g), 0, this.largeur - 1);
    const d = borne(Math.round(s.d), 0, this.largeur - 1 - g);
    const h = borne(Math.round(s.h), 0, this.hauteur - 1);
    const b = borne(Math.round(s.b), 0, this.hauteur - 1 - h);
    this.slice = { g, d, h, b };
    this.canvas.requestRenderAll();
    this.valider();
  }

  // Recadrage : un cadre déplaçable, appliqué avec « Recadrer ».
  private poserCadre(): void {
    const r = this.ratioRecadrage;
    let l = this.largeur;
    let h = this.hauteur;
    if (r) {
      if (l / h > r) l = h * r;
      else h = l / r;
    }
    const c = new Rect({
      left: this.largeur / 2,
      top: this.hauteur / 2,
      width: l,
      height: h,
      fill: 'rgba(0,0,0,0)',
      stroke: ACCENT,
      strokeWidth: 2,
      strokeDashArray: [8, 5],
      strokeUniform: true,
      lockRotation: true,
      originX: 'center',
      originY: 'center',
    });
    c.setControlsVisibility({ mtr: false, ...(r ? { ml: false, mr: false, mt: false, mb: false } : {}) });
    poserMeta(c, { id: 'cadre', nom: 'Cadre', type: 'cadre', verrou: false });
    for (const o of this.objets()) o.evented = false;
    this.canvas.add(c);
    this.cadre = c;
    this.canvas.skipTargetFind = false;
    this.canvas.setActiveObject(c);
  }

  private retirerCadre(): void {
    if (!this.cadre) return;
    this.canvas.remove(this.cadre);
    this.cadre = null;
    for (const o of this.objets()) appliquerVerrou(o);
  }

  setRatioRecadrage(r: number | null): void {
    this.ratioRecadrage = r;
    if (this.outil === 'recadrer') {
      this.retirerCadre();
      this.poserCadre();
      this.canvas.requestRenderAll();
    }
  }

  async appliquerRecadrage(): Promise<void> {
    if (!this.cadre) return;
    const b = this.cadre.getBoundingRect();
    const x = Math.round(b.left);
    const y = Math.round(b.top);
    const l = Math.max(1, Math.round(b.width));
    const h = Math.max(1, Math.round(b.height));
    this.retirerCadre();
    this.outil = 'selection';
    this.setOutil('selection');
    await this.transformer((d) => recadrerDoc(d, x, y, l, h));
  }

  annulerRecadrage(): void {
    this.setOutil('selection');
  }

  // ---------- Souris ----------

  private brancher(): void {
    const c = this.canvas;
    c.on('mouse:down', (e) => this.bas(e));
    c.on('mouse:move', (e) => this.bouge(e));
    c.on('mouse:up', () => this.haut());
    c.on('object:moving', (e) => this.magnetiser(e.target));
    c.on('object:modified', (e) => {
      this.figerRect(e.target);
      this.lignesGuides = [];
      this.valider();
    });
    c.on('text:changed', () => this.valider());
    c.on('text:editing:exited', () => this.valider());
    c.on('selection:created', () => this.apresSelection());
    c.on('selection:updated', () => this.apresSelection());
    c.on('selection:cleared', () => this.apresSelection());
    // Double-clic sur un groupe : on entre dedans pour choisir un de ses calques (texte d'un composant, élément d'une liste…).
    c.on('mouse:dblclick', (e) => {
      if (this.outil !== 'selection') return;
      const t = e.target;
      if (!(t instanceof Group) || meta(t)?.verrou) return;
      const sous = (e.subTargets ?? []).filter((x) => meta(x) && x !== t);
      this.ouvrirGroupe(t);
      const choisi = sous.length ? sous[sous.length - 1] : null;
      // le calque le plus haut sous la souris, au premier niveau du groupe
      const direct = choisi ? (t.getObjects().find((x) => x === choisi || (x instanceof Group && sous.includes(x))) ?? choisi) : null;
      if (direct) this.selectionnerObjets([direct]);
    });
    c.on('after:render', ({ ctx }) => this.dessinerDessus(ctx as CanvasRenderingContext2D));
  }

  /** Rectangle redimensionné : la taille remplace l'échelle (les coins arrondis restent ronds). */
  private figerRect(o: FabricObject | undefined): void {
    if (!(o instanceof Rect) || meta(o)?.type !== 'rect' || o.group) return;
    if (o.scaleX === 1 && o.scaleY === 1) return;
    o.set({ width: o.width * o.scaleX, height: o.height * o.scaleY, scaleX: 1, scaleY: 1 });
    o.setCoords();
  }

  private pointLocal(o: FabricObject, p: Point): { x: number; y: number } {
    const lp = util.transformPoint(p, util.invertTransform(o.calcTransformMatrix()));
    return { x: lp.x + o.width / 2, y: lp.y + o.height / 2 };
  }

  private imageSous(p: Point): ObjetImage | null {
    const sel = this.selection()[0];
    if (sel instanceof ObjetImage && sel.containsPoint(p)) return sel;
    return (
      ([...this.objets()].reverse().find((o) => o instanceof ObjetImage && o.visible !== false && !meta(o).verrou && o.containsPoint(p)) as ObjetImage) ?? null
    );
  }

  private bas(ev: TPointerEventInfo): void {
    const e = ev.e as MouseEvent;
    const p = this.canvas.getScenePoint(e);
    if (this.espace || this.outil === 'main' || e.button === 1) {
      this.pan = { x: e.clientX, y: e.clientY };
      this.canvas.setCursor('grabbing');
      return;
    }
    if (e.button === 2) return;
    if (this.modeSlice && this.slice) {
      this.sliceTenue = this.ligneSliceProche(p);
      return;
    }
    switch (this.outil) {
      case 'rect':
      case 'ellipse':
      case 'polygone':
      case 'etoile':
        this.commencerForme(p);
        return;
      case 'texte':
        void this.poserTexte(p);
        return;
      case 'pinceau':
      case 'gomme':
        void this.commencerTrait(p);
        return;
      case 'baguette':
        this.baguette(p);
        return;
      case 'pipette':
        this.pipette(e);
        return;
    }
  }

  private bouge(ev: TPointerEventInfo): void {
    const e = ev.e as MouseEvent;
    const p = this.canvas.getScenePoint(e);
    this.pointeur = p;
    if (this.pan) {
      this.canvas.relativePan(new Point(e.clientX - this.pan.x, e.clientY - this.pan.y));
      this.pan = { x: e.clientX, y: e.clientY };
      this.canvas.requestRenderAll();
      return;
    }
    if (this.sliceTenue && this.slice) {
      const s = { ...this.slice };
      if (this.sliceTenue === 'g') s.g = p.x;
      if (this.sliceTenue === 'd') s.d = this.largeur - p.x;
      if (this.sliceTenue === 'h') s.h = p.y;
      if (this.sliceTenue === 'b') s.b = this.hauteur - p.y;
      this.reglerSlice(s);
      this.notifier();
      return;
    }
    if (this.dessin) {
      this.agrandirForme(p, e.shiftKey);
      return;
    }
    if (this.trait) {
      this.continuerTrait(p);
      return;
    }
    if (this.outil === 'pinceau' || this.outil === 'gomme') this.dessinerCurseur();
  }

  private haut(): void {
    if (this.pan) {
      this.pan = null;
      this.canvas.setCursor(this.canvas.defaultCursor);
    }
    if (this.sliceTenue) this.sliceTenue = null;
    if (this.dessin) this.finirForme();
    if (this.trait) this.finirTrait();
    if (this.lignesGuides.length) {
      this.lignesGuides = [];
      this.canvas.requestRenderAll();
    }
  }

  // Formes dessinées à la souris
  private commencerForme(p: Point): void {
    const fill = versFabric(this.couleur);
    const base = { left: p.x, top: p.y, originX: 'center' as const, originY: 'center' as const, fill };
    let o: FabricObject;
    const m: Meta = { id: nouvelId(), nom: 'Forme', type: 'rect', verrou: false, remplissage: this.couleur, contour: null };
    if (this.outil === 'ellipse') {
      o = new Ellipse({ ...base, rx: 0.5, ry: 0.5 });
      Object.assign(m, { nom: 'Ellipse', type: 'ellipse' });
    } else if (this.outil === 'polygone' || this.outil === 'etoile') {
      const etoile = this.outil === 'etoile';
      o = new Polygon(pointsPolygone(100, 100, etoile ? 5 : 6, etoile ? 0.48 : 0), { ...base, scaleX: 0.01, scaleY: 0.01 });
      o.set({ left: p.x, top: p.y });
      Object.assign(m, { nom: etoile ? 'Étoile' : 'Polygone', type: 'polygone', cotes: etoile ? 5 : 6, creux: etoile ? 0.48 : 0 });
    } else {
      o = new Rect({ ...base, width: 1, height: 1, rx: 0, ry: 0 });
      Object.assign(m, { nom: 'Rectangle', type: 'rect', rayon: 0 });
    }
    poserMeta(o, m);
    this.canvas.add(o);
    this.dessin = { obj: o, x0: p.x, y0: p.y };
  }

  private agrandirForme(p: Point, carre: boolean): void {
    if (!this.dessin) return;
    const { obj, x0, y0 } = this.dessin;
    let w = Math.abs(p.x - x0);
    let h = Math.abs(p.y - y0);
    if (carre) w = h = Math.max(w, h);
    const cx = x0 + (Math.sign(p.x - x0) * w) / 2;
    const cy = y0 + (Math.sign(p.y - y0) * h) / 2;
    this.tailleForme(obj, Math.max(1, w), Math.max(1, h));
    obj.set({ left: cx, top: cy });
    obj.setCoords();
    this.canvas.requestRenderAll();
  }

  private tailleForme(o: FabricObject, w: number, h: number): void {
    if (o instanceof Ellipse) o.set({ rx: w / 2, ry: h / 2 });
    else if (o instanceof Polygon) o.set({ scaleX: w / 100, scaleY: h / 100 });
    else o.set({ width: w, height: h });
  }

  private finirForme(): void {
    if (!this.dessin) return;
    const { obj, x0, y0 } = this.dessin;
    this.dessin = null;
    const b = obj.getBoundingRect();
    if (b.width * this.zoom < 4 && b.height * this.zoom < 4) {
      const t = Math.round(Math.min(this.largeur, this.hauteur) / 3);
      this.tailleForme(obj, t, t);
      obj.set({ left: x0, top: y0 });
    }
    obj.setCoords();
    this.setOutil('selection');
    this.selectionnerObjets([obj]);
    this.valider(true);
  }

  private async poserTexte(p: Point): Promise<void> {
    const taille = Math.max(24, Math.round(this.hauteur / 9));
    const c: CalqueDoc = {
      id: nouvelId(),
      nom: 'Texte',
      visible: true,
      verrou: false,
      opacite: 1,
      x: p.x,
      y: p.y,
      angle: 0,
      sx: 1,
      sy: 1,
      flipX: false,
      flipY: false,
      ombre: null,
      masque: null,
      type: 'texte',
      texte: 'Texte',
      police: 'Luckiest Guy',
      taille,
      gras: false,
      italique: false,
      align: 'center',
      remplissage: this.couleur,
      largeur: taille * 5,
      interligne: 1.05,
      espacement: 0,
      contour: null,
    };
    this.setOutil('selection');
    const o = (await this.ajouterCalque(c)) as Textbox;
    o.enterEditing();
    o.selectAll();
    this.canvas.requestRenderAll();
  }

  // Pinceau et gomme : ils peignent dans les pixels du calque d'image.
  private async commencerTrait(p: Point): Promise<void> {
    const gomme = this.outil === 'gomme';
    let o: ObjetImage | null = gomme ? this.imageSous(p) : this.selection()[0] instanceof ObjetImage ? (this.selection()[0] as ObjetImage) : null;
    if (!o && gomme) {
      const sel = this.selection()[0];
      if (sel) o = await this.pixelliser(sel);
      if (!o) {
        this.message(t('La gomme efface les pixels d’un calque d’image : clique sur une image.'));
        return;
      }
    }
    if (!o) {
      // Pas de calque d'image choisi : nouveau calque « Dessin » transparent de la taille de la toile.
      const c = canvasDe(this.largeur, this.hauteur);
      o = (await this.ajouterCalque(calqueImage(c.toDataURL('image/png'), 'Dessin', this.largeur / 2, this.hauteur / 2))) as ObjetImage;
      this.canvas.discardActiveObject();
    }
    const local = this.pointLocal(o, p);
    this.trait = { obj: o, dernier: local, gomme, img: 0 };
    this.peindre(local, local);
  }

  private peindre(a: { x: number; y: number }, b: { x: number; y: number }): void {
    if (!this.trait) return;
    const o = this.trait.obj;
    const m = meta(o);
    const ctx = ctx2d(m.source!);
    const echelle = (Math.abs(o.scaleX) + Math.abs(o.scaleY)) / 2 || 1;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, this.taillePinceau / echelle);
    ctx.globalCompositeOperation = this.trait.gomme ? 'destination-out' : 'source-over';
    ctx.globalAlpha = this.trait.gomme ? 1 : this.opacitePinceau;
    ctx.strokeStyle = this.couleur;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x + 0.01, b.y);
    ctx.stroke();
    ctx.restore();
    if (!this.trait.img) {
      this.trait.img = requestAnimationFrame(() => {
        if (!this.trait) return;
        this.trait.img = 0;
        const neutre = !m.reglages || Object.values(m.reglages).every((v) => !v);
        if (neutre && o.getElement() === m.source) o.dirty = true;
        else rafraichirImage(o);
        this.canvas.requestRenderAll();
      });
    }
  }

  private continuerTrait(p: Point): void {
    if (!this.trait) return;
    const local = this.pointLocal(this.trait.obj, p);
    this.peindre(this.trait.dernier, local);
    this.trait.dernier = local;
    this.dessinerCurseur();
  }

  private finirTrait(): void {
    if (!this.trait) return;
    const o = this.trait.obj;
    cancelAnimationFrame(this.trait.img);
    this.trait = null;
    const m = meta(o);
    m.version = (m.version ?? 0) + 1;
    rafraichirImage(o);
    this.canvas.requestRenderAll();
    this.valider(true);
  }

  private dessinerCurseur(): void {
    const ctx = this.canvas.contextTop;
    this.canvas.clearContext(ctx);
    if (!this.pointeur) return;
    const v = this.canvas.viewportTransform;
    const r = this.canvas.getRetinaScaling();
    ctx.save();
    ctx.setTransform(r, 0, 0, r, 0, 0);
    const x = this.pointeur.x * v[0] + v[4];
    const y = this.pointeur.y * v[3] + v[5];
    const rayon = Math.max(1, (this.taillePinceau * v[0]) / 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.beginPath();
    ctx.arc(x, y, rayon + 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(x, y, rayon, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Baguette magique : efface la zone de couleur proche du clic.
  private baguette(p: Point): void {
    const o = this.imageSous(p);
    if (!o) {
      this.message(t('La baguette efface une zone de couleur d’un calque d’image : clique sur une image.'));
      return;
    }
    const m = meta(o);
    const src = m.source!;
    const { x, y } = this.pointLocal(o, p);
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= src.width || py >= src.height) return;
    const ctx = ctx2d(src);
    const im = ctx.getImageData(0, 0, src.width, src.height);
    const d = im.data;
    const W = src.width;
    const i0 = (py * W + px) * 4;
    const [r0, g0, b0, a0] = [d[i0], d[i0 + 1], d[i0 + 2], d[i0 + 3]];
    if (a0 === 0) return;
    const seuil = (this.tolerance / 100) * 441.7;
    const proche = (i: number) => d[i + 3] > 0 && Math.hypot(d[i] - r0, d[i + 1] - g0, d[i + 2] - b0, (d[i + 3] - a0) / 2) <= seuil;
    let n = 0;
    if (this.contigu) {
      const vu = new Uint8Array(W * src.height);
      const pile = [py * W + px];
      vu[pile[0]] = 1;
      while (pile.length) {
        const k = pile.pop()!;
        if (!proche(k * 4)) continue;
        d[k * 4 + 3] = 0;
        n++;
        const kx = k % W;
        for (const v of [kx > 0 ? k - 1 : -1, kx < W - 1 ? k + 1 : -1, k - W, k + W]) {
          if (v >= 0 && v < vu.length && !vu[v]) {
            vu[v] = 1;
            pile.push(v);
          }
        }
      }
    } else {
      for (let i = 0; i < d.length; i += 4) {
        if (proche(i)) {
          d[i + 3] = 0;
          n++;
        }
      }
    }
    ctx.putImageData(im, 0, 0);
    m.version = (m.version ?? 0) + 1;
    rafraichirImage(o);
    this.canvas.requestRenderAll();
    if (n) this.valider(true);
  }

  private pipette(e: MouseEvent): void {
    const r = this.host.getBoundingClientRect();
    const k = this.canvas.getRetinaScaling();
    const px = this.canvas.getContext().getImageData(Math.floor((e.clientX - r.left) * k), Math.floor((e.clientY - r.top) * k), 1, 1).data;
    if (px[3] === 0) return;
    const hex = `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    this.couleur = hex;
    this.onCouleur(hex);
    this.setOutil('selection');
  }

  // ---------- Repères magnétiques ----------

  private magnetiser(o: FabricObject | undefined): void {
    if (o?.group) return; // calque dans un groupe ouvert : pas de repères (coordonnées du groupe)
    if (!o || this.cadre === o) {
      if (o && this.cadre === o) this.lignesGuides = [];
      return;
    }
    const seuil = 6 / this.zoom;
    const exclus = new Set<FabricObject>([o, ...(o instanceof ActiveSelection ? o.getObjects() : [])]);
    const xs = [0, this.largeur / 2, this.largeur];
    const ys = [0, this.hauteur / 2, this.hauteur];
    for (const a of this.objets()) {
      if (exclus.has(a) || a.visible === false) continue;
      const b = a.getBoundingRect();
      xs.push(b.left, b.left + b.width / 2, b.left + b.width);
      ys.push(b.top, b.top + b.height / 2, b.top + b.height);
    }
    const b = o.getBoundingRect();
    const mesX = [b.left, b.left + b.width / 2, b.left + b.width];
    const mesY = [b.top, b.top + b.height / 2, b.top + b.height];
    const meilleur = (mes: number[], cibles: number[]) => {
      let best: { d: number; v: number } | null = null;
      for (const m of mes) for (const c of cibles) if (Math.abs(c - m) <= seuil && (!best || Math.abs(c - m) < Math.abs(best.d))) best = { d: c - m, v: c };
      return best;
    };
    const bx = meilleur(mesX, xs);
    const by = meilleur(mesY, ys);
    this.lignesGuides = [];
    if (bx) {
      o.set({ left: o.left + bx.d });
      this.lignesGuides.push({ x1: bx.v, y1: -1e5, x2: bx.v, y2: 1e5 });
    }
    if (by) {
      o.set({ top: o.top + by.d });
      this.lignesGuides.push({ x1: -1e5, y1: by.v, x2: 1e5, y2: by.v });
    }
    o.setCoords();
  }

  // ---------- Dessins par-dessus (guides, 9-slice, recadrage) ----------

  private ligneSliceProche(p: Point): keyof Slice | null {
    if (!this.slice) return null;
    const s = this.slice;
    const t = 8 / this.zoom;
    const cand: [keyof Slice, number][] = [
      ['g', Math.abs(p.x - s.g)],
      ['d', Math.abs(p.x - (this.largeur - s.d))],
      ['h', Math.abs(p.y - s.h)],
      ['b', Math.abs(p.y - (this.hauteur - s.b))],
    ];
    cand.sort((a, b) => a[1] - b[1]);
    return cand[0][1] <= t ? cand[0][0] : null;
  }

  private dessinerDessus(ctx: CanvasRenderingContext2D): void {
    const v = this.canvas.viewportTransform;
    const r = this.canvas.getRetinaScaling();
    const X = (x: number) => x * v[0] + v[4];
    const Y = (y: number) => y * v[3] + v[5];
    const L = this.largeur;
    const H = this.hauteur;
    ctx.save();
    ctx.setTransform(r, 0, 0, r, 0, 0);
    // bord de la toile
    ctx.strokeStyle = 'rgba(244,239,230,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(X(0)) - 0.5, Math.round(Y(0)) - 0.5, L * v[0] + 1, H * v[3] + 1);
    // groupe ouvert (double-clic) : cadre en pointillés
    for (const g of this.groupesOuverts) {
      const b = g.getBoundingRect();
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(X(b.left)) - 0.5, Math.round(Y(b.top)) - 0.5, b.width * v[0] + 1, b.height * v[3] + 1);
      ctx.restore();
    }
    // guides de lisibilité
    if (this.guide) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(X(0), Y(0), L * v[0], H * v[3]);
      if (this.guide === 'cercle') ctx.arc(X(L / 2), Y(H / 2), (Math.min(L, H) / 2) * v[0], 0, Math.PI * 2, true);
      else if (this.guide === 'arrondi') ctx.roundRect(X(0), Y(0), L * v[0], H * v[3], Math.min(L, H) * 0.18 * v[0]);
      else ctx.rect(X(L * 0.1), Y(H * 0.1), L * 0.8 * v[0], H * 0.8 * v[3]);
      ctx.fillStyle = 'rgba(10,9,8,0.55)';
      ctx.fill('evenodd');
      ctx.restore();
    }
    // 9-slice
    if (this.modeSlice && this.slice) {
      const s = this.slice;
      ctx.strokeStyle = '#ff5c5c';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (const x of [s.g, L - s.d]) {
        ctx.moveTo(X(x), Y(0) - 10);
        ctx.lineTo(X(x), Y(H) + 10);
      }
      for (const y of [s.h, H - s.b]) {
        ctx.moveTo(X(0) - 10, Y(y));
        ctx.lineTo(X(L) + 10, Y(y));
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,92,92,0.08)';
      ctx.fillRect(X(s.g), Y(s.h), (L - s.g - s.d) * v[0], (H - s.h - s.b) * v[3]);
    }
    // recadrage : on assombrit ce qui sera coupé
    if (this.cadre) {
      const b = this.cadre.getBoundingRect();
      ctx.beginPath();
      ctx.rect(X(0), Y(0), L * v[0], H * v[3]);
      ctx.rect(X(b.left), Y(b.top), b.width * v[0], b.height * v[3]);
      ctx.fillStyle = 'rgba(10,9,8,0.6)';
      ctx.fill('evenodd');
      ctx.fillStyle = '#f4efe6';
      ctx.font = '12px system-ui';
      ctx.fillText(`${Math.round(b.width)} × ${Math.round(b.height)}`, X(b.left) + 6, Y(b.top) - 6);
    }
    // repères magnétiques
    if (this.lignesGuides.length) {
      ctx.strokeStyle = '#ff4fd8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const l of this.lignesGuides) {
        ctx.moveTo(X(l.x1), Y(l.y1));
        ctx.lineTo(X(l.x2), Y(l.y2));
      }
      ctx.stroke();
    }
    ctx.restore();
  }
}
