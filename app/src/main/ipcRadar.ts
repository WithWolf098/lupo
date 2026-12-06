import { app, ipcMain } from 'electron';
import * as path from 'node:path';
import { Radar } from './radar';
import { journaliser } from './journal';
import { envoyer, etat } from './etat';
import { lireJeu } from './placeRoblox';
import { VideosThemes } from './videosTheme';
import { CoupsDeCoeur } from './coupsDeCoeur';

let radar: Radar | null = null;

/** Radar Roblox : relevés en arrière-plan tant que Lupo est ouvert (pas en mode test, sauf LOGICIEL_TEST_RADAR). */
export function brancherIpcRadar(): void {
  try {
    radar = new Radar(
      path.join(app.getPath('userData'), 'radar'),
      (e) => envoyer('radar:etat', e),
      (m) => journaliser('main', 'avertissement', m),
      (a) => envoyer('radar:alertes', a),
      (r) => envoyer('radar:recap', r),
    );
  } catch (e) {
    journaliser('main', 'erreur', `Radar : base illisible (${(e as Error).message})`);
  }
  // Tes jeux = projets reliés à un jeu Roblox (panneau Roblox) : alertes « concurrent devant » et « ton thème monte ».
  if (radar)
    radar.mesJeux = () => {
      const vus = new Set<number>();
      return (etat.registre?.lire() ?? []).flatMap((p) => {
        if (!p.existe) return [];
        const j = lireJeu(p.chemin);
        const id = Number(j?.universeId);
        if (!id || vus.has(id)) return [];
        vus.add(id);
        return [{ id, nom: j?.nom || p.nom }];
      });
    };
  const test = process.env.LOGICIEL_TEST_RADAR;
  if (radar && (!process.env.LOGICIEL_CAPTURE || test)) radar.demarrer(test ? Number(test) || 0 : 20_000);

  const videos = new VideosThemes(path.join(app.getPath('userData'), 'radar'));
  const h = ipcMain.handle.bind(ipcMain);
  const r = () => {
    if (!radar) throw new Error('Le radar n’a pas pu ouvrir sa base de données (voir le journal d’erreurs).');
    return radar;
  };
  h('radar:etat', () => r().lireEtat());
  h('radar:liste', () => r().liste());
  h('radar:detail', (_e, id: number) => r().detail(Number(id)));
  h('radar:relever', () => r().releverMaintenant());
  h('radar:pause', (_e, pause: boolean) => r().mettreEnPause(!!pause));
  h('radar:favoris', () => r().favoris());
  h('radar:favori', (_e, type: unknown, cle: unknown, actif: unknown) =>
    r().basculerFavori(type === 'theme' || type === 'createur' ? type : 'jeu', String(cle), !!actif),
  );
  h('radar:themes', () => r().themes());
  const coeur = new CoupsDeCoeur(path.join(app.getPath('userData'), 'radar'), r);
  h('radar:coupsDeCoeur', (_e, mode: unknown, langue: unknown) =>
    coeur.lire(mode === 'forcer' || mode === 'si-vieux' ? mode : 'lire', langue === 'en' ? 'en' : 'fr'),
  );
  h('radar:recap', () => r().dernierRecap());
  h('radar:detailTheme', (_e, cle: unknown) => r().detailTheme(String(cle)));
  h('radar:videosTheme', (_e, cle: unknown, chercher: unknown, jeux: unknown) =>
    videos.lireOuChercher(
      String(cle),
      chercher === 'forcer' || chercher === 'si-vieux' ? chercher : undefined,
      Array.isArray(jeux) ? jeux.slice(0, 15).map(String) : [],
    ),
  );
  h('radar:resumerVideo', (_e, _cle: unknown, video: unknown) => videos.resumer(String(video)));
  h('radar:createurs', () => r().createurs());
  h('radar:detailCreateur', (_e, cle: unknown) => r().detailCreateur(String(cle)));
  h('radar:reglerAlertes', (_e, m: { actives?: unknown; seuil?: unknown }) =>
    r().reglerAlertes({
      ...(m?.actives !== undefined && { actives: !!m.actives }),
      ...(m?.seuil !== undefined && { seuil: Number(m.seuil) }),
    }),
  );
}

/** Le radar ouvert (null si sa base n'a pas pu s'ouvrir) : outil marche_roblox des agents. */
export function radarOuvert(): Radar | null {
  return radar;
}

export function arreterRadar(): void {
  radar?.arreter();
  radar = null;
}
