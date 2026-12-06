import { clipboard, dialog, ipcMain, nativeImage, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ApparenceProjet, TypeAsset } from '../shared/api';
import { Bibliotheque, typeDepuisExtension } from './library';
import { Registre, estTypeScript } from './registre';
import { reparerPaquetsRobloxTs, retirerMcpOfficiel } from './templates';
import { arreterSynchro, demarrerSynchro, sortieCompilateur } from './synchroCode';
import { chercherNotes, creerNote, imageNote, lireCarte, listeNotes } from './carte';
import { lireTypesTs } from './typesTs';
import { nettoyerConversations } from './conversations';
import { ecrireCommandeBibli, outil } from './chemins';
import { fichierJournal, journaliser, lireJournal, viderJournal } from './journal';
import { envoyerRapport } from './rapportErreur';
import { signalerChangements, viderAttente } from './versions';
import { oublierAssetsProjet } from './assets';
import { oublierReservation } from './reservationStudio';
import { lireReglagesFichier, prefsDe, racine } from './reglages';
import { binaireClaude, envClaude } from './compteClaude';
import { completerMiniatures } from './modeles3d';
import { chargerInspirations } from './ipcInspirations';
import {
  NOM,
  choisirSortie,
  cleProjet,
  dansProjet,
  envoyer,
  etat,
  fermerSession,
  imageEnDataUrl,
  projetDuTerminal,
  projetOccupe,
  projetOuvert,
  projetsOuverts,
  terminaux,
} from './etat';

let surveillantBibli: fs.FSWatcher | null = null;

function surveillerProjet(dossier: string): fs.FSWatcher {
  const changes = new Set<string>();
  let delai: NodeJS.Timeout | undefined;
  return fs.watch(dossier, { recursive: true }, (_e, nom) => {
    if (!nom || /(^|[\\/])(\.git|node_modules)([\\/]|$)/.test(nom)) return;
    changes.add(path.join(dossier, nom));
    clearTimeout(delai);
    delai = setTimeout(() => {
      envoyer('fichiers:change', [...changes]);
      // Versions automatiques : après un moment de calme, hors des tours d'agents.
      signalerChangements(
        dossier,
        [...changes],
        () => projetOccupe(dossier),
        () => envoyer('versions:change', dossier),
      );
      changes.clear();
    }, 200);
  });
}

/** Ferme un projet : ses agents, ses terminaux et la surveillance de ses fichiers. */
export function fermerProjet(chemin: string): void {
  const cle = cleProjet(chemin);
  viderAttente(chemin);
  projetsOuverts.get(cle)?.close();
  projetsOuverts.delete(cle);
  fermerSession(chemin);
  oublierAssetsProjet(chemin);
  oublierReservation(chemin);
  arreterSynchro(chemin);
  for (const [id, p] of projetDuTerminal) {
    if (p !== cle) continue;
    terminaux.fermer(id);
    projetDuTerminal.delete(id);
  }
}

/** (Re)charge la bibliothèque et la liste des projets depuis le dossier de stockage. */
export function chargerStockage(): void {
  const r = racine();
  ecrireCommandeBibli(r);
  etat.bibli = new Bibliotheque(r);
  etat.bibli.assurer();
  chargerInspirations(r);
  try {
    etat.bibli.synchroniser();
  } catch {
    /* index illisible : on ne touche à rien */
  }
  etat.registre = new Registre(r);
  surveillantBibli?.close();
  let delai: NodeJS.Timeout | undefined;
  surveillantBibli = fs.watch(etat.bibli.dossier, { recursive: true }, (_e, nom) => {
    const n = String(nom ?? '').replace(/\\/g, '/');
    if (n.startsWith('Miniatures') || n.endsWith('.tmp')) return;
    clearTimeout(delai);
    delai = setTimeout(() => {
      // Fichiers posés à la main : l'index est mis à jour, ce qui relance cet événement avec bibliotheque.json.
      try {
        if (etat.bibli.synchroniser() > 0) return;
      } catch {
        /* idem */
      }
      if (n !== 'bibliotheque.json') return;
      envoyer('bibli:change');
      void completerMiniatures();
    }, 150);
  });
  void completerMiniatures();
}

export function brancherIpcProjets(): void {
  const h = ipcMain.handle.bind(ipcMain);

  // Projets
  h('projets:liste', () => etat.registre.lire());
  h('projets:dossierParDefaut', () => {
    const dernier = etat.registre.lire()[0];
    return dernier ? path.dirname(dernier.chemin) : path.dirname(racine());
  });
  h('projets:choisirDossier', async (_e, defaut?: string) => {
    const r = await dialog.showOpenDialog(etat.fenetre!, { properties: ['openDirectory', 'createDirectory'], defaultPath: defaut });
    return r.canceled ? null : r.filePaths[0];
  });
  h('projets:creer', (_e, nom: string, parent: string, modele?: string) =>
    etat.registre.creer(nom, parent, modele === 'typescript' ? 'typescript' : 'complet'),
  );
  h('projets:ajouterExistant', async () => {
    const r = await dialog.showOpenDialog(etat.fenetre!, { properties: ['openDirectory'], title: 'Ouvrir un dossier de projet' });
    if (r.canceled) return null;
    return etat.registre.ouvrir(r.filePaths[0]);
  });
  h('projets:retirer', (_e, chemin: string) => etat.registre.retirer(chemin));
  h('projets:afficher', (_e, chemin: string) => {
    // Seulement les projets de la liste de l'Accueil (ils ne sont pas forcément ouverts).
    const cle = cleProjet(chemin);
    const p = etat.registre.lire().find((x) => cleProjet(x.chemin) === cle);
    if (p) shell.showItemInFolder(path.resolve(p.chemin));
  });
  h('projets:modifier', (_e, chemin: string, changements: ApparenceProjet) => etat.registre.modifier(chemin, changements));
  h('projets:ranger', (_e, chemins: string[]) => etat.registre.ranger(chemins));
  h('projets:choisirIcone', async () => {
    const r = await dialog.showOpenDialog(etat.fenetre!, {
      title: 'Choisir une icône',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'ico'] }],
    });
    if (r.canceled) return null;
    const image = nativeImage.createFromPath(r.filePaths[0]);
    if (image.isEmpty()) throw new Error('Image illisible (formats acceptés : PNG, JPG, GIF, BMP, ICO).');
    // Recadrée au carré (centre) puis réduite : petit texte dans projets.json.
    const { width: l, height: h } = image.getSize();
    const c = Math.min(l, h);
    const carre = image.crop({ x: Math.floor((l - c) / 2), y: Math.floor((h - c) / 2), width: c, height: c });
    return (c > 128 ? carre.resize({ width: 128, height: 128, quality: 'best' }) : carre).toDataURL();
  });
  h('projets:ouvrir', (_e, chemin: string) => {
    if (!fs.existsSync(chemin)) throw new Error(`Dossier introuvable : ${chemin}`);
    const cle = cleProjet(chemin);
    if (!projetsOuverts.has(cle)) projetsOuverts.set(cle, surveillerProjet(chemin));
    const ouvert = etat.registre.ouvrir(chemin);
    // Anciens projets : plus de MCP officiel de Roblox (les outils Studio passent par le plugin Lupo).
    retirerMcpOfficiel(chemin);
    // Nettoyage automatique des vieilles conversations (Réglages → Agents ; jamais par défaut).
    try {
      const n = nettoyerConversations(chemin, prefsDe(lireReglagesFichier()).nettoyageJours);
      if (n) console.log(`[logiciel] ${n} vieille(s) conversation(s) effacée(s) dans ${chemin}`);
    } catch (e) {
      journaliser('main', 'nettoyage', (e as Error).message);
    }
    // Synchro automatique avec Studio (compilateur caché + envoi du code qui compile).
    if (fs.existsSync(path.join(chemin, 'default.project.json'))) {
      try {
        demarrerSynchro(chemin);
      } catch (e) {
        journaliser('main', 'synchro', `démarrage : ${(e as Error).message}`);
      }
    }
    return ouvert;
  });
  h('projets:fermer', (_e, chemin: string) => fermerProjet(chemin));
  h('projets:titre', (_e, nom: string | null) => etat.fenetre?.setTitle(nom ? `${nom} — ${NOM}` : NOM));

  // Fichiers
  h('fichiers:dossier', (_e, p: string) => {
    const abs = dansProjet(p);
    return fs
      .readdirSync(abs, { withFileTypes: true })
      .filter((d) => d.name !== '.git' && d.name !== 'node_modules')
      .map((d) => ({ nom: d.name, chemin: path.join(abs, d.name), dossier: d.isDirectory() }))
      .sort((a, b) => (a.dossier === b.dossier ? a.nom.localeCompare(b.nom, 'fr') : a.dossier ? -1 : 1));
  });
  // Tous les fichiers d'un projet (menu Ctrl+K) : sans dossiers cachés, node_modules, out/, include/ ; 5000 au plus.
  h('fichiers:tous', (_e, p: string) => {
    const racine = dansProjet(p);
    const l: string[] = [];
    const ignores = new Set(['node_modules', 'Packages', 'out', 'include']);
    const parcourir = (d: string, profondeur: number) => {
      if (l.length >= 5000 || profondeur > 12) return;
      let entrees: fs.Dirent[];
      try {
        entrees = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entrees) {
        if (e.name.startsWith('.') || (profondeur === 0 && ignores.has(e.name)) || e.name === 'node_modules') continue;
        const c = path.join(d, e.name);
        if (e.isDirectory()) parcourir(c, profondeur + 1);
        else if (l.length < 5000) l.push(c);
      }
    };
    parcourir(racine, 0);
    return l;
  });
  h('fichiers:lire', (_e, p: string) => {
    const abs = dansProjet(p);
    if (fs.statSync(abs).size > 5 * 1024 * 1024) return { binaire: true };
    const buf = fs.readFileSync(abs);
    if (buf.subarray(0, 8000).includes(0)) return { binaire: true };
    return { texte: buf.toString('utf8') };
  });
  h('fichiers:ecrire', (_e, p: string, texte: string) => fs.writeFileSync(dansProjet(p), texte, 'utf8'));
  h('fichiers:afficher', (_e, p: string) => shell.showItemInFolder(dansProjet(p)));

  // Bibliothèque
  h('bibli:liste', () => etat.bibli.lire());
  h('bibli:importer', async () => {
    const r = await dialog.showOpenDialog(etat.fenetre!, { properties: ['openFile', 'multiSelections'], title: 'Ajouter à la bibliothèque' });
    if (r.canceled || !r.filePaths.length) return 0;
    let typeAudio: TypeAsset | undefined;
    if (r.filePaths.some((f) => typeDepuisExtension(f) === 'son')) {
      const c = await dialog.showMessageBox(etat.fenetre!, {
        type: 'question',
        message: 'Ces fichiers audio sont des…',
        buttons: ['Effets sonores', 'Musiques', 'Annuler'],
        cancelId: 2,
      });
      if (c.response === 2) return 0;
      typeAudio = c.response === 0 ? 'son' : 'musique';
    }
    for (const f of r.filePaths) etat.bibli.ajouter(f, { type: typeDepuisExtension(f) === 'son' ? typeAudio : undefined, source: 'import' });
    return r.filePaths.length;
  });
  h('bibli:ajouterAuProjet', (_e, id: string, chemin: string) => {
    const projet = projetOuvert(chemin);
    return path.relative(projet, etat.bibli.copierVersProjet(id, projet));
  });
  h('bibli:modifier', (_e, id: string, patch) => etat.bibli.modifier(id, patch));
  h('bibli:supprimer', async (_e, id: string) => {
    const a = etat.bibli.lire().find((x) => x.id === id);
    if (!a) return false;
    const c = await dialog.showMessageBox(etat.fenetre!, {
      type: 'warning',
      message: `Supprimer « ${a.nom} » de la bibliothèque ?`,
      detail: 'Le fichier est effacé de la bibliothèque. Les copies déjà faites dans les projets restent.',
      buttons: ['Supprimer', 'Annuler'],
      cancelId: 1,
      defaultId: 1,
    });
    if (c.response !== 0) return false;
    etat.bibli.supprimer(id);
    return true;
  });
  h('bibli:afficher', (_e, id: string) => {
    const a = etat.bibli.lire().find((x) => x.id === id);
    if (a) shell.showItemInFolder(etat.bibli.absolu(a.fichier));
  });
  h('presse-papiers', (_e, t: string) => clipboard.writeText(t));

  h('fichiers:image', (_e, p: string) => imageEnDataUrl(dansProjet(p)) ?? null);

  // Carte du jeu et notes
  h('carte:lire', (_e, chemin: string) => lireCarte(projetOuvert(chemin)));
  h('ts:types', (_e, chemin: string) => lireTypesTs(projetOuvert(chemin)));
  h('notes:liste', (_e, chemin: string) => listeNotes(projetOuvert(chemin)));
  h('notes:creer', (_e, chemin: string, nom: string) => creerNote(projetOuvert(chemin), nom));
  h('notes:image', (_e, chemin: string, note: string, ref: string) => imageNote(projetOuvert(chemin), dansProjet(note), ref));
  h('fichiers:exporter', async (_e, chemin: string, nom: string, extension: string, contenu: string, base64: boolean) => {
    const base = projetOuvert(chemin);
    const propre = nom.replace(/[<>:"/\\|?*]/g, '').trim() || 'export';
    const sortie = await choisirSortie(path.join(base, propre), extension);
    if (!sortie) return null;
    if (base64) fs.writeFileSync(sortie, Buffer.from(contenu, 'base64'));
    else fs.writeFileSync(sortie, contenu, 'utf8');
    return sortie;
  });
  h('notes:chercher', (_e, chemin: string, texte: string) => chercherNotes(projetOuvert(chemin), String(texte ?? '')));

  // Terminaux (les identifiants sont uniques pour tous les projets ouverts)
  h(
    'term:creer',
    async (
      _e,
      id: string,
      opts: { projet: string; commande?: 'rojo' | 'typescript' | 'claude'; sessionId?: string },
    ) => {
      const projet = projetOuvert(opts?.projet);
      projetDuTerminal.set(id, cleProjet(projet));
      let fichier: string | undefined;
      let args: string[] | undefined;
      let env: Record<string, string | undefined> | undefined;
      const ps = (script: string) => ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script];
      if (opts?.commande === 'rojo') {
        fichier = outil('rojo.exe');
        if (!fs.existsSync(fichier)) throw new Error(`rojo.exe introuvable dans ${path.dirname(fichier)}`);
        if (!fs.existsSync(path.join(projet, 'default.project.json'))) throw new Error('Ce projet n’a pas de default.project.json.');
        args = ['serve'];
        if (estTypeScript(projet)) {
          // roblox-ts : Rojo lit out/ (généré par rbxtsc) → attendre la première compilation.
          const rojo = fichier.replace(/'/g, "''");
          fichier = 'powershell.exe';
          args = ps(
            "if (-not (Test-Path 'out\\server')) { Write-Host 'En attente de la compilation TypeScript (onglet TypeScript)...' -ForegroundColor Yellow; " +
              "while (-not (Test-Path 'out\\server')) { Start-Sleep -Milliseconds 700 } }; " +
              `& '${rojo}' serve`,
          );
        }
      } else if (opts?.commande === 'typescript') {
        if (!estTypeScript(projet)) throw new Error('Ce projet n’est pas en TypeScript (pas de tsconfig.json).');
        fichier = 'powershell.exe';
        args = ps(
          "if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { Write-Host 'Node.js est nécessaire pour compiler le TypeScript : installe-le depuis https://nodejs.org puis relance.' -ForegroundColor Red; exit 1 }; " +
            (reparerPaquetsRobloxTs(projet)
              ? "Write-Host 'Installation de roblox-ts (une seule fois)...' -ForegroundColor Yellow; npm.cmd install; if ($LASTEXITCODE) { exit $LASTEXITCODE }; "
              : '') +
            'npx.cmd rbxtsc -w',
        );
      } else if (opts?.commande === 'claude') {
        env = envClaude();
        fichier = binaireClaude();
        args = opts.sessionId ? ['--resume', opts.sessionId] : [];
      }
      const compilateur = opts?.commande === 'typescript';
      terminaux.creer(id, {
        cwd: projet,
        fichier,
        args,
        env,
        donnees: (d) => {
          if (compilateur) sortieCompilateur(projet, d); // état du compilateur pour la synchro
          envoyer('term:donnees', id, d);
        },
        fin: (code) => envoyer('term:fin', id, code),
      });
    },
  );
  h('journal:ouvrir', async () => {
    const f = fichierJournal();
    if (!fs.existsSync(f)) fs.writeFileSync(f, '', 'utf8');
    return (await shell.openPath(f)) || null; // texte d'erreur éventuel
  });
  h('journal:lire', async () => lireJournal());
  h('journal:vider', async () => viderJournal());
  h('journal:envoyer', async () => envoyerRapport());
  ipcMain.on('journal:ecrire', (_e, niveau: string, message: string) => journaliser('interface', String(niveau), String(message)));
  ipcMain.on('term:ecrire', (_e, id: string, d: string) => terminaux.ecrire(id, d));
  ipcMain.on('term:redim', (_e, id: string, c: number, l: number) => terminaux.redim(id, c, l));
  ipcMain.on('term:fermer', (_e, id: string) => {
    terminaux.fermer(id);
    projetDuTerminal.delete(id);
  });
}
