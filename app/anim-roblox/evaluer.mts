// Évalue cas.json avec le moteur JavaScript (comme l'aperçu) ; comparé au Luau par generer.mjs.
import fs from 'node:fs';
import path from 'node:path';
const dossier = process.argv[2];
const { creerMoteur, STYLES_EASE, DIRECTIONS_EASE } = await import(path.join(dossier, 'moteurAnim.mts').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
const L = { sin: Math.sin, cos: Math.cos, sqrt: Math.sqrt, exp: Math.exp, pow: Math.pow, floor: Math.floor, abs: Math.abs, pi: Math.PI,
  estNombre: (v: unknown) => typeof v === 'number', estTexte: (v: unknown) => typeof v === 'string', estBooleen: (v: unknown) => typeof v === 'boolean',
  estTableau: (v: unknown) => Array.isArray(v), estObjet: (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v),
  taille: (t: unknown[]) => t.length, enTexte: (n: number) => String(n) };
const M = creerMoteur(L as never);
const cas = JSON.parse(fs.readFileSync(path.join(dossier, 'cas.json'), 'utf8'));
const sortie: unknown[] = [];
STYLES_EASE.forEach((s: string) => DIRECTIONS_EASE.forEach((d: string) => cas.x.forEach((x: number, i: number) =>
  sortie.push({ cle: `courbe:${s}.${d}:${i}`, n: [M.courbe(M.lireEase(`${s}.${d}`, [], ''), x, x)] }))));
cas.ressorts.forEach((r: number[], k: number) => cas.temps.forEach((t: number, i: number) =>
  sortie.push({ cle: `ressort:${k}:${i}`, n: [M.courbe(M.lireEase(['Ressort', r[0], r[1]], [], ''), 0, t)] })));
cas.compteurs.forEach((v: number, i: number) => ['entier', 'milliers', 'court'].forEach((f) => sortie.push({ cle: `compteur:${i}:${f}`, texte: M.formaterCompteur(v, f) })));
cas.clips.forEach((liste: unknown, c: number) => {
  const r = M.compiler(liste, 'Test');
  sortie.push({ cle: `erreurs:${c}`, erreurs: r.erreurs.length });
  r.clips.forEach((clip: any, k: number) => clip.pistes.forEach((p: any, pi: number) => [0, 1, 2].forEach((idx) => cas.temps.forEach((t: number, ti: number) => {
    const v = M.valeurPiste(clip, p, t, idx);
    const e: Record<string, unknown> = { cle: `c${c}:k${k}:p${pi}:i${idx}:t${ti}:${v.prop}` };
    if (v.nombres) e.n = v.nombres;
    else if (typeof v.brut === 'string' || typeof v.brut === 'boolean') e.texte = String(v.brut);
    sortie.push(e);
  }))));
  r.clips.forEach((clip: any, k: number) => [1, 3].forEach((nb) => sortie.push({ cle: `duree:${c}:${k}:${nb}`, n: [M.dureeTotale(clip, nb)] })));
});
console.log(JSON.stringify(sortie));
