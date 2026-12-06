// Liste les textes passés à t()/tr()/tn() sans traduction dans en.ts + traductions/*.ts
import fs from 'node:fs';
import path from 'node:path';
const dossier = process.argv[2];
const lire = (f) => fs.readFileSync(f, 'utf8');
const cles = new Set();
const fichiersTrad = [path.join(dossier, 'en.ts'), ...fs.readdirSync(path.join(dossier, 'traductions')).map((f) => path.join(dossier, 'traductions', f))];
// Clé entre guillemets ('Fermer': …) ou sans guillemets en début de ligne (Annuler: …)
const reChaine = /(?:(['"`])((?:\\.|(?!\1).)*)\1|^\s*([\p{L}_$][\p{L}\p{N}_$]*))\s*:/gmu;
for (const f of fichiersTrad) for (const m of lire(f).matchAll(reChaine)) cles.add((m[2] ?? m[3]).replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n'));
const manque = [];
for (const f of fs.readdirSync(dossier).filter((x) => /\.tsx?$/.test(x))) {
  const src = lire(path.join(dossier, f));
  const re = /\b(?:t|tr)\(\s*(['"])((?:\\.|(?!\1).)*)\1|\btn\(\s*[^,]+,\s*(['"])((?:\\.|(?!\3).)*)\3\s*,\s*(['"])((?:\\.|(?!\5).)*)\5/g;
  for (const m of src.matchAll(re)) {
    for (const s of m[2] !== undefined ? [m[2]] : [m[4], m[6]]) {
      const k = s.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n');
      if (!cles.has(k) && /[a-zà-ÿ]/i.test(k)) manque.push(`${f}: ${k}`);
    }
  }
}
console.log(`${cles.size} clés ; ${manque.length} textes sans traduction`);
console.log([...new Set(manque)].join('\n'));
