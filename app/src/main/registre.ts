import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ApparenceProjet, Projet } from '../shared/api';
import { ecrireJson } from './fichiersJson';
import { MODELES } from './templates';

export function memeChemin(a: string, b: string): boolean {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

/** Projet roblox-ts : il a un tsconfig.json à la racine. */
export const estTypeScript = (chemin: string) => fs.existsSync(path.join(chemin, 'tsconfig.json'));

/** Liste des projets connus, dans <racine>/projets.json. */
export class Registre {
  private readonly fichier: string;

  constructor(private readonly racine: string) {
    this.fichier = path.join(racine, 'projets.json');
  }

  lire(): Projet[] {
    if (!fs.existsSync(this.fichier)) return [];
    const projets = JSON.parse(fs.readFileSync(this.fichier, 'utf8')).projets as Projet[];
    return projets
      .map((p) => ({ ...p, existe: fs.existsSync(p.chemin), typescript: estTypeScript(p.chemin) }))
      .sort((a, b) => (b.ouvertLe ?? b.creeLe).localeCompare(a.ouvertLe ?? a.creeLe));
  }

  private ecrire(projets: Projet[]): void {
    const propres = projets.map(({ existe: _e, typescript: _t, ...p }) => p);
    ecrireJson(this.fichier, { projets: propres });
  }

  ajouter(p: Projet): void {
    const projets = this.lire().filter((x) => !memeChemin(x.chemin, p.chemin));
    projets.unshift(p);
    this.ecrire(projets);
  }

  retirer(chemin: string): void {
    this.ecrire(this.lire().filter((x) => !memeChemin(x.chemin, chemin)));
  }

  /** Mode « Éditer » de l'Accueil : nom affiché, favori, icône, couleur (valeur vide = retirée). Le dossier n'est jamais renommé. */
  modifier(chemin: string, changements: ApparenceProjet): void {
    const projets = this.lire();
    const p = projets.find((x) => memeChemin(x.chemin, chemin));
    if (!p) return;
    if ('nom' in changements) {
      const n = (changements.nom ?? '').trim().slice(0, 80);
      if (!n) throw new Error('Le nom ne peut pas être vide.');
      p.nom = n;
    }
    if ('favori' in changements) p.favori = changements.favori || undefined;
    if ('icone' in changements) {
      const i = changements.icone;
      p.icone = typeof i === 'string' && i && i.length <= 300_000 ? i : undefined;
    }
    if ('couleur' in changements) p.couleur = /^#[0-9a-f]{6}$/i.test(changements.couleur ?? '') ? changements.couleur : undefined;
    this.ecrire(projets);
  }

  /** Mode « Éditer » de l'Accueil : chaque projet reçoit sa place (ceux qui manquent gardent la leur). */
  ranger(chemins: string[]): void {
    const projets = this.lire();
    chemins.forEach((c, i) => {
      const p = projets.find((x) => memeChemin(x.chemin, c));
      if (p) p.ordre = i;
    });
    this.ecrire(projets);
  }

  /** Marque le projet comme ouvert (l'ajoute s'il n'est pas connu). */
  ouvrir(chemin: string): Projet {
    const projets = this.lire();
    let p = projets.find((x) => memeChemin(x.chemin, chemin));
    if (!p) {
      p = { nom: path.basename(chemin), chemin, creeLe: new Date().toISOString() };
      projets.unshift(p);
    }
    p.ouvertLe = new Date().toISOString();
    this.ecrire(projets);
    return { ...p, existe: true, typescript: estTypeScript(chemin) };
  }

  creer(nom: string, parent: string, modele = 'complet'): Projet {
    nom = nom.trim();
    if (!nom || /[<>:"/\\|?*]/.test(nom)) throw new Error('Nom de projet invalide (caractères interdits : < > : " / \\ | ? *)');
    const chemin = path.join(parent, nom);
    if (fs.existsSync(chemin) && fs.readdirSync(chemin).length > 0) {
      throw new Error(`Le dossier « ${chemin} » existe déjà et n'est pas vide.`);
    }
    const m = MODELES.find((x) => x.id === modele) ?? MODELES[0];
    for (const [rel, contenu] of Object.entries(m.fichiers(nom, this.racine))) {
      const abs = path.join(chemin, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, contenu, 'utf8');
    }
    const projet: Projet = { nom, chemin, creeLe: new Date().toISOString() };
    this.ajouter(projet);
    return { ...projet, typescript: estTypeScript(chemin) };
  }
}
