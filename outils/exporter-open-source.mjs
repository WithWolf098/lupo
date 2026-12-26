// Pousse le code actuel vers le dépôt public WithWolf098/lupo (même dépôt que les versions).
// Usage (depuis la racine du projet) : node outils/exporter-open-source.mjs "message du commit"
// Le README, la licence et le .gitignore du dépôt public sont gardés ; les notes privées ne partent jamais.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { messageBlocage, verifierFichiers } from './secrets.mjs'

const racine = process.cwd()
const message = process.argv[2] || 'Mise à jour du code'
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim()

const exclus = [/^Logiciel_Memory\//, /(^|\/)\.wrangler\//, /^CLAUDE\.md$/, /^README\.md$/, /^\.gitignore$/, /^LICENSE$/]
const fichiers = git(racine, 'ls-files', '-co', '--exclude-standard', '-z')
  .split('\0')
  .filter((f) => f && !exclus.some((re) => re.test(f)))

const dossier = mkdtempSync(join(tmpdir(), 'lupo-public-'))
const clone = join(dossier, 'lupo')
execFileSync('gh', ['repo', 'clone', 'WithWolf098/lupo', clone], { stdio: 'inherit' })

const gardes = new Set(['.git', 'README.md', 'LICENSE', '.gitignore'])
for (const nom of readdirSync(clone)) if (!gardes.has(nom)) rmSync(join(clone, nom), { recursive: true, force: true })
for (const f of fichiers) {
  const cible = join(clone, f)
  mkdirSync(dirname(cible), { recursive: true })
  cpSync(join(racine, f), cible)
}

// Clé secrète dans un fichier copié → rien n'est envoyé
const trouves = verifierFichiers(clone, fichiers)
if (trouves.length) {
  console.error(messageBlocage(trouves, 'envoi'))
  rmSync(dossier, { recursive: true, force: true })
  process.exit(1)
}

git(clone, 'add', '-A')
if (!git(clone, 'status', '--porcelain')) {
  console.log('Rien à envoyer : le dépôt public est déjà à jour.')
  process.exit(0)
}
git(clone, '-c', 'user.name=Lupo', '-c', 'user.email=lupo@local', 'commit', '-q', '-m',
  `${message}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`)
execFileSync('git', ['push', 'origin', 'HEAD:main'], { cwd: clone, stdio: 'inherit' })
console.log('Dépôt public à jour :', git(clone, 'log', '--oneline', '-1'))
rmSync(dossier, { recursive: true, force: true })
