#!/usr/bin/env node
// Outil en ligne de commande de la bibliothèque d'assets (utilisé par Claude dans tous les projets).
// Même format d'index que l'extension VS Code (extension/src/library.ts).
//
//   node bibli.mjs liste [type]
//   node bibli.mjs chercher <mots...>
//   node bibli.mjs ajouter <fichier> [--nom "..."] [--type modele|image|son|musique|script|autre]
//                          [--tags a,b] [--source blender] [--miniature rendu.png] [--roblox-id 123]
//   node bibli.mjs projet <id> <dossier du projet>
//   node bibli.mjs id-roblox <id> <assetId>
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Dossier de stockage : donné par le logiciel (bibli.cmd / agents), sinon le dossier au-dessus de outils/.
const RACINE = process.env.LOGICIEL_RACINE
  ? path.resolve(process.env.LOGICIEL_RACINE)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOSSIER = path.join(RACINE, 'Bibliotheque');
const INDEX = path.join(DOSSIER, 'bibliotheque.json');
const DOSSIERS = { modele: 'Modeles', image: 'Images', son: 'Sons', musique: 'Musiques', script: 'Scripts', autre: 'Autres' };
const EXT = {
  '.fbx': 'modele', '.obj': 'modele', '.glb': 'modele', '.gltf': 'modele', '.blend': 'modele', '.rbxm': 'modele', '.rbxmx': 'modele',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.tga': 'image', '.bmp': 'image',
  '.mp3': 'son', '.ogg': 'son', '.wav': 'son', '.flac': 'son',
  '.luau': 'script', '.lua': 'script',
};

function erreur(msg) {
  console.error('Erreur : ' + msg);
  process.exit(1);
}

function lire() {
  if (!fs.existsSync(INDEX)) return [];
  return JSON.parse(fs.readFileSync(INDEX, 'utf8')).items;
}

function ecrire(items) {
  fs.mkdirSync(DOSSIER, { recursive: true });
  fs.writeFileSync(INDEX + '.tmp', JSON.stringify({ version: 1, items }, null, 2), 'utf8');
  fs.renameSync(INDEX + '.tmp', INDEX);
}

function options(args) {
  const o = { _: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) o[args[i].slice(2)] = args[++i];
    else o._.push(args[i]);
  }
  return o;
}

function ligne(a) {
  const roblox = a.robloxId ? ` rbxassetid://${a.robloxId}` : '';
  const tags = a.tags.length ? ` [${a.tags.join(', ')}]` : '';
  return `${a.id}  ${a.type.padEnd(7)}  ${a.nom}${tags}${roblox}\n          ${path.join(DOSSIER, a.fichier)}`;
}

function trouver(items, id) {
  const a = items.find((x) => x.id === id);
  if (!a) erreur(`aucun asset avec l'id ${id}`);
  return a;
}

const [cmd, ...reste] = process.argv.slice(2);
const o = options(reste);

switch (cmd) {
  case 'liste': {
    const items = lire().filter((a) => !o._[0] || a.type === o._[0]);
    console.log(items.length ? items.map(ligne).join('\n') : 'Bibliothèque vide.');
    break;
  }

  case 'chercher': {
    const mots = o._.map((m) => m.toLowerCase());
    if (!mots.length) erreur('donne au moins un mot');
    const items = lire().filter((a) => {
      const texte = [a.nom, a.type, a.source ?? '', ...a.tags].join(' ').toLowerCase();
      return mots.every((m) => texte.includes(m));
    });
    console.log(items.length ? items.map(ligne).join('\n') : 'Aucun résultat.');
    break;
  }

  case 'ajouter': {
    const source = o._[0] && path.resolve(o._[0]);
    if (!source || !fs.existsSync(source)) erreur(`fichier introuvable : ${o._[0] ?? '(aucun)'}`);
    const type = o.type ?? EXT[path.extname(source).toLowerCase()] ?? 'autre';
    if (!DOSSIERS[type]) erreur(`type inconnu : ${type}`);

    const dossier = path.join(DOSSIER, DOSSIERS[type]);
    fs.mkdirSync(dossier, { recursive: true });
    const ext = path.extname(source);
    const base = path.basename(source, ext);
    let cible = path.join(dossier, base + ext);
    for (let i = 2; fs.existsSync(cible); i++) cible = path.join(dossier, `${base}-${i}${ext}`);
    fs.copyFileSync(source, cible);

    const id = randomUUID().slice(0, 8);
    let miniature;
    if (o.miniature) {
      if (!fs.existsSync(o.miniature)) erreur(`miniature introuvable : ${o.miniature}`);
      const dest = path.join(DOSSIER, 'Miniatures', id + path.extname(o.miniature));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(o.miniature, dest);
      miniature = path.relative(DOSSIER, dest);
    }

    const asset = {
      id,
      nom: o.nom?.trim() || base,
      type,
      fichier: path.relative(DOSSIER, cible),
      miniature,
      tags: (o.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
      source: o.source,
      robloxId: o['roblox-id'],
      creeLe: new Date().toISOString(),
      utiliseDans: [],
    };
    const items = lire();
    items.unshift(asset);
    ecrire(items);
    console.log('Ajouté :\n' + ligne(asset));
    break;
  }

  case 'projet': {
    const [id, projetBrut] = o._;
    if (!id || !projetBrut) erreur('usage : projet <id> <dossier du projet>');
    const projet = path.resolve(projetBrut);
    if (!fs.existsSync(projet)) erreur(`dossier introuvable : ${projet}`);
    const items = lire();
    const a = trouver(items, id);

    const dossier = path.join(projet, 'assets', DOSSIERS[a.type]);
    fs.mkdirSync(dossier, { recursive: true });
    const cible = path.join(dossier, path.basename(a.fichier));
    fs.copyFileSync(path.join(DOSSIER, a.fichier), cible);

    const manifestePath = path.join(projet, 'assets', 'assets.json');
    const manifeste = fs.existsSync(manifestePath) ? JSON.parse(fs.readFileSync(manifestePath, 'utf8')) : { items: [] };
    manifeste.items = manifeste.items.filter((x) => x.id !== a.id);
    manifeste.items.push({ id: a.id, nom: a.nom, type: a.type, fichier: path.relative(projet, cible).replace(/\\/g, '/'), robloxId: a.robloxId });
    fs.writeFileSync(manifestePath, JSON.stringify(manifeste, null, 2), 'utf8');

    if (!a.utiliseDans.some((p) => path.resolve(p).toLowerCase() === projet.toLowerCase())) {
      a.utiliseDans.push(projet);
      ecrire(items);
    }
    console.log(`Copié dans ${cible}`);
    break;
  }

  case 'id-roblox': {
    const [id, assetId] = o._;
    const propre = (assetId ?? '').replace('rbxassetid://', '');
    if (!id || !/^\d+$/.test(propre)) erreur('usage : id-roblox <id> <assetId numérique>');
    const items = lire();
    trouver(items, id).robloxId = propre;
    ecrire(items);
    console.log(`${id} → rbxassetid://${propre}`);
    break;
  }

  default:
    console.log(`Commandes : liste [type] | chercher <mots> | ajouter <fichier> [--nom --type --tags --source --miniature --roblox-id] | projet <id> <dossier> | id-roblox <id> <assetId>
Bibliothèque : ${DOSSIER}`);
}
