// Appelé par electron-builder avant de fabriquer un paquet (« beforePack » dans package.json) :
// une clé secrète dans le code ou dans ce qui part dans l'installateur → tout s'arrête, rien n'est envoyé.
const path = require('node:path');
const { pathToFileURL } = require('node:url');

exports.default = async () => {
  const app = path.join(__dirname, '..');
  const racine = path.join(app, '..');
  const s = await import(pathToFileURL(path.join(racine, 'outils', 'secrets.mjs')).href);
  const trouves = [...s.verifierFichiers(racine, s.fichiersDepot(racine).filter((f) => !f.startsWith('Logiciel_Memory/')))];
  // Fichiers compilés : seulement les clés reconnues (le code compressé est plein de longues chaînes normales)
  for (const d of ['dist', 'ressources']) trouves.push(...s.verifierFichiers(path.join(app, d), s.fichiersDossier(path.join(app, d)), false).map((t) => `${d}/${t}`));
  if (trouves.length) throw new Error(s.messageBlocage(trouves, 'paquet'));
  console.log('  • aucune clé secrète dans le paquet');
};
