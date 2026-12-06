import { ipcMain } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CreationSon, RefSonLocal, SonFreesound, DemandeCreation, OptionsEnvoiRoblox, ReglagesModele, ReponseAsset, SourceModele } from '../shared/api';
import { insererDansStudio, listerStudios } from './studio';
import { etatStudio } from './pluginStudio';
import { type OptionsCapture, capturerStudio } from './captureStudio';
import { arbreStudio, codeStudio, logsStudio, playtestStudio, verifierMapStudio } from './outilsStudio';
import { bilanJeu } from './bilanJeu';
import { RELEVE_STUDIO, controlerPublication } from './controlePublication';
import { etatReservation } from './reservationStudio';
import { arreterSynchro, choisirPlaceStudio, demarrerSynchro, etatSynchro, lierStudio, rafraichirPlaces, renvoyerSynchro } from './synchroCode';
import { activerPlaces, ajouterPlace, definirDepart, infosPlaces, lirePlaces, placesDuJeu, relierPlace, retirerPlace } from './placesProjet';
import { accesDuJeu, publicationsDesPlaces, lireCarteRoblox, lireJeu, oublierJeu, recupererCarte, relierJeu } from './placeRoblox';
import { definirBadgeJeuRelie, definirJeuRelie, etatJeuxRelies, propagerJeuxRelies, rafraichirDepart } from './jeuxRelies';
import { apercuRestauration, changementsVersion, contenuVersion, creerVersion, listerVersions, restaurerVersion } from './versions';
import { listerAssetsProjet, publierAsset, repondreAsset, restaurerAsset, supprimerAssetProjet } from './assets';
import { cleRobloxCompte, lireReglagesFichier } from './reglages';
import {
  ajouterFreesound,
  apercuFreesound,
  chercherFreesound,
  chercherSonsRoblox,
  choisirSonPc,
  creerSonBibli,
  ecrireSons,
  envoyerSonPc,
  etatSons,
  lireSonLocal,
  preparerSons,
  sonRoblox,
  usagesSons,
} from './sons';
import {
  apercu,
  ecrireReglagesModele,
  envoyerVersRoblox,
  fichierModele,
  imageRoblox,
  infosEnvoiRoblox,
  mettreAnimationEnJeu,
  reglagesModele,
  textureStudio,
} from './modeles3d';
import { clesGenerationReglages, creations, creerAssetManuel } from './creerAsset';
import { surveillerApresPublication } from './ipcErreurs';
import { garderRecette, imageRecette, listerRecettes, modifierRecette, preparerRecette, supprimerRecette } from './recettes';
import { TYPES_IMAGE, choisirSortie, cleProjet, dansProjet, envoyer, etat, projetOuvert } from './etat';

export function brancherIpcJeu(): void {
  const h = ipcMain.handle.bind(ipcMain);

  // Aperçu 3D
  h('apercu:modele', (_e, source: SourceModele, scene?: string) => apercu(source, scene));
  h('apercu:ouvrirBlender', (_e, source: SourceModele) => etat.blender.ouvrir(fichierModele(source).fichier));
  h('apercu:roblox', (_e, source: SourceModele, scene: string | undefined, options: OptionsEnvoiRoblox) => envoyerVersRoblox(source, scene, options));
  h('apercu:roblox-infos', (_e, source: SourceModele, scene?: string) => infosEnvoiRoblox(source, scene));
  h('modele:reglages', (_e, source: SourceModele, scene?: string) => {
    const r = reglagesModele(source, scene);
    delete r.reglages.osMonde; // recalculé par l'interface à chaque écriture
    return r;
  });
  h('modele:ecrireReglages', (_e, source: SourceModele, scene: string | undefined, r: ReglagesModele) => ecrireReglagesModele(source, scene, r));
  h('modele:exporter', async (_e, source: SourceModele, nom: string, extension: string, base64: string) => {
    const { fichier } = fichierModele(source);
    const ext = String(extension)
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase();
    if (!['png', 'glb'].includes(ext)) throw new Error('Format d’export inconnu.');
    const propre =
      String(nom)
        .replace(/[<>:"/\\|?*]/g, '')
        .trim() || 'modele';
    const sortie = await choisirSortie(path.join(path.dirname(fichier), `${propre}.${ext}`), ext);
    if (!sortie) return null;
    fs.writeFileSync(sortie, Buffer.from(String(base64), 'base64'));
    return sortie;
  });
  h('animation:infos', () => {
    const g = lireReglagesFichier().robloxGroupe;
    return { cleDefinie: !!cleRobloxCompte(), groupe: g && { id: g.id, nom: g.nom } };
  });
  h('apercu:textureStudio', (_e, adresse: string) => textureStudio(String(adresse)));
  h('apercu:imageRoblox', (_e, chemin: string, id: string) => imageRoblox(projetOuvert(chemin), String(id)));
  h('animation:mettreEnJeu', (_e, chemin: string, donnees: unknown, empreinte: string, pourGroupe: boolean) =>
    mettreAnimationEnJeu(chemin, donnees, empreinte, !!pourGroupe),
  );
  h('studio:etat', () => etatStudio());
  h('studio:reservation', (_e, chemin: string) => etatReservation(projetOuvert(chemin)));
  h('studio:liste', () => listerStudios());
  // Capture de la vue de Studio (mêmes options que l'outil des agents) ; renvoie le chemin de l'image.
  h('studio:capture', async (_e, chemin: string, o: OptionsCapture) => {
    const projet = projetOuvert(chemin);
    const r = await capturerStudio(projet, o ?? {}, path.join(projet, '.logiciel', 'captures'));
    return { fichier: r.fichier, texte: r.texte };
  });
  // Outils Studio des agents (arbre, logs, code, playtest), appelables depuis l'interface pour les tests.
  h('studio:outil', async (_e, chemin: string, nom: string, o: Record<string, unknown>) => {
    const projet = projetOuvert(chemin);
    switch (nom) {
      case 'arbre':
        return arbreStudio(projet, o ?? {});
      case 'logs':
        return logsStudio(projet, o ?? {});
      case 'code':
        return codeStudio(projet, String(o?.code ?? ''), Number(o?.delai) || undefined, typeof o?.place === 'string' ? o.place : undefined);
      case 'playtest':
        return (await playtestStudio(projet, o ?? {})).texte;
      case 'verifier_map':
        return verifierMapStudio(projet, o ?? {});
    }
    throw new Error(`Outil Studio inconnu : ${nom}`);
  });
  h('jeu:bilan', (_e, chemin: string) => bilanJeu(projetOuvert(chemin)));
  // Onglet Assets
  h('assets:liste', (_e, chemin: string) => listerAssetsProjet(projetOuvert(chemin)));
  h('assets:repondre', (_e, chemin: string, id: string, n: number, r: ReponseAsset) => repondreAsset(projetOuvert(chemin), String(id), Number(n), r));
  h('assets:publier', (_e, chemin: string, id: string) => publierAsset(projetOuvert(chemin), String(id)));
  h('assets:restaurer', (_e, chemin: string, id: string, n: number) => restaurerAsset(projetOuvert(chemin), String(id), Number(n)));
  h('assets:supprimer', (_e, chemin: string, id: string) => {
    const projet = projetOuvert(chemin);
    creations.get(`${cleProjet(projet)}|${id}`)?.abort();
    supprimerAssetProjet(projet, String(id));
  });
  h('assets:outilsCreation', async () => {
    const c = clesGenerationReglages();
    return {
      meshy: !!c.meshy,
      elevenlabs: !!c.elevenlabs,
      openai: !!c.openai,
      gemini: !!c.gemini,
      chatgpt: !!c.chatgpt,
      blender: !!etat.blender && !!(await etat.blender.chemin()),
    };
  });
  h('assets:creer', (_e, chemin: string, d: DemandeCreation) => creerAssetManuel(projetOuvert(chemin), d));
  // Recettes (communes à tous les projets)
  h('recettes:liste', () => listerRecettes());
  h('recettes:preparer', (_e, chemin: string, asset: string, n: number) => preparerRecette(projetOuvert(chemin), String(asset), Number(n)));
  h('recettes:garder', (_e, chemin: string, asset: string, n: number, r: { nom: string; prompt: string }) =>
    garderRecette(projetOuvert(chemin), String(asset), Number(n), { nom: String(r?.nom ?? ''), prompt: String(r?.prompt ?? '') }),
  );
  h('recettes:modifier', (_e, id: string, r: { nom?: string; prompt?: string }) => modifierRecette(String(id), r ?? {}));
  h('recettes:supprimer', (_e, id: string) => supprimerRecette(String(id)));
  h('recettes:image', (_e, id: string) => imageRecette(String(id)));
  // Onglet Sons
  h('sons:etat', (_e, chemin: string) => etatSons(projetOuvert(chemin)));
  h('sons:ecrire', (_e, chemin: string, sons: unknown) => ecrireSons(projetOuvert(chemin), sons));
  h('sons:preparer', (_e, chemin: string) => preparerSons(projetOuvert(chemin)));
  h('sons:usages', (_e, chemin: string, noms: unknown) => usagesSons(projetOuvert(chemin), Array.isArray(noms) ? noms.map(String) : []));
  h('sons:roblox', (_e, id: string) => sonRoblox(String(id)));
  h('sons:chercher', (_e, texte: string, page?: string) => chercherSonsRoblox(String(texte ?? ''), page ? String(page) : undefined));
  h('sons:envoyerPc', () => envoyerSonPc((t) => envoyer('sons:etape', t)));
  h('sons:choisirPc', () => choisirSonPc());
  h('sons:lireLocal', (_e, ref: RefSonLocal) => lireSonLocal(ref));
  h('sons:freesound', (_e, texte: string, page?: number) => chercherFreesound(String(texte ?? ''), Number(page) || 1));
  h('sons:freesoundApercu', (_e, id: number, url: string) => apercuFreesound(Number(id), String(url)));
  h('sons:creerBibli', (_e, d: CreationSon) => creerSonBibli(d));
  h('sons:ajouterFreesound', (_e, s: SonFreesound) => ajouterFreesound(s));
  h('assets:annulerCreation', (_e, chemin: string, id: string) => {
    creations.get(`${cleProjet(projetOuvert(chemin))}|${id}`)?.abort();
  });
  h('assets:media', (_e, chemin: string, relatif: string) => {
    const projet = projetOuvert(chemin);
    const f = dansProjet(path.join(projet, ...String(relatif).split('/')));
    const type = { ...TYPES_IMAGE, '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac' }[path.extname(f).toLowerCase()];
    if (!type || !fs.existsSync(f) || fs.statSync(f).size > 25 * 1024 * 1024) return null;
    return `data:${type};base64,${fs.readFileSync(f).toString('base64')}`;
  });
  h('synchro:etat', (_e, chemin: string) => etatSynchro(projetOuvert(chemin)));
  h('synchro:demarrer', (_e, chemin: string) => demarrerSynchro(projetOuvert(chemin)));
  h('synchro:arreter', (_e, chemin: string) => arreterSynchro(projetOuvert(chemin)));
  h('synchro:lier', (_e, chemin: string, session: string, lier: boolean, forcer?: boolean) =>
    lierStudio(projetOuvert(chemin), String(session), lier === true, forcer === true),
  );
  h('synchro:renvoyer', (_e, chemin: string) => renvoyerSynchro(projetOuvert(chemin)));
  h('synchro:place', (_e, chemin: string, session: string, place: string) => choisirPlaceStudio(projetOuvert(chemin), String(session), String(place)));

  // Plusieurs places dans le projet (la synchro renvoie à chaque Studio le code de sa place).
  const apresPlaces = (p: string, r: ReturnType<typeof infosPlaces>, relancer = false) => (rafraichirPlaces(p, relancer), r);
  h('places:infos', (_e, chemin: string) => infosPlaces(projetOuvert(chemin)));
  h('places:activer', (_e, chemin: string, nom: string) => {
    const p = projetOuvert(chemin);
    return apresPlaces(p, activerPlaces(p, String(nom)));
  });
  h('places:ajouter', (_e, chemin: string, nom: string, placeId?: string) => {
    const p = projetOuvert(chemin);
    return apresPlaces(p, ajouterPlace(p, String(nom), placeId && /^\d+$/.test(String(placeId)) ? String(placeId) : undefined));
  });
  h('places:duJeu', (_e, chemin: string) => placesDuJeu(projetOuvert(chemin)));
  h('jeu:acces', async (_e, chemin: string) => {
    const jeu = lireJeu(projetOuvert(chemin));
    return jeu?.universeId ? accesDuJeu(jeu.universeId) : null;
  });
  h('publication:controle', (_e, chemin: string) => {
    const p = projetOuvert(chemin);
    return controlerPublication(p, lireJeu(p), () => codeStudio(p, RELEVE_STUDIO, 20));
  });
  h('places:publications', (_e, chemin: string) =>
    publicationsDesPlaces((lirePlaces(projetOuvert(chemin)) ?? []).map((p) => p.placeId).filter((id) => id !== '0')),
  );
  h('places:retirer', (_e, chemin: string, nom: string) => {
    const p = projetOuvert(chemin);
    try {
      return apresPlaces(p, retirerPlace(p, String(nom)), true);
    } catch (e) {
      rafraichirPlaces(p, true); // la place est retirée de la liste même si un dossier est resté
      throw e;
    }
  });
  h('places:depart', (_e, chemin: string, nom: string) => {
    const p = projetOuvert(chemin);
    return apresPlaces(p, definirDepart(p, String(nom)));
  });
  h('places:relier', async (_e, chemin: string, nom: string, texte: string) => {
    const p = projetOuvert(chemin);
    return apresPlaces(p, await relierPlace(p, String(nom), String(texte)));
  });
  h('studio:inserer', (_e, studioId: string, assetId: string, nom: string) => {
    if (!/^\d+$/.test(String(assetId))) throw new Error('Id Roblox invalide.');
    return insererDansStudio(String(studioId), String(assetId), String(nom ?? 'Modele').slice(0, 100));
  });

  // Jeu Roblox du projet (map + publication)
  /** Projet à plusieurs places : la place demandée (sinon celle de départ) ; undefined = une seule place. */
  const placeDemandee = (p: string, nom?: string) => {
    const places = lirePlaces(p);
    if (!places?.length) return undefined;
    const pl = (nom ? places.find((x) => x.nom === nom) : undefined) ?? places.find((x) => x.depart) ?? places[0];
    return { nom: pl.nom, placeId: pl.placeId };
  };
  h('jeu:infos', (_e, chemin: string, place?: string) => {
    const p = projetOuvert(chemin);
    return { jeu: lireJeu(p), carte: lireCarteRoblox(p, placeDemandee(p, place)?.nom), cleDefinie: !!cleRobloxCompte() };
  });
  h('jeu:relier', async (_e, chemin: string, texte: string | null) => {
    const p = projetOuvert(chemin);
    if (texte == null) return oublierJeu(p), propagerJeuxRelies(), null;
    const jeu = await relierJeu(p, String(texte));
    rafraichirPlaces(p); // relie tout de suite le Studio ouvert sur cette place (sans attendre qu'il se reconnecte)
    await rafraichirDepart(p); // nom / numéro du jeu changés dans la liste de mes jeux reliés
    propagerJeuxRelies();
    return jeu;
  });
  h('jeuxRelies:etat', (_e, chemin: string) => etatJeuxRelies(projetOuvert(chemin)));
  h('jeuxRelies:definir', (_e, chemin: string, actif: boolean) => definirJeuRelie(projetOuvert(chemin), !!actif));
  h('jeuxRelies:badge', (_e, chemin: string, texte: string) => definirBadgeJeuRelie(projetOuvert(chemin), String(texte ?? '')));
  h('jeu:recupererCarte', (_e, chemin: string, place?: string) => {
    const p = projetOuvert(chemin);
    return recupererCarte(p, cleRobloxCompte(), (texte) => envoyer('jeu:etape', chemin, texte), placeDemandee(p, place));
  });

  // Versions du projet (points de retour)
  h('versions:liste', (_e, chemin: string) => listerVersions(projetOuvert(chemin)));
  h('versions:creer', (_e, chemin: string, titre: string, auteur?: string, type?: string) => {
    const p = projetOuvert(chemin);
    const v = creerVersion(p, {
      titre: String(titre ?? ''),
      auteur: auteur ? String(auteur).slice(0, 60) : undefined,
      type: type === 'agent' ? 'agent' : 'auto',
    });
    if (v) envoyer('versions:change', chemin);
    return v;
  });
  h('versions:changements', (_e, chemin: string, id: string) => changementsVersion(projetOuvert(chemin), String(id)));
  h('versions:contenu', (_e, chemin: string, id: string, rel: string) => contenuVersion(projetOuvert(chemin), String(id), String(rel)));
  h('versions:apercu', (_e, chemin: string, id: string) => apercuRestauration(projetOuvert(chemin), String(id)));
  h('versions:publiee', (_e, chemin: string, note?: string) => {
    const p = projetOuvert(chemin);
    const titre = note && String(note).trim() ? `Publiée : ${String(note).trim()}` : 'Publiée sur Roblox';
    const v = creerVersion(p, { titre, auteur: 'Toi', type: 'publication', publiee: true }, true);
    envoyer('versions:change', chemin);
    surveillerApresPublication(String(chemin));
    return v;
  });
  h('versions:restaurer', (_e, chemin: string, id: string) => {
    const r = restaurerVersion(projetOuvert(chemin), String(id));
    envoyer('versions:change', chemin);
    return r;
  });
}
