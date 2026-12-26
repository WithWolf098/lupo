// Outils de Lupo donnés à ChatGPT, les mêmes que ceux de Claude : chiffres du jeu et marché Roblox en lecture seule,
// et `retenir`, sa seule écriture (une ligne dans la mémoire de ce projet ; ni effacer, ni « tous les projets »). Les clés restent dans Lupo : ChatGPT ne reçoit que le texte.
import { erreursPourAgent } from './ipcErreurs';
import { pubsPourAgent } from './ipcPubs';
import { radarOuvert } from './ipcRadar';
import { statsPourAgent } from './ipcStats';
import { marcheRoblox, type DemandeMarche } from './marcheRoblox';
import { retenir } from './memoire';
import type { OutilChatgpt } from './outilsLecture';

// Les arguments viennent du modèle : tout ce qui n'a pas le bon type est ignoré.
const texte = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const nombre = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const ACTIONS = ['chercher', 'jeu', 'tendances', 'noms'] as const;

export const OUTILS_DONNEES: Record<string, OutilChatgpt> = {
  stats_jeu: {
    description:
      'Les vrais chiffres du jeu publié de ce projet, lus chez Roblox : joueurs actifs, nouveaux / revenants, retour J1 / J7 / J30 avec marge d’erreur et repères, durée des parties, découverte (vus → clics → parties), payeurs et Robux, plantages, plateformes, sources, pays, versions publiées, entonnoirs et économie envoyés par le jeu, premier problème, avant / après une date. Relevé refait s’il a plus de 6 h (peut prendre une minute).',
    champs: {
      jours: { type: 'integer', description: 'Période résumée : 7 à 90 derniers jours (défaut 28)' },
      depuis: { type: 'string', description: 'Date « AAAA-MM-JJ » : avant / après cette date (défaut : la dernière date marquée)' },
      parJour: { type: 'boolean', description: 'Joindre le tableau jour par jour' },
    },
    requis: [],
    faire: async (projet, a) => {
      const depuis = texte(a.depuis);
      if (depuis && !/^\d{4}-\d{2}-\d{2}$/.test(depuis)) throw new Error('« depuis » : date au format AAAA-MM-JJ.');
      return { texte: await statsPourAgent(projet, { jours: nombre(a.jours), depuis, parJour: a.parJour === true }) };
    },
    montrer: (a) => ({ nom: 'mcp__logiciel__stats_jeu', entree: a }),
  },
  pubs_miniatures: {
    description:
      'Miniatures et pubs du jeu publié. Sans « image » : la liste avec les chiffres (miniatures de la page d’accueil : vues, parties qualifiées, taux ; pubs : vues, clics, dépense ; campagnes). Avec « image » : montre cette image. Seulement les images qui ont eu des vues ; l’icône n’y est pas. Relevé refait s’il a plus de 6 h.',
    champs: { image: { type: 'string', description: 'Numéro d’image de la liste : la montre' } },
    requis: [],
    faire: async (projet, a) => pubsPourAgent(projet, texte(a.image)),
    montrer: (a) => ({ nom: 'mcp__logiciel__pubs_miniatures', entree: a }),
  },
  erreurs_joueurs: {
    description: 'Erreurs de scripts des vrais joueurs du jeu publié, 7 derniers jours : nombre, message, trace, version. Lecture seule : Claude les corrige et les retire de la liste.',
    champs: {},
    requis: [],
    faire: async (projet) => ({ texte: await erreursPourAgent(projet, { action: 'lister' }) }),
    montrer: () => ({ nom: 'mcp__logiciel__erreurs_joueurs', entree: { action: 'lister' } }),
  },
  marche_roblox: {
    description:
      'Le marché Roblox avec les vraies données (recherche Roblox + radar de Lupo). « chercher » : mots-clés → jeux classés par joueurs en ligne, part du n°1, âge, J’aime, croissance ; « jeu » : fiche d’un jeu et jeux semblables ; « tendances » : jeux et thèmes qui montent (thème facultatif) ; « noms » : noms candidats → titres déjà pris ou risqués.',
    champs: {
      action: { type: 'string', enum: [...ACTIONS], description: 'Ce qu’il faut regarder' },
      texte: { type: 'string', description: '« chercher » : mots-clés en anglais comme les joueurs (ex. « steal a ») ; « tendances » : thème facultatif' },
      jeu: { type: 'string', description: '« jeu » : id du jeu, id de la place ou lien roblox.com/games/…' },
      noms: { type: 'array', items: { type: 'string' }, description: '« noms » : noms candidats (20 au plus)' },
      nombre: { type: 'integer', description: 'Nombre de jeux listés (5 à 50, défaut 25)' },
    },
    requis: ['action'],
    faire: async (_projet, a) => {
      const action = ACTIONS.find((x) => x === a.action);
      if (!action) throw new Error(`« action » : ${ACTIONS.join(', ')}.`);
      const d: DemandeMarche = {
        action,
        texte: texte(a.texte),
        jeu: texte(a.jeu),
        noms: Array.isArray(a.noms) ? a.noms.filter((x): x is string => typeof x === 'string').slice(0, 20) : undefined,
        nombre: nombre(a.nombre),
      };
      return { texte: await marcheRoblox(radarOuvert(), d) };
    },
    montrer: (a) => ({ nom: 'mcp__logiciel__marche_roblox', entree: a }),
  },
  retenir: {
    description:
      'Ajoute une phrase à la mémoire du projet, que Claude et toi recevrez dans vos prochaines conversations. Seulement quand l’utilisateur le demande (« souviens-toi que… », « retiens… », « à partir de maintenant… ») ou valide une décision durable sur le jeu. Il la voit et la corrige dans la note « Mémoire des agents » (panneau Notes).',
    champs: { texte: { type: 'string', description: 'Une phrase courte, au présent, compréhensible sans la conversation (ex. « La monnaie du jeu s’appelle Gemmes, jamais Coins. »)' } },
    requis: ['texte'],
    faire: async (projet, a) => ({ texte: retenir('projet', projet, texte(a.texte) ?? '') }),
    montrer: (a) => ({ nom: 'mcp__logiciel__retenir', entree: { texte: texte(a.texte) ?? '' } }),
  },
};
