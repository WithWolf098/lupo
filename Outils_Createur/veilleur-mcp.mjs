// Veilleur du MCP de Roblox Studio (outil du créateur, PAS dans l'application Lupo).
// Compare la liste des outils du MCP de Roblox avec la dernière copie gardée,
// écrit les changements dans le vault (« 🔭 Veille MCP Roblox.md ») et envoie une notification Windows.
// Lancement : node veilleur-mcp.mjs [--silencieux] [--test-notif]
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ici = dirname(fileURLToPath(import.meta.url))
const dossierEtat = join(ici, 'etat')
const fichierEtat = join(dossierEtat, 'mcp-etat.json')
const note = join(ici, '..', 'Logiciel_Memory', '🔭 Veille MCP Roblox.md')
const roblox = join(process.env.LOCALAPPDATA ?? '', 'Roblox')
const cache = join(roblox, 'StudioMCP', 'tools-cache.json')
const silencieux = process.argv.includes('--silencieux')

function notifier(titre, texte) {
  if (silencieux) return
  const esc = (s) => s.replace(/'/g, "''").replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const ps = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$t = $x.GetElementsByTagName('text')
$t.Item(0).AppendChild($x.CreateTextNode('${esc(titre)}')) | Out-Null
$t.Item(1).AppendChild($x.CreateTextNode('${esc(texte)}')) | Out-Null
$id = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show([Windows.UI.Notifications.ToastNotification]::new($x))`
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
    stdio: 'ignore',
    windowsHide: true,
    detached: true,
  }).unref()
}

if (process.argv.includes('--test-notif')) {
  notifier('Veilleur MCP Roblox', 'Test de notification')
  process.exit(0)
}

/** Dossier de Studio actuellement installé (le plus récent qui contient RobloxStudioBeta.exe). */
function dossierStudio() {
  const base = join(roblox, 'Versions')
  if (!existsSync(base)) return null
  let meilleur = null
  for (const nom of readdirSync(base)) {
    const exe = join(base, nom, 'RobloxStudioBeta.exe')
    if (!existsSync(exe)) continue
    const t = statSync(exe).mtimeMs
    if (!meilleur || t > meilleur.t) meilleur = { nom, t, dossier: join(base, nom) }
  }
  return meilleur
}

function versionMcp(dossier) {
  try {
    return execFileSync(join(dossier, 'StudioMCP.exe'), ['--version'], { timeout: 8000, windowsHide: true })
      .toString()
      .trim()
  } catch {
    return 'inconnue'
  }
}

/** JSON avec clés triées : le même contenu donne toujours la même empreinte. */
function trie(v) {
  if (Array.isArray(v)) return v.map(trie)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, trie(v[k])]))
  return v
}
const empreinte = (v) => createHash('sha1').update(JSON.stringify(trie(v))).digest('hex').slice(0, 10)

function lire() {
  if (!existsSync(cache)) throw new Error(`tools-cache.json introuvable (${cache})`)
  const j = JSON.parse(readFileSync(cache, 'utf8'))
  const outils = {}
  for (const o of j.tools ?? []) {
    outils[o.name] = {
      description: o.description ?? '',
      params: Object.keys(o.inputSchema?.properties ?? {}).sort(),
      requis: [...(o.inputSchema?.required ?? [])].sort(),
      empreinte: empreinte({ d: o.description, s: o.inputSchema }),
    }
  }
  return { outils, dateCache: j.date ?? 0 }
}

const studio = dossierStudio()
const { outils, dateCache } = lire()
const maintenant = {
  verifie: new Date().toISOString(),
  studio: studio?.nom ?? 'inconnu',
  mcp: studio ? versionMcp(studio.dossier) : 'inconnue',
  dateCache,
  outils,
}

mkdirSync(dossierEtat, { recursive: true })
const avant = existsSync(fichierEtat) ? JSON.parse(readFileSync(fichierEtat, 'utf8')) : null

const jour = (d) => new Date(d).toISOString().slice(0, 16).replace('T', ' ')
const dateCacheTxt = dateCache ? jour(dateCache * 1000) : '?'

function ajouterNote(titre, lignes) {
  const entete =
    '# 🔭 Veille MCP Roblox\n\nRetour : [[Accueil]]\n\n' +
    'Écrit par `Outils_Createur/veilleur-mcp.mjs` (tâche planifiée Windows, hors de l’application). ' +
    'Le MCP de Roblox = `StudioMCP.exe`. Lupo ne s’en sert plus (plugin Lupo à la place) : chaque nouvel outil est à juger, pas à copier d’office.\n'
  const ancien = existsSync(note) ? readFileSync(note, 'utf8') : entete
  const marque = ancien.indexOf('\n## ')
  const tete = marque === -1 ? ancien.trimEnd() + '\n' : ancien.slice(0, marque)
  const reste = marque === -1 ? '' : ancien.slice(marque)
  const bloc = `\n## ${titre}\n${lignes.join('\n')}\n`
  writeFileSync(note, tete + bloc + reste)
}

if (!avant) {
  writeFileSync(fichierEtat, JSON.stringify(maintenant, null, 1))
  ajouterNote(`${jour(maintenant.verifie)} — référence de départ`, [
    `- ${Object.keys(outils).length} outils · ${maintenant.mcp} · Studio ${maintenant.studio} · cache du ${dateCacheTxt}`,
    `- Outils : ${Object.keys(outils).sort().join(', ')}`,
  ])
  console.log(`Référence créée : ${Object.keys(outils).length} outils.`)
  process.exit(0)
}

const lignes = []
const ajoutes = Object.keys(outils).filter((n) => !(n in avant.outils))
const retires = Object.keys(avant.outils).filter((n) => !(n in outils))
for (const n of ajoutes) lignes.push(`- ➕ **${n}** (nouveau) : ${outils[n].description.split('\n')[0].slice(0, 160)}\n  - paramètres : ${outils[n].params.join(', ') || 'aucun'}`)
for (const n of retires) lignes.push(`- ➖ **${n}** (retiré)`)
for (const n of Object.keys(outils)) {
  const a = avant.outils[n]
  const b = outils[n]
  if (!a || a.empreinte === b.empreinte) continue
  const p1 = b.params.filter((p) => !a.params.includes(p))
  const p2 = a.params.filter((p) => !b.params.includes(p))
  const detail = [p1.length ? `paramètres ajoutés : ${p1.join(', ')}` : '', p2.length ? `retirés : ${p2.join(', ')}` : '', a.description !== b.description ? 'description changée' : ''].filter(Boolean)
  lignes.push(`- ✏️ **${n}** modifié${detail.length ? ' : ' + detail.join(' ; ') : ' (schéma interne)'}`)
}

const mcpChange = avant.mcp !== maintenant.mcp
const studioChange = avant.studio !== maintenant.studio
const cacheRafraichi = avant.dateCache !== maintenant.dateCache
if ((mcpChange || studioChange) && !cacheRafraichi && !lignes.length) {
  // Le MCP a changé mais la liste des outils n'a pas été relue par Roblox : on le dit, une seule fois.
  // L'alerte retient la version vue : une nouvelle mise à jour de Studio relance l'alerte.
  const vue = `${maintenant.mcp} · ${maintenant.studio}`
  if (avant.alerteCachePerime !== vue) {
    maintenant.alerteCachePerime = vue
    ajouterNote(`${jour(maintenant.verifie)} — MCP mis à jour, liste des outils pas encore rafraîchie`, [
      `- ${avant.mcp} → ${maintenant.mcp} · Studio ${avant.studio} → ${maintenant.studio}`,
      `- Le cache des outils date encore du ${dateCacheTxt} : Roblox ne le met à jour que lorsqu’un client lance le MCP (ouvrir Studio avec « Studio as MCP server » activé). Le veilleur reverra la liste ensuite.`,
    ])
    notifier('MCP Roblox mis à jour', 'Liste des outils pas encore relue : ouvre Studio avec le MCP activé.')
  }
} else if (lignes.length) {
  const infos = `${avant.mcp} → ${maintenant.mcp} · Studio ${avant.studio} → ${maintenant.studio} · cache du ${dateCacheTxt}`
  ajouterNote(`${jour(maintenant.verifie)} — ${ajoutes.length} nouveau(x), ${retires.length} retiré(s), ${lignes.length - ajoutes.length - retires.length} modifié(s)`, [`- ${infos}`, ...lignes])
  notifier('MCP Roblox : changement', `${ajoutes.length} nouveau(x), ${retires.length} retiré(s), ${lignes.length - ajoutes.length - retires.length} modifié(s). Voir 🔭 Veille MCP Roblox.`)
  console.log(lignes.join('\n'))
} else {
  console.log('Aucun changement.')
}

if (lignes.length || cacheRafraichi) delete maintenant.alerteCachePerime
else if (avant.alerteCachePerime && !maintenant.alerteCachePerime) maintenant.alerteCachePerime = avant.alerteCachePerime
writeFileSync(fichierEtat, JSON.stringify(maintenant, null, 1))
