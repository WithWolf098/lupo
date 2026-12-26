import * as fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Données partagées du radar : un serveur (dépôt GitHub `lupo-radar`, GitHub Actions) fait les relevés toutes les 30 min,
 * même Lupo fermé, et publie :
 * - `etat.json` : la liste des fichiers ci-dessous ;
 * - `radar.db.gz` : sa base complète (pour un Lupo qui n'a rien ou qui a été fermé plus de 2 jours) ;
 * - `lot-<t>.db.gz` : ce qui a changé pendant un relevé (gardés 48 h).
 * Lupo télécharge ce qui lui manque et le fusionne dans sa propre base (ses favoris et alertes restent chez lui).
 */
export const SERVEUR_RADAR = process.env.LUPO_RADAR_SERVEUR ?? 'https://github.com/WithWolf098/lupo-radar/releases/download/donnees';

export interface LotServeur {
  fichier: string;
  /** Changements après `depuis` et jusqu'à `jusqua` (ms). */
  depuis: number;
  jusqua: number;
}

export interface EtatServeur {
  v: 1;
  /** Fin du dernier relevé publié (ms). */
  maj: number;
  /** Début du dernier relevé (ms) : le suivant part 30 min après. */
  cycle?: number;
  base?: { fichier: string; jusqua: number; taille: number };
  lots: LotServeur[];
}

/** Colonnes d'un jeu échangées (les indicateurs calculés ne le sont pas : chaque Lupo les recalcule). */
const COLONNES = [
  'id',
  'place',
  'nom',
  'createur',
  'createurId',
  'createurType',
  'genre',
  'cree',
  'maj',
  'visites',
  'favoris',
  'haut',
  'bas',
  'joueurs',
  'vu',
  'decouvert',
  'source',
  'suivi',
  'sponsor',
  'record',
  'votesLe',
  'icone',
  'iconeLe',
  'semblables',
  'partN1',
  'semblablesListe',
  'semblablesLe',
];
/** Colonnes qui viennent du dernier relevé : prises au serveur seulement si son relevé est plus récent. */
const DU_RELEVE = ['nom', 'place', 'createur', 'createurId', 'createurType', 'genre', 'cree', 'maj', 'visites', 'favoris', 'joueurs', 'vu', 'suivi'];

/**
 * Entre deux paquets d'écriture : laisse passer les demandes en attente (ouvrir l'onglet, une fiche…). Courte, car le radar
 * a son propre thread (`radarThread.ts`) : SQLite ne bloque plus que lui.
 */
export const respirer = () => new Promise<void>((ok) => setTimeout(ok, 2));

/** Part faite d'une boucle de rowid `a` à `b`. */
const part = (i: number, a: number | null, b: number) => Math.min(1, (i - (a ?? 1)) / Math.max(1, b - (a ?? 1)));

function transaction(db: DatabaseSync, f: () => void): void {
  db.exec('BEGIN');
  try {
    f();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/**
 * Serveur : écrit dans `fichier` (nouvelle base SQLite) ce qui a changé après `depuis`.
 * Icône et jeux semblables seulement s'ils ont été relus depuis (sinon vides : le client garde les siens).
 */
export function exporterLot(db: DatabaseSync, fichier: string, depuis: number, jourMin: number): void {
  fs.rmSync(fichier, { force: true });
  db.prepare('ATTACH DATABASE ? AS l').run(fichier);
  try {
    const frais = (le: string, col: string) => `CASE WHEN COALESCE(${le}, 0) > ${Number(depuis)} THEN ${col} END AS ${col}`;
    const cols = COLONNES.map((c) =>
      c === 'icone' || c === 'iconeLe'
        ? frais('iconeLe', c)
        : ['semblables', 'partN1', 'semblablesListe', 'semblablesLe'].includes(c)
          ? frais('semblablesLe', c)
          : c,
    );
    db.prepare(
      `CREATE TABLE l.jeux AS SELECT ${cols.join(', ')} FROM jeux
       WHERE vu > ? OR decouvert > ? OR votesLe > ? OR iconeLe > ? OR semblablesLe > ?`,
    ).run(depuis, depuis, depuis, depuis, depuis);
    db.prepare('CREATE TABLE l.releves AS SELECT jeu, t, joueurs, visites FROM releves WHERE t > ?').run(depuis);
    db.prepare('CREATE TABLE l.jours AS SELECT jeu, jour, mediane, max, n FROM jours WHERE jour >= ?').run(jourMin);
    db.prepare('CREATE TABLE l.createurs AS SELECT cle, verifieLe FROM createurs WHERE verifieLe > ?').run(depuis);
    db.exec("CREATE TABLE l.meta AS SELECT cle, valeur FROM meta WHERE cle = 'premierReleve'");
  } finally {
    db.exec('DETACH DATABASE l');
  }
}

/**
 * Lupo : fusionne une base du serveur (complète ou lot) dans la sienne. Le plus récent gagne, rien n'est effacé.
 * Par paquets (la base bloque Lupo pendant une écriture). Renvoie le premier relevé du serveur (âge de son historique).
 */
/** `apresPaquet` : appelé entre deux paquets avec l'avancement (0 à 1) ; le Lupo y fait recopier le journal WAL (voir radar.ts). */
export async function fusionner(
  db: DatabaseSync,
  fichier: string,
  relevesDepuis: number,
  apresPaquet: (avance: number) => Promise<void> = async () => {},
): Promise<{ jeux: number; releves: number; premier: number | null }> {
  db.prepare('ATTACH DATABASE ? AS s').run(fichier);
  try {
    const tables = new Set((db.prepare("SELECT name FROM s.sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
    const condition = `COALESCE(excluded.vu, 0) >= COALESCE(jeux.vu, 0)`;
    const maj = [
      ...DU_RELEVE.map((c) => `${c} = CASE WHEN ${condition} THEN COALESCE(excluded.${c}, jeux.${c}) ELSE jeux.${c} END`),
      ...['haut', 'bas', 'votesLe'].map(
        (c) => `${c} = CASE WHEN COALESCE(excluded.votesLe, 0) > COALESCE(jeux.votesLe, 0) THEN excluded.${c} ELSE jeux.${c} END`,
      ),
      ...['icone', 'iconeLe'].map(
        (c) =>
          `${c} = CASE WHEN excluded.icone IS NOT NULL AND COALESCE(excluded.iconeLe, 0) > COALESCE(jeux.iconeLe, 0) THEN excluded.${c} ELSE jeux.${c} END`,
      ),
      ...['semblables', 'partN1', 'semblablesListe', 'semblablesLe'].map(
        (c) => `${c} = CASE WHEN COALESCE(excluded.semblablesLe, 0) > COALESCE(jeux.semblablesLe, 0) THEN excluded.${c} ELSE jeux.${c} END`,
      ),
      'decouvert = MIN(COALESCE(jeux.decouvert, excluded.decouvert), COALESCE(excluded.decouvert, jeux.decouvert))',
      'source = COALESCE(jeux.source, excluded.source)',
      'sponsor = NULLIF(MAX(COALESCE(jeux.sponsor, 0), COALESCE(excluded.sponsor, 0)), 0)',
      'record = MAX(COALESCE(jeux.record, 0), COALESCE(excluded.record, 0))',
    ];
    let jeux = 0;
    if (tables.has('jeux')) {
      // Par paquets de 1 000 jeux (l'id est l'identifiant Roblox, très espacé : on découpe sur la liste des id réels).
      const ids = (db.prepare('SELECT id FROM s.jeux ORDER BY id').all() as { id: number }[]).map((r) => r.id);
      const st = db.prepare(`INSERT INTO jeux (${COLONNES.join(', ')}) SELECT ${COLONNES.join(', ')} FROM s.jeux WHERE id BETWEEN ? AND ?
                 ON CONFLICT(id) DO UPDATE SET ${maj.join(', ')}`);
      for (let i = 0; i < ids.length; i += 1_000) {
        transaction(db, () => {
          st.run(ids[i], ids[Math.min(i + 999, ids.length - 1)]);
        });
        await respirer();
        await apresPaquet(0.4 * Math.min(1, (i + 1_000) / ids.length));
      }
      jeux = ids.length;
      // Favoris : toujours suivis de près ici, même si le serveur ne les suit plus.
      db.exec("UPDATE jeux SET suivi = 1 WHERE suivi = 0 AND id IN (SELECT CAST(cle AS INTEGER) FROM favoris WHERE type = 'jeu')");
    }
    let releves = 0;
    if (tables.has('releves')) {
      const b = db.prepare('SELECT MIN(rowid) AS a, MAX(rowid) AS b FROM s.releves').get() as { a: number | null; b: number | null };
      const st = db.prepare(
        `INSERT INTO releves (jeu, t, joueurs, visites)
         SELECT r.jeu, r.t, r.joueurs, r.visites FROM s.releves r
         WHERE r.rowid BETWEEN ? AND ? AND r.t >= ? AND NOT EXISTS (SELECT 1 FROM releves x WHERE x.jeu = r.jeu AND x.t = r.t)`,
      );
      for (let i = b.a ?? 1; b.b !== null && i <= b.b; i += 10_000) {
        transaction(db, () => {
          releves += Number(st.run(i, i + 9_999, relevesDepuis).changes); // ~0,3 s par paquet (pas moins avec 5 000 : essayé le 2026-12-02)
        });
        await respirer();
        await apresPaquet(0.4 + 0.3 * part(i + 10_000, b.a, b.b));
      }
    }
    if (tables.has('jours')) {
      const b = db.prepare('SELECT MIN(rowid) AS a, MAX(rowid) AS b FROM s.jours').get() as { a: number | null; b: number | null };
      const st = db.prepare(`INSERT INTO jours (jeu, jour, mediane, max, n) SELECT jeu, jour, mediane, max, n FROM s.jours WHERE rowid BETWEEN ? AND ?
                 ON CONFLICT(jeu, jour) DO UPDATE SET mediane = excluded.mediane, max = excluded.max, n = excluded.n WHERE excluded.n > jours.n`);
      for (let i = b.a ?? 1; b.b !== null && i <= b.b; i += 10_000) {
        transaction(db, () => {
          st.run(i, i + 9_999);
        });
        await respirer();
        await apresPaquet(0.7 + 0.3 * part(i + 10_000, b.a, b.b));
      }
    }
    if (tables.has('createurs'))
      db.exec(`INSERT INTO createurs (cle, verifieLe) SELECT cle, verifieLe FROM s.createurs WHERE true
               ON CONFLICT(cle) DO UPDATE SET verifieLe = MAX(createurs.verifieLe, excluded.verifieLe)`);
    let premier: number | null = null;
    if (tables.has('meta')) {
      const p = db.prepare("SELECT valeur FROM s.meta WHERE cle = 'premierReleve'").get() as { valeur: string } | undefined;
      premier = Number(p?.valeur) || null;
    }
    return { jeux, releves, premier };
  } finally {
    db.exec('DETACH DATABASE s');
  }
}
