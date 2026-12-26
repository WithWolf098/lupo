// Contrôle avant publication : ce qui peut faire cacher, refuser ou abandonner le jeu.
// Maturité (API publique de Roblox), chat, tirages payants, textures, manette, remotes, pièges du code (lecture du code du projet)
// + un petit relevé en lecture seule dans Studio s'il est relié. Sans Electron : testable avec Node.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EtatControle, IdControle, JeuRoblox, PointControle } from '../shared/api';
import { trouverCles } from './clesSecretes';

const DOSSIERS_IGNORES = new Set(['node_modules', 'out', 'include', 'packages', 'devpackages', 'serverpackages', 'release', 'build']);
const EXT_CODE = /\.(tsx?|luau?)$/i;
const MAX_FICHIERS = 3000;
const MAX_TAILLE = 600_000;

interface FichierCode {
  /** Chemin relatif, avec des « / ». */
  rel: string;
  texte: string;
  cote: 'serveur' | 'client' | 'partage';
}

function coteDe(rel: string): FichierCode['cote'] {
  const r = rel.toLowerCase();
  if (/(^|\/)server(\/|$)|\.server\.(tsx?|luau?)$/.test(r)) return 'serveur';
  if (/(^|\/)client(\/|$)|\.client\.(tsx?|luau?)$/.test(r)) return 'client';
  return 'partage';
}

/** Code du projet (dossier `src`, sinon tout le projet), sans les dossiers cachés ni les paquets. */
export function lireCode(projet: string): FichierCode[] {
  const racine = fs.existsSync(path.join(projet, 'src')) ? path.join(projet, 'src') : projet;
  const sortie: FichierCode[] = [];
  const parcourir = (dossier: string) => {
    let entrees: fs.Dirent[];
    try {
      entrees = fs.readdirSync(dossier, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entrees) {
      if (sortie.length >= MAX_FICHIERS) return;
      if (e.name.startsWith('.')) continue;
      const abs = path.join(dossier, e.name);
      if (e.isDirectory()) {
        if (!DOSSIERS_IGNORES.has(e.name.toLowerCase())) parcourir(abs);
      } else if (EXT_CODE.test(e.name) && !e.name.endsWith('.d.ts')) {
        try {
          if (fs.statSync(abs).size > MAX_TAILLE) continue;
          const rel = path.relative(projet, abs).split(path.sep).join('/');
          sortie.push({ rel, texte: fs.readFileSync(abs, 'utf8'), cote: coteDe(rel) });
        } catch {
          /* fichier illisible : ignoré */
        }
      }
    }
  };
  parcourir(racine);
  return sortie;
}

const ligneDe = (texte: string, index: number) => texte.slice(0, index).split('\n').length;
const endroit = (f: FichierCode, index: number, quoi?: string) => `${f.rel}:${ligneDe(f.texte, index)}${quoi ? ` — ${quoi}` : ''}`;

/** Premier endroit où `re` est trouvé dans ces fichiers (`re` sans drapeau g). */
function chercher(fichiers: FichierCode[], re: RegExp): { f: FichierCode; i: number } | null {
  for (const f of fichiers) {
    const m = re.exec(f.texte);
    if (m) return { f, i: m.index };
  }
  return null;
}

/** Sans les outils réservés aux admins / devs (console du modèle « Jeu complet », panneau de dev) : les joueurs ne les voient pas. */
const horsAdmin = (code: FichierCode[]) => code.filter((f) => !/(^|\/)admin\/|dev ?panel|admin\w*\.(client|server)\./i.test(f.rel));

// ---------- Studio (lecture seule) ----------

/** Code Luau lancé dans Studio : version du chat, champs de texte, images différentes. Renvoie du JSON. */
export const RELEVE_STUDIO = `
local HttpService = game:GetService("HttpService")
local r = { chat = "", champs = 0, images = 0, surfaces = 0 }
pcall(function() r.chat = tostring(game:GetService("TextChatService").ChatVersion) end)
local vus = {}
local function image(objet, propriete)
  local ok, v = pcall(function() return objet[propriete] end)
  if ok and typeof(v) == "string" and v ~= "" and not vus[v] then vus[v] = true; r.images += 1 end
end
local racines = { workspace, game:GetService("StarterGui"), game:GetService("ReplicatedStorage"), game:GetService("ServerStorage"), game:GetService("StarterPack"), game:GetService("StarterPlayer") }
for _, racine in racines do
  for _, d in racine:GetDescendants() do
    if d:IsA("TextBox") then r.champs += 1
    elseif d:IsA("Decal") then image(d, "Texture")
    elseif d:IsA("ImageLabel") or d:IsA("ImageButton") then image(d, "Image")
    elseif d:IsA("MeshPart") then image(d, "TextureID")
    elseif d:IsA("SurfaceAppearance") then
      r.surfaces += 1
      image(d, "ColorMap"); image(d, "NormalMap"); image(d, "MetalnessMap"); image(d, "RoughnessMap")
    end
  end
end
return HttpService:JSONEncode(r)
`;

export interface ReleveStudio {
  /** « Enum.ChatVersion.TextChatService » ou « Enum.ChatVersion.LegacyChatService ». */
  chat: string;
  /** TextBox dans la place (champs où le joueur écrit). */
  champs: number;
  /** Images différentes (Decal, Texture, ImageLabel, MeshPart, SurfaceAppearance). */
  images: number;
  /** SurfaceAppearance (4 images chacune). */
  surfaces: number;
}

/** Lit le JSON renvoyé par RELEVE_STUDIO dans la réponse de l'outil « code ». */
export function lireReleve(reponse: string): ReleveStudio | null {
  const a = reponse.indexOf('{');
  const b = reponse.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const r = JSON.parse(reponse.slice(a, b + 1)) as Partial<ReleveStudio>;
    return { chat: String(r.chat ?? ''), champs: Number(r.champs) || 0, images: Number(r.images) || 0, surfaces: Number(r.surfaces) || 0 };
  } catch {
    return null;
  }
}

// ---------- 1. Questionnaire de maturité ----------

const AGE = 'https://apis.roblox.com/experience-guidelines-api/experience-guidelines/get-age-recommendation';
const NOMS_MATURITE: Record<string, string> = { minimal: 'Minimale', mild: 'Légère', moderate: 'Modérée', restricted: 'Réservée (17+)' };

async function maturite(jeu: JeuRoblox | null, code: FichierCode[]): Promise<PointControle> {
  const id: IdControle = 'maturite';
  if (!jeu?.universeId) return { id, etat: 'inconnu', cas: 'pasRelie' };
  const lien = `https://create.roblox.com/dashboard/creations/experiences/${jeu.universeId}/overview`;
  try {
    const r = await fetch(AGE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ universeId: jeu.universeId }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return { id, etat: 'inconnu', cas: 'injoignable', lien };
    const c = (await r.json()) as {
      ageRecommendationDetails?: {
        summary?: { ageRecommendation?: { contentMaturity?: string; displayName?: string } };
        descriptorUsages?: { name?: string; contains?: boolean }[];
      };
    };
    const d = c.ageRecommendationDetails;
    const niveau = d?.summary?.ageRecommendation?.contentMaturity ?? '';
    if (!niveau) return { id, etat: 'inconnu', cas: 'injoignable', lien };
    if (niveau === 'unrated') return { id, etat: 'probleme', cas: 'nonRempli', lien };
    const nom = NOMS_MATURITE[niveau] ?? d?.summary?.ageRecommendation?.displayName ?? niveau;
    const toutPublic = (d?.descriptorUsages ?? []).every((u) => !u.contains || u.name === 'all-ages-suitable-for-everyone');
    const combat = chercher(horsAdmin(code), /[:.]TakeDamage\(|\.Health\s*-=/);
    if (toutPublic && combat) return { id, etat: 'attention', cas: 'combatToutPublic', valeurs: { nom }, endroits: [endroit(combat.f, combat.i)], lien };
    return { id, etat: 'ok', cas: 'ok', valeurs: { nom }, lien };
  } catch {
    return { id, etat: 'inconnu', cas: 'injoignable', lien };
  }
}

// ---------- 2. Chat ----------

function chat(code: FichierCode[], studio: ReleveStudio | null): PointControle {
  const id: IdControle = 'chat';
  const ancien = chercher(code, /GetService\(\s*["']Chat["']\s*\)|ChatServiceRunner|\bChatService\b|ChatSettings/);
  if (ancien) return { id, etat: 'probleme', cas: 'ancien', endroits: [endroit(ancien.f, ancien.i)] };
  if (studio?.chat.includes('Legacy')) return { id, etat: 'probleme', cas: 'ancienStudio' };
  const champCode = chercher(horsAdmin(code), /\bTextBox\b/);
  const filtre = chercher(code, /FilterStringAsync|GetNonChatStringFor|GetChatForUserAsync/);
  const champs = studio?.champs ?? 0;
  if ((champCode || champs > 0) && !filtre)
    return { id, etat: 'attention', cas: 'texteNonFiltre', endroits: champCode ? [endroit(champCode.f, champCode.i)] : undefined };
  return { id, etat: 'ok', cas: studio ? 'ok' : 'okSansStudio' };
}

// ---------- 3. Tirages au hasard payants ----------

const HASARD = /math\.random\(|\bnew Random\(|Random\.new\(|:NextInteger\(|\.NextInteger\(|:NextNumber\(|\.NextNumber\(/;
const MOTS_TIRAGE = /egg|[oœ]euf|crate|caisse|chest|coffre|gacha|\broll|tirage|\bspin|roue|wheel|loot|hatch|[ée]clo|mystery|myst[eè]re/i;
const ACHATS = /ProcessReceipt|PromptProductPurchase|PromptGamePassPurchase|PromptPurchase\(/;

function hasard(code: FichierCode[]): PointControle {
  const id: IdControle = 'hasard';
  const tirages = code.filter((f) => HASARD.test(f.texte) && MOTS_TIRAGE.test(f.texte));
  if (!tirages.length) return { id, etat: 'ok', cas: 'aucun' };
  if (!chercher(code, ACHATS)) return { id, etat: 'ok', cas: 'sansAchat' };
  const endroits = tirages.slice(0, 6).map((f) => endroit(f, f.texte.search(HASARD)));
  const pays = !!chercher(code, /ArePaidRandomItemsRestricted/);
  const clients = code.filter((f) => f.cote !== 'serveur');
  const chances = clients.some((f) => /chance|odds|probab|pourcent|percent/i.test(f.texte) && /%/.test(f.texte));
  if (pays && chances) return { id, etat: 'ok', cas: 'ok' };
  return { id, etat: 'attention', cas: !pays && !chances ? 'lesDeux' : !pays ? 'sansPays' : 'sansChances', endroits };
}

// ---------- 4. Textures ----------

/** Au-delà, la place charge lentement et prend trop de mémoire sur les téléphones. */
export const SEUIL_IMAGES = 150;
export const SEUIL_SURFACES = 40;

function textures(studio: ReleveStudio | null): PointControle {
  const id: IdControle = 'textures';
  if (!studio) return { id, etat: 'inconnu', cas: 'sansStudio' };
  const valeurs = { n: studio.images, s: studio.surfaces };
  if (studio.images > SEUIL_IMAGES) return { id, etat: 'attention', cas: 'beaucoup', valeurs };
  if (studio.surfaces > SEUIL_SURFACES) return { id, etat: 'attention', cas: 'surfaces', valeurs };
  return { id, etat: 'ok', cas: 'ok', valeurs };
}

// ---------- 5. Manette ----------

/** Touches du clavier utilisées pour des actions (pas WASD, flèches ni Espace : Roblox les gère déjà). */
const TOUCHE = /KeyCode\.([B-CE-RT-VX-Z]|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Zero|LeftShift|RightShift|LeftControl|RightControl|Tab|Return|Backspace)\b/g;
const MANETTE = /KeyCode\.(Button[A-Z0-9]+|DPad\w+|Thumbstick\w*)|Gamepad|GamepadEnabled|PreferredInput/;

function manette(code: FichierCode[]): PointControle {
  const id: IdControle = 'manette';
  const touches = new Set<string>();
  let premier: string | undefined;
  for (const f of horsAdmin(code)) {
    if (f.cote === 'serveur') continue;
    for (const m of f.texte.matchAll(TOUCHE)) {
      touches.add(m[1]);
      premier ??= endroit(f, m.index ?? 0);
    }
  }
  if (!touches.size) return { id, etat: 'ok', cas: 'rien' };
  if (chercher(code, MANETTE)) return { id, etat: 'ok', cas: 'ok' };
  return { id, etat: 'probleme', cas: 'clavierSeul', valeurs: { touches: [...touches].slice(0, 6).join(', ') }, endroits: premier ? [premier] : undefined };
}

// ---------- 6. Remotes contrôlés par le serveur ----------

/** Fin du bloc ouvert à `debut` (le caractère `ouvre`), en sautant les chaînes et les commentaires. */
function finDuBloc(t: string, debut: number, ouvre: string, ferme: string): number {
  let n = 0;
  for (let i = debut; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < t.length && t[i] !== c; i++) if (t[i] === '\\') i++;
      continue;
    }
    if (c === '/' && t[i + 1] === '/') {
      i = t.indexOf('\n', i);
      if (i < 0) return -1;
      continue;
    }
    if (c === '/' && t[i + 1] === '*') {
      i = t.indexOf('*/', i);
      if (i < 0) return -1;
      continue;
    }
    if (c === ouvre) n++;
    else if (c === ferme && --n === 0) return i;
  }
  return -1;
}

interface Gestionnaire {
  params: string[];
  /** Annotations de type des paramètres (après le joueur). */
  types: string[];
  corps: string;
}

/** Fonction `nom` déclarée dans le fichier (function nom(…) {…} ou const nom = (…) => …). */
function fonctionNommee(t: string, nom: string): Gestionnaire | null {
  const re = new RegExp(`(?:function\\s+${nom}\\s*\\(|(?:const|let)\\s+${nom}\\s*=\\s*(?:async\\s*)?\\()`);
  const m = re.exec(t);
  if (!m) return null;
  return lireFonction(t, m.index + m[0].length - 1);
}

/** Lit une fonction dont la liste de paramètres s'ouvre à `i` (le « ( »). */
function lireFonction(t: string, i: number): Gestionnaire | null {
  const finParams = finDuBloc(t, i, '(', ')');
  if (finParams < 0) return null;
  const params: string[] = [];
  const types: string[] = [];
  for (const p of t.slice(i + 1, finParams).split(',')) {
    const m = /^\s*(?:\.\.\.)?([A-Za-z_]\w*)\s*(?:\?\s*)?(?::\s*([^=]+))?/.exec(p);
    if (!m) continue;
    params.push(m[1]);
    types.push((m[2] ?? '').trim());
  }
  // Type de retour éventuel, puis « => ».
  const apres = /^\s*(?::\s*[^{=]*?)?\s*(?:=>)?\s*/.exec(t.slice(finParams + 1));
  const j = finParams + 1 + (apres?.[0].length ?? 0);
  let corps: string;
  const appel = /^[A-Za-z_][\w.]*\s*\(/.exec(t.slice(j));
  if (t[j] === '{') {
    const fin = finDuBloc(t, j, '{', '}');
    corps = fin < 0 ? t.slice(j) : t.slice(j, fin + 1);
  } else if (appel) {
    const fin = finDuBloc(t, j + appel[0].length - 1, '(', ')');
    corps = fin < 0 ? t.slice(j) : t.slice(j, fin + 1);
  } else {
    const fin = t.indexOf('\n', j);
    corps = fin < 0 ? t.slice(j) : t.slice(j, fin);
  }
  return { params, types, corps };
}

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Le paramètre `p` est-il vérifié dans ce corps (type, NaN, liste permise…) ? */
function verifie(corps: string, p: string): boolean {
  const e = echapper(p);
  return new RegExp(
    `(?:typeIs|typeOf|typeof|type|tonumber|t\\.\\w+|is[A-Z]?\\w*|valid\\w*|verif\\w*|check\\w*|sanitize\\w*|clean\\w*|parse\\w*|nettoyer\\w*)\\(\\s*${e}\\b` +
      // Comparé à une valeur permise (`action ~= "Acheter"`) ou à lui-même (NaN).
      `|\\b${e}\\s*(?:!==?|===?|~=)\\s*(?:${e}\\b|["'\`])|\\b${e}[.:]IsA\\(`,
  ).test(corps);
}

/** Corps sans le contenu des chaînes ni les commentaires (« Claim a base » ne compte pas comme un usage de `a`). */
const sansTextes = (s: string) =>
  s
    .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""')
    .replace(/--\[\[[\s\S]*?\]\]|--[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');

const TYPE_LIBRE = /^(unknown|any)?\??$/;

/** Paramètres (après le joueur) que le client peut falsifier sans que le serveur le voie. */
function nonVerifies(g: Gestionnaire): string[] {
  return g.params.slice(1).filter((p, i) => {
    if (verifie(g.corps, p)) return false;
    const type = g.types[i + 1] ?? '';
    // Un type écrit (number, string…) ne protège de rien : c'est le client qui choisit la valeur.
    if (!TYPE_LIBRE.test(type)) return true;
    // Sans type : seulement passé à une autre fonction (qui vérifie peut-être) → pas compté.
    const e = echapper(p);
    const reste = sansTextes(g.corps).replace(new RegExp(`([(,]\\s*)${e}(?=\\s*[,)])`, 'g'), '$1');
    return new RegExp(`\\b${e}\\b`).test(reste);
  });
}

/** Gestionnaire Luau : `function(joueur, a, b)` jusqu'au `end` aligné sur la ligne de départ. */
function lireFonctionLuau(t: string, i: number): Gestionnaire | null {
  const ouvre = t.indexOf('(', i);
  const ferme = ouvre < 0 ? -1 : t.indexOf(')', ouvre);
  if (ferme < 0) return null;
  const params: string[] = [];
  const types: string[] = [];
  for (const p of t.slice(ouvre + 1, ferme).split(',')) {
    const m = /^\s*([A-Za-z_]\w*)\s*(?::\s*(.+))?$/.exec(p);
    if (!m) continue;
    params.push(m[1]);
    types.push((m[2] ?? '').trim());
  }
  const debutLigne = t.lastIndexOf('\n', i) + 1;
  const retrait = /^[ \t]*/.exec(t.slice(debutLigne))?.[0] ?? '';
  const fin = new RegExp(`\\n${retrait}end\\b`).exec(t.slice(ferme));
  return { params, types, corps: fin ? t.slice(ferme + 1, ferme + fin.index) : t.slice(ferme + 1, ferme + 4000) };
}

function gestionnairesLuau(f: FichierCode): { index: number; g: Gestionnaire | null }[] {
  const t = f.texte;
  const sortie: { index: number; g: Gestionnaire | null }[] = [];
  for (const m of t.matchAll(/\.OnServerEvent:Connect\(\s*|\.OnServerInvoke\s*=\s*/g)) {
    const debut = (m.index ?? 0) + m[0].length;
    const nom = /^([A-Za-z_]\w*)\s*[)\n]/.exec(t.slice(debut));
    let g: Gestionnaire | null = null;
    if (nom && nom[1] !== 'function') {
      const d = new RegExp(`function\\s+${nom[1]}\\s*\\(`).exec(t);
      if (d) g = lireFonctionLuau(t, d.index);
    } else if (t.startsWith('function', debut)) g = lireFonctionLuau(t, debut);
    sortie.push({ index: m.index ?? 0, g });
  }
  return sortie;
}

function gestionnairesTs(f: FichierCode): { index: number; g: Gestionnaire | null }[] {
  const t = f.texte;
  const sortie: { index: number; g: Gestionnaire | null }[] = [];
  for (const m of t.matchAll(/\.OnServerEvent\.Connect\(\s*|\.OnServerInvoke\s*=\s*/g)) {
    const debut = (m.index ?? 0) + m[0].length;
    let g: Gestionnaire | null = null;
    const nom = /^([A-Za-z_]\w*)\s*[),;\n]/.exec(t.slice(debut));
    if (nom) g = fonctionNommee(t, nom[1]);
    else {
      const p = t.slice(debut).search(/\(/);
      if (p >= 0 && /^(?:async\s*)?(?:function\s*\w*\s*)?$/.test(t.slice(debut, debut + p).trim())) g = lireFonction(t, debut + p);
    }
    // `(joueur, x) => faire(joueur, x)` : on suit la fonction appelée dans le même fichier.
    const appel = g && /^\s*(?:\{\s*(?:return\s+)?)?([A-Za-z_]\w*)\(([^()]*)\)\s*;?\s*\}?\s*$/.exec(g.corps);
    if (g && appel && g.params.length > 1) {
      const cible = fonctionNommee(t, appel[1]);
      const args = appel[2].split(',').map((s) => s.trim());
      if (cible) {
        const h = g;
        const params = h.params.slice(1).map((p) => {
          const k = args.indexOf(p);
          return k >= 0 && cible.params[k] ? cible.params[k] : p;
        });
        const types = h.params.slice(1).map((p, i) => {
          const k = args.indexOf(p);
          return k >= 0 ? (cible.types[k] ?? '') : h.types[i + 1];
        });
        g = { params: [h.params[0], ...params], types: ['', ...types], corps: cible.corps };
      }
    }
    sortie.push({ index: m.index ?? 0, g });
  }
  return sortie;
}

const NOM_DANGEREUX =
  /["'`]((?:Give|Add|Set|Grant|Earn|Donner|Ajouter|Gagner|Mettre|Changer)\w*(?:Coin|Cash|Money|Gem|Gold|Piece|Pièce|Argent|Diamant|Level|Niveau)\w*)["'`]/g;

function remotes(code: FichierCode[]): PointControle {
  const id: IdControle = 'remotes';
  const endroits: string[] = [];
  let total = 0;
  for (const f of code) {
    if (f.cote === 'client') continue;
    for (const { index, g } of /\.luau?$/i.test(f.rel) ? gestionnairesLuau(f) : gestionnairesTs(f)) {
      total++;
      const fautifs = g ? nonVerifies(g) : [];
      if (fautifs.length) endroits.push(endroit(f, index, fautifs.join(', ')));
    }
  }
  for (const f of code)
    for (const m of f.texte.matchAll(NOM_DANGEREUX)) {
      const avant = f.texte.slice(Math.max(0, (m.index ?? 0) - 400), m.index);
      const apres = f.texte.slice(m.index, (m.index ?? 0) + 200);
      if (/Remote|EVENEMENTS|FONCTIONS|remoteEvent|remoteFunction/.test(avant + apres)) endroits.push(endroit(f, m.index ?? 0, m[1]));
    }
  if (!total && !endroits.length) return { id, etat: 'ok', cas: 'aucun' };
  if (endroits.length) return { id, etat: 'probleme', cas: 'nonVerifies', valeurs: { n: endroits.length }, endroits: [...new Set(endroits)].slice(0, 12) };
  return { id, etat: 'ok', cas: 'ok', valeurs: { n: total } };
}

// ---------- 7. Clés secrètes ----------

/** Client ou partagé : les joueurs reçoivent ce code → problème. Serveur : pas visible en jeu, mais à ranger dans les Secrets. */
function cles(code: FichierCode[]): PointControle {
  const id: IdControle = 'cles';
  const trouvees = code.flatMap((f) => trouverCles(f.texte).map((c) => ({ visible: f.cote !== 'serveur', ou: endroit(f, c.index, c.nom) })));
  if (!trouvees.length) return { id, etat: 'ok', cas: 'ok' };
  const visibles = trouvees.filter((c) => c.visible);
  const endroits = [...visibles, ...trouvees.filter((c) => !c.visible)].map((c) => c.ou).slice(0, 12);
  if (visibles.length) return { id, etat: 'probleme', cas: 'visibles', valeurs: { n: visibles.length }, endroits };
  return { id, etat: 'attention', cas: 'serveur', valeurs: { n: trouvees.length }, endroits };
}

// ---------- 8. Pièges du code (repères RoClicks « game_check ») ----------

/** Ligne commentée (// ou --) : ignorée. */
function commente(t: string, index: number): boolean {
  const debut = t.lastIndexOf('\n', index) + 1;
  return /^\s*(?:\/\/|--|\*)/.test(t.slice(debut, index));
}

/** Mots qui font penser à des données d'un seul joueur (profil, inventaire, sauvegarde…).
 *  Pas `data` / `donnees` seuls : trop vagues (un effet visuel envoie souvent `data`, vu sur un vrai jeu). */
const PRIVE = /\b(?:profil\w*|profile\w*|playerdata|player_data|donneesjoueur\w*|inventaire\w*|inventory\w*|sauvegarde\w*|save\w*|achats?|purchases?|recus?|receipts?)\b/i;

/** `WaitForChild` côté serveur sur un objet de la place (code synchronisé, remotes, map) : déjà là quand les scripts
 *  démarrent, aucun risque de blocage. On ne signale que ce qui arrive pendant la partie (joueur, personnage…) ou
 *  dont on ne sait pas d'où il vient. */
const RACINE_SURE = /\b(?:ServerScriptService|ReplicatedStorage|ServerStorage|ReplicatedFirst|Workspace|workspace|script)\b/;
const RACINE_INCERTAINE = /\b(?:Players|LocalPlayer|Character|CharacterAdded|PlayerGui|Backpack|leaderstats|PlayerAdded)\b/;

/** Variables d'un fichier tirées d'un objet sûr (`local Dossier = ServerStorage:WaitForChild("X")`), en chaîne. */
function variablesSures(texte: string): Set<string> {
  const sures = new Set<string>();
  const affectations = [...texte.matchAll(/^\s*(?:local|const|let)\s+(\w+)\s*(?::[^=\n]+)?=\s*(.+)$/gm)].map((m) => [m[1], m[2]] as const);
  for (let tour = 0; tour < 3; tour++)
    for (const [nom, droite] of affectations) {
      if (sures.has(nom) || RACINE_INCERTAINE.test(droite)) continue;
      if (RACINE_SURE.test(droite) || [...sures].some((v) => new RegExp(`\\b${v}\\b`).test(droite))) sures.add(nom);
    }
  return sures;
}

function attenteSure(texte: string, index: number, sures: Set<string>): boolean {
  const ligne = texte.slice(texte.lastIndexOf('\n', index) + 1, index);
  if (/\brequire\s*\(/.test(ligne)) return true;
  if (RACINE_INCERTAINE.test(ligne)) return false;
  // Ce qui précède directement `:WaitForChild(` : la chaîne d'appels (ex. `workspace:WaitForChild("Map")`).
  const chaine = /[\w.:()"'\s]*$/.exec(ligne.replace(/\s*::\s*\w+/g, ''))?.[0] ?? ligne;
  return RACINE_SURE.test(chaine) || [...sures].some((v) => new RegExp(`\\b${v}\\b`).test(chaine));
}

function pieges(code: FichierCode[]): PointControle {
  const id: IdControle = 'pieges';
  const endroits: string[] = [];
  // 1. ProcessReceipt défini plusieurs fois : seul le dernier compte, les achats des autres ne sont jamais donnés.
  const recus: string[] = [];
  for (const f of code)
    for (const m of f.texte.matchAll(/\.ProcessReceipt\s*=(?!=)/g)) if (!commente(f.texte, m.index ?? 0)) recus.push(endroit(f, m.index ?? 0, 'ProcessReceipt'));
  if (recus.length > 1) endroits.push(...recus);
  // 2. FireAllClients avec des données d'un joueur : tous les joueurs les reçoivent.
  let diffusion = 0;
  for (const f of code) {
    if (f.cote === 'client') continue;
    for (const m of f.texte.matchAll(/[:.]FireAllClients\(/g)) {
      const i = m.index ?? 0;
      if (commente(f.texte, i)) continue;
      const fin = finDuBloc(f.texte, i + m[0].length - 1, '(', ')');
      const args = sansTextes(f.texte.slice(i + m[0].length, fin < 0 ? i + 300 : fin));
      if (PRIVE.test(args)) {
        diffusion++;
        endroits.push(endroit(f, i, 'FireAllClients'));
      }
    }
  }
  // 3. WaitForChild sans délai côté serveur : si l'objet n'arrive jamais, le script reste bloqué pour toujours.
  let attente = 0;
  for (const f of code) {
    if (f.cote !== 'serveur') continue;
    const sures = variablesSures(f.texte);
    for (const m of f.texte.matchAll(/[:.]WaitForChild\(\s*[^,()]+\)/g)) {
      if (commente(f.texte, m.index ?? 0) || attenteSure(f.texte, m.index ?? 0, sures)) continue;
      attente++;
      endroits.push(endroit(f, m.index ?? 0, 'WaitForChild'));
    }
  }
  const n = (recus.length > 1 ? 1 : 0) + (diffusion ? 1 : 0) + (attente ? 1 : 0);
  if (!n) return { id, etat: 'ok', cas: 'ok' };
  const quoi = [recus.length > 1 ? 'ProcessReceipt ×' + recus.length : '', diffusion ? 'FireAllClients' : '', attente ? 'WaitForChild' : ''].filter(Boolean).join(', ');
  return { id, etat: 'attention', cas: 'trouves', valeurs: { n: endroits.length, quoi, recus: recus.length > 1 ? recus.length : 0, diffusion, attente }, endroits: endroits.slice(0, 12) };
}

// ---------- Tout ----------

export async function controlerPublication(projet: string, jeu: JeuRoblox | null, sonderStudio?: () => Promise<string>): Promise<EtatControle> {
  const code = lireCode(projet);
  const [releve, pointMaturite] = await Promise.all([
    sonderStudio
      ? sonderStudio()
          .then(lireReleve)
          .catch(() => null)
      : Promise.resolve(null),
    maturite(jeu, code),
  ]);
  return {
    date: new Date().toISOString(),
    studio: !!releve,
    fichiers: code.length,
    points: code.length
      ? [pointMaturite, chat(code, releve), hasard(code), textures(releve), manette(code), remotes(code), cles(code), pieges(code)]
      : // Pas de code dans le projet (tout est dans Studio) : Lupo ne peut pas lire le jeu.
        [
          pointMaturite,
          releve ? chat(code, releve) : { id: 'chat', etat: 'inconnu', cas: 'sansCode' },
          { id: 'hasard', etat: 'inconnu', cas: 'sansCode' },
          textures(releve),
          { id: 'manette', etat: 'inconnu', cas: 'sansCode' },
          { id: 'remotes', etat: 'inconnu', cas: 'sansCode' },
          { id: 'cles', etat: 'inconnu', cas: 'sansCode' },
          { id: 'pieges', etat: 'inconnu', cas: 'sansCode' },
        ],
  };
}
