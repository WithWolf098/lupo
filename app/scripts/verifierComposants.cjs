// Avant une publication : failles connues dans les composants (npm audit). Grave ou critique → arrêt.
const { execSync } = require('node:child_process');

// Failles sans effet dans Lupo, vérifiées à la main. À relire de temps en temps.
// Par emplacement exact : la même faille ailleurs bloque quand même.
const ACCEPTEES = {
  'node_modules/jsdom': 'partie Node de fabric : absente de Lupo (l’éditeur tourne dans la fenêtre)',
  'node_modules/parse5': 'utilisé seulement par jsdom',
  'node_modules/fabric': 'signalé seulement à cause de jsdom',
  'node_modules/tar': 'outil d’electron-builder (archives officielles, sur ce PC) : absent de Lupo ; pas de correctif compatible (2026-12-26)',
  'node_modules/monaco-editor/node_modules/dompurify': 'failles de SAFE_FOR_TEMPLATES / IN_PLACE, options que Monaco n’utilise pas (2026-12-26)',
};

let brut;
try {
  brut = execSync('npm audit --json', { cwd: require('node:path').join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 });
} catch (e) {
  brut = e.stdout; // npm sort en erreur dès qu'il trouve une faille
}
let failles;
try {
  failles = JSON.parse(brut).vulnerabilities;
} catch {}
if (!failles) {
  console.error('Contrôle des composants impossible (pas d’internet ?) : publication arrêtée, réessaie.');
  process.exit(1);
}
const graves = Object.entries(failles).filter(([, v]) => ['high', 'critical'].includes(v.severity) && v.nodes.some((n) => !ACCEPTEES[n]));
if (graves.length) {
  console.error(`\nFAILLE GRAVE dans un composant, publication arrêtée :\n${graves.map(([n, v]) => `  - ${n} (${v.severity}) : ${v.via.map((x) => x.title ?? `par ${x}`).slice(0, 2).join(' ; ')}`).join('\n')}\nEssaie « npm audit fix » dans app/, puis teste Lupo.\n`);
  process.exit(1);
}
console.log('Composants : aucune faille grave.');
