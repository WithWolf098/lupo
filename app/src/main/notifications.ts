// Notifications de bureau aux couleurs de Lupo : petite fenêtre sans bord en bas à droite de l'écran, avec le son choisi
// dans les Réglages (son de base livré avec l'app : ressources/notification/son.wav).
// La page est servie par le protocole lupo:// (page, logo et son ont la même origine).
import { app, BrowserWindow, dialog, ipcMain, net, protocol, screen } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DemandeNotification } from '../shared/api';
import { ressource } from './chemins';
import { etat } from './etat';
import { ecrireReglagesFichier, lireReglagesFichier, prefsDe, reglagesPublics } from './reglages';

const LARG = 384;
const HAUT = 108;
const MARGE = 12; // écart avec le bord de l'écran
const ECART = 4; // entre deux notifications empilées (la fenêtre a déjà 10 px de marge transparente)
const MAX = 4;
const EXTENSIONS_SON = ['wav', 'mp3', 'ogg', 'm4a', 'aac', 'flac', 'webm', 'opus'];
const TAILLE_MAX_SON = 15 * 1024 * 1024;

const dossierSons = () => path.join(app.getPath('userData'), 'sons');

/** Son joué par les notifications : celui de l'utilisateur s'il existe encore, sinon le son de base. */
function sonActuel(): string {
  const perso = lireReglagesFichier().sonNotification;
  if (perso) {
    const f = path.join(dossierSons(), path.basename(perso.fichier));
    if (fs.existsSync(f)) return f;
  }
  return ressource(path.join('notification', 'son.wav'));
}

/** Réglages → Apparence : choisir un autre son (copié dans le dossier de Lupo) ou revenir au son de base. */
export async function changerSonNotification(mode: 'choisir' | 'base') {
  const r = lireReglagesFichier();
  const ancien = r.sonNotification?.fichier;
  if (mode === 'choisir') {
    const c = await dialog.showOpenDialog(etat.fenetre!, {
      title: 'Choisis le son des notifications',
      filters: [{ name: 'Sons', extensions: EXTENSIONS_SON }],
      properties: ['openFile'],
    });
    const source = c.filePaths[0];
    if (c.canceled || !source) return reglagesPublics(r);
    const ext = path.extname(source).slice(1).toLowerCase();
    if (!EXTENSIONS_SON.includes(ext)) throw new Error(`Format non pris en charge (${EXTENSIONS_SON.join(', ')}).`);
    if (fs.statSync(source).size > TAILLE_MAX_SON) throw new Error('Son trop lourd (15 Mo au plus).');
    fs.mkdirSync(dossierSons(), { recursive: true });
    const fichier = `notification-${Date.now()}.${ext}`; // nom neuf à chaque fois : pas d'ancien son gardé en cache
    fs.copyFileSync(source, path.join(dossierSons(), fichier));
    r.sonNotification = { nom: path.basename(source), fichier };
  } else delete r.sonNotification;
  ecrireReglagesFichier(r);
  if (ancien) fs.rm(path.join(dossierSons(), path.basename(ancien)), { force: true }, () => {});
  return reglagesPublics(r);
}

// ---------- Page de la notification ----------

const PAGE = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'">
<style>
:root { --fond:#0f0d0b; --panneau:#14120f; --panneau-2:#1b1814; --survol:#24201b; --bord:#2b2621; --bord-fort:#3a342d; --texte:#ede6dc; --attenue:#958c80; --accent:#4cc97f; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }
body { padding: 10px; font: 13px/1.4 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; color: var(--texte); user-select: none; -webkit-font-smoothing: antialiased; }
.carte { position: relative; display: flex; align-items: center; gap: 12px; height: 100%; padding: 12px 34px 12px 14px; overflow: hidden; cursor: pointer;
  background: var(--panneau); border: 1px solid var(--bord); border-radius: 12px; box-shadow: 0 6px 18px rgba(0,0,0,.5);
  animation: entree .24s cubic-bezier(.2,.8,.2,1); transition: border-color .15s, background .15s; }
.carte:hover { border-color: var(--bord-fort); background: var(--panneau-2); }
.carte.sortie { animation: sortie .18s ease-in forwards; }
.logo { flex: none; display: grid; place-items: center; width: 42px; height: 42px; border-radius: 11px;
  background: color-mix(in srgb, var(--accent) 12%, var(--fond)); border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent); }
.logo img { width: 28px; height: 28px; }
.corps { min-width: 0; flex: 1; }
.marque { display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--attenue); }
.marque i { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.titre { margin-top: 1px; font-weight: 600; font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.texte { color: var(--attenue); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fermer { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px;
  background: transparent; color: var(--attenue); font-size: 12px; line-height: 1; cursor: pointer; opacity: 0; transition: opacity .15s, background .15s, color .15s; }
.carte:hover .fermer { opacity: 1; }
.fermer:hover { background: var(--survol); color: var(--texte); }
.barre { position: absolute; left: 0; bottom: 0; height: 2px; width: 100%; background: var(--accent); transform-origin: left; animation: temps var(--duree, 7s) linear forwards; }
.carte:hover .barre { animation-play-state: paused; }
@keyframes entree { from { opacity: 0; transform: translateX(28px); } }
@keyframes sortie { to { opacity: 0; transform: translateX(28px); } }
@keyframes temps { to { transform: scaleX(0); } }
</style></head>
<body>
<div class="carte" id="carte">
  <div class="logo"><img src="logo.png" alt=""></div>
  <div class="corps"><div class="marque"><i></i>Lupo</div><div class="titre" id="titre"></div><div class="texte" id="texte"></div></div>
  <button class="fermer" id="fermer" title="Fermer">✕</button>
  <div class="barre" id="barre"></div>
</div>
<audio id="son" preload="auto"></audio>
<script>
const q = new URLSearchParams(location.search);
document.getElementById('titre').textContent = q.get('titre') || '';
document.getElementById('texte').textContent = q.get('texte') || '';
document.getElementById('titre').title = q.get('titre') || '';
document.getElementById('texte').title = q.get('texte') || '';
try { for (const [k, v] of Object.entries(JSON.parse(q.get('couleurs') || '{}'))) document.documentElement.style.setProperty('--' + k, v); } catch {}
const carte = document.getElementById('carte');
let fini = false;
function partir(action) {
  if (fini) return;
  fini = true;
  carte.classList.add('sortie');
  setTimeout(() => window.lupoNotif.action(action), 170);
}
carte.addEventListener('click', () => partir('clic'));
document.getElementById('fermer').addEventListener('click', (e) => { e.stopPropagation(); partir('fermer'); });
document.getElementById('barre').addEventListener('animationend', () => partir('fermer'));
const son = document.getElementById('son');
son.volume = Math.min(1, Math.max(0, parseFloat(q.get('vol') || '0.5')));
son.src = 'son?v=' + encodeURIComponent(q.get('v') || '');
son.play().catch(() => {});
</script>
</body></html>`;

/** Protocole lupo:// : lupo://notif/page, /logo.png, /son. À appeler une fois l'app prête. */
export function brancherNotifications(): void {
  protocol.handle('lupo', (req) => {
    const u = new URL(req.url);
    if (u.host !== 'notif') return new Response('Introuvable', { status: 404 });
    if (u.pathname === '/page') return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (u.pathname === '/logo.png') return net.fetch(pathToFileURL(ressource(path.join('notification', 'logo.png'))).toString());
    if (u.pathname === '/son') return net.fetch(pathToFileURL(sonActuel()).toString(), { headers: req.headers });
    return new Response('Introuvable', { status: 404 });
  });

  ipcMain.on('notif:action', (e, action: unknown) => {
    const n = ouvertes.find((x) => x.fenetre.webContents === e.sender);
    if (n) n.finir(action === 'clic');
  });
}

// ---------- Fenêtres ----------

interface Ouverte {
  fenetre: BrowserWindow;
  finir: (clic: boolean) => void;
}
const ouvertes: Ouverte[] = [];

/** Empile les notifications depuis le bas de l'écran principal (la plus récente en bas). */
function ranger(): void {
  const z = screen.getPrimaryDisplay().workArea;
  ouvertes.forEach((n, i) => {
    const rang = ouvertes.length - 1 - i;
    if (!n.fenetre.isDestroyed()) n.fenetre.setPosition(z.x + z.width - LARG - MARGE, z.y + z.height - MARGE - HAUT - rang * (HAUT + ECART));
  });
}

/** Ramène Lupo devant (Windows refuse souvent `focus()` seul quand une autre app est au premier plan). */
function ramenerLupo(): void {
  const f = etat.fenetre;
  if (!f || f.isDestroyed()) return;
  if (f.isMinimized()) f.restore();
  f.show();
  f.setAlwaysOnTop(true);
  f.focus();
  f.setAlwaysOnTop(false);
}

const COULEUR = /^#[0-9a-f]{3,8}$/i;

/** Affiche une notification Lupo avec le son choisi ; vrai si l'utilisateur a cliqué dessus (Lupo revient alors devant). */
export function afficherNotification(d: DemandeNotification): Promise<boolean> {
  // Mode test sans capture de notification : ni fenêtre ni son pendant que l'utilisateur joue (texte dans la console).
  if (process.env.LOGICIEL_CAPTURE && !process.env.LOGICIEL_TEST_NOTIF && !process.env.LOGICIEL_VISIBLE) {
    console.log('[test] notification →', d.titre, '·', d.texte);
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    while (ouvertes.length >= MAX) ouvertes[0].finir(false);
    const couleurs: Record<string, string> = {};
    for (const [k, v] of Object.entries(d.couleurs ?? {}))
      if (/^[a-z-]{1,20}$/.test(k) && typeof v === 'string' && COULEUR.test(v.trim())) couleurs[k] = v.trim();
    let version = '';
    try {
      version = String(fs.statSync(sonActuel()).mtimeMs);
    } catch {
      /* son introuvable : la notification reste muette */
    }

    const fenetre = new BrowserWindow({
      width: LARG,
      height: HAUT,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false, // ne vole pas le clavier à l'app en cours
      alwaysOnTop: true,
      webPreferences: {
        preload: path.join(__dirname, 'preloadNotif.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    fenetre.setAlwaysOnTop(true, 'screen-saver');
    fenetre.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    fenetre.webContents.on('will-navigate', (e) => e.preventDefault());

    let fini = false;
    const n: Ouverte = {
      fenetre,
      finir: (clic) => {
        if (fini) return;
        fini = true;
        ouvertes.splice(ouvertes.indexOf(n), 1);
        if (!fenetre.isDestroyed()) fenetre.destroy();
        ranger();
        if (clic) ramenerLupo();
        resolve(clic);
      },
    };
    ouvertes.push(n);
    ranger();
    fenetre.on('closed', () => n.finir(false));
    fenetre.once('ready-to-show', () => {
      // Mode test : LOGICIEL_TEST_NOTIF=fichier.png → capture de la notification
      const capture = process.env.LOGICIEL_TEST_NOTIF;
      fenetre.showInactive();
      if (capture)
        setTimeout(() => {
          if (fenetre.isDestroyed()) return;
          void fenetre.webContents.capturePage().then((i) => fs.writeFileSync(capture, i.toPNG()));
          void fenetre.webContents
            .executeJavaScript(
              `(() => { const s = document.getElementById('son'); return s.error ? 'erreur ' + s.error.code : (s.paused ? 'en pause' : 'joue') + ', ' + s.duration.toFixed(1) + ' s'; })()`,
            )
            .then((r) => console.log('[test] son de la notification →', r));
        }, 900);
    });

    const q = new URLSearchParams({
      titre: String(d.titre ?? '').slice(0, 120),
      texte: String(d.texte ?? '').slice(0, 300),
      couleurs: JSON.stringify(couleurs),
      v: version,
      vol: String(prefsDe(lireReglagesFichier()).volumeNotification),
    });
    void fenetre.loadURL(`lupo://notif/page?${q}`);
  });
}
