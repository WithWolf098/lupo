/**
 * Outil voir_animation_ui des agents : l'écran (`.model.json`) est joué avec ses animations LupoClips (même moteur que
 * l'aperçu et le jeu) et photographié à plusieurs instants (planche numérotée), avec des mesures : durée de chaque clip,
 * boucle qui saute, ressort pas posé, objet qui sort de l'écran, erreurs de format.
 */
import type { Ease, Piste } from '../shared/moteurAnim';
import type { DemandeRenduApercu, ResultatPlancheAnimation } from '../shared/api';
import { MOTEUR_JS } from '../shared/moteurAnimJs';
import { avancerAnim, ecranAnime, evenementAnim, lireAnimations } from './animEcran';
import { APPAREILS, appareilParDefaut, bordAppareil, chargerImages, chargerPolices, dessinerEcran, imagesDe, lireEcran, type GenreAppareil, type NoeudUi } from './ecranRoblox';
import { cheminDe } from './interactionsEcran';

const LARGEUR_CASE = 520;
const PAS = 1 / 60;
const virgule = (n: number, d = 2) => n.toFixed(d).replace('.', ',');

/** Objet par nom ou chemin (« Carte/Acheter »). */
function trouver(racine: NoeudUi, cible: string): NoeudUi | undefined {
  const tous: NoeudUi[] = [];
  const parcourir = (n: NoeudUi) => {
    tous.push(n);
    n.enfants.forEach(parcourir);
  };
  parcourir(racine);
  return tous.find((n) => cheminDe(n) === cible) ?? tous.find((n) => n.nom === cible.split('/').pop());
}

/** La courbe d'un segment ressort a-t-elle fini de bouger à la fin du segment ? */
function ressortPose(e: Ease, duree: number): boolean {
  return Math.abs(1 - MOTEUR_JS.courbe(e, 1, duree)) < 0.02;
}

/** Une boucle sans aller-retour qui ne revient pas à sa valeur de départ « saute » à chaque tour. */
function sautDeBoucle(p: Piste): string | undefined {
  const a = MOTEUR_JS.valeurA(p, 0).nombres;
  const b = MOTEUR_JS.valeurA(p, p.cles[p.cles.length - 1].t).nombres;
  if (!a || !b) return undefined;
  const ecart = a.map((x, i) => Math.abs(x - b[i]));
  const rotation = /Rotation$/.test(p.prop);
  // Reflet (UIGradient.Offset) qui part et arrive hors de l'objet (±1) : invisible aux deux bouts, pas de saut.
  const horsObjet = (v: number[]) => v.some((x) => Math.abs(x) >= 1 - 1e-6);
  const reflet = /UIGradient\.Offset$/.test(p.prop) && horsObjet(a) && horsObjet(b);
  const ok = reflet || ecart.every((e) => e < 1e-3 || (rotation && Math.abs(e % 360) < 1e-3));
  return ok ? undefined : `${p.prop} vaut [${a.map((x) => virgule(x)).join(', ')}] au début et [${b.map((x) => virgule(x)).join(', ')}] à la fin`;
}

export async function rendrePlancheAnimUi(d: DemandeRenduApercu): Promise<ResultatPlancheAnimation> {
  const res = lireEcran(d.texte, d.fichier);
  if ('erreur' in res) return { texte: `Écran illisible : ${res.erreur}`, erreur: true };
  const racine = res.racine;
  await chargerPolices(racine);
  const images = new Map<string, CanvasImageSource | null>();
  await chargerImages(imagesDe(racine), d.projet, images);
  const anim = lireAnimations(racine);
  const o = d.options;
  const id = typeof o.appareil === 'string' ? o.appareil : 'telephone';
  const appareil =
    APPAREILS.find((x) => x.id === id) ?? (['ordinateur', 'telephone', 'tablette'].includes(id) ? appareilParDefaut(id as GenreAppareil) : appareilParDefaut('telephone'));

  // Événement demandé (survol / clic d'un objet à un instant donné).
  const evenement = typeof o.survol === 'string' ? { ev: 'entre', cible: o.survol } : typeof o.clic === 'string' ? { ev: 'clic', cible: o.clic } : undefined;
  const instantEv = typeof o.a === 'number' && o.a >= 0 ? o.a : 0;
  let porteurEv: NoeudUi | undefined;
  if (evenement) {
    const n = trouver(racine, evenement.cible);
    for (let x = n; x; x = x.parent) if (anim.porteurs.has(x.id)) porteurEv = porteurEv ?? x;
    if (!n) return { texte: `Objet « ${evenement.cible} » introuvable dans l'écran.`, erreur: true };
    if (!porteurEv) return { texte: `« ${evenement.cible} » n'a pas d'animation (ni ses parents) : rien à déclencher.`, erreur: true };
  }

  // Durée montrée : la fin du plus long clip fini (+ l'instant de l'événement), sinon 2 cycles du plus long, 4 s au plus.
  let fin = 0;
  let cycle = 0;
  for (const b of anim.branches) {
    const t = MOTEUR_JS.dureeTotale(b.clip, b.nbCibles);
    if (t >= 0) fin = Math.max(fin, t + (b.clip.quand === 'survol' || b.clip.quand === 'clic' ? instantEv : 0));
    else cycle = Math.max(cycle, b.clip.delai + 2 * (b.clip.duree + b.clip.pause));
  }
  const duree = typeof o.duree === 'number' && o.duree > 0 ? Math.min(20, o.duree) : Math.min(8, Math.max(fin, cycle, 1));
  const nb = Math.max(2, Math.min(12, Math.round(typeof o.images === 'number' ? o.images : 8)));
  const temps = Array.isArray(o.temps) && o.temps.length ? (o.temps as unknown[]).map(Number).filter((x) => x >= 0).slice(0, 12).sort((x, y) => x - y) : Array.from({ length: nb }, (_, i) => (duree * i) / (nb - 1));

  // Lecture image par image (pas de 1/60 s, comme le jeu) : tout ce qui est visible démarre à t = 0.
  for (const p of anim.porteurs) evenementAnim(anim, p, 'montre');
  const bord = bordAppareil(appareil, true);
  const lw = appareil.l + bord * 2;
  const lh = appareil.h + bord * 2;
  const f = LARGEUR_CASE / lw;
  const cases: { t: number; cv: HTMLCanvasElement }[] = [];
  const horsEcran = new Map<string, number>();
  let t = 0;
  let evFait = !evenement;
  for (const cible of temps) {
    while (t + PAS / 2 < cible) {
      if (!evFait && t + PAS / 2 >= instantEv && porteurEv && evenement) {
        evenementAnim(anim, porteurEv.id, evenement.ev);
        evFait = true;
      }
      avancerAnim(anim, PAS);
      t += PAS;
    }
    if (!evFait && t + PAS / 2 >= instantEv && porteurEv && evenement) {
      evenementAnim(anim, porteurEv.id, evenement.ev);
      evFait = true;
    }
    const cv = document.createElement('canvas');
    cv.width = Math.round(lw * f);
    cv.height = Math.round(lh * f);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(f, 0, 0, f, 0, 0);
    const r = dessinerEcran(ctx, ecranAnime(racine, anim), { appareil, images, tactile: false, barre: false, fond: 'jeu' });
    for (const pb of r.problemes) if (pb.genre === 'hors_ecran' && !horsEcran.has(pb.objet)) horsEcran.set(pb.objet, cible);
    cases.push({ t: cible, cv });
  }

  // Planche : 3 colonnes (2 si peu d'images), chaque case numérotée avec son temps.
  const cols = cases.length <= 4 ? 2 : 3;
  const lignesP = Math.ceil(cases.length / cols);
  const ch = cases[0].cv.height;
  const planche = document.createElement('canvas');
  planche.width = cols * LARGEUR_CASE + (cols + 1) * 8;
  planche.height = lignesP * (ch + 8) + 8;
  const p = planche.getContext('2d')!;
  p.fillStyle = '#1b1814';
  p.fillRect(0, 0, planche.width, planche.height);
  cases.forEach((c, i) => {
    const x = 8 + (i % cols) * (LARGEUR_CASE + 8);
    const y = 8 + Math.floor(i / cols) * (ch + 8);
    p.drawImage(c.cv, x, y);
    const etiquette = `${i + 1} · ${virgule(c.t)} s`;
    p.font = '600 15px "Segoe UI", sans-serif';
    p.fillStyle = '#000a';
    p.fillRect(x + 6, y + 6, p.measureText(etiquette).width + 12, 22);
    p.fillStyle = '#ede6dc';
    p.fillText(etiquette, x + 12, y + 22);
  });

  // Mesures.
  const lignes: string[] = [
    `Écran « ${racine.nom} » joué avec ses animations (${appareil.nom}, même moteur que le jeu) : ${cases.length} images, numérotées de gauche à droite puis de haut en bas (${cases.map((c, i) => `${i + 1} = ${virgule(c.t)} s`).join(', ')}).`,
  ];
  if (evenement) lignes.push(`${evenement.ev === 'entre' ? 'Survol' : 'Clic'} de « ${evenement.cible} » à ${virgule(instantEv)} s.`);
  if (!anim.branches.length) lignes.push('Aucune animation (attribut LupoClips) dans cet écran : rien ne bouge. Pose-en avec animer_ui.');
  const alertes: string[] = [...anim.erreurs];
  for (const b of anim.branches) {
    const c = b.clip;
    const total = MOTEUR_JS.dureeTotale(c, b.nbCibles);
    lignes.push(
      `- ${cheminDe(b.porteur) || racine.nom} · ${c.nom} : ${c.quand}${c.delai ? ` après ${virgule(c.delai)} s` : ''}, ${total < 0 ? `cycle de ${virgule(c.duree + c.pause)} s, sans fin` : `${virgule(total)} s`}${b.nbCibles > 1 ? `, ${b.nbCibles} objets` : ''}${c.quand === 'survol' || c.quand === 'clic' ? (evenement ? '' : ' (pas déclenché sur la planche : options survol / clic)') : ''}`,
    );
    for (const pi of c.pistes) {
      if (c.repete < 0 && !c.allerRetour) {
        const saut = sautDeBoucle(pi);
        if (saut) alertes.push(`${c.nom} : la boucle SAUTE à chaque tour (${saut}). Mets la même valeur au début et à la fin, ou allerRetour: true.`);
      }
      pi.cles.forEach((k, i) => {
        if (i > 0 && k.ease.style === 'Ressort' && !ressortPose(k.ease, k.t - pi.cles[i - 1].t))
          alertes.push(`${c.nom} (${pi.prop}) : le ressort bouge encore à ${virgule(k.t)} s (saut à la fin) : allonge le segment ou augmente fréquence / amortissement.`);
      });
    }
  }
  for (const [objet, quand] of horsEcran) alertes.push(`« ${objet} » sort de l'écran (vers ${virgule(quand)} s).`);
  if (alertes.length) lignes.push('\nÀ vérifier :', ...alertes.map((x) => `- ${x}`));
  else if (anim.branches.length) lignes.push('\nMesures : rien à signaler (boucles raccordées, ressorts posés, rien ne sort de l’écran).');
  return { texte: lignes.join('\n'), image: planche.toDataURL('image/jpeg', 0.86).split(',')[1] };
}
