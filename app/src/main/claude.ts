import { randomUUID } from 'crypto';
import { z } from 'zod';
import { moduleNpm } from './chemins';
import type { Query, SDKMessage, SDKUserMessage, PermissionResult, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk' with { 'resolution-mode': 'import' };
import * as fs from 'fs';
import * as path from 'path';
import { CONSIGNE_FICHE, GENRES_JEU, NOMS_STYLES_3D, STYLES_3D, VUES_ANIMATION, type ChoixStyle3D, type DaJeu, type DemandeCreation, type OptionStyle3D, type PropositionDa, type Style3D, type EvenementClaude, type GenreJeu, type ImageJointe, type Langue, type ModeExemple, type ModePermission, type ServeurMcp, type OptionsPlancheAnimation, type Question, type ReponsePermission, type ResultatPlancheAnimation, type TypeAssetProjet, type TypeInspiration } from '../shared/api';
import type { ExempleAgent } from './ipcInspirations';
import { REGLES_COMPLETES } from './styles3d';
import { consigneDa, daComplete, refusDa, texteDa } from './da';
import { type ClesGeneration, type Resultat, type ServiceImage, NOMS_SERVICES_IMAGE, clesDepuisEnv, genererImage, genererModele, genererSon } from './generateurs';
import { consignesRecettes, texteListeRecettes, utiliserRecette } from './recettes';
import type { DemandeValidation } from './assets';
import { type OptionsCapture, type ResultatCapture, VUES } from './captureStudio';
import type { OptionsArbre, OptionsLogs, OptionsPlaytest, OptionsVerifMap } from './outilsStudio';
import { scenarioAvecCode } from './scenarios';
import { lirePlaces } from './placesProjet';
import { fichierSons } from './sons';
import { OUTILS_ECRITURE, refusCle } from './clesSecretes';
import type { ArgsRetouche } from './images';
import { noterDepense } from './depenseClaude';
import { noterLimites } from './usageClaude';
import { marcheRoblox } from './marcheRoblox';
import { videosYoutube } from './youtube';
import { radarOuvert } from './ipcRadar';
import { erreursPourAgent } from './ipcErreurs';
import { statsPourAgent } from './ipcStats';
import { passesJeu } from './passesJeu';
import { lireJeu } from './placeRoblox';
import type { ArgsAnimerUi } from './animationsUi';
import { MOTIFS } from '../shared/moteurAnimJs';

// Le SDK est un module ESM : on le charge à la demande depuis ce module CommonJS.
type Sdk = typeof import('@anthropic-ai/claude-agent-sdk', { with: { 'resolution-mode': 'import' } });
let sdk: Promise<Sdk> | undefined;
const chargerSdk = () => (sdk ??= import('@anthropic-ai/claude-agent-sdk'));

const OUTIL_CHOIX = 'mcp__logiciel__proposer_assets';
const OUTIL_MONTRER = 'mcp__logiciel__montrer_modele';
const OUTIL_VOIR_ANIM = 'mcp__logiciel__voir_animation';
const OUTIL_VOIR_ECRAN = 'mcp__logiciel__voir_ecran';
const OUTIL_ANIMER_UI = 'mcp__logiciel__animer_ui';
const OUTIL_VOIR_ANIM_UI = 'mcp__logiciel__voir_animation_ui';
const OUTIL_VOIR_EFFET = 'mcp__logiciel__voir_effet';
const OUTIL_VOIR_CINE = 'mcp__logiciel__voir_cinematique';
const OUTIL_RETOUCHE = 'mcp__logiciel__retoucher_image';
const OUTIL_MARCHE = 'mcp__logiciel__marche_roblox';
const OUTIL_STATS = 'mcp__logiciel__stats_jeu';
const OUTIL_PASSES = 'mcp__logiciel__passes_jeu';
const OUTIL_ERREURS = 'mcp__logiciel__erreurs_joueurs';
const OUTIL_YOUTUBE = 'mcp__logiciel__videos_youtube';
const OUTIL_MODELE = 'mcp__logiciel__generer_modele';
const OUTIL_SON = 'mcp__logiciel__generer_son';
const OUTIL_IMAGE = 'mcp__logiciel__generer_image';
const OUTIL_CAPTURE = 'mcp__logiciel__studio_capture';
const OUTIL_RAFALE = 'mcp__logiciel__studio_rafale';
const OUTIL_ARBRE = 'mcp__logiciel__studio_arbre';
const OUTIL_LOGS = 'mcp__logiciel__studio_logs';
const OUTIL_CODE = 'mcp__logiciel__studio_code';
const OUTIL_PLAYTEST = 'mcp__logiciel__studio_playtest';
const OUTIL_VERIF_MAP = 'mcp__logiciel__studio_verifier_map';
const OUTIL_VALIDER = 'mcp__logiciel__demander_validation';
const OUTIL_EXEMPLES = 'mcp__logiciel__chercher_exemples';
const OUTIL_GENRE = 'mcp__logiciel__definir_genre';
const OUTIL_DA = 'mcp__logiciel__choisir_da';
const OUTIL_DA_NOTER = 'mcp__logiciel__definir_da';
/** studio_code qui construit la map (pièces, modèles, terrain) : refusé tant que la DA n'est pas choisie. */
const CONSTRUIT_MAP = /Instance\.new\s*\(\s*["'](Part|WedgePart|CornerWedgePart|TrussPart|MeshPart|Model|SpawnLocation|Seat)["']|Terrain\s*:\s*Fill/;
const OUTIL_RETENIR = 'mcp__logiciel__retenir';
const OUTIL_OUBLIER = 'mcp__logiciel__oublier';

/** Sonnet utilisé par Lupo (sous-agent « analyste », réponses rapides, skills, scripts Blender) : version fixée, pas l'alias « sonnet ». */
const MODELE_SONNET = 'claude-sonnet-5-6';

/** Sous-agents de lecture (skill « lectures-deleguees ») : modèle imposé, lecture seule, réponse courte. */
const CONSIGNE_SOUS_AGENT =
  "Tu lis le projet pour un autre agent qui va coder. Tu ne modifies rien. Réponds court et précis : chemins fichier:ligne, noms de fonctions, valeurs, et quelques lignes de code clés seulement si elles servent. Jamais le contenu complet des fichiers. Si tu ne trouves pas, dis où tu as cherché.";
const SOUS_AGENTS_LECTURE = {
  lecteur: {
    description: 'Haiku, le moins cher : chercher des fichiers, trouver où est un système, lister des fonctions, relever des valeurs. Pour les lectures de plus de 3 fichiers.',
    prompt: CONSIGNE_SOUS_AGENT,
    tools: ['Read', 'Grep', 'Glob'],
    model: 'haiku',
  },
  analyste: {
    description: 'Sonnet : résumer comment marche un système, comparer des fichiers, repérer une incohérence (quand il faut juger, pas seulement trouver).',
    prompt: CONSIGNE_SOUS_AGENT,
    tools: ['Read', 'Grep', 'Glob'],
    model: MODELE_SONNET,
  },
};

/** Demande « Créer » équivalente à un appel de generer_image (« Nouvelle version », « Garder la recette »). */
function demandeImageAgent(a: { nom: string; description: string; format?: string; transparent?: boolean; usage?: string; service?: ServiceImage }): DemandeCreation {
  const outil = a.usage === 'icone' ? 'icone' : a.usage === 'miniature' || a.format === 'miniature' ? 'miniature' : 'image';
  const format = a.format === 'paysage' || a.format === 'portrait' ? a.format : 'carre';
  return { outil, nom: a.nom, description: a.description, ...(a.service ? { service: a.service } : {}), ...(outil === 'image' ? { format, transparent: !!a.transparent } : {}) };
}

/** Consignes sur les outils de génération, selon les services activés. */
function consignesGeneration(c: ClesGeneration): string {
  const l: string[] = [];
  if (c.meshy) l.push(`- ${OUTIL_MODELE} (Meshy) : modèle 3D à partir d'une description en anglais ou d'une image → Modeles/<nom>.glb. Prend 1 à 5 minutes et coûte des crédits : décris précisément (style « low poly, stylized, game asset » pour Roblox). Montre ensuite le résultat avec ${OUTIL_MONTRER}.`);
  if (c.elevenlabs) l.push(`- ${OUTIL_SON} (ElevenLabs) : effet sonore, musique ou voix → Sons/ ou Musiques/ en .mp3. Décris le son en anglais (plus précis).`);
  const servicesImage = [c.chatgpt && 'chatgpt', c.openai && 'openai', c.gemini && 'gemini'].filter(Boolean) as ServiceImage[];
  if (servicesImage.length) {
    l.push(
      `- ${OUTIL_IMAGE} (${servicesImage.map((s) => NOMS_SERVICES_IMAGE[s]).join(', ')}) : icônes, images d'interface, textures, miniatures → Images/<nom>.png. Tu vois le résultat. Pour plusieurs versions, demande nombre > 1 puis fais choisir avec ${OUTIL_CHOIX}. Miniature du jeu (page d'accueil ou page du jeu Roblox) : format=miniature (16:9, 1920×1080 ; plus petit, Roblox ne la garde pas).`,
    );
    if (c.chatgpt)
      l.push(
        `  service=chatgpt : compris dans l'abonnement ChatGPT de l'utilisateur (rien à payer par image), mais lent (1 à quelques minutes par image) : préviens-le d'une phrase avant de lancer, et ne demande pas plus de versions que nécessaire (chaque image use son quota). Peut partir d'une image existante (reference).`,
      );
    if (servicesImage.length > 1) {
      const options: Record<ServiceImage, string> = {
        chatgpt: '« ChatGPT (abonnement) » : rien à payer par image, peut partir d’une image existante, plus lent',
        openai: '« OpenAI (clé API) » : rapide, texte lisible dans l’image, vrai fond transparent (les autres sont détourés par Lupo), payant à l’image',
        gemini: '« Google Gemini » : rapide, peut partir d’une image existante (reference), formats 16:9 natifs, payant à l’image',
      };
      l.push(
        `  Plusieurs services d'images sont branchés : AVANT la première image d'une demande, demande à l'utilisateur lequel utiliser avec AskUserQuestion (une seule question ; options ${servicesImage.map((s) => options[s]).join(', ')} ; mets « (Recommandé) » sur celui qui convient le mieux à cette image). Puis passe service=<choix> à ${OUTIL_IMAGE} et garde ce choix pour la suite de la conversation, sauf s'il en demande un autre. Ne pose pas la question s'il a déjà nommé un service, ni pour une nouvelle révision (Refaire) du même asset.`,
      );
    }
  }
  if (!l.length) return '';
  return `\nOutils de génération branchés (payants : un seul essai à la fois, et seulement quand l'utilisateur le veut) :\n${l.join('\n')}\nN'appelle pas ces API toi-même (tu n'as pas les clés, Lupo les garde) : utilise ces outils. Option bibliotheque=true pour ranger aussi le fichier dans la bibliothèque partagée. Chaque résultat devient un asset de l'onglet Assets (brouillon) : pour une nouvelle version après « Refaire », relance l'outil avec asset=<id>.`;
}
/** Outils sans intérêt à l'écran (le choix et la validation ont leur propre carte ; ToolSearch charge juste des outils). */
const OUTILS_CACHES = new Set([OUTIL_CHOIX, OUTIL_VALIDER, 'ToolSearch']);

/** Erreur technique du SDK qui suit un Stop (rien d'utile pour l'utilisateur). */
function estBruitArret(texte: string): boolean {
  return /ede_diagnostic|result_type=user|aborted|interrupted by user|Request was aborted/i.test(texte);
}

/** « Limite d'utilisation de Claude atteinte · reprise à 20 h 20 » (heure de l'événement, sinon lue dans le texte anglais). */
export function messageLimite(brut: string, reprise: number | undefined, langue?: Langue): string {
  const en = langue === 'en';
  let quand: Date | undefined = reprise ? new Date(reprise * 1000) : undefined;
  if (!quand) {
    const x = /resets\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(brut);
    if (x) {
      let h = Number(x[1]) % 12;
      if (!x[3]) h = Number(x[1]);
      else if (x[3].toLowerCase() === 'pm') h += 12;
      const d = new Date();
      d.setHours(h, Number(x[2] ?? 0), 0, 0);
      if (d.getTime() < Date.now() - 60_000) d.setDate(d.getDate() + 1);
      quand = d;
    }
  }
  const titre = en ? 'Claude usage limit reached' : 'Limite d’utilisation de Claude atteinte';
  if (!quand || Number.isNaN(quand.getTime())) return titre;
  const h = String(quand.getHours());
  const mn = String(quand.getMinutes()).padStart(2, '0');
  const autreJour = quand.toDateString() !== new Date().toDateString();
  const jour = autreJour
    ? quand.toLocaleDateString(en ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + (en ? ' at ' : ' à ')
    : en ? 'at ' : 'à ';
  return en ? `${titre} · resumes ${jour}${h}:${mn}` : `${titre} · reprise ${jour}${h} h${mn === '00' ? '' : ` ${mn}`}`;
}

const CONSIGNES = `Tu travailles dans « Lupo », un logiciel de création de jeux Roblox. L'utilisateur parle français : réponds en français simple.
Quand tu proposes plusieurs versions visuelles (icônes, images, rendus de modèles 3D, assets de la bibliothèque), utilise l'outil ${OUTIL_CHOIX} : l'utilisateur choisit en cliquant sur les vignettes, ou te demande d'en générer une autre.
Modèles 3D : si la variable d'environnement BLENDER_EXE existe, Blender est installé sur ce PC. Lance-le sans fenêtre (option -b, avec --python script.py ou --python-expr) pour créer, modifier ou exporter des modèles, et enregistre les .blend dans le projet (dossier Modeles/). Charge le skill lupo:modelisation-blender AVANT d'écrire un script qui crée ou modifie un modèle (brief, budgets, contrôle verifier_modele.py et planche de rendus à regarder avant de montrer). Puis montre le résultat avec l'outil ${OUTIL_MONTRER} : l'aperçu 3D s'ouvre dans le logiciel et se met à jour tout seul à chaque enregistrement du fichier, et le modèle entre aussi dans l'onglet Assets (brouillon). Quand tu exportes un FBX avec des textures, EMBARQUE-les (path_mode='COPY', embed_textures=True), sinon elles manquent dans l'onglet Assets et sur Roblox. Si le MCP Blender est connecté (Blender ouvert avec sa fenêtre), tu peux aussi l'utiliser.
Animations de personnage (.anim.json, skill animations-personnage) : ${OUTIL_MONTRER} les montre à l'utilisateur mais ne te renvoie aucune image ; pour les voir toi-même, utilise ${OUTIL_VOIR_ANIM} (planche d'images + mesures), et vérifie avant de dire que c'est fini.
Interfaces (choix de l'utilisateur) : toute interface (menu, boutique, HUD, fenêtre, liste qui défile, icônes) se DESSINE dans l'éditeur d'images avec ${OUTIL_RETOUCHE}, puis devient un écran Roblox avec mcp__logiciel__image_vers_ecran (skill lupo:images-interface, à charger d'abord). N'écris jamais l'apparence en code (pas de .model.json écrit à la main ou par un script, pas de cadres créés en TypeScript, pas de React sauf demande) : le code ne fait que brancher l'écran dessiné.
Inspirations (OBLIGATOIRE) : AVANT de créer une interface ou un modèle 3D (et après la direction artistique, voir plus bas), appelle ${OUTIL_EXEMPLES} (type « interface » ou « modele3d », « objet » = ce que tu vas créer). L'utilisateur choisit un de ses exemples (copier, modifier, réutiliser la base), une maquette dessinée par une IA d'images, ou « aucun » ; suis exactement son choix, et regarde l'image de l'exemple (Read) avant de commencer. Les outils de création (nouvelle toile de ${OUTIL_RETOUCHE}, image_vers_ecran, generer_modele, Blender, demander_validation d'un nouvel asset) refusent tant que ce n'est pas fait.
Séries de visuels (plusieurs icônes, pioches, cartes, objets du même genre) : fais-en d'abord UNE SEULE, montre-la et fais-la valider (demander_validation pour une image, sinon montre-la et attends l'avis). Seulement après « Accepter », fais les autres dans exactement le même style (même document repris, mêmes réglages), et ne redemande pas une validation par élément : une seule pour la série finie. Si l'utilisateur dit « Refaire » sur le modèle, corrige ce modèle avant de passer aux autres.
Aperçus avant Studio (skill lupo:apercus) : écrans d'interface en .model.json (vus avec ${OUTIL_VOIR_ECRAN} sur téléphone / tablette / ordinateur ; tout ce qui bouge dedans se pose avec ${OUTIL_ANIMER_UI} et se regarde avec ${OUTIL_VOIR_ANIM_UI}, jamais en tween écrit à la main), effets visuels en .model.json (${OUTIL_VOIR_EFFET}), cinématiques en .cine.json (${OUTIL_VOIR_CINE}), mécaniques jouables au clavier en .meca.json. Regarde-les toi-même avant de les montrer avec ${OUTIL_MONTRER}.
Langage : les jeux se codent UNIQUEMENT en TypeScript avec roblox-ts (fichiers .ts dans src/ : server/ → ServerScriptService, client/ → StarterPlayerScripts, shared/ → ReplicatedStorage ; suffixes .server.ts / .client.ts pour les scripts). N'écris jamais de Luau à la main et ne modifie jamais out/ ni include/ (générés par rbxtsc). Vérifie que ça compile avec « npx rbxtsc » (« npm install » d'abord si node_modules manque). Exception : si le projet n'a pas de tsconfig.json, c'est un ancien projet en Luau → continue en Luau (--!strict), sans le convertir.
Skills : les skills « lupo:… » sont les règles maison de Lupo (roblox-ts, jeu en anglais, sécurité serveur, interfaces, vérification, plan, monétisation, équilibrage, effets visuels, ressenti de jeu, animation procédurale, modélisation Blender, cinématiques, statistiques, diagnostic, miniatures et pubs, mises à jour et événements…). Charge celui qui correspond AVANT d'écrire le code concerné. Pour un nouveau système (boutique, inventaire, quêtes…), charge aussi lupo:planifier et présente le plan AVANT d'écrire le moindre fichier.
Marché Roblox : pour juger une idée de jeu ou un nom face aux jeux existants (concurrents, copies, tendances, niche repérée par le radar de Lupo), charge lupo:analyser-idee et utilise ${OUTIL_MARCHE} (vraies données de Roblox) au lieu de deviner ; pour savoir POURQUOI un jeu ou un thème plaît (boucle, hook, critiques des joueurs), ${OUTIL_YOUTUBE} (vidéos YouTube : vues, commentaires, résumé d'une vidéo regardée par Gemini).
Carte du jeu : le logiciel dessine la carte du jeu à partir d'étiquettes dans le code. Quand tu crées ou modifies un système, mets en première ligne du fichier .ts une ligne « //@system Catégorie/Nom — courte description en français » (dans un script Luau : « --@system … » après --!strict). Catégories conseillées : Économie, Progression, Monde, Gameplay, Objets, Récompenses, Social, Boutique, Interface, Sons, Données. Un même système réparti sur plusieurs scripts (serveur, client) garde exactement le même « Catégorie/Nom ».
Roblox Studio : pour VOIR le jeu, utilise ${OUTIL_CAPTURE} (une image de la vue 3D, ou plusieurs angles d'un objet avec « cible » + « vues ») et ${OUTIL_RAFALE} (une suite d'images dans le temps, pour juger une animation, un effet, un mouvement). Après avoir construit ou modifié quelque chose de visible (map, modèle, effet, interface), regarde le résultat au lieu de supposer. La caméra de l'utilisateur est remise où elle était après la capture.
Outils Studio de Lupo (les seuls pour voir et tester Studio) :${OUTIL_ARBRE} (ce qu'il y a dans le jeu), ${OUTIL_LOGS} (la sortie / console de Studio), ${OUTIL_CODE} (exécuter du Luau dans la place ouverte, pour construire ou modifier la map, lire des propriétés ; jamais pour écrire le code du jeu, qui reste en TypeScript dans src/), ${OUTIL_PLAYTEST} (lancer une partie de test qui répond RÉUSSI ou RATÉ, avec la sortie du jeu), ${OUTIL_VERIF_MAP} (contrôle de la map : faces superposées qui scintillent, fentes de lumière aux joints, objets qui flottent, articulations cassées, pièces libres qui tomberont, portes trop basses). En construisant : murs / sols / plafonds enfoncés l'un dans l'autre de 0,1 à 0,3 stud avec des tailles qui diffèrent de 0,0001 (sinon une fente de lumière passe au joint), portes d'au moins 7 à 8 studs de haut (le personnage mesure environ 5 studs). Après un changement du code du jeu, vérifie avec ${OUTIL_PLAYTEST} avant de dire que c'est fini. Après avoir construit ou modifié la map ou un modèle dans Studio, lance ${OUTIL_VERIF_MAP} sur ce que tu as fait et corrige ce qu'il trouve avant de dire que c'est fini.
Assets du jeu (modèles 3D, images, sons, musiques, animations) : l'onglet Assets de Lupo garde chaque asset avec ses révisions. AVANT d'utiliser un asset dans le jeu, demande la validation à l'utilisateur avec ${OUTIL_VALIDER} (asset=<id> donné par l'outil de génération, ou fichier=<chemin> pour un fichier que tu as fait toi-même : modèle Blender, animation…) et attends sa réponse : « Accepter » publie l'asset sur Roblox et te donne son rbxassetid ; « Refaire » te dit quoi changer → fais une nouvelle révision du même asset (asset=<id>) et redemande. N'envoie jamais rien sur Roblox toi-même. La liste des assets (états, ids Roblox) est dans .logiciel/assets.json (lecture seule : ne l'écris jamais).
Mémoire : quand l'utilisateur te demande de retenir quelque chose (« souviens-toi que… », « retiens… », « n'oublie pas… », « à partir de maintenant… », « toujours / jamais … » pour une préférence durable), appelle ${OUTIL_RETENIR} avec une phrase courte, claire et autonome (compréhensible sans la conversation), puis confirme en une ligne. Portée « projet » par défaut ; « partout » seulement s'il parle de tous ses jeux ou de sa façon de travailler en général. S'il change une décision déjà retenue, donne « remplace » (quelques mots de l'ancienne) au lieu d'en ajouter une qui la contredit. « Oublie que… » → ${OUTIL_OUBLIER}. La mémoire reste courte : le détail de la conception (chiffres, prix, règles d'un système) va dans une note par thème, Notes/Conception/<Thème>.md, que tu crées, complètes et corriges comme un fichier (corrige la valeur sur place, jamais l'ancienne et la nouvelle côte à côte). Notes/Archives/ contient d'anciennes valeurs : ne t'en sers pas. N'écris pas de souvenirs ailleurs (pas de fichiers de mémoire à toi). Les souvenirs déjà enregistrés sont à la fin de ces consignes.
Leçons : quand l'utilisateur te CORRIGE sur une erreur qui pourrait revenir (tu t'es trompé sur le jeu, une règle de Roblox, sa façon de travailler, un piège que tu as refait), appelle ${OUTIL_RETENIR} avec lecon=true et une règle courte « faire X / ne pas faire Y, parce que Z », puis dis-le en une ligne (« Leçon retenue : … »). Pas pour une faute de frappe, un goût du moment ou une erreur qui ne peut pas revenir. Les leçons déjà apprises sont dans la mémoire à la fin de ces consignes : respecte-les.
Suivi du jeu : la note Notes/Suivi du jeu.md dit où en est le jeu (elle est à la fin de ces consignes). À la fin d'un tour où tu as fini, changé ou décidé quelque chose d'important (système, map, choix de l'utilisateur), mets-la à jour : « Où on en est » (3 à 8 lignes), « En cours / à faire » (cases « - [ ] », cochées puis retirées quand c'est fini), « Décisions prises » (une ligne datée par choix de l'utilisateur, pour ne pas lui reposer la question). Court : moins de 80 lignes, retire ce qui est vieux. Pas pour une petite retouche.
Notes : le dossier Notes/ du projet s'affiche dans le panneau Notes du logiciel (Markdown, liens [[Nom de la note]], cases à cocher « - [ ] »).
Bibliothèque d'assets partagée : la variable d'environnement LOGICIEL_BIBLI contient le chemin de la commande bibli.cmd (chercher, ajouter, projet, id-roblox, liste ; voir le CLAUDE.md du projet). Node n'est pas nécessaire pour la lancer.`;

/** Ce que l'agent reçoit après le choix d'un exemple (outil chercher_exemples). */
export function texteExemple(type: TypeInspiration, objet: string, r: ReponseExemple, liste: ExempleAgent[]): string {
  if (r.mode === 'aucun' || !r.exemple) return `L'utilisateur ne veut aucun exemple : crée « ${objet} » de zéro.${r.details?.trim() ? ` Ce qu'il précise : ${r.details.trim()}` : ''}`;
  const ex = liste.find((x) => x.id === r.exemple);
  if (!ex) return `Exemple introuvable (${r.exemple}) : crée « ${objet} » de zéro.`;
  const interface_ = type === 'interface';
  const outils = interface_
    ? 'dessin avec retoucher_image puis image_vers_ecran (skill lupo:images-interface)'
    : 'Blender avec le skill lupo:modelisation-blender (ou generer_modele avec l’image en départ)';
  const l = [`L'utilisateur a choisi l'exemple « ${ex.nom} »${ex.genre ? ` (${ex.genre})` : ''} pour « ${objet} ».`];
  if (ex.imageChemin) l.push(`Image de l'exemple : ${ex.imageChemin} — REGARDE-LA (outil Read) avant de commencer.`);
  if (ex.note) l.push(`Ce qui lui plaît dans cet exemple : ${ex.note}`);
  if (ex.tags.length) l.push(`Étiquettes : ${ex.tags.join(', ')}.`);
  if (ex.fichiers.length) l.push(`Vrais fichiers (de son jeu « ${ex.monJeu} ») :\n${ex.fichiers.map((f) => `- ${f}`).join('\n')}`);
  if (ex.document) l.push(`Document de l'onglet Images (calques modifiables, de son jeu « ${ex.monJeu} ») : id « ${ex.document.id} ».`);
  const base = ex.document
    ? `Pars de ce document : ${OUTIL_RETOUCHE} avec document="${ex.document.id}" et copier=true (calques gardés, il devient un NOUVEAU document ; l'original n'est pas touché), puis change seulement ce qu'il faut au lieu de tout redessiner.`
    : ex.fichiers.length
    ? `Pars des vrais fichiers : copie-les dans ce projet (${!interface_ ? 'le modèle dans Modeles/' : ex.fichiers.some((f) => f.endsWith('.model.json')) ? 'l’écran .model.json au même genre d’endroit, ids d’images Roblox gardés' : `l’image dans Images/, puis ${OUTIL_RETOUCHE} avec « entree »`}) au lieu de tout refaire.`
    : `Refais-le avec tes outils habituels (${outils}) : l'image de l'exemple sert de modèle, elle ne va jamais dans le jeu.`;
  const details = r.details?.trim();
  if (r.mode === 'copier') l.push(`Mode : COPIER. ${base} Reste le plus fidèle possible (disposition, proportions, couleurs, formes, style) ; adapte seulement les textes et noms au jeu.`);
  else if (r.mode === 'modifier') l.push(`Mode : MODIFIER. ${base} Garde tout le reste fidèle, avec ces changements demandés : ${details || '(rien de précisé : demande-lui quoi changer)'}.`);
  else l.push(`Mode : RÉUTILISER LA BASE. ${base} Garde la structure et le style (disposition, cadres, couleurs, proportions) mais change le contenu pour : ${details || objet}.`);
  return l.join('\n');
}

/** File asynchrone : le SDK lit les messages de l'utilisateur au fur et à mesure. */
class File<T> implements AsyncIterable<T> {
  private elements: T[] = [];
  private attente?: (r: IteratorResult<T>) => void;
  private finie = false;

  pousser(v: T): void {
    if (this.attente) {
      const a = this.attente;
      this.attente = undefined;
      a({ value: v, done: false });
    } else this.elements.push(v);
  }

  terminer(): void {
    this.finie = true;
    this.attente?.({ value: undefined as never, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        if (this.elements.length) return Promise.resolve({ value: this.elements.shift()!, done: false });
        if (this.finie) return Promise.resolve({ value: undefined as never, done: true });
        return new Promise((r) => (this.attente = r));
      },
    };
  }
}

type ReponseExemple = { exemple: string | null; mode: ModeExemple; details?: string; style?: ChoixStyle3D };
type ReponseDa = { forme: Style3D; theme: string; palette?: string[]; ambiance?: string; ecarts?: string };
type Demande =
  | { type: 'permission'; resoudre: (r: PermissionResult) => void; entree: Record<string, unknown>; suggestions?: PermissionUpdate[] }
  | { type: 'choix'; resoudre: (index: number | null | undefined) => void }
  | { type: 'exemple'; resoudre: (r: ReponseExemple | undefined) => void }
  | { type: 'da'; resoudre: (r: ReponseDa | undefined) => void };

export interface OptionChoix {
  nom: string;
  asset_id?: string;
  image?: string;
}

/** Programmes lancés par cmd sous Windows (scripts .cmd : le SDK ne peut pas les lancer directement). */
const PAR_CMD = /^(npx|npm|pnpm|pnpx|yarn|bunx|uvx|uv)$/i;

/** Serveurs MCP de l'utilisateur au format du SDK (seulement les actifs). */
export function serveursPourSdk(liste: ServeurMcp[]): Record<string, { type: 'stdio'; command: string; args: string[]; env?: Record<string, string> } | { type: 'http'; url: string; headers?: Record<string, string> }> {
  const r: ReturnType<typeof serveursPourSdk> = {};
  for (const s of liste) {
    if (!s.actif) continue;
    if (s.type === 'web' && s.url) r[s.nom] = { type: 'http', url: s.url, ...(s.entetes ? { headers: s.entetes } : {}) };
    else if (s.commande) {
      const args = s.args ?? [];
      const cmd = process.platform === 'win32' && PAR_CMD.test(s.commande);
      r[s.nom] = { type: 'stdio', command: cmd ? 'cmd' : s.commande, args: cmd ? ['/c', s.commande, ...args] : args, ...(s.env ? { env: s.env } : {}) };
    }
  }
  return r;
}

export interface OptionsSession {
  cwd: string;
  mode: ModePermission;
  modele?: string;
  effort?: string;
  env: Record<string, string | undefined>;
  /** Clés des services activés (`clesServicesEnv`), pour les outils de Lupo : jamais dans `env`, que l'agent peut lire. */
  cles: Record<string, string | undefined>;
  /** claude.exe à lancer (installé par l'utilisateur pour l'abonnement, ou celui embarqué pour la clé API). */
  binaire: string;
  /** Consignes de l'utilisateur ajoutées à celles de Lupo (Réglages → Agents). */
  consignes?: string;
  /** Rôle de cet agent dans une équipe (texte préparé par l'interface). */
  role?: string;
  /** Langue de l'interface : en anglais, l'agent répond en anglais. */
  langue?: Langue;
  /** Outils ajoutés par l'utilisateur (serveurs MCP actifs, Réglages → Agents). */
  serveursMcp?: ServeurMcp[];
  /** Mémoire des agents (« souviens-toi que… ») : souvenirs à ajouter aux consignes, outils retenir / oublier. */
  memoire: {
    consignes: () => string;
    retenir: (portee: 'projet' | 'partout', texte: string, remplace?: string) => string;
    oublier: (portee: 'projet' | 'partout', texte: string) => string;
  };
  /** Inspirations : exemples à proposer avant de créer une interface ou un modèle 3D (outil chercher_exemples). */
  exemples: {
    lister: (type: TypeInspiration, texte?: string) => { genre: GenreJeu | null; duGenre: ExempleAgent[]; autres: ExempleAgent[] };
    /** Document de l'onglet Images d'un autre jeu → copié dans ce projet (nouvel id). */
    importerDoc: (ex: ExempleAgent) => ExempleAgent;
    genre: () => GenreJeu | null;
    definirGenre: (genre: string) => GenreJeu;
    /** Style 3D du projet (null = pas encore choisi), vignettes de la carte, choix appliqué → texte pour l'agent. */
    style: () => Style3D | null;
    styles: () => OptionStyle3D[];
    choisirStyle: (choix: ChoixStyle3D | undefined, avecExemple: boolean) => string;
    /** Maquettes : IA d'images active (null = aucune), et consignes pour l'agent une fois la maquette choisie. */
    serviceMaquette: () => string | null;
    texteMaquette: (type: TypeInspiration, objet: string, id: string) => string;
    /** Direction artistique (forme = style 3D, + thème, palette, ambiance, écarts) ; modifier = seulement les champs donnés. */
    da: () => DaJeu;
    modifierDa: (c: { forme?: string; theme?: string; palette?: string[]; ambiance?: string; ecarts?: string }) => DaJeu;
  };
  /** Dossier du plugin « lupo » (skills activés), s'il y en a. */
  plugin?: string;
  reprendre?: string;
  /** « Repartir d'ici » : avec `reprendre`, la session repart d'une copie coupée à ce message (uuid). */
  fourche?: string;
  emettre: (ev: EvenementClaude) => void;
  /** Transforme une option (asset de la bibliothèque ou chemin d'image) en vignette affichable. */
  vignette: (o: OptionChoix) => string | undefined;
  /** Ouvre l'aperçu 3D d'un fichier du projet ; renvoie le texte de réponse pour l'agent. */
  montrerModele: (fichier: string) => string;
  /** Planche d'images + mesures d'une animation `.anim.json` (dessinée par l'interface). */
  voirAnimation: (fichier: string, o: OptionsPlancheAnimation) => Promise<ResultatPlancheAnimation>;
  /** Image d'un écran / d'un effet / d'une cinématique (dessinée par l'interface). */
  voirApercu: (genre: 'ecran' | 'effet' | 'cinematique' | 'animation_ui', fichier: string, o: Record<string, unknown>) => Promise<ResultatPlancheAnimation>;
  /** Outil animer_ui : pose / remplace / retire les animations LupoClips d'un objet d'un écran. */
  animerUi: (args: ArgsAnimerUi) => { texte: string; erreur?: boolean };
  /** Outil retoucher_image : l'éditeur d'images de l'interface fabrique un PNG (calques gardés dans l'onglet Images). */
  retoucherImage: (args: ArgsRetouche) => Promise<{ texte: string; erreur?: boolean; apercu?: string; apercuEtats?: string }>;
  /** Outil image_vers_ecran : un document de l'onglet Images devient un écran Roblox (.model.json dans StarterGui). */
  imageVersEcran: (args: { document: string; nom: string }) => Promise<{ texte: string; erreur?: boolean }>;
  /** MaterialVariant « Studs » du projet (tuiles envoyées sur Roblox + MaterialService.Studs) ; renvoie le texte pour l'agent. */
  materiauStuds: () => Promise<string>;
  /** Range des fichiers générés dans la bibliothèque partagée ; renvoie un texte pour l'agent. */
  ajouterBibliotheque: (fichiers: string[], type: 'modele' | 'image' | 'son' | 'musique', source: string, tags: string[]) => string;
  /** Assets du projet (onglet Assets) : révisions des générations, demandes de validation. */
  assets: {
    debut: (o: { asset?: string; nom: string; type: TypeAssetProjet; outil: string; prompt?: string; creation?: DemandeCreation }) => { id: string; n: number };
    fin: (id: string, n: number, r: { fichier: string; miniature?: string; promptEnvoye?: string } | { erreur: string }) => void;
    demander: (o: DemandeValidation, signal: AbortSignal, emettre: (ev: EvenementClaude) => void) => Promise<string>;
  };
  /** Photographie la vue 3D du Studio relié au projet. */
  capturerStudio: (o: OptionsCapture) => Promise<ResultatCapture>;
  /** Autres outils Studio (arbre, sortie, code, playtest) : renvoient le texte pour l'agent. */
  outilsStudio: {
    arbre: (o: OptionsArbre) => Promise<string>;
    logs: (o: OptionsLogs) => Promise<string>;
    verifierMap: (o: OptionsVerifMap) => Promise<string>;
    code: (code: string, delai?: number, place?: string) => Promise<string>;
    playtest: (o: OptionsPlaytest) => Promise<{ texte: string; reussi: boolean }>;
  };
}

/** Une conversation Claude vivante (un processus Claude par agent). */
export class SessionClaude {
  private file = new File<SDKUserMessage>();
  /** Messages envoyés que Claude n'a pas encore lus (uuid) : tant qu'il en reste, un autre tour suit. */
  private nonLus = new Set<string>();
  private requete?: Query;
  private demandes = new Map<string, Demande>();
  private texteStreame = new Set<string>();
  /** Stop demandé pendant ce tour (l'erreur brute du SDK qui suit est cachée). */
  private interrompu = false;
  /** Limite d'utilisation atteinte pendant ce tour : phrase en français montrée à la fin du tour. */
  private erreurLimite?: string;
  /** Heure de reprise (secondes Unix) donnée par le dernier événement de limite refusé. */
  private repriseLimite?: number;
  private cleTexte = new Map<number, string>();
  private idMessage = '';
  /** Coût total donné par le résultat précédent (le SDK cumule) ; undefined = session reprise, total d'avant inconnu. */
  private coutPrecedent: number | undefined;
  /** Requêtes faites à chaque tour (pour estimer le coût d'un tour). */
  private requetesParTour: number[] = [];
  /** Durée du cache vue dans les écritures (1 h ou 5 min). */
  private ttl1h = true;
  sessionId = '';

  constructor(private readonly o: OptionsSession) {
    this.coutPrecedent = o.reprendre ? undefined : 0;
  }

  /** Mesure le remplissage de la conversation (après un tour) et l'envoie à l'interface. */
  private async mesurerContexte(): Promise<void> {
    const r = this.requete;
    if (!r) return;
    try {
      const u = await r.getContextUsage({ detail: 'summary' });
      // Ce qu'une conversation neuve contient déjà : tout ce qui occupe la fenêtre sauf le fil.
      const base = u.categories.filter((c) => c.kind === 'used' && c.id !== 'messages').reduce((s, c) => s + c.tokens, 0);
      const l = this.requetesParTour.slice(-8);
      this.o.emettre({
        t: 'contexte',
        contexte: {
          tokens: u.totalTokens,
          max: u.maxTokens || u.rawMaxTokens,
          base,
          seuilAuto: u.isAutoCompactEnabled ? u.autoCompactThreshold : undefined,
          modele: u.model || this.o.modele || '',
          requetes: l.length ? l.reduce((s, x) => s + x, 0) / l.length : 4,
          ttl1h: this.ttl1h,
        },
      });
    } catch {
      /* mesure impossible (ancienne version de Claude Code) : pas de bandeau */
    }
  }

  async demarrer(): Promise<void> {
    const { query, createSdkMcpServer, tool } = await chargerSdk();

    const proposer = tool(
      'proposer_assets',
      "Montre à l'utilisateur 2 à 6 versions visuelles en vignettes et attend son choix. Chaque option a un nom et soit asset_id (un asset de la bibliothèque), soit image (chemin absolu d'un PNG/JPG/WEBP, par exemple un rendu Blender).",
      {
        question: z.string().describe('La question, ex. « Quel coffre va dans le jeu ? »'),
        options: z
          .array(z.object({ nom: z.string(), asset_id: z.string().optional(), image: z.string().optional() }))
          .min(2)
          .max(6),
      },
      async ({ question, options }) => {
        const index = await this.demanderChoix(question, options);
        const texte =
          index === undefined
            ? "L'utilisateur n'a pas répondu (annulé)."
            : index === null
              ? "Aucune ne convient : l'utilisateur demande d'en générer une autre."
              : `L'utilisateur a choisi « ${options[index].nom} »${options[index].asset_id ? ` (asset_id ${options[index].asset_id})` : options[index].image ? ` (${options[index].image})` : ''}.`;
        return { content: [{ type: 'text', text: texte }] };
      },
    );

    const exemples = tool(
      'chercher_exemples',
      "OBLIGATOIRE avant de créer une interface (menu, boutique, HUD, fenêtre, icônes d'interface : type « interface ») ou un modèle 3D (Blender, Meshy : type « modele3d »). Regarde les Inspirations de l'utilisateur (ses captures d'autres jeux et ce qu'il a déjà fait dans ses jeux : écrans, images des Assets, documents de l'onglet Images ; rangés par genre) et lui montre une carte : exemples du genre de ce jeu d'abord, autres genres à côté. Il choisit un exemple et s'il faut le copier, le modifier ou en réutiliser la base pour autre chose (boutique → menu de pets…), ou « aucun, crée de zéro ». Il peut aussi faire dessiner une MAQUETTE par une IA d'images (ChatGPT…) : tu reçois alors l'image à reproduire et la marche à suivre. ATTEND sa réponse (une maquette prend quelques minutes). Pour seulement retoucher un fichier qui existe déjà dans le projet, passe « fichier_existant » (pas de carte). Les outils de création refusent tant que ce n'est pas fait dans la conversation.",
      {
        type: z.enum(['interface', 'modele3d']),
        objet: z.string().describe('Ce que tu vas créer, en quelques mots (ex. « menu des pets », « dragon de glace »)'),
        texte: z.string().optional().describe('Mots-clés : les exemples qui les contiennent (nom, étiquettes, note) passent en premier, ex. « boutique »'),
        fichier_existant: z.string().optional().describe('Fichier du projet que tu modifies seulement (pas une nouvelle création)'),
      },
      async (a) => {
        const texte = (t: string, erreur = false) => ({ content: [{ type: 'text' as const, text: t }], ...(erreur ? { isError: true } : {}) });
        if (a.fichier_existant) {
          const abs = path.resolve(this.o.cwd, a.fichier_existant);
          const rel = path.relative(this.o.cwd, abs);
          if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(abs)) return texte(`Fichier introuvable dans le projet : ${a.fichier_existant}. Pour une nouvelle création, appelle sans fichier_existant.`, true);
          this.exemplesVus.add(a.type);
          return texte(`OK : retouche de ${rel}, pas besoin d'exemple. Tu peux continuer.`);
        }
        const refusDa_ = this.refusDa();
        if (refusDa_) return texte(refusDa_, true);
        const l = this.o.exemples.lister(a.type, a.texte);
        // Modèle 3D : le style du jeu est demandé sur la même carte la première fois (même sans exemple).
        const style3d = a.type === 'modele3d' ? this.o.exemples.style() : null;
        const demanderStyle = a.type === 'modele3d' && !style3d;
        const maquette = this.o.exemples.serviceMaquette();
        // Rien à proposer (ni exemple, ni style à choisir, ni IA pour une maquette) : pas de carte.
        if (!l.duGenre.length && !l.autres.length && !demanderStyle && !maquette) {
          this.exemplesVus.add(a.type);
          const s = a.type === 'modele3d' ? this.o.exemples.choisirStyle(undefined, false) : '';
          return texte(`Aucun exemple de ce type dans les Inspirations de l'utilisateur : crée « ${a.objet} » de zéro.${s ? `\n${s}` : ''}`);
        }
        const { duGenre, autres } = l;
        const r = await this.demanderExemple(a.type, a.objet, l.genre, duGenre, autres, maquette, a.type === 'modele3d' ? style3d : undefined);
        if (!r) return texte("L'utilisateur n'a pas répondu (annulé). Ne crée rien : attends sa prochaine demande.");
        this.exemplesVus.add(a.type);
        const s = a.type === 'modele3d' ? this.o.exemples.choisirStyle(r.style, r.mode !== 'aucun' && r.mode !== 'maquette' && !!r.exemple) : '';
        if (r.mode === 'maquette' && r.exemple) return texte(this.o.exemples.texteMaquette(a.type, a.objet, r.exemple) + (s ? `\n${s}` : ''));
        // Document de l'onglet Images d'un autre jeu : copié dans ce projet pour que retoucher_image le reprenne.
        let liste = [...duGenre, ...autres];
        if (r.mode !== 'aucun' && r.exemple) {
          try {
            liste = liste.map((x) => (x.id === r.exemple && x.document ? this.o.exemples.importerDoc(x) : x));
          } catch (e) {
            return texte(`Impossible de reprendre ce document de l'onglet Images : ${(e as Error).message}. Refais-le en regardant son image.`, true);
          }
        }
        return texte(texteExemple(a.type, a.objet, r, liste) + (s ? `\n${s}` : ''));
      },
    );

    const genreJeu = tool(
      'definir_genre',
      `Note le genre du jeu (${GENRES_JEU.join(', ')}). Il range les exemples proposés par chercher_exemples (ceux de ce genre d'abord). À faire au début de la création du jeu, une fois l'idée claire, d'après les jeux Roblox semblables (marche_roblox).`,
      { genre: z.enum(GENRES_JEU) },
      async (a) => {
        try {
          return { content: [{ type: 'text' as const, text: `Genre du jeu noté : ${this.o.exemples.definirGenre(a.genre)}.` }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const palette = z.array(z.string()).max(6).describe('3 à 6 couleurs #rrggbb : dominante, secondaire, accent, sombre, clair');
    const choisirDa = tool(
      'choisir_da',
      `Direction artistique (DA) du jeu : OBLIGATOIRE avant la PREMIÈRE création visuelle (map, décor, interface, icône, modèle 3D, personnage, monstre, miniature) tant qu'elle n'est pas notée. Montre une carte où l'utilisateur choisit la FORME (${STYLES_3D.map((s) => NOMS_STYLES_3D[s]).join(', ')}) et le THÈME (moyen-âge, futuriste, bonbons… ou texte libre), puis ATTEND sa réponse. Tout ce qui se voit dans le jeu suivra ensuite cette DA. Si le jeu reprend un jeu existant (« Surfer la vague », « comme X ») ou si l'idée suggère un thème, remplis « proposition » (d'après le look du jeu d'origine : son image, ses vidéos avec videos_youtube) : la carte arrive pré-remplie et l'utilisateur valide ou change. Aussi pour changer la DA quand l'utilisateur le demande (carte pré-remplie avec la DA actuelle).`,
      {
        pour: z.string().describe('Ce que tu vas créer en premier, ex. « la map du lobby », « le menu principal »'),
        proposition: z
          .object({
            forme: z.enum(STYLES_3D).optional(),
            theme: z.string().optional().describe('Quelques mots, ex. « moyen-âge sombre »'),
            palette: palette.optional(),
            ambiance: z.string().optional().describe('Matières, lumière, police, créatures, en une phrase'),
            raison: z.string().optional().describe('Pourquoi cette proposition, en une ligne (montrée sur la carte)'),
          })
          .optional(),
      },
      async (a) => {
        const r = await this.demanderDa(a.pour, a.proposition);
        if (!r) return { content: [{ type: 'text' as const, text: "L'utilisateur n'a pas répondu (annulé). Ne crée rien de visuel : attends sa prochaine demande." }] };
        try {
          const d = this.o.exemples.modifierDa({ forme: r.forme, theme: r.theme, palette: r.palette ?? [], ambiance: r.ambiance ?? '', ecarts: r.ecarts ?? '' });
          return { content: [{ type: 'text' as const, text: `DA choisie par l'utilisateur.\n${texteDa(d, OUTIL_DA, OUTIL_DA_NOTER)}` }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const noterDa = tool(
      'definir_da',
      `Change une partie de la direction artistique du jeu sans carte, quand l'utilisateur dit exactement quoi (« passe en Cartoon », « thème pirates ») ou pour noter la palette / l'ambiance que tu as choisies, ou un écart voulu (« interface futuriste malgré le moyen-âge »). Seuls les champs donnés changent (texte vide = effacé). Pour un vrai choix de l'utilisateur, préfère choisir_da (carte).`,
      {
        forme: z.enum(STYLES_3D).optional(),
        theme: z.string().optional(),
        palette: palette.optional(),
        ambiance: z.string().optional(),
        ecarts: z.string().optional().describe('Écarts voulus par l’utilisateur (remplace les précédents : reprends-les si tu en ajoutes un)'),
      },
      async (a) => {
        try {
          const d = this.o.exemples.modifierDa(a);
          const t = daComplete(d) ? texteDa(d, OUTIL_DA, OUTIL_DA_NOTER) : `DA notée, mais incomplète (${d.forme ? 'thème' : 'forme'} manquant) : appelle ${OUTIL_DA}.`;
          return { content: [{ type: 'text' as const, text: `${t}${a.forme ? `\n${this.o.exemples.choisirStyle(undefined, false)}` : ''}` }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const materiauStuds = tool(
      'materiau_studs',
      "Style Studs : prépare le MaterialVariant « Studs » du jeu pour les Parts de la map (plots carrés arrondis en relief, 1 plot = 1 stud, teintés par la couleur de la Part). Envoie les 2 tuiles sur Roblox (une seule fois par projet) et écrit MaterialService.Studs dans le projet (la synchro le pose dans chaque place). À appeler une fois avant de construire ou de convertir une map en Studs ; ensuite, sur chaque Part : Material = Plastic, MaterialVariant = \"Studs\".",
      {},
      async () => {
        const refus = this.refusDa();
        if (refus) return { content: [{ type: 'text' as const, text: refus }], isError: true };
        try {
          return { content: [{ type: 'text' as const, text: await this.o.materiauStuds() }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const montrer = tool(
      'montrer_modele',
      "Ouvre l'aperçu d'un fichier du projet dans le logiciel, pour le montrer à l'utilisateur : modèle 3D (.blend, .fbx, .obj, .glb, .gltf : vue 3D + rendu Blender), animation de personnage `.anim.json` (mannequin, lecture, ralenti), écran d'interface ou effet visuel `.model.json` (téléphone / tablette / ordinateur simulés, ou particules), cinématique `.cine.json`, mécanique jouable au clavier `.meca.json` (skill lupo:apercus). À utiliser après avoir créé ou modifié l'un d'eux.",
      { fichier: z.string().describe('Chemin du fichier (absolu, ou relatif au dossier du projet)') },
      async ({ fichier }) => ({ content: [{ type: 'text', text: this.o.montrerModele(fichier) }] }),
    );

    const voirAnimation = tool(
      'voir_animation',
      "Te MONTRE une animation de personnage `.anim.json` : le mannequin de l'aperçu de Lupo est posé à plusieurs instants et tu reçois une planche d'images numérotées (caméra fixe cadrée sur tout le mouvement, grille = sol, temps et marqueurs écrits sur chaque image), avec des mesures en texte (hauteur du bassin, des mains et des pieds à chaque image, passage sous le sol, raccord de la boucle, point le plus rapide). À utiliser après chaque création ou modification d'une animation, AVANT de la montrer à l'utilisateur ou de dire qu'elle est finie : vérifie que le geste se lit bien, que rien ne traverse le corps ni le sol, que le timing est bon. Pour juger un instant précis (impact, sommet d'un saut), passe « temps ».",
      {
        fichier: z.string().describe('Chemin du fichier .anim.json (absolu, ou relatif au dossier du projet)'),
        images: z.number().optional().describe('Nombre d’images réparties sur la durée (2 à 16, défaut 8)'),
        temps: z.array(z.number()).max(16).optional().describe('Instants précis en secondes, ex. [0.9, 0.98, 1.05] (remplace « images »)'),
        vues: z.array(z.enum(VUES_ANIMATION)).max(3).optional().describe('Angles, une rangée par angle (défaut : trois_quarts). profil = son côté droit. Un saut ou un coup se juge mieux de profil, un geste de bras de face. Avec plusieurs vues, 16 images au total au maximum.'),
        trajectoires: z.boolean().optional().describe('Dessiner le chemin des mains et des pieds sur toute l’animation (défaut : non)'),
      },
      async (a) => {
        try {
          const r = await this.o.voirAnimation(a.fichier, { images: a.images, temps: a.temps, vues: a.vues, trajectoires: a.trajectoires });
          return {
            content: [{ type: 'text' as const, text: r.texte }, ...(r.image ? [{ type: 'image' as const, data: r.image, mimeType: 'image/jpeg' }] : [])],
            isError: r.erreur,
          };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const repondreApercu = async (genre: 'ecran' | 'effet' | 'cinematique' | 'animation_ui', fichier: string, o: Record<string, unknown>) => {
      try {
        const r = await this.o.voirApercu(genre, fichier, o);
        return {
          content: [{ type: 'text' as const, text: r.texte }, ...(r.image ? [{ type: 'image' as const, data: r.image, mimeType: 'image/jpeg' }] : [])],
          isError: r.erreur,
        };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
      }
    };
    const voirEcran = tool(
      'voir_ecran',
      "Te MONTRE un écran d'interface Roblox écrit en `.model.json` (ScreenGui au format de la synchro de Lupo, voir le skill lupo:apercus) tel qu'il s'affiche sur des appareils simulés (téléphone, tablette, ordinateur), avec le joystick, le bouton de saut et la barre de Roblox par-dessus, et la liste des points à vérifier : objets hors de l'écran, cachés par les commandes tactiles ou la barre, dans l'encoche, texte qui déborde ou trop petit, boutons trop petits pour un doigt, images introuvables. À utiliser après chaque création ou modification d'un écran, AVANT de le montrer à l'utilisateur.",
      {
        fichier: z.string().describe('Chemin du .model.json (absolu, ou relatif au dossier du projet)'),
        appareils: z.array(z.string()).max(4).optional().describe('Appareils, une rangée chacun (défaut : ["telephone", "ordinateur"]). Genres : ordinateur, telephone, tablette ; ou modèles : hd, portable, fullhd, qhd, iphone16promax, iphone16pro, iphone16, iphone14, iphonese, pixel7, galaxys8, ipad, ipadmini, ipadpro.'),
        afficher: z.array(z.string()).optional().describe('Noms d’objets cachés à montrer quand même (ex. ["Boutique"] pour voir un menu Visible=false), leurs parents sont montrés aussi'),
        cacher: z.array(z.string()).optional().describe('Noms d’objets à cacher'),
        tactile: z.boolean().optional().describe('Dessiner le joystick et le bouton de saut sur téléphone / tablette (défaut : oui)'),
      },
      async (a) => repondreApercu('ecran', a.fichier, { appareils: a.appareils, afficher: a.afficher, cacher: a.cacher, tactile: a.tactile }),
    );
    const animerUiOutil = tool(
      'animer_ui',
      `Pose, remplace ou retire les ANIMATIONS d'un objet d'un écran \`.model.json\` (attribut LupoClips, voir le skill lupo:apercus) : tout ce qui bouge dans une interface (icône arc-en-ciel, « x2 » qui bondit, fenêtre qui apparaît, texte écrit lettre par lettre, compteur, bouton qui grossit au survol…). L'utilisateur les voit jouer dans l'aperçu et dans la carte de validation, et le module AnimLupo les rejoue à l'identique dans le jeu. Préfère les MOTIFS (${MOTIFS.map((m) => m.nom).join(', ')}) ; « clips » = format libre pour le reste. Tout est vérifié avant d'écrire (rien n'est écrit en cas d'erreur) ; les motifs arcenciel / brillance ajoutent ce qu'il faut dans l'écran. Ensuite : voir_animation_ui.`,
      {
        fichier: z.string().describe('Chemin du .model.json (absolu, ou relatif au projet)'),
        objet: z.string().describe('Objet qui porte les animations, chemin par noms depuis l’écran (« Carte/Pastille » ; "" = l’écran)'),
        motifs: z
          .array(
            z.object({
              motif: z.enum(MOTIFS.map((m) => m.nom) as [string, ...string[]]).describe(MOTIFS.map((m) => `${m.nom} = ${m.aide} (défaut : ${m.quand})`).join(' ; ')),
              cible: z.string().optional().describe('Objet animé depuis l’objet porteur (défaut « . » = lui-même ; « Boutons/* » = tous ses objets, avec decalage)'),
              quand: z.enum(['ouverture', 'boucle', 'survol', 'clic']).optional().describe('Déclencheur (défaut : celui du motif)'),
              duree: z.number().optional(),
              delai: z.number().optional(),
              pause: z.number().optional().describe('Secondes entre deux tours d’une boucle'),
              force: z.number().optional().describe('1 = normal, 0,5 = discret, 2 = fort'),
              depuis: z.enum(['bas', 'haut', 'gauche', 'droite']).optional().describe('glisse'),
              de: z.number().optional().describe('compteur : départ'),
              a: z.number().optional().describe('compteur : arrivée'),
              format: z.enum(['entier', 'milliers', 'court']).optional().describe('compteur'),
              prefixe: z.string().optional(),
              suffixe: z.string().optional(),
              lettres: z.number().optional().describe('machine : nombre de lettres (défaut : compté sur le texte)'),
              decalage: z.number().optional().describe('Cascade : secondes entre les objets de « Dossier/* », ou entre les lettres'),
              parLettre: z.boolean().optional().describe('Animer un texte lettre par lettre (TextLabel / TextButton sur une ligne, TextSize fixe) : ex. tremble ou pop lettre par lettre ; vague, lettres et arcenciel_lettres le font toujours'),
            }),
          )
          .optional(),
        clips: z.array(z.record(z.string(), z.unknown())).optional().describe('Clips au format LupoClips du skill (quand, delai, repete, allerRetour, pause, pistes[{cible, prop, cles, ajout, decalage}])'),
        mode: z.enum(['remplacer', 'ajouter', 'retirer']).optional().describe('remplacer (défaut) les animations de l’objet, les ajouter aux siennes, ou les retirer'),
      },
      async (a) => {
        const r = this.o.animerUi(a as ArgsAnimerUi);
        return { content: [{ type: 'text' as const, text: r.texte }], isError: r.erreur };
      },
    );
    const voirAnimUi = tool(
      'voir_animation_ui',
      "Te MONTRE les animations d'un écran `.model.json` (LupoClips) : l'écran est joué avec le même moteur que le jeu et photographié à plusieurs instants (planche numérotée, temps écrit), avec des mesures (durée de chaque clip, boucle qui saute, ressort qui bouge encore, objet qui sort de l'écran, erreurs de format). Les clips « ouverture » / « boucle » partent à 0 s ; pour voir un survol ou un clic, donne « survol » ou « clic » (+ « a » = instant). À utiliser après chaque animer_ui, AVANT de montrer l'écran.",
      {
        fichier: z.string().describe('Chemin du .model.json'),
        images: z.number().optional().describe('Nombre d’images (2 à 12, défaut 8)'),
        duree: z.number().optional().describe('Secondes jouées (défaut : la fin des clips, ou 2 tours des boucles)'),
        temps: z.array(z.number()).max(12).optional().describe('Instants précis à photographier (s), au lieu de images / duree'),
        survol: z.string().optional().describe('Objet survolé (nom ou chemin « Carte/Acheter »)'),
        clic: z.string().optional().describe('Objet cliqué'),
        a: z.number().optional().describe('Instant du survol / clic (s, défaut 0)'),
        appareil: z.string().optional().describe('telephone (défaut), tablette, ordinateur ou un modèle (iphone16, ipad, fullhd…)'),
      },
      async (a) => repondreApercu('animation_ui', a.fichier, { ...a }),
    );
    const voirEffet = tool(
      'voir_effet',
      "Te MONTRE un effet visuel Roblox écrit en `.model.json` (ParticleEmitter, Beam, Trail, PointLight… au format de la synchro de Lupo, voir le skill lupo:apercus) : la simulation de Lupo est photographiée à plusieurs instants (planche numérotée, temps écrit, grille = 1 stud) avec un résumé (nombre de particules, taille de l'effet). À utiliser après chaque création ou modification d'un effet, AVANT de le montrer.",
      {
        fichier: z.string().describe('Chemin du .model.json (absolu, ou relatif au dossier du projet)'),
        images: z.number().optional().describe('Nombre d’images (2 à 12, défaut 6)'),
        duree: z.number().optional().describe('Secondes simulées (défaut : 2, ou la durée de l’effet)'),
        fond: z
          .enum(['ciel', 'sombre', 'gris', 'clair'])
          .optional()
          .describe('Fond (défaut : ciel = ciel de jour de Studio, comme en jeu ; sombre seulement pour un jeu de nuit ou une grotte)'),
      },
      async (a) => repondreApercu('effet', a.fichier, { images: a.images, duree: a.duree, fond: a.fond }),
    );
    const couleur = z.string().describe('Couleur CSS : #rrggbb, #rrggbbaa ou nom');
    const nomCalque = z.string().describe('Nom du calque');
    const modeFusion = z.enum(['multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion']).describe('Mode de fusion avec les calques dessous (absent = normal)');
    const unContour = z.object({ taille: z.number(), couleur });
    const contours = z
      .union([unContour, z.array(unContour).min(1).max(5)])
      .describe('Un contour, ou une liste empilée du plus intérieur au plus extérieur (ex. [{blanc 6}, {noir 8}] = titre de jeu)');
    const uneOmbre = z.object({ couleur: couleur.optional(), flou: z.number().optional(), dx: z.number().optional(), dy: z.number().optional() });
    const ombres = z.union([uneOmbre, z.array(uneOmbre).min(1).max(5)]).describe('Une ombre, ou une liste (ex. ombre portée noire + lueur colorée dx = dy = 0)');
    const retouche = tool(
      'retoucher_image',
      "Retouche ou fabrique une image avec l'éditeur d'images de Lupo (onglet Images, calques façon Figma) et l'enregistre en PNG dans le projet. C'est aussi LA façon de dessiner toute interface du jeu (puis image_vers_ecran). Tu reçois un aperçu + la liste des calques (nom, centre, taille) pour vérifier. Les calques restent modifiables par l'utilisateur dans l'onglet Images. Formats Roblox : icône de Game Pass / badge / produit 512×512 (Roblox l'affiche dans un CERCLE : garde le sujet au centre), icône du jeu 512×512, miniature 1920×1080, decal / texture 1024×1024, interface : taille libre avec fond transparent. Source : exactement une parmi « entree » (image du projet), « document » (id d'une image de l'onglet Images, pour la reprendre : il est donné dans chaque résultat) ou « nouvelle » (toile vide). Les opérations s'appliquent dans l'ordre. DONNE UN « nom » UNIQUE à chaque calque créé (image, texte, forme, fond) : les opérations de mise en page (aligner, distribuer, grouper, disposition, composant, instance, masque, modifier, dupliquer, supprimer) et « calque » des retouches les visent par ce nom. Sans « calque », retirer_fond / reglages / contour / ombre / masque_rond visent le dernier calque d'image ajouté. Coordonnées en pixels de la toile, x / y = CENTRE de l'élément. Interfaces : « slice » prépare un bouton / cadre qui s'étire (9-slice), et image_vers_ecran transforme le document entier en écran Roblox. Pour envoyer une image seule sur Roblox, demande ensuite la validation (demander_validation) avec le fichier de sortie. Détails : skill lupo:images-interface.",
      {
        entree: z.string().optional().describe('Image de départ (chemin absolu ou relatif au projet : PNG, JPG, WEBP)'),
        document: z.string().optional().describe("Id d'un document de l'onglet Images à reprendre (il est mis à jour, sauf avec « copier »)"),
        copier: z.boolean().optional().describe('Avec « document » : le prendre comme modèle sans le modifier, le résultat devient un NOUVEAU document (ex. pioche en or faite à partir de la pioche en fer validée)'),
        nouvelle: z.object({ largeur: z.number(), hauteur: z.number(), fond: couleur.optional() }).optional().describe('Toile vide (fond transparent si absent)'),
        operations: z
          .array(
            z.discriminatedUnion('op', [
              z.object({ op: z.literal('format'), largeur: z.number(), hauteur: z.number(), mode: z.enum(['couvrir', 'contenir', 'etirer']).optional().describe('couvrir (défaut) = remplit en coupant ; contenir = tout visible avec des marges') }).describe('Change la taille de la toile en replaçant le contenu'),
              z.object({ op: z.literal('recadrer'), x: z.number(), y: z.number(), largeur: z.number(), hauteur: z.number() }).describe('Garde le rectangle (x, y = coin haut gauche)'),
              z.object({ op: z.literal('tourner'), angle: z.union([z.literal(90), z.literal(180), z.literal(270)]) }),
              z.object({ op: z.literal('retourner'), sens: z.enum(['horizontal', 'vertical']) }),
              z.object({ op: z.literal('retirer_fond'), qualite: z.enum(['rapide', 'haute']).optional().describe('haute (défaut) = meilleur, 224 Mo téléchargés une fois') }),
              z
                .object({ op: z.literal('agrandir'), calque: nomCalque.optional(), facteur: z.union([z.literal(2), z.literal(4)]).optional().describe('Défaut 4') })
                .describe('Agrandit les PIXELS d’un calque d’image avec une IA (Real-ESRGAN) : plus net quand l’image est petite ou floue (image ≤ 1024 px). Même taille sur la toile'),
              z
                .object({
                  op: z.literal('vectoriser'),
                  calque: nomCalque.optional(),
                  couleurs: z.number().optional().describe('Nombre de couleurs gardées (2 à 64, défaut 24 ; moins = plus plat, mais des couleurs proches se mélangent)'),
                  detail: z.number().optional().describe('0 = très simplifié, 1 = fidèle (défaut 0.8)'),
                })
                .describe('Transforme un calque d’image en formes de couleur unie aux bords lisses (look dessin vectoriel / cartoon plat), redessiné net en grand'),
              z.object({ op: z.literal('reglages'), luminosite: z.number().optional(), contraste: z.number().optional(), saturation: z.number().optional(), teinte: z.number().optional().describe('degrés'), flou: z.number().optional().describe('pixels') }).describe('luminosite / contraste / saturation : -100 à 100, 0 = inchangé'),
              z
                .object({
                  op: z.literal('contour'),
                  calque: nomCalque.optional(),
                  taille: z.number().optional(),
                  couleur: couleur.optional(),
                  contours: z.array(unContour).min(1).max(5).optional().describe('Plusieurs contours empilés (remplace taille / couleur), du plus intérieur au plus extérieur'),
                })
                .describe('Contour autour de la forme (style icône Roblox) ; taille 0 = retirer'),
              z
                .object({
                  op: z.literal('ombre'),
                  calque: nomCalque.optional(),
                  couleur: couleur.optional(),
                  flou: z.number().optional(),
                  dx: z.number().optional(),
                  dy: z.number().optional(),
                  ombres: z.array(uneOmbre).min(1).max(5).optional().describe('Plusieurs ombres / lueurs (remplace couleur / flou / dx / dy)'),
                  aucune: z.boolean().optional().describe('Retirer les ombres'),
                })
                .describe('Ombre portée (dx = dy = 0 : lueur)'),
              z.object({ op: z.literal('masque_rond'), calque: nomCalque.optional() }).describe('Coupe le calque en cercle'),
              z.object({ op: z.literal('image'), fichier: z.string(), nom: nomCalque.optional(), x: z.number().optional(), y: z.number().optional(), largeur: z.number().optional(), hauteur: z.number().optional(), angle: z.number().optional() }).describe('Ajoute une image en calque (centrée si x / y absents)'),
              z.object({
                op: z.literal('texte'),
                texte: z.string(),
                nom: nomCalque.optional(),
                x: z.number().optional(),
                y: z.number().optional(),
                taille: z.number().optional(),
                police: z.enum(['Luckiest Guy', 'Fredoka One', 'Bangers', 'Montserrat', 'Nunito', 'Oswald', 'Roboto', 'Press Start 2P', 'Permanent Marker', 'Creepster', 'Comic Neue']).optional(),
                couleur: couleur.optional(),
                degrade: z.array(couleur).min(2).max(4).optional().describe('Dégradé vertical (remplace couleur)'),
                contour: contours.optional(),
                ombre: z.union([z.boolean(), uneOmbre, z.array(uneOmbre).min(1).max(5)]).optional().describe('true = ombre douce sous le texte ; ou une / plusieurs ombres'),
                angle: z.number().optional(),
                fusion: modeFusion.optional(),
                flou_calque: z.number().optional().describe('Flou du calque en pixels'),
              }),
              z.object({
                op: z.literal('forme'),
                forme: z.enum(['rectangle', 'ellipse', 'etoile', 'polygone']),
                nom: nomCalque.optional(),
                x: z.number(),
                y: z.number(),
                largeur: z.number(),
                hauteur: z.number(),
                couleur: couleur.optional(),
                degrade: z.array(couleur).min(2).max(4).optional(),
                rayon: z.number().optional().describe('Coins arrondis du rectangle'),
                angle: z.number().optional().describe('Rotation en degrés (ex. manche de pioche penché)'),
                cotes: z.number().optional().describe('Côtés du polygone / branches de l’étoile'),
                contour: contours.optional(),
                derriere: z.boolean().optional().describe('Placer sous tous les autres calques (fond)'),
                fusion: modeFusion.optional(),
                flou_calque: z.number().optional().describe('Flou du calque en pixels (lueurs, ombres douces)'),
                ombre: ombres.optional(),
              }),
              z.object({ op: z.literal('fond'), nom: nomCalque.optional(), couleur: couleur.optional(), degrade: z.array(couleur).min(2).max(4).optional() }).describe('Remplit le fond de la toile'),
              // Mise en page façon Figma
              z
                .object({
                  op: z.literal('aligner'),
                  calques: z.array(nomCalque).min(1),
                  mode: z.enum(['gauche', 'centre_h', 'droite', 'haut', 'centre_v', 'bas', 'centre']),
                  sur: z.enum(['ensemble', 'toile']).optional().describe('Un seul calque : toujours la toile. Plusieurs : ensemble (défaut) = entre eux ; toile = chacun sur la toile'),
                  marge: z.number().optional().describe('Distance au bord de la toile (avec la toile)'),
                })
                .describe('Aligne des calques (bords ou centres de leurs boîtes)'),
              z
                .object({
                  op: z.literal('distribuer'),
                  calques: z.array(nomCalque).min(2),
                  axe: z.enum(['horizontal', 'vertical']),
                  espace: z.number().optional().describe('Écart fixe en pixels : les calques sont rangés à la suite dans l’ordre donné, à partir du premier. Sans : écarts égaux entre le premier et le dernier (3 calques minimum)'),
                })
                .describe('Répartit des calques en rangée ou en colonne'),
              z.object({ op: z.literal('grouper'), calques: z.array(nomCalque).min(2), nom: nomCalque.optional() }).describe('Groupe des calques du même niveau (le groupe se déplace, s’aligne, se masque et devient un CanvasGroup / Frame dans l’écran Roblox)'),
              z.object({ op: z.literal('degrouper'), calque: nomCalque }),
              z.object({ op: z.literal('masque'), calque: nomCalque, forme: nomCalque.describe('Calque (forme, texte ou image) qui découpe « calque » ; il disparaît de la liste et devient le masque') }).describe('Découpe un calque avec la forme d’un autre (ex. image dans un rectangle arrondi)'),
              z.object({ op: z.literal('retirer_masque'), calque: nomCalque }).describe('Le masque redevient un calque normal'),
              z.object({ op: z.literal('dupliquer'), calque: nomCalque, nom: nomCalque.optional(), dx: z.number().optional(), dy: z.number().optional() }).describe('Copie un calque ou un groupe (ex. 3 cartes de boutique identiques), décalé de dx / dy'),
              z.object({ op: z.literal('supprimer'), calque: nomCalque }),
              z
                .object({
                  op: z.literal('disposition'),
                  calque: nomCalque.describe('Groupe à ranger'),
                  sens: z.enum(['ligne', 'colonne', 'grille', 'aucune']),
                  espace: z.number().optional().describe('Écart entre les éléments en pixels (défaut 16)'),
                  marge: z.number().optional().describe('Marge autour des éléments si le groupe a un fond (défaut 16)'),
                  alignement: z.enum(['debut', 'centre', 'fin']).optional().describe('Sur l’autre axe (défaut centre)'),
                  colonnes: z.number().optional().describe('Grille : nombre de colonnes'),
                })
                .describe(
                  'Auto-layout façon Figma : les éléments du groupe sont rangés tout seuls dans l’ordre des calques (le plus bas d’abord) et le restent après chaque opération (texte allongé, élément ajouté…). Un rectangle « Fond… » tout en bas du groupe s’agrandit autour (marge). Dans l’écran Roblox → UIListLayout / UIGridLayout (le code peut cloner un élément, il se range seul).',
                ),
              z
                .object({ op: z.literal('composant'), calque: nomCalque, aucun: z.boolean().optional().describe('Ne plus être un composant') })
                .describe('Fait d’un calque / groupe un COMPOSANT : ses instances le recopient à chaque changement (change le composant une fois, toutes les cartes suivent)'),
              z
                .object({
                  op: z.literal('instance'),
                  composant: nomCalque.optional().describe('Nouvelle instance : le composant à copier'),
                  calque: nomCalque.optional().describe('OU une instance existante à changer'),
                  nom: nomCalque.optional(),
                  x: z.number().optional(),
                  y: z.number().optional(),
                  dans: nomCalque.optional().describe('Groupe où la ranger (ex. la liste disposée)'),
                  textes: z.record(z.string(), z.string()).optional().describe('Textes remplacés par nom de calque, ex. { "Prix": "250", "Titre": "Pioche en or" } ("" = celui du composant)'),
                  images: z.record(z.string(), z.string()).optional().describe('Images remplacées par nom de calque : { "Icone": "Images/PiocheOr.png" }'),
                })
                .describe('Instance d’un composant (nouvelle avec « composant », ou existante avec « calque ») : même dessin, ses propres textes / images'),
              z.object({ op: z.literal('detacher'), calque: nomCalque }).describe('L’instance devient un groupe normal (ne suit plus le composant)'),
              z
                .object({
                  op: z.literal('etat_bouton'),
                  calque: nomCalque.describe('Groupe « Bouton… » (de préférence le composant)'),
                  etat: z.enum(['survol', 'appuye', 'desactive', 'selectionne']),
                  retirer: z.boolean().optional().describe('Supprimer cet état'),
                })
                .describe(
                  'Ajoute au bouton un ÉTAT dessiné (variante Figma) : calque « État Survol / Appuyé / Désactivé / Sélectionné » = copie de son aspect normal déjà un peu changée (plus clair / plus sombre et plus petit / gris / liseré doré), caché dans l’aperçu. Dans le jeu, il remplace l’aspect normal tout seul au survol et à l’appui ; désactivé / sélectionné = SetAttribute("LupoEtat", "desactive" | "selectionne") dans le code. Retouche ses calques par chemin : « Bouton Acheter/État Survol/Fond ».',
                ),
              z
                .object({
                  op: z.literal('modifier'),
                  calque: nomCalque,
                  nouveau_nom: z.string().optional(),
                  x: z.number().optional().describe('Nouveau centre'),
                  y: z.number().optional(),
                  largeur: z.number().optional().describe('Taille de la boîte ; images / textes / groupes gardent leurs proportions si une seule dimension est donnée'),
                  hauteur: z.number().optional(),
                  echelle: z.number().optional().describe('Multiplie la taille (1.2 = +20 %)'),
                  angle: z.number().optional(),
                  opacite: z.number().optional().describe('0 à 1'),
                  visible: z.boolean().optional(),
                  ordre: z.enum(['devant', 'derriere', 'monter', 'descendre']).optional().describe('Place dans la pile (dans son groupe s’il en a un)'),
                  texte: z.string().optional().describe('Calque texte : nouveau texte'),
                  taille: z.number().optional().describe('Calque texte : taille de police'),
                  couleur: couleur.optional(),
                  degrade: z.array(couleur).min(2).max(4).optional(),
                  rayon: z.number().optional().describe('Rectangle : coins arrondis'),
                  contour: contours.optional(),
                  fusion: modeFusion.optional(),
                  flou_calque: z.number().optional(),
                })
                .describe('Change un calque existant (position, taille, ordre, couleur, texte…)'),
              z
                .object({
                  op: z.literal('slice'),
                  gauche: z.number().optional(),
                  haut: z.number().optional(),
                  droite: z.number().optional().describe('Défaut : comme gauche'),
                  bas: z.number().optional().describe('Défaut : comme haut'),
                  aucun: z.boolean().optional().describe('Retirer le 9-slice'),
                })
                .describe('9-slice : épaisseur en pixels des bords qui NE s’étirent PAS (coins arrondis, cadre). Le résultat donne le SliceCenter à mettre dans Roblox'),
            ]),
          )
          .max(80),
        sortie: z.string().describe('Fichier PNG à écrire dans le projet, ex. Images/IconeVIP.png'),
        nom: z.string().optional().describe("Nom affiché dans l'onglet Images"),
      },
      async (a) => {
        const refus = a.nouvelle ? this.garde('interface') : null;
        if (refus) return { content: [{ type: 'text' as const, text: refus }], isError: true };
        try {
          const r = await this.o.retoucherImage(a as unknown as ArgsRetouche);
          return {
            content: [
              { type: 'text' as const, text: r.texte },
              ...(r.apercu ? [{ type: 'image' as const, data: r.apercu, mimeType: 'image/jpeg' }] : []),
              ...(r.apercuEtats ? [{ type: 'image' as const, data: r.apercuEtats, mimeType: 'image/jpeg' }] : []),
            ],
            isError: r.erreur,
          };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    // Demande l'autorisation (pas dans allowedTools) : envoie des images sur Roblox et écrit dans default.project.json.
    const versEcran = tool(
      'image_vers_ecran',
      "Transforme un document de l'onglet Images (fait avec retoucher_image) en ÉCRAN Roblox jouable : `.model.json` (ScreenGui) rangé dans StarterGui et déclaré dans default.project.json, comme le bouton « Écran Roblox » de l'éditeur. Rectangles, cercles, textes et groupes deviennent de vrais objets Roblox (Frame, TextLabel, UICorner, UIStroke, UIGradient, CanvasGroup) nommés comme les calques ; le reste (images, étoiles, ombres, flou, masques…) est envoyé sur Roblox en image (clé Roblox du projet, mêmes images = pas de renvoi) et posé en ImageLabel. Tailles en proportions : l'écran garde sa forme sur téléphone et PC. Calque / groupe nommé « Bouton… » → bouton cliquable (ses calques « État … » de l'op etat_bouton → enfants cachés avec l'attribut LupoEtatVisuel, montrés au survol / à l'appui / désactivé / sélectionné par le module BoutonsLupo) ; groupe « Defilement… » masqué par un rectangle → zone qui défile (ScrollingFrame avec barre). Un écran du même nom est remplacé. Ensuite : voir_ecran sur le fichier donné, puis branche les boutons dans le code. Voir le skill lupo:images-interface.",
      {
        document: z.string().describe("Id du document de l'onglet Images (donné par retoucher_image)"),
        nom: z.string().describe('Nom de l’écran (ScreenGui et fichier), ex. « Boutique » → src/StarterGui/Boutique.model.json'),
      },
      async (a) => {
        const refus = this.garde('interface');
        if (refus) return { content: [{ type: 'text' as const, text: refus }], isError: true };
        try {
          const r = await this.o.imageVersEcran(a);
          return { content: [{ type: 'text' as const, text: r.texte }], isError: r.erreur };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const voirCine = tool(
      'voir_cinematique',
      "Te MONTRE une cinématique `.cine.json` (voir le skill lupo:apercus) : images prises par la caméra du film à plusieurs instants (16:9, temps et plan écrits) + une vue de dessus du trajet de la caméra. À utiliser après chaque création ou modification, AVANT de la montrer.",
      {
        fichier: z.string().describe('Chemin du .cine.json (absolu, ou relatif au dossier du projet)'),
        images: z.number().optional().describe('Nombre d’images (2 à 12, défaut 8)'),
        temps: z.array(z.number()).max(12).optional().describe('Instants précis en secondes (remplace « images »)'),
      },
      async (a) => repondreApercu('cinematique', a.fichier, { images: a.images, temps: a.temps }),
    );

    // Captures de Roblox Studio (le plugin cadre, Lupo photographie la fenêtre).
    const capturer = async (o: OptionsCapture) => {
      try {
        const r = await this.o.capturerStudio(o);
        return { content: [{ type: 'text' as const, text: r.texte }, { type: 'image' as const, data: r.image, mimeType: 'image/jpeg' }] };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
      }
    };
    const cible = z.string().optional().describe('Objet à cadrer, chemin avec des points : « Workspace.Carte.Tour », « ReplicatedStorage.Modeles.Epee » (sans service = Workspace). Sans cible : la vue actuelle de l’utilisateur.');
    const recul = z.number().optional().describe('Recul de la caméra : 1 = l’objet remplit l’image (défaut), 2 = deux fois plus loin, 0.5 = plus près');
    const garder = z.boolean().optional().describe('Laisser la caméra sur la cible après la capture (défaut : non, elle revient où elle était)');
    const place = z.string().optional().describe('Projet à plusieurs places seulement : nom de la place (ex. « Lobby ») dont le Studio est visé. Sans : le premier Studio relié au projet.');
    const studio = [
      tool(
        'studio_capture',
        'Photographie la vue 3D de Roblox Studio (le Studio relié au projet) et te montre l’image. Avec « cible », la caméra cadre l’objet ; avec plusieurs « vues », tu reçois une planche avec un angle par image (pour juger un modèle ou une construction sous toutes ses faces).',
        {
          cible,
          vues: z.array(z.enum(VUES)).max(6).optional().describe('Angles de la cible (défaut : trois_quarts). L’avant d’un modèle est sa face -Z (LookVector).'),
          recul,
          delai: z.number().optional().describe('Attente en secondes avant la photo (0 à 10) : laisse une interface, une image ou un effet finir de s’afficher'),
          garder_vue: garder,
          place,
        },
        (a) => capturer({ cible: a.cible, vues: a.vues, recul: a.recul, delai: a.delai, garderVue: a.garder_vue, place: a.place }),
      ),
      tool(
        'studio_rafale',
        'Prend une rafale d’images de la vue 3D de Roblox Studio sur une durée et te les montre en planche numérotée (de gauche à droite puis de haut en bas, temps écrit sur chaque image) : pour juger une animation, un effet (particules, tween, lumière) ou un mouvement. En mode édition rien ne bouge tout seul : passe « code » pour déclencher l’action au début de la rafale (la place est remise comme avant à la fin). Marche aussi pendant un test (Play) lancé par l’utilisateur (sans « code » : la caméra du joueur cadre la cible, puis lui est rendue).',
        {
          cible,
          vue: z.enum(VUES).optional().describe('Angle de la cible (défaut : trois_quarts)'),
          recul,
          images: z.number().optional().describe('Nombre d’images (2 à 16, défaut 8)'),
          duree: z.number().optional().describe('Durée totale en secondes (0,2 à 10, défaut 2)'),
          delai: z.number().optional().describe('Attente en secondes avant la première image (0 à 10) ; avec « code », compte à partir du lancement du code'),
          code: z
            .string()
            .optional()
            .describe(
              'Luau lancé au début de la rafale, mode édition seulement (droits de plugin) : jouer une animation (animator:LoadAnimation(anim):Play() — Lupo la fait avancer pendant la rafale ; animation pas encore publiée : KeyframeSequenceProvider:RegisterKeyframeSequence(ks) donne un id), un tween (TweenService:Create(…):Play()), ouvrir une porte, activer des particules… La cible doit déjà exister. Tout est annulé à la fin (rien n’est gardé : pour construire, utilise studio_code). Le code peut attendre (task.wait) ; il est arrêté à la fin de la rafale. Avec « code », recul vaut 1,5 par défaut et Lupo te dit si la cible sort de l’image.',
            ),
          garder_vue: garder,
          place,
        },
        (a) => capturer({ cible: a.cible, vues: a.vue ? [a.vue] : undefined, recul: a.recul, images: a.images ?? 8, duree: a.duree, delai: a.delai, garderVue: a.garder_vue, code: a.code, place: a.place }),
      ),
    ];

    // Arbre, sortie, code, playtest (étape 4 du plugin).
    const texteStudio = async (f: () => Promise<string>) => {
      try {
        return { content: [{ type: 'text' as const, text: await f() }] };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
      }
    };
    const os = this.o.outilsStudio;
    const studioOutils = [
      tool(
        'studio_arbre',
        'Montre l’arbre du jeu ouvert dans Roblox Studio (objets, classes, nombre d’enfants), depuis un objet ou depuis les services principaux. Les séries d’objets identiques sont résumées (« ×N »).',
        {
          chemin: z.string().optional().describe('Objet de départ : « Workspace.Carte », « ReplicatedStorage », « StarterGui.Boutique » (sans service = Workspace). Sans chemin : les services principaux.'),
          profondeur: z.number().optional().describe('Niveaux dépliés sous le départ (0 à 12, défaut 2)'),
          details: z.boolean().optional().describe('Ajouter les propriétés utiles (position/taille/ancrée des pièces, lignes des scripts, valeurs, attributs « @nom=valeur »…)'),
          max: z.number().optional().describe('Nombre maximum d’objets listés (défaut 300, max 3000)'),
          place,
        },
        (a) => texteStudio(() => os.arbre(a)),
      ),
      tool(
        'studio_logs',
        'Lit la sortie (console « Output ») de Roblox Studio : print, warn, erreurs. Pendant une partie (Play) lancée par l’utilisateur, renvoie la sortie de la partie (serveur + client) ; sinon celle du mode édition. Pour tester toi-même le jeu, utilise plutôt studio_playtest (la sortie est dans son résultat).',
        {
          niveau: z.enum(['tout', 'avertissements', 'erreurs']).optional().describe('« erreurs » = seulement les erreurs ; « avertissements » = erreurs + warn (défaut : tout)'),
          nombre: z.number().optional().describe('Nombre de lignes, les plus récentes (défaut 60, max 400)'),
          filtre: z.string().optional().describe('Garder seulement les lignes qui contiennent ce texte'),
          place,
        },
        (a) => texteStudio(() => os.logs(a)),
      ),
      tool(
        'studio_verifier_map',
        'Contrôle automatique de la map ouverte dans Roblox Studio (rien n’est modifié) : 1) faces superposées — deux faces dans le même plan qui scintillent en jeu (« z-fighting »), pièces en double ; 2) objets qui flottent à quelques studs d’un autre (ou du terrain) sans le toucher ; 3) articulations : Weld / Motor6D / WeldConstraint / contraintes vides, décalées (la pièce sautera au lancement) ou sans effet (charnière entre deux pièces ancrées), et pièces libres que la physique fera tomber ; 4) points d’apparition : SpawnLocation enfouie dans une construction ou recouverte ; 5) pièces en double exactes (code lancé deux fois) ; 6) pièces perdues (très loin du reste, ou sous FallenPartsDestroyHeight) ; 7) collisions à juger : pièces invisibles qui bloquent, sols / murs visibles qu’on traverse ; 8) déplacements du joueur (devinés depuis la SpawnLocation) : passages trop étroits / trop bas ou marche trop haute qui rendent une zone inaccessible, trous dans le sol où l’on tombe dans le vide, escaliers aux marches trop hautes ou irrégulières, portes et couloirs de moins de 7 studs de haut (échelle humaine : personnage d’environ 5 studs) ; 9) fentes de lumière : murs / sols / plafonds posés bout à bout sans recouvrement ou séparés d’une fente fine (règle : enfoncer de 0,1 à 0,3 stud et faire différer les tailles de 0,0001) ; 10) conseils de performance (suggestions : ombres des petites pièces, pièces minuscules, modèles énormes, lumières serrées, CollisionFidelity, CanTouch). Avec une « cible », les pièces voisines (sol, SpawnLocation, murs autour) comptent aussi. Donne les chemins des objets, l’écart et la position : corrige puis relance jusqu’à ce que ce soit propre. À lancer après chaque construction ou modification de la map ou d’un modèle. Un objet qui flotte exprès : attribut LupoIgnorer = true.',
        {
          cible: z.string().optional().describe('Objet à vérifier avec tout ce qu’il contient : « Workspace.Carte.Maison » (sans service = Workspace). Défaut : tout le Workspace.'),
          verifications: z.array(z.enum(['faces', 'fentes', 'doublons', 'flottantes', 'articulations', 'apparitions', 'perdues', 'collisions', 'passages', 'trous', 'marches', 'portes', 'performance'])).optional().describe('Contrôles à faire (défaut : tous)'),
          ecart_max: z.number().optional().describe('Écart maximum signalé pour un objet qui flotte, en studs (0,1 à 50, défaut 3) : au-delà, on suppose que c’est voulu'),
          tolerance: z.number().optional().describe('Écart entre deux faces en dessous duquel elles scintillent, en studs (défaut 0,02)'),
          selectionner: z.boolean().optional().describe('Sélectionner dans Studio les objets en cause, pour que l’utilisateur les voie (défaut : non)'),
          place,
        },
        (a) => texteStudio(() => os.verifierMap({ cible: a.cible, verifications: a.verifications, ecartMax: a.ecart_max, tolerance: a.tolerance, selectionner: a.selectionner, place: a.place })),
      ),
      tool(
        'studio_code',
        'Exécute du code Luau dans la place ouverte dans Roblox Studio (mode édition, droits de plugin) et renvoie ce qu’il affiche (print/warn) et ce qu’il renvoie (return). Pour construire ou modifier la map, créer des objets, lire des propriétés. Les changements s’annulent avec Ctrl+Z dans Studio. Jamais pour le code du jeu (il reste en TypeScript dans src/, la synchro l’envoie). require relit à chaque fois le code à jour des modules (pas de cache). Une boucle sans task.wait() bloquerait Studio.',
        {
          code: z.string().describe('Code Luau, ex. « local p = Instance.new("Part") p.Anchored = true p.Parent = workspace return p »'),
          delai: z.number().optional().describe('Temps maximum en secondes (1 à 300, défaut 30)'),
          place,
        },
        (a) => {
          const refus = CONSTRUIT_MAP.test(a.code) ? this.refusDa() : null;
          return texteStudio(async () => {
            if (refus) throw new Error(refus);
            return os.code(a.code, a.delai, a.place);
          });
        },
      ),
      tool(
        'studio_playtest',
        'Lance une partie de test dans Roblox Studio et répond « RÉUSSI » ou « RATÉ », avec la sortie du jeu (serveur et clients) et des mesures de vitesse (images/s, pire image, mémoire, objets, réseau, dessins). Sans « code » ni « scenario » : le jeu tourne « duree » secondes, RATÉ s’il y a une erreur. Avec « code » : ton test Luau tourne côté serveur, avec l’objet `lupo` : lupo.verifier(condition, "message") (RATÉ si faux), lupo.reussi("message"), lupo.rate("message"), lupo.joueur(n) (joueur n° n, défaut 1), lupo.joueurs(), lupo.personnage(n), lupo.trouver("Workspace.X"), lupo.attendre(s), et les actions d’un vrai joueur : lupo.touche(n, "W", 1.5), lupo.clic(n, "Boutique.Acheter"), lupo.taper(n, "texte", "Cadre.Saisie", true), lupo.aller(n, {x, y, z}). Avec « scenario » : une suite d’étapes rejouable (touches, clics, texte tapé, déplacements, vérifications), enregistrée dans Tests/ du projet — voir le skill « verification ». « joueurs » = 2 à 4 joueurs à la fois ; « appareil » = téléphone, tablette ou console simulés (écran, tactile) avec examen de l’interface. La partie s’arrête toute seule ; rien n’est modifié dans la place.',
        {
          code: z.string().optional().describe('Test Luau (côté serveur), ex. « local j = lupo.joueur() lupo.verifier(j and j:FindFirstChild("leaderstats"), "pas de leaderstats") »'),
          scenario: z
            .union([
              z.string(),
              z.object({
                nom: z.string().optional(),
                description: z.string().optional(),
                joueurs: z.number().optional(),
                appareil: z.string().optional(),
                orientation: z.enum(['paysage', 'portrait']).optional(),
                duree: z.number().optional(),
                attente: z.number().optional(),
                etapes: z.array(z.record(z.string(), z.unknown())),
              }),
            ])
            .optional()
            .describe(
              'Chemin d’un scénario du projet (« Tests/achat.scenario.json » ou « achat »), « tous » pour rejouer tout Tests/, ou le scénario lui-même : { nom, joueurs?, appareil?, etapes: [ { "touche": "W", "pendant": 1.5 }, { "touches": ["LeftShift","W"], "pendant": 1 }, { "clic": "Boutique.Cadre.Acheter" } (chemin depuis PlayerGui) ou { "clic": [0.5, 0.8] } (fraction de l’écran), { "taper": "bonjour", "dans": "Cadre.Saisie", "entree": true }, { "aller": [10, 3, 0] } ou { "aller": "Workspace.Boutique" }, { "attendre": 2 }, { "verifier": "lupo.joueur(1).leaderstats.Pieces.Value == 90", "message": "…" }, { "attendre_que": "…", "delai": 10 }, { "code": "…" }, { "audit_interface": true } ] }. Chaque étape peut avoir "joueur": 2, "nom": "…", et "cote": "client" (verifier / attendre_que / code dans le client du joueur : lupo.gui("Boutique.Cadre") = son interface).',
            ),
          enregistrer: z.union([z.boolean(), z.string()]).optional().describe('Avec un scénario donné en entier : l’enregistrer dans Tests/ pour le rejouer plus tard (true = nom tiré du scénario, ou un chemin « Tests/achat.scenario.json »)'),
          joueurs: z.number().optional().describe('Nombre de joueurs (1 à 4, défaut 1) : à 2 ou plus, Studio ouvre une fenêtre par joueur (plus long à démarrer)'),
          appareil: z.string().optional().describe('Appareil simulé : « telephone » (iPhone 14), « android », « petit_telephone », « tablette », « console », « pc », ou un id du simulateur de Studio (« iphone_16_pro », « samsung_galaxy_s25_ultra », « ipad_pro_M4_11in »…). Remis comme avant à la fin.'),
          orientation: z.enum(['paysage', 'portrait']).optional().describe('Orientation du téléphone / de la tablette (défaut : paysage)'),
          audit_interface: z.boolean().optional().describe('Examiner l’interface de chaque joueur à la fin (dépasse de l’écran, texte coupé, bouton caché ou trop petit) ; automatique avec « appareil »'),
          mode: z.enum(['joueur', 'serveur']).optional().describe('« joueur » = Play avec joueur(s) et client(s) (défaut) ; « serveur » = Run, serveur seul (plus rapide, pas de joueur)'),
          duree: z.number().optional().describe('Durée maximum en secondes (1 à 300 ; défaut 5 sans code, 30 avec, estimée pour un scénario)'),
          attente: z.number().optional().describe('Secondes laissées aux scripts du jeu pour démarrer avant le test (défaut 1, 3 à plusieurs joueurs)'),
          echec_si_erreur: z.boolean().optional().describe('Une erreur dans la sortie du jeu rend le test RATÉ (défaut : oui)'),
          place,
        },
        (a) =>
          texteStudio(
            async () =>
              (
                await os.playtest({
                  code: a.code,
                  scenario: a.scenario,
                  enregistrer: a.enregistrer,
                  joueurs: a.joueurs,
                  appareil: a.appareil,
                  orientation: a.orientation,
                  audit: a.audit_interface,
                  mode: a.mode,
                  duree: a.duree,
                  attente: a.attente,
                  echecSiErreur: a.echec_si_erreur,
                  place: a.place,
                })
              ).texte,
          ),
      ),
    ];

    // Outils de génération : seulement pour les services activés .
    const cles = clesDepuisEnv(this.o.cles);
    const generation = [];
    const bibli = z.boolean().optional().describe('Ranger aussi le fichier dans la bibliothèque partagée de Lupo (défaut : non)');
    const assetExistant = z.string().optional().describe('Id d’un asset de l’onglet Assets : le résultat devient une nouvelle révision de cet asset (après « Refaire ») au lieu d’un nouvel asset');
    const brut = z
      .boolean()
      .optional()
      .describe('true = envoyer la description telle quelle. Sinon Lupo la réécrit avant l’envoi (anglais, structure, DA du jeu) et te rend le prompt vraiment envoyé : garde tous tes détails, il n’invente rien.');
    if (cles.meshy) {
      const cle = cles.meshy;
      generation.push(
        tool(
          'generer_modele',
          "Génère un modèle 3D avec Meshy, à partir d'une description (en anglais de préférence) ou d'une image de départ. Enregistre Modeles/<nom>.glb (+ miniature .png) dans le projet. Prend 1 à 5 minutes, coûte des crédits Meshy.",
          {
            nom: z.string().describe('Nom du fichier, ex. « Coffre_Tresor »'),
            description: z.string().optional().describe('Ce qu’il faut modéliser, ex. « stylized low poly treasure chest, wooden with gold trim, game asset »'),
            image: z.string().optional().describe('Image de départ (chemin du projet ou URL) : remplace la description'),
            textures: z.boolean().optional().describe('Avec textures (défaut : oui ; non = forme grise, moins chère)'),
            polygones: z.number().optional().describe('Nombre de faces visé (500 à 20 000, défaut 8 000 ; Roblox limite à 20 000 triangles par maillage)'),
            brut,
            bibliotheque: bibli,
            asset: assetExistant,
          },
          (a, extra) =>
            this.generer(extra, async (signal) => {
              const refus = a.asset ? null : this.garde('modele3d'); // nouvelle révision d'un asset existant : pas d'exemple
              if (refus) throw new Error(refus);
              const r = await this.fabriquer({ asset: a.asset, nom: a.nom, type: 'modele', outil: 'meshy', prompt: a.description ?? (a.image ? `Image : ${a.image}` : undefined), creation: a.description && !a.image ? { outil: 'modele', nom: a.nom, description: a.description, service: 'meshy', textures: a.textures !== false, polygones: a.polygones ?? 8000 } : undefined }, () =>
                genererModele(
                  cle,
                  { projet: this.o.cwd, nom: a.nom, description: a.description, image: a.image, textures: a.textures !== false, polygones: a.polygones ?? 8000, prompt: { brut: a.brut } },
                  signal,
                  (t) => this.o.emettre({ t: 'progression', texte: t }),
                ),
              );
              return this.ranger(r, a.bibliotheque, 'modele', 'meshy', a.nom);
            }),
        ),
      );
    }
    if (cles.elevenlabs) {
      const cle = cles.elevenlabs;
      generation.push(
        tool(
          'generer_son',
          'Génère un son avec ElevenLabs : effet sonore (≤ 30 s), musique (5 à 300 s) ou voix (lit un texte). Enregistre un .mp3 dans Sons/ (ou Musiques/) du projet.',
          {
            nom: z.string().describe('Nom du fichier, ex. « Piece_Ramassee »'),
            type: z.enum(['effet', 'musique', 'voix']),
            description: z.string().describe('Effet / musique : ce qu’on entend (en anglais de préférence). Voix : le texte exact à dire.'),
            duree: z.number().optional().describe('Durée en secondes (effet : 0,5 à 30, sinon automatique ; musique : défaut 60)'),
            instrumental: z.boolean().optional().describe('Musique sans paroles (défaut : oui)'),
            voix: z.string().optional().describe('Id de voix ElevenLabs (voix : sinon une voix par défaut)'),
            brut,
            bibliotheque: bibli,
            asset: assetExistant,
          },
          (a, extra) =>
            this.generer(extra, async (signal) => {
              const r = await this.fabriquer({ asset: a.asset, nom: a.nom, type: a.type === 'musique' ? 'musique' : 'son', outil: 'elevenlabs', prompt: a.description, creation: a.type === 'voix' ? undefined : { outil: a.type === 'musique' ? 'musique' : 'bruitage', nom: a.nom, description: a.description, ...(a.duree ? { duree: a.duree } : {}), ...(a.type === 'musique' ? { instrumental: a.instrumental !== false } : {}) } }, () =>
                genererSon(
                  cle,
                  { projet: this.o.cwd, nom: a.nom, type: a.type, description: a.description, duree: a.duree, instrumental: a.instrumental, voix: a.voix, prompt: { brut: a.brut } },
                  signal,
                  (t) => this.o.emettre({ t: 'progression', texte: t }),
                ),
              );
              return this.ranger(r, a.bibliotheque, a.type === 'musique' ? 'musique' : 'son', 'elevenlabs', a.nom);
            }),
        ),
      );
    }
    if (cles.openai || cles.gemini || cles.chatgpt) {
      const services = [cles.chatgpt && 'chatgpt', cles.openai && 'openai', cles.gemini && 'gemini'].filter(Boolean) as [ServiceImage, ...ServiceImage[]];
      generation.push(
        tool(
          'generer_image',
          `Génère des images (${services.join(', ')}) : icônes, images d'interface, textures, miniatures du jeu. Enregistre Images/<nom>.png dans le projet ; tu reçois un aperçu pour vérifier le résultat.${cles.chatgpt ? ' chatgpt = abonnement ChatGPT de l’utilisateur (1 à quelques minutes par image).' : ''}`,
          {
            nom: z.string().describe('Nom du fichier, ex. « Icone_Epee »'),
            description: z.string().describe('L’image voulue, précise (style, couleurs, cadrage)'),
            format: z.enum(['carre', 'paysage', 'portrait', 'miniature']).optional().describe('Défaut : carré. miniature = 16:9 en 1920×1080 (miniatures Roblox)'),
            transparent: z.boolean().optional().describe('Fond transparent (icônes, éléments d’interface) ; si le service rend un fond opaque (Gemini toujours, ChatGPT parfois), Lupo le retire automatiquement (détourage IA)'),
            nombre: z.number().optional().describe('Nombre de versions (1 à 4, défaut 1)'),
            service: z.enum(services).optional().describe('Service à utiliser (sinon choisi automatiquement)'),
            reference: z.string().optional().describe('Image de départ à modifier ou imiter (chemin du projet ; Gemini ou ChatGPT)'),
            usage: z
              .enum(['icone', 'miniature', 'interface', 'texture', 'image'])
              .optional()
              .describe('À quoi sert l’image (règles de cadrage ajoutées au prompt) : icone, miniature, interface (bouton, cadre), texture (qui se répète), image (le reste)'),
            brut,
            bibliotheque: bibli,
            asset: assetExistant,
          },
          (a, extra) =>
            this.generer(extra, async (signal) => {
              const refus = a.asset ? null : this.refusDa(); // nouvelle révision d'un asset existant : déjà fait dans la DA
              if (refus) throw new Error(refus);
              const r = await this.fabriquer({ asset: a.asset, nom: a.nom, type: 'image', outil: a.service ?? 'image', prompt: a.description, creation: a.reference ? undefined : demandeImageAgent(a) }, () =>
                genererImage(
                  cles,
                  {
                    projet: this.o.cwd,
                    nom: a.nom,
                    description: a.description,
                    format: a.format ?? 'carre',
                    transparent: !!a.transparent,
                    nombre: a.nombre ?? 1,
                    service: a.service,
                    reference: a.reference,
                    prompt: { usage: a.usage, brut: a.brut },
                  },
                  signal,
                  (t) => this.o.emettre({ t: 'progression', texte: t }),
                ),
              );
              return this.ranger(r, a.bibliotheque, 'image', a.service ?? 'image', a.nom);
            }),
        ),
      );
    }
    if (generation.length)
      generation.push(
        tool(
          'recettes',
          "Recettes de l'utilisateur : consignes de génération qui lui ont donné de bons résultats (gardées depuis l'onglet Assets, communes à tous ses jeux). lister = toutes les recettes ; utiliser = la description remplie avec ton sujet + l'appel d'outil à faire ensuite (generer_image, generer_modele ou generer_son). La DA du jeu est ajoutée par Lupo à l'envoi : ne la réécris pas dans le sujet.",
          {
            action: z.enum(['lister', 'utiliser']),
            id: z.string().optional().describe('utiliser : id (ou nom exact) de la recette'),
            sujet: z.string().optional().describe(
              'utiliser : ce qui remplace {sujet}, court (l’objet + les détails que l’utilisateur a donnés), dans la langue de la consigne de la recette, ex. « une épée en feu ». N’ajoute de toi-même ni couleurs, ni style, ni cadrage, ni DA (déjà dans la consigne ou ajoutés par Lupo), ni détails inventés.',
            ),
          },
          async (a) => {
            try {
              const texte = a.action === 'lister' ? texteListeRecettes() : utiliserRecette(String(a.id ?? ''), String(a.sujet ?? ''), cles);
              return { content: [{ type: 'text' as const, text: texte }] };
            } catch (e) {
              return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
            }
          },
        ),
      );
    const valider = tool(
      'demander_validation',
      "Demande à l'utilisateur de valider un asset (modèle 3D, image, son, musique, animation) avant de l'utiliser dans le jeu, et ATTEND sa réponse (une carte s'affiche dans le chat et dans l'onglet Assets ; pas de délai). « Accepter » : l'asset est validé puis publié sur Roblox (tu reçois son rbxassetid ; une animation se publie avec « Mettre en jeu »). « Refaire » : tu reçois ce qu'il faut changer → fais une nouvelle révision du même asset puis redemande. Donne « asset » (id renvoyé par un outil de génération) ou « fichier » (un fichier du projet que tu as fait toi-même ; avec « asset », il devient une nouvelle révision de cet asset). INTERFACE (écran `.model.json`, type « interface ») : quand l'utilisateur demande une interface / un menu, soumets l'écran avec demander_validation(fichier=…) après l'avoir vérifié avec voir_ecran ; il l'essaie dans l'aperçu interactif (sons, animations, menus des attributs Lupo*), et « Accepter » te dit de la brancher dans le jeu (rien n'est publié sur Roblox). ANIMATION VISUELLE d'un asset (icône qui bouge, bouton animé) : une image fixe ne la montre pas → place l'asset dans un écran .model.json et passe-le en « apercu » : l'utilisateur voit l'écran jouable directement dans la carte du chat, sans ouvrir l'onglet Assets.",
      {
        asset: z.string().optional().describe('Id de l’asset (onglet Assets), ex. « coffre-tresor »'),
        fichier: z.string().optional().describe('Fichier du projet à soumettre (chemin absolu ou relatif) : .glb/.fbx/.obj/.blend, .png/.jpg, .mp3/.ogg/.wav, .anim.json, écran .model.json'),
        nom: z.string().optional().describe('Nom lisible du nouvel asset (avec « fichier » seulement ; défaut : nom du fichier)'),
        type: z.enum(['modele', 'image', 'son', 'musique', 'animation', 'interface']).optional().describe('Type (avec « fichier » ; deviné par l’extension sinon)'),
        message: z.string().optional().describe('Une phrase pour l’utilisateur : ce que c’est et à quoi ça va servir'),
        apercu: z.string().optional().describe('Écran .model.json du projet à montrer JOUABLE dans la carte du chat (animations, survol, menus), pour un asset qui ne se juge pas en image fixe (ex. icône animée placée dans l’écran Shop). Une interface soumise s’y montre déjà toute seule.'),
      },
      async (a, extra) => {
        // Nouvel asset d'interface ou de modèle soumis sans avoir regardé les exemples (créé par un autre chemin) : refusé.
        const genre = a.type ?? (a.fichier ? (/\.model\.json$/i.test(a.fichier) ? 'interface' : /\.(blend|fbx|obj|glb|gltf)$/i.test(a.fichier) ? 'modele' : undefined) : undefined);
        const refus = !a.asset && genre === 'interface' ? this.garde('interface') : !a.asset && genre === 'modele' ? this.garde('modele3d') : null;
        if (refus) return { content: [{ type: 'text' as const, text: refus }], isError: true };
        const arret = new AbortController();
        (extra as { signal?: AbortSignal } | undefined)?.signal?.addEventListener('abort', () => arret.abort());
        this.generations.add(arret);
        try {
          return { content: [{ type: 'text' as const, text: await this.o.assets.demander(a, arret.signal, this.o.emettre) }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        } finally {
          this.generations.delete(arret);
        }
      },
    );

    const porteeMemoire = z.enum(['projet', 'partout']).optional().describe('« projet » (défaut) = ce jeu seulement ; « partout » = tous les projets de l’utilisateur');
    const enTexte = (f: () => string) => {
      try {
        return { content: [{ type: 'text' as const, text: f() }] };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
      }
    };
    const retenir = tool(
      'retenir',
      "Enregistre dans la mémoire des agents une chose que l'utilisateur t'a demandé de retenir (« souviens-toi que… »), ou une leçon tirée d'une de ses corrections (lecon=true). Tous les prochains agents la recevront dans leurs consignes. Une phrase courte et autonome par appel (ex. « La monnaie du jeu s'appelle Gemmes, jamais Coins. »). L'utilisateur voit et modifie la mémoire du projet dans la note « Mémoire des agents » (panneau Notes), celle de tous les projets dans Réglages → Agents.",
      {
        texte: z.string().describe('Le souvenir, en une phrase au présent'),
        remplace: z.string().optional().describe("Quand l'utilisateur change une décision déjà retenue : quelques mots de l'ancien souvenir, remplacé par celui-ci (un seul à la fois)"),
        portee: porteeMemoire,
        lecon: z.boolean().optional().describe("true = leçon tirée d'une correction de l'utilisateur (règle « faire X / ne pas faire Y, parce que Z »)"),
      },
      async (a) => enTexte(() => this.o.memoire.retenir(a.portee ?? 'projet', a.lecon && !/^le[çc]on\s*:/i.test(a.texte.trim()) ? `Leçon : ${a.texte.trim()}` : a.texte, a.remplace)),
    );
    const oublierOutil = tool(
      'oublier',
      "Retire de la mémoire des agents le souvenir qui contient le texte donné (« oublie que… »), un seul à la fois. Aucun ou plusieurs : rien ne change et tu reçois la liste pour préciser. Le texte retiré est gardé dans Notes/Archives.",
      { texte: z.string().describe('Quelques mots du souvenir à retirer'), portee: porteeMemoire },
      async (a) => enTexte(() => this.o.memoire.oublier(a.portee ?? 'projet', a.texte)),
    );
    const marche = tool(
      'marche_roblox',
      "Le marché Roblox avec les vraies données (recherche Roblox + radar de Lupo, qui relève les jeux toutes les 30 minutes quand Lupo est ouvert). Actions : « chercher » (mots-clés → jeux classés par joueurs en ligne, part de chacun, concentration du n°1, âge, J'aime, créateur, croissance / élan / estimations du radar s'il les suit) ; « jeu » (fiche d'un jeu : chiffres, courbe des joueurs par jour, estimations « va percer » et « bots », jeux semblables) ; « tendances » (jeux jeunes qui montent selon le radar, éventuellement d'un thème ; sans thème : aussi les thèmes qui montent ; + thèmes suivis par l'utilisateur) ; « noms » (noms de jeu candidats → titres identiques ou proches déjà pris, mots risqués). Rien n'est modifié. Skill : lupo:analyser-idee.",
      {
        action: z.enum(['chercher', 'jeu', 'tendances', 'noms']),
        texte: z.string().optional().describe('« chercher » : mots-clés, en anglais comme les joueurs (ex. « steal a », « tsunami escape ») ; « tendances » : thème facultatif (ex. « tsunami »)'),
        pages: z.number().optional().describe('« chercher » : pages de 40 jeux (1 à 5, défaut 3)'),
        jeu: z.string().optional().describe('« jeu » : id du jeu (universe), id de la place, ou lien roblox.com/games/…'),
        noms: z.array(z.string()).max(20).optional().describe('« noms » : noms candidats (20 au plus)'),
        nombre: z.number().optional().describe('Nombre de jeux listés (5 à 50, défaut 25)'),
      },
      async (a) => {
        try {
          return { content: [{ type: 'text' as const, text: await marcheRoblox(radarOuvert(), a) }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const youtube = tool(
      'videos_youtube',
      "Vidéos YouTube sur un jeu ou un thème Roblox, pour comprendre POURQUOI il plaît (voies officielles). Actions : « chercher » (mots-clés → vidéos avec vues, vues par jour = élan, j'aime, commentaires, âge, durée, chaîne ; « roblox » ajouté s'il manque) ; « video » (fiche d'une vidéo : description, tags, commentaires les plus pertinents des spectateurs = ce qu'ils aiment / reprochent) ; « regarder » (Gemini regarde la vidéo et répond en texte court : jeu montré, boucle, hook, pourquoi les joueurs aiment, critiques, monétisation, pistes de différence ; + ta question). « chercher » coûte 100 unités du quota YouTube gratuit (10 000 / jour), « video » 2 ; « regarder » coûte quelques centimes de Gemini : 1 à 3 vidéos bien choisies suffisent. Rien n'est modifié. Skill : lupo:analyser-idee.",
      {
        action: z.enum(['chercher', 'video', 'regarder']),
        texte: z.string().optional().describe('« chercher » : mots-clés en anglais comme les joueurs (ex. « steal a chicken », « tsunami brainrot »)'),
        ordre: z.enum(['pertinence', 'vues', 'recentes']).optional().describe('« chercher » : tri (défaut pertinence)'),
        jours: z.number().optional().describe('« chercher » : vidéos publiées depuis N jours (défaut 60)'),
        nombre: z.number().optional().describe('« chercher » : nombre de vidéos (5 à 25, défaut 12)'),
        langue: z.string().optional().describe('« chercher » : langue préférée des vidéos (défaut « en » ; « fr », « es »… ou « toutes »)'),
        video: z.string().optional().describe('« video » / « regarder » : id de la vidéo ou lien youtube.com / youtu.be'),
        commentaires: z.number().optional().describe('« video » : nombre de commentaires (0 à 100, défaut 30)'),
        question: z.string().optional().describe('« regarder » : question en plus (ex. « comment marche le vol entre joueurs ? »)'),
        minutes: z.number().optional().describe('« regarder » : minutes regardées depuis le début (1 à 40, défaut 15 ; plus = plus cher)'),
      },
      async (a) => {
        try {
          return { content: [{ type: 'text' as const, text: await videosYoutube({ youtube: this.o.cles.YOUTUBE_API_KEY || undefined, gemini: this.o.cles.GEMINI_VIDEO_API_KEY || cles.gemini }, a) }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const statsJeu = tool(
      'stats_jeu',
      "Les vrais chiffres du jeu publié de ce projet, lus chez Roblox (API Analytics, clé Roblox de l'utilisateur) : joueurs actifs, nouveaux / revenants, retour J1 / J7 / J30 avec marge d'erreur et repères (médiane, top 1 %), durée des parties, temps de jeu, découverte (vus → clics → parties), payeurs et Robux, plantages et sorties mémoire, répartition par plateforme (part, durée, J1, images/s), sources des joueurs, pays, images/s et plantages par version publiée (dernière contre précédente), ce que le jeu envoie avec AnalyticsService (entonnoirs et plus grosse fuite, économie gagné / dépensé / achats, événements perso), premier problème dans l'ordre du skill diagnostic, dates marquées (versions publiées, corrections de Diagnostic/journal.md) et avant / après la dernière (ou « depuis »). Relève chez Roblox si les chiffres ont plus de 6 h. Rien n'est modifié. Skill : lupo:diagnostic.",
      {
        jours: z.number().optional().describe('Période résumée : 7 à 90 derniers jours connus (défaut 28)'),
        depuis: z.string().optional().describe('Date « AAAA-MM-JJ » : avant / après cette date (14 jours de chaque côté) ; défaut : la dernière date marquée'),
        parJour: z.boolean().optional().describe('Joindre le tableau jour par jour de la période'),
        actualiser: z.boolean().optional().describe('Relever chez Roblox même si les chiffres ont moins de 6 h'),
      },
      async (a) => {
        try {
          return { content: [{ type: 'text' as const, text: await statsPourAgent(this.o.cwd, a) }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const passes = tool(
      'passes_jeu',
      "Game Passes du jeu relié à ce projet, avec la clé Roblox gardée par Lupo. « lister » : nom, id et prix des passes existants (à faire d'abord). « creer » : crée UN pass (nom, description, prix), en vente et public tout de suite, impossible à supprimer ensuite → seulement après l'accord de l'utilisateur sur le nom et le prix. Renvoie l'id à mettre dans le code.",
      {
        action: z.enum(['lister', 'creer']),
        nom: z.string().optional().describe('Pour creer : nom vu par les joueurs (en anglais, 50 caractères max)'),
        description: z.string().optional().describe('Pour creer : ce que le pass donne (en anglais)'),
        prix: z.number().optional().describe('Pour creer : prix en Robux'),
      },
      async (a) => {
        try {
          return { content: [{ type: 'text' as const, text: await passesJeu(this.o.cles.ROBLOX_API_KEY, lireJeu(this.o.cwd)?.universeId, a) }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    const erreursJoueurs = tool(
      'erreurs_joueurs',
      "Erreurs de scripts des vrais joueurs du jeu publié (onglet Statistiques → « Erreurs des joueurs »). « lister » : erreurs à traiter des 7 derniers jours (id, nombre, message, trace). « retirer » : enlève de la liste les erreurs que tu viens de régler, avec raison = « corrigee » (la cause est trouvée et corrigée dans le code) ou « rien » (tu as vérifié dans le code : sans effet pour les joueurs, rien à corriger) et une note d'une phrase. Retire toi-même dès que c'est réglé, sans demander : l'utilisateur voit les erreurs retirées avec ta note et peut les remettre. N'en retire JAMAIS une dont la cause n'est pas trouvée, dont la correction n'est pas faite, ou que tu n'as pas regardée.",
      {
        action: z.enum(['lister', 'retirer']),
        ids: z.array(z.string()).optional().describe('Pour retirer : id exacts des erreurs (plusieurs si elles ont la même cause)'),
        raison: z.enum(['corrigee', 'rien']).optional().describe('Pour retirer'),
        note: z.string().optional().describe("Pour retirer : une phrase courte et simple, dans la langue de l'utilisateur (ce qui plantait, ou pourquoi ce n'est rien)"),
      },
      async (a) => {
        try {
          return { content: [{ type: 'text' as const, text: await erreursPourAgent(this.o.cwd, a) }] };
        } catch (e) {
          return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
        }
      },
    );

    let consignes = CONSIGNES + consignesGeneration(cles);
    if (consignesGeneration(cles)) consignes += consignesRecettes();
    // Skill « jeu-en-anglais » actif → rappel permanent (un skill seul ne se charge que si l'agent y pense).
    if (this.o.plugin && fs.existsSync(path.join(this.o.plugin, 'skills', 'jeu-en-anglais')))
      consignes += `\n\nLangue du JEU : tout texte vu par les joueurs (interface, boutons, messages, Kick, notifications, noms d'objets, colonnes leaderstats, Tool.Name, panneaux, dialogues, voix, textes dans les images, nom et description du jeu, Game Passes) s'écrit en ANGLAIS, même si l'utilisateur te le demande en français ; toi, tu continues à lui parler français. Charge lupo:jeu-en-anglais avant d'écrire ces textes. Seule exception : l'utilisateur demande explicitement une autre langue pour le jeu.`;
    // Skill « lectures-deleguees » actif → sous-agents à modèle imposé + rappel permanent (le modèle peut changer en cours : la règle Opus/Fable est dans le texte).
    const deleguer = !!this.o.plugin && fs.existsSync(path.join(this.o.plugin, 'skills', 'lectures-deleguees'));
    if (deleguer)
      consignes += `\n\nLectures déléguées : si ton modèle est Opus ou Fable, confie toute lecture de plus de 3 fichiers, toute recherche de code dont tu ne connais pas l'emplacement et la découverte du projet en début de conversation à un sous-agent (outil Agent) : « lecteur » (Haiku) pour chercher et lire, « analyste » (Sonnet) pour résumer un système ou comparer des fichiers. Brief précis, réponse courte demandée (fichier:ligne, noms, pas le contenu). Lis toi-même seulement les fichiers que tu vas modifier. Charge lupo:lectures-deleguees pour les détails. Sur Sonnet ou Haiku, lis toi-même.`;
    if (this.o.consignes?.trim()) consignes += `\n\nConsignes de l'utilisateur (à respecter dans tout le projet) :\n${this.o.consignes.trim()}`;
    if (this.o.role?.trim()) consignes += `\n\nTon rôle dans l'équipe d'agents :\n${this.o.role.trim()}`;
    if (this.o.langue === 'en') consignes += `\n\nLANGUAGE: the user reads English. Always answer in English (keep code identifiers as they are).`;
    const ajoutes = serveursPourSdk(this.o.serveursMcp ?? []);
    if (Object.keys(ajoutes).length)
      consignes += `\n\nOutils ajoutés par l'utilisateur (serveurs MCP) : ${Object.keys(ajoutes).join(', ')} (outils mcp__<nom>__…). Utilise-les quand ils servent la demande ; chaque appel demande l'accord de l'utilisateur.`;
    try {
      consignes += this.o.memoire.consignes();
    } catch {
      /* mémoire illisible : la session démarre sans */
    }
    // Projet à plusieurs places : la consigne vient de Lupo (le CLAUDE.md d'un ancien projet peut ne pas l'avoir).
    const places = lirePlaces(this.o.cwd);
    if (places && places.length > 1)
      consignes += `\n\nCe jeu a ${places.length} places (${places.map((p) => p.nom + (p.depart ? ' = départ' : '')).join(', ')}). Code d'une place : src/places/<Nom> ; src/server, src/client, src/shared vont dans toutes ; outils studio_* : paramètre « place ». Publier une place ne publie pas les autres : à la fin d'un tour où tu as changé le code ou la map d'une ou plusieurs places, rappelle à l'utilisateur de publier CHAQUE place modifiée (nomme-les), chacune depuis son propre Studio (Fichier → Publier sur Roblox), sinon la téléportation vers elle échoue en ligne. Le panneau Roblox → Places de Lupo marque « jamais publiée » les places encore vides en ligne.`;

    // Genre du jeu (range les exemples des Inspirations).
    let genre: GenreJeu | null = null;
    try {
      genre = this.o.exemples.genre();
    } catch {
      /* fichier illisible : comme s'il n'y en avait pas */
    }
    consignes += genre
      ? `\n\nGenre du jeu : ${genre} (${OUTIL_GENRE} pour le changer si l'utilisateur le demande).`
      : `\n\nGenre du jeu : pas encore noté. Dès que l'idée du jeu est claire (au début de sa création), déduis son genre parmi ${GENRES_JEU.join(', ')} d'après les jeux Roblox qui lui ressemblent (${OUTIL_MARCHE}, action « chercher »), note-le avec ${OUTIL_GENRE} et dis-le en une ligne.`;

    // Direction artistique du jeu (forme + thème : tout ce qui se voit se ressemble).
    try {
      consignes += `\n\n${consigneDa(this.o.exemples.da(), OUTIL_DA, OUTIL_DA_NOTER)}`;
    } catch {
      /* fichier illisible : la garde des outils redemandera la DA */
    }

    // Sons du jeu (onglet Sons) : la consigne vient de Lupo, comme pour les places.
    const sons = fichierSons(this.o.cwd);
    if (sons && fs.existsSync(path.join(this.o.cwd, sons)))
      consignes += `

Sons du jeu : tous les effets sonores sont dans ${sons} (onglet Sons de Lupo, où l'utilisateur les écoute et les règle à l'oreille). Format : { "version": 1, "actions": { "Nom": { "description", "categorie", "sons": [{ "id": "rbxassetid://…", "nom", "volume": 0.5, "vitesse": 1, "debut"?, "fin"? (secondes du son d'origine), "chance"? (poids, 1 par défaut) }], "variation"? (0,05 = ± 5 % de hauteur au hasard), "limite"? (lectures max par seconde), "groupeLimite"? } } } ; plusieurs sons dans une action = un tiré au hasard à chaque fois. Nouveau son : ajoute une action (description courte de quand il joue) puis joue-la par son nom (TypeScript : jouerSon("Nom") de shared/sons). Jamais d'id de son ailleurs dans le code. Ne change pas les réglages d'une action existante sans qu'on te le demande.`;

    this.requete = query({
      prompt: this.file,
      options: {
        cwd: this.o.cwd,
        permissionMode: this.o.mode,
        model: this.o.modele || undefined,
        effort: (this.o.effort || undefined) as 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined,
        resume: this.o.reprendre,
        // Copie coupée à ce message : l'ancienne conversation reste intacte.
        ...(this.o.reprendre && this.o.fourche ? { resumeSessionAt: this.o.fourche, forkSession: true } : {}),
        includePartialMessages: true,
        env: this.o.env,
        pathToClaudeCodeExecutable: this.o.binaire,
        systemPrompt: { type: 'preset', preset: 'claude_code', append: consignes },
        // La mémoire automatique de Claude Code est coupée : les souvenirs passent par retenir / oublier (visibles dans Lupo).
        settings: { autoMemoryEnabled: false, disableAllHooks: true }, // pas les hooks de l'utilisateur (ex. notification « Stop ») : Lupo a ses propres notifications
        mcpServers: { ...ajoutes, logiciel: createSdkMcpServer({ name: 'logiciel', version: '0.1.0', tools: [proposer, exemples, genreJeu, choisirDa, noterDa, materiauStuds, montrer, voirAnimation, voirEcran, animerUiOutil, voirAnimUi, voirEffet, voirCine, retouche, versEcran, valider, retenir, oublierOutil, marche, youtube, statsJeu, passes, erreursJoueurs, ...studio, ...studioOutils, ...generation] }) },
        plugins: this.o.plugin ? [{ type: 'local', path: this.o.plugin }] : undefined,
        ...(deleguer ? { agents: SOUS_AGENTS_LECTURE } : {}),
        // Sans autorisation : lire un skill, regarder Studio (rien n'est modifié). studio_code demande (il modifie la place).
        // Garde des Inspirations : Blender lancé pour créer un modèle sans avoir regardé les exemples → refusé.
        hooks: {
          PreToolUse: [
            // Clé secrète écrite dans le jeu → refusé, quel que soit le mode d'autorisation (sous-agents compris).
            {
              matcher: OUTILS_ECRITURE,
              hooks: [
                async (entree) => {
                  const e = entree as { tool_name?: string; tool_input?: Record<string, unknown> };
                  const refus = refusCle(String(e.tool_name), e.tool_input ?? {});
                  return refus ? { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const, permissionDecisionReason: refus } } : {};
                },
              ],
            },
            {
              matcher: 'Bash|PowerShell|mcp__blender__execute_blender_code.*',
              hooks: [
                async (entree) => {
                  const e = entree as { tool_name?: string; tool_input?: { command?: unknown } };
                  const commande = String(e.tool_input?.command ?? '');
                  const blender =
                    String(e.tool_name).startsWith('mcp__blender__') || (/blender/i.test(commande) && /--python/i.test(commande) && !/verifier_modele|export_roblox|apercu\.py/i.test(commande));
                  const refus = blender ? this.garde('modele3d') : null;
                  return refus ? { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const, permissionDecisionReason: refus } } : {};
                },
              ],
            },
          ],
        },
        allowedTools: [OUTIL_CHOIX, OUTIL_EXEMPLES, OUTIL_GENRE, OUTIL_DA, OUTIL_DA_NOTER, OUTIL_VALIDER, OUTIL_RETENIR, OUTIL_OUBLIER, OUTIL_MONTRER, OUTIL_VOIR_ANIM, OUTIL_VOIR_ECRAN, OUTIL_ANIMER_UI, OUTIL_VOIR_ANIM_UI, OUTIL_VOIR_EFFET, OUTIL_VOIR_CINE, OUTIL_RETOUCHE, OUTIL_CAPTURE, OUTIL_ARBRE, OUTIL_LOGS, OUTIL_VERIF_MAP, OUTIL_MARCHE, OUTIL_YOUTUBE, OUTIL_STATS, OUTIL_ERREURS, 'Skill'],
        canUseTool: (outil, entree, { signal, suggestions }) => {
          // Rafale et playtest SANS code : regarder / tester, sans autorisation. AVEC code : du Luau de l'agent tourne
          // (requêtes HTTP, DataStore… jamais annulés, même par la rafale) → on demande, comme pour studio_code.
          // Un scénario avec des étapes code / verifier / attendre_que fait aussi tourner du Luau de l'agent.
          const avecCode = (typeof entree.code === 'string' && entree.code.trim() !== '') || (outil === OUTIL_PLAYTEST && scenarioAvecCode(entree.scenario, this.o.cwd));
          if ((outil === OUTIL_RAFALE || outil === OUTIL_PLAYTEST) && !avecCode) return Promise.resolve({ behavior: 'allow' as const, updatedInput: entree });
          // Game Passes : lister est libre ; créer (public, définitif) se demande à chaque fois, sans « toujours autoriser ».
          if (outil === OUTIL_PASSES) return entree.action === 'lister' ? Promise.resolve({ behavior: 'allow' as const, updatedInput: entree }) : this.demanderPermission(outil, entree, signal);
          return this.demanderPermission(outil, entree, signal, suggestions);
        },
        stderr: (d) => console.error('[claude]', d),
      },
    });
    void this.lire();
  }

  /** Générations en cours (arrêtées par « Stop »). */
  private generations = new Set<AbortController>();

  /** Lance une génération ; l'erreur devient un résultat d'outil lisible par l'agent. */
  private async generer(extra: unknown, f: (signal: AbortSignal) => Promise<Resultat>) {
    const arret = new AbortController();
    (extra as { signal?: AbortSignal } | undefined)?.signal?.addEventListener('abort', () => arret.abort());
    this.generations.add(arret);
    try {
      const r = await f(arret.signal);
      return {
        content: [
          { type: 'text' as const, text: r.texte },
          ...r.images.map((im) => ({ type: 'image' as const, data: im.data, mimeType: im.mimeType })),
        ],
      };
    } catch (e) {
      return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
    } finally {
      this.generations.delete(arret);
    }
  }

  /**
   * Génération suivie dans l'onglet Assets : révision « en cours » tout de suite, puis brouillon (ou échec).
   * Plusieurs images d'un coup : la première va dans cette révision, les autres deviennent des assets à part.
   */
  private async fabriquer(
    o: { asset?: string; nom: string; type: TypeAssetProjet; outil: string; prompt?: string; creation?: DemandeCreation },
    f: () => Promise<Resultat>,
  ): Promise<Resultat> {
    const A = this.o.assets;
    let rev: { id: string; n: number } | undefined;
    try {
      rev = A.debut(o);
    } catch {
      /* registre illisible : la génération continue sans lui */
    }
    let r: Resultat;
    try {
      r = await f();
    } catch (e) {
      if (rev) A.fin(rev.id, rev.n, { erreur: (e as Error).message });
      throw e;
    }
    if (!rev || !r.fichiers[0]) return r;
    try {
      const autres: string[] = [];
      const promptEnvoye = r.prompt?.ameliore ? r.prompt.prompt : undefined;
      if (o.type === 'image') {
        A.fin(rev.id, rev.n, { fichier: r.fichiers[0], promptEnvoye });
        for (const f2 of r.fichiers.slice(1)) {
          const x = A.debut({ ...o, asset: undefined });
          A.fin(x.id, x.n, { fichier: f2, promptEnvoye });
          autres.push(`${path.basename(f2)} → asset "${x.id}"`);
        }
      } else A.fin(rev.id, rev.n, { fichier: r.fichiers[0], miniature: o.type === 'modele' ? r.fichiers[1] : undefined, promptEnvoye });
      r.texte +=
        `\nOnglet Assets : asset "${rev.id}", révision ${rev.n} (brouillon)${autres.length ? ` ; autres versions : ${autres.join(', ')}` : ''}.` +
        `\nQuand le résultat te convient, demande la validation avec demander_validation(asset="${rev.id}") AVANT de l'utiliser dans le jeu.`;
    } catch (e) {
      r.texte += `\n(Onglet Assets : pas pu enregistrer la révision : ${(e as Error).message})`;
    }
    return r;
  }

  private ranger(r: Resultat, bibliotheque: boolean | undefined, type: 'modele' | 'image' | 'son' | 'musique', source: string, nom: string): Resultat {
    if (!bibliotheque) return r;
    // Pour un modèle, seul le .glb va dans la bibliothèque (la miniature est refaite par Lupo).
    const fichiers = type === 'modele' ? r.fichiers.filter((f) => /\.glb$/i.test(f)) : r.fichiers;
    const tags = nom.split(/[\s_-]+/).filter((t) => t.length > 2).map((t) => t.toLowerCase());
    return { ...r, texte: `${r.texte}\n${this.o.ajouterBibliotheque(fichiers, type, source, tags)}` };
  }

  private async lire(): Promise<void> {
    try {
      for await (const m of this.requete!) this.traiter(m);
    } catch (e) {
      // Après un Stop, le SDK peut lever une erreur brute (« [ede_diagnostic] … ») : rien à montrer.
      if (!this.interrompu && !estBruitArret((e as Error).message)) this.o.emettre({ t: 'erreur', message: (e as Error).message });
    } finally {
      this.o.emettre({ t: 'arrete' });
    }
  }

  envoyer(texte: string, images: ImageJointe[] = []): void {
    const content = images.length
      ? [
          ...images.map((im) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: im.media, data: im.donnees } })),
          { type: 'text' as const, text: texte },
        ]
      : texte;
    // priority 'next' : envoyé pendant un tour, le message est glissé à Claude entre deux outils (comme dans VS Code).
    const uuid = randomUUID();
    this.nonLus.add(uuid);
    this.file.pousser({
      type: 'user',
      message: { role: 'user', content },
      parent_tool_use_id: null,
      origin: { kind: 'human' },
      priority: 'next',
      uuid,
    } as SDKUserMessage);
  }

  private annulerDemandes(message: string): void {
    for (const [id, d] of this.demandes) {
      if (d.type === 'permission') d.resoudre({ behavior: 'deny', message, interrupt: true });
      else d.resoudre(undefined);
      this.o.emettre({ t: 'demandeFermee', demande: id });
    }
    this.demandes.clear();
  }

  async interrompre(): Promise<void> {
    this.interrompu = true;
    this.annulerDemandes('Arrêté par l’utilisateur');
    for (const g of this.generations) g.abort();
    await this.requete?.interrupt();
  }

  async changerMode(mode: ModePermission): Promise<void> {
    await this.requete?.setPermissionMode(mode);
  }

  async changerModele(modele: string): Promise<void> {
    await this.requete?.setModel(modele || undefined);
  }

  /** Effort en cours de la session ('' = celui par défaut du modèle). */
  get effortActuel(): string {
    return this.o.effort ?? '';
  }

  async changerEffort(effort: string): Promise<void> {
    await this.requete?.applyFlagSettings({ effortLevel: (effort || null) as 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null });
    this.o.effort = effort;
  }

  fermer(): void {
    this.annulerDemandes('Conversation fermée');
    for (const g of this.generations) g.abort();
    this.file.terminer();
    this.requete?.close();
  }

  repondre(r: ReponsePermission): void {
    const d = this.demandes.get(r.demande);
    if (!d) return;
    this.demandes.delete(r.demande);
    if (d.type === 'choix') {
      if (r.decision === 'choisir') d.resoudre(r.index);
      return;
    }
    if (d.type === 'exemple') {
      if (r.decision === 'exemple') d.resoudre({ exemple: r.exemple, mode: r.mode, details: r.details, style: r.style });
      return;
    }
    if (d.type === 'da') {
      if (r.decision === 'da') d.resoudre({ forme: r.forme, theme: r.theme, palette: r.palette, ambiance: r.ambiance, ecarts: r.ecarts });
      return;
    }
    switch (r.decision) {
      case 'autoriser':
        d.resoudre({ behavior: 'allow', updatedInput: d.entree });
        break;
      case 'autoriserSession':
        d.resoudre({ behavior: 'allow', updatedInput: d.entree, updatedPermissions: d.suggestions });
        break;
      case 'refuser':
        d.resoudre({ behavior: 'deny', message: 'L’utilisateur a refusé.' });
        break;
      case 'repondre':
        d.resoudre({ behavior: 'allow', updatedInput: { ...d.entree, answers: r.reponses } });
        break;
    }
  }

  /** Types (interface / modèle 3D) pour lesquels l'agent a regardé les exemples dans cette conversation. */
  private exemplesVus = new Set<TypeInspiration>();

  /** Garde des Inspirations : texte de refus si l'agent n'a pas encore regardé les exemples de ce type. */
  private garde(type: 'interface' | 'modele3d'): string | null {
    if (this.exemplesVus.has(type)) return null;
    const quoi = type === 'interface' ? 'une interface (ou une image d’interface, une icône)' : 'un modèle 3D';
    return `REFUSÉ par Lupo : avant de créer ${quoi}, appelle d'abord ${OUTIL_EXEMPLES}(type="${type}", objet="<ce que tu vas créer>") et suis le choix de l'utilisateur. Si tu retouches seulement un fichier qui existe déjà dans le projet, passe fichier_existant="<chemin>". L'utilisateur peut aussi y faire dessiner une maquette.`;
  }

  /** Garde de la direction artistique : relue dans le fichier à chaque fois (un autre agent a pu la choisir). */
  private refusDa(): string | null {
    try {
      return refusDa(this.o.exemples.da(), OUTIL_DA);
    } catch {
      return null; // fichier illisible : on ne bloque pas le travail
    }
  }

  private demanderDa(pour: string, proposition?: PropositionDa): Promise<ReponseDa | undefined> {
    const demande = randomUUID();
    return new Promise((resoudre) => {
      this.demandes.set(demande, { type: 'da', resoudre });
      this.o.emettre({ t: 'da', demande, pour, da: this.o.exemples.da(), proposition, styles: this.o.exemples.styles() });
    });
  }

  /** `style` : modèle 3D seulement (undefined = interface) ; null = pas encore choisi, la carte le demande. */
  private demanderExemple(
    type: TypeInspiration,
    objet: string,
    genre: GenreJeu | null,
    duGenre: ExempleAgent[],
    autres: ExempleAgent[],
    maquette: string | null,
    style?: Style3D | null,
  ): Promise<ReponseExemple | undefined> {
    const demande = randomUUID();
    const carte = ({ id, source, nom, genre, image, monJeu, note }: ExempleAgent) => ({ id, source, nom, genre, image, monJeu, note });
    const styles = style === undefined ? {} : { style, styles: this.o.exemples.styles() };
    return new Promise((resoudre) => {
      this.demandes.set(demande, { type: 'exemple', resoudre });
      this.o.emettre({ t: 'exemples', demande, type, objet, genre, duGenre: duGenre.map(carte), autres: autres.map(carte), maquette, ...styles });
    });
  }

  private demanderChoix(question: string, options: OptionChoix[]): Promise<number | null | undefined> {
    const demande = randomUUID();
    return new Promise((resoudre) => {
      this.demandes.set(demande, { type: 'choix', resoudre });
      this.o.emettre({
        t: 'choix',
        demande,
        question,
        options: options.map((o) => ({ nom: o.nom, image: this.o.vignette(o) })),
      });
    });
  }

  private demanderPermission(
    outil: string,
    entree: Record<string, unknown>,
    signal: AbortSignal,
    suggestions?: PermissionUpdate[],
  ): Promise<PermissionResult> {
    const demande = randomUUID();
    return new Promise((resoudre) => {
      this.demandes.set(demande, { type: 'permission', resoudre, entree, suggestions });
      signal.addEventListener('abort', () => {
        if (!this.demandes.delete(demande)) return;
        resoudre({ behavior: 'deny', message: 'Annulé' });
        this.o.emettre({ t: 'demandeFermee', demande });
      });
      if (outil === 'AskUserQuestion' && Array.isArray(entree.questions)) {
        this.o.emettre({ t: 'question', demande, questions: entree.questions as Question[] });
      } else {
        this.o.emettre({ t: 'permission', demande, outil, entree, sessionPossible: !!suggestions?.length });
      }
    });
  }

  private traiter(m: SDKMessage): void {
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') {
          this.sessionId = m.session_id;
          this.o.emettre({
            t: 'init',
            sessionId: m.session_id,
            modele: m.model,
            mcp: m.mcp_servers.map((s) => ({ nom: s.name, etat: s.status })),
            commandes: m.slash_commands,
          });
          // Descriptions des commandes (pour le menu « / ») : demandées à part, sans bloquer.
          this.requete
            ?.supportedCommands()
            .then((l) => this.o.emettre({ t: 'commandes', liste: l.map((c) => ({ nom: c.name, description: c.description })) }))
            .catch(() => {});
        } else if (m.subtype === 'commands_changed') {
          this.o.emettre({ t: 'commandes', liste: m.commands.map((c) => ({ nom: c.name, description: c.description })) });
        } else if (m.subtype === 'local_command_output') {
          // Résultat d'une commande « / » exécutée sur place (/compact, /context, /usage…).
          this.o.emettre({ t: 'texteComplet', cle: `cmd:${m.uuid}`, texte: m.content });
        } else if (m.subtype === 'compact_boundary') {
          // Conversation résumée (tout seul près de la limite, ou /compact).
          this.o.emettre({ t: 'compacte', avant: m.compact_metadata.pre_tokens, auto: m.compact_metadata.trigger === 'auto' });
        }
        return;

      case 'stream_event': {
        if (m.parent_tool_use_id) return; // messages des sous-agents : non affichés
        const ev = m.event;
        if (ev.type === 'message_start') {
          this.idMessage = ev.message.id;
          this.cleTexte.clear();
        } else if (ev.type === 'content_block_start' && ev.content_block.type === 'text') {
          const cle = `${this.idMessage}:${ev.index}`;
          this.cleTexte.set(ev.index, cle);
          this.texteStreame.add(this.idMessage);
          this.o.emettre({ t: 'texteDebut', cle });
        } else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          const cle = this.cleTexte.get(ev.index);
          if (cle) this.o.emettre({ t: 'delta', cle, texte: ev.delta.text });
        }
        return;
      }

      case 'rate_limit_event':
        if (m.rate_limit_info.status === 'rejected') this.repriseLimite = m.rate_limit_info.resetsAt;
        noterLimites(m.rate_limit_info);
        return;

      case 'assistant': {
        if (m.parent_tool_use_id) return;
        const id = m.message.id;
        if (m.error === 'rate_limit') {
          // Message anglais du CLI (« You've hit your 5-hour limit · resets 8:20pm ») → une seule ligne en français.
          const brut = m.message.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ');
          // Affichée une seule fois, à la place de l'erreur de fin de tour.
          this.erreurLimite = messageLimite(brut, this.repriseLimite, this.o.langue);
          return;
        }
        m.message.content.forEach((bloc, i) => {
          if (bloc.type === 'text' && !this.texteStreame.has(id)) {
            this.o.emettre({ t: 'texteComplet', cle: `${id}:${i}`, texte: bloc.text });
          } else if (bloc.type === 'tool_use' && !OUTILS_CACHES.has(bloc.name)) {
            this.o.emettre({ t: 'outil', id: bloc.id, nom: bloc.name, entree: (bloc.input ?? {}) as Record<string, unknown> });
          }
        });
        // Repère pour « Repartir d'ici » (le dernier message reçu pour ce texte gagne).
        if (m.uuid && m.message.content.some((b) => b.type === 'text')) this.o.emettre({ t: 'repere', message: id, uuid: m.uuid });
        return;
      }

      case 'user': {
        if (m.parent_tool_use_id) return;
        const contenu = m.message.content;
        if (!Array.isArray(contenu)) return;
        for (const bloc of contenu) {
          if (bloc.type !== 'tool_result') continue;
          const texte =
            typeof bloc.content === 'string'
              ? bloc.content
              : (bloc.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n');
          this.o.emettre({ t: 'resultat', id: bloc.tool_use_id, contenu: texte.slice(0, 4000), erreur: !!bloc.is_error });
        }
        return;
      }

      case 'result': {
        this.texteStreame.clear();
        let erreur = m.subtype === 'success' ? (m.is_error ? m.result : undefined) : m.errors?.join('\n') || m.subtype;
        const arrete = this.interrompu;
        // Stop : le SDK renvoie une erreur brute (« [ede_diagnostic] result_type=user… ») → « Arrêté ».
        if (arrete || (erreur && estBruitArret(erreur))) erreur = undefined;
        // Limite d'utilisation : la phrase en français remplace le texte anglais du CLI.
        if (this.erreurLimite) erreur = this.erreurLimite;
        this.interrompu = false;
        this.erreurLimite = undefined;
        // Le SDK cumule le coût de toute la session : on garde la part de ce tour.
        // Session reprise : le premier total contient les tours d'avant (inconnus) → pas de coût affiché.
        const total = m.total_cost_usd ?? 0;
        const coutTour = this.coutPrecedent === undefined ? 0 : Math.max(0, total - this.coutPrecedent);
        this.coutPrecedent = total;
        noterDepense(coutTour);
        if (m.num_turns > 0) this.requetesParTour.push(m.num_turns);
        // Durée du cache : vue dans les écritures de ce tour (rien d'écrit = on garde la précédente).
        const ecrit = (m.usage as { cache_creation?: { ephemeral_1h_input_tokens?: number; ephemeral_5m_input_tokens?: number } } | undefined)?.cache_creation;
        if (ecrit?.ephemeral_1h_input_tokens) this.ttl1h = true;
        else if (ecrit?.ephemeral_5m_input_tokens) this.ttl1h = false;
        // Messages lus pendant ce tour : retirés. S'il en reste (envoyés trop tard pour ce tour), un autre tour suit.
        const r = m as { user_message_uuids?: string[]; user_message_uuid?: string; queued_turn_count?: number };
        const lus = r.user_message_uuids ?? (r.user_message_uuid ? [r.user_message_uuid] : undefined);
        if (lus) for (const u of lus) this.nonLus.delete(u);
        else if (!r.queued_turn_count) this.nonLus.clear(); // CLI qui ne renvoie pas les uuid : on se fie au compteur
        const suite = this.nonLus.size > 0 || (r.queued_turn_count ?? 0) > 0;
        this.o.emettre({ t: 'fin', sessionId: m.session_id, coutUsd: coutTour, dureeMs: m.duration_ms, erreur, arrete: arrete || undefined, suite: suite || undefined });
        void this.mesurerContexte();
        return;
      }
    }
  }
}

/**
 * Fiche de passation écrite par Haiku à partir du texte d'une conversation (sans outils, rien d'enregistré).
 * Sert quand le cache est froid : relire la conversation avec le modèle de l'agent coûterait bien plus cher.
 */
export async function redigerFicheHaiku(o: { cwd: string; env: Record<string, string | undefined>; binaire: string; transcription: string }): Promise<{ texte: string; coutUsd: number }> {
  const { query } = await chargerSdk();
  const texte = o.transcription.slice(0, 900_000);
  if (!texte.trim()) throw new Error('Conversation vide : rien à résumer.');
  const q = query({
    prompt: `Voici une conversation entre un utilisateur et un agent de code (Claude) qui travaille sur un jeu Roblox dans le logiciel Lupo.\n\n<conversation>\n${texte}\n</conversation>\n\n${CONSIGNE_FICHE}`,
    options: {
      cwd: o.cwd,
      model: 'claude-haiku-5-5',
      env: o.env,
      pathToClaudeCodeExecutable: o.binaire,
      systemPrompt: 'Tu rédiges des fiches de passation fidèles et précises à partir de conversations de travail. Tu ne fais rien d’autre.',
      tools: [],
      settingSources: [],
      persistSession: false,
      maxTurns: 1,
      settings: { autoMemoryEnabled: false },
      stderr: (d) => console.error('[fiche]', d),
    },
  });
  for await (const m of q) {
    if (m.type !== 'result') continue;
    if (m.subtype !== 'success' || m.is_error) throw new Error(m.subtype === 'success' ? m.result : m.errors?.join('\n') || 'La fiche n’a pas pu être écrite.');
    noterDepense(m.total_cost_usd ?? 0);
    return { texte: m.result.trim(), coutUsd: m.total_cost_usd ?? 0 };
  }
  throw new Error('La fiche n’a pas pu être écrite.');
}

interface QuestionSimple {
  cwd: string;
  env: Record<string, string | undefined>;
  binaire: string;
  systeme: string;
  question: string;
  signal?: AbortSignal;
}

/** Une question à Haiku, sans outils ni session gardée (ex. choix des coups de cœur du Radar). Renvoie le texte de sa réponse. */
export function demanderHaiku(o: QuestionSimple): Promise<{ texte: string; coutUsd: number }> {
  return demanderModele('claude-haiku-5-5', o);
}

/** Même chose avec Sonnet, pour un texte qui demande du jugement (ex. skill écrit depuis une recette). */
export function demanderSonnet(o: QuestionSimple): Promise<{ texte: string; coutUsd: number }> {
  return demanderModele(MODELE_SONNET, o);
}

async function demanderModele(modele: 'claude-haiku-5-5' | typeof MODELE_SONNET, o: QuestionSimple): Promise<{ texte: string; coutUsd: number }> {
  const nom = modele === 'claude-haiku-5-5' ? 'Haiku' : 'Sonnet';
  const { query } = await chargerSdk();
  const arret = new AbortController();
  if (o.signal?.aborted) arret.abort();
  o.signal?.addEventListener('abort', () => arret.abort());
  const q = query({
    prompt: o.question,
    options: {
      cwd: o.cwd,
      model: modele,
      env: o.env,
      pathToClaudeCodeExecutable: o.binaire,
      systemPrompt: o.systeme,
      tools: [],
      settingSources: [],
      persistSession: false,
      maxTurns: 1,
      abortController: arret,
      settings: { autoMemoryEnabled: false },
      stderr: (d) => console.error(`[${nom.toLowerCase()}]`, d),
    },
  });
  for await (const m of q) {
    if (m.type !== 'result') continue;
    if (m.subtype !== 'success' || m.is_error) throw new Error(m.subtype === 'success' ? m.result : m.errors?.join('\n') || `${nom} n’a pas répondu.`);
    noterDepense(m.total_cost_usd ?? 0);
    return { texte: m.result.trim(), coutUsd: m.total_cost_usd ?? 0 };
  }
  throw new Error(`${nom} n’a pas répondu.`);
}

const CONSIGNE_BLENDER = `Tu écris des scripts Python pour Blender 4.2 à 5.x (module bpy) qui fabriquent un modèle 3D pour un jeu Roblox.
Commence le script par un brief en commentaires, puis construis exactement ce brief :
# BRIEF
# Objet : <quoi> ; rôle : héros (vu de près) / normal / décor
# Taille : <L x l x h> studs (personnage Roblox ≈ 5 de haut, porte ≥ 7 de haut et 4 de large)
# Budget : <N> triangles (petit objet 50-500, prop 200-1500, prop héros 1000-3000, décor 100-800, créature 1000-5000, véhicule 2000-8000 ; 10 000 au plus)
# Pièces : <liste en anglais> ; mobiles : <pièce -> pivot (charnière, axe de roue…)>
# Couleurs : <3 à 6 couleurs hexadécimales>
Règles :
- La scène est déjà vide. Le script tourne sans fenêtre (blender -b) : pas de bpy.ops qui demande une vue 3D (view3d, sculpt, édition à la souris). Préfère bpy.data / bmesh, ou bpy.ops.mesh.primitive_* et les modificateurs (bevel, solidify, array, mirror, boolean).
- Style Roblox : silhouette simple et lisible, low poly (pas de subdivision, biseau 0 ou 1 segment, cylindres de 8 à 16 côtés, ombrage plat), un objet par pièce nommé en anglais (jamais « Cube.001 »), un matériau Principled BSDF à couleur unie par couleur (pas de textures d'image, metallic 0 ou 1, jamais de noir pur).
- Rien ne flotte : une pièce qui en touche une autre s'y enfonce de 0,05 à 0,3 stud. Une pièce mobile est un objet séparé dont l'origine est sur son axe de rotation.
- Échelle : 1 unité = 1 stud Roblox ; tout le modèle posé sur le sol (bas à z = 0), centré en x / y, l'avant tourné vers -Y.
- Maillages fermés (pas de face manquante : Roblox ne dessine pas l'arrière des faces), normales vers l'extérieur, jamais d'échelle négative (utilise Mirror).
- Pièges bpy : obj.location n'est pas la position des sommets (mesure avec obj.matrix_world @ v.co, après bpy.context.view_layer.update()) ; lissage = obj.data.shade_smooth() puis obj.data.set_sharp_from_angle(angle=math.radians(30)) (use_auto_smooth n'existe plus) ; bmesh.ops.create_cylinder n'existe pas (create_cone avec radius1 = radius2) ; ShaderNodeMix (data_type 'RGBA') au lieu de ShaderNodeMixRGB ; entrées du Principled par nom avec inputs.get (« Emission Color », « Transmission Weight ») ; couleurs default_value en linéaire ; un bmesh finit par bm.to_mesh(me) puis bm.free().
- Ne sauvegarde rien, n'exporte rien, n'ouvre aucun fichier, n'importe rien d'autre que bpy, bmesh, math, mathutils, random (et le module voxels ou studs quand le STYLE plus bas le demande : il est déjà trouvable par import).
- Si un STYLE est donné plus bas, ses règles passent avant celles de ce message (formes, biseaux, ombrage, matériaux).
Réponds uniquement avec le script, dans un seul bloc \`\`\`python.`;

/**
 * Bouton « Créer » (IA Blender) : Claude écrit le script bpy du modèle décrit (sans outils, rien d'enregistré).
 * `precedent.erreur` = l'essai précédent a planté ; `precedent.problemes` = il a marché mais le contrôle du modèle
 * (verifier_modele.py) a trouvé des défauts : Claude corrige son script.
 */
export async function ecrireScriptBlender(o: {
  cwd: string;
  env: Record<string, string | undefined>;
  binaire: string;
  description: string;
  /** Style 3D du modèle (règles ajoutées à la consigne). */
  style?: Style3D;
  precedent?: { script: string; erreur?: string; problemes?: string[] };
  signal?: AbortSignal;
}): Promise<{ script: string; coutUsd: number }> {
  const { query } = await chargerSdk();
  const arret = new AbortController();
  o.signal?.addEventListener('abort', () => arret.abort());
  const p = o.precedent;
  const prompt = !p
    ? `Modèle demandé : ${o.description}`
    : p.erreur
      ? `Modèle demandé : ${o.description}\n\nTon script précédent a planté dans Blender :\n\`\`\`python\n${p.script}\n\`\`\`\nErreur : ${p.erreur}\n\nCorrige-le et renvoie le script complet.`
      : `Modèle demandé : ${o.description}\n\nTon script précédent a marché :\n\`\`\`python\n${p.script}\n\`\`\`\nMais le contrôle du modèle a trouvé ces défauts :\n${(p.problemes ?? []).map((x) => `- ${x}`).join('\n')}\n\nCorrige-les sans changer le reste du modèle et renvoie le script complet.`;
  const q = query({
    prompt,
    options: {
      cwd: o.cwd,
      model: MODELE_SONNET,
      env: o.env,
      pathToClaudeCodeExecutable: o.binaire,
      systemPrompt: o.style ? `${CONSIGNE_BLENDER}\n\n${REGLES_COMPLETES[o.style]}` : CONSIGNE_BLENDER,
      tools: [],
      settingSources: [],
      persistSession: false,
      maxTurns: 1,
      abortController: arret,
      settings: { autoMemoryEnabled: false },
      stderr: (d) => console.error('[blender-claude]', d),
    },
  });
  try {
    for await (const m of q) {
      if (m.type !== 'result') continue;
      noterDepense(m.total_cost_usd ?? 0);
      if (m.subtype !== 'success' || m.is_error) throw new Error(m.subtype === 'success' ? m.result : m.errors?.join('\n') || 'Claude n’a pas pu écrire le script Blender.');
      const bloc = /```(?:python|py)?\s*\n([\s\S]*?)```/.exec(m.result)?.[1] ?? m.result;
      if (!/\bbpy\b/.test(bloc)) throw new Error('Claude n’a pas renvoyé de script Blender.');
      return { script: bloc.trim() + '\n', coutUsd: m.total_cost_usd ?? 0 };
    }
  } catch (e) {
    if (o.signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
    throw e;
  }
  throw new Error('Claude n’a pas pu écrire le script Blender.');
}

/** Chemin du binaire Claude livré avec le SDK (pour le terminal « Claude »). */
export function cheminBinaireClaude(): string {
  return moduleNpm('@anthropic-ai', 'claude-agent-sdk-win32-x64', 'claude.exe');
}
