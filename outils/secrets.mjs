// Détecteur de clés secrètes : bloque un envoi (code public, installateur) ou un commit si une clé traîne.
// Usage : node outils/secrets.mjs --depot   → fichiers du dossier courant (suivis ou nouveaux, hors .gitignore)
//         node outils/secrets.mjs --index   → lignes ajoutées par le commit en cours (hook pre-commit)
// Aussi appelé par exporter-open-source.mjs et app/scripts/avantPaquet.cjs.
// La clé trouvée n'est jamais affichée en entier.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MOTIFS = [
  // « eyJhbGciOi » en base64, selon sa position : toutes les clés Open Cloud récentes le contiennent
  ['clé Roblox Open Cloud', /[A-Za-z0-9+/=]*(?:ZXlKaGJHY2lPa|V5SmhiR2NpT2|leUpoYkdjaU9p)[A-Za-z0-9+/=]{20,}/],
  ['cookie de compte Roblox', /_\|WARNING:-DO-NOT-SHARE[^\s"'`]{10,}/],
  ['clé Claude / OpenAI', /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}/],
  ['clé ElevenLabs', /(?<![A-Za-z0-9])sk_[a-f0-9]{40,}/],
  ['clé Meshy', /(?<![A-Za-z0-9])msy_[A-Za-z0-9]{20,}/],
  ['clé Google', /AIza[0-9A-Za-z_-]{30,}/],
  ['jeton GitHub', /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['webhook Discord', /discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9_-]{20,}/],
  ['jeton de bot Discord', /(?<![A-Za-z0-9])[MNO][A-Za-z0-9_-]{23,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/],
  ['jeton de connexion (JWT)', /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['jeton Slack', /xox[abprs]-[A-Za-z0-9-]{10,}/],
  ['clé AWS', /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/],
  ['clé privée', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
]
const INTERDITS = /(^|\/)(\.env(\..+)?|\.dev\.vars|\.npmrc|reglages\.json|settings\.local\.json|[^/]+\.(pem|key|pfx|p12))$/i
const SANS_SUSPECTS = /(^|\/)package-lock\.json$|\.svg$/i // empreintes et tracés : longues chaînes normales

const masque = (s) => `${s.slice(0, 6)}… (${s.length} caractères)`

/** Longue chaîne au hasard entre guillemets : sans doute une clé d'un service inconnu. « secret-ok » sur la ligne = vérifiée. */
function suspecte(ligne) {
  if (ligne.includes('secret-ok')) return
  for (const [, s] of ligne.matchAll(/["'`]([A-Za-z0-9+/=_-]{40,200})["'`]/g)) {
    if (!/[a-z]/.test(s) || !/[A-Z]/.test(s) || !/\d/.test(s) || s.includes('ABCDEFGHIJKLMNOP')) continue
    const n = {}
    for (const c of s) n[c] = (n[c] ?? 0) + 1
    const hasard = -Object.values(n).reduce((t, x) => t + (x / s.length) * Math.log2(x / s.length), 0)
    if (hasard > 4.3 && s.split('/').length < 5) return s
  }
}

/** Clés trouvées dans une ligne. `suspects` : cherche aussi les longues chaînes au hasard (code source seulement). */
export function chercherLigne(ligne, suspects = true) {
  const l = []
  for (const [nom, re] of MOTIFS) {
    const m = re.exec(ligne)
    if (m) l.push(`${nom} : ${masque(m[0])}`)
  }
  const s = suspects && !l.length ? suspecte(ligne) : undefined
  if (s) l.push(`chaîne suspecte : ${masque(s)}`)
  return l
}

/** Vérifie des fichiers (chemins relatifs à `base`) ; renvoie « fichier:ligne → quoi ». */
export function verifierFichiers(base, fichiers, suspects = true) {
  const trouves = []
  for (const f of fichiers) {
    if (INTERDITS.test(f)) trouves.push(`${f} → fichier privé, ne doit pas partir`)
    const texte = readFileSync(join(base, f), 'latin1') // tout est lu, même les binaires
    const avecSuspects = suspects && !SANS_SUSPECTS.test(f) && !texte.includes('\0')
    texte.split('\n').forEach((ligne, i) => {
      for (const t of chercherLigne(ligne, avecSuspects)) trouves.push(`${f}:${i + 1} → ${t}`)
    })
  }
  return trouves
}

const git = (cwd, ...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })

export const fichiersDepot = (base) =>
  git(base, 'ls-files', '-co', '--exclude-standard', '-z').split('\0').filter((f) => f && existsSync(join(base, f)) && statSync(join(base, f)).isFile())

export const fichiersDossier = (base) =>
  readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(resolve(base).length + 1).replaceAll('\\', '/'))

/** Lignes ajoutées par le commit en cours. */
export function verifierIndex(base) {
  const trouves = git(base, 'diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0')
    .filter((f) => INTERDITS.test(f)).map((f) => `${f} → fichier privé, ne doit pas partir`)
  let f = ''
  let n = 0
  let entete = false
  for (const ligne of git(base, 'diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--no-prefix', '--text', '--diff-filter=ACMR').split('\n')) {
    if (ligne.startsWith('diff --git ')) entete = true
    else if (entete && ligne.startsWith('+++ ')) f = ligne.slice(4).trim()
    else if (ligne.startsWith('@@')) {
      entete = false
      n = Number(/\+(\d+)/.exec(ligne)?.[1] ?? 0)
    } else if (!entete && ligne.startsWith('+')) {
      for (const t of chercherLigne(ligne.slice(1), !SANS_SUSPECTS.test(f))) trouves.push(`${f}:${n} → ${t}`)
      n++
    }
  }
  return trouves
}

export const messageBlocage = (trouves, quoi) =>
  `\nSECRET POSSIBLE, ${quoi} annulé :\n${trouves.map((t) => `  - ${t}`).join('\n')}\n` +
  'Retire la clé du code (si elle est déjà partie quelque part : la révoquer aussi). Fausse alerte « chaîne suspecte » : ajouter « secret-ok » en commentaire sur la ligne.\n'

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const index = process.argv.includes('--index')
  if (!index && !process.argv.includes('--depot')) {
    console.error('Usage : node outils/secrets.mjs --depot | --index')
    process.exit(2)
  }
  const base = git(process.cwd(), 'rev-parse', '--show-toplevel').trim()
  const trouves = index ? verifierIndex(base) : verifierFichiers(base, fichiersDepot(base))
  if (trouves.length) {
    console.error(messageBlocage(trouves, index ? 'commit' : 'envoi'))
    process.exit(1)
  }
  if (!index) console.log('Aucune clé trouvée.')
}
