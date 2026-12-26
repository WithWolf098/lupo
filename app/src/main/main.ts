import { app, BrowserWindow, ipcMain, net, protocol, session, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DemandeRenduApercu, OptionExemple, OptionsPlancheAnimation, PropositionDa, ReponsePermission } from '../shared/api';
import { daDuProjet, modifierDa, texteDa } from './da';
import { texteExemple } from './claude';
import { brancherIpcMaquettes, serviceMaquette, texteMaquette } from './maquettes';
import { appliquerChoixStyle, optionsStyles, styleDuProjet } from './styles3d';
import { Blender } from './blender';
import { definirBlenderManuel, rafraichirPath } from './services';
import { idImageDuDecal, moderationAssetRoblox } from './roblox';
import { demarrerServeurStudio, installerPluginStudio } from './pluginStudio';
import { arreterCapture } from './captureStudio';
import { brancherBilan } from './bilanJeu';
import { avecStudio, brancherReservation, etatReservation } from './reservationStudio';
import { arreterToutesSynchros, brancherSynchro } from './synchroCode';
import { iconeFenetre, ressource } from './chemins';
import { pause } from './outils';
import { brancherJournalMain, journaliser, surNouvelleLigne } from './journal';
import { preparerPluginSkills } from './skills';
import { viderAttente } from './versions';
import { brancherAssets, brancherEtapes, debutFabrication, demanderValidation } from './assets';
import { chiffrerAnciensMcp, cleRobloxCompte, lireReglagesFichier, prefsDe, reprendreAnciensReglages } from './reglages';
import { imageDuDecalBinaire, publierRevisionRoblox } from './creerAsset';
import { rendreApercu, vignetteEcran, voirAnimation } from './apercusAgents';
import { brancherIpcProjets, chargerStockage } from './ipcProjets';
import { brancherIpcJeu } from './ipcJeu';
import { type ArgsRetouche, brancherIpcImages, cheminModeleIa, imageVersEcran, retoucherImage } from './images';
import { brancherIpcClaude } from './ipcClaude';
import { brancherIpcChatgpt, fermerChatgpt } from './ipcChatgpt';
import { brancherIpcReglages } from './ipcReglages';
import { verifierMisesAJour } from './miseAJour';
import { brancherNotifications } from './notifications';
import { arreterDiscord, brancherDiscord } from './discordLupo';
import { arreterRadar, brancherIpcRadar } from './ipcRadar';
import { arreterStats, brancherIpcStats } from './ipcStats';
import { brancherIpcPubs } from './ipcPubs';
import { arreterErreurs, brancherIpcErreurs } from './ipcErreurs';
import { arreterAnnonces, brancherIpcAnnonces } from './ipcAnnonces';
import { brancherIpcInspirations, exemplesPourAgent } from './ipcInspirations';
import { NOM, cleProjet, envoyer, etat, fermerSession, imageEnDataUrl, projetsOuverts, terminaux } from './etat';

brancherJournalMain();
surNouvelleLigne(() => {
  if (etat.fenetre && !etat.fenetre.isDestroyed()) etat.fenetre.webContents.send('journal:nouveau');
});

reprendreAnciensReglages();

protocol.registerSchemesAsPrivileged([
  { scheme: 'bibli', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  { scheme: 'lupo', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }, // notifications
]);

if (!app.requestSingleInstanceLock()) app.quit();
if (process.platform === 'win32') app.setAppUserModelId('app.lupo.studio'); // nécessaire aux notifications Windows

// Mode test : Windows ne doit pas arrêter de dessiner la fenêtre quand une autre la recouvre (sinon la capture est figée).
if (process.env.LOGICIEL_CAPTURE) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// ---------- Fenêtre ----------

/** Ferme la fenêtre sans plus rien demander (après vérification par l'interface, mise à jour, mode test). */
function autoriserFermeture(): void {
  etat.fermetureAutorisee = true;
  etat.fenetre?.close();
}
ipcMain.on('fenetre:quitter', () => autoriserFermeture());

function creerFenetre(): void {
  // Mode test : fenêtre affichée hors de l'écran, sans barre des tâches ni focus (elle ne coupe pas le jeu de
  // l'utilisateur ; une fenêtre jamais affichée ne charge pas les images « lazy »). LOGICIEL_VISIBLE=1 pour la voir.
  const cachee = !!process.env.LOGICIEL_CAPTURE && !process.env.LOGICIEL_VISIBLE;
  etat.fenetre = new BrowserWindow({
    show: !cachee,
    ...(cachee && { x: -6000, y: -6000, skipTaskbar: true }),
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: NOM,
    icon: iconeFenetre(),
    backgroundColor: '#0f0d0b',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0f0d0b', symbolColor: '#cfc6ba', height: 42 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      zoomFactor: prefsDe(lireReglagesFichier()).zoom, // Réglages → Système → Taille de l'interface
      backgroundThrottling: !cachee, // fenêtre cachée : minuteries et dessin à pleine vitesse
    },
  });

  // Liens externes : navigateur. Aucune navigation interne autorisée.
  etat.fenetre.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  etat.fenetre.webContents.on('will-navigate', (e, url) => {
    if (url !== etat.fenetre?.webContents.getURL()) {
      e.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    }
  });

  if (cachee) {
    const f = etat.fenetre;
    f.once('ready-to-show', () => {
      f.setPosition(-6000, -6000); // Windows peut ramener la fenêtre sur un écran à la création
      f.showInactive();
    });
  }

  const dev = process.env.LOGICIEL_DEV_URL;
  if (dev) void etat.fenetre.loadURL(dev);
  else void etat.fenetre.loadFile(path.join(__dirname, '..', '..', 'ui', 'index.html'));

  // Fermeture de la fenêtre : on demande d'abord à l'interface (fichiers non enregistrés).
  // Si l'interface ne répond pas (bloquée), on ferme quand même au bout de 2 s.
  etat.fenetre.on('close', (e) => {
    if (etat.fermetureAutorisee) return;
    const w = etat.fenetre!;
    if (w.webContents.isCrashed() || w.webContents.isLoading()) return;
    e.preventDefault();
    const force = setTimeout(() => autoriserFermeture(), 2000);
    ipcMain.once('fenetre:fermeture-recue', () => clearTimeout(force));
    w.webContents.send('fenetre:fermeture');
  });
  etat.fenetre.on('closed', () => {
    etat.fenetre = null;
  });
  etat.fenetre.webContents.on('render-process-gone', (_e, d) => {
    console.error('[logiciel] interface arrêtée :', d.reason, d.exitCode);
    journaliser('main', 'interface arrêtée', `${d.reason} (code ${d.exitCode})`);
  });

  // Mode test (développement) : LOGICIEL_CAPTURE=fichier.png [LOGICIEL_SCRIPT=js] [LOGICIEL_DELAI=ms]
  const capture = process.env.LOGICIEL_CAPTURE;
  if (capture) {
    etat.fenetre.webContents.once('did-finish-load', async () => {
      const w = etat.fenetre!;
      await pause(1500);
      // LOGICIEL_TEST_VALIDATION={"projet","demandes":[{fichier,nom?,message?}],"enCours":[{nom,type}]} : fausses demandes de
      // validation de l'agent principal (carte du chat + onglet Assets), avant le script qui peut y répondre.
      if (process.env.LOGICIEL_TEST_VALIDATION) {
        try {
          const t = JSON.parse(process.env.LOGICIEL_TEST_VALIDATION) as {
            projet: string;
            demandes?: { fichier: string; nom?: string; message?: string; asset?: string }[];
            enCours?: { nom: string; type: 'modele' | 'image' | 'son' }[];
          };
          for (let i = 0; i < 40 && !projetsOuverts.has(cleProjet(t.projet)); i++) await pause(250); // projet rouvert (onglets)
          await pause(1000); // le chat de l'agent est monté
          for (const e of t.enCours ?? []) debutFabrication(t.projet, { nom: e.nom, type: e.type, outil: 'meshy', prompt: 'test', qui: 'Claude #1' });
          for (const d of t.demandes ?? [])
            void demanderValidation(t.projet, d, {
              signal: new AbortController().signal,
              emettre: (ev) => envoyer('claude:ev', t.projet, 'principal', ev),
              qui: 'Claude #1',
            })
              .then((r) => console.log('[test] réponse à l’agent →', r))
              .catch((e) => console.log('[test] validation erreur :', (e as Error).message));
          await pause(800);
        } catch (e) {
          console.log('[test] validation erreur :', e);
        }
      }
      // LOGICIEL_TEST_EXEMPLES={"projet","type","objet"} : fausse carte « exemples » de l'agent principal (outil
      // chercher_exemples), avant le script ; le texte que recevrait l'agent s'affiche dans la console.
      if (process.env.LOGICIEL_TEST_EXEMPLES) {
        try {
          const t = JSON.parse(process.env.LOGICIEL_TEST_EXEMPLES) as { projet: string; type: 'interface' | 'modele3d'; objet: string };
          for (let i = 0; i < 40 && !projetsOuverts.has(cleProjet(t.projet)); i++) await pause(250);
          await pause(1000);
          const l = exemplesPourAgent(t.projet, t.type);
          const demande = 'test-exemples';
          ipcMain.on('claude:permission', (_e, _p, _a, r: ReponsePermission) => {
            if (r.demande === demande && r.decision === 'exemple')
              console.log(
                '[test] réponse à l’agent →',
                r.mode === 'maquette' && r.exemple ? texteMaquette(t.projet, t.type, t.objet, r.exemple) : texteExemple(t.type, t.objet, r, [...l.duGenre, ...l.autres]),
                t.type === 'modele3d' ? appliquerChoixStyle(t.projet, r.style, r.mode !== 'aucun' && r.mode !== 'maquette' && !!r.exemple) : '',
              );
          });
          const carte = ({ id, source, nom, genre, image, monJeu, note }: OptionExemple) => ({ id, source, nom, genre, image, monJeu, note });
          const styles = t.type === 'modele3d' ? { style: styleDuProjet(t.projet), styles: optionsStyles(ressource('styles3d')) } : {};
          envoyer('claude:ev', t.projet, 'principal', {
            t: 'exemples',
            demande,
            type: t.type,
            objet: t.objet,
            genre: l.genre,
            duGenre: l.duGenre.map(carte),
            autres: l.autres.map(carte),
            maquette: serviceMaquette(),
            ...styles,
          });
          await pause(500);
        } catch (e) {
          console.log('[test] exemples erreur :', e);
        }
      }
      // LOGICIEL_TEST_DA={"projet","pour","proposition"?} : fausse carte « direction artistique » de l'agent principal
      // (outil choisir_da) ; la DA est notée dans le projet et le texte que recevrait l'agent s'affiche dans la console.
      if (process.env.LOGICIEL_TEST_DA) {
        try {
          const t = JSON.parse(process.env.LOGICIEL_TEST_DA) as { projet: string; pour: string; proposition?: PropositionDa };
          for (let i = 0; i < 40 && !projetsOuverts.has(cleProjet(t.projet)); i++) await pause(250);
          await pause(1000);
          const demande = 'test-da';
          ipcMain.on('claude:permission', (_e, _p, _a, r: ReponsePermission) => {
            if (r.demande === demande && r.decision === 'da')
              console.log('[test] réponse à l’agent →', texteDa(modifierDa(t.projet, { forme: r.forme, theme: r.theme, palette: r.palette ?? [], ambiance: r.ambiance ?? '', ecarts: r.ecarts ?? '' }), 'choisir_da', 'definir_da'));
          });
          envoyer('claude:ev', t.projet, 'principal', { t: 'da', demande, pour: t.pour, da: daDuProjet(t.projet), proposition: t.proposition, styles: optionsStyles(ressource('styles3d')) });
          await pause(500);
        } catch (e) {
          console.log('[test] da erreur :', e);
        }
      }
      // LOGICIEL_TEST_DECAL=<id> : retrouve l'id de l'image d'un Decal déjà publié (clé Roblox des réglages).
      if (process.env.LOGICIEL_TEST_DECAL) {
        const cle = cleRobloxCompte();
        if (!cle) console.log('[test] decal : pas de clé Roblox');
        else
          await idImageDuDecal(cle, process.env.LOGICIEL_TEST_DECAL, imageDuDecalBinaire).then(
            (i) => console.log('[test] decal → image', i),
            (e) => console.log('[test] decal erreur :', (e as Error).message),
          );
      }
      if (process.env.LOGICIEL_SCRIPT) {
        try {
          console.log('[test] script →', await w.webContents.executeJavaScript(process.env.LOGICIEL_SCRIPT, true));
        } catch (e) {
          console.log('[test] script erreur :', e);
        }
      }
      // LOGICIEL_TEST_APERCU={"genre":"ecran|effet|cinematique","projet","fichier","options"} : outils voir_* sans agent.
      if (process.env.LOGICIEL_TEST_APERCU) {
        try {
          const t = JSON.parse(process.env.LOGICIEL_TEST_APERCU) as {
            genre: DemandeRenduApercu['genre'];
            projet: string;
            fichier: string;
            options?: Record<string, unknown>;
            sortie?: string;
          };
          const r = await rendreApercu(t.genre, t.projet, t.fichier, t.options ?? {}, () => null);
          console.log('[test] aperçu →\n' + r.texte);
          // « sortie » : la planche est aussi enregistrée (pour la regarder).
          if (t.sortie && r.image) fs.writeFileSync(t.sortie, Buffer.from(r.image, 'base64'));
        } catch (e) {
          console.log('[test] aperçu erreur :', e);
        }
      }
      // LOGICIEL_TEST_PLANCHE={"projet","fichier","options"} : outil voir_animation sans agent (texte + image dans captures).
      if (process.env.LOGICIEL_TEST_PLANCHE) {
        try {
          const t = JSON.parse(process.env.LOGICIEL_TEST_PLANCHE) as { projet: string; fichier: string; options?: OptionsPlancheAnimation };
          console.log('[test] planche →\n' + (await voirAnimation(t.projet, t.fichier, t.options ?? {})).texte);
        } catch (e) {
          console.log('[test] planche erreur :', e);
        }
      }
      // LOGICIEL_TEST_RETOUCHE={"projet", "args": {…}} : outil retoucher_image sans agent (PNG + calques dans le projet).
      // Plusieurs étapes : "etapes": [{args} | {"ecran": "Nom", "document"?: "id"}] ; "$doc" = id du dernier document fait (image_vers_ecran).
      if (process.env.LOGICIEL_TEST_RETOUCHE) {
        try {
          const t = JSON.parse(process.env.LOGICIEL_TEST_RETOUCHE) as {
            projet: string;
            args?: ArgsRetouche;
            etapes?: ({ ecran: string; document?: string } | ArgsRetouche)[];
          };
          let doc = '';
          for (const e of t.etapes ?? [t.args!]) {
            const r =
              'ecran' in e
                ? await imageVersEcran(t.projet, { document: e.document ?? doc, nom: e.ecran })
                : await retoucherImage(t.projet, JSON.parse(JSON.stringify(e).replaceAll('"$doc"', JSON.stringify(doc))) as ArgsRetouche);
            doc = /document « (\w+) »/.exec(r.texte)?.[1] ?? doc;
            console.log(`[test] ${'ecran' in e ? 'écran' : 'retouche'} →\n${r.texte}`);
          }
        } catch (e) {
          console.log('[test] retouche erreur :', e);
        }
      }
      // LOGICIEL_TEST_RESERVATION={"projet","agents":[…]} : le 1er agent prend Studio, les autres attendent (badges).
      if (process.env.LOGICIEL_TEST_RESERVATION) {
        try {
          const t = JSON.parse(process.env.LOGICIEL_TEST_RESERVATION) as { projet: string; agents: string[] };
          for (const a of t.agents) void avecStudio(t.projet, a, async () => {}).catch(() => {});
          await pause(300);
          console.log('[test] réservation →', JSON.stringify(etatReservation(t.projet)));
        } catch (e) {
          console.log('[test] réservation erreur :', e);
        }
      }
      if (process.env.LOGICIEL_TEST_FERMER) w.close(); // comme la croix de la fenêtre

      await pause(Number(process.env.LOGICIEL_DELAI ?? 1500));
      fs.writeFileSync(capture, (await w.webContents.capturePage()).toPNG());
      console.log('[test] capture →', capture);
      etat.fermetureAutorisee = true;
      app.quit();
    });
    etat.fenetre.webContents.on('console-message', (e) => console.log('[ui]', e.level, e.message));
  }
}

app.on('child-process-gone', (_e, d) => console.error('[logiciel] processus arrêté :', d.type, d.reason, d.exitCode));

app.on('second-instance', () => {
  if (etat.fenetre?.isMinimized()) etat.fenetre.restore();
  etat.fenetre?.focus();
});

/** Fichiers lus par fetch() depuis la page (file://) : le moteur d'IA et ses modèles. */
async function avecCors(r: Promise<Response>, type: string): Promise<Response> {
  const rep = await r;
  return new Response(rep.body, { status: rep.status, headers: { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' } });
}

app.whenReady().then(() => {
  void rafraichirPath().catch(() => {}); // Node.js installé après la session Windows : trouvé quand même
  chiffrerAnciensMcp();
  definirBlenderManuel(lireReglagesFichier().blender);
  etat.blender = new Blender(path.join(app.getPath('userData'), 'apercus'));
  void etat.blender.chemin().then((c) => (etat.cheminBlender = c));
  chargerStockage();

  // bibli://f/<chemin relatif> → fichier de la bibliothèque (miniatures, sons)
  protocol.handle('bibli', (req) => {
    const url = new URL(req.url);
    // bibli://ia/<fichier> → modèle d'IA téléchargé (retrait du fond de l'éditeur d'images)
    if (url.hostname === 'ort') {
      const f = path.basename(decodeURIComponent(url.pathname));
      return /^ort-wasm[\w.-]+\.wasm$/.test(f)
        ? avecCors(net.fetch(pathToFileURL(path.join(__dirname, '..', '..', 'ui', 'ort', f)).toString()), 'application/wasm')
        : new Response('Refusé', { status: 403 });
    }
    if (url.hostname === 'ia') {
      const f = cheminModeleIa(decodeURIComponent(url.pathname).replace(/^\/+/, ''));
      return f ? avecCors(net.fetch(pathToFileURL(f).toString()), 'application/octet-stream') : new Response('Introuvable', { status: 404 });
    }
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    // bibli://inspi/<chemin relatif> → capture du dossier Inspirations
    const base = url.hostname === 'inspi' ? etat.inspirations.dossier : etat.bibli.dossier;
    const abs = path.resolve(base, rel);
    if (!abs.toLowerCase().startsWith(path.resolve(base).toLowerCase() + path.sep)) {
      return new Response('Refusé', { status: 403 });
    }
    return net.fetch(pathToFileURL(abs).toString());
  });

  etat.pluginSkills = preparerPluginSkills(lireReglagesFichier().skillsDesactives);
  brancherNotifications();
  brancherDiscord();
  brancherIpcProjets();
  brancherIpcJeu();
  brancherIpcImages();
  brancherIpcClaude();
  brancherIpcChatgpt();
  brancherIpcReglages();
  brancherIpcRadar();
  brancherIpcStats();
  brancherIpcPubs();
  brancherIpcErreurs();
  brancherIpcAnnonces();
  brancherIpcInspirations();
  brancherIpcMaquettes();
  installerPluginStudio();
  demarrerServeurStudio((e) => envoyer('studio:etat', e));
  brancherSynchro((projet, e) => envoyer('synchro:etat', projet, e));
  brancherReservation((projet, e) => envoyer('studio:reservation', projet, e));
  brancherBilan((projet) => envoyer('jeu:bilan', projet));
  brancherAssets({
    signaler: (projet) => envoyer('assets:change', projet),
    publier: async (projet, asset, rev, etape) => {
      const p = await publierRevisionRoblox(projet, asset, rev, etape);
      // Asset glissé depuis la bibliothèque : l'id est aussi noté là-bas (sinon il serait renvoyé la fois suivante).
      // Image : seul l'id de l'image elle-même marche dans un ImageLabel (pas celui du Decal).
      const id = asset.type === 'image' ? p?.image : p?.id;
      if (id && rev.original && rev.fichier && etat.bibli) {
        try {
          const nom = etat.bibli.noterIdRoblox(projet, rev.original, path.join(projet, ...rev.fichier.split('/')), id);
          if (nom) envoyer('bibli:change');
        } catch (e) {
          journaliser('main', 'avertissement', `Bibliothèque : id Roblox pas noté (${(e as Error).message})`);
        }
      }
      return p;
    },
    miniature: async (f) => (await etat.blender.preparer(f, undefined, 0)).miniature,
    vignette: imageEnDataUrl,
    vignetteEcran,
    // Image : le Decal ET l'image elle-même sont modérés ; le pire des deux compte.
    moderation: async (asset) => {
      const cle = cleRobloxCompte();
      if (!cle || !asset.roblox) return undefined;
      const ids = [asset.roblox.id, asset.roblox.image].filter((x): x is string => !!x);
      const lus = await Promise.all(ids.map((id) => moderationAssetRoblox(cle, id)));
      if (process.env.LOGICIEL_CAPTURE) console.log('[test] modération', asset.nom, ids.map((id, i) => `${id}=${lus[i].brut ?? '?'}`).join(' '));
      const etats = lus.map((l) => l.etat);
      return etats.includes('refusee') ? 'refusee' : etats.includes('verification') ? 'verification' : etats.includes('ok') ? 'ok' : undefined;
    },
    refuse: (projet, nom) => envoyer('assets:moderation', { projet, nom, etat: 'refusee' }),
  });
  brancherEtapes((projet, id, texte) => envoyer('assets:etape', projet, id, texte));
  creerFenetre();
  verifierMisesAJour();
});

// localStorage de l'interface (vue de la carte…) : Chromium l'écrit sur le disque par paquets, avec du retard.
// Sans ça, les derniers changements avant de quitter sont perdus.
app.on('before-quit', () => session.defaultSession.flushStorageData());
// app.quit() n'émet pas window-all-closed : arrêter ici les compilateurs cachés de la synchro.
app.on('will-quit', () => {
  fermerChatgpt();
  viderAttente(); // versions en attente créées avant de partir
  arreterRadar();
  arreterDiscord();
  arreterStats();
  arreterErreurs();
  arreterAnnonces();
  arreterToutesSynchros();
  arreterCapture();
});

app.on('window-all-closed', () => {
  fermerSession();
  arreterToutesSynchros();
  terminaux.toutFermer();
  app.quit();
});
