// Génère le module du jeu AnimLupo (TypeScript + Luau) depuis le moteur partagé de Lupo, puis vérifie que le Luau
// donne EXACTEMENT les mêmes valeurs que le JavaScript de l'aperçu (Lune).
//   cd app/anim-roblox && npm install (une fois) && node generer.mjs
// Sorties : app/ressources/skills/apercus/AnimLupo.ts et AnimLupo.luau (à ne pas modifier à la main).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(ici, '..');
const sortie = path.join(app, 'ressources', 'skills', 'apercus');
const lune = path.join(app, '..', 'outils', 'lune.exe');

const moteur = fs.readFileSync(path.join(app, 'src', 'shared', 'moteurAnim.ts'), 'utf8');
const applicateur = fs.readFileSync(path.join(ici, 'applicateur.ts'), 'utf8').replace(/^import [^\n]*moteurAnim[^\n]*\n/m, '');

const entete = `AnimLupo : joue dans le jeu les animations « LupoClips » de l'aperçu de Lupo (même moteur, mêmes formules).
Généré par Lupo depuis son moteur d'animation : NE PAS MODIFIER À LA MAIN (une nouvelle copie remplace l'ancienne).
Côté CLIENT, une fois l'écran dans PlayerGui :
  TypeScript : import { brancherAnimations } from "shared/AnimLupo"; brancherAnimations(ecran);
  Luau       : require(ReplicatedStorage.AnimLupo).brancherAnimations(ecran)
Renvoie une fonction qui arrête les animations. Les erreurs de format s'affichent dans la sortie (warn).`;
const enteteTs = `${entete
  .split('\n')
  .map((l) => `// ${l}`)
  .join('\n')}\n`;

// 1. Sources roblox-ts : le module complet + le moteur seul (pour le test Lune).
const src = path.join(ici, 'src', 'shared');
fs.rmSync(path.join(ici, 'src'), { recursive: true, force: true });
fs.rmSync(path.join(ici, 'out'), { recursive: true, force: true });
fs.mkdirSync(src, { recursive: true });
const complet = `${enteteTs}\n${moteur}\n${applicateur}`;
fs.writeFileSync(path.join(src, 'AnimLupo.ts'), complet);
fs.writeFileSync(path.join(src, 'MoteurAnim.ts'), moteur);

// 2. Compilation.
try {
  execFileSync(process.execPath, [path.join(ici, 'node_modules', 'roblox-ts', 'out', 'CLI', 'cli.js'), 'build'], { cwd: ici, stdio: 'pipe' });
} catch (e) {
  console.error(String(e.stdout ?? ''), String(e.stderr ?? ''));
  console.error('✗ roblox-ts refuse le code (voir ci-dessus).');
  process.exit(1);
}
const luau = fs.readFileSync(path.join(ici, 'out', 'shared', 'AnimLupo.luau'), 'utf8');
const code = luau.replace(/--[^\n]*/g, '');
for (const [motif, quoi] of [
  [/\bTS\./, 'la bibliothèque d’exécution de roblox-ts (TS.…)'],
  [/\brequire\(/, 'un require'],
]) {
  if (motif.test(code)) {
    console.error(`✗ Le Luau généré utilise ${quoi} : il doit rester autonome. Simplifie le code concerné.`);
    process.exit(1);
  }
}

// 3. Même résultat en JavaScript et en Luau.
const dossierTest = path.join(ici, '.test');
fs.rmSync(dossierTest, { recursive: true, force: true });
fs.mkdirSync(dossierTest);
fs.writeFileSync(path.join(dossierTest, 'moteurAnim.mts'), moteur);
fs.copyFileSync(path.join(ici, 'cas.json'), path.join(dossierTest, 'cas.json'));
const js = execFileSync(process.execPath, ['--experimental-transform-types', '--no-warnings', path.join(ici, 'evaluer.mts'), dossierTest], { encoding: 'utf8' });
const lu = execFileSync(lune, ['run', path.join(ici, 'evaluer.luau'), path.join(dossierTest, 'cas.json')], { cwd: ici, encoding: 'utf8' });
const a = JSON.parse(js);
const b = JSON.parse(lu);
let ecarts = 0;
if (a.length !== b.length) {
  console.error(`✗ ${a.length} valeurs en JavaScript, ${b.length} en Luau.`);
  process.exit(1);
}
for (let i = 0; i < a.length; i++) {
  const x = a[i];
  const y = b[i];
  const memes =
    x.cle === y.cle &&
    x.texte === y.texte &&
    (x.n ?? []).length === (y.n ?? []).length &&
    (x.n ?? []).every((v, j) => Math.abs(v - y.n[j]) < 1e-9) &&
    (x.erreurs ?? 0) === (y.erreurs ?? 0);
  if (!memes) {
    if (ecarts < 10) console.error('écart', JSON.stringify(x), JSON.stringify(y));
    ecarts++;
  }
}
if (ecarts) {
  console.error(`✗ ${ecarts} valeur(s) différente(s) entre l'aperçu (JS) et le jeu (Luau).`);
  process.exit(1);
}

// 4. Copie dans le skill.
const enteteLuau = `${entete
  .split('\n')
  .map((l) => `-- ${l}`)
  .join('\n')}\n`;
fs.writeFileSync(path.join(sortie, 'AnimLupo.ts'), complet);
fs.writeFileSync(path.join(sortie, 'AnimLupo.luau'), `${enteteLuau}${luau}`);
fs.rmSync(dossierTest, { recursive: true, force: true });
console.log(`✓ AnimLupo généré (${a.length} valeurs identiques en JavaScript et en Luau).`);
