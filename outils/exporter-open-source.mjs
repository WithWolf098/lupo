// Pousse le code actuel vers le dépôt public WithWolf098/lupo (même dépôt que les versions).
// Usage (depuis la racine du projet) : node outils/exporter-open-source.mjs "message du commit"
// Le README, la licence et le .gitignore du dépôt public sont gardés ; les notes privées ne partent jamais.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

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

// Analyse des secrets sur les fichiers texte copiés
const motifs = [
  /sk-[A-Za-z0-9_-]{20,}/, /AIza[0-9A-Za-z_-]{30,}/, /ghp_[A-Za-z0-9]{30,}/, /github_pat_/,
  /xox[bp]-/, /AKIA[0-9A-Z]{16}/, /BEGIN (RSA |EC )?PRIVATE KEY/, /discord(app)?\.com\/api\/webhooks\/\d+/,
]
const trouves = []
for (const f of fichiers) {
  if (f === 'outils/exporter-open-source.mjs') continue // contient les motifs eux-mêmes
  if (!/\.(ts|tsx|js|mjs|json|md|cmd|ps1|py|luau|lua|yml|yaml|txt|css|html|vbs)$/i.test(f)) continue
  let texte
  try { texte = readFileSync(join(clone, f), 'utf8') } catch { continue }
  for (const re of motifs) if (re.test(texte)) trouves.push(`${f} (${re})`)
}
if (trouves.length) {
  console.error('SECRET POSSIBLE, envoi annulé :\n' + trouves.join('\n'))
  process.exit(1)
}

git(clone, 'add', '-A')
if (!git(clone, 'status', '--porcelain')) {
  console.log('Rien à envoyer : le dépôt public est déjà à jour.')
  process.exit(0)
}
git(clone, '-c', 'user.name=Lupo', '-c', 'user.email=lupo@local', 'commit', '-q', '-m',
  `${message}\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`)
execFileSync('git', ['push', 'origin', 'HEAD:main'], { cwd: clone, stdio: 'inherit' })
console.log('Dépôt public à jour :', git(clone, 'log', '--oneline', '-1'))
rmSync(dossier, { recursive: true, force: true })
