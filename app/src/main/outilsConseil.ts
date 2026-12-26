// Outils de Lupo donnés à ChatGPT pour mieux juger : vidéos YouTube, méthodes (skills), Inspirations, aperçu d'un écran, vue de Studio.
// Rien ici ne modifie le jeu ni la place : ce qui construit, fabrique ou lance du code reste à Claude.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { estEcranFichier, rendreApercu } from './apercusAgents';
import { VUES, capturerStudio } from './captureStudio';
import { ressource } from './chemins';
import { exemplesPourAgent } from './ipcInspirations';
import { type OutilChatgpt, dansLeProjet, imagePourChatgpt } from './outilsLecture';
import { arbreStudio, verifierMapStudio } from './outilsStudio';
import { clesServicesEnv, lireReglagesFichier } from './reglages';
import { avecStudio, libererStudio } from './reservationStudio';
import { METHODES } from './skills';
import { videosYoutube } from './youtube';

// Les arguments viennent du modèle : tout ce qui n'a pas le bon type est ignoré.
const texte = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const nombre = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const parmi = <T extends string>(liste: readonly T[], v: unknown) => liste.find((x) => x === v);
const listeParmi = <T extends string>(liste: readonly T[], v: unknown) => (Array.isArray(v) ? liste.filter((x) => v.includes(x)) : []);

const ACTIONS_VIDEO = ['chercher', 'video', 'regarder'] as const;
const ORDRES = ['pertinence', 'vues', 'recentes'] as const;
const TYPES_EXEMPLE = ['interface', 'modele3d'] as const;
const MAX_EXEMPLES = 40;

const EN_TETE_METHODE = `Méthode écrite pour Claude. Suis ses étapes d'analyse et de jugement avec tes outils. Ce qui écrit un fichier, code, fabrique ou montre une carte (choisir_da, proposer_assets…) n'est pas pour toi : donne le contenu dans ta réponse ou mets-le dans la demande à Claude. Tu ne peux lancer ni script ni simulation (Node, chances.mjs, playtest) : ne présente jamais un calcul fait de tête comme une simulation, montre le calcul, dis « estimation » et demande à Claude de lancer la vraie. « Charge lupo:X » = lire_methode X, si elle est dans ta liste.`;

function lireMethode(nom: string | undefined): string {
  if (!nom || !Object.hasOwn(METHODES, nom)) throw new Error(`« nom » : ${Object.keys(METHODES).join(', ')}.`);
  if (lireReglagesFichier().skillsDesactivesChatgpt?.includes(nom)) throw new Error(`L'utilisateur a désactivé la méthode « ${nom} » pour ChatGPT (Réglages → Agents → Outils et skills) : fais sans.`);
  const dossier = path.join(ressource('skills'), nom);
  const l = [EN_TETE_METHODE, fs.readFileSync(path.join(dossier, 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?\n---\s*/, '')];
  const refs = path.join(dossier, 'references');
  if (fs.existsSync(refs)) for (const f of fs.readdirSync(refs)) if (f.endsWith('.md')) l.push(`# references/${f}\n${fs.readFileSync(path.join(refs, f), 'utf8')}`);
  return l.join('\n\n');
}

const place = { type: 'string', description: 'Projet à plusieurs places seulement : nom de la place dont le Studio est visé' } as const;

export const outilsConseil = (agent: string): Record<string, OutilChatgpt> => ({
  videos_youtube: {
    description:
      'Vidéos YouTube sur un jeu ou un thème Roblox, pour comprendre POURQUOI il plaît. « chercher » : mots-clés → vidéos avec vues, vues par jour (élan), j’aime, âge ; « video » : description et commentaires d’une vidéo (ce que les joueurs aiment ou reprochent) ; « regarder » : Gemini regarde la vidéo et la résume (boucle, accroche, critiques, monétisation). « chercher » use 100 unités du quota gratuit de l’utilisateur (10 000 par jour) ; « regarder » lui coûte quelques centimes : une seule vidéo bien choisie, deux au plus.',
    champs: {
      action: { type: 'string', enum: [...ACTIONS_VIDEO], description: 'Ce qu’il faut faire' },
      texte: { type: 'string', description: '« chercher » : mots-clés en anglais comme les joueurs (ex. « steal a chicken »)' },
      ordre: { type: 'string', enum: [...ORDRES], description: '« chercher » : tri (défaut pertinence)' },
      jours: { type: 'integer', description: '« chercher » : vidéos publiées depuis N jours (défaut 60)' },
      nombre: { type: 'integer', description: '« chercher » : nombre de vidéos (5 à 25, défaut 12)' },
      langue: { type: 'string', description: '« chercher » : langue préférée (défaut « en » ; « fr »… ou « toutes »)' },
      video: { type: 'string', description: '« video » / « regarder » : id de la vidéo ou lien YouTube' },
      commentaires: { type: 'integer', description: '« video » : nombre de commentaires (0 à 100, défaut 30)' },
      question: { type: 'string', description: '« regarder » : question en plus' },
      minutes: { type: 'integer', description: '« regarder » : minutes regardées depuis le début (1 à 40, défaut 15 ; plus = plus cher)' },
    },
    requis: ['action'],
    faire: async (_projet, a) => {
      const action = parmi(ACTIONS_VIDEO, a.action);
      if (!action) throw new Error(`« action » : ${ACTIONS_VIDEO.join(', ')}.`);
      const env = clesServicesEnv(lireReglagesFichier());
      const cles = { youtube: env.YOUTUBE_API_KEY || undefined, gemini: env.GEMINI_VIDEO_API_KEY || env.GEMINI_API_KEY || undefined };
      return {
        texte: await videosYoutube(cles, {
          action,
          texte: texte(a.texte),
          ordre: parmi(ORDRES, a.ordre),
          jours: nombre(a.jours),
          nombre: nombre(a.nombre),
          langue: texte(a.langue),
          video: texte(a.video),
          commentaires: nombre(a.commentaires),
          question: texte(a.question),
          minutes: nombre(a.minutes),
        }),
      };
    },
    montrer: (a) => ({ nom: 'mcp__logiciel__videos_youtube', entree: a }),
  },
  lire_methode: {
    description: `Lit une méthode de travail de Lupo (les « skills lupo:… » de Claude), avec ses repères chiffrés et ses étapes. À lire AVANT de répondre sur son sujet. ${Object.entries(METHODES)
      .map(([n, d]) => `« ${n} » : ${d}`)
      .join(' ; ')}.`,
    champs: { nom: { type: 'string', enum: Object.keys(METHODES), description: 'Méthode à lire' } },
    requis: ['nom'],
    faire: async (_projet, a) => ({ texte: lireMethode(texte(a.nom)) }),
    montrer: (a) => ({ nom: 'Skill', entree: { skill: texte(a.nom) ?? '' } }),
  },
  voir_inspirations: {
    description:
      'Les Inspirations de l’utilisateur : captures d’autres jeux qu’il aime et créations de ses propres jeux, celles du genre de ce jeu d’abord. Sans « id » : la liste (id, nom, jeu, note, étiquettes). Avec « id » : l’image. À regarder avant de proposer une interface ou un style.',
    champs: {
      type: { type: 'string', enum: [...TYPES_EXEMPLE], description: 'Interfaces ou modèles 3D' },
      texte: { type: 'string', description: 'Mots-clés : ce qui les contient passe en premier (ex. « boutique »)' },
      id: { type: 'string', description: 'Id exact de la liste : montre cette image' },
    },
    requis: ['type'],
    faire: async (projet, a) => {
      const type = parmi(TYPES_EXEMPLE, a.type);
      if (!type) throw new Error(`« type » : ${TYPES_EXEMPLE.join(', ')}.`);
      const r = exemplesPourAgent(projet, type, texte(a.texte));
      const tous = [...r.duGenre, ...r.autres];
      const id = texte(a.id);
      if (id) {
        const x = tous.find((e) => e.id === id);
        if (!x?.imageChemin) throw new Error(x ? `« ${x.nom} » n'a pas d'image.` : `Aucune inspiration avec l'id « ${id} » : relis la liste.`);
        return { texte: `« ${x.nom} »${x.monJeu ? ` (jeu de l'utilisateur : ${x.monJeu})` : ''}${x.note ? ` — ce qui lui plaît : ${x.note}` : ''}`, image: await imagePourChatgpt(x.imageChemin) };
      }
      if (!tous.length) return { texte: 'Aucune inspiration de ce type.' };
      const lignes = tous
        .slice(0, MAX_EXEMPLES)
        .map((x) => `- ${x.id} : « ${x.nom} »${x.genre ? `, ${x.genre}` : ''}${x.monJeu ? `, son jeu « ${x.monJeu} »` : ''}${x.note ? `, note : ${x.note}` : ''}${x.tags.length ? ` [${x.tags.join(', ')}]` : ''}`);
      return { texte: `${lignes.join('\n')}${tous.length > MAX_EXEMPLES ? `\n… ${tous.length - MAX_EXEMPLES} de plus : précise « texte ».` : ''}` };
    },
    montrer: (a) => ({ nom: 'mcp__logiciel__voir_inspirations', entree: a }),
  },
  voir_ecran: {
    description:
      'Montre un écran d’interface du projet (fichier .model.json dont la racine est un ScreenGui) comme il s’affiche sur téléphone, tablette ou ordinateur, avec les points à vérifier (hors de l’écran, texte trop petit, bouton trop petit…). À utiliser pour juger une interface au lieu de lire son fichier.',
    champs: {
      chemin: { type: 'string', description: 'Chemin relatif au projet du .model.json' },
      appareils: { type: 'array', items: { type: 'string' }, description: 'telephone, tablette, ordinateur (défaut : téléphone et ordinateur)' },
      afficher: { type: 'array', items: { type: 'string' }, description: 'Noms d’objets cachés à montrer quand même (ex. un menu Visible=false)' },
    },
    requis: ['chemin'],
    faire: async (projet, a) => {
      const textes = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : undefined);
      const abs = await dansLeProjet(projet, texte(a.chemin) ?? '');
      const r = await rendreApercu('ecran', projet, abs, { appareils: textes(a.appareils, 4), afficher: textes(a.afficher, 20) }, (f) =>
        estEcranFichier(f) ? null : 'voir_ecran lit un .model.json dont la racine est un ScreenGui (ou une Frame, ou un dossier de ScreenGui).',
      );
      if (r.erreur) throw new Error(r.texte);
      return { texte: r.texte, image: r.image ? `data:image/jpeg;base64,${r.image}` : undefined };
    },
    montrer: (a) => ({ nom: 'mcp__logiciel__voir_ecran', entree: { fichier: texte(a.chemin) ?? '', ...(Array.isArray(a.appareils) ? { appareils: a.appareils } : {}) } }),
  },
  studio_arbre: {
    description: 'Arbre du jeu ouvert dans Roblox Studio (objets, classes, nombre d’enfants) : ce qu’il y a vraiment dans la map et les services. Lecture seule ; Studio doit être ouvert et relié à Lupo.',
    champs: {
      chemin: { type: 'string', description: 'Objet de départ : « Workspace.Carte », « StarterGui »… (absent = les services principaux)' },
      profondeur: { type: 'integer', description: 'Niveaux dépliés (0 à 12, défaut 2)' },
      details: { type: 'boolean', description: 'Ajouter les propriétés utiles (position, taille, valeurs…)' },
      place,
    },
    requis: [],
    faire: async (projet, a) => ({ texte: await arbreStudio(projet, { chemin: texte(a.chemin), profondeur: nombre(a.profondeur), details: a.details === true, place: texte(a.place) }) }),
    montrer: (a) => ({ nom: 'mcp__logiciel__studio_arbre', entree: a }),
  },
  studio_capture: {
    description:
      'Photo de la vue 3D de Roblox Studio, pour juger une map ou un modèle avec tes yeux. Avec « cible », la caméra cadre l’objet puis revient où elle était. Studio doit être ouvert et relié à Lupo ; si Claude s’en sert, tu attends ton tour.',
    champs: {
      cible: { type: 'string', description: 'Objet à cadrer : « Workspace.Carte.Tour » (absent = la vue actuelle de l’utilisateur)' },
      vues: { type: 'array', items: { type: 'string' }, description: `Angles de la cible : ${VUES.join(', ')} (défaut trois_quarts, 6 au plus)` },
      recul: { type: 'integer', description: 'Recul de la caméra : 1 = l’objet remplit l’image (défaut), 2 = deux fois plus loin' },
      place,
    },
    requis: [],
    faire: async (projet, a) => {
      const vues = listeParmi(VUES, a.vues);
      try {
        const r = await avecStudio(projet, agent, () =>
          capturerStudio(projet, { cible: texte(a.cible), vues: vues.length ? vues : undefined, recul: nombre(a.recul), place: texte(a.place) }, path.join(projet, '.logiciel', 'captures')),
        );
        return { texte: r.texte, image: `data:image/jpeg;base64,${r.image}` };
      } finally {
        libererStudio(projet, agent); // une photo suffit : Studio est rendu tout de suite à Claude
      }
    },
    montrer: (a) => ({ nom: 'mcp__logiciel__studio_capture', entree: a }),
  },
  studio_verifier_map: {
    description:
      'Contrôle automatique de la map ouverte dans Roblox Studio, sans rien modifier : faces qui scintillent, objets qui flottent, passages trop étroits, trous, marches trop hautes, collisions, apparition, performance. Studio doit être ouvert et relié à Lupo.',
    champs: { cible: { type: 'string', description: 'Objet à vérifier avec son contenu (absent = tout le Workspace)' }, place },
    requis: [],
    faire: async (projet, a) => ({ texte: await verifierMapStudio(projet, { cible: texte(a.cible), place: texte(a.place) }) }),
    montrer: (a) => ({ nom: 'mcp__logiciel__studio_verifier_map', entree: a }),
  },
});
