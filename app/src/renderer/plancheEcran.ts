/**
 * Outil voir_ecran des agents : l'interface dessine l'écran (`.model.json`) dans un ou plusieurs appareils simulés,
 * avec le même moteur que l'onglet d'aperçu, et renvoie une image JPEG + l'examen (points à vérifier).
 */
import type { DemandeRenduApercu, ResultatPlancheAnimation } from '../shared/api';
import {
  APPAREILS,
  appareilParDefaut,
  bordAppareil,
  chargerImages,
  chargerPolices,
  dessinerEcran,
  imagesDe,
  lireEcran,
  type Appareil,
  type GenreAppareil,
  type NoeudUi,
} from './ecranRoblox';
import { aDesReglages, cheminDe, reglagesDe, trouverCible } from './interactionsEcran';

const LARGEUR = 960;

function appareilsDemandes(liste: unknown): Appareil[] {
  const ids = Array.isArray(liste) && liste.length ? liste.map(String) : ['telephone', 'ordinateur'];
  const r: Appareil[] = [];
  for (const id of ids.slice(0, 4)) {
    const a = APPAREILS.find((x) => x.id === id) ?? (['ordinateur', 'telephone', 'tablette'].includes(id) ? appareilParDefaut(id as GenreAppareil) : undefined);
    if (a && !r.includes(a)) r.push(a);
  }
  return r.length ? r : [appareilParDefaut('telephone')];
}

/** Visibilité forcée par nom d'objet (ex. montrer la boutique cachée par défaut). */
function forcesParNom(racine: NoeudUi, afficher: unknown, cacher: unknown): Map<string, boolean> {
  const m = new Map<string, boolean>();
  const oui = new Set(Array.isArray(afficher) ? afficher.map(String) : []);
  const non = new Set(Array.isArray(cacher) ? cacher.map(String) : []);
  const parcourir = (n: NoeudUi, chemin: NoeudUi[]) => {
    if (oui.has(n.nom)) for (const x of [...chemin, n]) m.set(x.id, true); // les parents aussi, sinon rien ne se voit
    if (non.has(n.nom)) m.set(n.id, false);
    n.enfants.forEach((e) => parcourir(e, [...chemin, n]));
  };
  parcourir(racine, []);
  return m;
}

export async function rendrePlancheEcran(d: DemandeRenduApercu): Promise<ResultatPlancheAnimation> {
  const res = lireEcran(d.texte, d.fichier);
  if ('erreur' in res) return { texte: `Écran illisible : ${res.erreur}`, erreur: true };
  const racine = res.racine;
  await chargerPolices(racine);
  const images = new Map<string, CanvasImageSource | null>();
  await chargerImages(imagesDe(racine), d.projet, images);
  const appareils = appareilsDemandes(d.options.appareils);
  const forces = forcesParNom(racine, d.options.afficher, d.options.cacher);
  const tactile = d.options.tactile !== false;

  // Une rangée par appareil, chacune à la même largeur d'image.
  const rangs = appareils.map((a) => {
    const bord = bordAppareil(a, true);
    const lw = a.l + bord * 2;
    const lh = a.h + bord * 2;
    const f = LARGEUR / lw;
    const cv = document.createElement('canvas');
    cv.width = Math.round(lw * f);
    cv.height = Math.round(lh * f);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(f, 0, 0, f, 0, 0);
    const r = dessinerEcran(ctx, racine, {
      appareil: a,
      images,
      forces,
      tactile,
      barre: true,
      fond: d.options.fond === 'gris' || d.options.fond === 'clair' ? d.options.fond : 'jeu',
    });
    return { a, cv, r };
  });
  const titre = 26;
  const total = rangs.reduce((s, x) => s + x.cv.height + titre + 10, 10);
  const planche = document.createElement('canvas');
  planche.width = LARGEUR + 20;
  planche.height = total;
  const p = planche.getContext('2d')!;
  p.fillStyle = '#1b1814';
  p.fillRect(0, 0, planche.width, planche.height);
  let y = 10;
  for (const { a, cv, r } of rangs) {
    p.fillStyle = '#ede6dc';
    p.font = '600 15px "Segoe UI", sans-serif';
    p.fillText(
      `${a.nom} — ${a.l}×${a.h} pt${r.problemes.filter((x) => x.genre !== 'police').length ? ` — ${r.problemes.filter((x) => x.genre !== 'police').length} point(s) à vérifier` : ''}`,
      12,
      y + 18,
    );
    y += titre;
    p.drawImage(cv, 10, y);
    y += cv.height + 10;
  }

  const lignes: string[] = [
    `Écran « ${racine.nom} » dessiné par Lupo (rendu approché de Roblox ; joystick, bouton de saut et barre de Roblox ajoutés pour juger ce qu'ils cachent).`,
  ];
  const calques = rangs[0].r.calques;
  if (calques.length)
    lignes.push(`Calques : ${calques.map((c) => `${c.nom}${c.visible ? '' : ' (caché)'}`).join(', ')}. Pour montrer une partie cachée : option afficher.`);
  for (const { a, r } of rangs) {
    const pb = r.problemes.filter((x) => x.genre !== 'police');
    lignes.push(`\n${a.nom} (${a.l}×${a.h} pt${a.sur.g ? `, encoche ${a.sur.g} pt de chaque côté` : ''}) : ${pb.length ? '' : 'rien à signaler.'}`);
    for (const x of pb.slice(0, 25)) lignes.push(`- ${x.texte}`);
    if (pb.length > 25) lignes.push(`- … et ${pb.length - 25} autre(s).`);
  }
  // Ce que font les boutons (attributs Lupo*) : vérifié comme dans l'aperçu interactif.
  const boutons: string[] = [];
  const sansReglage: string[] = [];
  const voir = (n: NoeudUi) => {
    if (n.classe === 'TextButton' || n.classe === 'ImageButton') {
      if (!aDesReglages(n)) sansReglage.push(n.nom);
      else {
        const r = reglagesDe(n);
        const morceaux: string[] = [];
        if (r.son) morceaux.push(`son ${r.son}`);
        if (r.anim !== 'aucune') morceaux.push(`clic ${r.anim}${r.force !== 1 ? ` ×${r.force}` : ''}`);
        if (r.survol !== 'aucune') morceaux.push(`survol ${r.survol}`);
        for (const [k, v] of [
          ['ouvre', r.ouvre],
          ['ferme', r.ferme],
        ] as const)
          if (v) morceaux.push(`${k} ${v}${trouverCible(racine, v, n) ? '' : ' ⚠ INTROUVABLE'}`);
        boutons.push(`- ${cheminDe(n)} : ${morceaux.join(', ') || 'rien'}`);
      }
    }
    n.enfants.forEach(voir);
  };
  voir(racine);
  if (boutons.length || sansReglage.length) {
    lignes.push('\nBoutons (attributs Lupo*, joués dans l’aperçu interactif) :');
    lignes.push(...boutons);
    if (sansReglage.length) lignes.push(`- Sans son ni animation : ${sansReglage.join(', ')}.`);
  }
  const polices = rangs[0].r.problemes.filter((x) => x.genre === 'police');
  if (polices.length) lignes.push(`\nPolices approchées dans l'aperçu : ${polices.map((x) => x.objet).join(', ')} (normal, rien à corriger).`);
  return { texte: lignes.join('\n'), image: planche.toDataURL('image/jpeg', 0.86).split(',')[1] };
}
